import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";
import { createTestRateLimitStore } from "../rate-limit-test-helper.js";

test("identifies a missing rate-limit secret instead of disguising the Worker failure", async () => {
    const response = await worker.fetch(new Request("https://worker.example/database", {
        method: "POST",
        headers: {
            Origin: "https://portal.example.com",
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ action: "query", collectionPath: "users" })
    }), {
        ALLOWED_ORIGIN: "https://portal.example.com",
        __RATE_LIMIT_STORE: createTestRateLimitStore()
    });

    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "RATE_LIMIT_UNAVAILABLE");
});