import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebRtcCallService, hasVideoTrackInSdp, WEBRTC_STUN_SERVERS } from '../src/tabs/chat/services/webrtc-call-service.mjs';

function createRealtimeMock({ beforeSet, beforeUpdate } = {}) {
    const root = {};
    const listeners = new Set();
    let nextId = 0;
    const pathFor = reference => typeof reference === 'string' ? reference : reference.path;
    const readPath = path => path.split('/').filter(Boolean).reduce((value, part) => value?.[part], root);
    const writePath = (path, value) => {
        const parts = path.split('/').filter(Boolean);
        const key = parts.pop();
        const parent = parts.reduce((value, part) => value[part] ||= {}, root);
        if (value === null) delete parent[key];
        else parent[key] = value;
    };
    const clone = value => value == null ? null : structuredClone(value);
    const notify = changedPath => {
        for (const listener of listeners) {
            if (changedPath === listener.path || changedPath.startsWith(`${listener.path}/`) || listener.path.startsWith(`${changedPath}/`)) {
                listener.next({ val: () => clone(readPath(listener.path)) });
            }
        }
    };
    return {
        root,
        realtime: {
            ref: (_db, path) => ({ path }),
            push: reference => ({ path: `${pathFor(reference)}/call-${++nextId}`, key: `call-${nextId}` }),
            set: async (reference, value) => {
                await beforeSet?.(reference, value);
                writePath(pathFor(reference), clone(value));
                notify(pathFor(reference));
            },
            update: async (reference, patch) => {
                await beforeUpdate?.(reference, patch);
                const path = pathFor(reference);
                writePath(path, { ...(readPath(path) || {}), ...clone(patch) });
                notify(path);
            },
            remove: async reference => { writePath(pathFor(reference), null); notify(pathFor(reference)); },
            onValue: (reference, next, error) => {
                const listener = { path: pathFor(reference), next, error };
                listeners.add(listener);
                next({ val: () => clone(readPath(listener.path)) });
                return () => listeners.delete(listener);
            },
            serverTimestamp: () => Date.now()
        }
    };
}

function createMediaDevices(tracks, constraints = []) {
    return {
        getUserMedia: async constraint => {
            constraints.push(constraint);
            const audioTrack = { kind: 'audio', stopped: false, stop() { this.stopped = true; } };
            const videoTracks = constraint.video
                ? [{ kind: 'video', stopped: false, stop() { this.stopped = true; } }]
                : [];
            tracks.push(audioTrack, ...videoTracks);
            const streamTracks = [audioTrack, ...videoTracks];
            return {
                getTracks: () => streamTracks,
                getAudioTracks: () => [audioTrack],
                getVideoTracks: () => streamTracks.filter(track => track.kind === 'video'),
                addTrack: track => streamTracks.push(track),
                removeTrack: track => {
                    const index = streamTracks.indexOf(track);
                    if (index >= 0) streamTracks.splice(index, 1);
                }
            };
        }
    };
}

class FakeMediaStream {
    constructor(tracks = []) { this.tracks = [...tracks]; }
    addTrack(track) { this.tracks.push(track); }
    getTracks() { return this.tracks; }
    getAudioTracks() { return this.tracks.filter(track => track.kind === 'audio'); }
    getVideoTracks() { return this.tracks.filter(track => track.kind === 'video'); }
}

