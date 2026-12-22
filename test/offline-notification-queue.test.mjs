import assert from 'node:assert/strict';
import test from 'node:test';
import { webcrypto } from 'node:crypto';
import { IDBKeyRange, indexedDB } from 'fake-indexeddb';

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;
globalThis.crypto ||= webcrypto;
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });

const { dispatchNotifications } = await import('../notification-queue.mjs');
const { getPendingMutations } = await import('../offline-data-cache.mjs');
const { getFirestore, syncPendingWrites } = await import('../neon-firestore.mjs');

test('queues notifications offline and sends them after their pending writes resume', async () => {
    const originalFetch = globalThis.fetch;
    const user = {
        uid: 'offline-notification-user',
        refreshToken: 'offline-refresh-token',
        auth: { app: { options: { apiKey: 'firebase-api-key' } } },
        getIdToken: async () => 'cached-token'
    };
    const requests = [];

    globalThis.fetch = async (url, options) => {
        if (navigator.onLine === false) throw new TypeError('Network unavailable');
        requests.push({ url: String(url), body: JSON.parse(options.body) });
        return new Response(JSON.stringify({ email: 1, push: 0 }), { status: 200 });
    };

    try {
        const queued = await dispatchNotifications(
            user,
            'chat',
            ['recipient-1'],
            'Neue Chatnachricht',
            'Offline gesendet',
            { roomId: 'global' }
        );

        assert.equal(queued.queued, true);
        const pending = await getPendingMutations(user.uid);
        assert.equal(pending.length, 1);
        assert.equal(pending[0].payload.action, 'notify');
        assert.equal(pending[0].payload.notification.type, 'chat');

        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: true });
        const database = getFirestore({}, { currentUser: user }, 'https://worker.example/database');
        assert.equal(await syncPendingWrites(database), 1);

        assert.equal(requests.length, 1);
        assert.equal(requests[0].url.endsWith('/notify'), true);
        assert.equal(requests[0].body.type, 'chat');
        assert.deepEqual(requests[0].body.recipientUids, ['recipient-1']);
        assert.equal(typeof requests[0].body.requestId, 'string');
        assert.equal((await getPendingMutations(user.uid)).length, 0);
    } finally {
        globalThis.fetch = originalFetch;
        Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
    }
});