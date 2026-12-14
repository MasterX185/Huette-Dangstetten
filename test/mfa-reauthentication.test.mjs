import assert from 'node:assert/strict';
import test from 'node:test';
import { reauthenticateWithMfaChallenge } from '../mfa-reauthentication.mjs';

test('returns the user from a successful first-factor reauthentication', async () => {
    const user = { uid: 'member-1' };
    const result = await reauthenticateWithMfaChallenge(async () => user, async () => {
        assert.fail('The MFA challenge should not be requested.');
    });

    assert.equal(result, user);
});

test('continues through the MFA challenge when reauthentication requires a second factor', async () => {
    const error = Object.assign(new Error('Second factor required'), {
        code: 'auth/multi-factor-auth-required'
    });
    const user = { uid: 'member-2' };
    let receivedError;
    const result = await reauthenticateWithMfaChallenge(async () => {
        throw error;
    }, async challengeError => {
        receivedError = challengeError;
        return user;
    });

    assert.equal(receivedError, error);
    assert.equal(result, user);
});

test('does not swallow errors unrelated to MFA', async () => {
    const error = Object.assign(new Error('Invalid password'), { code: 'auth/wrong-password' });

    await assert.rejects(
        reauthenticateWithMfaChallenge(async () => { throw error; }, async () => {
            assert.fail('The MFA challenge should not be requested.');
        }),
        caughtError => caughtError === error
    );
});