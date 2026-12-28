import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import test from "node:test";
import { exportJWK, exportPKCS8, generateKeyPair, jwtVerify, SignJWT } from "jose";
import { createTestRateLimitStore, TEST_RATE_LIMIT_HASH_SECRET } from "../rate-limit-test-helper.js";

const projectId = "native-github-auth-test";
const origin = "https://portal.example.com";
const firebaseJwksUrl = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

async function firebaseToken(privateKey, provider, authTime, now) {
    return new SignJWT({
        auth_time: authTime,
        firebase: { sign_in_provider: provider, sign_in_second_factor: provider === "github.com" ? "totp" : undefined }
    })
        .setProtectedHeader({ alg: "RS256", kid: "native-github-test-key", typ: "JWT" })
        .setIssuer(`https://securetoken.google.com/${projectId}`)
        .setAudience(projectId)
        .setSubject("member-uid")
        .setIssuedAt(now)
        .setExpirationTime(now + 300)
        .sign(privateKey);
}

test("native GitHub session Worker exchanges only a fresh GitHub-authenticated UID", async () => {
    const now = Math.floor(Date.now() / 1000);
    const { privateKey: firebasePrivateKey, publicKey: firebasePublicKey } = await generateKeyPair("RS256");
    const firebaseJwk = { ...(await exportJWK(firebasePublicKey)), kid: "native-github-test-key", use: "sig", alg: "RS256" };
    const { privateKey: servicePrivateKey, publicKey: servicePublicKey } = await generateKeyPair("RS256");
    const serviceAccount = {
        project_id: projectId,
        client_email: "worker@native-github-auth-test.iam.gserviceaccount.com",
        private_key: await exportPKCS8(servicePrivateKey)
    };
    const originalFetch = globalThis.fetch;
    const originalHttpsGet = https.get;
    https.get = (url, options, callback) => {
        if (String(url) !== firebaseJwksUrl) return originalHttpsGet(url, options, callback);
        const request = new EventEmitter();
        request.destroy = () => {};
        queueMicrotask(() => {
            const response = Readable.from([Buffer.from(JSON.stringify({ keys: [firebaseJwk] }))]);
            response.statusCode = 200;
            request.emit("response", response);
        });
        return request;
    };
    syncBuiltinESMExports();
    globalThis.fetch = async (input, init) => {
        if (String(input).includes(firebaseJwksUrl)) {
            return new Response(JSON.stringify({ keys: [firebaseJwk] }), { status: 200, headers: { "Cache-Control": "public, max-age=300" } });
        }
        return originalFetch(input, init);
    };
    const { default: worker } = await import("../src/index.js?native-github-auth-endpoint-test");

    const env = {
        ALLOWED_ORIGIN: origin,
        FIREBASE_PROJECT_ID: projectId,
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(serviceAccount),
        RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET,
        __RATE_LIMIT_STORE: createTestRateLimitStore()
    };
    const post = token => worker.fetch(new Request("https://worker.example/auth/native-session", {
        method: "POST",
        headers: { Origin: origin, Authorization: `Bearer ${token}` }
    }), env);

    try {
        const validToken = await firebaseToken(firebasePrivateKey, "github.com", now, now);
        const validResponse = await post(validToken);
        assert.equal(validResponse.status, 200);
        const body = await validResponse.json();
        const verifiedCustomToken = await jwtVerify(body.customToken, servicePublicKey, {
            issuer: serviceAccount.client_email,
            subject: serviceAccount.client_email,
            audience: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit"
        });
        assert.equal(verifiedCustomToken.payload.uid, "member-uid");
        assert.equal(verifiedCustomToken.payload.exp - verifiedCustomToken.payload.iat, 300);
        assert.match(validResponse.headers.get("Cache-Control"), /no-store/);

        const wrongProvider = await post(await firebaseToken(firebasePrivateKey, "google.com", now, now));
        assert.equal(wrongProvider.status, 403);
        const expiredAuth = await post(await firebaseToken(firebasePrivateKey, "github.com", now - 301, now));
        assert.equal(expiredAuth.status, 401);
    } finally {
        globalThis.fetch = originalFetch;
        https.get = originalHttpsGet;
        syncBuiltinESMExports();
    }
});