function createPeerConnectionFactory() {
    const connections = [];
    class FakePeerConnection {
        constructor(configuration) {
            this.configuration = configuration;
            this.connectionState = 'new';
            this.iceConnectionState = 'new';
            this.addedCandidates = [];
            this.addedTracks = [];
            this.closed = false;
            this.id = connections.length + 1;
            connections.push(this);
        }
        addTrack(track) {
            this.addedTracks.push(track);
            const sender = { track, replaceTrack: async nextTrack => { sender.track = nextTrack; } };
            this.senders ||= [];
            this.senders.push(sender);
            return sender;
        }
        addTransceiver(kind, options) {
            const sender = { track: null, replaceTrack: async nextTrack => { sender.track = nextTrack; } };
            const transceiver = { kind, direction: options?.direction, sender, receiver: { track: { kind } } };
            this.senders ||= [];
            this.senders.push(sender);
            this.transceivers ||= [];
            this.transceivers.push(transceiver);
            return transceiver;
        }
        getTransceivers() { return this.transceivers || []; }
        createDataChannel(label) {
            this.controlChannel = {
                label,
                readyState: 'open',
                sent: [],
                send: message => this.controlChannel.sent.push(message)
            };
            return this.controlChannel;
        }
        getSenders() { return this.senders || []; }
        async createOffer() {
            const videoTransceiver = this.transceivers?.find(transceiver => transceiver.kind === 'video');
            const hasVideoTrack = this.addedTracks.some(track => track.kind === 'video') ||
                videoTransceiver?.sender.track?.kind === 'video';
            const videoMediaLine = videoTransceiver
                ? `\r\nm=video 9 UDP/TLS/RTP/SAVPF 96${hasVideoTrack ? '\r\na=msid:stream video-track' : ''}`
                : '';
            return { type: 'offer', sdp: `m=audio 9 UDP/TLS/RTP/SAVPF 111${videoMediaLine}` };
        }
        async createAnswer() { return { type: 'answer', sdp: `answer-sdp-${this.id}` }; }
        async setLocalDescription(description) {
            this.localDescription = description;
            this.onicecandidate?.({ candidate: {
                candidate: `candidate:${this.id}`,
                sdpMid: 'audio',
                sdpMLineIndex: 0,
                toJSON() { return { candidate: this.candidate, sdpMid: this.sdpMid, sdpMLineIndex: this.sdpMLineIndex }; }
            } });
        }
        async setRemoteDescription(description) { this.remoteDescription = description; }
        async addIceCandidate(candidate) { this.addedCandidates.push(candidate); }
        close() { this.closed = true; this.connectionState = 'closed'; }
    }
    return { PeerConnectionCtor: FakePeerConnection, connections };
}

function createService({ uid, email, realtimeDb, realtime, PeerConnectionCtor, MediaStreamCtor = FakeMediaStream, tracks, constraints = [], mediaDevices = createMediaDevices(tracks, constraints), iceServers, getIceServers, onIncomingCalls = () => {}, onStateChange = () => {}, notifyIncomingCall = () => {}, statusWriteTimeoutMs, setTimer, clearTimer }) {
    return createWebRtcCallService({
        auth: { currentUser: { uid, email } },
        realtimeDb,
        realtime,
        getIceServers,
        mediaDevices,
        PeerConnectionCtor,
        MediaStreamCtor,
        iceServers,
        onIncomingCalls,
        onStateChange,
        notifyIncomingCall,
        statusWriteTimeoutMs,
        setTimer,
        clearTimer
    });
}

test('direct call exchanges offer, answer and ICE candidates, then ends and releases media', async () => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const aliceTracks = [];
    const bobTracks = [];
    const alice = createService({ uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime, PeerConnectionCtor: peers.PeerConnectionCtor, tracks: aliceTracks });
    let incoming = [];
    const bob = createService({ uid: 'bob', email: 'bob@example.com', realtimeDb: {}, realtime: database.realtime, PeerConnectionCtor: peers.PeerConnectionCtor, tracks: bobTracks, onIncomingCalls: calls => { incoming = calls; } });

    alice.start();
    bob.start();
    await alice.startCall({ roomId: 'dm_alice@example.com_bob@example.com', peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' } });
    assert.equal(incoming.length, 1);
    assert.equal(incoming[0].data.status, 'ringing');
    const callId = incoming[0].id;

    await bob.acceptCall(incoming[0]);
    await new Promise(resolve => setImmediate(resolve));

    assert.deepEqual(peers.connections.map(peer => peer.configuration.iceServers), [WEBRTC_STUN_SERVERS, WEBRTC_STUN_SERVERS]);
    assert.equal(peers.connections[0].remoteDescription.type, 'answer');
    assert.equal(peers.connections[1].remoteDescription.type, 'offer');
    assert.ok(peers.connections[0].addedCandidates.length > 0);
    assert.ok(peers.connections[1].addedCandidates.length > 0);

    await alice.hangup();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(database.root.callInvites.bob[callId].status, 'ended');
    assert.equal(alice.getState().phase, 'ended');
    assert.equal(bob.getState().phase, 'ended');
    assert.deepEqual(peers.connections[0].controlChannel.sent, [
        '{"type":"video-mode","enabled":false}',
        'hangup'
    ]);
    assert.match(bob.getState().message, /gegenüber hat den Anruf beendet/i);
    assert.equal(peers.connections[0].closed, true);
    assert.equal(peers.connections[1].closed, true);
    assert.equal(aliceTracks[0].stopped, true);
    assert.equal(bobTracks[0].stopped, true);

    await alice.destroy();
    await bob.destroy();
});

test('a callee hangup reaches the caller over WebRTC and releases media', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const callerTracks = [];
    const calleeTracks = [];
    let incoming = [];
    const caller = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: callerTracks
    });
    const callee = createService({
        uid: 'bob', email: 'bob@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: calleeTracks,
        onIncomingCalls: calls => { incoming = calls; }
    });
    t.after(async () => {
        await caller.destroy();
        await callee.destroy();
    });

    caller.start();
    callee.start();
    await caller.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' },
        video: true
    });
    const invite = incoming[0];
    await callee.acceptCall(invite);

    const remoteChannel = {
        readyState: 'open',
        sent: [],
        send(message) {
            this.sent.push(message);
            peers.connections[0].controlChannel.onmessage({ data: message });
        }
    };
    peers.connections[1].ondatachannel({ channel: remoteChannel });
    await callee.hangup();
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(caller.getState().phase, 'ended');
    assert.match(caller.getState().message, /gegenüber hat den Anruf beendet/i);
    assert.equal(callee.getState().phase, 'ended');
    assert.equal(peers.connections[0].closed, true);
    assert.equal(peers.connections[1].closed, true);
    assert.ok([...callerTracks, ...calleeTracks].every(track => track.stopped));
    assert.deepEqual(remoteChannel.sent, [
        '{"type":"video-mode","enabled":true}',
        'hangup'
    ]);
});

