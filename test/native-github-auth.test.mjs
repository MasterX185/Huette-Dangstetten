import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { completeNativeGithubAuth, completeNativeGithubReauthentication } from "../src/core/native-github-auth.mjs";

function dependencies(plugin, overrides = {}) {
    return {
        plugin,
        auth: { name: "js-auth" },
        exchangeIdToken: async token => `custom:${token}`,
        signInWithCustomToken: async (_auth, token) => ({ user: { uid: token.slice("custom:".length) }, operationType: "signIn" }),
        ...overrides
    };
}

test("Android Firebase GitHub auth resumes pending sign-in and reauthentication results", async () => {
    const source = await readFile(new URL("../android/app/src/main/java/de/huette/dangstetten/portal/NativeGithubAuthPlugin.java", import.meta.url), "utf8");
    const signInMethod = source.slice(source.indexOf("public void signIn"), source.indexOf("private void handleSignInTask"));
    const reauthenticationMethod = source.slice(source.indexOf("public void reauthenticate"), source.indexOf("private void handleReauthenticationTask"));

    assert.match(signInMethod, /auth\.getPendingAuthResult\(\)/);
    assert.match(signInMethod, /pendingResultTask != null/);
    assert.match(signInMethod, /handleSignInTask\(call, pendingResultTask\)/);
    assert.ok(signInMethod.indexOf("getPendingAuthResult") < signInMethod.indexOf("startActivityForSignInWithProvider"));
    assert.match(reauthenticationMethod, /auth\.getPendingAuthResult\(\)/);
    assert.match(reauthenticationMethod, /handleReauthenticationTask\(call, pendingResultTask, expectedUid\)/);
    assert.match(source, /result\.getUser\(\) == null \|\| !expectedUid\.equals\(result\.getUser\(\)\.getUid\(\)\)/);
    assert.match(source, /FirebaseApp\.getApps\(getContext\(\)\)\.isEmpty\(\)/);
    assert.match(source, /call\.getObject\("firebaseOptions"\)/);
    assert.match(source, /FirebaseApp\.initializeApp\(getContext\(\), builder\.build\(\)\)/);
    assert.match(signInMethod, /getFirebaseAuth\(call\)/);
    assert.match(signInMethod, /catch \(RuntimeException error\)/);
});

test("Android GitHub login reports when the native sign-in flow is opening", async () => {
    const source = await readFile(new URL("../app.js", import.meta.url), "utf8");
    assert.match(source, /GitHub-Anmeldung wird geöffnet/);
});

test("native GitHub login exchanges only the Firebase ID token for the same UID", async () => {
    const calls = [];
    const result = await completeNativeGithubAuth(dependencies({
        signIn: async options => {
            calls.push(options);
            return { uid: "member-uid", idToken: "short-lived-firebase-id-token", isNewUser: true };
        }
    }, {
        auth: { app: { options: {
            apiKey: "web-api-key",
            appId: "1:700971650309:web:portal",
            projectId: "huette-dangstetten-3a737",
            messagingSenderId: "700971650309",
            storageBucket: "huette-dangstetten-3a737.firebasestorage.app"
        } } },
        exchangeIdToken: async token => { calls.push(token); return "custom:member-uid"; },
        signInWithCustomToken: async (_auth, token) => ({ user: { uid: token.slice("custom:".length) }, operationType: "signIn" })
    }));

    assert.deepEqual(calls, [{
        firebaseOptions: {
            apiKey: "web-api-key",
            appId: "1:700971650309:web:portal",
            projectId: "huette-dangstetten-3a737",
            messagingSenderId: "700971650309",
            storageBucket: "huette-dangstetten-3a737.firebasestorage.app"
        }
    }, "short-lived-firebase-id-token"]);
    assert.equal(result.user.uid, "member-uid");
    assert.equal(result.nativeIsNewUser, true);
});

test("failed GitHub session exchange cleans up the native sign-in", async () => {
    let nativeSignOuts = 0;
    const error = new Error("Worker connection failed");
    await assert.rejects(() => completeNativeGithubAuth(dependencies({
        signIn: async () => ({ uid: "member-uid", idToken: "short-lived-firebase-id-token" }),
        signOut: async () => { nativeSignOuts++; }
    }, {
        exchangeIdToken: async () => { throw error; }
    })), error);
    assert.equal(nativeSignOuts, 1);
});

test("failed GitHub reauthentication preserves the current native account for retry", async () => {
    let nativeSignOuts = 0;
    const error = new Error("Worker connection failed");
    await assert.rejects(() => completeNativeGithubReauthentication(dependencies({
        reauthenticate: async () => ({ uid: "member-uid", idToken: "short-lived-firebase-id-token", reauthenticated: true }),
        signOut: async () => { nativeSignOuts++; }
    }, {
        expectedUid: "member-uid",
        exchangeIdToken: async () => { throw error; }
    })), error);
    assert.equal(nativeSignOuts, 0);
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

test("GitHub reauthentication uses the existing UID and native Firebase reauthenticate flow", async () => {
    const calls = [];
    const result = await completeNativeGithubReauthentication(dependencies({
        signIn: async () => { throw new Error("Sign-in must not replace the existing account"); },
        reauthenticate: async options => {
            calls.push(options);
            return { uid: "member-uid", idToken: "reauthenticated-id-token", reauthenticated: true };
        }
    }, {
        expectedUid: "member-uid",
        exchangeIdToken: async () => "custom:member-uid"
    }));

    assert.deepEqual(calls, [{ expectedUid: "member-uid" }]);
    assert.equal(result.user.uid, "member-uid");
});

test("GitHub MFA reauthentication resolves TOTP and rejects a different account without signing out", async () => {
    let signedOut = false;
    const plugin = {
        signIn: async () => { throw new Error("Sign-in must not be used for reauthentication"); },
        reauthenticate: async () => ({
            mfaRequired: true,
            reauthentication: true,
            hints: [{ uid: "factor-1", factorId: "totp" }]
        }),
        resolveTotpChallenge: async () => ({
            uid: "other-uid",
            idToken: "unexpected-id-token",
            reauthenticated: true
        }),
        signOut: async () => { signedOut = true; }
    };

    await assert.rejects(() => completeNativeGithubReauthentication(dependencies(plugin, {
        expectedUid: "member-uid",
        requestTotpCode: async (hints, nativePlugin) => nativePlugin.resolveTotpChallenge({
            factorUid: hints[0].uid,
            code: "123456"
        })
    })), /stimmt nicht/);
    assert.equal(signedOut, false);
});