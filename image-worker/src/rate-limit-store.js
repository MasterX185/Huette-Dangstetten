import { neon } from "@neondatabase/serverless";

const MAX_BUCKETS_PER_REQUEST = 8;

function validateBuckets(buckets) {
    if (!Array.isArray(buckets) || buckets.length < 1 || buckets.length > MAX_BUCKETS_PER_REQUEST ||
        buckets.some(bucket => !bucket || !/^[0-9a-f]{64}$/.test(bucket.bucketHash || "") ||
            typeof bucket.category !== "string" || !/^[a-zA-Z]{1,40}$/.test(bucket.category) ||
            !Number.isSafeInteger(bucket.windowStartMs) || !Number.isSafeInteger(bucket.windowEndMs) ||
            bucket.windowEndMs <= bucket.windowStartMs || !Number.isSafeInteger(bucket.limit) || bucket.limit < 1)) {
        throw new TypeError("Ungültige Rate-Limit-Zähler");
    }
}

export function createWorkerRateLimitStore(env, createSql = neon) {
    if (env?.__RATE_LIMIT_STORE) return env.__RATE_LIMIT_STORE;
    if (typeof env?.DATABASE_URL !== "string" || !env.DATABASE_URL.trim()) {
        throw new Error("Zentrales Rate-Limiting ist nicht konfiguriert");
    }
    const sql = createSql(env.DATABASE_URL);

    return {
        async incrementMany(buckets) {
            validateBuckets(buckets);
            const rows = await sql.query(
                `WITH requested AS (
                    SELECT * FROM jsonb_to_recordset($1::jsonb) AS bucket(
                        bucket_hash text, category text, window_start_ms bigint, window_end_ms bigint
                    )
                 ), incremented AS (
                    INSERT INTO worker_rate_limit_buckets (
                        bucket_hash, category, window_start_ms, request_count, expires_at
                    )
                    SELECT bucket_hash, category, window_start_ms, 1, to_timestamp(window_end_ms / 1000.0)
                    FROM requested
                    ON CONFLICT (bucket_hash, category, window_start_ms)
                    DO UPDATE SET request_count = worker_rate_limit_buckets.request_count + 1
                    RETURNING bucket_hash, category, window_start_ms, request_count
                 )
                 SELECT incremented.bucket_hash, incremented.category, incremented.window_start_ms,
                    incremented.request_count
                 FROM incremented`,
                [JSON.stringify(buckets.map(({ bucketHash, category, windowStartMs, windowEndMs }) => ({
                    bucket_hash: bucketHash,
                    category,
                    window_start_ms: windowStartMs,
                    window_end_ms: windowEndMs
                })))]
            );
            return rows.map(row => ({
                bucketHash: row.bucket_hash,
                category: row.category,
                windowStartMs: Number(row.window_start_ms),
                requestCount: Number(row.request_count)
            }));
        },

        async purgeExpired(now = new Date().toISOString()) {
            const rows = await sql.query(
                `WITH expired AS (
                    SELECT bucket_hash, category, window_start_ms
                    FROM worker_rate_limit_buckets
                    WHERE expires_at < $1::timestamptz
                    ORDER BY expires_at
                    LIMIT 10000
                    FOR UPDATE SKIP LOCKED
                 )
                 DELETE FROM worker_rate_limit_buckets AS buckets
                 USING expired
                 WHERE buckets.bucket_hash = expired.bucket_hash
                    AND buckets.category = expired.category
                    AND buckets.window_start_ms = expired.window_start_ms
                 RETURNING 1`,
                [now]
            );
            return rows.length;
        }
    };
}