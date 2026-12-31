import assert from 'node:assert/strict';
import test from 'node:test';
import { webcrypto } from 'node:crypto';
import { IDBKeyRange, indexedDB } from 'fake-indexeddb';

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;
globalThis.crypto ||= webcrypto;
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });

const { addDoc, collection, doc, getFirestore, setDoc } = await import('../neon-firestore.mjs');
const { getPendingMutations } = await import('../offline-data-cache.mjs');
const { createChatRepository } = await import('../src/tabs/chat/repositories/chat-repository.js');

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

test('queues a repository chat send offline when its channel name contains a slash', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new TypeError('Network unavailable'); };
    try {
        const user = { uid: 'offline-chat-channel-user', getIdToken: async () => 'cached-token' };
        const database = getFirestore({}, { currentUser: user }, 'https://worker.example/database');
        const repository = createChatRepository({ db: database, firestore: { collection, doc, setDoc } });
        const reference = repository.createMessageReference('tag_Helfer/Schicht 1');
        const result = await repository.addMessage('tag_Helfer/Schicht 1', {
            text: 'Offline im Helfer-Kanal',
            senderUid: user.uid
        }, reference);

        assert.equal(result.queued, true);
        assert.match(reference.path, /^chats\/tag_Helfer%2FSchicht 1\/messages\/[a-f0-9]{20}$/);
        const pending = await getPendingMutations(user.uid);
        assert.equal(pending.length, 1);
        assert.equal(pending[0].payload.write.path, reference.path);
        assert.equal(pending[0].payload.write.data.text, 'Offline im Helfer-Kanal');
    } finally {
        globalThis.fetch = originalFetch;
    }
});