test('hangup ends locally and reports RTDB permission failures without retaining the call screen', async t => {
    const database = createRealtimeMock({
        beforeUpdate: async (reference, patch) => {
            if (reference.path.startsWith('callInvites/') && ['cancelled', 'ended'].includes(patch.status)) {
                throw Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' });
            }
        }
    });
    const peers = createPeerConnectionFactory();
    const states = [];
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [], onStateChange: state => states.push(state)
    });
    t.after(async () => { await alice.destroy(); });

    alice.start();
    await alice.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' }
    });

    await alice.hangup();

    assert.equal(alice.getState().phase, 'ended');
    assert.equal(peers.connections[0].closed, true);
    assert.match(states.at(-1).message, /lokal getrennt.*Firebase-RTDB.*Realtime Database.*Regeln/i);
});

test('hangup does not wait indefinitely for an RTDB status write', async t => {
    const database = createRealtimeMock({
        beforeUpdate: async (reference, patch) => {
            if (reference.path.startsWith('callInvites/') && ['cancelled', 'ended'].includes(patch.status)) {
                await new Promise(() => {});
            }
        }
    });
    const peers = createPeerConnectionFactory();
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [], statusWriteTimeoutMs: 5
    });
    t.after(async () => { await alice.destroy(); });

    alice.start();
    await alice.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' }
    });

    await alice.hangup();

    assert.equal(alice.getState().phase, 'ended');
    assert.equal(peers.connections[0].closed, true);
    assert.match(alice.getState().message, /nicht rechtzeitig geantwortet/i);
});

test('hangup closes the local call UI before a pending RTDB status write finishes', async t => {
    const database = createRealtimeMock({
        beforeUpdate: async (reference, patch) => {
            if (reference.path.startsWith('callInvites/') && ['cancelled', 'ended'].includes(patch.status)) {
                await new Promise(() => {});
            }
        }
    });
    const peers = createPeerConnectionFactory();
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [], statusWriteTimeoutMs: 1000
    });
    t.after(async () => { await alice.destroy(); });

    alice.start();
    await alice.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' }
    });

    const hangingUp = alice.hangup();
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(alice.getState().phase, 'ended');
    assert.equal(peers.connections[0].closed, true);
    await hangingUp;
});

