import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import {
    enqueuePendingMutation,
    getOfflineSyncDiagnostics,
    getPendingMutations,
    recordOfflineSyncSuccess,
    updatePendingMutation
} from '../offline-data-cache.mjs';
import { doc, getFirestore, setDoc, syncPendingWrites } from '../neon-firestore.mjs';
import { handlePortalDatabase } from '../image-worker/src/index.js';

const endpoint = 'https://worker.example/database';

function createAuthoritativeStore(uid) {
    const documents = new Map([[`users/${uid}`, {
        path: `users/${uid}`,
        collectionPath: 'users',
        id: uid,
        data: { role: 'user', name: 'Before' },
        revision: 1
    }]]);
    const receipts = new Map();
    return {
        documents,
        async get(path) { return documents.get(path) || null; },
        async getCollectionRevision() { return 1; },
        async getMutationReceipt(ownerUid, requestId) { return receipts.get(`${ownerUid}:${requestId}`) || null; },
        async applyWrites(_expectedDocuments, _expectedCollections, writes) {
            for (const write of writes) {
                const previous = documents.get(write.path);
                documents.set(write.path, {
                    path: write.path,
                    collectionPath: write.path.slice(0, write.path.lastIndexOf('/')),
                    id: write.path.slice(write.path.lastIndexOf('/') + 1),
                    data: write.data,
                    revision: (previous?.revision || 0) + 1
                });
            }
            return true;
        },
        async applyIdempotentWrites(ownerUid, requestId, hash, expectedDocuments, expectedCollections, writes) {
            const key = `${ownerUid}:${requestId}`;
            const previousHash = receipts.get(key);
            if (previousHash) return previousHash === hash ? 'duplicate' : 'conflict';
            if (!await this.applyWrites(expectedDocuments, expectedCollections, writes)) return 'conflict';
            receipts.set(key, hash);
            return 'committed';
        }
    };
}

function setNetworkState(online) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: online } });
    return () => {
        if (previous) Object.defineProperty(globalThis, 'navigator', previous);
        else delete globalThis.navigator;
    };
}

test('queued profile mutation reaches the Worker and mocked authoritative database before the queue is cleared', async () => {
    const uid = `offline-db-${crypto.randomUUID()}`;
    const store = createAuthoritativeStore(uid);
    const user = { uid, getIdToken: async () => `token:${uid}` };
    const database = getFirestore({}, { currentUser: user }, endpoint);
    const originalFetch = globalThis.fetch;
    const restoreNetwork = setNetworkState(false);

    try {
        globalThis.fetch = async (url, options) => {
            if (navigator.onLine === false) throw new TypeError('Network unavailable');
            assert.equal(url, endpoint);
            assert.equal(options.headers.Authorization, `Bearer token:${uid}`);
            const response = await handlePortalDatabase(
                new Request(url, { method: options.method, headers: options.headers, body: options.body }),
                {},
                { payload: { sub: uid, email: `${uid}@example.test` } },
                () => store
            );
            return response;
        };

        const queued = await setDoc(doc(database, 'users', uid), { role: 'user', name: 'After' }, { merge: true });
        assert.equal(queued.queued, true);
        assert.equal((await getPendingMutations(uid)).length, 1);

        restoreNetwork();
        assert.equal(await syncPendingWrites(database), 1);
        assert.equal(store.documents.get(`users/${uid}`).data.name, 'After');
        assert.equal((await getPendingMutations(uid)).length, 0);
    } finally {
        restoreNetwork();
        globalThis.fetch = originalFetch;
    }
});

