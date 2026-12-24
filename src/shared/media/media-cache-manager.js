import { invalidateCachedMediaReferences } from '../../../offline-data-cache.mjs';

function getPath(value) {
    try {
        return new URL(value, globalThis.location?.origin).pathname;
    } catch {
        return '';
    }
}

export function createMediaCacheManager({
    cacheStorage = globalThis.caches,
    eventTarget = globalThis.window,
    getCurrentUser = () => null
} = {}) {
    async function invalidate(assetPath) {
        if (typeof assetPath !== 'string' || !assetPath.startsWith('/')) return;

        await invalidateCachedMediaReferences(getCurrentUser()?.uid, assetPath);

        if (eventTarget?.dispatchEvent && typeof globalThis.CustomEvent === 'function') {
            try {
                eventTarget.dispatchEvent(new CustomEvent('huettenportal:media-deleted', {
                    detail: { assetPath }
                }));
            } catch (error) {
                console.warn('Lokale Medienressourcen konnten nicht vollständig invalidiert werden:', error);
            }
        }

        if (!cacheStorage?.keys || !cacheStorage?.open) return;
        try {
            const cacheNames = await cacheStorage.keys();
            await Promise.all(cacheNames.map(async cacheName => {
                const cache = await cacheStorage.open(cacheName);
                const requests = await cache.keys();
                await Promise.all(requests
                    .filter(request => getPath(request.url) === assetPath)
                    .map(request => cache.delete(request)));
            }));
        } catch (error) {
            console.warn('Zwischengespeicherte Medien konnten nicht vollständig entfernt werden:', error);
        }
    }

    return { invalidate };
}