import assert from 'node:assert/strict';
import test from 'node:test';
import { webcrypto } from 'node:crypto';
import { IDBKeyRange, indexedDB } from 'fake-indexeddb';

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;
globalThis.crypto ||= webcrypto;
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });

const { dispatchNotifications } = await import('../notification-queue.mjs');
const { enqueuePendingMutation, getPendingMutations } = await import('../offline-data-cache.mjs');
const { doc, getFirestore, syncPendingWrites, updateDoc } = await import('../neon-firestore.mjs');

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
        const body = JSON.parse(options.body);
        requests.push({ url: String(url), body });
        return new Response(JSON.stringify({
            email: 1,
            push: 0,
            committed: true,
            operationId: body.requestId,
            status: 'committed',
            committedAt: '2026-12-27T20:00:00.000Z'
        }), { status: 200 });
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

test('sends an offline chat notification only after its message write commits', async () => {
    const originalFetch = globalThis.fetch;
    const user = { uid: 'offline-chat-notification-user', getIdToken: async () => 'cached-token' };
    const messageRequestId = crypto.randomUUID();
    const requests = [];
    globalThis.fetch = async (url, options) => {
        const body = JSON.parse(options.body);
        const endpoint = String(url);
        requests.push(endpoint.endsWith('/database') ? 'message' : 'notification');
        return new Response(JSON.stringify({
            committed: true,
            operationId: body.requestId,
            status: 'committed',
            committedAt: '2026-12-27T20:00:00.000Z',
            ...(endpoint.endsWith('/database') ? { persistedPaths: [body.write.path] } : {})
        }), { status: 200 });
    };

    try {
        await enqueuePendingMutation(user.uid, {
            requestId: messageRequestId,
            action: 'write',
            write: { type: 'set', path: 'chats/global/messages/offline-message', data: { text: 'Offline' } }
        });
        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: false });
        const queued = await dispatchNotifications(
            user,
            'chat',
            ['offline-chat-recipient'],
            'Neue Chatnachricht',
            'Offline',
            { roomId: 'global' },
            null,
            { dependsOnRequestId: messageRequestId }
        );
        assert.equal(queued.queued, true);

        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: true });
        const database = getFirestore({}, { currentUser: user }, 'https://worker.example/database');
        assert.equal(await syncPendingWrites(database), 2);
        assert.deepEqual(requests, ['message', 'notification']);
        assert.deepEqual(await getPendingMutations(user.uid), []);
    } finally {
        globalThis.fetch = originalFetch;
        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: false });
    }
});

test('does not send an offline chat notification when its message write is rejected', async () => {
    const originalFetch = globalThis.fetch;
    const user = { uid: 'rejected-offline-chat-user', getIdToken: async () => 'cached-token' };
    const messageRequestId = crypto.randomUUID();
    const requests = [];
    globalThis.fetch = async url => {
        requests.push(String(url).endsWith('/database') ? 'message' : 'notification');
        return new Response(JSON.stringify({ error: 'Ungültiger Dokumentpfad' }), { status: 400 });
    };

    try {
        await enqueuePendingMutation(user.uid, {
            requestId: messageRequestId,
            action: 'write',
            write: { type: 'set', path: 'chats/global/messages/rejected-message', data: { text: 'Offline' } }
        });
        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: false });
        await dispatchNotifications(
            user,
            'chat',
            ['rejected-chat-recipient'],
            'Neue Chatnachricht',
            'Offline',
            { roomId: 'global' },
            null,
            { dependsOnRequestId: messageRequestId }
        );

        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: true });
        const database = getFirestore({}, { currentUser: user }, 'https://worker.example/database');
        assert.equal(await syncPendingWrites(database), 0);
        assert.deepEqual(requests, ['message']);
        const pending = await getPendingMutations(user.uid);
        assert.deepEqual(pending.map(mutation => mutation.status), ['blocked', 'blocked']);
        assert.match(pending[1].lastError, /zugehörige Chatnachricht/);
    } finally {
        globalThis.fetch = originalFetch;
        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: false });
    }
});

test('continues syncing independent offline notifications after a permanent write failure', async () => {
    const originalFetch = globalThis.fetch;
    const user = { uid: 'blocked-write-with-independent-push', getIdToken: async () => 'cached-token' };
    const requests = [];
    globalThis.fetch = async (url, options) => {
        const endpoint = String(url).endsWith('/database') ? 'database' : 'notification';
        requests.push(endpoint);
        const body = JSON.parse(options.body);
        if (endpoint === 'database') {
            return new Response(JSON.stringify({ error: 'Berechtigung fehlt' }), { status: 403 });
        }
        return new Response(JSON.stringify({
            committed: true,
            operationId: body.requestId,
            status: 'committed',
            committedAt: '2026-12-27T20:00:00.000Z'
        }), { status: 200 });
    };

    try {
        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: false });
        await enqueuePendingMutation(user.uid, {
            requestId: crypto.randomUUID(),
            action: 'write',
            write: { type: 'update', path: 'users/another-owner', data: { displayName: 'Rejected' } }
        });
        await dispatchNotifications(
            user,
            'chat',
            ['independent-push-recipient'],
            'Neue Chatnachricht',
            'Eine andere Änderung ist fehlgeschlagen.',
            { roomId: 'global' }
        );

        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: true });
        const database = getFirestore({}, { currentUser: user }, 'https://worker.example/database');
        assert.equal(await syncPendingWrites(database), 1);
        assert.deepEqual(requests, ['database', 'notification']);

        const pending = await getPendingMutations(user.uid);
        assert.equal(pending.length, 1);
        assert.equal(pending[0].status, 'blocked');
        assert.equal(pending[0].lastStatus, 403);
    } finally {
        globalThis.fetch = originalFetch;
        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: false });
    }
});

