import assert from 'node:assert/strict';
import test from 'node:test';
import { getAccessibleChatRooms, getDMId, isValidChatChannelName, isValidChatDocumentId } from '../src/tabs/chat/chat-rooms.js';
import { createChatRepository } from '../src/tabs/chat/repositories/chat-repository.js';
import { collection as neonCollection, doc as neonDoc, getFirestore as getNeonFirestore } from '../neon-firestore.mjs';
import { createChatService } from '../src/tabs/chat/services/chat-service.js';
import { createChatPresenceService } from '../src/tabs/chat/services/chat-presence-service.js';
import { createChatController } from '../src/tabs/chat/chat-controller.js';
import { initializeChatEvents } from '../src/tabs/chat/events/chat-events.js';
import { getChatProfileUid } from '../src/tabs/chat/ui/chat-view.js';
import { markChatMessagesCommitted, mergeChatMessagesById } from '../src/tabs/chat/chat-message-state.mjs';

function createFirestoreStub() {
    const calls = [];
    const firestore = Object.fromEntries([
        'addDoc', 'collection', 'deleteDoc', 'doc', 'getDoc', 'getDocs', 'limit', 'onSnapshot',
        'orderBy', 'query', 'serverTimestamp', 'setDoc', 'startAfter', 'writeBatch'
    ].map(name => [name, (...args) => {
        calls.push([name, ...args]);
        if (name === 'collection' || name === 'doc' || name === 'query' || name === 'orderBy' || name === 'limit' || name === 'startAfter') {
            return { kind: name, args, ...(name === 'doc' ? { id: 'generated-message-id' } : {}) };
        }
        if (name === 'onSnapshot') return () => {};
        if (name === 'serverTimestamp') return { serverTimestamp: true };
        if (name === 'addDoc') return Promise.resolve({ id: 'message-1' });
        return Promise.resolve();
    }]));
    return { calls, firestore };
}

test('accessible rooms preserve global, member-tag, admin-tag and direct-message ids', () => {
    const currentUser = { uid: 'user-1', email: 'one@example.test' };
    const users = [{ id: 'user-2', email: 'two@example.test', name: 'Two' }];
    const tags = [{ name: 'Vorstand' }, { name: 'Kasse' }];

    assert.deepEqual(getAccessibleChatRooms({ currentUser, profile: { tags: ['Kasse'] }, tags, users }), [
        { id: 'global', title: 'Hütten-Hauptchat' },
        { id: 'tag_Kasse', title: '# Kasse' },
        { id: `dm_${getDMId(currentUser.email, users[0].email)}`, title: 'Two' }
    ]);
    assert.equal(getAccessibleChatRooms({ currentUser, profile: { role: 'admin' }, tags, users }).length, 4);
    assert.deepEqual(getAccessibleChatRooms({ currentUser: null }), []);
});

test('chat room names with slashes remain valid and overlong names are hidden', () => {
    assert.equal(isValidChatChannelName('Winter 2026'), true);
    assert.equal(isValidChatChannelName('Winter/2026'), true);
    assert.equal(isValidChatChannelName('x'.repeat(121)), false);
    assert.deepEqual(getAccessibleChatRooms({
        currentUser: { uid: 'admin', email: 'admin@example.test' },
        profile: { role: 'admin' },
        tags: [{ name: 'Winter/2026' }, { name: 'x'.repeat(121) }]
    }), [
        { id: 'global', title: 'Hütten-Hauptchat' },
        { id: 'tag_Winter/2026', title: '# Winter/2026' }
    ]);
});

test('chat subcollection document IDs reject path separators and controls', () => {
    assert.equal(isValidChatDocumentId('message-123'), true);
    assert.equal(isValidChatDocumentId('legacy/message'), false);
    assert.equal(isValidChatDocumentId('legacy\u0001message'), false);
    assert.equal(isValidChatDocumentId(''), false);
});

test('chat profile links resolve only to known member identities', () => {
    const users = [
        { id: 'member-1', email: 'member@example.test', name: 'Alex' },
        { id: 'member-2', email: 'other@example.test', name: 'Bea' }
    ];
    assert.equal(getChatProfileUid({ senderUid: 'member-1' }, users), 'member-1');
    assert.equal(getChatProfileUid({ senderEmail: 'MEMBER@example.test' }, users), 'member-1');
    assert.equal(getChatProfileUid({ senderName: 'Alex' }, users), 'member-1');
    assert.equal(getChatProfileUid({ senderUid: 'unknown', senderEmail: 'stranger@example.test' }, users), '');
    assert.equal(getChatProfileUid({ senderName: 'Alex' }, [...users, { id: 'member-3', name: 'Alex' }]), '');
});

