import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import test from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { createTestRateLimitStore, TEST_RATE_LIMIT_HASH_SECRET } from "../rate-limit-test-helper.js";

const endpoint = "https://worker.example/ai/achievement-art";
const origin = "https://portal.example.com";
const firebaseProjectId = "huette-dangstetten-3a737";

test("achievement artwork generation is admin-only and returns validated vector paths", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "achievement-art-test-key", use: "sig", alg: "RS256" };
    const tokenFor = uid => new SignJWT({})
        .setProtectedHeader({ alg: "RS256", kid: jwk.kid })
        .setIssuer(`https://securetoken.google.com/${firebaseProjectId}`)
        .setAudience(firebaseProjectId)
        .setSubject(uid)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
    const adminToken = await tokenFor("achievement-admin");
    const memberToken = await tokenFor("achievement-member");
    const env = {
        ALLOWED_ORIGIN: origin,
        FIREBASE_PROJECT_ID: firebaseProjectId,
        GEMINI_API_KEY: "test-gemini-api-key",
        __RATE_LIMIT_STORE: createTestRateLimitStore(),
        RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET,
        __PORTAL_STORE: {
            async get(path) {
                const uid = path.split("/").at(-1);
                return path.startsWith("users/")
                    ? { path, data: { role: uid === "achievement-admin" ? "admin" : "user" }, revision: 1 }
                    : null;
            }
        }
    };
    const originalFetch = globalThis.fetch;
    const originalHttpsGet = https.get;
    let geminiRequests = 0;
    let geminiResponse = new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({
            title: "Waldstern",
            paths: [{ d: "M64 18 76 52 110 64 76 76 64 110 52 76 18 64 52 52Z", fill: "#f5e9cf", stroke: "none", strokeWidth: 0 }]
        }) }] } }]
    }), { status: 200 });
    https.get = url => {
        assert.equal(String(url), "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
        const request = new EventEmitter();
        request.destroy = () => {};
        queueMicrotask(() => {
            const response = Readable.from([Buffer.from(JSON.stringify({ keys: [jwk] }))]);
            response.statusCode = 200;
            request.emit("response", response);
        });
        return request;
    };
    syncBuiltinESMExports();
    globalThis.fetch = async (url, options = {}) => {
        if (String(url) === "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent") {
            geminiRequests += 1;
            assert.equal(options.headers["x-goog-api-key"], env.GEMINI_API_KEY);
            return geminiResponse;
        }
        throw new Error(`Unexpected fetch: ${String(url)}`);
    };

    try {
        const { default: worker } = await import("../src/index.js");
        const requestFor = token => new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ type: "appIcon", prompt: "Ein schlichter Waldstern" })
        });
        const memberResponse = await worker.fetch(requestFor(memberToken), env);
        assert.equal(memberResponse.status, 403);
        assert.equal(geminiRequests, 0);

        const adminResponse = await worker.fetch(requestFor(adminToken), env);
        assert.equal(adminResponse.status, 200);
        assert.deepEqual(await adminResponse.json(), {
            asset: {
                type: "appIcon",
                title: "Waldstern",
                paths: [{ d: "M64 18 76 52 110 64 76 76 64 110 52 76 18 64 52 52Z", fill: "#f5e9cf", stroke: "none", strokeWidth: 0 }]
            }
        });
        assert.equal(geminiRequests, 1);

        geminiResponse = new Response(JSON.stringify({
            error: { code: 403, message: "API key not valid. Please pass a valid API key.", status: "PERMISSION_DENIED" }
        }), { status: 403 });
        const rejectedKeyResponse = await worker.fetch(requestFor(adminToken), env);
        assert.equal(rejectedKeyResponse.status, 502);
        assert.match((await rejectedKeyResponse.json()).error, /API key not valid/);
    } finally {
        globalThis.fetch = originalFetch;
        https.get = originalHttpsGet;
        syncBuiltinESMExports();
    }
});