test('does not execute one account\'s queued write after the active account changes', async () => {
    const originalFetch = globalThis.fetch;
    const requestId = crypto.randomUUID();
    await enqueuePendingMutation('queue-owner', {
        requestId,
        action: 'write',
        write: { type: 'update', path: 'users/queue-owner', data: { name: 'Queued change' } }
    });
    const owner = { uid: 'queue-owner', getIdToken: async () => 'owner-token' };
    const differentAccount = { uid: 'different-account', getIdToken: async () => 'other-token' };
    let activeUserReads = 0;
    const auth = {
        get currentUser() {
            activeUserReads += 1;
            return activeUserReads === 1 ? owner : differentAccount;
        }
    };
    const requests = [];
    globalThis.fetch = async (_url, options) => {
        requests.push(options.headers.Authorization);
        return new Response(JSON.stringify({ committed: true }), { status: 200 });
    };

    try {
        const database = getFirestore({}, auth, 'https://worker.example/database');
        await syncPendingWrites(database, {
            getCompletedRequests: async () => [],
            getPendingRequestIds: async () => [],
            acknowledgeCompletedRequests: async () => {}
        });

        assert.deepEqual(requests, []);
        const pending = await getPendingMutations('queue-owner');
        assert.equal(pending.length, 1);
        assert.equal(pending[0].status, 'pending');
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('does not queue expired-prone call push notifications while offline', async () => {
    const originalFetch = globalThis.fetch;
    const user = { uid: 'offline-call-user', getIdToken: async () => 'offline-token' };
    globalThis.fetch = async () => { throw new TypeError('Network unavailable'); };

    try {
        await assert.rejects(
            () => dispatchNotifications(user, 'calls', ['call-recipient'], '', '', {
                callId: 'call-123', roomId: 'dm_caller@example.com_call-recipient@example.com'
            }),
            /Offline/
        );
        assert.deepEqual(await getPendingMutations(user.uid), []);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('updateDoc exposes that a write was queued instead of server-confirmed', async () => {
    const originalFetch = globalThis.fetch;
    const uid = 'offline-device-registration';
    const user = { uid, getIdToken: async () => 'offline-token' };
    globalThis.fetch = async () => { throw new TypeError('Network unavailable'); };

    try {
        const database = getFirestore({}, { currentUser: user }, 'https://worker.example/database');
        const result = await updateDoc(doc(database, 'users', uid), { pushDevices: {} });

        assert.equal(result.queued, true);
        assert.equal(result.requestId.length > 0, true);
        assert.equal((await getPendingMutations(uid)).length, 1);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('does not treat a 2xx notification response without a delivery receipt as completed', async () => {
    const originalFetch = globalThis.fetch;
    const user = { uid: 'notification-unconfirmed-user', getIdToken: async () => 'token' };
    Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: true });
    globalThis.fetch = async () => new Response(JSON.stringify({ accepted: true }), { status: 200 });

    try {
        const result = await dispatchNotifications(user, 'chat', ['recipient-1'], 'Chat', 'Private text');
        assert.equal(result.queued, true);
        const pending = await getPendingMutations(user.uid);
        assert.equal(pending.length, 1);
        assert.equal(pending[0].payload.notification.type, 'chat');
        assert.equal(pending[0].status, 'pending');
    } finally {
        globalThis.fetch = originalFetch;
        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: false });
    }
});

test('keeps offline notification pushes retryable after repeated temporary server failures', async () => {
    const originalFetch = globalThis.fetch;
    const user = { uid: 'notification-retry-user', getIdToken: async () => 'token' };
    let requestCount = 0;
    Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: true });
    globalThis.fetch = async (_url, options) => {
        requestCount += 1;
        const body = JSON.parse(options.body);
        if (requestCount <= 9) {
            return new Response(JSON.stringify({ error: 'Worker vorübergehend nicht erreichbar' }), { status: 503 });
        }
        return new Response(JSON.stringify({
            committed: true,
            operationId: body.requestId,
            status: 'committed',
            committedAt: '2026-12-27T20:00:00.000Z'
        }), { status: 200 });
    };

    try {
        const queued = await dispatchNotifications(user, 'chat', ['recipient-1'], 'Chat', 'Offline', { roomId: 'global' });
        assert.equal(queued.queued, true);

        const database = getFirestore({}, { currentUser: user }, 'https://worker.example/database');
        let synced = 0;
        for (let attempt = 0; attempt < 9; attempt += 1) {
            synced += await syncPendingWrites(database);
        }

        assert.equal(requestCount, 10);
        assert.equal(synced, 1);
        assert.deepEqual(await getPendingMutations(user.uid), []);
    } finally {
        globalThis.fetch = originalFetch;
        Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: { onLine: false } });
    }
});