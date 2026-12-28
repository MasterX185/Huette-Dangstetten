const GIPHY_MEDIA_HOST = /^(?:media\d*|i)\.giphy\.com$/i;
const providerCache = new Map();
const PROVIDER_CACHE_TTL_MS = 5 * 60 * 1000;

function safeMediaUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password && GIPHY_MEDIA_HOST.test(url.hostname)
            ? url.toString()
            : "";
    } catch {
        return "";
    }
}

function safeAnalyticsUrl(value) {
    try {
        const url = new URL(value);
        const action = url.searchParams.get("action_type");
        return url.protocol === "https:" && !url.username && !url.password && url.hostname === "giphy-analytics.giphy.com" &&
            url.pathname === "/v2/pingback_simple" &&
            url.searchParams.has("analytics_response_payload") && ["SEEN", "CLICK", "SENT"].includes(action)
            ? url.toString()
            : "";
    } catch {
        return "";
    }
}

function providerError(message, statusCode) {
    return Object.assign(new Error(message), { statusCode });
}

export async function searchChatGifProvider({ type, query = "", countryCode = "", env, fetchImpl = fetch, signal }) {
    if (!env?.GIPHY_API_KEY) {
        throw providerError("Die GIF- und Sticker-Suche ist noch nicht konfiguriert. Bitte den GIPHY-API-Schlüssel im Worker hinterlegen.", 503);
    }
    if (!["gif", "sticker"].includes(type)) throw providerError("Ungültiger GIF- oder Sticker-Typ.", 400);

    const normalizedQuery = String(query).trim().slice(0, 50);
    const cacheKey = `${type}:${countryCode}:${normalizedQuery.toLocaleLowerCase("de-DE")}`;
    const cached = providerCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
        return { items: cached.items.map(item => ({ ...item })) };
    }
    if (cached) providerCache.delete(cacheKey);
    const endpoint = type === "sticker" ? "stickers" : "gifs";
    const url = new URL(`https://api.giphy.com/v1/${endpoint}/${normalizedQuery ? "search" : "trending"}`);
    url.searchParams.set("api_key", env.GIPHY_API_KEY);
    url.searchParams.set("limit", "24");
    url.searchParams.set("rating", "g");
    url.searchParams.set("lang", "de");
    if (/^[A-Z]{2}$/.test(countryCode)) url.searchParams.set("country_code", countryCode);
    if (normalizedQuery) url.searchParams.set("q", normalizedQuery);

    let response;
    try {
        response = await fetchImpl(url, { signal, headers: { Accept: "application/json" } });
    } catch (error) {
        if (error?.name === "AbortError") throw error;
        throw providerError("Die GIF-Suche ist momentan nicht erreichbar.", 502);
    }
    if (!response.ok) {
        throw providerError(response.status === 429
            ? "Die GIPHY-Suche ist vorübergehend ausgelastet. Bitte versuche es später erneut."
            : "GIPHY konnte die Suche momentan nicht verarbeiten.", response.status === 429 ? 429 : 502);
    }

    let payload;
    try {
        payload = await response.json();
    } catch {
        throw providerError("GIPHY hat eine ungültige Antwort geliefert.", 502);
    }
    const items = (Array.isArray(payload?.data) ? payload.data : []).flatMap(item => {
        const images = item?.images || {};
        const url = safeMediaUrl(images.fixed_width?.url || images.downsized?.url || images.original?.url);
        const previewUrl = safeMediaUrl(images.fixed_width_small?.url || images.fixed_width?.url || images.downsized?.url);
        if (!item?.id || !url || !previewUrl) return [];
        const analytics = {
            onload: safeAnalyticsUrl(item.analytics?.onload?.url),
            onclick: safeAnalyticsUrl(item.analytics?.onclick?.url),
            onsent: safeAnalyticsUrl(item.analytics?.onsent?.url)
        };
        return [{
            id: String(item.id).slice(0, 100),
            title: String(item.title || (type === "gif" ? "GIF" : "Sticker")).slice(0, 120),
            url,
            previewUrl,
            analytics: Object.values(analytics).some(Boolean) ? analytics : null
        }];
    });
    if (providerCache.size >= 100) providerCache.delete(providerCache.keys().next().value);
    providerCache.set(cacheKey, { items, expiresAt: Date.now() + PROVIDER_CACHE_TTL_MS });
    return { items: items.map(item => ({ ...item })) };
}