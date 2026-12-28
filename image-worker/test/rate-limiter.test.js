import assert from "node:assert/strict";
import test from "node:test";
import { createWorkerRateLimiter, rateLimitCategoryFor } from "../src/rate-limiter.js";
import { TEST_RATE_LIMIT_HASH_SECRET } from "../rate-limit-test-helper.js";

function createMemoryStore() {
    const counts = new Map();
    return {
        async incrementMany(buckets) {
            return buckets.map(bucket => {
                const key = `${bucket.bucketHash}:${bucket.category}:${bucket.windowStartMs}`;
                const requestCount = (counts.get(key) || 0) + 1;
                counts.set(key, requestCount);
                return { ...bucket, requestCount };
            });
        },
        counts
    };
}

test("worker paths map to dedicated rate-limit categories", () => {
    assert.equal(rateLimitCategoryFor("/database", "POST"), "database");
    assert.equal(rateLimitCategoryFor("/admin/media/stats", "GET"), "admin");
    assert.equal(rateLimitCategoryFor("/admin/media/asset-id", "DELETE"), "mediaDeletions");
    assert.equal(rateLimitCategoryFor("/admin/media/sync-b2", "POST"), "mediaInventory");
    assert.equal(rateLimitCategoryFor("/admin/media-preview/2b986ab0-1951-41c5-9182-cd1f6c6d2208", "GET"), "mediaPreviews");
    assert.equal(rateLimitCategoryFor("/media/chat/2b986ab0-1951-41c5-9182-cd1f6c6d2208", "DELETE"), "mediaDeletions");
    assert.equal(rateLimitCategoryFor("/upload", "POST"), "uploads");
    assert.equal(rateLimitCategoryFor("/content-reports", "POST"), "reports");
    assert.equal(rateLimitCategoryFor("/event-request", "POST"), "eventRequests");
    assert.equal(rateLimitCategoryFor("/recaptcha/verify-registration", "POST"), "recaptcha");
    assert.equal(rateLimitCategoryFor("/chat-gifs", "GET"), "chatGifs");
});

test("authenticated requests are allowed within limits and return retry time after the limit", async () => {
    const store = createMemoryStore();
    let now = 60_125;
    const limiter = createWorkerRateLimiter({ store, now: () => now });
    const options = { principal: "uid:verified-user", category: "database", env: {
        RATE_LIMIT_DATABASE_PER_MINUTE: "2",
        RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET
    } };

    assert.equal((await limiter.consume(options)).allowed, true);
    assert.equal((await limiter.consume(options)).allowed, true);
    const blocked = await limiter.consume(options);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfter, 60);

    now = 120_000;
    assert.equal((await limiter.consume(options)).allowed, true);
});

test("GIPHY provider rate limit is a shared hourly budget", async () => {
    const limiter = createWorkerRateLimiter({ store: createMemoryStore(), now: () => 3_600_000 });
    const options = {
        principal: "uid:shared-giphy-api-key",
        category: "chatGifs",
        env: { RATE_LIMIT_CHAT_GIFS_PER_HOUR: "2", RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET }
    };
    assert.equal((await limiter.consume(options)).allowed, true);
    assert.equal((await limiter.consume(options)).allowed, true);
    const blocked = await limiter.consume(options);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfter, 3600);
});

test("other categories continue to enforce the general limit", async () => {
    const limiter = createWorkerRateLimiter({ store: createMemoryStore(), now: () => 180_000 });
    const options = {
        principal: "uid:database-user",
        category: "mediaPreviews",
        env: {
            RATE_LIMIT_GENERAL_PER_MINUTE: "300",
            RATE_LIMIT_MEDIA_PREVIEWS_PER_MINUTE: "600",
            RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET
        }
    };

    for (let request = 0; request < 300; request += 1) {
        assert.equal((await limiter.consume(options)).allowed, true);
    }
    const blocked = await limiter.consume(options);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfter, 60);
});

test("database requests use their dedicated limit instead of the general cap", async () => {
    const limiter = createWorkerRateLimiter({ store: createMemoryStore(), now: () => 180_000 });
    const options = {
        principal: "uid:database-user",
        category: "database",
        env: {
            RATE_LIMIT_GENERAL_PER_MINUTE: "300",
            RATE_LIMIT_DATABASE_PER_MINUTE: "600",
            RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET
        }
    };

    for (let request = 0; request < 600; request += 1) {
        assert.equal((await limiter.consume(options)).allowed, true);
    }
    const blocked = await limiter.consume(options);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfter, 60);
});

test("parallel requests increment persistent-window counters atomically and enforce the cap", async () => {
    const store = createMemoryStore();
    const limiter = createWorkerRateLimiter({ store, now: () => 180_000 });
    const options = { principal: "uid:parallel-user", category: "reports", env: {
        RATE_LIMIT_REPORTS_PER_MINUTE: "17",
        RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET
    } };
    const results = await Promise.all(Array.from({ length: 60 }, () => limiter.consume(options)));

    assert.equal(results.filter(result => result.allowed).length, 17);
    assert.equal(results.filter(result => !result.allowed).length, 43);
});

test("public requests are independently keyed by their edge-derived IP and use endpoint windows", async () => {
    const store = createMemoryStore();
    let now = 600_000;
    const limiter = createWorkerRateLimiter({ store, now: () => now });
    const firstIp = { principal: "ip:203.0.113.10", category: "eventRequests", env: {
        RATE_LIMIT_EVENT_REQUESTS_PER_10_MINUTES: "1",
        RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET
    } };
    const secondIp = { ...firstIp, principal: "ip:203.0.113.11" };

    assert.equal((await limiter.consume(firstIp)).allowed, true);
    assert.equal((await limiter.consume(firstIp)).allowed, false);
    assert.equal((await limiter.consume(secondIp)).allowed, true);
    now += 600_000;
    assert.equal((await limiter.consume(firstIp)).allowed, true);
});

test("invalid configured limits fail closed instead of disabling enforcement", async () => {
    const limiter = createWorkerRateLimiter({ store: createMemoryStore() });
    await assert.rejects(
        limiter.consume({ principal: "uid:verified-user", category: "database", env: { RATE_LIMIT_DATABASE_PER_MINUTE: "0" } }),
        /Ungültige Rate-Limit-Konfiguration/
    );
});

test("the persistent identity key requires a dedicated strong secret", async () => {
    const limiter = createWorkerRateLimiter({ store: createMemoryStore() });
    await assert.rejects(
        limiter.consume({ principal: "ip:203.0.113.12", category: "general", env: {} }),
        /RATE_LIMIT_HASH_SECRET muss mindestens 32 Zeichen enthalten/
    );
});