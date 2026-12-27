import { isSafeCustomWebsiteHostname } from "../../social-platforms.mjs";
import { IMAGE_WORKER_BASE_URL } from "../core/worker-config.mjs";

const GITHUB_USERNAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const GITHUB_RESERVED_NAMES = new Set([
    "about", "account", "apps", "blog", "collections", "contact", "customer-stories", "enterprise",
    "events", "explore", "features", "gist", "join", "login", "marketplace", "new", "notifications",
    "orgs", "pricing", "pulls", "search", "security", "settings", "site", "sponsors", "topics", "trending"
]);
const CACHE_KEY = "huettenportal:social-avatar-cache:v1";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_LOOKUPS_PER_PAGE = 10;
const profileCache = new Map();
const pendingLookups = new Map();
const websiteFaviconResults = new Map();
let lookupCount = 0;

function safeStore() {
    try { return globalThis.localStorage; } catch { return null; }
}

function isAllowedAvatarUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === "https:" && url.hostname === "avatars.githubusercontent.com" &&
            !url.username && !url.password && !url.port;
    } catch {
        return false;
    }
}

export function getGitHubUsername(profileUrl) {
    try {
        const url = new URL(profileUrl);
        if (url.protocol !== "https:" || !["github.com", "www.github.com"].includes(url.hostname.toLowerCase())) return "";
        const username = decodeURIComponent(url.pathname.split("/").filter(Boolean)[0] || "");
        if (!GITHUB_USERNAME_PATTERN.test(username) || GITHUB_RESERVED_NAMES.has(username.toLowerCase())) return "";
        return username;
    } catch {
        return "";
    }
}

function readCachedAvatar(username, storage, now) {
    const memory = profileCache.get(username);
    if (memory && memory.expiresAt > now) return memory.url;
    if (memory) profileCache.delete(username);
    try {
        const entries = JSON.parse(storage?.getItem(CACHE_KEY) || "{}");
        const entry = entries?.[username];
        if (entry && Number.isFinite(entry.expiresAt) && entry.expiresAt > now &&
            (entry.url === null || isAllowedAvatarUrl(entry.url))) {
            profileCache.set(username, entry);
            return entry.url;
        }
    } catch { /* browser storage may be disabled or stale */ }
    return undefined;
}

function cacheAvatar(username, url, storage, now) {
    const entry = { url, expiresAt: now + (url ? CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS) };
    profileCache.set(username, entry);
    if (profileCache.size > 100) profileCache.delete(profileCache.keys().next().value);
    try {
        const entries = JSON.parse(storage?.getItem(CACHE_KEY) || "{}");
        const next = Object.fromEntries(Object.entries(entries).filter(([, value]) => value?.expiresAt > now).slice(-99));
        next[username] = entry;
        storage?.setItem(CACHE_KEY, JSON.stringify(next));
    } catch { /* caching is best effort; display still works without it */ }
}

async function readBlobBounded(body, mimeType, maxBytes) {
    if (!body) throw new Error("GitHub hat keine Bilddaten zurückgegeben.");
    const reader = body.getReader();
    const chunks = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxBytes) {
                try { await reader.cancel(); } catch { /* the response is already too large */ }
                throw new Error("Das Profilbild ist größer als 10 MB.");
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }
    return new Blob(chunks, { type: mimeType });
}

export async function fetchGitHubProfileAvatar(username, {
    fetchImpl = globalThis.fetch,
    storage = safeStore(),
    now = Date.now,
    budget = MAX_LOOKUPS_PER_PAGE
} = {}) {
    const normalizedUsername = String(username || "").trim();
    if (!GITHUB_USERNAME_PATTERN.test(normalizedUsername) || GITHUB_RESERVED_NAMES.has(normalizedUsername.toLowerCase())) return null;
    const cached = readCachedAvatar(normalizedUsername, storage, now());
    if (cached !== undefined) return cached;
    if (pendingLookups.has(normalizedUsername)) return pendingLookups.get(normalizedUsername);
    if (lookupCount >= budget) return null;
    lookupCount += 1;

    const lookup = (async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6500);
        try {
            const response = await fetchImpl(`https://api.github.com/users/${encodeURIComponent(normalizedUsername)}`, {
                headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
                signal: controller.signal,
                credentials: "omit",
                redirect: "error"
            });
            if (!response.ok) {
                cacheAvatar(normalizedUsername, null, storage, now());
                return null;
            }
            const profile = await response.json();
            const avatarUrl = isAllowedAvatarUrl(profile?.avatar_url) ? profile.avatar_url : null;
            cacheAvatar(normalizedUsername, avatarUrl, storage, now());
            return avatarUrl;
        } catch {
            cacheAvatar(normalizedUsername, null, storage, now());
            return null;
        } finally {
            clearTimeout(timeout);
            pendingLookups.delete(normalizedUsername);
        }
    })();
    pendingLookups.set(normalizedUsername, lookup);
    return lookup;
}