test('retries a queued mutation when connectivity returns before the local queue finishes writing', async () => {
    const uid = `offline-race-${crypto.randomUUID()}`;
    const store = createAuthoritativeStore(uid);
    const user = { uid, getIdToken: async () => `token:${uid}` };
    const database = getFirestore({}, { currentUser: user }, endpoint);
    const originalFetch = globalThis.fetch;
    const restoreNetwork = setNetworkState(true);
    let requests = 0;

    try {
        globalThis.fetch = async (url, options) => {
            requests += 1;
            if (requests === 1) throw new TypeError('Connection changed while saving');
            assert.equal(url, endpoint);
            const response = await handlePortalDatabase(
                new Request(url, { method: options.method, headers: options.headers, body: options.body }),
                {},
                { payload: { sub: uid, email: `${uid}@example.test` } },
                () => store
            );
            return response;
        };

        const queued = await setDoc(doc(database, 'users', uid), { role: 'user', name: 'Recovered' }, { merge: true });
        assert.equal(queued.queued, true);

        for (let attempt = 0; attempt < 40 && (await getPendingMutations(uid)).length; attempt += 1) {
            await new Promise(resolve => setTimeout(resolve, 5));
        }

        assert.equal(requests, 2);
        assert.equal(store.documents.get(`users/${uid}`).data.name, 'Recovered');
        assert.equal((await getPendingMutations(uid)).length, 0);
    } finally {
        restoreNetwork();
        globalThis.fetch = originalFetch;
    }
});

test('foreground replay syncs a mutation even while its native background request is still pending', async () => {
    const uid = `offline-native-pending-${crypto.randomUUID()}`;
    const store = createAuthoritativeStore(uid);
    const user = { uid, getIdToken: async () => `token:${uid}` };
    const database = getFirestore({}, { currentUser: user }, endpoint);
    const originalFetch = globalThis.fetch;
    const originalSetTimeout = globalThis.setTimeout;
    const restoreNetwork = setNetworkState(false);
    let restoreOnlineNetwork = null;

    try {
        globalThis.setTimeout = (callback, delay, ...args) => delay >= 1000 ? 1 : originalSetTimeout(callback, delay, ...args);
        globalThis.fetch = async (url, options) => {
            if (navigator.onLine === false) throw new TypeError('Network unavailable');
            assert.equal(url, endpoint);
            return handlePortalDatabase(
                new Request(url, { method: options.method, headers: options.headers, body: options.body }),
                {},
                { payload: { sub: uid, email: `${uid}@example.test` } },
                () => store
            );
        };

        const queued = await setDoc(doc(database, 'users', uid), { role: 'user', name: 'Native fallback' }, { merge: true });
        const [mutation] = await getPendingMutations(uid);
        assert.equal(queued.queued, true);
        assert.ok(mutation);

        restoreNetwork();
        restoreOnlineNetwork = setNetworkState(true);
        const synced = await syncPendingWrites(database, {
            getCompletedRequests: async () => [],
            getPendingRequestIds: async () => [mutation.requestId],
            acknowledgeCompletedRequests: async () => {}
        });

        assert.equal(synced, 1);
        assert.equal(store.documents.get(`users/${uid}`).data.name, 'Native fallback');
        assert.equal((await getPendingMutations(uid)).length, 0);
    } finally {
        restoreOnlineNetwork?.();
        restoreNetwork();
        globalThis.fetch = originalFetch;
        globalThis.setTimeout = originalSetTimeout;
    }
});

test('keeps a queued mutation when a successful HTTP status lacks authoritative commit confirmation', async () => {
    const uid = `offline-unconfirmed-${crypto.randomUUID()}`;
    const user = { uid, getIdToken: async () => 'token' };
    const database = getFirestore({}, { currentUser: user }, endpoint);
    const originalFetch = globalThis.fetch;
    const originalSetTimeout = globalThis.setTimeout;
    const restoreNetwork = setNetworkState(false);

    try {
        globalThis.fetch = async () => { throw new TypeError('Network unavailable'); };
        const queued = await setDoc(doc(database, 'users', uid), { name: 'Still pending' });
        assert.equal(queued.queued, true);

        restoreNetwork();
        globalThis.setTimeout = (callback, delay, ...args) => delay >= 1000 ? 1 : originalSetTimeout(callback, delay, ...args);
        globalThis.fetch = async () => new Response(JSON.stringify({ committed: false, status: 'conflict' }), { status: 200 });
        assert.equal(await syncPendingWrites(database), 0);
        const pending = await getPendingMutations(uid);
        assert.equal(pending.length, 1);
        assert.equal(pending[0].status, 'pending');
    } finally {
        restoreNetwork();
        globalThis.fetch = originalFetch;
        globalThis.setTimeout = originalSetTimeout;
    }
});

