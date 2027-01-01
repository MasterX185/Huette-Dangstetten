importScripts("https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging-compat.js");

firebase.initializeApp({
    apiKey: "AIzaSyCLhOlcwKeqtdNNF_HrFA0xavgOgZjHMPw",
    authDomain: "huette-dangstetten-3a737.firebaseapp.com",
    databaseURL: "https://huette-dangstetten-3a737-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "huette-dangstetten-3a737",
    storageBucket: "huette-dangstetten-3a737.firebasestorage.app",
    messagingSenderId: "700971650309",
    appId: "1:700971650309:web:0793b2667578bc8eea7b6c"
});

let messaging = null;
try {
    messaging = firebase.messaging();
} catch (error) {
    console.warn('Firebase Messaging ist in diesem Service-Worker nicht verfügbar:', error);
}
const APP_SHELL_CACHE = 'huettenportal-shell-__PORTAL_VERSION__';

function getScopedUrl(path) {
    try {
        const scopeUrl = new URL(self.registration.scope);
        const targetUrl = new URL(path || '.', scopeUrl);
        if (targetUrl.origin === scopeUrl.origin && targetUrl.pathname.startsWith(scopeUrl.pathname)) {
            return targetUrl.href;
        }
        if (targetUrl.protocol === 'https:' &&
            ['huette-dangstetten.vercel.app', 'masterx185.github.io'].includes(targetUrl.hostname) &&
            !targetUrl.port) {
            const scopedUrl = new URL(scopeUrl.href);
            scopedUrl.pathname = new URL(targetUrl.pathname.replace(/^\/+/, ''), scopeUrl).pathname;
            scopedUrl.search = targetUrl.search;
            scopedUrl.hash = targetUrl.hash;
            return scopedUrl.href;
        }
        return scopeUrl.href;
    } catch {
        return self.registration.scope;
    }
}

function getNotificationActionUrl(targetUrl, data, action) {
    const url = new URL(targetUrl);
    if (data.type === 'chat' && ['open', 'read'].includes(action) &&
        typeof data.roomId === 'string' && data.roomId.length > 0 && data.roomId.length <= 520 &&
        !/[\/\u0000-\u001f]/.test(data.roomId)) {
        url.searchParams.set('tab', 'chat');
        url.searchParams.set('roomId', data.roomId);
        if (action === 'read') url.searchParams.set('notificationAction', 'read');
    } else if (data.type === 'calls' && ['answer', 'decline'].includes(action) &&
        /^[A-Za-z0-9_-]{1,128}$/.test(String(data.callId || ''))) {
        url.searchParams.set('callAction', action);
        url.searchParams.set('callId', data.callId);
    } else if (data.type === 'invitations' && ['rsvp_yes', 'rsvp_no'].includes(action) &&
        /^[A-Za-z0-9_-]{1,128}$/.test(String(data.invitationId || ''))) {
        url.searchParams.set('tab', 'invite');
        url.searchParams.set('invitationId', data.invitationId);
        url.searchParams.set('rsvp_inv', data.invitationId);
        url.searchParams.set('rsvp_status', action === 'rsvp_yes' ? 'yes' : 'no');
    }
    return getScopedUrl(url.href);
}

