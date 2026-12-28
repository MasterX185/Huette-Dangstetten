const RATE_LIMIT_POLICIES = Object.freeze({
    general: { limit: 300, windowSeconds: 60, env: "RATE_LIMIT_GENERAL_PER_MINUTE" },
    authFailures: { limit: 60, windowSeconds: 60, env: "RATE_LIMIT_AUTH_FAILURES_PER_MINUTE" },
    database: { limit: 600, windowSeconds: 60, env: "RATE_LIMIT_DATABASE_PER_MINUTE" },
    admin: { limit: 90, windowSeconds: 60, env: "RATE_LIMIT_ADMIN_PER_MINUTE" },
    reports: { limit: 20, windowSeconds: 60, env: "RATE_LIMIT_REPORTS_PER_MINUTE" },
    uploads: { limit: 12, windowSeconds: 60, env: "RATE_LIMIT_UPLOADS_PER_MINUTE" },
    mediaPreviews: { limit: 120, windowSeconds: 60, env: "RATE_LIMIT_MEDIA_PREVIEWS_PER_MINUTE" },
    mediaDeletions: { limit: 8, windowSeconds: 60, env: "RATE_LIMIT_MEDIA_DELETIONS_PER_MINUTE" },
    mediaInventory: { limit: 6, windowSeconds: 60, env: "RATE_LIMIT_MEDIA_INVENTORY_PER_MINUTE" },
    ai: { limit: 6, windowSeconds: 60, env: "RATE_LIMIT_AI_PER_MINUTE" },
    eventRequests: { limit: 30, windowSeconds: 600, env: "RATE_LIMIT_EVENT_REQUESTS_PER_10_MINUTES" },
    recaptcha: { limit: 30, windowSeconds: 600, env: "RATE_LIMIT_RECAPTCHA_PER_10_MINUTES" },
    calendarFeed: { limit: 180, windowSeconds: 60, env: "RATE_LIMIT_CALENDAR_FEED_PER_MINUTE" },
    notifications: { limit: 30, windowSeconds: 60, env: "RATE_LIMIT_NOTIFICATIONS_PER_MINUTE" },
    nativeAuth: { limit: 10, windowSeconds: 60, env: "RATE_LIMIT_NATIVE_AUTH_PER_MINUTE" },
    chatGifs: { limit: 80, windowSeconds: 3600, env: "RATE_LIMIT_CHAT_GIFS_PER_HOUR" },
    newsletter: { limit: 10, windowSeconds: 60, env: "RATE_LIMIT_NEWSLETTER_PER_MINUTE" }
});

function configuredPolicy(category, env) {
    const policy = RATE_LIMIT_POLICIES[category];
    if (!policy) throw new TypeError("Unbekannte Rate-Limit-Kategorie");
    const configured = env?.[policy.env];
    if (configured === undefined || configured === "") return { category, ...policy };
    const limit = Number(configured);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100_000) {
        throw new TypeError(`Ungültige Rate-Limit-Konfiguration: ${policy.env}`);
    }
    return { category, ...policy, limit };
}

export function rateLimitCategoryFor(pathname, method) {
    if (pathname === "/event-request") return "eventRequests";
    if (pathname === "/recaptcha/verify-registration") return "recaptcha";
    if (pathname === "/calendar-feed") return "calendarFeed";
    if (pathname.startsWith("/admin/media/") && method === "DELETE") return "mediaDeletions";
    if (pathname === "/media" || pathname.startsWith("/media/") ||
        pathname.startsWith("/photo/") || pathname.startsWith("/admin/media-preview/")) {
        if (method === "DELETE") return "mediaDeletions";
        if (method === "POST") return "uploads";
        return "mediaPreviews";
    }
    if (["/upload", "/media-upload"].includes(pathname)) return "uploads";
    if (pathname === "/media-url") return "mediaPreviews";
    if (pathname === "/media-migrate") return "uploads";
    if (pathname === "/admin/media/sync-b2" || pathname === "/admin/media/sync-legacy") return "mediaInventory";
    if (pathname === "/calendar-events") return "admin";
    if (pathname === "/chat-reports" || pathname.startsWith("/admin/chat-reports/") ||
        pathname === "/admin/chat-reports" || pathname === "/content-reports" ||
        pathname.startsWith("/admin/content-reports/") || pathname === "/admin/content-reports") return "reports";
    if (pathname.startsWith("/admin/")) return "admin";
    if (pathname === "/database") return "database";
    if (pathname === "/ai/chat" || pathname === "/ai/achievement-art") return "ai";
    if (pathname === "/notify" || pathname === "/email-settings") return "notifications";
    if (pathname === "/auth/native-session") return "nativeAuth";
    if (pathname === "/chat-gifs") return "chatGifs";
    if (pathname === "/newsletter") return "newsletter";
    return "general";
}

async function createHashKey(secret) {
    if (typeof secret !== "string" || secret.length < 32) {
        throw new TypeError("RATE_LIMIT_HASH_SECRET muss mindestens 32 Zeichen enthalten");
    }
    return crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
    );
}

async function hashPrincipal(value, category, key) {
    const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${category}\0${value}`));
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export function createWorkerRateLimiter({ store, now = () => Date.now() }) {
    if (!store || typeof store.incrementMany !== "function") {
        throw new TypeError("Ein persistenter Rate-Limit-Store ist erforderlich");
    }

    return {
        async consume({ principal, category, env = {} }) {
            if (typeof principal !== "string" || !principal || principal.length > 512) {
                throw new TypeError("Ungültiger Rate-Limit-Schlüssel");
            }
            const policies = category === "general"
                ? [configuredPolicy("general", env)]
                : category === "database"
                    ? [configuredPolicy("database", env)]
                    : [configuredPolicy("general", env), configuredPolicy(category, env)];
            const hashKey = await createHashKey(env?.RATE_LIMIT_HASH_SECRET);
            const currentTime = now();
            const buckets = await Promise.all(policies.map(async policy => {
                const windowMs = policy.windowSeconds * 1000;
                const windowStartMs = Math.floor(currentTime / windowMs) * windowMs;
                return {
                    bucketHash: await hashPrincipal(principal, policy.category, hashKey),
                    category: policy.category,
                    windowStartMs,
                    windowEndMs: windowStartMs + windowMs,
                    limit: policy.limit
                };
            }));
            const counts = await store.incrementMany(buckets);
            if (!Array.isArray(counts) || counts.length !== buckets.length || counts.some(item =>
                !Number.isSafeInteger(Number(item.requestCount)) || Number(item.requestCount) < 1
            )) {
                throw new Error("Rate-Limit-Zähler konnten nicht zuverlässig gelesen werden");
            }
            const byBucket = new Map(counts.map(item => [
                `${item.bucketHash}:${item.category}:${Number(item.windowStartMs)}`,
                Number(item.requestCount)
            ]));
            const exceeded = buckets.filter(bucket =>
                (byBucket.get(`${bucket.bucketHash}:${bucket.category}:${bucket.windowStartMs}`) || 0) > bucket.limit
            );
            return {
                allowed: exceeded.length === 0,
                retryAfter: exceeded.length
                    ? Math.max(...exceeded.map(bucket => Math.max(1, Math.ceil((bucket.windowEndMs - currentTime) / 1000))))
                    : 0,
                category
            };
        }
    };
}