import assert from 'node:assert/strict';
import test from 'node:test';
import { webcrypto } from 'node:crypto';
import { IDBKeyRange, indexedDB } from 'fake-indexeddb';

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;
globalThis.crypto ||= webcrypto;
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });

const { warmAdminOfflineCache } = await import('../offline-admin-cache.mjs');
const { setCachedRead } = await import('../offline-data-cache.mjs');
const { collection, doc, getDocFromCache, getDocs, getFirestore, query, where } = await import('../neon-firestore.mjs');

test('preloads all admin collections and stops warming when the account changes', async () => {
    const calls = [];
    let activeUid = 'admin-cache-user';
    const completed = await warmAdminOfflineCache({
        uid: activeUid,
        isCurrentUser: uid => uid === activeUid,
        loadCollection: async name => {
            calls.push(`collection:${name}`);
            if (calls.length === 4) activeUid = 'different-account';
        },
        loadDocument: async (name, id) => calls.push(`document:${name}/${id}`)
    });

    assert.equal(completed, false);
    assert.equal(calls.length, 4);
    assert.equal(calls.some(call => call.startsWith('document:')), false);
});

test('serves filtered admin queries and profiles from the current user cache', async () => {
    const uid = 'cached-admin-user';
    const database = getFirestore({}, { currentUser: { uid, getIdToken: async () => 'firebase-id-token' } }, 'https://worker.example/database');
    const collectionPath = 'achievementVouchers';
    const fullQuery = {
        action: 'query',
        collectionPath,
        filters: [],
        orderBy: [],
        cursor: null
    };
    await setCachedRead(uid, `query:${JSON.stringify(fullQuery)}`, {
        collectionRevision: 7,
        documents: [
            { id: 'voucher-a', path: `${collectionPath}/voucher-a`, data: { uid, name: 'Admin-Gutschein' }, revision: 1 },
            { id: 'voucher-b', path: `${collectionPath}/voucher-b`, data: { uid: 'another-user', name: 'Anderer Gutschein' }, revision: 1 }
        ]
    }, {
        kind: 'query', collectionPath, filters: [], orderBy: [], limit: undefined, cursor: null
    });
    await setCachedRead(uid, `document:users/${uid}`, {
        document: { id: uid, path: `users/${uid}`, data: { role: 'admin', name: 'Admin' }, revision: 3 }
    }, { kind: 'document', path: `users/${uid}` });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new TypeError('Network unavailable'); };
    try {
        const vouchers = await getDocs(query(collection(database, collectionPath), where('uid', '==', uid)));
        assert.deepEqual(vouchers.docs.map(snapshot => snapshot.id), ['voucher-a']);
        assert.equal(vouchers.metadata.fromCache, true);

        const profile = await getDocFromCache(doc(database, 'users', uid));
        assert.equal(profile.exists(), true);
        assert.equal(profile.data().role, 'admin');
        assert.equal(profile.metadata.fromCache, true);
    } finally {
        globalThis.fetch = originalFetch;
    }
});