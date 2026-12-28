import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebRtcCallService, WEBRTC_STUN_SERVERS } from '../src/tabs/chat/services/webrtc-call-service.mjs';

function createRealtimeMock() {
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
            set: async (reference, value) => { writePath(pathFor(reference), clone(value)); notify(pathFor(reference)); },
            update: async (reference, patch) => {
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

function createMediaDevices(tracks) {
    const track = { stopped: false, stop() { this.stopped = true; } };
    tracks.push(track);
    return { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) };
}

function createPeerConnectionFactory() {
    const connections = [];
    class FakePeerConnection {
        constructor(configuration) {
            this.configuration = configuration;
            this.connectionState = 'new';
            this.addedCandidates = [];
            this.closed = false;
            this.id = connections.length + 1;
            connections.push(this);
        }
        addTrack() {}
        async createOffer() { return { type: 'offer', sdp: `offer-sdp-${this.id}` }; }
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

function createService({ uid, email, realtimeDb, realtime, PeerConnectionCtor, tracks, onIncomingCalls = () => {}, onStateChange = () => {} }) {
    return createWebRtcCallService({
        auth: { currentUser: { uid, email } },
        realtimeDb,
        realtime,
        mediaDevices: createMediaDevices(tracks),
        PeerConnectionCtor,
        onIncomingCalls,
        onStateChange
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
    assert.equal(peers.connections[0].closed, true);
    assert.equal(peers.connections[1].closed, true);
    assert.equal(aliceTracks[0].stopped, true);
    assert.equal(bobTracks[0].stopped, true);

    await alice.destroy();
    await bob.destroy();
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