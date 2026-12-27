import { isSafeCustomWebsiteHostname } from "../../social-platforms.mjs";

const MAX_FAVICON_BYTES = 256 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
    "image/avif", "image/gif", "image/jpeg", "image/png", "image/vnd.microsoft.icon", "image/webp", "image/x-icon"
]);

function safeHostname(value) {
    if (typeof value !== "string") return "";
    const hostname = value.trim().toLowerCase();
    return isSafeCustomWebsiteHostname(hostname) ? hostname : "";
}

function isPublicIpv4(value) {
    const parts = value.split(".").map(Number);
    if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    const [a, b, c] = parts;
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0 && c === 0) ||
        (a === 192 && b === 0 && c === 2) || (a === 198 && (b === 18 || b === 19)) ||
        (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) return false;
    return true;
}

function isPublicIpv6(value) {
    const address = value.toLowerCase().split("%")[0];
    if (!address.includes(":") || address.startsWith("::ffff:") || address.startsWith("2002:") ||
        address.startsWith("2001:db8:") || address.startsWith("2001:0000:") ||
        address.startsWith("64:ff9b:") || address.startsWith("fc") || address.startsWith("fd") ||
        /^(?:fe[89ab]|ff)/.test(address)) return false;
    let groups = address.split(":");
    if (groups.some(group => group.includes("."))) return false;
    const compression = address.indexOf("::");
    if (compression >= 0) {
        const left = address.slice(0, compression).split(":").filter(Boolean);
        const right = address.slice(compression + 2).split(":").filter(Boolean);
        if (left.length + right.length >= 8) return false;
        groups = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
    }
    if (groups.length !== 8 || groups.some(group => !/^[0-9a-f]{1,4}$/.test(group))) return false;
    const first = Number.parseInt(groups[0], 16);
    return first >= 0x2000 && first <= 0x3fff;
}

async function resolvesOnlyToPublicAddresses(hostname, fetchImpl) {
    const responses = await Promise.all(["A", "AAAA"].map(async type => {
        const url = new URL("https://cloudflare-dns.com/dns-query");
        url.searchParams.set("name", hostname);
        url.searchParams.set("type", type);
        const response = await fetchImpl(url, {
            headers: { Accept: "application/dns-json" },
            credentials: "omit",
            redirect: "error",
            signal: AbortSignal.timeout(3500)
        });
        if (!response.ok) throw new Error("DNS-Prüfung fehlgeschlagen");
        const payload = await response.json();
        if (![0, 3].includes(payload.Status)) throw new Error("DNS-Hostname konnte nicht sicher geprüft werden");
        return (payload.Answer || []).filter(answer => answer.type === (type === "A" ? 1 : 28)).map(answer => answer.data);
    }));
    const addresses = responses.flat();
    return addresses.length > 0 && addresses.every(address => address.includes(":") ? isPublicIpv6(address) : isPublicIpv4(address));
}

async function readBoundedBody(body, maxBytes) {
    if (!body) return null;
    const reader = body.getReader();
    const chunks = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxBytes) {
                await reader.cancel();
                return null;
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }
    if (!size) return null;
    const result = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return result;
}

function hasImageSignature(bytes, contentType) {
    const text = start => String.fromCharCode(...bytes.slice(start, start + 4));
    if (contentType === "image/png") return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
    if (contentType === "image/jpeg") return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (contentType === "image/gif") return bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(String.fromCharCode(...bytes.slice(0, 6)));
    if (contentType === "image/webp") return bytes.length >= 12 && text(0) === "RIFF" && text(8) === "WEBP";
    if (["image/x-icon", "image/vnd.microsoft.icon"].includes(contentType)) return bytes.length >= 6 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0;
    if (contentType === "image/avif") return bytes.length >= 12 && text(4) === "ftyp" && String.fromCharCode(...bytes.slice(8, 32)).includes("avi");
    return false;
}

function getFaviconCacheKey(hostname) {
    return new Request(`https://huettenportal-favicon-cache.invalid/${encodeURIComponent(hostname)}`);
}

export async function fetchSocialFavicon(hostnameValue, {
    fetchImpl = globalThis.fetch,
    resolveHostPublic = resolvesOnlyToPublicAddresses,
    cache = globalThis.caches?.default,
    timeoutMs = 5000
} = {}) {
    const hostname = safeHostname(hostnameValue);
    if (!hostname) return new Response(null, { status: 400 });
    const cacheKey = getFaviconCacheKey(hostname);
    if (cache) {
        try {
            const cached = await cache.match(cacheKey);
            if (cached) return cached;
        } catch { /* an edge-cache failure must not make favicon serving fail */ }
    }

    for (const path of ["/favicon.ico", "/favicon.png", "/apple-touch-icon.png"]) {
        try {
            if (!(await resolveHostPublic(hostname, fetchImpl))) return new Response(null, { status: 400 });
        } catch {
            return new Response(null, { status: 400 });
        }
        let response;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
            response = await fetchImpl(`https://${hostname}${path}`, {
                method: "GET",
                redirect: "manual",
                credentials: "omit",
                headers: { Accept: "image/png,image/jpeg,image/webp,image/avif,image/gif,image/x-icon" },
                signal: controller.signal
            });
        } catch {
            continue;
        } finally {
            clearTimeout(timeout);
        }
        if (!response.ok || response.status >= 300 && response.status < 400) continue;
        const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!ALLOWED_IMAGE_TYPES.has(contentType)) continue;
        const length = Number(response.headers.get("content-length"));
        if (Number.isFinite(length) && length > MAX_FAVICON_BYTES) continue;
        const body = await readBoundedBody(response.body, MAX_FAVICON_BYTES);
        if (!body || !hasImageSignature(body, contentType)) continue;
        const result = new Response(body, {
            status: 200,
            headers: {
                "Content-Type": contentType,
                "Content-Length": String(body.byteLength),
                "Cache-Control": "public, max-age=86400",
                "X-Content-Type-Options": "nosniff"
            }
        });
        if (cache) {
            try { await cache.put(cacheKey, result.clone()); } catch { /* cache is opportunistic */ }
        }
        return result;
    }
    const notFound = new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=900" } });
    if (cache) {
        try { await cache.put(cacheKey, notFound.clone()); } catch { /* negative caching is best effort */ }
    }
    return notFound;
}