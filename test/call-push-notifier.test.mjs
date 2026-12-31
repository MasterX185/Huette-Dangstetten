import assert from 'node:assert/strict';
import test from 'node:test';
import { createCallPushNotifier } from '../src/core/call-push-notifier.mjs';

test('call push notifier sends the call invite and only the callee to the notification worker', async () => {
    const user = { uid: 'caller' };
    const response = { push: 1, pushEnabledRecipients: 1, pushTargets: 1 };
    const calls = [];
    const notifyIncomingCall = createCallPushNotifier({
        getCurrentUser: () => user,
        dispatchNotifications: async (...args) => {
            calls.push(args);
            return response;
        }
    });

    assert.equal(await notifyIncomingCall({
        callId: 'call-123',
        callerUid: 'caller',
        calleeUid: 'callee',
        roomId: 'dm_alice@example.com_bob@example.com',
        video: true
    }), response);
    assert.deepEqual(calls, [[
        user,
        'calls',
        ['callee'],
        '',
        '',
        {
            callId: 'call-123',
            roomId: 'dm_alice@example.com_bob@example.com',
            video: true
        }
    ]]);
});

test('call push notifier fails clearly if no authenticated caller is available', async () => {
    const notifyIncomingCall = createCallPushNotifier({
        getCurrentUser: () => null,
        dispatchNotifications: async () => assert.fail('must not dispatch without a caller')
    });

    await assert.rejects(
        notifyIncomingCall({ callId: 'call-123', calleeUid: 'callee', roomId: 'dm_a_b' }),
        /angemeldeter Anrufer/
    );
});