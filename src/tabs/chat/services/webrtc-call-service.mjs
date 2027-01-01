export const WEBRTC_STUN_SERVERS = Object.freeze([
    Object.freeze({ urls: 'stun:stun.l.google.com:19302' })
]);

const RING_TIMEOUT_MS = 45_000;
const DISCONNECT_GRACE_MS = 15_000;
const CALL_STATUS_WRITE_TIMEOUT_MS = 4_000;
const TERMINAL_STATUSES = new Set(['rejected', 'cancelled', 'ended', 'expired']);

function hasVideoMediaSection(sdp) {
    return String(sdp || '').split(/(?=^m=)/m).some(section => /^m=video(?:\s|$)/.test(section));
}

export function hasVideoTrackInSdp(sdp) {
    const videoSection = String(sdp || '').split(/(?=^m=)/m)
        .find(section => /^m=video(?:\s|$)/.test(section));
    if (!videoSection) return false;
    return /(?:^|\r?\n)a=msid:[^\s]+\s+[^\s]+(?:\r?\n|$)/.test(videoSection) ||
        /(?:^|\r?\n)a=ssrc:\d+ msid:[^\s]+\s+[^\s]+(?:\s|$)/.test(videoSection);
}

export function describeWebRtcCallError(error) {
    if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
        return 'Der Mikrofonzugriff, Kamerazugriff oder Bildschirmzugriff wurde verweigert. Erlaube den Zugriff für HüttenPortal in den App-Berechtigungen oder Browser-Einstellungen und versuche es erneut.';
    }
    const code = String(error?.code || '');
    const message = String(error?.message || '');
    if (/PERMISSION_DENIED|permission[-_ ]denied/i.test(`${code} ${message}`)) {
        return 'Firebase Realtime Database hat den Anrufzugriff verweigert. Die aktualisierten Anrufregeln aus database.rules.json müssen im verwendeten Firebase-Projekt veröffentlicht sein.';
    }
    return message || 'Anruf konnte nicht gestartet werden.';
}

