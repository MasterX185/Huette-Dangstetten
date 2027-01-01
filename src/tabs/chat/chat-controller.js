import { getDMId, getInitialChatRoom, isValidChatChannelName, isValidChatDocumentId } from './chat-rooms.js';
import { markChatMessagesCommitted, mergeChatMessagesById } from './chat-message-state.mjs';
import { createChatRepository } from './repositories/chat-repository.js';
import { createChatService } from './services/chat-service.js';
import { createPortalPresenceService } from '../../core/presence-service.js';
import { createChatReportService } from './services/chat-report-service.js';
import { createChatView } from './ui/chat-view.js';
import { createVoiceMessageRecorder } from './services/voice-message-recorder.mjs';
import { createVoiceMessageSendGuard } from './services/voice-message-sender.mjs';
import { createSharedChatMessageSendGuard } from './services/chat-message-sender.mjs';
import { createChatGifSearchService, reportChatGifAnalytics } from './services/chat-gif-search.mjs';
import { createWebRtcCallService, describeWebRtcCallError } from './services/webrtc-call-service.mjs';
import { createTurnIceServerProvider } from './services/turn-credentials.mjs';
import { subscribeToChatRealtimeRefresh } from './services/chat-realtime-refresh.mjs';
import { createCallPushNotifier } from '../../core/call-push-notifier.mjs';


function getTimestampParts(timestamp) {
    if (typeof timestamp?.seconds === 'number' && typeof timestamp?.nanoseconds === 'number') {
        return [timestamp.seconds, timestamp.nanoseconds];
    }
    const date = timestamp?.toDate ? timestamp.toDate() : timestamp instanceof Date ? timestamp : null;
    if (!date || Number.isNaN(date.getTime())) return null;
    const milliseconds = date.getTime();
    return [Math.floor(milliseconds / 1000), (milliseconds % 1000) * 1_000_000];
}

function compareTimestamps(value, reference) {
    const first = getTimestampParts(value);
    const second = getTimestampParts(reference);
    if (!first || !second) return null;
    if (first[0] !== second[0]) return first[0] > second[0] ? 1 : -1;
    if (first[1] !== second[1]) return first[1] > second[1] ? 1 : -1;
    return 0;
}

