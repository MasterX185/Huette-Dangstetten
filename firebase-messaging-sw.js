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
        return targetUrl.origin === scopeUrl.origin && targetUrl.pathname.startsWith(scopeUrl.pathname)
            ? targetUrl.href
            : scopeUrl.href;
    } catch {
        return self.registration.scope;
    }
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

messaging?.onBackgroundMessage((payload) => {
    const title = payload?.notification?.title || payload?.data?.title || "HüttenPortal";
    const body = payload?.notification?.body || payload?.data?.body || "Neue Benachrichtigung";
    const targetUrl = getScopedUrl(payload?.data?.url || ".");

    self.registration.showNotification(title, {
        body,
        icon: getScopedUrl("favicon_io/android-chrome-192x192.png"),
        badge: getScopedUrl("favicon_io/favicon-32x32.png"),
        tag: payload?.data?.tag || "huettenportal-notification",
        data: { url: targetUrl }
    });
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const targetUrl = event.notification?.data?.url || "/";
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
                    return navigatedClient?.focus();
                }
                if ("focus" in client) return client.focus();
            }
            if (clients.openWindow) {
                return clients.openWindow(targetUrl);
            }
            return undefined;
        })
    );
});
