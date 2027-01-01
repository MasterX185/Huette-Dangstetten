import assert from "node:assert/strict";
import test from "node:test";
import {
    getNativeProviderConfigurationMessage,
    signInWithPlatformProvider
} from "../src/core/native-provider-auth.mjs";

test("web provider sign-in keeps the Firebase popup flow", async () => {
    const calls = [];
    const auth = {};
    const provider = {};
    const result = { user: { uid: "web-user" } };

    const response = await signInWithPlatformProvider({
        auth,
        provider,
        providerId: "google.com",
        isNativePlatform: () => false,
        signInWithPopup: async (...args) => { calls.push(args); return result; },
        signInWithCredential: async () => { throw new Error("native credential flow should not run"); },
        signInNativeProvider: async () => { throw new Error("native sign-in should not run"); },
        createCredential: () => { throw new Error("credential conversion should not run"); }
    });

    assert.equal(response, result);
    assert.deepEqual(calls, [[auth, provider]]);
});

test("web GitHub sign-in opens the Firebase popup", async () => {
    const calls = [];
    const auth = {};
    const provider = {};

    const response = await signInWithPlatformProvider({
        auth,
        provider,
        providerId: "github.com",
        isNativePlatform: () => false,
        signInWithPopup: async (...args) => { calls.push(args); return { user: { uid: "github-user" } }; },
        signInWithRedirect: async () => { throw new Error("GitHub should open a popup first"); },
        signInWithCredential: async () => { throw new Error("native credential flow should not run"); },
        signInNativeProvider: async () => { throw new Error("native sign-in should not run"); },
        createCredential: () => { throw new Error("credential conversion should not run"); }
    });

    assert.deepEqual(response, { user: { uid: "github-user" } });
    assert.deepEqual(calls, [[auth, provider]]);
});

test("native Google sign-in exchanges the returned credential into Firebase web auth", async () => {
    const calls = [];
    const auth = {};
    const provider = {};
    const nativeCredential = { idToken: "google-id-token" };
    const credential = { providerId: "google.com" };
    const result = { user: { uid: "google-user" } };

    const response = await signInWithPlatformProvider({
        auth,
        provider,
        providerId: "google.com",
        isNativePlatform: () => true,
        signInWithPopup: async () => { throw new Error("native sign-in must not open a popup"); },
        signInWithCredential: async (...args) => { calls.push(["web", ...args]); return result; },
        signInNativeProvider: async providerId => {
            calls.push(["native", providerId]);
            return { credential: nativeCredential };
        },
        createCredential: (providerId, returnedCredential) => {
            calls.push(["credential", providerId, returnedCredential]);
            return credential;
        }
    });

    assert.equal(response, result);
    assert.deepEqual(calls, [
        ["native", "google.com"],
        ["credential", "google.com", nativeCredential],
        ["web", auth, credential]
    ]);
});

test("native GitHub sign-in exchanges the returned credential into Firebase web auth", async () => {
    const calls = [];
    const auth = {};
    const provider = {};
    const nativeCredential = { accessToken: "github-access-token" };
    const credential = { providerId: "github.com" };

    await signInWithPlatformProvider({
        auth,
        provider,
        providerId: "github.com",
        isNativePlatform: () => true,
        signInWithPopup: async () => { throw new Error("native sign-in must not open a popup"); },
        signInWithCredential: async (...args) => calls.push(["web", ...args]),
        signInNativeProvider: async providerId => {
            calls.push(["native", providerId]);
            return { credential: nativeCredential };
        },
        createCredential: (providerId, returnedCredential) => {
            calls.push(["credential", providerId, returnedCredential]);
            return credential;
        }
    });

    assert.deepEqual(calls, [
        ["native", "github.com"],
        ["credential", "github.com", nativeCredential],
        ["web", auth, credential]
    ]);
});

test("native Firebase initialization errors explain how to register the debug app", () => {
    const message = getNativeProviderConfigurationMessage(
        new Error("Default FirebaseApp is not initialized in this process"),
        "Google"
    );

    assert.match(message, /de\.huette\.dangstetten\.portal\.debug/);
    assert.match(message, /google-services\.json/);
});

test("the Android plugin's localized Firebase initialization error points to the exact package", () => {
    const message = getNativeProviderConfigurationMessage(
        new Error("Firebase ist für diese Android-App nicht initialisiert. Lege eine google-services.json ab."),
        "GitHub"
    );

    assert.match(message, /de\.huette\.dangstetten\.portal\.debug/);
    assert.match(message, /google-services\.json/);
});

test("Google developer errors explain that the debug signing fingerprints must be registered", () => {
    const message = getNativeProviderConfigurationMessage(
        new Error("com.google.android.gms.common.api.ApiException: 10: DEVELOPER_ERROR"),
        "Google"
    );

    assert.match(message, /SHA-1 und SHA-256/);
    assert.match(message, /tatsächlichen Signierschlüssels/);
    assert.match(message, /passende Paket-ID/);
});

test("Google account reauth errors explain the Android signing setup", () => {
    const message = getNativeProviderConfigurationMessage(
        new Error("[16] Account reauth failed."),
        "Google"
    );

    assert.match(message, /SHA-1 und SHA-256 des tatsächlichen Signierschlüssels/);
    assert.match(message, /GitHub-Actions-Keystore/);
    assert.match(message, /Play App Signing/);
});

test("Firebase package certificate hash errors explain the Android signing setup", () => {
    const message = getNativeProviderConfigurationMessage(
        new Error("There was an error while trying to get your package certificate hash."),
        "GitHub"
    );

    assert.match(message, /SHA-1 und SHA-256 des tatsächlichen Signierschlüssels/);
    assert.match(message, /GitHub-Actions-Keystore/);
    assert.match(message, /Play App Signing/);
});

test("unregistered native authentication plugins explain how to install a synchronized Android build", () => {
    const message = getNativeProviderConfigurationMessage(
        new Error("FirebaseAuthentication plugin is not implemented on android"),
        "Google"
    );

    assert.match(message, /Android-APK/);
    assert.match(message, /Capacitor/);
    assert.match(message, /neu gebaute APK/);
});

test("unrelated native provider errors keep their existing error details", () => {
    assert.equal(
        getNativeProviderConfigurationMessage(new Error("Sign-in was canceled"), "GitHub"),
        null
    );
});