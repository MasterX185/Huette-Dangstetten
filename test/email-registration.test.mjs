import assert from 'node:assert/strict';
import test from 'node:test';
import { registerEmailAuthAccount } from '../src/core/email-registration.js';

test('email registration creates only an auth account, attempts verification, and signs the session out', async () => {
    const calls = [];
    const auth = {};
    const user = { uid: 'new-auth-user', email: 'member@example.com' };
    const result = await registerEmailAuthAccount({
        auth,
        email: user.email,
        password: 'secure-password',
        createUser: async (...args) => {
            calls.push(['create-auth-user', ...args]);
            return { user };
        },
        sendVerification: async value => calls.push(['verify-email', value]),
        signOut: async value => calls.push(['sign-out', value])
    });

    assert.equal(result.credential.user, user);
    assert.equal(result.verificationSent, true);
    assert.deepEqual(calls.map(([action]) => action), ['create-auth-user', 'verify-email', 'sign-out']);
    assert.equal(calls[0][1], auth);
    assert.equal(calls[1][1], user);
    assert.equal(calls[2][1], auth);
});

test('verification email failure does not lose the created account or skip sign-out', async () => {
    const calls = [];
    const user = { uid: 'new-auth-user' };
    const verificationError = new Error('mail unavailable');
    const result = await registerEmailAuthAccount({
        auth: {},
        email: 'member@example.com',
        password: 'secure-password',
        createUser: async () => ({ user }),
        sendVerification: async () => { throw verificationError; },
        signOut: async () => calls.push('sign-out')
    });

    assert.equal(result.credential.user, user);
    assert.equal(result.verificationSent, false);
    assert.equal(result.verificationError, verificationError);
    assert.deepEqual(calls, ['sign-out']);
});