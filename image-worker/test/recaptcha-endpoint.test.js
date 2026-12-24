import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";
import { createTestRateLimitStore, TEST_RATE_LIMIT_HASH_SECRET } from "../rate-limit-test-helper.js";

const endpoint = "https://worker.example/recaptcha/verify-registration";
const origin = "https://portal.example.com";

test("registration CAPTCHA endpoint validates with Google and fails closed when unconfigured", async () => {
    const request = () => new Request(endpoint, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ token: "fresh-captcha-token" })
    });
    const env = {
        ALLOWED_ORIGIN: origin,
        RECAPTCHA_SECRET_KEY: "test-secret",
        __RATE_LIMIT_STORE: createTestRateLimitStore(),
        RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET
    };
    const originalFetch = globalThis.fetch;
    let verificationRequest;
    globalThis.fetch = async (url, options) => {
        verificationRequest = { url, options };
        return new Response(JSON.stringify({
            success: true,
            action: "register",
            score: 0.9,
            hostname: "portal.example.com"
        }), { status: 200, headers: { "Content-Type": "application/json" } });
    };

    try {
        const validResponse = await worker.fetch(request(), env);
        assert.equal(validResponse.status, 200);
        assert.deepEqual(await validResponse.json(), { success: true });
        assert.equal(verificationRequest.url, "https://www.google.com/recaptcha/api/siteverify");
        assert.equal(new URLSearchParams(verificationRequest.options.body).get("secret"), "test-secret");
        assert.equal(new URLSearchParams(verificationRequest.options.body).get("response"), "fresh-captcha-token");

        const unconfiguredResponse = await worker.fetch(request(), {
            ALLOWED_ORIGIN: origin,
            __RATE_LIMIT_STORE: createTestRateLimitStore(),
            RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET
        });
        assert.equal(unconfiguredResponse.status, 503);
    } finally {
        globalThis.fetch = originalFetch;
    }
});