test('hanging up while the invite is being written cancels it before it can ring the callee', async t => {
    let releaseInviteWrite;
    let markInviteWriteStarted;
    const inviteWriteGate = new Promise(resolve => { releaseInviteWrite = resolve; });
    const inviteWriteStarted = new Promise(resolve => { markInviteWriteStarted = resolve; });
    const database = createRealtimeMock({
        beforeSet: async (reference, value) => {
            if (reference.path.startsWith('callInvites/') && value.status === 'ringing') {
                markInviteWriteStarted();
                await inviteWriteGate;
            }
        }
    });
    const peers = createPeerConnectionFactory();
    let notifications = 0;
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [],
        setTimer: () => 1,
        clearTimer: () => {},
        notifyIncomingCall: async () => { notifications += 1; }
    });
    t.after(async () => { await alice.destroy(); });

    alice.start();
    const startingCall = alice.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' }
    });
    await inviteWriteStarted;
    await alice.hangup();
    releaseInviteWrite();

    await assert.rejects(startingCall, /abgebrochen/i);
    const invite = Object.values(database.root.callInvites?.bob || {})[0];
    assert.equal(invite.status, 'cancelled');
    assert.equal(notifications, 0);
    assert.equal(peers.connections[0].closed, true);
});

test('switches the active video track to the other available camera', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const createdTracks = [];
    const mediaDevices = {
        enumerateDevices: async () => [
            { kind: 'videoinput', deviceId: 'front-camera' },
            { kind: 'videoinput', deviceId: 'rear-camera' }
        ],
        getUserMedia: async constraints => {
            const tracks = [];
            if (constraints.audio) tracks.push({
                kind: 'audio', enabled: true, stopped: false,
                stop() { this.stopped = true; }
            });
            if (constraints.video) {
                const deviceId = constraints.video.deviceId?.exact || 'front-camera';
                const videoTrack = {
                    kind: 'video', deviceId, enabled: true, stopped: false,
                    getSettings() { return { deviceId: this.deviceId, facingMode: this.deviceId === 'front-camera' ? 'user' : 'environment' }; },
                    stop() { this.stopped = true; }
                };
                tracks.push(videoTrack);
                createdTracks.push(videoTrack);
            }
            return {
                getTracks: () => tracks,
                getAudioTracks: () => tracks.filter(track => track.kind === 'audio'),
                getVideoTracks: () => tracks.filter(track => track.kind === 'video'),
                removeTrack(track) { const index = tracks.indexOf(track); if (index >= 0) tracks.splice(index, 1); },
                addTrack(track) { tracks.push(track); }
            };
        }
    };
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [], mediaDevices,
        setTimer: () => 1,
        clearTimer: () => {}
    });
    t.after(async () => { await alice.destroy(); });

    alice.start();
    await alice.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' },
        video: true
    });
    const oldTrack = createdTracks[0];
    const sender = peers.connections[0].getSenders().find(item => item.track.kind === 'video');

    assert.equal(await alice.switchCamera(), 'rear-camera');
    assert.equal(sender.track.deviceId, 'rear-camera');
    assert.equal(oldTrack.stopped, true);
    alice.toggleCamera();
    assert.equal(await alice.switchCamera(), 'front-camera');
    assert.equal(sender.track.enabled, false);
});

test('call service uses configured ICE servers so a deployed TURN relay can be used', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const states = [];
    const iceServers = [{ urls: 'turns:relay.example.test:5349', username: 'ephemeral-user', credential: 'ephemeral-password' }];
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [], iceServers,
        onStateChange: state => states.push(state)
    });
    t.after(async () => {
        await alice.hangup();
        await alice.destroy();
    });

    alice.start();
    await alice.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' }
    });

    assert.deepEqual(peers.connections[0].configuration.iceServers, iceServers);
    peers.connections[0].connectionState = 'failed';
    peers.connections[0].onconnectionstatechange();
    assert.match(states.at(-1).message, /Wiederverbindung/);
    peers.connections[0].connectionState = 'connected';
    peers.connections[0].onconnectionstatechange();
    assert.equal(states.at(-1).message, 'Verbunden.');
});

test('uses the fetched TURN configuration for both call participants', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const iceServers = [{ urls: 'turn:free.expressturn.com:3478', username: 'short-lived', credential: 'signed' }];
    const getIceServers = async () => iceServers;
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [], getIceServers
    });
    let incoming = [];
    const bob = createService({
        uid: 'bob', email: 'bob@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [], getIceServers,
        onIncomingCalls: calls => { incoming = calls; }
    });
    t.after(async () => {
        await alice.hangup();
        await alice.destroy();
        await bob.destroy();
    });

    alice.start();
    bob.start();
    await alice.startCall({ roomId: 'dm_alice@example.com_bob@example.com', peer: { id: 'bob', email: 'bob@example.com' } });
    await bob.acceptCall(incoming[0]);

    assert.deepEqual(peers.connections.map(peer => peer.configuration.iceServers), [iceServers, iceServers]);
});

