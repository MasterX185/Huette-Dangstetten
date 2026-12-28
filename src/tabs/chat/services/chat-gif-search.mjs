const GIPHY_MEDIA_HOST = /^(?:media\d*|i)\.giphy\.com$/i;
const GIPHY_ANALYTICS_HOST = 'giphy-analytics.giphy.com';
let giphyRandomId = '';

export function isTrustedChatGifUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password && GIPHY_MEDIA_HOST.test(url.hostname);
    } catch {
        return false;
    }
}

export function isTrustedChatGifAnalyticsUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && url.hostname === GIPHY_ANALYTICS_HOST &&
            url.pathname === '/v2/pingback_simple' && url.searchParams.has('analytics_response_payload') &&
            ['SEEN', 'CLICK', 'SENT'].includes(url.searchParams.get('action_type'));
    } catch {
        return false;
    }
}

export function reportChatGifAnalytics(value, fetchImpl = globalThis.fetch) {
    if (!isTrustedChatGifAnalyticsUrl(value) || typeof fetchImpl !== 'function') return;
    try {
        const url = new URL(value);
        if (!giphyRandomId) giphyRandomId = globalThis.crypto?.randomUUID?.() || '';
        if (giphyRandomId) url.searchParams.set('customer_id', giphyRandomId);
        url.searchParams.set('ts', String(Date.now()));
        void fetchImpl(url.toString(), { mode: 'no-cors', keepalive: true }).catch(() => {});
    } catch { /* Analytics must not interrupt chat. */ }
}

export function createChatGifSearchService({ workerBaseUrl, getCurrentUser, fetchImpl = globalThis.fetch }) {
    return {
        async search({ query = '', type = 'gif', signal } = {}) {
            if (!['gif', 'sticker'].includes(type)) throw new TypeError('Ungültiger GIF- oder Sticker-Typ.');
            const normalizedQuery = String(query || '').trim().slice(0, 50);
            const user = getCurrentUser?.();
            if (!user || typeof user.getIdToken !== 'function') throw new Error('Bitte melde dich erneut an, um GIFs zu suchen.');
            const token = await user.getIdToken();
            const url = new URL('/chat-gifs', workerBaseUrl);
            url.searchParams.set('type', type);
            if (normalizedQuery) url.searchParams.set('q', normalizedQuery);
            const response = await fetchImpl(url, {
                headers: { Authorization: `Bearer ${token}` },
                signal
            });
            let result;
            try {
                result = await response.json();
            } catch {
                result = {};
            }
            if (!response.ok) throw new Error(result.error || `GIPHY-Suche fehlgeschlagen (HTTP ${response.status}).`);
            if (!Array.isArray(result.items)) return [];
            return result.items.filter(item => item && typeof item.id === 'string' &&
                isTrustedChatGifUrl(item.url) && isTrustedChatGifUrl(item.previewUrl))
                .map(item => ({
                    id: item.id,
                    title: String(item.title || (type === 'gif' ? 'GIF' : 'Sticker')).slice(0, 120),
                    url: item.url,
                    previewUrl: item.previewUrl,
                    analytics: item.analytics && typeof item.analytics === 'object' ? {
                        onload: isTrustedChatGifAnalyticsUrl(item.analytics.onload) ? item.analytics.onload : '',
                        onclick: isTrustedChatGifAnalyticsUrl(item.analytics.onclick) ? item.analytics.onclick : '',
                        onsent: isTrustedChatGifAnalyticsUrl(item.analytics.onsent) ? item.analytics.onsent : ''
                    } : null,
                    type
                }));
        }
    };
}