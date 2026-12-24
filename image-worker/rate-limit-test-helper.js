export function createTestRateLimitStore() {
    const buckets = new Map();
    return {
        async incrementMany(entries) {
            return entries.map(entry => {
                const key = `${entry.bucketHash}:${entry.category}:${entry.windowStartMs}`;
                const requestCount = (buckets.get(key) || 0) + 1;
                buckets.set(key, requestCount);
                return { ...entry, requestCount };
            });
        },
        async purgeExpired() { return 0; },
        buckets
    };
}

export const TEST_RATE_LIMIT_HASH_SECRET = "local-test-rate-limit-hmac-secret-not-for-production";