function encodeRealtimeKey(value) {
    return encodeURIComponent(String(value || '')).replace(/[.#$\[\]]/g, character =>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    );
}

export function createChatController(dependencies) {
    const {
        auth,
        db,
        realtimeDb,
        firestore,
        realtime,
        mediaHelpers,
        escapeHtml,
        getAvatarMarkup,
        renderTagsHtml,
        renderUserProfileBadge,
        dispatchNotifications,
        uploadImage,
        uploadMedia,
        isSupportedImageFile,
        isSupportedVideoFile,
        Capacitor,
        getNativeSpeechTranscript,
        setMobileChatOpen,
        markChatRoomRead,
        toggleUserTag,
        deleteTag,
        signal,
        initialRoomId = '',
        workerBaseUrl,
        fetchImpl,
        getCurrentAppTab = () => 'chat',
        homeUnreadCounts = new Map()
    } = dependencies;
    const repository = createChatRepository({ db, firestore });
    const service = createChatService({
        repository,
        getCurrentUser: () => auth.currentUser,
        getProfile: dependencies.getProfile,
        getUsers: dependencies.getUsers,
        getTags: dependencies.getTags,
        dispatchNotifications,
        mediaLifecycle: dependencies.mediaLifecycle
    });
    const reportService = createChatReportService({
        workerBaseUrl,
        getCurrentUser: () => auth.currentUser,
        fetchImpl
    });
    const chatGifSearchService = createChatGifSearchService({
        workerBaseUrl,
        getCurrentUser: () => auth.currentUser,
        fetchImpl
    });
    const root = dependencies.root || document.getElementById('tab-chat-content');
    const getElement = selector => root?.querySelector(selector) || document.querySelector(selector);
    const state = {
        currentRoom: initialRoomId || 'global',
        roomSelected: false,
        messages: [],
        polls: [],
        profile: dependencies.getProfile?.() || null,
        users: dependencies.getUsers?.() || [],
        tags: dependencies.getTags?.() || [],
        roomReadReceiptsByUid: new Map(),
        messageReadByReaders: new Map(),
        messageReactions: new Map(),
        pollVotesById: new Map(),
        typingUserIds: new Set(),
        messageUnsubscribers: new Map(),
        reactionUnsubscribers: new Map(),
        pollVoteUnsubscribers: new Map(),
        latestMessageIds: new Set(),
        optimisticDeletedMessageIds: new Set(),
        pendingMessageExistenceChecks: new Set(),
        messageExistenceCheckInFlight: new Set(),
        oldestCursor: null,
        hasOlderMessages: false,
        loadingOlderMessages: false,
        hasLoadedMessages: false,
        replyingTo: null,
        openReactionPickerMessageId: null,
        lastAcknowledgedReadKeyByRoom: new Map(),
        acknowledgedLegacyReadByKeys: new Set(),
        pendingLegacyReadByKeys: new Set(),
        readReceiptsPermissionDenied: false,
        latestMessageTimestamp: null,
        incomingCall: null,
        callState: { phase: 'idle' },
        destroyed: false
    };
    const featureAbort = new AbortController();
    if (signal?.aborted) featureAbort.abort();
    else signal?.addEventListener('abort', () => featureAbort.abort(), { once: true });
    const reconcileCommittedMessages = event => {
        if (event.detail?.uid !== currentUser()?.uid || !state.roomSelected) return;
        const nextMessages = markChatMessagesCommitted(state.messages, state.currentRoom, event.detail.paths);
        if (nextMessages === state.messages) return;
        state.messages = nextMessages;
        renderTimeline();
    };
    globalThis.addEventListener?.('portal:write-committed', reconcileCommittedMessages, { signal: featureAbort.signal });
    globalThis.addEventListener?.('portal:write-synced', reconcileCommittedMessages, { signal: featureAbort.signal });
    const timers = new Set();
    const presence = dependencies.presenceService || createPortalPresenceService({ auth, realtimeDb, realtime });
    const view = createChatView({ root, mediaHelpers, escapeHtml, getAvatarMarkup, renderTagsHtml });
    const unsubscribePresence = presence.subscribe?.(() => {
        if (state.destroyed) return;
        renderPresence();
        renderRooms();
    });
    let activeMessageUnsubscribe = null;
    let activeRealtimeMessageRefreshUnsubscribe = null;
    let activeReadReceiptsUnsubscribe = null;
    let activePollUnsubscribe = null;
    let activeTypingUnsubscribe = null;
    let currentTypingRef = null;
    let typingTimeout = null;
    let warnedInvalidMessageDocumentId = false;
    let selectedPollImageFile = null;
    let selectedPollImagePreviewUrl = '';
    let activeSpeechRecognition = null;
    let activeVoiceRecorder = null;
    let voiceRecordingTimer = null;
    let voiceDraft = null;
    let voicePreviewUrl = '';
    let activeChatMediaType = 'gif';
    let activeChatMediaItems = new Map();
    let activeChatMediaSearchAbort = null;
    let activeChatMediaRequest = 0;
    let chatMediaSearchTimer = null;
    let previousSwitchChatRoom = window.switchChatRoom;
    let previousPortalChat = window.portalChat;
    const ownsCallService = !dependencies.callService;
    const calls = dependencies.callService || createWebRtcCallService({
        auth,
        realtimeDb,
        realtime,
        getIceServers: createTurnIceServerProvider({
            workerBaseUrl,
            getCurrentUser: currentUser,
            fetchImpl
        }),
        notifyIncomingCall: createCallPushNotifier({
            getCurrentUser: () => auth.currentUser,
            dispatchNotifications,
            onResult: result => {
                if (result?.pushErrors?.length) {
                    setStatus(`Anruf läuft, aber der Push konnte nicht zugestellt werden: ${result.pushErrors[0].message}`);
                } else if (result?.pushEnabledRecipients && result.pushTargets === 0) {
                    setStatus('Anruf läuft; beim Empfänger ist kein Push-Gerät registriert.');
                } else if (result && !result.pushEnabledRecipients) {
                    setStatus('Anruf läuft; Push-Anrufe sind beim Empfänger ausgeschaltet.');
                }
            },
            onError: error => setStatus(`Anruf läuft, Push-Benachrichtigung fehlgeschlagen: ${error.message}`)
        }),
        onIncomingCalls: incomingCalls => {
            if (state.destroyed) return;
            state.incomingCall = incomingCalls[0] || null;
            renderIncomingCall();
        },
        onStateChange: callState => {
            if (state.destroyed) return;
            state.callState = callState;
            renderCallState();
        }
    });
    if (!ownsCallService) {
        window.addEventListener('portal:call-state', event => {
            if (state.destroyed) return;
            state.callState = event.detail || { phase: 'idle' };
            renderCallState();
        }, { signal: featureAbort.signal });
        window.addEventListener('portal:incoming-calls', event => {
            if (state.destroyed) return;
            state.incomingCall = event.detail?.[0] || null;
            renderIncomingCall();
        }, { signal: featureAbort.signal });
    }

    function currentUser() {
        return auth.currentUser;
    }

    function isCurrentRoom(roomId) {
        return !state.destroyed && state.currentRoom === roomId;
    }

    function getDirectCallPeer() {
        const user = currentUser();
        if (!user?.email || !state.currentRoom.startsWith('dm_')) return null;
        return state.users.find(profile => profile.id !== user.uid && profile.email &&
            `dm_${getDMId(user.email, profile.email)}` === state.currentRoom) || null;
    }

    function renderCallControls() {
        const audioButton = root.querySelector('#chat-call-btn');
        const videoButton = root.querySelector('#chat-video-call-btn');
        if (!audioButton && !videoButton) return null;
        const peer = getDirectCallPeer();
        const disabled = !peer || ['starting', 'ringing', 'answering', 'connecting', 'connected', 'reconnecting'].includes(state.callState.phase);
        for (const button of [audioButton, videoButton].filter(Boolean)) {
            button.classList.toggle('hidden', !peer || !state.roomSelected);
            button.disabled = disabled;
        }
        if (peer) {
            const name = peer.name || peer.email;
            audioButton?.setAttribute('aria-label', `Privaten Sprachanruf mit ${name} starten`);
            videoButton?.setAttribute('aria-label', `Privaten Videoanruf mit ${name} starten`);
        }
        return peer;
    }

    function renderIncomingCall() {
        const panel = root.querySelector('#chat-incoming-call');
        if (!ownsCallService) {
            panel?.classList.add('hidden');
            return;
        }
        const invite = state.incomingCall;
        const isCallActive = ['starting', 'ringing', 'answering', 'connecting', 'connected', 'reconnecting'].includes(state.callState.phase);
        panel?.classList.toggle('hidden', !invite || isCallActive);
        if (!invite) return;
        const caller = state.users.find(user => user.id === invite.data.callerUid);
        const name = caller?.name || invite.data.callerEmail || 'Mitglied';
        const title = root.querySelector('#chat-incoming-call-title');
        const subtitle = root.querySelector('#chat-incoming-call-subtitle');
        if (title) title.textContent = `${name} ruft an`;
        if (subtitle) subtitle.textContent = /(?:^|\r?\n)m=video\s/i.test(String(invite.data.offer?.sdp || ''))
            ? 'Privater Videoanruf'
            : 'Privater Sprachanruf';
    }

    function renderCallState() {
        if (!ownsCallService) {
            root.querySelector('#chat-call-panel')?.classList.add('hidden');
            renderCallControls();
            return;
        }
        const panel = root.querySelector('#chat-call-panel');
        const status = root.querySelector('#chat-call-status');
        const title = root.querySelector('#chat-call-status-title');
        const audio = root.querySelector('#chat-call-remote-audio');
        const videoWrap = root.querySelector('#chat-call-panel .chat-call-video-wrap');
        const remoteVideo = root.querySelector('#chat-call-remote-video');
        const localVideo = root.querySelector('#chat-call-local-video');
        const callState = state.callState || {};
        const activePhases = ['starting', 'ringing', 'answering', 'connecting', 'connected', 'reconnecting'];
        const isVideo = callState.isVideo === true;
        panel?.classList.toggle('hidden', !activePhases.includes(callState.phase));
        if (status) status.textContent = callState.message || (callState.phase === 'connected' ? 'Verbunden' : '');
        if (title) title.textContent = `${isVideo ? 'Videoanruf' : 'Sprachanruf'}${callState.phase === 'connected' ? ' verbunden' : ''}`;
        audio?.classList.toggle('hidden', isVideo);
        videoWrap?.classList.toggle('hidden', !isVideo);
        remoteVideo?.classList.toggle('hidden', !isVideo);
        localVideo?.classList.toggle('hidden', !isVideo);
        const mediaElements = [
            [audio, isVideo ? null : callState.remoteStream || null],
            [remoteVideo, isVideo ? callState.remoteStream || null : null],
            [localVideo, isVideo ? callState.localStream || null : null]
        ];
        for (const [element, stream] of mediaElements) {
            if (!element || element.srcObject === stream) continue;
            element.pause();
            element.srcObject = stream;
            if (stream) void element.play().catch(() => {
                if (!state.destroyed) setStatus(isVideo
                    ? 'Tippe auf das Videobild, um die Wiedergabe zu starten.'
                    : 'Tippe auf Wiedergabe, um den Anrufton zu hören.');
            });
        }
        if (callState.phase === 'error' || callState.phase === 'ended') {
            if (callState.message) setStatus(callState.message);
        }
        renderCallControls();
        renderIncomingCall();
    }

    function getMessageDate(message) {
        const timestamp = message?.createdAt ?? message?.timestamp;
        if (timestamp?.toDate) return timestamp.toDate();
        if (timestamp instanceof Date) return timestamp;
        if (typeof timestamp?.seconds === 'number') return new Date(timestamp.seconds * 1000);
        if (timestamp === undefined || timestamp === null || timestamp === '') return null;
        const date = new Date(timestamp);
        return Number.isNaN(date.getTime()) ? null : date;
    }

    function getSortableTime(data, hasPendingWrites = false) {
        const date = getMessageDate(data);
        return date ? date.getTime() : hasPendingWrites ? Date.now() : 0;
    }

    function isMyMessage(message) {
        const user = currentUser();
        if (!user || !message) return false;
        return Boolean(
            (message.senderUid && message.senderUid === user.uid) ||
            (message.senderEmail && message.senderEmail.toLowerCase() === (user.email || '').toLowerCase())
        );
    }

    function isVisible() {
        const chatMain = root?.querySelector('#chat-main');
        return Boolean(
            document.visibilityState === 'visible' &&
            getCurrentAppTab() === 'chat' &&
            root && !root.classList.contains('hidden') &&
            chatMain && getComputedStyle(chatMain).display !== 'none'
        );
    }

    function renderRooms() {
        if (!root || state.destroyed) return;
        const rooms = service.getRooms();
        const user = currentUser();
        view.renderRooms({
            rooms,
            users: state.users,
            profile: state.profile,
            currentUser: user,
            currentRoom: state.roomSelected ? state.currentRoom : null,
            presence,
            unreadCounts: homeUnreadCounts,
            onSelect: (roomId, title, subtitle, avatar) => switchRoom(roomId, title, subtitle, avatar)
        });
    }

    function renderPresence() {
        if (!root || state.destroyed) return;
        view.renderPresence({
            users: state.users,
            profile: state.profile,
            currentUser: currentUser(),
            currentRoom: state.currentRoom,
            presence,
            typingUserIds: state.typingUserIds
        });
    }

    function renderTimeline() {
        if (state.destroyed) return;
        view.renderTimeline({
            ...state,
            currentUser: currentUser(),
            getMessageDate,
            getSortableTime,
            compareTimestamps
        }, timelineActions);
    }

    function setStatus(message = '') {
        if (!state.destroyed) view.setStatus(message);
    }

    function cleanupMap(unsubscribers) {
        unsubscribers.forEach(unsubscribe => unsubscribe?.());
        unsubscribers.clear();
    }

    function validMessagesForSubcollections(messages) {
        const validMessages = messages.filter(message => isValidChatDocumentId(message.id));
        if (validMessages.length !== messages.length && !warnedInvalidMessageDocumentId) {
            warnedInvalidMessageDocumentId = true;
            console.warn('Unterkollektionen für Chatnachrichten mit ungültiger Dokument-ID wurden übersprungen.');
        }
        return validMessages;
    }

    function clearReadByListeners() {
        cleanupMap(state.messageUnsubscribers);
        state.messageReadByReaders.clear();
    }

    function syncPerMessageReadByListeners(roomId) {
        if (!isCurrentRoom(roomId) || !currentUser()) return;
        const ownMessages = validMessagesForSubcollections(state.messages
            .filter(message => !message.hasPendingWrites && isMyMessage(message.data))
            .slice(-30));
        const targetIds = new Set(ownMessages.map(message => message.id));
        state.messageUnsubscribers.forEach((unsubscribe, messageId) => {
            if (targetIds.has(messageId)) return;
            unsubscribe?.();
            state.messageUnsubscribers.delete(messageId);
            state.messageReadByReaders.delete(messageId);
        });
        ownMessages.forEach(message => {
            if (state.messageUnsubscribers.has(message.id)) return;
            const unsubscribe = repository.subscribeMessageReadBy(roomId, message.id, snapshot => {
                if (!isCurrentRoom(roomId)) return;
                const readers = new Map();
                snapshot.forEach(reader => readers.set(reader.id, reader.data()));
                state.messageReadByReaders.set(message.id, readers);
                renderTimeline();
            }, error => console.error(`Lesebestätigung für Nachricht ${message.id} konnte nicht geladen werden:`, error));
            state.messageUnsubscribers.set(message.id, unsubscribe);
        });
    }

    function markMessagesViaLegacyReadBy(roomId) {
        const user = currentUser();
        if (!user?.uid || !isCurrentRoom(roomId) || !isVisible()) return;
        validMessagesForSubcollections(state.messages
            .filter(message => !message.hasPendingWrites && !isMyMessage(message.data))
            .slice(-25))
            .forEach(message => {
                const key = `${roomId}/${message.id}/${user.uid}`;
                if (state.acknowledgedLegacyReadByKeys.has(key) || state.pendingLegacyReadByKeys.has(key)) return;
                if (state.messageReadByReaders.get(message.id)?.has(user.uid)) {
                    state.acknowledgedLegacyReadByKeys.add(key);
                    return;
                }
                state.pendingLegacyReadByKeys.add(key);
                repository.setMessageReadBy(roomId, message.id, user.uid, {
                    roomId,
                    readAt: firestore.serverTimestamp()
                }).then(() => {
                    state.pendingLegacyReadByKeys.delete(key);
                    state.acknowledgedLegacyReadByKeys.add(key);
                }).catch(error => {
                    state.pendingLegacyReadByKeys.delete(key);
                    console.error('Nachricht konnte nicht als gelesen markiert werden:', error);
                });
            });
    }

    function markActiveMessagesAsRead(roomId) {
        const user = currentUser();
        if (!user?.uid || !isCurrentRoom(roomId) || !isVisible() || !state.messages.length) return;
        let latestOtherMessage = null;
        for (let index = state.messages.length - 1; index >= 0; index -= 1) {
            const candidate = state.messages[index];
            if (!candidate.hasPendingWrites && !isMyMessage(candidate.data)) {
                latestOtherMessage = candidate;
                break;
            }
        }
        if (!latestOtherMessage) return;
        if (state.readReceiptsPermissionDenied) {
            markMessagesViaLegacyReadBy(roomId);
            return;
        }
        const existing = state.roomReadReceiptsByUid.get(user.uid);
        const acknowledgementKey = `${roomId}:${latestOtherMessage.id}`;
        if (existing?.lastReadMessageId === latestOtherMessage.id || state.lastAcknowledgedReadKeyByRoom.get(roomId) === acknowledgementKey) return;
        const latestTimestamp = latestOtherMessage.data?.createdAt ?? latestOtherMessage.data?.timestamp ?? null;
        if (existing?.readAt && latestTimestamp && compareTimestamps(existing.readAt, latestTimestamp) >= 0) return;

        state.lastAcknowledgedReadKeyByRoom.set(roomId, acknowledgementKey);
        repository.setReadReceipt(roomId, user.uid, {
            roomId,
            readAt: firestore.serverTimestamp(),
            lastReadMessageId: latestOtherMessage.id,
            readerName: state.profile?.name || user.email || 'Nutzer'
        }).catch(error => {
            if (state.lastAcknowledgedReadKeyByRoom.get(roomId) === acknowledgementKey) {
                state.lastAcknowledgedReadKeyByRoom.delete(roomId);
            }
            if (error?.code === 'permission-denied') {
                state.readReceiptsPermissionDenied = true;
                syncPerMessageReadByListeners(roomId);
                markMessagesViaLegacyReadBy(roomId);
                return;
            }
            console.error('Nachricht konnte nicht als gelesen markiert werden:', error);
        });
    }

    function subscribeToReadReceipts(roomId) {
        activeReadReceiptsUnsubscribe?.();
        activeReadReceiptsUnsubscribe = null;
        clearReadByListeners();
        state.roomReadReceiptsByUid = new Map();
        if (state.readReceiptsPermissionDenied) {
            syncPerMessageReadByListeners(roomId);
            return;
        }
        try {
            activeReadReceiptsUnsubscribe = repository.subscribeReadReceipts(roomId, snapshot => {
                if (!isCurrentRoom(roomId)) return;
                state.readReceiptsPermissionDenied = false;
                const receipts = new Map();
                snapshot.forEach(receipt => receipts.set(receipt.id, receipt.data()));
                state.roomReadReceiptsByUid = receipts;
                renderTimeline();
            }, error => {
                if (!isCurrentRoom(roomId)) return;
                console.error('Lesebestätigungen konnten nicht geladen werden:', error);
                if (error?.code === 'permission-denied') {
                    state.readReceiptsPermissionDenied = true;
                    activeReadReceiptsUnsubscribe?.();
                    activeReadReceiptsUnsubscribe = null;
                    syncPerMessageReadByListeners(roomId);
                    markActiveMessagesAsRead(roomId);
                }
            });
        } catch (error) {
            console.error('Lesebestätigungs-Listener konnte nicht gestartet werden:', error);
            syncPerMessageReadByListeners(roomId);
        }
    }

    function syncReactionListeners(roomId) {
        if (!isCurrentRoom(roomId) || !currentUser()) return;
        const watchedMessages = validMessagesForSubcollections(
            state.messages.filter(message => !message.hasPendingWrites).slice(-20)
        );
        const targetIds = new Set(watchedMessages.map(message => message.id));
        state.reactionUnsubscribers.forEach((unsubscribe, messageId) => {
            if (targetIds.has(messageId)) return;
            unsubscribe?.();
            state.reactionUnsubscribers.delete(messageId);
            state.messageReactions.delete(messageId);
        });
        watchedMessages.forEach(message => {
            if (state.reactionUnsubscribers.has(message.id)) return;
            const unsubscribe = repository.subscribeReactions(roomId, message.id, snapshot => {
                if (!isCurrentRoom(roomId)) return;
                const byUser = new Map();
                snapshot.forEach(reaction => byUser.set(reaction.id, reaction.data()));
                state.messageReactions.set(message.id, byUser);
                renderTimeline();
            }, error => console.error(`Reaktionen für Nachricht ${message.id} konnten nicht geladen werden:`, error));
            state.reactionUnsubscribers.set(message.id, unsubscribe);
        });
    }

    function clearPollVoteListeners() {
        cleanupMap(state.pollVoteUnsubscribers);
        state.pollVotesById.clear();
    }

    function subscribePolls(roomId) {
        activePollUnsubscribe?.();
        activePollUnsubscribe = null;
        clearPollVoteListeners();
        state.polls = [];
        activePollUnsubscribe = repository.subscribePolls(roomId, snapshot => {
            if (!isCurrentRoom(roomId)) return;
            state.polls = snapshot.docs.map(item => ({
                id: item.id,
                hasPendingWrites: item.metadata.hasPendingWrites,
                ...item.data()
            }));
            const pollIds = new Set(state.polls.map(poll => poll.id));
            state.pollVoteUnsubscribers.forEach((unsubscribe, pollId) => {
                if (pollIds.has(pollId)) return;
                unsubscribe?.();
                state.pollVoteUnsubscribers.delete(pollId);
                state.pollVotesById.delete(pollId);
            });
            state.polls.forEach(poll => {
                if (state.pollVoteUnsubscribers.has(poll.id)) return;
                const unsubscribe = repository.subscribePollVotes(roomId, poll.id, voteSnapshot => {
                    if (!isCurrentRoom(roomId)) return;
                    state.pollVotesById.set(poll.id, new Map(voteSnapshot.docs.map(vote => [vote.id, vote.data()])));
                    renderTimeline();
                }, error => console.error('Abstimmungsstimmen konnten nicht geladen werden:', error));
                state.pollVoteUnsubscribers.set(poll.id, unsubscribe);
            });
            renderTimeline();
        }, error => {
            if (!isCurrentRoom(roomId)) return;
            console.error('Umfragen konnten nicht geladen werden:', error);
            setStatus(`Umfragen konnten nicht geladen werden: ${error.message}`);
        });
    }

    function syncTyping(roomId) {
        activeTypingUnsubscribe?.();
        activeTypingUnsubscribe = null;
        state.typingUserIds.clear();
        if (currentTypingRef) {
            realtime.remove(currentTypingRef).catch(error => console.error('Schreibstatus konnte nicht beendet werden:', error));
            currentTypingRef = null;
        }
        clearTimeout(typingTimeout);
        renderPresence();
        const uid = currentUser()?.uid;
        if (!uid || !roomId) return;
        const safeRoom = encodeRealtimeKey(roomId);
        activeTypingUnsubscribe = realtime.onValue(realtime.ref(realtimeDb, `typing/${safeRoom}`), snapshot => {
            if (!isCurrentRoom(roomId)) return;
            const typingUsers = new Set();
            snapshot.forEach(item => {
                if (item.key !== uid && item.val() === true) typingUsers.add(item.key);
            });
            state.typingUserIds = typingUsers;
            renderPresence();
        }, error => console.error('Schreibstatus konnte nicht geladen werden:', error));
        currentTypingRef = realtime.ref(realtimeDb, `typing/${safeRoom}/${uid}`);
        realtime.onDisconnect(currentTypingRef).remove().catch(error => {
            console.error('Schreibstatus konnte nicht automatisch beendet werden:', error);
        });
    }

    function updateTypingState() {
        if (!currentTypingRef || state.destroyed) return;
        const hasText = Boolean(root.querySelector('#chat-input')?.value.trim());
        clearTimeout(typingTimeout);
        if (!hasText) {
            realtime.remove(currentTypingRef).catch(error => console.error('Schreibstatus konnte nicht beendet werden:', error));
            return;
        }
        realtime.set(currentTypingRef, true).catch(error => console.error('Schreibstatus konnte nicht gespeichert werden:', error));
        typingTimeout = setTimeout(() => {
            if (!state.destroyed && currentTypingRef) {
                realtime.remove(currentTypingRef).catch(error => console.error('Schreibstatus konnte nicht beendet werden:', error));
            }
        }, 3000);
    }

    function markVisibleRoomRead() {
        if (!isVisible() || !state.latestMessageTimestamp) return;
        markChatRoomRead(state.currentRoom, state.latestMessageTimestamp);
    }

    function handleVisibilityOrFocus() {
        presence.resume();
        if (!isVisible()) return;
        markVisibleRoomRead();
        markActiveMessagesAsRead(state.currentRoom);
    }

    function applyMessageSnapshot(roomId, snapshot) {
        if (!isCurrentRoom(roomId)) return;
        const latestMessages = snapshot.docs.map(item => ({
            id: item.id,
            data: item.data(),
            hasPendingWrites: item.metadata.hasPendingWrites
        })).filter(message => !state.optimisticDeletedMessageIds.has(message.id))
            .sort((a, b) => getSortableTime(a.data, a.hasPendingWrites) - getSortableTime(b.data, b.hasPendingWrites));
        const snapshotIds = new Set(snapshot.docs.map(item => item.id));
        state.optimisticDeletedMessageIds.forEach(id => {
            if (!snapshotIds.has(id)) state.optimisticDeletedMessageIds.delete(id);
        });
        const latestIds = new Set(latestMessages.map(message => message.id));
        const missingIds = [...new Set([
            ...[...state.latestMessageIds].filter(id => !latestIds.has(id)),
            ...[...state.pendingMessageExistenceChecks].filter(id => !latestIds.has(id))
        ])].filter(id => !state.messageExistenceCheckInFlight.has(id));
        latestIds.forEach(id => state.pendingMessageExistenceChecks.delete(id));
        state.hasLoadedMessages = true;
        state.messages = mergeChatMessagesById(state.messages, latestMessages)
            .sort((a, b) => getSortableTime(a.data, a.hasPendingWrites) - getSortableTime(b.data, b.hasPendingWrites));
        state.latestMessageIds = latestIds;
        if (!state.oldestCursor) state.oldestCursor = snapshot.docs.at(-1) || null;
        state.hasOlderMessages = state.hasOlderMessages || snapshot.size === 50;
        setStatus('');
        if (state.readReceiptsPermissionDenied) syncPerMessageReadByListeners(roomId);
        syncReactionListeners(roomId);
        renderTimeline();

        missingIds.forEach(id => {
            state.pendingMessageExistenceChecks.add(id);
            state.messageExistenceCheckInFlight.add(id);
        });
        if (!missingIds.length) return;
        Promise.all(missingIds.map(id => repository.getMessage(roomId, id).catch(() => null))).then(checks => {
            if (!isCurrentRoom(roomId)) return;
            checks.forEach((check, index) => {
                const messageId = missingIds[index];
                if (!check) return;
                state.pendingMessageExistenceChecks.delete(messageId);
                if (!check.exists() && !state.latestMessageIds.has(messageId)) {
                    state.messages = state.messages.filter(message => message.id !== messageId);
                    state.latestMessageIds.delete(messageId);
                }
            });
            renderTimeline();
        }).catch(error => console.error(`Nachrichten aus ${roomId} konnten nicht geprüft werden:`, error))
            .finally(() => missingIds.forEach(id => state.messageExistenceCheckInFlight.delete(id)));
    }

    function subscribeToRoom(roomId) {
        activeMessageUnsubscribe?.();
        activeMessageUnsubscribe = repository.subscribeMessages(roomId, snapshot => {
            console.info('[PortalChat] message snapshot received', { count: snapshot?.size ?? snapshot?.docs?.length ?? 0 });
            applyMessageSnapshot(roomId, snapshot);
        }, error => {
            if (!isCurrentRoom(roomId)) return;
            console.error(`Nachrichten aus ${roomId} konnten nicht geladen werden:`, error);
            state.hasLoadedMessages = true;
            if (!state.messages.length) {
                const container = root.querySelector('#chat-messages');
                if (container) {
                    const errorState = document.createElement('p');
                    errorState.className = 'chat-timeline-state';
                    errorState.setAttribute('role', 'status');
                    errorState.textContent = `Nachrichten konnten nicht geladen werden: ${error.message}`;
                    container.replaceChildren(errorState);
                }
            }
            setStatus(`Nachrichten konnten nicht geladen werden: ${error.message}`);
        });
    }

    function switchRoom(roomId, title, subtitle = 'Chat', avatar = '') {
        if (state.destroyed || !service.canAccessRoom(roomId)) return false;
        const chatContainer = document.getElementById('chat-container');
        const historyState = history.state;
        if (historyState?.huettenPortal && historyState.tab === 'chat') {
            if (window.innerWidth < 768 && getCurrentAppTab() === 'chat' && !chatContainer?.classList.contains('mobile-chat-open') && historyState.overlay !== 'chat-room') {
                history.pushState({ ...historyState, overlay: 'chat-room', chatRoomId: roomId }, '', location.href);
            } else {
                history.replaceState({ ...historyState, chatRoomId: roomId }, '', location.href);
            }
        }
        state.currentRoom = roomId;
        state.roomSelected = true;
        renderCallControls();
        root.querySelector('#chat-report-btn')?.classList.remove('hidden');
        document.getElementById('chat-container')?.classList.remove('chat-overview-open');
        state.latestMessageTimestamp = null;
        state.messages = [];
        state.latestMessageIds = new Set();
        state.optimisticDeletedMessageIds.clear();
        state.pendingMessageExistenceChecks.clear();
        state.messageExistenceCheckInFlight.clear();
        state.polls = [];
        state.oldestCursor = null;
        state.hasOlderMessages = false;
        state.loadingOlderMessages = false;
        state.replyingTo = null;
        state.roomReadReceiptsByUid = new Map();
        state.hasLoadedMessages = false;
        state.openReactionPickerMessageId = null;
        state.messageReactions.clear();
        clearReadByListeners();
        cleanupMap(state.reactionUnsubscribers);
        state.reactionUnsubscribers.clear();
        clearPollVoteListeners();
        view.renderReplyPreview(null);
        const messagesContainer = root.querySelector('#chat-messages');
        if (messagesContainer) {
            messagesContainer.innerHTML = '<p class="chat-timeline-state" role="status">Nachrichten werden geladen …</p>';
            messagesContainer.scrollTop = 0;
        }
        view.updateScrollButton();
        setStatus('');
        root.querySelector('#active-chat-title').textContent = title;
        root.querySelector('#active-chat-sub').textContent = subtitle;
        root.querySelector('#active-chat-avatar').innerHTML = avatar || '<svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
        setMobileChatOpen(true);
        renderRooms();
        const settingsButton = root.querySelector('#toggle-chat-settings-btn');
        const settingsPanel = root.querySelector('#chat-settings-panel');
        settingsPanel?.classList.add('hidden');
        if (roomId.startsWith('tag_') && state.profile?.role === 'admin') {
            settingsButton?.classList.remove('hidden');
            renderGroupSettings(roomId.slice(4));
        } else {
            settingsButton?.classList.add('hidden');
        }
        syncTyping(roomId);
        subscribeToReadReceipts(roomId);
        subscribePolls(roomId);
        renderPresence();
        subscribeToRoom(roomId);
        return true;
    }

    async function loadOlderMessages() {
        if (!currentUser() || !state.hasOlderMessages || !state.oldestCursor || state.loadingOlderMessages || state.destroyed) return;
        const roomId = state.currentRoom;
        state.loadingOlderMessages = true;
        renderTimeline();
        try {
            const snapshot = await repository.getOlderMessages(roomId, state.oldestCursor);
            if (!isCurrentRoom(roomId)) return;
            const existing = new Set(state.messages.map(message => message.id));
            const olderMessages = snapshot.docs.map(item => ({
                id: item.id,
                data: item.data(),
                hasPendingWrites: item.metadata.hasPendingWrites
            })).filter(message => !existing.has(message.id));
            state.messages = [...state.messages, ...olderMessages]
                .sort((a, b) => getSortableTime(a.data, a.hasPendingWrites) - getSortableTime(b.data, b.hasPendingWrites));
            state.oldestCursor = snapshot.docs.at(-1) || state.oldestCursor;
            state.hasOlderMessages = snapshot.size === 50;
            if (state.readReceiptsPermissionDenied) syncPerMessageReadByListeners(roomId);
            syncReactionListeners(roomId);
        } catch (error) {
            console.error(`Ältere Nachrichten aus ${roomId} konnten nicht geladen werden:`, error);
            setStatus(`Ältere Nachrichten konnten nicht geladen werden: ${error.message}`);
        } finally {
            if (isCurrentRoom(roomId)) {
                state.loadingOlderMessages = false;
                renderTimeline();
            }
        }
    }

    async function sendMessageOnce({ imageUrl = '', mediaUrl = '', mediaName = '', mediaType = '', messageType = '', voiceDurationSeconds = null } = {}) {
        if (state.destroyed) return false;
        const input = root.querySelector('#chat-input');
        const text = input?.value.trim() || '';
        if ((!text && !imageUrl && !mediaUrl) || !currentUser() || !state.roomSelected || !service.canAccessRoom(state.currentRoom)) return false;
        const roomId = state.currentRoom;
        const reply = state.replyingTo;
        const user = currentUser();
        const profile = state.profile || {};
        let optimisticMessage = null;
        try {
            const messageReference = repository.createMessageReference(roomId);
            const payload = {
                text,
                imageUrl,
                ...(mediaUrl ? { mediaUrl, mediaName, mediaType } : {}),
                ...(messageType === 'voice' ? { messageType, voiceDurationSeconds } : {}),
                ...(reply ? {
                    replyToMessageId: reply.messageId,
                    replyToSenderName: reply.senderName,
                    replyToText: reply.preview
                } : {}),
                createdAt: firestore.serverTimestamp()
            };
            optimisticMessage = {
                id: messageReference.id,
                data: {
                    ...payload,
                    senderUid: user.uid,
                    senderEmail: user.email,
                    senderName: profile.name || user.email,
                    createdAt: new Date()
                },
                hasPendingWrites: true
            };
            state.messages = [...state.messages.filter(message => message.id !== optimisticMessage.id), optimisticMessage]
                .sort((a, b) => getSortableTime(a.data, a.hasPendingWrites) - getSortableTime(b.data, b.hasPendingWrites));
            state.latestMessageIds.add(optimisticMessage.id);
            renderTimeline();
            const result = await service.sendMessage(roomId, payload, messageReference);
            if (state.destroyed) return false;
            if (input) input.value = '';
            if (state.replyingTo === reply) {
                state.replyingTo = null;
                view.renderReplyPreview(null);
            }
            updateTypingState();
            if (result.pendingOffline) {
                setStatus('Nachricht lokal vorgemerkt. Bei der nächsten Verbindung werden Nachricht und Push synchronisiert.');
            } else {
                setStatus('Nachricht gesendet.');
            }
            void Promise.resolve(result.notificationPromise).then(notificationResult => {
                if (!notificationResult || !isCurrentRoom(roomId)) return;
                if (notificationResult.notificationError) {
                    console.error('Benachrichtigung für Chatnachricht fehlgeschlagen:', notificationResult.notificationError);
                    setStatus(`Nachricht ${result.pendingOffline ? 'lokal vorgemerkt' : 'gesendet'}, Benachrichtigung fehlgeschlagen: ${notificationResult.notificationError.message}`);
                    return;
                }
                if (result.pendingOffline) return;
                const notification = notificationResult.notification;
                if (notification?.pushErrors?.length) {
                    const firstError = notification.pushErrors[0];
                    setStatus(`Nachricht gesendet, FCM-Push fehlgeschlagen (${firstError.code}): ${firstError.message}`);
                } else if (notification?.pushEnabledRecipients && !notification?.pushTargets) {
                    setStatus('Nachricht gesendet; bei Push-aktivierten Empfängern ist kein Geräte-Token registriert.');
                } else if (service.getRecipients(roomId).length && !notification?.pushEnabledRecipients) {
                    setStatus('Nachricht gesendet; Push ist bei den Empfängern deaktiviert.');
                } else if (notification?.emailEnabled === false) {
                    setStatus('Nachricht gesendet. Der globale E-Mail-Versand ist pausiert.');
                }
            });
            return true;
        } catch (error) {
            if (optimisticMessage && isCurrentRoom(roomId)) {
                state.messages = state.messages.filter(message => message.id !== optimisticMessage.id);
                state.latestMessageIds.delete(optimisticMessage.id);
                renderTimeline();
                if (input && !input.value.trim()) input.value = text;
            }
            console.error('Chatnachricht konnte nicht gespeichert werden:', error);
            setStatus(`Nachricht konnte nicht gespeichert werden: ${error.message}`);
            return false;
        }
    }

    const sendMessage = createSharedChatMessageSendGuard(sendMessageOnce, root);

    async function deleteMessage(messageId) {
        if (!currentUser() || !service.canDeleteMessage() || !messageId) return;
        if (!confirm('Möchtest du diese Nachricht wirklich löschen?')) return;
        const roomId = state.currentRoom;
        const message = state.messages.find(item => item.id === messageId);
        if (!message) return;
        const previousIndex = state.messages.findIndex(item => item.id === messageId);
        state.optimisticDeletedMessageIds.add(messageId);
        state.messages = state.messages.filter(item => item.id !== messageId);
        state.latestMessageIds.delete(messageId);
        renderTimeline();
        try {
            const { result, cleanupErrors } = await service.deleteMessage(roomId, message);
            state.reactionUnsubscribers.get(messageId)?.();
            state.reactionUnsubscribers.delete(messageId);
            state.messageReactions.delete(messageId);
            state.messageUnsubscribers.get(messageId)?.();
            state.messageUnsubscribers.delete(messageId);
            state.messageReadByReaders.delete(messageId);
            if (result?.pendingOffline || result?.queued) setStatus('Nachricht wurde lokal entfernt und wird bei der nächsten Verbindung synchronisiert.');
            else if (cleanupErrors.length) setStatus(`Nachricht gelöscht; ${cleanupErrors.length} Medienbereinigung(en) werden erneut versucht.`);
        } catch (error) {
            state.optimisticDeletedMessageIds.delete(messageId);
            if (isCurrentRoom(roomId) && !state.messages.some(item => item.id === messageId)) {
                state.messages.splice(Math.max(0, Math.min(previousIndex, state.messages.length)), 0, message);
                state.latestMessageIds.add(messageId);
                renderTimeline();
            }
            if (error?.code === 'firestore/permission-denied' || error?.status === 403) {
                setStatus('Nachricht konnte nicht gelöscht werden: Deine Neon-Berechtigung erlaubt diese Aktion nicht.');
                return;
            }
            console.error('Nachricht konnte nicht gelöscht werden:', error);
            setStatus(`Nachricht konnte nicht gelöscht werden: ${error.message}`);
        }
    }

    async function toggleReaction(messageId, emoji) {
        const user = currentUser();
        if (!user || !messageId || !emoji) return;
        const roomId = state.currentRoom;
        const byUser = state.messageReactions.get(messageId) || new Map();
        const existing = byUser.get(user.uid)?.emojis;
        const currentEmojis = Array.isArray(existing) ? existing.slice() : [];
        const nextEmojis = currentEmojis.includes(emoji)
            ? currentEmojis.filter(item => item !== emoji)
            : [...currentEmojis, emoji].slice(0, 10);
        state.openReactionPickerMessageId = null;
        try {
            if (!nextEmojis.length) await repository.deleteReaction(roomId, messageId, user.uid);
            else await repository.setReaction(roomId, messageId, user.uid, {
                roomId,
                emojis: nextEmojis,
                userName: state.profile?.name || user.email || 'Nutzer',
                updatedAt: firestore.serverTimestamp()
            });
        } catch (error) {
            if (error?.code === 'permission-denied') {
                setStatus('Reaktion konnte nicht gespeichert werden: Bitte stelle sicher, dass die aktualisierten Firestore-Regeln deployed sind.');
                return;
            }
            console.error('Reaktion konnte nicht gespeichert werden:', error);
            setStatus(`Reaktion konnte nicht gespeichert werden: ${error.message}`);
        }
        renderTimeline();
    }

    async function deletePoll(pollId) {
        if (!currentUser() || !service.canManageChannels() || !pollId) return;
        if (!confirm('Möchtest du diese Abstimmung und alle Stimmen wirklich löschen?')) return;
        const roomId = state.currentRoom;
        try {
            await repository.deletePollAndVotes(roomId, pollId);
            setStatus('');
        } catch (error) {
            if (error?.code === 'permission-denied') {
                setStatus('Abstimmung konnte nicht gelöscht werden: Bitte deploye zuerst die aktualisierten Firestore-Regeln.');
                return;
            }
            console.error('Abstimmung konnte nicht gelöscht werden:', error);
            setStatus(`Abstimmung konnte nicht gelöscht werden: ${error.message}`);
        }
    }

    async function withdrawPollVote(poll) {
        const user = currentUser();
        if (!user) return;
        try {
            await repository.deletePollVote(state.currentRoom, poll.id, user.uid);
        } catch (error) {
            if (error?.code === 'permission-denied') {
                alert('Stimme konnte nicht zurückgezogen werden: Bitte stelle sicher, dass die aktualisierten Firestore-Regeln deployed sind.');
                return;
            }
            alert(`Stimme konnte nicht zurückgezogen werden: ${error.message}`);
        }
    }

    async function voteInPoll(poll, optionIndex) {
        const user = currentUser();
        if (!user || optionIndex < 0 || optionIndex >= (poll.options?.length || 0)) return;
        const votes = state.pollVotesById.get(poll.id) || new Map();
        const vote = votes.get(user.uid);
        const indices = Array.isArray(vote?.optionIndices)
            ? Array.from(new Set(vote.optionIndices.filter(index => Number.isInteger(index) && index >= 0 && index < poll.options.length)))
            : Number.isInteger(vote?.optionIndex) && vote.optionIndex >= 0 && vote.optionIndex < poll.options.length
                ? [vote.optionIndex]
                : [];
        const voterName = poll.anonymous ? '' : (state.profile?.name || user.email || 'Nutzer');
        try {
            if (poll.allowMultiple) {
                const nextIndices = indices.includes(optionIndex)
                    ? indices.filter(index => index !== optionIndex)
                    : [...indices, optionIndex].sort((a, b) => a - b);
                if (!nextIndices.length) await repository.deletePollVote(state.currentRoom, poll.id, user.uid);
                else await repository.setPollVote(state.currentRoom, poll.id, user.uid, {
                    roomId: state.currentRoom,
                    optionIndices: nextIndices,
                    voterName,
                    votedAt: firestore.serverTimestamp()
                });
                return;
            }
            if (indices.includes(optionIndex)) {
                await repository.deletePollVote(state.currentRoom, poll.id, user.uid);
                return;
            }
            await repository.setPollVote(state.currentRoom, poll.id, user.uid, {
                roomId: state.currentRoom,
                optionIndex,
                voterName,
                votedAt: firestore.serverTimestamp()
            });
        } catch (error) {
            if (error?.code === 'permission-denied') {
                alert('Stimme konnte nicht gespeichert oder geändert werden: Bitte stelle sicher, dass die aktualisierten Firestore-Regeln deployed sind.');
                return;
            }
            alert(`Stimme konnte nicht gespeichert werden: ${error.message}`);
        }
    }

    function setReplyTarget(message) {
        const data = message?.data;
        if (!message?.id || !data || message.hasPendingWrites) return;
        const text = String(data.text || '').trim();
        const preview = text
            ? `${text.slice(0, 160)}${text.length > 160 ? '…' : ''}`
            : data.mediaName || (data.imageUrl ? 'Bild' : 'Nachricht');
        const sender = state.users.find(user =>
            (data.senderUid && user.id === data.senderUid) || (data.senderEmail && user.email === data.senderEmail)
        );
        state.replyingTo = {
            messageId: message.id,
            senderName: sender?.name || data.senderName || data.senderEmail || 'Nutzer',
            preview
        };
        view.renderReplyPreview(state.replyingTo);
        root.querySelector('#chat-input')?.focus();
    }

    function scrollToMessage(messageId) {
        const row = Array.from(root.querySelectorAll('#chat-messages .message-row'))
            .find(item => item.dataset.messageId === messageId);
        if (!row) return;
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.classList.add('message-highlight');
        const timer = setTimeout(() => {
            timers.delete(timer);
            row.classList.remove('message-highlight');
        }, 1400);
        timers.add(timer);
    }

    function renderGroupSettings(tagName) {
        const tag = state.tags.find(item => item.name === tagName);
        view.renderGroupSettings({
            tagName,
            tag,
            users: state.users,
            profile: state.profile,
            onToggle: toggleUserTag,
            onDelete: deleteTag
        });
    }

    function clearPollImageSelection() {
        selectedPollImageFile = null;
        if (selectedPollImagePreviewUrl) {
            URL.revokeObjectURL(selectedPollImagePreviewUrl);
            selectedPollImagePreviewUrl = '';
        }
        const image = getElement('#chat-poll-image-preview');
        const video = getElement('#chat-poll-video-preview');
        const file = getElement('#chat-poll-file-preview');
        const input = getElement('#chat-poll-image-input');
        if (input) input.value = '';
        image?.removeAttribute('src');
        image?.classList.remove('hidden');
        if (video) {
            video.pause();
            video.removeAttribute('src');
            video.load();
            video.classList.add('hidden');
        }
        if (file) {
            file.textContent = '';
            file.classList.add('hidden');
        }
        getElement('#chat-poll-image-preview-wrap')?.classList.add('hidden');
    }

    function addPollOption(value = '') {
        const container = getElement('#chat-poll-options');
        if (!container || container.children.length >= 6) return;
        const row = document.createElement('div');
        row.className = 'settings-row';
        row.style.marginBottom = '8px';
        const input = document.createElement('input');
        input.type = 'text';
        input.maxLength = 100;
        input.placeholder = `Antwort ${container.children.length + 1}`;
        input.value = value;
        input.className = 'chat-poll-option-input';
        input.setAttribute('aria-label', input.placeholder);
        const removeButton = document.createElement('button');
        removeButton.type = 'button';
        removeButton.className = 'small-btn btn-secondary';
        removeButton.textContent = 'Entfernen';
        removeButton.addEventListener('click', () => {
            row.remove();
            Array.from(container.querySelectorAll('input')).forEach((option, index) => {
                option.placeholder = `Antwort ${index + 1}`;
                option.setAttribute('aria-label', option.placeholder);
            });
            updatePollOptionButton();
        });
        row.append(input, removeButton);
        container.appendChild(row);
        updatePollOptionButton();
    }

    function updatePollOptionButton() {
        const button = getElement('#chat-poll-add-option-btn');
        const count = getElement('#chat-poll-options')?.children.length || 0;
        if (button) button.disabled = count >= 6;
    }

    function resetPollOptions() {
        const container = getElement('#chat-poll-options');
        if (!container) return;
        container.innerHTML = '';
        addPollOption();
        addPollOption();
    }

    function closePollModal() {
        getElement('#chat-poll-modal')?.classList.add('hidden');
        clearPollImageSelection();
    }

    async function submitPoll() {
        const user = currentUser();
        if (!user || !state.roomSelected || !service.canAccessRoom(state.currentRoom)) return;
        const question = getElement('#chat-poll-question')?.value.trim() || '';
        const options = Array.from(getElement('#chat-poll-options')?.querySelectorAll('input') || [])
            .map(input => input.value.trim()).filter(Boolean);
        const anonymous = Boolean(getElement('#chat-poll-anonymous')?.checked);
        const allowMultiple = Boolean(getElement('#chat-poll-multiple')?.checked);
        const status = getElement('#chat-poll-status');
        if (!question || options.length < 2 || options.length > 6) {
            if (status) status.textContent = 'Bitte gib eine Frage und mindestens zwei, höchstens sechs Antworten ein.';
            return;
        }
        if (new Set(options.map(option => option.toLocaleLowerCase())).size !== options.length) {
            if (status) status.textContent = 'Antwortmöglichkeiten müssen unterschiedlich sein.';
            return;
        }
        const roomId = state.currentRoom;
        const submitButton = getElement('#chat-poll-submit-btn');
        if (submitButton) submitButton.disabled = true;
        try {
            let imageUrl = '';
            let media = null;
            if (selectedPollImageFile) {
                if (status) status.textContent = 'Medium wird hochgeladen …';
                const uploaded = isSupportedImageFile(selectedPollImageFile)
                    ? await uploadImage(selectedPollImageFile, 'chat', { signal: featureAbort.signal })
                    : await uploadMedia(selectedPollImageFile, 'chat', { signal: featureAbort.signal });
                if (isSupportedImageFile(selectedPollImageFile)) imageUrl = uploaded.url;
                else media = uploaded;
            }
            if (!isCurrentRoom(roomId)) return;
            if (status) status.textContent = 'Umfrage wird erstellt …';
            const payload = {
                question,
                options,
                createdBy: user.uid,
                createdByName: state.profile?.name || user.email || 'Nutzer',
                createdAt: firestore.serverTimestamp()
            };
            if (anonymous) payload.anonymous = true;
            if (allowMultiple) payload.allowMultiple = true;
            if (imageUrl) payload.imageUrl = imageUrl;
            if (media) {
                payload.mediaUrl = media.url;
                payload.mediaName = media.name;
                payload.mediaType = media.mediaType;
            }
            await repository.createPoll(roomId, payload);
            if (isCurrentRoom(roomId)) closePollModal();
            try {
                await service.dispatchPollNotification(roomId, question);
            } catch (error) {
                console.error('E-Mail-Auftrag für Chat-Abstimmung fehlgeschlagen:', error);
                if (isCurrentRoom(roomId)) setStatus(`Abstimmung erstellt, E-Mail-Auftrag fehlgeschlagen: ${error.message}`);
            }
        } catch (error) {
            if (state.destroyed || featureAbort.signal.aborted) return;
            if (error?.code === 'permission-denied') {
                if (status) status.textContent = 'Umfrage konnte nicht erstellt werden: Bitte deploye zuerst die aktualisierten Firestore-Regeln.';
            } else if (status) {
                status.textContent = `Umfrage konnte nicht erstellt werden: ${error.message}`;
            }
        } finally {
            if (!state.destroyed && submitButton) submitButton.disabled = false;
        }
    }

    async function uploadAttachment(event) {
        const file = event.target.files?.[0];
        const user = currentUser();
        if (!file || !user || !state.roomSelected) return;
        const button = root.querySelector('#chat-image-btn');
        if (button) button.disabled = true;
        const maxSize = isSupportedImageFile(file) ? 10 : isSupportedVideoFile(file) ? 50 : 25;
        if (file.size > maxSize * 1024 * 1024) {
            setStatus(`Dieses Medium darf höchstens ${maxSize} MB groß sein.`);
            event.target.value = '';
            if (button) button.disabled = false;
            return;
        }
        setStatus('Medium wird hochgeladen …');
        const roomId = state.currentRoom;
        try {
            if (isSupportedImageFile(file)) {
                const uploaded = await uploadImage(file, 'chat', { signal: featureAbort.signal });
                if (!isCurrentRoom(roomId) || !await sendMessage({ imageUrl: uploaded.url })) return;
            } else {
                const uploaded = await uploadMedia(file, 'chat', { signal: featureAbort.signal });
                if (!isCurrentRoom(roomId) || !await sendMessage({ mediaUrl: uploaded.url, mediaName: uploaded.name, mediaType: uploaded.mediaType })) return;
            }
            setStatus('Medium gesendet.');
        } catch (error) {
            if (state.destroyed || featureAbort.signal.aborted) return;
            console.error('Chat-Medienupload fehlgeschlagen:', error);
            setStatus(`Medium konnte nicht hochgeladen werden: ${error.message}`);
        } finally {
            if (!state.destroyed) {
                event.target.value = '';
                if (button) button.disabled = false;
            }
        }
    }

    function renderChatMediaResults(items) {
        const results = root.querySelector('#chat-media-results');
        if (!results) return;
        activeChatMediaItems = new Map(items.map(item => [item.id, item]));
        results.replaceChildren();
        for (const item of items) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'chat-media-result';
            button.dataset.chatMediaId = item.id;
            button.setAttribute('aria-label', `${activeChatMediaType === 'gif' ? 'GIF' : 'Sticker'} senden: ${item.title}`);
            const image = document.createElement('img');
            image.src = item.previewUrl;
            image.alt = item.title;
            image.loading = 'lazy';
            image.referrerPolicy = 'no-referrer';
            image.addEventListener('load', () => reportChatGifAnalytics(item.analytics?.onload, fetchImpl), { once: true });
            image.addEventListener('error', () => image.classList.add('chat-media-preview-error'), { once: true });
            button.addEventListener('click', () => reportChatGifAnalytics(item.analytics?.onclick, fetchImpl), { once: true });
            button.appendChild(image);
            results.appendChild(button);
        }
    }

    async function loadChatMedia(query = '') {
        if (state.destroyed || !currentUser()) return;
        activeChatMediaSearchAbort?.abort();
        const abortController = new AbortController();
        activeChatMediaSearchAbort = abortController;
        const requestId = ++activeChatMediaRequest;
        const status = root.querySelector('#chat-media-status');
        const results = root.querySelector('#chat-media-results');
        if (status) status.textContent = query.trim() ? 'Suche läuft …' : 'Beliebte Inhalte werden geladen …';
        if (results) results.replaceChildren();
        try {
            const items = await chatGifSearchService.search({
                type: activeChatMediaType,
                query,
                signal: abortController.signal
            });
            if (state.destroyed || abortController.signal.aborted || requestId !== activeChatMediaRequest) return;
            renderChatMediaResults(items);
            if (status) status.textContent = items.length ? '' : 'Keine Treffer. Versuche einen anderen Suchbegriff.';
        } catch (error) {
            if (state.destroyed || abortController.signal.aborted || requestId !== activeChatMediaRequest) return;
            if (status) status.textContent = error.message || 'GIFs und Sticker konnten nicht geladen werden.';
        }
    }

    function openChatMediaPicker(type = 'gif') {
        if (!['gif', 'sticker'].includes(type)) return;
        const picker = root.querySelector('#chat-sticker-picker');
        if (!picker || !state.roomSelected) return;
        if (!picker.classList.contains('hidden') && activeChatMediaType === type) {
            picker.classList.add('hidden');
            activeChatMediaSearchAbort?.abort();
            return;
        }
        activeChatMediaType = type;
        picker.classList.remove('hidden');
        for (const button of picker.querySelectorAll('[data-chat-media-type]')) {
            button.setAttribute('aria-pressed', String(button.dataset.chatMediaType === type));
        }
        const search = picker.querySelector('#chat-media-search');
        if (search) search.setAttribute('aria-label', type === 'gif' ? 'GIFs suchen' : 'Sticker suchen');
        void loadChatMedia(search?.value || '');
    }

    function setChatMediaType(type) {
        if (!['gif', 'sticker'].includes(type)) return;
        activeChatMediaType = type;
        const picker = root.querySelector('#chat-sticker-picker');
        if (!picker) return;
        for (const button of picker.querySelectorAll('[data-chat-media-type]')) {
            button.setAttribute('aria-pressed', String(button.dataset.chatMediaType === type));
        }
        const search = picker.querySelector('#chat-media-search');
        if (search) search.setAttribute('aria-label', type === 'gif' ? 'GIFs suchen' : 'Sticker suchen');
        void loadChatMedia(search?.value || '');
    }

    function searchChatMedia(query) {
        clearTimeout(chatMediaSearchTimer);
        chatMediaSearchTimer = setTimeout(() => void loadChatMedia(query), 600);
    }

    async function sendChatMedia(id) {
        const item = activeChatMediaItems.get(id);
        const roomId = state.currentRoom;
        if (!item || !currentUser() || !isCurrentRoom(roomId)) return;
        const sent = await sendMessage({ imageUrl: item.url });
        if (sent && isCurrentRoom(roomId)) {
            reportChatGifAnalytics(item.analytics?.onsent, fetchImpl);
            root.querySelector('#chat-sticker-picker')?.classList.add('hidden');
            setStatus(`${activeChatMediaType === 'gif' ? 'GIF' : 'Sticker'} gesendet.`);
        }
    }

    function formatVoiceDuration(seconds) {
        const total = Math.max(0, Math.floor(Number(seconds) || 0));
        return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    }

    function clearVoiceDraft() {
        const audio = root.querySelector('#chat-voice-preview-audio');
        audio?.pause();
        audio?.removeAttribute('src');
        audio?.load();
        if (voicePreviewUrl) URL.revokeObjectURL(voicePreviewUrl);
        voicePreviewUrl = '';
        voiceDraft = null;
        root.querySelector('#chat-voice-preview')?.classList.add('hidden');
    }

    function updateRecordingClock() {
        const elapsed = activeVoiceRecorder?.getDurationSeconds?.() || 0;
        const display = root.querySelector('#chat-voice-recording-time');
        if (display) display.textContent = formatVoiceDuration(elapsed);
    }

    async function startVoiceRecording() {
        if (state.destroyed || activeVoiceRecorder || !currentUser() || !state.roomSelected) return;
        clearVoiceDraft();
        const button = root.querySelector('#chat-voice-record-btn');
        if (button) button.disabled = true;
        try {
            const recorder = createVoiceMessageRecorder({
                onLimitReached: () => setStatus('Aufnahmelimit von zwei Minuten erreicht.')
            });
            activeVoiceRecorder = recorder;
            await recorder.start();
            if (state.destroyed) {
                await recorder.cancel();
                activeVoiceRecorder = null;
                return;
            }
            root.querySelector('#chat-voice-recording')?.classList.remove('hidden');
            root.querySelector('#chat-voice-record-btn')?.classList.add('recording');
            setStatus('Aufnahme läuft. Sprich jetzt – maximal zwei Minuten.');
            updateRecordingClock();
            voiceRecordingTimer = setInterval(updateRecordingClock, 250);
        } catch (error) {
            activeVoiceRecorder = null;
            setStatus(error?.name === 'NotAllowedError'
                ? 'Mikrofonzugriff wurde nicht erlaubt.'
                : error.message || 'Sprachnachricht konnte nicht aufgenommen werden.');
        } finally {
            if (!state.destroyed && button) button.disabled = false;
        }
    }

    async function stopVoiceRecording() {
        const recorder = activeVoiceRecorder;
        if (!recorder) return;
        activeVoiceRecorder = null;
        clearInterval(voiceRecordingTimer);
        voiceRecordingTimer = null;
        root.querySelector('#chat-voice-recording')?.classList.add('hidden');
        root.querySelector('#chat-voice-record-btn')?.classList.remove('recording');
        try {
            const result = await recorder.stop();
            if (!result || state.destroyed) return;
            voiceDraft = result;
            voicePreviewUrl = URL.createObjectURL(result.file);
            const audio = root.querySelector('#chat-voice-preview-audio');
            if (audio) {
                audio.src = voicePreviewUrl;
                audio.load();
            }
            root.querySelector('#chat-voice-preview')?.classList.remove('hidden');
            setStatus(`Aufnahme (${formatVoiceDuration(result.durationSeconds)}) – Vorschau anhören oder senden.`);
        } catch (error) {
            setStatus(`Aufnahme konnte nicht verarbeitet werden: ${error.message}`);
        }
    }

    async function cancelVoiceRecording() {
        const recorder = activeVoiceRecorder;
        activeVoiceRecorder = null;
        clearInterval(voiceRecordingTimer);
        voiceRecordingTimer = null;
        root.querySelector('#chat-voice-recording')?.classList.add('hidden');
        root.querySelector('#chat-voice-record-btn')?.classList.remove('recording');
        if (recorder) await recorder.cancel().catch(() => {});
        clearVoiceDraft();
        setStatus('Aufnahme verworfen.');
    }

    async function sendVoiceDraftOnce() {
        if (!voiceDraft || !currentUser() || !state.roomSelected || state.destroyed) return false;
        const draft = voiceDraft;
        const roomId = state.currentRoom;
        const button = root.querySelector('#chat-voice-send-btn');
        if (button) button.disabled = true;
        try {
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                throw new Error('Du bist offline. Die Aufnahme bleibt hier erhalten; Audiodateien werden noch nicht in einen Offline-Upload vorgemerkt.');
            }
            setStatus('Sprachnachricht wird sicher hochgeladen …');
            const uploaded = await uploadMedia(draft.file, 'chat', { signal: featureAbort.signal });
            if (!isCurrentRoom(roomId)) throw new Error('Der Chat wurde während des Uploads gewechselt. Die Aufnahme bleibt als Vorschau erhalten.');
            const sent = await sendMessage({
                mediaUrl: uploaded.url,
                mediaName: uploaded.name,
                mediaType: uploaded.mediaType,
                messageType: 'voice',
                voiceDurationSeconds: draft.durationSeconds
            });
            if (!sent) return false;
            clearVoiceDraft();
            setStatus('Sprachnachricht gesendet.');
            return true;
        } catch (error) {
            if (!state.destroyed) setStatus(`Sprachnachricht konnte nicht gesendet werden: ${error.message}`);
            return false;
        } finally {
            if (!state.destroyed && button) button.disabled = false;
        }
    }

    const sendVoiceDraft = createVoiceMessageSendGuard(
        sendVoiceDraftOnce,
        () => root.querySelector('#chat-voice-send-btn')
    );


    async function startDirectCall(video = false) {
        const peer = renderCallControls();
        if (!peer) return;
        try {
            await calls.startCall({ roomId: state.currentRoom, peer, video });
        } catch (error) {
            if (!state.destroyed) setStatus(describeWebRtcCallError(error));
        }
    }

    async function acceptIncomingCall() {
        const invite = state.incomingCall;
        if (!invite) return;
        try {
            await calls.acceptCall(invite);
            state.incomingCall = null;
            renderIncomingCall();
        } catch (error) {
            setStatus(describeWebRtcCallError(error));
        }
    }

    async function declineIncomingCall() {
        const invite = state.incomingCall;
        if (!invite) return;
        try {
            await calls.declineCall(invite);
            state.incomingCall = null;
            renderIncomingCall();
        } catch (error) {
            setStatus(describeWebRtcCallError(error));
        }
    }

    async function reportCurrentChat() {
        if (!state.roomSelected || state.destroyed) return;
        if (!window.confirm('Die Administratoren können nach dem Melden den Verlauf dieses Chats einschließlich seiner Dateien prüfen. Fortfahren?')) return;
        const reason = window.prompt('Grund der Meldung (optional):', '');
        if (reason === null) return;
        const button = root.querySelector('#chat-report-btn');
        if (button) button.disabled = true;
        try {
            await reportService.submitReport(state.currentRoom, reason);
            setStatus('Der Chat wurde an die Administratoren gemeldet.');
        } catch (error) {
            if (!state.destroyed) setStatus(`Chatmeldung konnte nicht gesendet werden: ${error.message}`);
        } finally {
            if (!state.destroyed && button) button.disabled = false;
        }
    }

    function showOverview() {
        if (state.destroyed) return;
        state.currentRoom = '';
        state.roomSelected = false;
        activeMessageUnsubscribe?.();
        activeMessageUnsubscribe = null;
        activeReadReceiptsUnsubscribe?.();
        activeReadReceiptsUnsubscribe = null;
        activePollUnsubscribe?.();
        activePollUnsubscribe = null;
        clearReadByListeners();
        cleanupMap(state.reactionUnsubscribers);
        state.messageReactions.clear();
        clearPollVoteListeners();
        syncTyping('');
        state.roomReadReceiptsByUid.clear();
        state.latestMessageIds.clear();
        state.latestMessageTimestamp = null;
        state.messages = [];
        state.polls = [];
        state.oldestCursor = null;
        state.hasOlderMessages = false;
        state.loadingOlderMessages = false;
        state.hasLoadedMessages = false;
        state.replyingTo = null;
        state.openReactionPickerMessageId = null;
        root.querySelector('#chat-report-btn')?.classList.add('hidden');
        root.querySelector('#toggle-chat-settings-btn')?.classList.add('hidden');
        root.querySelector('#chat-settings-panel')?.classList.add('hidden');
        view.renderReplyPreview(null);
        setStatus('');
        view.showOverview();
        renderPresence();
        setMobileChatOpen(false);
        const historyState = history.state;
        if (historyState?.huettenPortal && historyState.tab === 'chat') {
            const overviewState = { ...historyState, overlay: null };
            delete overviewState.chatRoomId;
            history.replaceState(overviewState, '', location.href);
        }
    }

    function openNewChatModal() {
        const modal = getElement('#new-chat-modal');
        const userList = getElement('#new-chat-user-list');
        const adminSection = getElement('#admin-create-channel-section');
        if (!modal || !userList) return;
        userList.innerHTML = '';
        adminSection?.classList.toggle('hidden', state.profile?.role !== 'admin');
        state.users.forEach(user => {
            if (user.email === currentUser()?.email) return;
            const item = document.createElement('div');
            item.className = 'chat-room-item';
            item.style.borderRadius = 'var(--radius-sm)';
            item.style.border = '1px solid var(--border-strong)';
            item.innerHTML = renderUserProfileBadge(user, { maxTags: 3, showEmail: true });
            item.addEventListener('click', () => {
                const roomId = `dm_${getDMId(currentUser().email, user.email)}`;
                switchRoom(roomId, user.name || user.email, 'Privater Chat', getAvatarMarkup(user));
                modal.classList.add('hidden');
            });
            userList.appendChild(item);
        });
        modal.classList.remove('hidden');
    }

    async function createChannel() {
        if (!service.canManageChannels()) return;
        const input = getElement('#modal-new-tag-input');
        const name = input?.value.trim();
        if (!name) return;
        if (!isValidChatChannelName(name)) {
            alert('Kanalnamen müssen 1 bis 120 Zeichen lang sein und dürfen keine Schrägstriche oder Steuerzeichen enthalten.');
            return;
        }
        if (state.tags.some(tag => tag.name.toLowerCase() === name.toLowerCase())) {
            alert('Diesen Tag bzw. Kanal gibt es bereits.');
            return;
        }
        try {
            await repository.addTag({ name });
            input.value = '';
            getElement('#new-chat-modal')?.classList.add('hidden');
        } catch (error) {
            alert(`Fehler beim Erstellen des Kanals: ${error.message}`);
        }
    }

    async function handleImageSelection(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        const maxSize = isSupportedImageFile(file) ? 10 : isSupportedVideoFile(file) ? 50 : 25;
        const status = getElement('#chat-poll-status');
        if (file.size > maxSize * 1024 * 1024) {
            if (status) status.textContent = `Das Medium darf höchstens ${maxSize} MB groß sein.`;
            event.target.value = '';
            return;
        }
        clearPollImageSelection();
        selectedPollImageFile = file;
        selectedPollImagePreviewUrl = URL.createObjectURL(file);
        const image = getElement('#chat-poll-image-preview');
        const video = getElement('#chat-poll-video-preview');
        const filePreview = getElement('#chat-poll-file-preview');
        if (isSupportedImageFile(file)) {
            image.src = selectedPollImagePreviewUrl;
            image.classList.remove('hidden');
            video?.classList.add('hidden');
            filePreview?.classList.add('hidden');
        } else if (isSupportedVideoFile(file)) {
            if (video) {
                video.src = selectedPollImagePreviewUrl;
                video.classList.remove('hidden');
            }
            image?.classList.add('hidden');
            filePreview?.classList.add('hidden');
        } else {
            if (filePreview) {
                filePreview.textContent = file.name;
                filePreview.classList.remove('hidden');
            }
            image?.classList.add('hidden');
            video?.classList.add('hidden');
        }
        getElement('#chat-poll-image-preview-wrap')?.classList.remove('hidden');
        if (status) status.textContent = '';
        if (isSupportedImageFile(file)) {
            try {
                const { createImagePreview } = await import('../../shared/media/image-optimization.js');
                const preview = await createImagePreview(file, { signal: featureAbort.signal });
                if (state.destroyed || selectedPollImageFile !== file || preview === file) return;
                const previewUrl = URL.createObjectURL(preview);
                URL.revokeObjectURL(selectedPollImagePreviewUrl);
                selectedPollImagePreviewUrl = previewUrl;
                if (image) image.src = previewUrl;
            } catch (error) {
                if (error?.name !== 'AbortError') console.warn('Chat-Bildvorschau konnte nicht verkleinert werden:', error);
            }
        }
    }

    async function startSpeechRecognition() {
        if (state.destroyed) return;
        const button = root.querySelector('#chat-speech-btn');
        const input = root.querySelector('#chat-input');
        if (Capacitor.isNativePlatform()) {
            button?.classList.add('recording');
            setStatus('Spracheingabe wird gestartet …');
            try {
                const { SpeechRecognition } = await import('@capgo/capacitor-speech-recognition');
                const transcript = await getNativeSpeechTranscript(SpeechRecognition);
                if (state.destroyed) return;
                if (!transcript) {
                    setStatus('Es wurde kein Text erkannt.');
                    return;
                }
                input.value = transcript;
                updateTypingState();
                setStatus('Text übernommen – du kannst ihn vor dem Senden bearbeiten.');
            } catch (error) {
                console.error('Native Spracheingabe fehlgeschlagen:', error);
                setStatus(error.message || 'Spracheingabe fehlgeschlagen.');
            } finally {
                button?.classList.remove('recording');
            }
            return;
        }
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
            setStatus('Spracheingabe wird von diesem Browser nicht unterstützt.');
            return;
        }
        const recognition = new SpeechRecognition();
        activeSpeechRecognition = recognition;
        recognition.lang = 'de-DE';
        recognition.interimResults = true;
        recognition.continuous = false;
        let transcript = '';
        recognition.onstart = () => {
            if (state.destroyed) {
                recognition.abort();
                return;
            }
            button?.classList.add('recording');
            setStatus('Ich höre zu …');
        };
        recognition.onresult = event => {
            if (state.destroyed) return;
            transcript = Array.from(event.results).map(result => result[0].transcript).join(' ');
            input.value = transcript.trim();
            updateTypingState();
        };
        recognition.onerror = event => {
            if (!state.destroyed) setStatus(event.error === 'not-allowed' ? 'Mikrofonzugriff wurde nicht erlaubt.' : 'Spracheingabe fehlgeschlagen.');
        };
        recognition.onend = () => {
            if (activeSpeechRecognition === recognition) activeSpeechRecognition = null;
            button?.classList.remove('recording');
            if (transcript && !state.destroyed) setStatus('Text übernommen – du kannst ihn vor dem Senden bearbeiten.');
        };
        recognition.start();
    }

    const timelineActions = {
        deleteMessage,
        deletePoll,
        loadOlderMessages,
        messagesRendered: message => {
            const latest = message?.data;
            if (!latest) return;
            state.latestMessageTimestamp = latest.createdAt || latest.timestamp || null;
            markVisibleRoomRead();
            markActiveMessagesAsRead(state.currentRoom);
        },
        replyToMessage: setReplyTarget,
        scrollToMessage,
        toggleReaction,
        toggleReactionPicker: messageId => {
            state.openReactionPickerMessageId = state.openReactionPickerMessageId === messageId ? null : messageId;
            renderTimeline();
        },
        voteInPoll,
        withdrawPollVote
    };

    function updateDirectory({ users = state.users, tags = state.tags, profile = state.profile } = {}) {
        if (state.destroyed) return;
        state.users = users || [];
        state.tags = tags || [];
        state.profile = profile || null;
        if (state.roomSelected && !service.canAccessRoom(state.currentRoom)) {
            switchRoom('global', 'Hütten-Hauptchat', 'Öffentlicher Raum für alle', '');
            return;
        }
        renderRooms();
        renderPresence();
        renderGroupSettings(state.currentRoom.startsWith('tag_') ? state.currentRoom.slice(4) : '');
        renderCallControls();
        renderIncomingCall();
    }

    function updateUnreadCounts() {
        renderRooms();
    }

    function start() {
        if (!root || state.destroyed || !currentUser()) return;
        try {
            calls.start();
            state.callState = calls.getState?.() || state.callState;
            state.incomingCall = calls.getIncomingCalls?.()[0] || state.incomingCall;
            renderCallState();
        } catch (error) {
            setStatus(`Anrufe konnten nicht aktiviert werden: ${error.message}`);
        }
        presence.start(currentUser());
        resetPollOptions();
        renderRooms();
        renderCallControls();
        const rooms = service.getRooms();
        const room = getInitialChatRoom(rooms, initialRoomId);
        if (room) {
            const isGlobal = room.id === 'global';
            switchRoom(
                room.id,
                room.title,
                isGlobal ? 'Öffentlicher Raum für alle' : 'Chat',
                ''
            );
        } else if (initialRoomId && service.canAccessRoom(initialRoomId)) {
            switchRoom(initialRoomId, 'Chat', 'Chat');
        } else {
            showOverview();
        }
        if (!activeRealtimeMessageRefreshUnsubscribe) {
            activeRealtimeMessageRefreshUnsubscribe = subscribeToChatRealtimeRefresh({
                realtimeDb,
                realtime,
                uid: currentUser().uid,
                getCurrentRoom: () => state.roomSelected ? state.currentRoom : '',
                refreshRoom: roomId => {
                    if (state.roomSelected && isCurrentRoom(roomId)) {
                        subscribeToRoom(roomId);
                        subscribeToReadReceipts(roomId);
                    }
                },
                onError: error => console.warn('Chat-RTDB-Aktualisierung ist nicht verfügbar; Polling bleibt aktiv:', error)
            });
        }
        window.portalChat = api;
        window.switchChatRoom = switchRoom;
        window.dispatchEvent(new CustomEvent('portal:chat-ready'));
    }

    function handlePageHide() {
        if (currentTypingRef) realtime.remove(currentTypingRef).catch(() => {});
        if (!dependencies.presenceService) presence.pause();
    }

    function handlePageShow() {
        if (!dependencies.presenceService) presence.resume();
    }

    function destroy() {
        if (state.destroyed) return;
        state.destroyed = true;
        featureAbort.abort();
        activeMessageUnsubscribe?.();
        activeRealtimeMessageRefreshUnsubscribe?.();
        activeReadReceiptsUnsubscribe?.();
        activePollUnsubscribe?.();
        activeTypingUnsubscribe?.();
        cleanupMap(state.messageUnsubscribers);
        cleanupMap(state.reactionUnsubscribers);
        cleanupMap(state.pollVoteUnsubscribers);
        clearTimeout(typingTimeout);
        activeSpeechRecognition?.abort?.();
        activeSpeechRecognition = null;
        clearInterval(voiceRecordingTimer);
        voiceRecordingTimer = null;
        activeVoiceRecorder?.cancel?.().catch(() => {});
        activeVoiceRecorder = null;
        clearVoiceDraft();
        clearTimeout(chatMediaSearchTimer);
        activeChatMediaSearchAbort?.abort();
        if (ownsCallService) void calls.destroy();
        else {
            root.querySelectorAll('#chat-call-remote-audio, #chat-call-remote-video, #chat-call-local-video').forEach(media => {
                media.pause();
                media.srcObject = null;
            });
        }
        timers.forEach(timer => clearTimeout(timer));
        timers.clear();
        if (currentTypingRef) {
            realtime.remove(currentTypingRef).catch(error => console.error('Schreibstatus konnte nicht beendet werden:', error));
            currentTypingRef = null;
        }
        clearPollImageSelection();
        unsubscribePresence?.();
        if (!dependencies.presenceService) presence.stop();
        setMobileChatOpen(false);
        if (window.switchChatRoom === switchRoom) {
            if (previousSwitchChatRoom) window.switchChatRoom = previousSwitchChatRoom;
            else delete window.switchChatRoom;
        }
        if (window.portalChat === api) {
            if (previousPortalChat) window.portalChat = previousPortalChat;
            else delete window.portalChat;
        }
        state.messages = [];
        state.polls = [];
        state.typingUserIds.clear();
    }

    const api = {
        destroy,
        getAssistantChatContext: () => service.getAssistantContext(state.messages),
        getCurrentRoom: () => state.currentRoom,
        markRoomRead: roomId => {
            if (!service.canAccessRoom(roomId)) throw new Error('Du hast keinen Zugriff auf diesen Chat.');
            if ((!state.roomSelected || state.currentRoom !== roomId) && !switchRoom(roomId)) return false;
            markVisibleRoomRead();
            markActiveMessagesAsRead(roomId);
            return true;
        },
        sendQuickReply: async (roomId, text) => {
            if (typeof roomId !== 'string' || typeof text !== 'string' || !text.trim() || text.length > 4000) return false;
            if (!service.canAccessRoom(roomId)) throw new Error('Du hast keinen Zugriff auf diesen Chat.');
            if ((!state.roomSelected || state.currentRoom !== roomId) && !switchRoom(roomId)) return false;
            const input = root.querySelector('#chat-input');
            if (!input) return false;
            input.value = text.trim();
            return sendMessage();
        },
        renderChatPresence: renderPresence,
        renderGroupSettings,
        renderChatRooms: renderRooms,
        showOverview,
        switchRoom,
        updateDirectory,
        updateUnreadCounts
    };

    const eventActions = {
        addPollOption,
        cancelReply: () => {
            state.replyingTo = null;
            view.renderReplyPreview(null);
        },
        clearPollImageSelection,
        closePollModal,
        closeReactionPicker: () => {
            state.openReactionPickerMessageId = null;
            renderTimeline();
        },
        createChannel,
        handleImageSelection,
        handlePageHide,
        handlePageShow,
        handleVisibilityOrFocus,
        hasOpenReactionPicker: () => Boolean(state.openReactionPickerMessageId),
        openMemberProfile: uid => dependencies.openMemberProfile?.(uid),
        openNewChatModal,
        resetPollOptions,
        reportCurrentChat,
        acceptIncomingCall,
        cancelVoiceRecording,
        declineIncomingCall,
        hangupCall: () => { void calls.hangup(); },
        sendVoiceDraft,
        sendMessage,
        openChatMediaPicker,
        sendChatMedia,
        searchChatMedia,
        setChatMediaType,
        startSpeechRecognition,
        startDirectCall,
        startVideoDirectCall: () => startDirectCall(true),
        startVoiceRecording,
        stopVoiceRecording,
        submitPoll,
        updateTypingState,
        uploadAttachment
    };

    return { start, destroy, api, actions: eventActions, view, signal: featureAbort.signal, updateDirectory, updateUnreadCounts, switchRoom };
}