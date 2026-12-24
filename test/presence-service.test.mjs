import assert from 'node:assert/strict';
import test from 'node:test';
import { createPortalPresenceService } from '../src/core/presence-service.js';

test('presence uses a new path for every RTDB reconnect so an old onDisconnect cannot overwrite it', async () => {
    const listeners = new Map();
    const writes = [];
    const auth = { currentUser: { uid: 'member-1' } };
    const realtime = {
        ref: (_database, path) => ({
            path,
            parent: { key: path.split('/').at(-2) }
        }),
        onValue: (reference, onNext) => {
            listeners.set(reference.path, onNext);
            return () => listeners.delete(reference.path);
        },
        onDisconnect: reference => ({
            set: async value => writes.push({ path: reference.path, value, type: 'onDisconnect' })
        }),
        set: async (reference, value) => writes.push({ path: reference.path, value, type: 'set' }),
        remove: async () => {},
        serverTimestamp: () => Date.now()
    };
    const presence = createPortalPresenceService({ auth, realtimeDb: {}, realtime });
    const emit = async (path, value) => listeners.get(path)?.({ val: () => value });

    try {
        presence.start();
        await emit('.info/connected', true);
        const firstOnlineWrite = writes.find(write => write.type === 'set' && write.value.state === 'online');
        assert.ok(firstOnlineWrite);

        await emit('.info/connected', false);
        await emit('.info/connected', true);
        const onlineWrites = writes.filter(write => write.type === 'set' && write.value.state === 'online');

        assert.equal(onlineWrites.length, 2);
        assert.notEqual(onlineWrites[0].path, onlineWrites[1].path);
        assert.equal(presence.getPresenceMap().get('member-1')?.isOnline, true);
    } finally {
        presence.stop();
    }
});

test('presence permission errors are reported as unavailable instead of falsely showing offline', async () => {
    const listeners = new Map();
    const auth = { currentUser: { uid: 'member-1' } };
    const originalConsoleError = console.error;
    const realtime = {
        ref: (_database, path) => ({ path, parent: { key: 'member-1' } }),
        onValue: (reference, onNext, onError) => {
            listeners.set(reference.path, { onNext, onError });
            return () => listeners.delete(reference.path);
        },
        onDisconnect: () => ({ set: async () => {} }),
        set: async () => { throw new Error('permission denied'); },
        remove: async () => {},
        serverTimestamp: () => Date.now()
    };
    const presence = createPortalPresenceService({ auth, realtimeDb: {}, realtime });

    try {
        console.error = () => {};
        presence.start();
        await listeners.get('.info/connected').onNext({ val: () => true });

        assert.equal(presence.getConnectionState(), 'error');
        assert.equal(presence.getPresenceLabel('member-1'), 'Online-Status nicht verfügbar');
        listeners.get('status').onError(new Error('permission denied'));
        assert.equal(presence.getPresenceLabel('member-1'), 'Online-Status nicht verfügbar');
    } finally {
        presence.stop();
        console.error = originalConsoleError;
    }
});

test('a missing or not-yet-loaded presence record is unknown, not offline', async () => {
    const listeners = new Map();
    const auth = { currentUser: { uid: 'member-1' } };
    const realtime = {
        ref: (_database, path) => ({ path, parent: { key: path.split('/').at(-2) } }),
        onValue: (reference, onNext, onError) => {
            listeners.set(reference.path, { onNext, onError });
            return () => listeners.delete(reference.path);
        },
        onDisconnect: () => ({ set: async () => {} }),
        set: async () => {},
        remove: async () => {},
        serverTimestamp: () => Date.now()
    };
    const presence = createPortalPresenceService({ auth, realtimeDb: {}, realtime });

    try {
        presence.start();
        await listeners.get('.info/connected').onNext({ val: () => true });
        assert.equal(presence.getPresenceState('member-2'), 'unknown');
        assert.equal(presence.getPresenceLabel('member-2'), 'Online-Status unbekannt');
    } finally {
        presence.stop();
    }
});