test('uses ICE state changes to report a successful connection and replaces the connecting message', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const aliceStates = [];
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [], onStateChange: state => aliceStates.push(state)
    });
    let incoming = [];
    const bob = createService({
        uid: 'bob', email: 'bob@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [], onIncomingCalls: calls => { incoming = calls; }
    });
    t.after(async () => {
        await alice.hangup();
        await alice.destroy();
        await bob.destroy();
    });

    alice.start();
    bob.start();
    await alice.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com' }
    });
    await bob.acceptCall(incoming[0]);
    await new Promise(resolve => setImmediate(resolve));

    const remoteStream = { peer: 'bob' };
    peers.connections[0].ontrack({ streams: [remoteStream] });
    assert.equal(alice.getState().phase, 'connecting');

    peers.connections[0].iceConnectionState = 'connected';
    peers.connections[0].oniceconnectionstatechange();

    assert.equal(alice.getState().phase, 'connected');
    assert.equal(alice.getState().message, 'Verbunden.');
    assert.equal(alice.getState().remoteStream, remoteStream);
    assert.ok(aliceStates.some(state => state.phase === 'connected' && state.message === 'Verbunden.'));
});

test('video calls negotiate camera tracks for both users and expose video streams in call state', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const aliceTracks = [];
    const bobTracks = [];
    const aliceConstraints = [];
    const bobConstraints = [];
    const aliceStates = [];
    const bobStates = [];
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: aliceTracks, constraints: aliceConstraints,
        onStateChange: state => aliceStates.push(state)
    });
    let incoming = [];
    const bob = createService({
        uid: 'bob', email: 'bob@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: bobTracks, constraints: bobConstraints,
        onIncomingCalls: calls => { incoming = calls; }, onStateChange: state => bobStates.push(state)
    });
    t.after(async () => {
        await alice.hangup();
        await alice.destroy();
        await bob.destroy();
    });

    alice.start();
    bob.start();
    await alice.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' },
        video: true
    });
    assert.match(incoming[0].data.offer.sdp, /m=video/);
    await bob.acceptCall(incoming[0]);
    const remoteStreams = [{ peer: 'alice' }, { peer: 'bob' }];
    peers.connections[0].ontrack({ streams: [remoteStreams[1]] });
    peers.connections[1].ontrack({ streams: [remoteStreams[0]] });

    assert.deepEqual(aliceConstraints[0].video, { facingMode: 'user' });
    assert.deepEqual(bobConstraints[0].video, { facingMode: 'user' });
    assert.ok(aliceStates.some(state => state.isVideo && state.localStream && state.remoteStream === remoteStreams[1]));
    assert.ok(bobStates.some(state => state.isVideo && state.localStream && state.remoteStream === remoteStreams[0]));
    assert.ok(aliceTracks.some(track => track.kind === 'video'));
    assert.ok(bobTracks.some(track => track.kind === 'video'));

});

test('video calls keep remote video available when the local device has no camera', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const callerTracks = [];
    const calleeTracks = [];
    const requestedConstraints = [];
    const audioOnlyDevices = {
        getUserMedia: async constraints => {
            requestedConstraints.push(constraints);
            if (constraints.video) throw Object.assign(new Error('Camera not found'), { name: 'NotFoundError' });
            return createMediaDevices(callerTracks).getUserMedia(constraints);
        }
    };
    let incoming = [];
    const caller = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: callerTracks, mediaDevices: audioOnlyDevices
    });
    const callee = createService({
        uid: 'bob', email: 'bob@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: calleeTracks,
        onIncomingCalls: calls => { incoming = calls; }
    });
    t.after(async () => {
        await caller.destroy();
        await callee.destroy();
    });

    caller.start();
    callee.start();
    await caller.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com' },
        video: true
    });
    const invite = incoming[0];
    await callee.acceptCall(invite);
    const remoteStream = { peer: 'bob-video' };
    peers.connections[0].ontrack({ streams: [remoteStream] });

    assert.equal(requestedConstraints.length, 2);
    assert.deepEqual(requestedConstraints[0].video, { facingMode: 'user' });
    assert.equal(requestedConstraints[1].video, false);
    assert.match(invite.data.offer.sdp, /m=video/);
    assert.equal(caller.getState().isVideo, true);
    assert.equal(caller.getState().hasCamera, false);
    assert.equal(caller.getState().remoteStream, remoteStream);
    assert.equal(peers.connections[0].transceivers[0].sender.track, null);
});