test('keeps a mutation blocked on missing receipt migration without repeatedly retrying HTTP 412', async () => {
    const uid = `offline-migration-${crypto.randomUUID()}`;
    const user = { uid, getIdToken: async () => 'token' };
    const database = getFirestore({}, { currentUser: user }, endpoint);
    const originalFetch = globalThis.fetch;
    const restoreNetwork = setNetworkState(false);
    let requests = 0;

    try {
        globalThis.fetch = async () => { throw new TypeError('Network unavailable'); };
        await setDoc(doc(database, 'users', uid), { name: 'Pending until migration' });
        restoreNetwork();
        globalThis.fetch = async () => {
            requests += 1;
            return new Response(JSON.stringify({
                error: 'Required database migration 0007_offline_mutation_receipts.sql is missing.'
            }), { status: 412, headers: { 'Content-Type': 'application/json' } });
        };

        assert.equal(await syncPendingWrites(database), 0);
        const blocked = await getPendingMutations(uid);
        assert.equal(blocked.length, 1);
        assert.equal(blocked[0].status, 'blocked');
        assert.equal(blocked[0].attempts, 1);
        assert.equal(blocked[0].lastStatus, 412);

        assert.equal(await syncPendingWrites(database), 0);
        assert.equal(requests, 1);
        assert.equal((await getPendingMutations(uid))[0].attempts, 1);
    } finally {
        restoreNetwork();
        globalThis.fetch = originalFetch;
    }
});

test('reports sanitized per-user synchronization diagnostics and last confirmed commit time', async () => {
    const uid = `offline-diagnostics-${crypto.randomUUID()}`;
    const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const values = new Map();
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value) }
    });
    const operationId = crypto.randomUUID();
    const committedAt = '2026-12-27T20:00:00.000Z';

    try {
        await enqueuePendingMutation(uid, {
            action: 'write', requestId: operationId,
            write: { path: `users/${uid}`, data: { privateNote: 'must-not-appear' } }
        });
        await updatePendingMutation(uid, operationId, {
            status: 'blocked', attempts: 4, lastStatus: 403, lastError: 'raw-private-error',
            lastAttemptAt: Date.now(), endpoint: '/database'
        });
        assert.equal(recordOfflineSyncSuccess(uid, committedAt), true);

        const diagnostics = await getOfflineSyncDiagnostics(uid);
        assert.equal(diagnostics.pendingCount, 1);
        assert.equal(diagnostics.failedCount, 1);
        assert.equal(diagnostics.lastFailure.module, 'Profil/Einstellungen');
        assert.equal(diagnostics.lastFailure.errorCategory, 'Berechtigung fehlt');
        assert.equal(diagnostics.lastFailure.attempts, 4);
        assert.equal(diagnostics.lastFailure.operationId, operationId);
        assert.equal(diagnostics.lastFailure.category, 'Profil/Einstellungen');
        assert.equal(diagnostics.lastFailure.endpoint, '/database');
        assert.equal(diagnostics.lastFailure.status, 403);
        assert.equal(diagnostics.lastFailure.commitConfirmed, false);
        assert.equal(Number.isFinite(diagnostics.lastFailure.createdAt), true);
        assert.equal(Number.isFinite(diagnostics.lastFailure.lastAttemptAt), true);
        assert.equal(diagnostics.lastFailure.lastError, 'Berechtigung fehlt');
        assert.equal(diagnostics.lastSuccessfulAt, Date.parse(committedAt));
        assert.equal(JSON.stringify(diagnostics).includes('must-not-appear'), false);
        assert.equal(JSON.stringify(diagnostics).includes('raw-private-error'), false);
    } finally {
        if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
        else delete globalThis.localStorage;
    }
});