function normalizedEmail(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function canonicalDirectRoomId(firstEmail, secondEmail) {
    return `dm_${[firstEmail, secondEmail].sort().join('_')}`;
}

function snapshotValue(snapshot) {
    return snapshot?.val?.() || null;
}

export function createWebRtcCallService({
    auth,
    realtimeDb,
    realtime,
    getIceServers = null,
    mediaDevices = globalThis.navigator?.mediaDevices,
    PeerConnectionCtor = globalThis.RTCPeerConnection,
    MediaStreamCtor = globalThis.MediaStream,
    iceServers = WEBRTC_STUN_SERVERS,
    now = () => Date.now(),
    statusWriteTimeoutMs = CALL_STATUS_WRITE_TIMEOUT_MS,
    setTimer = globalThis.setTimeout,
    clearTimer = globalThis.clearTimeout,
    onIncomingCalls = () => {},
    onStateChange = () => {},
    notifyIncomingCall = async () => {}
}) {
    const activeIceServers = Array.isArray(iceServers) && iceServers.some(server => server?.urls)
        ? iceServers
        : WEBRTC_STUN_SERVERS;
    const resolveIceServers = typeof getIceServers === 'function' ? getIceServers : async () => activeIceServers;
    let hasTurnRelay = activeIceServers.some(server =>
        (Array.isArray(server.urls) ? server.urls : [server.urls]).some(url => typeof url === 'string' && /^turns?:/i.test(url))
    );
    let activeCall = null;
    let incomingUnsubscribe = null;
    let mountedUid = '';
    let incomingCalls = [];
    let handledNotificationAction = false;
    let lastCallState = {
        phase: 'idle',
        isVideo: false,
        isLocalVideoMode: false,
        isRemoteVideoMode: false,
        canToggleVideo: false,
        isMuted: false,
        isCameraEnabled: false,
        hasCamera: false,
        isScreenSharing: false,
        peerName: '',
        connectedAt: null,
        localStream: null,
        remoteStream: null
    };

    function currentUser() {
        return auth?.currentUser || null;
    }

    function report(patch) {
        const state = {
            ...(activeCall?.state || lastCallState),
            ...(activeCall ? {
                isVideo: activeCall.video === true || activeCall.remoteVideoModeEnabled === true || activeCall.remoteVideoActive === true,
                isLocalVideoMode: activeCall.video === true,
                isRemoteVideoMode: activeCall.remoteVideoModeEnabled === true,
                canToggleVideo: activeCall.videoSectionAvailable === true,
                isMuted: activeCall.muted === true,
                isCameraEnabled: activeCall.cameraEnabled === true,
                hasCamera: activeCall.hasCamera === true,
                isScreenSharing: Boolean(activeCall.screenStream),
                peerName: activeCall.peerName || '',
                peerUid: activeCall.role === 'caller' ? activeCall.calleeUid : activeCall.callerUid,
                connectedAt: activeCall.connectedAt || null,
                localStream: activeCall.previewStream || activeCall.localStream || null,
                remoteStream: activeCall.remoteStream || null
            } : {
                isVideo: false,
                isLocalVideoMode: false,
                isRemoteVideoMode: false,
                canToggleVideo: false,
                isMuted: false,
                isCameraEnabled: false,
                hasCamera: false,
                isScreenSharing: false,
                peerName: '',
                peerUid: lastCallState.peerUid || '',
                connectedAt: null,
                localStream: null,
                remoteStream: null
            }),
            ...patch
        };
        if (activeCall) activeCall.state = state;
        lastCallState = state;
        onStateChange(state);
    }

    function sendVideoMode(call) {
        const channel = call.controlChannel;
        if (activeCall !== call || channel?.readyState !== 'open') return;
        channel.send(JSON.stringify({ type: 'video-mode', enabled: call.video }));
    }

    function ensureAuthenticated() {
        const user = currentUser();
        if (!user?.uid || !normalizedEmail(user.email)) throw new Error('Für Anrufe ist ein angemeldetes Konto mit E-Mail-Adresse erforderlich.');
        if (mountedUid && mountedUid !== user.uid) throw new Error('Das angemeldete Konto hat sich geändert. Bitte öffne den Chat erneut.');
        return user;
    }

    function callReference(calleeUid, callId) {
        return realtime.ref(realtimeDb, `callInvites/${calleeUid}/${callId}`);
    }

    function signalReference(calleeUid, callId, senderUid) {
        return realtime.ref(realtimeDb, `callSignals/${calleeUid}/${callId}/${senderUid}`);
    }

    function clearActiveTimers(call) {
        clearTimer(call.ringTimer);
        clearTimer(call.disconnectTimer);
        call.ringTimer = null;
        call.disconnectTimer = null;
    }

    function isPeerConnected(peerConnection) {
        return peerConnection?.connectionState === 'connected' ||
            ['connected', 'completed'].includes(peerConnection?.iceConnectionState);
    }

    function scheduleConnectionTimeout(call) {
        clearTimer(call.ringTimer);
        call.ringTimer = null;
        if (isPeerConnected(call.peerConnection)) return;
        call.ringTimer = setTimer(() => {
            if (activeCall === call && !isPeerConnected(call.peerConnection)) {
                void finishCall(call, 'ended', 'Die Verbindung konnte nicht hergestellt werden. Prüfe deine Netzwerkverbindung; in restriktiven Netzwerken ist ein TURN-Relay erforderlich.');
            }
        }, RING_TIMEOUT_MS);
    }

    async function closePeer(call) {
        clearActiveTimers(call);
        for (const unsubscribe of call.unsubscribers.splice(0)) {
            try { unsubscribe(); } catch { /* Listener cleanup is best effort. */ }
        }
        for (const track of call.localStream?.getTracks?.() || []) track.stop();
        for (const track of call.screenStream?.getTracks?.() || []) {
            track.onended = null;
            if (track.readyState !== 'ended') track.stop();
        }
        call.screenStream = null;
        call.previewStream = null;
        call.localStream = null;
        call.peerConnection?.close?.();
        call.peerConnection = null;
        call.remoteStream = null;
        if (call.reference && call.callId && currentUser()?.uid === call.localUid) {
            void realtime.remove(signalReference(call.calleeUid, call.callId, call.localUid)).catch(() => {});
        }
        if (activeCall === call) activeCall = null;
    }

    async function writeSignal(call, candidate) {
        if (!call.signalWritesEnabled || !candidate || currentUser()?.uid !== call.localUid) return;
        const candidateRef = realtime.push(signalReference(call.calleeUid, call.callId, call.localUid));
        await realtime.set(candidateRef, {
            candidate: candidate.candidate,
            sdpMid: candidate.sdpMid || '',
            sdpMLineIndex: Number.isInteger(candidate.sdpMLineIndex) ? candidate.sdpMLineIndex : 0,
            createdAt: realtime.serverTimestamp()
        });
    }

    async function flushLocalCandidates(call) {
        call.signalWritesEnabled = true;
        const candidates = call.localCandidates.splice(0);
        for (const candidate of candidates) await writeSignal(call, candidate);
    }

    function watchRemoteCandidates(call, remoteUid) {
        if (call.remoteCandidatesUid === remoteUid) return;
        call.remoteCandidatesUid = remoteUid;
        const reference = signalReference(call.calleeUid, call.callId, remoteUid);
        const unsubscribe = realtime.onValue(reference, snapshot => {
            const values = snapshotValue(snapshot) || {};
            for (const [candidateId, candidate] of Object.entries(values)) {
                if (call.seenCandidateIds.has(candidateId) || !candidate?.candidate) continue;
                call.seenCandidateIds.add(candidateId);
                if (activeCall !== call || !call.peerConnection) continue;
                void call.peerConnection.addIceCandidate(candidate).catch(error => {
                    report({ phase: 'error', message: `Netzwerkverbindung konnte nicht aufgebaut werden: ${error.message}` });
                });
            }
        }, error => {
            report({ phase: 'error', message: `Anruf-Signalisierung fehlgeschlagen: ${error.message}` });
        });
        call.unsubscribers.push(unsubscribe);
    }

    async function endCallRecord(call, status) {
        if (!call.reference || currentUser()?.uid !== call.localUid) return;
        try {
            await realtime.update(call.reference, {
                status,
                updatedAt: realtime.serverTimestamp()
            });
            return true;
        } catch (error) {
            call.endStatusError = error;
            return false;
        }
    }

    async function finishCall(call, status, message = '') {
        if (activeCall !== call || call.finishing) return;
        call.finishing = true;
        if (status === 'ended' && !call.remoteHangupReceived && call.controlChannel?.readyState === 'open') {
            try {
                call.controlChannel.send('hangup');
            } catch (error) {
                console.warn('Direkter Auflegehinweis konnte nicht gesendet werden:', error);
            }
        }
        const statusWrite = endCallRecord(call, status);
        await closePeer(call);
        report({ phase: 'ended', status, message });
        let statusWriteTimedOut = false;
        let timeoutId;
        const statusWriteResult = await Promise.race([
            statusWrite,
            new Promise(resolve => {
                timeoutId = globalThis.setTimeout(() => {
                    statusWriteTimedOut = true;
                    resolve(false);
                }, Math.max(0, statusWriteTimeoutMs));
            })
        ]);
        globalThis.clearTimeout(timeoutId);
        const statusSaved = statusWriteResult === true;
        if (statusSaved) {
            await realtime.remove(signalReference(call.calleeUid, call.callId, call.localUid)).catch(() => {});
        }
        onIncomingCalls([]);
        report({
            phase: 'ended',
            status,
            message: statusSaved
                ? message
                : `${message} Lokal getrennt, aber der Endstatus wurde nicht an die Gegenseite bestätigt. ${statusWriteTimedOut
                    ? 'Firebase-RTDB hat nicht rechtzeitig geantwortet.'
                    : call.endStatusError
                        ? `Firebase-RTDB: ${describeWebRtcCallError(call.endStatusError)}`
                        : 'Prüfe Verbindung und Firebase-RTDB-Regeln.'}`
        });
    }

    async function createPeerConnection(call) {
        if (!PeerConnectionCtor) throw new Error('WebRTC wird von diesem Gerät nicht unterstützt.');
        const iceServers = await resolveIceServers();
        if (activeCall !== call) throw new Error('Der Anruf wurde abgebrochen.');
        if (!Array.isArray(iceServers) || iceServers.length === 0) throw new Error('Der TURN-Dienst hat keine gültigen ICE-Server zurückgegeben.');
        hasTurnRelay = iceServers.some(server =>
            (Array.isArray(server?.urls) ? server.urls : [server?.urls]).some(url => typeof url === 'string' && /^turns?:/i.test(url))
        );
        const peerConnection = new PeerConnectionCtor({ iceServers });
        call.peerConnection = peerConnection;
        const handleControlChannel = channel => {
            call.controlChannel = channel;
            channel.onmessage = event => {
                if (activeCall !== call) return;
                if (event.data === 'hangup') {
                    call.remoteHangupReceived = true;
                    void finishCall(call, 'ended', 'Dein Gegenüber hat den Anruf beendet.');
                    return;
                }
                let message;
                try {
                    message = JSON.parse(String(event.data));
                } catch {
                    return;
                }
                if (message?.type !== 'video-mode' || typeof message.enabled !== 'boolean') return;
                call.remoteVideoModeEnabled = message.enabled;
                report({
                    isVideo: call.video || call.remoteVideoModeEnabled,
                    isRemoteVideoMode: call.remoteVideoModeEnabled
                });
            };
            channel.onopen = () => sendVideoMode(call);
            sendVideoMode(call);
        };
        if (call.role === 'caller' && typeof peerConnection.createDataChannel === 'function') {
            handleControlChannel(peerConnection.createDataChannel('portal-call-control'));
        }
        peerConnection.ondatachannel = event => handleControlChannel(event.channel);
        peerConnection.onicecandidate = event => {
            if (!event.candidate || activeCall !== call) return;
            if (call.signalWritesEnabled) {
                void writeSignal(call, event.candidate).catch(error => {
                    report({ phase: 'error', message: `Netzwerkdaten konnten nicht gesendet werden: ${describeWebRtcCallError(error)}` });
                });
            } else {
                call.localCandidates.push(event.candidate.toJSON?.() || event.candidate);
            }
        };
        peerConnection.ontrack = event => {
            if (activeCall !== call) return;
            call.remoteStream = event.streams?.[0] || call.remoteStream;
            if (!call.remoteStream && event.track && typeof MediaStreamCtor === 'function') {
                call.remoteStream = new MediaStreamCtor();
            }
            if (event.track && call.remoteStream?.addTrack &&
                !call.remoteStream.getTracks?.().includes(event.track)) {
                call.remoteStream.addTrack(event.track);
            }
            if (event.track?.kind === 'video') {
                event.track.onunmute = () => {
                    if (activeCall !== call) return;
                    call.remoteVideoActive = true;
                    report({
                        isVideo: call.video || call.remoteVideoModeEnabled || call.remoteVideoActive,
                        remoteStream: call.remoteStream || null
                    });
                };
                event.track.onmute = () => {
                    if (activeCall !== call) return;
                    call.remoteVideoActive = false;
                    report({
                        isVideo: call.video || call.remoteVideoModeEnabled,
                        remoteStream: call.remoteStream || null
                    });
                };
            }
            const remoteTracks = call.remoteStream?.getTracks?.() || [event.track].filter(Boolean);
            console.info('[PortalCall] remote track received', {
                kind: event.track?.kind || '',
                readyState: event.track?.readyState || '',
                streamTrackKinds: remoteTracks.map(track => track.kind)
            });
            const connected = isPeerConnected(peerConnection);
            report({
                ...(connected ? { phase: 'connected', message: 'Verbunden.', connectedAt: call.connectedAt ||= now() } : {}),
                remoteStream: call.remoteStream || null,
                connectionState: peerConnection.connectionState,
                iceConnectionState: peerConnection.iceConnectionState
            });
        };
        const handleConnectionStateChange = () => {
            if (activeCall !== call) return;
            const connectionState = peerConnection.connectionState || '';
            const iceConnectionState = peerConnection.iceConnectionState || '';
            if (isPeerConnected(peerConnection)) {
                call.connectedAt ||= now();
                clearTimer(call.ringTimer);
                call.ringTimer = null;
                clearTimer(call.disconnectTimer);
                call.disconnectTimer = null;
                report({
                    phase: 'connected',
                    message: 'Verbunden.',
                    connectionState,
                    iceConnectionState,
                    connectedAt: call.connectedAt,
                    remoteStream: call.remoteStream || null
                });
                return;
            }
            if (connectionState === 'closed') return;
            if (['disconnected', 'failed'].includes(connectionState) || ['disconnected', 'failed'].includes(iceConnectionState)) {
                const message = hasTurnRelay
                    ? 'Verbindung unterbrochen – Wiederverbindung wird versucht …'
                    : 'Verbindung unterbrochen. In Mobilfunk- oder streng geschützten WLAN-Netzen ist ein TURN-Relay erforderlich.';
                report({ phase: 'reconnecting', connectionState, iceConnectionState, message });
                if (!call.disconnectTimer) {
                    call.disconnectTimer = setTimer(() => {
                        if (activeCall === call && !isPeerConnected(peerConnection)) {
                            void finishCall(call, 'ended', hasTurnRelay
                                ? 'Die Verbindung konnte nicht wiederhergestellt werden.'
                                : 'Die direkte Verbindung ist fehlgeschlagen. Bitte einen TURN-Relay-Server konfigurieren und erneut anrufen.');
                        }
                    }, DISCONNECT_GRACE_MS);
                }
            }
        };
        peerConnection.onconnectionstatechange = handleConnectionStateChange;
        peerConnection.oniceconnectionstatechange = handleConnectionStateChange;
        return peerConnection;
    }

    function ensureVideoTransceiver(call) {
        const peerConnection = call.peerConnection;
        const transceiver = peerConnection?.getTransceivers?.().find(item =>
            item.receiver?.track?.kind === 'video' || item.kind === 'video'
        );
        if (transceiver) {
            call.videoTransceiver = transceiver;
            call.videoSender = transceiver.sender || null;
            return transceiver;
        }
        if (call.role === 'callee' && !call.videoSectionAvailable) return null;
        if (typeof peerConnection?.addTransceiver !== 'function') return null;
        call.videoTransceiver = peerConnection.addTransceiver('video', { direction: 'sendrecv' });
        call.videoSender = call.videoTransceiver?.sender || null;
        return call.videoTransceiver;
    }

    async function acquireCallMedia(call) {
        if (!mediaDevices?.getUserMedia) {
            if (!call.video) throw new Error('Mikrofonzugriff wird von diesem Gerät nicht unterstützt.');
            call.localStream = null;
            call.hasCamera = false;
            call.cameraEnabled = false;
            ensureVideoTransceiver(call);
            report({
                hasCamera: false,
                isCameraEnabled: false,
                message: 'Videoanruf ohne eigenes Kamerabild – du kannst dein Gegenüber trotzdem sehen.'
            });
            console.info('[PortalCall] local media APIs unavailable; continuing receive-only');
            return;
        }
        let stream;
        try {
            stream = await mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                video: call.video ? { facingMode: 'user' } : false
            });
        } catch (error) {
            if (!call.video) throw error;
            try {
                stream = await mediaDevices.getUserMedia({
                    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                    video: false
                });
            } catch (audioError) {
                throw audioError?.name === 'NotAllowedError' ? audioError : error;
            }
            call.cameraError = error;
        }
        if (activeCall !== call) {
            for (const track of stream.getTracks?.() || []) track.stop();
            throw new Error('Der Anruf wurde abgebrochen.');
        }
        call.localStream = stream;
        for (const track of call.localStream.getAudioTracks?.() || []) call.peerConnection.addTrack(track, call.localStream);
        const videoTrack = call.localStream.getVideoTracks?.()[0] || null;
        call.hasCamera = Boolean(videoTrack);
        call.cameraEnabled = Boolean(videoTrack);
        ensureVideoTransceiver(call);
        if (videoTrack) {
            if (call.videoSender?.replaceTrack) {
                await call.videoSender.replaceTrack(videoTrack);
            } else {
                call.videoSender = call.peerConnection.addTrack(videoTrack, call.localStream);
            }
        }
        report({
            localStream: call.localStream,
            isVideo: call.video,
            hasCamera: call.hasCamera,
            isCameraEnabled: call.cameraEnabled,
            ...(call.video && !call.hasCamera
                ? { message: 'Videoanruf ohne eigenes Kamerabild – du kannst dein Gegenüber trotzdem sehen.' }
                : {})
        });
        console.info('[PortalCall] local media ready', {
            videoRequested: call.video,
            cameraAvailable: call.hasCamera,
            audioTrackCount: call.localStream?.getAudioTracks?.().length || 0,
            videoTrackCount: call.localStream?.getVideoTracks?.().length || 0,
            videoTransceiverDirection: call.videoTransceiver?.direction || ''
        });
    }

    function listenForCallerStatus(call) {
        let answerApplied = false;
        const unsubscribe = realtime.onValue(call.reference, snapshot => {
            const data = snapshotValue(snapshot);
            if (!data || activeCall !== call) return;
            if (data.status === 'accepted' && !answerApplied && data.answer) {
                answerApplied = true;
                clearTimer(call.ringTimer);
                call.ringTimer = null;
                void call.peerConnection.setRemoteDescription(data.answer).then(async () => {
                    await flushLocalCandidates(call);
                    watchRemoteCandidates(call, call.calleeUid);
                    report({ phase: 'connecting', status: 'accepted', message: 'Anruf angenommen – Verbindung wird aufgebaut …' });
                    scheduleConnectionTimeout(call);
                }).catch(error => {
                    void finishCall(call, 'ended', `Anruf konnte nicht verbunden werden: ${error.message}`);
                });
                return;
            }
            if (TERMINAL_STATUSES.has(data.status)) {
                const message = data.status === 'rejected' ? 'Der Anruf wurde abgelehnt.' :
                    data.status === 'expired' ? 'Der Anruf wurde nicht angenommen.' :
                        data.status === 'ended' ? 'Dein Gegenüber hat den Anruf beendet.' : 'Der Anruf wurde beendet.';
                void closePeer(call).then(() => report({ phase: 'ended', status: data.status, message }));
            }
        }, error => {
            report({ phase: 'error', message: `Anrufstatus konnte nicht gelesen werden: ${describeWebRtcCallError(error)}` });
        });
        call.unsubscribers.push(unsubscribe);
    }

    function listenForCalleeStatus(call) {
        const unsubscribe = realtime.onValue(call.reference, snapshot => {
            const data = snapshotValue(snapshot);
            if (!data || activeCall !== call || !TERMINAL_STATUSES.has(data.status)) return;
            const message = data.status === 'rejected' ? 'Der Anruf wurde abgelehnt.' :
                data.status === 'expired' ? 'Der Anruf wurde nicht angenommen.' :
                    data.status === 'ended' ? 'Dein Gegenüber hat den Anruf beendet.' : 'Der Anruf wurde beendet.';
            void closePeer(call).then(() => report({ phase: 'ended', status: data.status, message }));
        }, error => {
            report({ phase: 'error', message: `Anrufstatus konnte nicht gelesen werden: ${describeWebRtcCallError(error)}` });
        });
        call.unsubscribers.push(unsubscribe);
    }

    async function startCall({ roomId, peer, video = false }) {
        const user = ensureAuthenticated();
        if (activeCall) throw new Error('Es läuft bereits ein Anruf.');
        const callerEmail = normalizedEmail(user.email);
        const calleeEmail = normalizedEmail(peer?.email);
        const calleeUid = typeof peer?.id === 'string' ? peer.id : typeof peer?.uid === 'string' ? peer.uid : '';
        if (!calleeUid || calleeUid === user.uid || !calleeEmail || roomId !== canonicalDirectRoomId(callerEmail, calleeEmail)) {
            throw new Error('Anrufe sind nur zwischen den beiden Teilnehmenden eines privaten Direkt-Chats verfügbar.');
        }

        const inviteParent = realtime.ref(realtimeDb, `callInvites/${calleeUid}`);
        const invite = realtime.push(inviteParent);
        const call = {
            callId: invite.key,
            calleeUid,
            callerUid: user.uid,
            localUid: user.uid,
            reference: invite,
            role: 'caller',
            roomId,
            video: video === true,
            videoSectionAvailable: true,
            remoteVideoModeEnabled: false,
            remoteVideoActive: false,
            peerName: peer.name || peer.email,
            muted: false,
            cameraEnabled: video === true,
            hasCamera: false,
            videoTransceiver: null,
            localCandidates: [],
            seenCandidateIds: new Set(),
            unsubscribers: [],
            signalWritesEnabled: false,
            remoteCandidatesUid: '',
            screenStream: null,
            previewStream: null,
            state: { phase: 'starting', isMuted: false, isCameraEnabled: video === true }
        };
        activeCall = call;
        report({ phase: 'starting', isVideo: call.video, message: call.video ? 'Mikrofon und Kamera werden vorbereitet …' : 'Mikrofon wird vorbereitet …' });
        try {
            await createPeerConnection(call);
            await acquireCallMedia(call);
            if (activeCall !== call) throw new Error('Der Anruf wurde abgebrochen.');
            const offer = await call.peerConnection.createOffer();
            await call.peerConnection.setLocalDescription(offer);
            if (activeCall !== call) throw new Error('Der Anruf wurde abgebrochen.');
            await realtime.set(call.reference, {
                callerUid: user.uid,
                callerEmail: user.email,
                calleeUid,
                calleeEmail: peer.email,
                roomId,
                offer: { type: call.peerConnection.localDescription.type, sdp: call.peerConnection.localDescription.sdp },
                status: 'ringing',
                createdAt: realtime.serverTimestamp(),
                expiresAt: now() + RING_TIMEOUT_MS
            });
            call.inviteCreated = true;
            if (activeCall !== call || call.cancelled) {
                await endCallRecord(call, 'cancelled');
                await realtime.remove(signalReference(call.calleeUid, call.callId, call.localUid)).catch(() => {});
                throw new Error('Der Anruf wurde abgebrochen.');
            }
            report({ phase: 'ringing', status: 'ringing', message: `Rufe ${peer.name || peer.email} an …` });
            listenForCallerStatus(call);
            if (activeCall === call && call.state.phase === 'ringing') {
                call.ringTimer = setTimer(() => {
                    if (activeCall === call) void finishCall(call, 'expired', 'Der Anruf wurde nicht angenommen.');
                }, RING_TIMEOUT_MS);
            }
            void Promise.resolve()
                .then(() => notifyIncomingCall({ callId: call.callId, callerUid: user.uid, calleeUid, roomId, video: call.video }))
                .catch(() => {});
            return { callId: call.callId };
        } catch (error) {
            if (activeCall === call) {
                await closePeer(call);
                report({ phase: 'error', message: describeWebRtcCallError(error) });
            }
            throw error;
        }
    }

    async function acceptCall(invite) {
        const user = ensureAuthenticated();
        if (activeCall) throw new Error('Es läuft bereits ein Anruf.');
        if (!invite?.id || !invite.data || invite.data.status !== 'ringing' || invite.data.calleeUid !== user.uid || invite.data.expiresAt <= now()) {
            throw new Error('Diese Anrufeinladung ist abgelaufen oder nicht mehr gültig.');
        }
        if (invite.data.calleeEmail !== user.email || invite.data.roomId !== canonicalDirectRoomId(invite.data.callerEmail, invite.data.calleeEmail)) {
            throw new Error('Die Anrufeinladung gehört nicht zu diesem privaten Direkt-Chat.');
        }
        const call = {
            callId: invite.id,
            calleeUid: user.uid,
            callerUid: invite.data.callerUid,
            localUid: user.uid,
            reference: callReference(user.uid, invite.id),
            role: 'callee',
            roomId: invite.data.roomId,
            video: hasVideoTrackInSdp(invite.data.offer?.sdp),
            videoSectionAvailable: hasVideoMediaSection(invite.data.offer?.sdp),
            remoteVideoModeEnabled: false,
            remoteVideoActive: false,
            peerName: invite.data.callerEmail || 'Mitglied',
            muted: false,
            cameraEnabled: hasVideoTrackInSdp(invite.data.offer?.sdp),
            hasCamera: false,
            videoTransceiver: null,
            localCandidates: [],
            seenCandidateIds: new Set(),
            unsubscribers: [],
            signalWritesEnabled: false,
            remoteCandidatesUid: '',
            screenStream: null,
            previewStream: null,
            state: {
                phase: 'answering',
                isMuted: false,
                isCameraEnabled: hasVideoTrackInSdp(invite.data.offer?.sdp)
            }
        };
        activeCall = call;
        report({ phase: 'answering', isVideo: call.video, message: call.video ? 'Mikrofon und Kamera werden vorbereitet …' : 'Mikrofon wird vorbereitet …' });
        try {
            await createPeerConnection(call);
            await acquireCallMedia(call);
            await call.peerConnection.setRemoteDescription(invite.data.offer);
            if (call.videoSectionAvailable && !call.videoSender) {
                call.videoTransceiver = call.peerConnection.getTransceivers?.()
                    .find(transceiver => transceiver.receiver?.track?.kind === 'video' || transceiver.kind === 'video') || null;
                call.videoSender = call.videoTransceiver?.sender || null;
            }
            const answer = await call.peerConnection.createAnswer();
            await call.peerConnection.setLocalDescription(answer);
            await realtime.update(call.reference, {
                status: 'accepted',
                answer: { type: call.peerConnection.localDescription.type, sdp: call.peerConnection.localDescription.sdp },
                updatedAt: realtime.serverTimestamp()
            });
            call.inviteCreated = true;
            watchRemoteCandidates(call, call.callerUid);
            await flushLocalCandidates(call);
            listenForCalleeStatus(call);
            report({ phase: 'connecting', status: 'accepted', message: 'Anruf angenommen – Verbindung wird aufgebaut …' });
            scheduleConnectionTimeout(call);
            return { callId: call.callId };
        } catch (error) {
            if (activeCall === call) {
                await closePeer(call);
                report({ phase: 'error', message: describeWebRtcCallError(error) });
            }
            throw error;
        }
    }

    async function declineCall(invite) {
        const user = ensureAuthenticated();
        if (!invite?.id || invite.data?.calleeUid !== user.uid || invite.data?.status !== 'ringing') return;
        await realtime.update(callReference(user.uid, invite.id), {
            status: 'rejected',
            updatedAt: realtime.serverTimestamp()
        });
        onIncomingCalls([]);
    }

    function toggleMicrophone() {
        if (!activeCall) throw new Error('Es läuft kein Anruf.');
        const tracks = activeCall.localStream?.getAudioTracks?.() || [];
        if (!tracks.length) throw new Error('Das Mikrofon ist in diesem Anruf nicht verfügbar.');
        activeCall.muted = !activeCall.muted;
        tracks.forEach(track => { track.enabled = !activeCall.muted; });
        report({ isMuted: activeCall.muted });
        return activeCall.muted;
    }

    async function setVideoMode(enabled) {
        const call = activeCall;
        if (!call) throw new Error('Es läuft kein Anruf.');
        if (call.video === enabled) return enabled;
        if (!call.videoSectionAvailable || !call.videoSender?.replaceTrack) {
            throw new Error('Für diesen Anruf wurde keine Videospur ausgehandelt. Beende den Anruf und starte ihn als Videoanruf neu.');
        }

        if (enabled) {
            let cameraStream = null;
            let cameraTrack = null;
            if (mediaDevices?.getUserMedia) {
                try {
                    cameraStream = await mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user' } });
                    cameraTrack = cameraStream.getVideoTracks?.()[0] || null;
                    if (!cameraTrack) {
                        for (const track of cameraStream.getTracks?.() || []) track.stop();
                        cameraStream = null;
                    }
                } catch (error) {
                    console.warn('[PortalCall] video mode enabled without a local camera', error);
                }
            }
            if (activeCall !== call) {
                for (const track of cameraStream?.getTracks?.() || []) track.stop();
                throw new Error('Der Anruf wurde während des Kamerawechsels beendet.');
            }
            try {
                await call.videoSender.replaceTrack(cameraTrack);
            } catch (error) {
                for (const track of cameraStream?.getTracks?.() || []) track.stop();
                throw error;
            }
            if (cameraTrack) {
                if (!call.localStream?.addTrack) {
                    for (const track of cameraStream?.getTracks?.() || []) track.stop();
                    throw new Error('Das lokale Audiomedium ist nicht verfügbar; Video kann nicht hinzugefügt werden.');
                }
                call.localStream.addTrack(cameraTrack);
                call.hasCamera = true;
                call.cameraEnabled = true;
            } else {
                call.hasCamera = false;
                call.cameraEnabled = false;
            }
            call.video = true;
            call.videoCameraStream = cameraStream;
            sendVideoMode(call);
            report({
                isVideo: true,
                isLocalVideoMode: true,
                hasCamera: call.hasCamera,
                isCameraEnabled: call.cameraEnabled,
                localStream: call.localStream,
                message: call.hasCamera
                    ? 'Videoanruf gestartet.'
                    : 'Videoanruf gestartet. Deine Kamera ist nicht verfügbar; du kannst dein Gegenüber trotzdem sehen.'
            });
            return true;
        }

        if (call.screenStream) await stopScreenShare(call);
        await call.videoSender.replaceTrack(null);
        for (const track of call.localStream?.getVideoTracks?.() || []) {
            if (track.readyState !== 'ended') track.stop();
            call.localStream?.removeTrack?.(track);
        }
        for (const track of call.videoCameraStream?.getTracks?.() || []) {
            if (track.readyState !== 'ended') track.stop();
        }
        call.videoCameraStream = null;
        call.hasCamera = false;
        call.cameraEnabled = false;
        call.video = false;
        sendVideoMode(call);
        report({
            isVideo: call.remoteVideoModeEnabled || call.remoteVideoActive,
            isLocalVideoMode: false,
            hasCamera: false,
            isCameraEnabled: false,
            localStream: call.localStream,
            message: 'Sprachanruf fortgesetzt.'
        });
        return false;
    }

    function toggleCamera() {
        if (!activeCall?.video) throw new Error('Aktiviere zuerst den Videoanruf.');
        if (!activeCall.hasCamera) throw new Error('Für diesen Anruf ist keine Kamera verfügbar.');
        const tracks = activeCall.localStream?.getVideoTracks?.() || [];
        if (!tracks.length) throw new Error('Die Kamera ist in diesem Anruf nicht verfügbar.');
        activeCall.cameraEnabled = !activeCall.cameraEnabled;
        tracks.forEach(track => { track.enabled = activeCall.cameraEnabled; });
        report({ isCameraEnabled: activeCall.cameraEnabled });
        return activeCall.cameraEnabled;
    }

    async function stopScreenShare(call) {
        if (activeCall !== call || !call.screenStream) return false;
        const cameraTrack = call.localStream?.getVideoTracks?.()[0] || null;
        const sender = call.videoSender ||
            call.peerConnection?.getSenders?.().find(item => item.track?.kind === 'video');
        if (!sender?.replaceTrack) {
            throw new Error('Die Videospur kann nach der Bildschirmfreigabe nicht wiederhergestellt werden.');
        }
        await sender.replaceTrack(cameraTrack);
        const screenStream = call.screenStream;
        call.screenStream = null;
        call.previewStream = null;
        for (const track of screenStream.getTracks?.() || []) {
            track.onended = null;
            if (track.readyState !== 'ended') track.stop();
        }
        report({
            isScreenSharing: false,
            localStream: call.localStream,
            message: cameraTrack
                ? 'Bildschirmfreigabe beendet.'
                : 'Bildschirmfreigabe beendet. Du siehst dein Gegenüber ohne eigenes Kamerabild.'
        });
        return false;
    }

    async function toggleScreenShare() {
        const call = activeCall;
        if (!call?.video) throw new Error('Aktiviere zuerst den Videoanruf, um den Bildschirm zu teilen.');
        if (call.screenStream) return stopScreenShare(call);
        if (typeof mediaDevices?.getDisplayMedia !== 'function') {
            throw new Error('Bildschirmfreigabe wird von diesem Gerät oder Browser nicht unterstützt.');
        }
        const screenStream = await mediaDevices.getDisplayMedia({ video: true, audio: false });
        const screenTrack = screenStream.getVideoTracks?.()[0];
        if (!screenTrack) {
            for (const track of screenStream.getTracks?.() || []) track.stop();
            throw new Error('Das Gerät hat keine Bildschirmspur bereitgestellt.');
        }
        if (activeCall !== call) {
            for (const track of screenStream.getTracks?.() || []) track.stop();
            throw new Error('Der Anruf wurde während der Bildschirmfreigabe beendet.');
        }
        const sender = call.videoSender ||
            call.peerConnection?.getSenders?.().find(item => item.track?.kind === 'video');
        if (!sender?.replaceTrack) {
            for (const track of screenStream.getTracks?.() || []) track.stop();
            throw new Error('Der Bildschirm kann in diesem Anruf nicht geteilt werden.');
        }
        try {
            await sender.replaceTrack(screenTrack);
        } catch (error) {
            for (const track of screenStream.getTracks?.() || []) track.stop();
            throw error;
        }
        if (activeCall !== call) {
            for (const track of screenStream.getTracks?.() || []) track.stop();
            throw new Error('Der Anruf wurde während der Bildschirmfreigabe beendet.');
        }
        call.screenStream = screenStream;
        call.previewStream = screenStream;
        screenTrack.onended = () => {
            if (activeCall !== call || !call.screenStream) return;
            void stopScreenShare(call).catch(error => {
                report({ message: `Bildschirmfreigabe konnte nicht beendet werden: ${error.message}` });
            });
        };
        report({ isScreenSharing: true, localStream: screenStream, message: 'Bildschirm wird geteilt.' });
        return true;
    }

    async function switchCamera() {
        const call = activeCall;
        if (!call?.video) throw new Error('Aktiviere zuerst den Videoanruf.');
        if (call.screenStream) throw new Error('Beende zuerst die Bildschirmfreigabe, bevor du die Kamera wechselst.');
        if (!call.hasCamera) throw new Error('Für diesen Anruf ist keine Kamera verfügbar.');
        const currentTrack = call.localStream?.getVideoTracks?.()[0];
        if (!currentTrack) throw new Error('Die Kamera ist in diesem Anruf nicht verfügbar.');

        const currentSettings = currentTrack.getSettings?.() || {};
        let videoDevices = [];
        try {
            videoDevices = (await mediaDevices.enumerateDevices?.() || [])
                .filter(device => device.kind === 'videoinput' && device.deviceId);
        } catch { /* Facing mode is used when the device list is unavailable. */ }
        const currentIndex = videoDevices.findIndex(device => device.deviceId === currentSettings.deviceId);
        const nextDevice = videoDevices.length > 1 && currentIndex >= 0
            ? videoDevices[(currentIndex + 1) % videoDevices.length]
            : null;
        const nextFacingMode = currentSettings.facingMode === 'environment' ? 'user' : 'environment';
        const videoConstraints = nextDevice
            ? { deviceId: { exact: nextDevice.deviceId } }
            : { facingMode: { ideal: nextFacingMode } };
        const cameraStream = await mediaDevices.getUserMedia({ audio: false, video: videoConstraints });
        const nextTrack = cameraStream.getVideoTracks?.()[0];
        if (!nextTrack) {
            for (const track of cameraStream.getTracks?.() || []) track.stop();
            throw new Error('Das Gerät hat keine zweite Kamera bereitgestellt.');
        }
        if (activeCall !== call) {
            for (const track of cameraStream.getTracks?.() || []) track.stop();
            throw new Error('Der Anruf wurde während des Kamerazwechsels beendet.');
        }

        const sender = call.videoSender ||
            call.peerConnection?.getSenders?.().find(item => item.track?.kind === 'video');
        if (!sender?.replaceTrack) {
            for (const track of cameraStream.getTracks?.() || []) track.stop();
            throw new Error('Die Kamera kann in diesem Anruf nicht gewechselt werden.');
        }
        try {
            await sender.replaceTrack(nextTrack);
        } catch (error) {
            for (const track of cameraStream.getTracks?.() || []) track.stop();
            throw error;
        }

        nextTrack.enabled = call.cameraEnabled;
        call.localStream.removeTrack(currentTrack);
        call.localStream.addTrack(nextTrack);
        currentTrack.stop();
        report({ localStream: call.localStream });
        return nextTrack.getSettings?.().deviceId || nextDevice?.deviceId || nextFacingMode;
    }

    async function hangup() {
        if (!activeCall) return;
        const call = activeCall;
        if (!call.inviteCreated) {
            call.cancelled = true;
            await closePeer(call);
            report({ phase: 'ended', status: 'cancelled', message: 'Anruf beendet.' });
            return;
        }
        const status = call.role === 'caller' && call.state.phase === 'ringing' ? 'cancelled' : 'ended';
        await finishCall(call, status, 'Anruf beendet.');
    }

    async function processIncoming(value) {
        const user = currentUser();
        if (!user?.uid) return;
        const entries = Object.entries(value || {}).map(([id, data]) => ({ id, data }))
            .filter(invite => invite.data?.calleeUid === user.uid && invite.data?.status === 'ringing' &&
                invite.data?.expiresAt > now() && invite.data?.roomId === canonicalDirectRoomId(invite.data?.callerEmail, invite.data?.calleeEmail))
            .sort((left, right) => (left.data.createdAt || 0) - (right.data.createdAt || 0));
        incomingCalls = entries;
        onIncomingCalls(incomingCalls);
        if (!handledNotificationAction && entries.length) {
            const params = new URLSearchParams(globalThis.location?.search || '');
            const action = params.get('callAction');
            const callId = params.get('callId');
            const invite = ['answer', 'decline'].includes(action)
                ? entries.find(candidate => candidate.id === callId)
                : null;
            if (invite) {
                handledNotificationAction = true;
                try {
                    const targetUrl = new URL(globalThis.location.href);
                    targetUrl.searchParams.delete('callAction');
                    targetUrl.searchParams.delete('callId');
                    globalThis.history?.replaceState(globalThis.history.state, '', targetUrl.href);
                } catch { /* Notification actions still work when the current URL cannot be rewritten. */ }
                const actionPromise = action === 'answer' ? acceptCall(invite) : declineCall(invite);
                void actionPromise.catch(error => report({ phase: 'error', message: describeWebRtcCallError(error) }));
            }
        }
        for (const [id, data] of Object.entries(value || {})) {
            if (data?.calleeUid === user.uid && data?.status === 'ringing' && data?.expiresAt <= now()) {
                void realtime.update(callReference(user.uid, id), {
                    status: 'expired',
                    updatedAt: realtime.serverTimestamp()
                }).catch(() => {});
            }
            if (TERMINAL_STATUSES.has(data?.status) && Number.isFinite(data?.updatedAt) && now() - data.updatedAt > 24 * 60 * 60 * 1000) {
                void (async () => {
                    await realtime.remove(signalReference(user.uid, id, data.callerUid));
                    await realtime.remove(signalReference(user.uid, id, user.uid));
                    await realtime.remove(callReference(user.uid, id));
                })().catch(() => {});
            }
        }
    }

    function start() {
        const user = currentUser();
        if (!user?.uid) throw new Error('Bitte melde dich an, um Anrufe zu empfangen.');
        if (incomingUnsubscribe && mountedUid === user.uid) return;
        stopIncomingListener();
        mountedUid = user.uid;
        incomingUnsubscribe = realtime.onValue(realtime.ref(realtimeDb, `callInvites/${user.uid}`), snapshot => {
            void processIncoming(snapshotValue(snapshot));
        }, error => {
            report({ phase: 'error', message: `Eingehende Anrufe konnten nicht geladen werden: ${describeWebRtcCallError(error)}` });
        });
    }

    function stopIncomingListener() {
        incomingUnsubscribe?.();
        incomingUnsubscribe = null;
        mountedUid = '';
        incomingCalls = [];
        onIncomingCalls([]);
    }

    async function destroy() {
        stopIncomingListener();
        if (activeCall) await finishCall(activeCall, activeCall.role === 'caller' && activeCall.state.phase === 'ringing' ? 'cancelled' : 'ended', 'Anruf wegen Verlassen des Chats beendet.');
    }

    return {
        acceptCall,
        declineCall,
        destroy,
        getIncomingCalls: () => incomingCalls,
        getState: () => activeCall ? {
            ...(activeCall.state || lastCallState),
            isVideo: activeCall.video === true || activeCall.remoteVideoModeEnabled === true || activeCall.remoteVideoActive === true,
            isLocalVideoMode: activeCall.video === true,
            isRemoteVideoMode: activeCall.remoteVideoModeEnabled === true,
            canToggleVideo: activeCall.videoSectionAvailable === true,
            isMuted: activeCall.muted === true,
            isCameraEnabled: activeCall.cameraEnabled === true,
            hasCamera: activeCall.hasCamera === true,
            isScreenSharing: Boolean(activeCall.screenStream),
            peerName: activeCall.peerName || '',
            peerUid: activeCall.role === 'caller' ? activeCall.calleeUid : activeCall.callerUid,
            connectedAt: activeCall.connectedAt || null,
            localStream: activeCall.previewStream || activeCall.localStream || null,
            remoteStream: activeCall.remoteStream || null
        } : lastCallState,
        hangup,
        start,
        startCall,
        setVideoMode,
        toggleScreenShare,
        switchCamera,
        toggleCamera,
        toggleMicrophone
    };
}