test('video calls can share the screen and restore the camera when sharing stops', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const tracks = [];
    const cameraDevices = createMediaDevices(tracks);
    const screenTracks = [];
    const mediaDevices = {
        ...cameraDevices,
        getDisplayMedia: async constraints => {
            assert.deepEqual(constraints, { video: true, audio: false });
            const screenTrack = {
                kind: 'video',
                readyState: 'live',
                stopped: false,
                stop() { this.stopped = true; this.readyState = 'ended'; }
            };
            screenTracks.push(screenTrack);
            return {
                getTracks: () => [screenTrack],
                getVideoTracks: () => [screenTrack]
            };
        }
    };
    const caller = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks, mediaDevices
    });
    t.after(async () => { await caller.destroy(); });

    caller.start();
    await caller.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' },
        video: true
    });

    const cameraTrack = tracks.find(track => track.kind === 'video');
    const cameraPreview = caller.getState().localStream;
    const videoSender = peers.connections[0].getSenders().find(sender => sender.track.kind === 'video');
    assert.equal(await caller.toggleScreenShare(), true);
    const screenTrack = screenTracks[0];
    assert.equal(videoSender.track, screenTrack);
    assert.equal(caller.getState().isScreenSharing, true);
    assert.equal(caller.getState().localStream.getVideoTracks()[0], screenTrack);

    assert.equal(await caller.toggleScreenShare(), false);
    assert.equal(videoSender.track, cameraTrack);
    assert.equal(caller.getState().isScreenSharing, false);
    assert.equal(caller.getState().localStream, cameraPreview);
    assert.equal(screenTrack.stopped, true);

    assert.equal(await caller.toggleScreenShare(), true);
    const endedByBrowserTrack = screenTracks[1];
    endedByBrowserTrack.readyState = 'ended';
    endedByBrowserTrack.onended();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(videoSender.track, cameraTrack);
    assert.equal(caller.getState().isScreenSharing, false);
    assert.equal(caller.getState().localStream, cameraPreview);
});

test('active calls can mute the microphone and turn video on and off', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const tracks = [];
    const states = [];
    const caller = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks,
        onStateChange: state => states.push(state)
    });
    t.after(async () => {
        await caller.hangup();
        await caller.destroy();
    });

    caller.start();
    await caller.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' },
        video: true
    });

    assert.equal(caller.toggleMicrophone(), true);
    assert.equal(tracks.find(track => track.kind === 'audio').enabled, false);
    assert.equal(caller.toggleCamera(), false);
    assert.equal(tracks.find(track => track.kind === 'video').enabled, false);
    assert.equal(caller.getState().isMuted, true);
    assert.equal(caller.getState().isCameraEnabled, false);
    assert.ok(states.some(state => state.isMuted && state.isCameraEnabled === false));

    assert.equal(caller.toggleMicrophone(), false);
    assert.equal(caller.toggleCamera(), true);
    assert.equal(tracks.find(track => track.kind === 'audio').enabled, true);
    assert.equal(tracks.find(track => track.kind === 'video').enabled, true);
});

