import assert from "node:assert/strict";
import test from "node:test";
import { exportPKCS8, generateKeyPair, jwtVerify } from "jose";
import { createFirebaseCustomToken, resolveFreshGithubUid } from "../src/native-github-session.js";

test("native GitHub session requires a recent Firebase-authenticated GitHub sign-in", () => {
    const now = Date.parse("2026-12-27T20:00:00.000Z");
    assert.equal(resolveFreshGithubUid({
        sub: "member-uid",
        auth_time: Math.floor(now / 1000) - 60,
        firebase: { sign_in_provider: "github.com", sign_in_second_factor: "totp" }
    }, now), "member-uid");
    assert.throws(() => resolveFreshGithubUid({
        sub: "member-uid", auth_time: Math.floor(now / 1000) - 301,
        firebase: { sign_in_provider: "github.com" }
    }, now), /abgelaufen/);
    assert.throws(() => resolveFreshGithubUid({
        sub: "member-uid", auth_time: Math.floor(now / 1000), firebase: { sign_in_provider: "google.com" }
    }, now), /GitHub-Anmeldung/);
});

test("custom session token is short-lived, bound to the Firebase UID and signed by the configured project", async () => {
    const now = Date.parse("2026-12-27T20:00:00.000Z");
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const serviceAccount = {
        project_id: "firebase-test",
        client_email: "worker@firebase-test.iam.gserviceaccount.com",
        private_key: await exportPKCS8(privateKey)
    };
    const token = await createFirebaseCustomToken("member-uid", {
        FIREBASE_PROJECT_ID: "firebase-test",
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(serviceAccount)
    }, now);
    const { payload, protectedHeader } = await jwtVerify(token, publicKey, {
        issuer: serviceAccount.client_email,
        subject: serviceAccount.client_email,
        audience: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
        currentDate: new Date(now)
    });
    assert.equal(payload.uid, "member-uid");
    assert.equal(payload.exp - payload.iat, 300);
    assert.equal(protectedHeader.alg, "RS256");
    await assert.rejects(() => createFirebaseCustomToken("member-uid", {
        FIREBASE_PROJECT_ID: "other-project",
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(serviceAccount)
    }, now), /nicht korrekt konfiguriert/);
});