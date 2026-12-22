import assert from 'node:assert/strict';
import test from 'node:test';
import { webcrypto } from 'node:crypto';
import { IDBKeyRange, indexedDB } from 'fake-indexeddb';

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;
globalThis.crypto ||= webcrypto;
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });

const { addDoc, collection, getFirestore } = await import('../neon-firestore.mjs');
const { getPendingMutations } = await import('../offline-data-cache.mjs');

test('stores a chat text message locally when the Neon API is unreachable', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new TypeError('Network unavailable'); };
    try {
        const user = { uid: 'offline-chat-user', getIdToken: async () => 'cached-token' };
        const database = getFirestore({}, { currentUser: user }, 'https://worker.example/database');
        const message = await addDoc(collection(database, 'chats/global/messages'), {
            text: 'Offline-Chatnachricht',
            senderUid: user.uid
        });

        assert.equal(message.pendingOffline, true);
        assert.equal(message.path.startsWith('chats/global/messages/'), true);
        const pending = await getPendingMutations(user.uid);
        assert.equal(pending.length, 1);
        assert.equal(pending[0].payload.write.data.text, 'Offline-Chatnachricht');
        assert.equal(pending[0].status, 'pending');
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('stores a chat text message locally when an expired token cannot refresh offline', async () => {
    const user = {
        uid: 'offline-expired-token-user',
        getIdToken: async () => { throw new TypeError('Network unavailable while refreshing token'); }
    };
    const database = getFirestore({}, { currentUser: user }, 'https://worker.example/database');
    const message = await addDoc(collection(database, 'chats/global/messages'), {
        text: 'Nachricht trotz abgelaufenem Token vormerken',
        senderUid: user.uid
    });

    assert.equal(message.pendingOffline, true);
    const pending = await getPendingMutations(user.uid);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].payload.write.data.text, 'Nachricht trotz abgelaufenem Token vormerken');
    assert.equal(pending[0].status, 'pending');
});