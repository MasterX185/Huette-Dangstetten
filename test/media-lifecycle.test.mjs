import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { enqueuePendingMutation, removePendingMutation } from '../offline-data-cache.mjs';
import { createMediaLifecycleService } from '../src/shared/media/media-lifecycle-service.js';
import { findPrivateMediaReferences, getRemovedMediaReferences } from '../src/shared/media/media-reference-manager.js';

const oldUrl = 'https://huettenportal-image-worker.j-s-schulze.workers.dev/photo/profile/123e4567-e89b-12d3-a456-426614174000.jpg?signature=old';
const newUrl = 'https://huettenportal-image-worker.j-s-schulze.workers.dev/media/chat/123e4567-e89b-12d3-a456-426614174001';

test('media reference lookup deduplicates signed URLs by canonical path', () => {
    assert.deepEqual(findPrivateMediaReferences({
        imageUrl: oldUrl,
        content: `![alt](${oldUrl}) ${newUrl}`
    }), [oldUrl.replace('?signature=old', ''), newUrl]);
    assert.deepEqual(getRemovedMediaReferences(`${oldUrl} ${newUrl}`, newUrl), [oldUrl.replace('?signature=old', '')]);
});

test('media lifecycle uses canonical paths and reports retained shared assets without invalidating them', async () => {
    const calls = [];
    const service = createMediaLifecycleService({
        getCurrentUser: () => ({ uid: 'owner-1', getIdToken: async () => 'firebase-id-token' }),
        fetchImpl: async (url, options) => {
            calls.push([url, options]);
            return new Response(JSON.stringify({ deleted: true, retained: true }), { status: 200 });
        },
        cacheManager: { invalidate: async path => calls.push(['invalidate', path]) }
    });

    const result = await service.deleteIfUnreferenced(oldUrl);
    assert.equal(result.retained, true);
    assert.match(calls[0][0], /\/photo\/profile\/123e4567-e89b-12d3-a456-426614174000\.jpg\?scope=orphan$/);
    assert.equal(calls.some(([kind]) => kind === 'invalidate'), false);
    assert.equal(calls[0][1].headers.Authorization, 'Bearer firebase-id-token');
});

test('profile reference replacement writes the new reference before globally deleting the old asset', async () => {
    const calls = [];
    const service = createMediaLifecycleService({
        getCurrentUser: () => ({ uid: 'profile-owner', getIdToken: async () => 'token' }),
        fetchImpl: async (url, options) => {
            calls.push(['delete', url, options]);
            return new Response(JSON.stringify({ deleted: true, physicalDeleted: true }), { status: 200 });
        },
        cacheManager: { invalidate: async path => calls.push(['invalidate', path]) }
    });
    const result = await service.replaceReference(oldUrl, newUrl, async nextUrl => {
        calls.push(['profile-update', nextUrl]);
    });

    assert.equal(result.updated, true);
    assert.equal(result.cleanupError, null);
    assert.equal(calls[0][0], 'profile-update');
    assert.equal(calls[0][1], newUrl);
    assert.equal(calls[1][0], 'delete');
    assert.match(calls[1][1], /photo\/profile\/123e4567-e89b-12d3-a456-426614174000\.jpg\?scope=global$/);
    assert.equal(calls[2][0], 'invalidate');
});

test('failed profile reference updates leave the old media untouched', async () => {
    let deleteRequests = 0;
    const service = createMediaLifecycleService({
        getCurrentUser: () => ({ uid: 'profile-owner', getIdToken: async () => 'token' }),
        fetchImpl: async () => { deleteRequests += 1; },
        cacheManager: { invalidate: async () => {} }
    });
    await assert.rejects(service.replaceReference(oldUrl, newUrl, async () => {
        throw new Error('profile write failed');
    }), /profile write failed/);
    assert.equal(deleteRequests, 0);
});

test('failed network deletion is persisted per user and retried after reconnect', async () => {
    const originalLocalStorage = globalThis.localStorage;
    const values = new Map();
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            getItem: key => values.get(key) || null,
            setItem: (key, value) => values.set(key, value)
        }
    });
    let attempts = 0;
    const service = createMediaLifecycleService({
        getCurrentUser: () => ({ uid: 'owner-2', getIdToken: async () => 'token' }),
        fetchImpl: async () => {
            attempts += 1;
            if (attempts === 1) throw new TypeError('network offline');
            return new Response(JSON.stringify({ deleted: true, physicalDeleted: true }), { status: 200 });
        },
        cacheManager: { invalidate: async () => {} }
    });
    try {
        await assert.rejects(service.deleteAsset(oldUrl), /network offline/);
        assert.equal(JSON.parse(values.get('huettenportal:media-deletion:owner-2')).length, 1);
        await service.flushPendingDeletions();
        assert.equal(values.get('huettenportal:media-deletion:owner-2'), '[]');
        assert.equal(attempts, 2);
    } finally {
        if (originalLocalStorage === undefined) delete globalThis.localStorage;
        else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: originalLocalStorage });
    }
});

test('deferred orphan cleanup waits for the matching queued database operation to commit', async () => {
    const originalLocalStorage = globalThis.localStorage;
    const values = new Map();
    const uid = `media-owner-${crypto.randomUUID()}`;
    const requestId = crypto.randomUUID();
    const calls = [];
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            getItem: key => values.get(key) || null,
            setItem: (key, value) => values.set(key, value)
        }
    });
    await enqueuePendingMutation(uid, {
        action: 'write', requestId,
        write: { path: `chats/global/messages/message-${requestId}`, type: 'delete' }
    });
    const service = createMediaLifecycleService({
        getCurrentUser: () => ({ uid, getIdToken: async () => 'token' }),
        fetchImpl: async (url, options) => {
            calls.push([url, options]);
            return new Response(JSON.stringify({ deleted: false, retained: true }), { status: 200 });
        },
        cacheManager: { invalidate: async () => {} }
    });
    try {
        await service.deferOrphanCleanup(uid, requestId, [newUrl]);
        await service.flushDeferredOrphanCleanups(requestId);
        assert.equal(calls.length, 0);
        assert.equal(JSON.parse(values.get(`huettenportal:media-deletion-after-write:${uid}`)).length, 1);

        await removePendingMutation(uid, requestId);
        await service.flushDeferredOrphanCleanups(requestId);
        assert.equal(calls.length, 1);
        assert.match(calls[0][0], /media\/chat\/123e4567-e89b-12d3-a456-426614174001\?scope=orphan$/);
        assert.deepEqual(JSON.parse(values.get(`huettenportal:media-deletion-after-write:${uid}`)), []);
    } finally {
        if (originalLocalStorage === undefined) delete globalThis.localStorage;
        else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: originalLocalStorage });
    }
});