test('message repository retains current realtime query and pagination contracts', async () => {
    const { calls, firestore } = createFirestoreStub();
    const repository = createChatRepository({ db: { name: 'db' }, firestore });
    repository.subscribeMessages('global', () => {}, () => {});
    const cursor = { id: 'cursor' };
    await repository.getOlderMessages('global', cursor);

    const messageCollections = calls.filter(([name]) => name === 'collection');
    assert.deepEqual(messageCollections.map(call => call[2]), [
        'chats/global/messages',
        'chats/global/messages'
    ]);
    const queryCalls = calls.filter(([name]) => name === 'query');
    assert.deepEqual(queryCalls[0].slice(2), [
        { kind: 'orderBy', args: ['createdAt', 'desc'] },
        { kind: 'limit', args: [50] }
    ]);
    assert.deepEqual(queryCalls[1].slice(2), [
        { kind: 'orderBy', args: ['createdAt', 'desc'] },
        { kind: 'startAfter', args: [cursor] },
        { kind: 'limit', args: [50] }
    ]);
});

test('message repository reuses its pre-generated reference for the server write', async () => {
    const { calls, firestore } = createFirestoreStub();
    const repository = createChatRepository({ db: { name: 'db' }, firestore });
    const reference = repository.createMessageReference('global');

    const result = await repository.addMessage('global', { text: 'Hello' }, reference);
    const setCall = calls.find(([name]) => name === 'setDoc');

    assert.equal(result.id, reference.id);
    assert.equal(setCall[1], reference);
    assert.equal(setCall[2].text, 'Hello');
});

test('message repository rejects room ids with invalid length or control characters', () => {
    const { firestore } = createFirestoreStub();
    const repository = createChatRepository({ db: { name: 'db' }, firestore });

    assert.throws(() => repository.createMessageReference(`tag_${'x'.repeat(121)}`), /ungültiger Chatraum-Pfad/i);
    assert.throws(() => repository.createMessageReference('tag_Winter\u0001'), /ungültiger Chatraum-Pfad/i);
});

test('message repository keeps a slash in a channel name inside one Neon document path segment', () => {
    const db = getNeonFirestore({}, {}, '/database');
    const repository = createChatRepository({ db, firestore: { collection: neonCollection, doc: neonDoc } });

    const reference = repository.createMessageReference('tag_Helfer/Schicht 1');

    assert.match(reference.path, /^chats\/tag_Helfer%2FSchicht 1\/messages\/[a-f0-9]{20}$/);
});

test('chat snapshots replace a pending row by its committed document and sync receipt clears pending state', () => {
    const pending = { id: 'message-1', data: { text: 'Offline' }, hasPendingWrites: true };
    const committed = { id: 'message-1', data: { text: 'Offline' }, hasPendingWrites: false };

    const merged = mergeChatMessagesById([pending], [committed]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].hasPendingWrites, false);

    const synced = markChatMessagesCommitted([pending], 'global', ['chats/global/messages/message-1']);
    assert.equal(synced.length, 1);
    assert.equal(synced[0].hasPendingWrites, false);
    const unrelated = [pending];
    assert.equal(markChatMessagesCommitted(unrelated, 'global', ['chats/other/messages/message-1']), unrelated);
});

test('chat service queues a push behind each offline message', async () => {
    const currentUser = { uid: 'sender', email: 'sender@example.test' };
    const users = [
        { id: 'sender', email: currentUser.email },
        { id: 'recipient', email: 'recipient@example.test' }
    ];
    const dispatches = [];
    const repository = {
        addMessage: async (roomId, payload) => {
            assert.equal(roomId, 'global');
            assert.equal(payload.text, 'Saved offline');
            return { pendingOffline: true, id: 'local-id', requestId: 'message-request' };
        }
    };
    const service = createChatService({
        repository,
        getCurrentUser: () => currentUser,
        getProfile: () => ({ name: 'Sender' }),
        getUsers: () => users,
        getTags: () => [],
        dispatchNotifications: async (...args) => dispatches.push(args)
    });

    const result = await service.sendMessage('global', { text: 'Saved offline', createdAt: 'timestamp' });
    assert.equal(result.pendingOffline, true);
    assert.equal(result.reference.id, 'local-id');
    await result.notificationPromise;
    assert.equal(dispatches.length, 1);
    assert.equal(dispatches[0][1], 'chat');
    assert.deepEqual(dispatches[0][2], ['recipient']);
    assert.deepEqual(dispatches[0][5], { roomId: 'global' });
    assert.equal(dispatches[0][7].dependsOnRequestId, 'message-request');
});

