import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createWorkerRateLimitStore } from "../src/rate-limit-store.js";

const migration = await readFile(new URL("../migrations/0013_worker_rate_limits.sql", import.meta.url), "utf8");

test("rate limit store uses one parameterized atomic upsert for concurrent counters", async () => {
    const calls = [];
    const store = createWorkerRateLimitStore({ DATABASE_URL: "postgres://test.invalid/db" }, connectionString => {
        assert.equal(connectionString, "postgres://test.invalid/db");
        return { async query(statement, parameters) {
            calls.push({ statement, parameters });
            return [{ bucket_hash: "a".repeat(64), category: "database", window_start_ms: "60000", request_count: 3 }];
        } };
    });
    const result = await store.incrementMany([{
        bucketHash: "a".repeat(64), category: "database", windowStartMs: 60_000, windowEndMs: 120_000, limit: 3
    }]);

    assert.equal(calls.length, 1);
    assert.match(calls[0].statement, /ON CONFLICT \(bucket_hash, category, window_start_ms\)/);
    assert.match(calls[0].statement, /request_count = worker_rate_limit_buckets\.request_count \+ 1/);
    assert.equal(calls[0].parameters.length, 1);
    assert.deepEqual(JSON.parse(calls[0].parameters[0]), [{
        bucket_hash: "a".repeat(64), category: "database", window_start_ms: 60_000, window_end_ms: 120_000
    }]);
    assert.deepEqual(result, [{ bucketHash: "a".repeat(64), category: "database", windowStartMs: 60_000, requestCount: 3 }]);
});

test("rate limit store rejects malformed keys and provides an expiry cleanup", async () => {
    const calls = [];
    const store = createWorkerRateLimitStore({ DATABASE_URL: "postgres://test.invalid/db" }, () => ({
        async query(statement, parameters) { calls.push({ statement, parameters }); return [{ deleted: 1 }, { deleted: 1 }]; }
    }));

    await assert.rejects(store.incrementMany([{
        bucketHash: "not-a-hash", category: "database", windowStartMs: 60_000, windowEndMs: 120_000, limit: 3
    }]), /Ungültige Rate-Limit-Zähler/);
    assert.equal(await store.purgeExpired("2026-12-24T00:00:00.000Z"), 2);
    assert.match(calls[0].statement, /DELETE FROM worker_rate_limit_buckets AS buckets/);
    assert.match(calls[0].statement, /LIMIT 10000/);
    assert.deepEqual(calls[0].parameters, ["2026-12-24T00:00:00.000Z"]);
});

test("migration creates an idempotent shared counter table and expiry index", () => {
    assert.match(migration, /CREATE TABLE IF NOT EXISTS worker_rate_limit_buckets/);
    assert.match(migration, /PRIMARY KEY \(bucket_hash, category, window_start_ms\)/);
    assert.match(migration, /CREATE INDEX IF NOT EXISTS worker_rate_limit_buckets_expires_idx/);
});