export async function downloadGitHubAvatarFile(avatarUrl, { fetchImpl = globalThis.fetch, maxBytes = 10 * 1024 * 1024 } = {}) {
    if (!isAllowedAvatarUrl(avatarUrl)) throw new Error("Die GitHub-Profilbildadresse ist nicht vertrauenswürdig.");
    const response = await fetchImpl(avatarUrl, {
        credentials: "omit",
        redirect: "error",
        headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif" }
    });
    if (!response.ok) throw new Error("Das GitHub-Profilbild ist nicht verfügbar.");
    const mimeType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const extensions = new Map([
        ["image/avif", "avif"], ["image/gif", "gif"], ["image/jpeg", "jpg"],
        ["image/png", "png"], ["image/webp", "webp"]
    ]);
    const extension = extensions.get(mimeType);
    if (!extension) throw new Error("GitHub hat ein nicht unterstütztes Bildformat zurückgegeben.");
    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) throw new Error("Das Profilbild ist größer als 10 MB.");
    const blob = await readBlobBounded(response.body, mimeType, maxBytes);
    if (!blob.size || blob.size > maxBytes) throw new Error("Das Profilbild ist leer oder größer als 10 MB.");
    return new File([blob], `github-profile-image.${extension}`, { type: mimeType, lastModified: Date.now() });
}

export function getSocialFaviconCandidates(platform, link) {
    if (platform?.key !== "website") return platform?.iconUrl ? [platform.iconUrl] : [];
    try {
        const url = new URL(link);
        if (url.protocol !== "https:" || url.username || url.password || url.port) return [];
        const hostname = url.hostname.toLowerCase();
        if (!isSafeCustomWebsiteHostname(hostname)) return [];
        return [`${IMAGE_WORKER_BASE_URL}/social-favicon?hostname=${encodeURIComponent(hostname)}`];
    } catch {
        return [];
    }
}

export function initializeSocialLinkIcons(root, { getIdToken } = {}) {
    if (!root?.querySelectorAll) return;
    root.querySelectorAll("img[data-social-icon]").forEach(image => {
        const wrapper = image.closest(".social-link-icon");
        const anchor = image.closest("a[data-social-link]");
        const key = image.dataset.socialIcon;
        if (!wrapper || image.dataset.iconHandlersReady === "true") return;
        image.dataset.iconHandlersReady = "true";
        const candidates = (() => {
            try { return JSON.parse(image.dataset.faviconCandidates || "[]"); } catch { return []; }
        })();
        let websiteHost = "";
        if (key === "website") {
            const websiteLink = anchor?.href || image.closest("label")?.querySelector('[data-social-platform="website"]')?.value || "";
            try { websiteHost = new URL(websiteLink).hostname; } catch { websiteHost = ""; }
        }
        const fallback = wrapper.querySelector(".social-link-mark");
        const useFallback = () => {
            wrapper.classList.remove("social-link-icon-loaded");
            image.dataset.iconDisabled = "true";
            if (image.dataset.iconObjectUrl) URL.revokeObjectURL(image.dataset.iconObjectUrl);
            delete image.dataset.iconObjectUrl;
            image.hidden = true;
            image.removeAttribute("src");
            if (fallback) fallback.hidden = false;
            if (websiteHost) websiteFaviconResults.set(websiteHost, { blob: null, expiresAt: Date.now() + NEGATIVE_CACHE_TTL_MS });
        };
        image.addEventListener("load", () => {
            if (image.dataset.iconDisabled === "true") return;
            if (image.naturalWidth < 1 || image.naturalHeight < 1) return useFallback();
            wrapper.classList.add("social-link-icon-loaded");
            image.hidden = false;
            if (fallback) fallback.hidden = true;
            if (image.src.startsWith("blob:")) {
                URL.revokeObjectURL(image.src);
                delete image.dataset.iconObjectUrl;
            }
        }, { once: false });
        image.addEventListener("error", () => {
            if (image.dataset.iconDisabled === "true") return;
            useFallback();
        });
        if (key === "website") {
            if (!websiteHost || !candidates[0]) {
                useFallback();
                return;
            }
            const cached = websiteFaviconResults.get(websiteHost);
            if (cached?.expiresAt > Date.now() && !cached.blob) {
                useFallback();
                return;
            }
            if (cached?.expiresAt > Date.now() && cached.blob) {
                const objectUrl = URL.createObjectURL(cached.blob);
                image.dataset.iconObjectUrl = objectUrl;
                image.src = objectUrl;
            } else {
                void (async () => {
                    try {
                        if (typeof getIdToken !== "function") throw new Error("Anmeldung fehlt");
                        const token = await getIdToken();
                        if (!token) throw new Error("Anmeldung fehlt");
                        const response = await fetch(candidates[0], {
                            headers: { Authorization: `Bearer ${token}` },
                            credentials: "omit",
                            redirect: "error"
                        });
                        if (!response.ok) throw new Error("Website-Symbol konnte nicht abgerufen werden");
                        const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
                        if (!new Set(["image/avif", "image/gif", "image/jpeg", "image/png", "image/vnd.microsoft.icon", "image/webp", "image/x-icon"]).has(contentType)) {
                            throw new Error("Nicht unterstütztes Website-Symbol");
                        }
                        const blob = await response.blob();
                        if (!blob.size || blob.size > 256 * 1024) throw new Error("Website-Symbol ist zu groß");
                        websiteFaviconResults.set(websiteHost, { blob, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
                        if (!root.contains(image)) return;
                        const objectUrl = URL.createObjectURL(blob);
                        image.dataset.iconObjectUrl = objectUrl;
                        image.src = objectUrl;
                    } catch {
                        if (root.contains(image)) useFallback();
                    }
                })();
            }
        }
        if (key === "github" && anchor) {
            const username = getGitHubUsername(anchor.href);
            if (username) {
                void fetchGitHubProfileAvatar(username).then(avatarUrl => {
                    if (avatarUrl && root.contains(image)) image.src = avatarUrl;
                });
            }
        }
        if (key !== "website" && image.complete && image.naturalWidth > 0) {
            wrapper.classList.add("social-link-icon-loaded");
            if (fallback) fallback.hidden = true;
        }
    });
}