test('active voice calls can switch to video and back, synchronizing both peers', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const aliceTracks = [];
    const bobTracks = [];
    let incoming = [];
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: aliceTracks
    });
    const bob = createService({
        uid: 'bob', email: 'bob@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: bobTracks,
        onIncomingCalls: calls => { incoming = calls; }
    });
    t.after(async () => {
        await alice.destroy();
        await bob.destroy();
    });

    alice.start();
    bob.start();
    await alice.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com' }
    });
    const invite = incoming[0];
    assert.match(invite.data.offer.sdp, /m=video/);
    assert.equal(hasVideoTrackInSdp(invite.data.offer.sdp), false);
    await bob.acceptCall(invite);

    const outgoingChannel = peers.connections[0].controlChannel;
    const incomingChannel = {
        readyState: 'open',
        sent: [],
        send(message) {
            this.sent.push(message);
            outgoingChannel.onmessage({ data: message });
        }
    };
    peers.connections[1].ondatachannel({ channel: incomingChannel });
    assert.equal(alice.getState().canToggleVideo, true);
    assert.equal(bob.getState().canToggleVideo, true);

    await alice.setVideoMode(true);
    const callerVideoTrack = aliceTracks.find(track => track.kind === 'video');
    assert.equal(alice.getState().isLocalVideoMode, true);
    assert.equal(alice.getState().hasCamera, true);
    assert.equal(peers.connections[0].transceivers[0].sender.track, callerVideoTrack);
    incomingChannel.onmessage({ data: outgoingChannel.sent.at(-1) });
    assert.equal(bob.getState().isRemoteVideoMode, true);

    await bob.setVideoMode(true);
    const calleeVideoTrack = bobTracks.find(track => track.kind === 'video');
    const calleeVideoMode = incomingChannel.sent.at(-1);
    assert.equal(bob.getState().isLocalVideoMode, true);
    assert.equal(peers.connections[1].transceivers[0].sender.track, calleeVideoTrack);
    outgoingChannel.onmessage({ data: calleeVideoMode });
    assert.equal(alice.getState().isRemoteVideoMode, true);

    await alice.setVideoMode(false);
    assert.equal(alice.getState().isLocalVideoMode, false);
    assert.equal(callerVideoTrack.stopped, true);
    incomingChannel.onmessage({ data: outgoingChannel.sent.at(-1) });
    assert.equal(bob.getState().isRemoteVideoMode, false);
});

test('voice calls can enable receive-only video mode when a camera is unavailable', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const tracks = [];
    const cameraUnavailableDevices = {
        getUserMedia: async constraints => {
            if (constraints.video) throw Object.assign(new Error('Camera not found'), { name: 'NotFoundError' });
            return createMediaDevices(tracks).getUserMedia(constraints);
        }
    };
    const caller = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks, mediaDevices: cameraUnavailableDevices
    });
    t.after(async () => { await caller.destroy(); });

    caller.start();
    await caller.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com' }
    });
    await caller.setVideoMode(true);

    assert.equal(caller.getState().isLocalVideoMode, true);
    assert.equal(caller.getState().hasCamera, false);
    assert.match(caller.getState().message, /Kamera ist nicht verfügbar/);
    assert.equal(peers.connections[0].transceivers[0].sender.track, null);
});

test('SDP video detection distinguishes a negotiated video slot from a live video track', () => {
    assert.equal(hasVideoTrackInSdp('m=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=video 9 UDP/TLS/RTP/SAVPF 96'), false);
    assert.equal(hasVideoTrackInSdp('m=video 9 UDP/TLS/RTP/SAVPF 96\r\na=msid:stream camera'), true);
});

test('remote video tracks without an SDP stream are attached to a renderable stream', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const tracks = [];
    const caller = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks
    });
    t.after(async () => { await caller.destroy(); });

    caller.start();
    await caller.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com' }
    });
    const remoteVideoTrack = { kind: 'video', readyState: 'live' };
    peers.connections[0].ontrack({ track: remoteVideoTrack, streams: [] });
    remoteVideoTrack.onunmute();

    assert.ok(caller.getState().remoteStream instanceof FakeMediaStream);
    assert.deepEqual(caller.getState().remoteStream.getVideoTracks(), [remoteVideoTrack]);
    assert.equal(caller.getState().isVideo, true);
});

test('outgoing calls notify only the verified peer and continue if push delivery fails', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const notifications = [];
    let resolveNotification;
    const notificationAttempt = new Promise(resolve => { resolveNotification = resolve; });
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [],
        notifyIncomingCall: async notification => {
            notifications.push(notification);
            resolveNotification();
            throw new Error('push worker unavailable');
        }
    });
    t.after(async () => {
        await alice.hangup();
        await alice.destroy();
    });

    alice.start();
    const { callId } = await alice.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' },
        video: true
    });
    await notificationAttempt;
    assert.equal(notifications.length, 1);
    assert.deepEqual(notifications[0], {
        callId,
        callerUid: 'alice',
        calleeUid: 'bob',
        roomId: 'dm_alice@example.com_bob@example.com',
        video: true
    });
    assert.equal(alice.getState().phase, 'ringing');
});