test('online chat messages and polls use the existing chat notification contract', async () => {
    const currentUser = { uid: 'sender', email: 'sender@example.test' };
    const users = [
        { id: 'sender', email: currentUser.email },
        { id: 'recipient', email: 'recipient@example.test' }
    ];
    const writes = [];
    const dispatches = [];
    const service = createChatService({
        repository: { addMessage: async (roomId, payload) => (writes.push([roomId, payload]), { id: 'message-1' }) },
        getCurrentUser: () => currentUser,
        getProfile: () => ({ name: 'Sender' }),
        getUsers: () => users,
        getTags: () => [],
        dispatchNotifications: async (...args) => (dispatches.push(args), {})
    });

    const sent = await service.sendMessage('global', { text: 'Hello', createdAt: 'timestamp' });
    await sent.notificationPromise;
    await service.dispatchPollNotification('global', 'Poll question');
    assert.equal(writes[0][1].createdAt, 'timestamp');
    assert.equal(dispatches[0][1], 'chat');
    assert.deepEqual(dispatches[0][2], ['recipient']);
    assert.deepEqual(dispatches[1].slice(1), [
        'chat', ['recipient'], 'Neue Chat-Abstimmung', 'Poll question', { roomId: 'global', poll: true }
    ]);
});

test('chat service rejects writes to rooms the signed-in user cannot access', async () => {
    const service = createChatService({
        repository: { addMessage: async () => assert.fail('write must not be attempted') },
        getCurrentUser: () => ({ uid: 'member', email: 'member@example.test' }),
        getProfile: () => ({ tags: ['Guests'] }),
        getUsers: () => [],
        getTags: () => [{ name: 'Staff' }],
        dispatchNotifications: async () => {}
    });

    await assert.rejects(service.sendMessage('tag_Staff', { text: 'No access' }), /kein Zugriff/);
});

test('assistant context includes only opted-in, sent text with bounded message and field lengths', () => {
    const service = createChatService({
        repository: {},
        getCurrentUser: () => ({ uid: 'member' }),
        getProfile: () => ({ assistantChatContextEnabled: true }),
        getUsers: () => [],
        getTags: () => [],
        dispatchNotifications: async () => {}
    });
    const messages = Array.from({ length: 14 }, (_, index) => ({
        hasPendingWrites: false,
        data: { senderName: 'N'.repeat(100), text: `${index}-${'x'.repeat(320)}` }
    }));
    messages.push({ hasPendingWrites: true, data: { senderName: 'pending', text: 'not sent' } });

    const context = service.getAssistantContext(messages);
    assert.equal(context.length, 12);
    assert.equal(context[0].sender.length, 80);
    assert.equal(context[0].text.length, 300);

    const optedOut = createChatService({
        repository: {},
        getCurrentUser: () => ({ uid: 'member' }),
        getProfile: () => ({ assistantChatContextEnabled: false }),
        getUsers: () => [],
        getTags: () => [],
        dispatchNotifications: async () => {}
    });
    assert.deepEqual(optedOut.getAssistantContext(messages), []);
});

test('presence listeners are replaced on re-entry and cleaned up on feature exit', async () => {
    const subscriptions = new Map();
    const writtenStatuses = [];
    const auth = { currentUser: { uid: 'member' } };
    const realtime = {
        ref: (_database, path) => ({
            path,
            parent: { key: path.split('/').at(-2) }
        }),
        onValue: (reference, onNext, onError) => {
            const subscription = { onNext, onError };
            subscriptions.set(reference.path, subscription);
            return () => subscriptions.delete(reference.path);
        },
        onDisconnect: () => ({ set: async value => writtenStatuses.push(value) }),
        set: async (reference, value) => writtenStatuses.push([reference.path, value]),
        remove: async () => {},
        serverTimestamp: () => 'server-time'
    };
    const presence = createChatPresenceService({ auth, realtimeDb: {}, realtime });

    presence.start();
    assert.equal(subscriptions.size, 3);
    await subscriptions.get('.info/connected').onNext({ val: () => true });
    assert.equal(writtenStatuses.some(entry => Array.isArray(entry) && entry[1].state === 'online'), true);
    subscriptions.get('status').onNext({ val: () => ({ member: { connection: { state: 'online', lastChanged: Date.now() } } }) });
    assert.equal(presence.getPresenceMap().get('member').isOnline, true);
    presence.start();
    assert.equal(subscriptions.size, 3);
    assert.equal(writtenStatuses.some(entry => Array.isArray(entry) && entry[1]?.state === 'offline'), false);
    presence.stop();
    assert.equal(subscriptions.size, 0);
    assert.equal(presence.getPresenceMap().size, 0);
});

