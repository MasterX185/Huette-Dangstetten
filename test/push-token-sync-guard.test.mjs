import assert from 'node:assert/strict';
import test from 'node:test';
import { createPushTokenSyncGuard } from '../src/core/push-token-sync-guard.mjs';

test('push token synchronization runs once per signed-in user and shares in-flight work', async () => {
    const guard = createPushTokenSyncGuard();
    let syncCount = 0;
    let complete;
    const sync = () => {
        syncCount += 1;
        return new Promise(resolve => { complete = resolve; });
    };

    const first = guard.run('member-a', sync);
    const second = guard.run('member-a', sync);
    assert.equal(first, second);
    assert.equal(syncCount, 0);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(syncCount, 1);
    complete(true);
    assert.equal(await first, true);
    assert.equal(await guard.run('member-a', sync), false);

    assert.equal(await guard.run('member-b', async () => {
        syncCount += 1;
        return true;
    }), true);
    assert.equal(syncCount, 2);
});

test('push token synchronization can be retried explicitly after a failure', async () => {
    const guard = createPushTokenSyncGuard();

    await assert.rejects(guard.run('member-a', async () => { throw new Error('temporary error'); }), /temporary error/);
    assert.equal(await guard.run('member-a', async () => true), false);
    guard.reset('member-a');
    assert.equal(await guard.run('member-a', async () => true), true);
});