test('caller ends an accepted call when ICE stays connecting past the connection timeout', async t => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const aliceTimers = new Map();
    const aliceStates = [];
    let nextTimerId = 0;
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [],
        onStateChange: state => aliceStates.push(state),
        setTimer: (handler, delay) => {
            const id = ++nextTimerId;
            aliceTimers.set(id, { handler, delay });
            return id;
        },
        clearTimer: id => aliceTimers.delete(id)
    });
    let incoming = [];
    const bob = createService({
        uid: 'bob', email: 'bob@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [],
        onIncomingCalls: calls => { incoming = calls; }
    });
    t.after(async () => {
        await alice.destroy();
        await bob.destroy();
    });

    alice.start();
    bob.start();
    await alice.startCall({ roomId: 'dm_alice@example.com_bob@example.com', peer: { id: 'bob', email: 'bob@example.com' } });
    const callId = incoming[0].id;
    await bob.acceptCall(incoming[0]);
    await new Promise(resolve => setImmediate(resolve));

    const connectionTimeout = [...aliceTimers.values()].find(timer => timer.delay === 45_000);
    assert.ok(connectionTimeout, 'caller should keep a timeout after the callee accepts');
    connectionTimeout.handler();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(database.root.callInvites.bob[callId].status, 'ended');
    assert.match(aliceStates.at(-1).message, /TURN-Relay|Netzwerk/);
});

test('direct call rejects non-direct rooms and only the intended callee can accept or decline', async () => {
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    const alice = createService({ uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime, PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [] });
    const bob = createService({ uid: 'bob', email: 'bob@example.com', realtimeDb: {}, realtime: database.realtime, PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [] });
    alice.start();
    bob.start();

    await assert.rejects(alice.startCall({ roomId: 'global', peer: { id: 'bob', email: 'bob@example.com' } }), /privaten Direkt-Chats/);
    await alice.startCall({ roomId: 'dm_alice@example.com_bob@example.com', peer: { id: 'bob', email: 'bob@example.com' } });
    const invite = Object.entries(database.root.callInvites.bob).map(([id, data]) => ({ id, data }))[0];
    const mallory = createService({ uid: 'mallory', email: 'mallory@example.com', realtimeDb: {}, realtime: database.realtime, PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [] });
    await assert.rejects(mallory.acceptCall(invite), /Anrufeinladung/);
    await bob.declineCall(invite);
    assert.equal(database.root.callInvites.bob[invite.id].status, 'rejected');

    await alice.destroy();
    await bob.destroy();
    await mallory.destroy();
});

test('notification decline action only rejects the matching incoming call', async t => {
    const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
    const previousHistory = Object.getOwnPropertyDescriptor(globalThis, 'history');
    const initialUrl = 'https://portal.test/?tab=chat&callAction=decline&callId=call-1';
    Object.defineProperty(globalThis, 'location', {
        configurable: true,
        value: { href: initialUrl, search: '?tab=chat&callAction=decline&callId=call-1' }
    });
    Object.defineProperty(globalThis, 'history', {
        configurable: true,
        value: {
            state: null,
            replaceState(_state, _title, url) {
                globalThis.location.href = url;
                globalThis.location.search = new URL(url).search;
            }
        }
    });
    const restoreGlobals = () => {
        if (previousLocation) Object.defineProperty(globalThis, 'location', previousLocation);
        else delete globalThis.location;
        if (previousHistory) Object.defineProperty(globalThis, 'history', previousHistory);
        else delete globalThis.history;
    };
    const database = createRealtimeMock();
    const peers = createPeerConnectionFactory();
    let incoming = [];
    const alice = createService({
        uid: 'alice', email: 'alice@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: []
    });
    const bob = createService({
        uid: 'bob', email: 'bob@example.com', realtimeDb: {}, realtime: database.realtime,
        PeerConnectionCtor: peers.PeerConnectionCtor, tracks: [],
        onIncomingCalls: calls => { incoming = calls; }
    });
    t.after(async () => {
        await alice.destroy();
        await bob.destroy();
        restoreGlobals();
    });

    alice.start();
    bob.start();
    const { callId } = await alice.startCall({
        roomId: 'dm_alice@example.com_bob@example.com',
        peer: { id: 'bob', email: 'bob@example.com', name: 'Bob' }
    });
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(callId, 'call-1');
    assert.equal(database.root.callInvites.bob[callId].status, 'rejected');
    assert.deepEqual(incoming, []);
    assert.doesNotMatch(globalThis.location.search, /callAction|callId/);
});