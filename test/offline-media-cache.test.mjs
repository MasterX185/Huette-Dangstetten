import assert from 'node:assert/strict';
import { IDBKeyRange, indexedDB } from 'fake-indexeddb';
import test from 'node:test';

globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;

const {
    getCachedReads,
    invalidateCachedMediaReferences,
    setCachedRead
} = await import('../offline-data-cache.mjs');

test('media cache invalidation removes only current-user cached reads containing the canonical asset path', async () => {
    const canonicalPath = '/photo/profile/123e4567-e89b-12d3-a456-426614174000.jpg';
    await setCachedRead('media-user', 'users/media-user', { photoURL: `https://worker.example${canonicalPath}` }, {
        kind: 'document',
        path: 'users/media-user'
    });
    await setCachedRead('media-user', 'users/other-user', { photoURL: 'https://worker.example/photo/profile/other.jpg' }, {
        kind: 'document',
        path: 'users/other-user'
    });
    await setCachedRead('other-user', 'users/other-user', { photoURL: `https://worker.example${canonicalPath}` }, {
        kind: 'document',
        path: 'users/other-user'
    });

    assert.equal(await invalidateCachedMediaReferences('media-user', canonicalPath), 1);
    const currentUserReads = await getCachedReads('media-user');
    const otherUserReads = await getCachedReads('other-user');
    assert.deepEqual(currentUserReads.map(record => record.cacheKey), ['users/other-user']);
    assert.equal(otherUserReads.length, 1);
});