test('poll deletion batches large vote collections before deleting the poll', async () => {
    const calls = [];
    const votes = Array.from({ length: 451 }, (_, index) => ({ ref: { id: `vote-${index}` } }));
    const firestore = {
        collection: (_db, path) => ({ path }),
        doc: (_db, path, id) => ({ path: `${path}/${id}` }),
        getDocs: async reference => ({ docs: reference.path.endsWith('/pollVotes') ? votes : [] }),
        writeBatch: () => ({
            delete: reference => calls.push(['delete-vote', reference.id]),
            commit: async () => calls.push(['commit'])
        }),
        deleteDoc: async reference => calls.push(['delete-poll', reference.path])
    };
    const repository = createChatRepository({ db: {}, firestore });

    await repository.deletePollAndVotes('global', 'poll-1');
    assert.equal(calls.filter(([type]) => type === 'delete-vote').length, 451);
    assert.equal(calls.filter(([type]) => type === 'commit').length, 2);
    assert.deepEqual(calls.at(-1), ['delete-poll', 'chats/global/polls/poll-1']);
});

test('re-entering Chat removes the previous route event listeners', () => {
    const previousDocument = globalThis.document;
    const previousWindow = globalThis.window;
    class TestEventTarget extends EventTarget {
        querySelector() { return null; }
        getElementById() { return null; }
    }
    const document = new TestEventTarget();
    document.visibilityState = 'visible';
    document.querySelector = () => null;
    const window = new TestEventTarget();
    globalThis.document = document;
    globalThis.window = window;
    const root = { querySelector: () => null };
    let activePickerChecks = 0;
    const controller = {
        actions: {
            hasOpenReactionPicker: () => { activePickerChecks += 1; return false; },
            closeReactionPicker: () => {},
            handleVisibilityOrFocus: () => {},
            handlePageHide: () => {},
            handlePageShow: () => {},
            sendMessage: () => {},
            updateTypingState: () => {},
            cancelReply: () => {},
            uploadAttachment: () => {},
            startSpeechRecognition: () => {},
            clearPollImageSelection: () => {},
            resetPollOptions: () => {},
            closePollModal: () => {},
            addPollOption: () => {},
            submitPoll: () => {},
            openNewChatModal: () => {},
            createChannel: () => {},
            handleImageSelection: () => {}
        },
        view: { updateScrollButton: () => {} }
    };
    try {
        const firstLifecycle = new AbortController();
        const secondLifecycle = new AbortController();
        initializeChatEvents({ root, controller, signal: firstLifecycle.signal });
        initializeChatEvents({ root, controller, signal: secondLifecycle.signal });
        document.dispatchEvent(new Event('click'));
        assert.equal(activePickerChecks, 2);

        firstLifecycle.abort();
        document.dispatchEvent(new Event('click'));
        assert.equal(activePickerChecks, 3);

        secondLifecycle.abort();
        document.dispatchEvent(new Event('click'));
        assert.equal(activePickerChecks, 3);
    } finally {
        globalThis.document = previousDocument;
        globalThis.window = previousWindow;
    }
});

test('clicking a known chat identity opens that member profile', () => {
    const previousDocument = globalThis.document;
    const previousWindow = globalThis.window;
    const previousElement = globalThis.Element;
    class TestElement {
        constructor() { this.dataset = { chatProfileUid: 'member-7' }; }
        closest(selector) { return selector === '[data-chat-profile-uid]' ? this : null; }
    }
    const messages = {
        listeners: new Map(),
        addEventListener(type, listener) { this.listeners.set(type, listener); }
    };
    const document = { addEventListener() {}, querySelector: () => null };
    const window = { addEventListener() {} };
    globalThis.document = document;
    globalThis.window = window;
    globalThis.Element = TestElement;
    const root = { querySelector: selector => selector === '#chat-messages' ? messages : null };
    let openedUid = '';
    try {
        initializeChatEvents({
            root,
            controller: {
                actions: new Proxy({
                    openMemberProfile: uid => { openedUid = uid; }
                }, { get: (target, key) => target[key] || (() => {}) }),
                view: { updateScrollButton() {} }
            },
            signal: new AbortController().signal
        });
        let prevented = false;
        messages.listeners.get('click')({
            target: new TestElement(),
            preventDefault() { prevented = true; }
        });
        assert.equal(openedUid, 'member-7');
        assert.equal(prevented, true);
    } finally {
        globalThis.document = previousDocument;
        globalThis.window = previousWindow;
        if (previousElement === undefined) delete globalThis.Element;
        else globalThis.Element = previousElement;
    }
});

