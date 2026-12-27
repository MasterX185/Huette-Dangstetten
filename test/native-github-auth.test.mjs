import assert from "node:assert/strict";
import test from "node:test";
import { completeNativeGithubAuth } from "../src/core/native-github-auth.mjs";

function dependencies(plugin, overrides = {}) {
    return {
        plugin,
        auth: { name: "js-auth" },
        exchangeIdToken: async token => `custom:${token}`,
        signInWithCustomToken: async (_auth, token) => ({ user: { uid: token.slice("custom:".length) }, operationType: "signIn" }),
        ...overrides
    };
}

test("native GitHub login exchanges only the Firebase ID token for the same UID", async () => {
    const calls = [];
    const result = await completeNativeGithubAuth(dependencies({
        signIn: async () => ({ uid: "member-uid", idToken: "short-lived-firebase-id-token", isNewUser: true })
    }, {
        exchangeIdToken: async token => { calls.push(token); return "custom:member-uid"; },
        signInWithCustomToken: async (_auth, token) => ({ user: { uid: token.slice("custom:".length) }, operationType: "signIn" })
    }));

    assert.deepEqual(calls, ["short-lived-firebase-id-token"]);
    assert.equal(result.user.uid, "member-uid");
    assert.equal(result.nativeIsNewUser, true);
});

test("native GitHub MFA waits for a TOTP result before creating the JavaScript session", async () => {
    const calls = [];
    const exchangedTokens = [];
    const plugin = {
        signIn: async () => ({
            mfaRequired: true,
            hints: [{ uid: "totp-enrollment", factorId: "totp", displayName: "Authenticator" }]
        }),
        resolveTotpChallenge: async value => { calls.push(value); return { uid: "member-uid", idToken: "resolved-id-token" }; }
    };
    const result = await completeNativeGithubAuth(dependencies(plugin, {
        requestTotpCode: async (hints, nativePlugin) => {
            assert.deepEqual(hints.map(hint => hint.uid), ["totp-enrollment"]);
            return nativePlugin.resolveTotpChallenge({ factorUid: hints[0].uid, code: "123456" });
        },
        exchangeIdToken: async token => { exchangedTokens.push(token); return "custom:member-uid"; },
        signInWithCustomToken: async (_auth, token) => ({ user: { uid: token.slice("custom:".length) } })
    }));

    assert.deepEqual(calls, [{ factorUid: "totp-enrollment", code: "123456" }]);
    assert.deepEqual(exchangedTokens, ["resolved-id-token"]);
    assert.equal(result.user.uid, "member-uid");
});

test("native GitHub authentication refuses unsupported factors and UID mismatches", async () => {
    let cancelled = false;
    await assert.rejects(() => completeNativeGithubAuth(dependencies({
        signIn: async () => ({ mfaRequired: true, hints: [{ uid: "sms", factorId: "phone" }] }),
        cancelMfaChallenge: async () => { cancelled = true; }
    })), /kein unterstützter TOTP/);
    assert.equal(cancelled, true);

    let nativeSignedOut = false;
    await assert.rejects(() => completeNativeGithubAuth(dependencies({
        signIn: async () => ({ uid: "another-user", idToken: "token" }),
        signOut: async () => { nativeSignedOut = true; }
    }, { expectedUid: "member-uid" })), /stimmt nicht/);
    assert.equal(nativeSignedOut, true);
});

test("native and JavaScript Firebase user mismatches sign out both sessions", async () => {
    let jsSignedOut = false;
    let nativeSignedOut = false;
    await assert.rejects(() => completeNativeGithubAuth(dependencies({
        signIn: async () => ({ uid: "member-uid", idToken: "token" }),
        signOut: async () => { nativeSignedOut = true; }
    }, {
        signInWithCustomToken: async () => ({ user: { uid: "different-user" } }),
        signOut: async () => { jsSignedOut = true; }
    })), /Sitzung stimmen nicht/);
    assert.equal(jsSignedOut, true);
    assert.equal(nativeSignedOut, true);
});