function getNotificationActions(data) {
    if (data.type === 'chat' && typeof data.roomId === 'string' &&
        data.roomId.length > 0 && data.roomId.length <= 520 &&
        !/[\/\u0000-\u001f]/.test(data.roomId)) {
        return [
            { action: 'open', title: 'Chat öffnen' },
            { action: 'read', title: 'Als gelesen markieren' }
        ];
    }
    if (data.type === 'calls' && /^[A-Za-z0-9_-]{1,128}$/.test(String(data.callId || ''))) {
        return [
            { action: 'answer', title: 'Annehmen' },
            { action: 'decline', title: 'Ablehnen' }
        ];
    }
    if (data.type === 'invitations' && /^[A-Za-z0-9_-]{1,128}$/.test(String(data.invitationId || ''))) {
        return [
            { action: 'rsvp_yes', title: 'Zusagen' },
            { action: 'rsvp_no', title: 'Absagen' }
        ];
    }
    return [];
}

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(APP_SHELL_CACHE);
        const shellAssets = new Set(['.', 'index.html', 'admin.html', 'impressum.html', 'datenschutz.html', 'manifest.json', 'portal-shell-assets.json', 'favicon.ico']);
        try {
            const response = await fetch(getScopedUrl('portal-shell-assets.json'), { cache: 'no-store' });
            if (response.ok) {
                const manifest = await response.json();
                for (const asset of Array.isArray(manifest?.assets) ? manifest.assets : []) {
                    if (typeof asset === 'string' && !asset.startsWith('/') && !asset.split('/').includes('..')) {
                        shellAssets.add(asset);
                    }
                }
            }
        } catch {
            // Existing core-shell fallbacks still permit installation if the manifest is unavailable.
        }
        await Promise.all([...shellAssets].map(path => cache.add(getScopedUrl(path))));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames
            .filter(cacheName => cacheName.startsWith('huettenportal-shell-') && cacheName !== APP_SHELL_CACHE)
            .map(cacheName => caches.delete(cacheName)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    const request = event.request;
    const requestUrl = new URL(request.url);
    if (request.method !== 'GET' || requestUrl.origin !== self.location.origin) return;

    const scopePath = new URL(self.registration.scope).pathname;
    const relativePath = requestUrl.pathname.startsWith(scopePath)
        ? requestUrl.pathname.slice(scopePath.length)
        : '';
    const isStaticAsset = relativePath.startsWith('assets/') ||
        relativePath.startsWith('favicon_io/') ||
        ['favicon.ico', 'manifest.json', 'registration-voucher.jpeg', 'portal-shell-assets.json'].includes(relativePath);
    if (request.mode !== 'navigate' && !isStaticAsset) return;

    event.respondWith((async () => {
        const cache = await caches.open(APP_SHELL_CACHE);
        const cached = await cache.match(request);
        if (request.mode !== 'navigate' && cached) return cached;
        try {
            const networkRequest = request.mode === 'navigate'
                ? new Request(request, { cache: 'no-cache' })
                : request;
            const response = await fetch(networkRequest);
            if (response.ok) await cache.put(request, response.clone());
            return response;
        } catch {
            if (cached) return cached;
            if (request.mode === 'navigate') return await cache.match(getScopedUrl('index.html')) || Response.error();
            return Response.error();
        }
    })());
});

messaging?.onBackgroundMessage(async (payload) => {
    const title = payload?.notification?.title || payload?.data?.title || "HüttenPortal";
    const body = payload?.notification?.body || payload?.data?.body || "Neue Benachrichtigung";
    const notificationData = payload?.data || {};
    const targetUrl = getScopedUrl(notificationData.url || ".");

    await self.registration.showNotification(title, {
        body,
        icon: getScopedUrl("favicon_io/android-chrome-192x192.png"),
        badge: getScopedUrl("favicon_io/favicon-32x32.png"),
        tag: notificationData.tag || "huettenportal-notification",
        actions: getNotificationActions(notificationData),
        data: { ...notificationData, url: targetUrl }
    });
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const data = event.notification?.data || {};
    const targetUrl = getNotificationActionUrl(
        data.url || getScopedUrl('.'),
        data,
        event.action || 'open'
    );
    event.waitUntil(
        clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windowClients) => {
            for (const client of windowClients) {
                if (client.url === targetUrl && "focus" in client) {
                    return client.focus();
                }
            }
            for (const client of windowClients) {
                if ("navigate" in client) {
                    const navigatedClient = await client.navigate(targetUrl);
                    if (navigatedClient) return navigatedClient.focus();
                }
                if (!("navigate" in client) && "focus" in client) return client.focus();
            }
            if (clients.openWindow) {
                return clients.openWindow(targetUrl);
            }
            return undefined;
        })
    );
});
