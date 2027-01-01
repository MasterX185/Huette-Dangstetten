import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatUnreadService } from '../src/tabs/chat/services/chat-unread-service.js';

test('Chat unread service counts new messages from saved read receipts and marks rooms read', async () => {
    const user = { uid: 'member-1' };
    const room = { id: 'global' };
    const counts = new Map();
    const errors = new Map();
    const calls = [];
    const readAt = new Date(1_000);
    const firestore = {
        doc: (_db, path) => ({ path }),
        getDoc: async ref => ({ exists: () => true, data: () => ({ readAt }) }),
        setDoc: async (ref, data) => calls.push(['set', ref.path, data]),
        collection: (_db, path) => ({ path }),
        query: (collection, constraint) => ({ collection, constraint }),
        where: (...args) => args,
        getCountFromServer: async query => {
            calls.push(['count', query.collection.path, query.constraint]);
            return { data: () => ({ count: 4 }) };
        }
    };
    const service = createChatUnreadService({
        db: {},
        firestore,
        getCurrentUser: () => user,
        getRooms: () => [room],
        counts,
        errors,
        now: () => 100_000
    });

    await service.refresh();
    assert.equal(counts.get('global'), 4);
    assert.equal(errors.size, 0);
    assert.equal(service.hasLoaded, true);
    assert.deepEqual(calls[0], ['count', 'chats/global/messages', ['createdAt', '>', readAt]]);

    service.refresh();
    assert.equal(calls.filter(([kind]) => kind === 'count').length, 1);
    service.refresh({ force: true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.filter(([kind]) => kind === 'count').length, 2);

    service.markRead('global', new Date(20_000));
    assert.equal(counts.get('global'), 0);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.some(([kind, path]) => kind === 'set' && path === 'users/member-1/chatReads/global'), true);
});

test('Chat unread service ignores stale results after account state is cleared', async () => {
    let user = { uid: 'member-1' };
    let finishRead;
    const counts = new Map();
    const service = createChatUnreadService({
        db: {},
        firestore: {
            doc: (_db, path) => ({ path }),
            getDoc: () => new Promise(resolve => { finishRead = resolve; }),
            setDoc: async () => {},
            collection: (_db, path) => ({ path }),
            query: () => ({}),
            where: () => ({}),
            getCountFromServer: async () => ({ data: () => ({ count: 8 }) })
        },
        getCurrentUser: () => user,
        getRooms: () => [{ id: 'global' }],
        counts
    });

    const refresh = service.refresh();
    service.clear({ notifyChange: false });
    user = { uid: 'member-2' };
    finishRead({ exists: () => true, data: () => ({ readAt: new Date(1_000) }) });
    await refresh;
    assert.equal(counts.size, 0);
    assert.equal(service.hasLoaded, false);
});

test('a late unread-count response cannot overwrite a newer read receipt', async () => {
    let finishCount;
    const counts = new Map();
    const service = createChatUnreadService({
        db: {},
        firestore: {
            doc: (_db, path) => ({ path }),
            getDoc: async () => ({ exists: () => true, data: () => ({ readAt: new Date(1_000) }) }),
            setDoc: async () => {},
            collection: (_db, path) => ({ path }),
            query: (...args) => args,
            where: (...args) => args,
            getCountFromServer: () => new Promise(resolve => { finishCount = resolve; })
        },
        getCurrentUser: () => ({ uid: 'member-1' }),
        getRooms: () => [{ id: 'global' }],
        counts
    });

    const refresh = service.refresh();
    await new Promise(resolve => setImmediate(resolve));
    service.markRead('global', new Date(20_000));
    finishCount({ data: () => ({ count: 7 }) });
    await refresh;

    assert.equal(counts.get('global'), 0);
});

test('markRead accepts the ISO timestamp format returned by the offline database adapter', async () => {
    const counts = new Map([['global', 3]]);
    const writes = [];
    const service = createChatUnreadService({
        db: {},
        firestore: {
            doc: (_db, path) => ({ path }),
            setDoc: async (ref, data) => writes.push({ path: ref.path, data }),
            collection: (_db, path) => ({ path })
        },
        getCurrentUser: () => ({ uid: 'member-1' }),
        getRooms: () => [{ id: 'global' }],
        counts
    });

    service.markRead('global', '2027-01-01T10:15:30.000Z');
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(counts.get('global'), 0);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].path, 'users/member-1/chatReads/global');
    assert.equal(writes[0].data.readAt.toISOString(), '2027-01-01T10:15:30.000Z');
});