test('chat controller passes profile clicks to the application navigation', () => {
    const previousDocument = globalThis.document;
    const previousWindow = globalThis.window;
    const previousElement = globalThis.Element;
    class TestElement {
        constructor() { this.dataset = { chatProfileUid: 'member-7' }; }
        closest(selector) { return selector === '[data-chat-profile-uid]' ? this : null; }
    }
    const messages = {
        listeners: new Map(),
        addEventListener(type, listener) { this.listeners.set(type, listener); }
    };
    const root = { querySelector: selector => selector === '#chat-messages' ? messages : null };
    globalThis.document = { addEventListener() {}, querySelector: () => null };
    globalThis.window = { addEventListener() {} };
    globalThis.Element = TestElement;
    let openedUid = '';
    let controller;
    try {
        const { firestore } = createFirestoreStub();
        controller = createChatController({
            auth: { currentUser: { uid: 'current-user', email: 'current@example.test' } },
            db: {},
            firestore,
            root,
            workerBaseUrl: 'https://worker.example',
            fetchImpl: async () => ({ ok: true, json: async () => ({}) }),
            presenceService: { subscribe: () => () => {} },
            getProfile: () => ({ name: 'Current user' }),
            getUsers: () => [{ id: 'member-7', name: 'Member' }],
            getTags: () => [],
            openMemberProfile: uid => { openedUid = uid; },
            setMobileChatOpen: () => {}
        });
        initializeChatEvents({ root, controller, signal: new AbortController().signal });
        messages.listeners.get('click')({
            target: new TestElement(),
            preventDefault() {}
        });
        assert.equal(openedUid, 'member-7');
    } finally {
        controller?.destroy();
        globalThis.document = previousDocument;
        globalThis.window = previousWindow;
        if (previousElement === undefined) delete globalThis.Element;
        else globalThis.Element = previousElement;
    }
});

test('opening a chat image preserves the current room in the browser history entry', () => {
    const previousDocument = globalThis.document;
    const previousWindow = globalThis.window;
    const previousElement = globalThis.Element;
    const previousHistory = globalThis.history;
    const previousLocation = globalThis.location;
    class TestElement extends EventTarget {
        constructor() {
            super();
            this.currentSrc = 'https://worker.example/photo/chat/private.jpg';
            this.src = this.currentSrc;
            this.alt = 'Privates Chatbild';
        }
        closest() { return this; }
    }
    class TestDocument {
        constructor() { this.listeners = new Map(); }
        addEventListener(type, listener) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push(listener);
        }
        querySelector(selector) { return selector === '#chat-image-viewer' ? viewer : selector === '#chat-image-viewer-image' ? viewerImage : null; }
    }
    const viewerImage = { src: '', alt: '', removeAttribute() {} };
    const viewer = new EventTarget();
    viewer.open = false;
    viewer.showModal = () => { viewer.open = true; };
    const document = new TestDocument();
    const image = new TestElement();
    const history = {
        state: { huettenPortal: true, tab: 'chat', overlay: null, chatRoomId: 'dm_member@example.org_other@example.org' },
        pushState(state) { this.state = state; }
    };
    const window = new EventTarget();
    globalThis.document = document;
    globalThis.Element = TestElement;
    globalThis.window = window;
    globalThis.history = history;
    globalThis.location = { href: 'https://portal.example/' };
    try {
        const lifecycle = new AbortController();
        const noop = () => {};
        initializeChatEvents({
            root: { querySelector: () => null },
            controller: { actions: new Proxy({}, { get: () => noop }), view: { updateScrollButton: noop } },
            signal: lifecycle.signal
        });
        const imageClick = document.listeners.get('click').find(listener => listener.toString().includes('img.chat-image'));
        imageClick({
            target: image,
            preventDefault() {},
            stopPropagation() {}
        });
        assert.equal(history.state.chatRoomId, 'dm_member@example.org_other@example.org');
        assert.equal(history.state.overlay, 'chat-image');
        assert.equal(viewer.open, true);
        lifecycle.abort();
    } finally {
        globalThis.document = previousDocument;
        globalThis.window = previousWindow;
        globalThis.Element = previousElement;
        globalThis.history = previousHistory;
        globalThis.location = previousLocation;
    }
});