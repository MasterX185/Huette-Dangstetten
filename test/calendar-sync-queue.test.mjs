import assert from 'node:assert/strict';
import test from 'node:test';
import { webcrypto } from 'node:crypto';
import { IDBKeyRange, indexedDB } from 'fake-indexeddb';

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;
globalThis.crypto ||= webcrypto;
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });

const { getPendingMutations } = await import('../offline-data-cache.mjs');
const { syncCalendarEventRequest, syncQueuedCalendarEventRequest } = await import('../calendar-sync-queue.mjs');

test('stores an offline Google Calendar request and retries it when connectivity returns', async () => {
    const originalFetch = globalThis.fetch;
    const user = { uid: 'offline-calendar-user', getIdToken: async () => 'firebase-id-token' };
    globalThis.fetch = async () => { throw new TypeError('Network unavailable'); };

    try {
        const queued = await syncCalendarEventRequest(user, {
            action: 'delete',
            eventType: 'calendarEvent',
            eventId: 'offline-event'
        });

        assert.equal(queued.queued, true);
        assert.equal(queued.backgroundQueued, false);
        const pending = await getPendingMutations(user.uid);
        assert.equal(pending.length, 1);
        assert.equal(pending[0].payload.queueType, 'calendar');
        assert.equal(pending[0].payload.requestId, queued.requestId);

        let sentBody;
        Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
        globalThis.fetch = async (_url, options) => {
            sentBody = JSON.parse(options.body);
            assert.equal(options.headers.Authorization, 'Bearer firebase-id-token');
            return new Response(JSON.stringify({
                deleted: true,
                operationId: sentBody.requestId,
                status: 'committed',
                committedAt: '2026-12-27T20:00:00.000Z'
            }), { status: 200 });
        };

        const result = await syncQueuedCalendarEventRequest(user, pending[0].payload);
        assert.equal(result.deleted, true);
        assert.equal(result.operationId, queued.requestId);
        assert.equal(result.status, 'committed');
        assert.equal(sentBody.requestId, queued.requestId);
        assert.equal(sentBody.eventId, 'offline-event');
        assert.equal('queueType' in sentBody, false);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('does not queue permanent Google Calendar request failures', async () => {
    const originalFetch = globalThis.fetch;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Invalid calendar request' }), { status: 400 });
    const user = { uid: 'invalid-calendar-user', getIdToken: async () => 'firebase-id-token' };

    try {
        await assert.rejects(syncCalendarEventRequest(user, { eventType: 'calendarEvent' }), /Invalid calendar request/);
        assert.deepEqual(await getPendingMutations(user.uid), []);
    } finally {
        globalThis.fetch = originalFetch;
    }
});