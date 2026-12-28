import { createMediaCacheManager } from './media-cache-manager.js';
import {
    DEFAULT_MEDIA_WORKER_URL,
    getCanonicalMediaIdentity,
    isPrivateImageUrl,
    isPrivateMediaUrl
} from './private-media-identity.js';
import { getPendingMutations } from '../../../offline-data-cache.mjs';

export function createMediaLifecycleService({
    getCurrentUser,
    workerBaseUrl = DEFAULT_MEDIA_WORKER_URL,
    fetchImpl = globalThis.fetch,
    cacheManager
}) {
    let draining = false;
    const resolvedCacheManager = cacheManager || createMediaCacheManager({ getCurrentUser });

    function requireUser() {
        const user = getCurrentUser?.();
        if (!user) throw new Error('Bitte melde dich erneut an, um private Medien zu verwalten.');
        return user;
    }

    function queueKey(uid) {
        return `huettenportal:media-deletion:${uid}`;
    }

    function deferredCleanupKey(uid) {
        return `huettenportal:media-deletion-after-write:${uid}`;
    }

    function readQueue(uid) {
        try {
            const value = JSON.parse(globalThis.localStorage?.getItem(queueKey(uid)) || '[]');
            return Array.isArray(value) ? value.filter(item =>
                typeof item?.path === 'string' && item.path.startsWith('/') &&
                ['global', 'orphan'].includes(item.scope) &&
                getCanonicalMediaIdentity(`${workerBaseUrl}${item.path}`, workerBaseUrl)?.path === item.path
            ) : [];
        } catch {
            return [];
        }
    }

    function writeQueue(uid, queue) {
        try {
            globalThis.localStorage?.setItem(queueKey(uid), JSON.stringify(queue));
        } catch (error) {
            console.warn('Medienlöschauftrag konnte nicht lokal gespeichert werden:', error);
        }
    }

    function readDeferredCleanups(uid) {
        try {
            const value = JSON.parse(globalThis.localStorage?.getItem(deferredCleanupKey(uid)) || '[]');
            return Array.isArray(value) ? value.filter(item =>
                typeof item?.requestId === 'string' && typeof item?.path === 'string' && item.path.startsWith('/') &&
                getCanonicalMediaIdentity(`${workerBaseUrl}${item.path}`, workerBaseUrl)?.path === item.path
            ) : [];
        } catch {
            return [];
        }
    }

    function writeDeferredCleanups(uid, cleanups) {
        try {
            globalThis.localStorage?.setItem(deferredCleanupKey(uid), JSON.stringify(cleanups));
        } catch (error) {
            console.warn('Vorgemerkte Medienbereinigung konnte nicht lokal gespeichert werden:', error);
        }
    }

    function enqueue(uid, path, scope) {
        const queue = readQueue(uid);
        if (!queue.some(item => item.path === path && item.scope === scope)) {
            queue.push({ path, scope, queuedAt: Date.now() });
            writeQueue(uid, queue);
        }
    }

    function dequeue(uid, path, scope) {
        writeQueue(uid, readQueue(uid).filter(item => item.path !== path || item.scope !== scope));
    }

    async function sendDeletion(identity, scope, user, signal, shouldQueue = true) {
        let response;
        try {
            const token = await user.getIdToken();
            response = await fetchImpl(`${workerBaseUrl.replace(/\/$/, '')}${identity.path}?scope=${scope}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${token}` },
                ...(signal ? { signal } : {})
            });
        } catch (error) {
            if (shouldQueue && error?.name !== 'AbortError') enqueue(user.uid, identity.path, scope);
            throw error;
        }
        let result;
        try {
            result = await response.json();
        } catch {
            result = null;
        }
        if (!response.ok || (result?.deleted !== true && result?.retained !== true)) {
            if (shouldQueue && response.status >= 500) {
                enqueue(user.uid, identity.path, scope);
                if (scope === 'global') await resolvedCacheManager.invalidate(identity.path);
            }
            throw new Error(result?.error || 'Private Datei konnte nicht sicher gelöscht werden.');
        }
        dequeue(user.uid, identity.path, scope);
        if (result.deleted === true && !result.retained) await resolvedCacheManager.invalidate(identity.path);
        return { ...result, identity };
    }

    async function deferOrphanCleanup(uid, requestId, mediaUrls) {
        const user = requireUser();
        if (user.uid !== uid || typeof requestId !== 'string' || !requestId) {
            throw new Error('Die Medienbereinigung gehört nicht zur aktuellen Anmeldung.');
        }
        const queue = readDeferredCleanups(uid);
        for (const mediaUrl of mediaUrls || []) {
            const identity = getCanonicalMediaIdentity(mediaUrl, workerBaseUrl);
            if (!identity || queue.some(item => item.requestId === requestId && item.path === identity.path)) continue;
            queue.push({ requestId, path: identity.path, queuedAt: Date.now() });
        }
        writeDeferredCleanups(uid, queue);
    }

    async function flushDeferredOrphanCleanups(requestId = null) {
        const user = getCurrentUser?.();
        if (!user?.uid) return;
        const deferred = readDeferredCleanups(user.uid);
        if (!deferred.length) return;
        const pending = await getPendingMutations(user.uid).catch(() => []);
        const pendingRequestIds = new Set(pending.map(item => item.requestId));
        const remaining = [];
        for (const item of deferred) {
            if ((requestId && item.requestId !== requestId) || pendingRequestIds.has(item.requestId)) {
                remaining.push(item);
                continue;
            }
            if (getCurrentUser?.()?.uid !== user.uid) return;
            try {
                await sendDeletion({ path: item.path }, 'orphan', user, undefined);
            } catch (error) {
                const persistedForRetry = readQueue(user.uid).some(queued => queued.path === item.path && queued.scope === 'orphan');
                if (!persistedForRetry) remaining.push(item);
                console.warn('Vorgemerkte Chat-Medienbereinigung bleibt bestehen:', item.path, error);
            }
        }
        writeDeferredCleanups(user.uid, remaining);
    }

    async function requestDeletion(mediaUrl, scope, { signal } = {}) {
        const identity = getCanonicalMediaIdentity(mediaUrl, workerBaseUrl);
        if (!identity) throw new Error('Das private Medium ist ungültig.');
        const user = requireUser();
        return sendDeletion(identity, scope, user, signal);
    }

    async function flushPendingDeletions() {
        if (draining) return;
        const user = getCurrentUser?.();
        if (!user?.uid) return;
        draining = true;
        try {
            const queue = readQueue(user.uid);
            for (const item of queue) {
                if (getCurrentUser?.()?.uid !== user.uid) return;
                try {
                    await sendDeletion({ path: item.path }, item.scope, user, undefined);
                } catch (error) {
                    console.warn('Gespeicherte Medienlöschung bleibt zur Wiederholung vorgemerkt:', item.path, error);
                }
            }
        } finally {
            draining = false;
        }
    }

    globalThis.window?.addEventListener('online', () => {
        void flushPendingDeletions();
        void flushDeferredOrphanCleanups();
    });
    globalThis.addEventListener?.('portal:write-synced', event => {
        if (event.detail?.uid === getCurrentUser?.()?.uid) {
            void flushDeferredOrphanCleanups(event.detail.requestId);
        }
    });
    void flushPendingDeletions();
    void flushDeferredOrphanCleanups();

    function registerUploadedMedia(result) {
        const url = result?.url;
        if (!isPrivateImageUrl(url, workerBaseUrl) && !isPrivateMediaUrl(url, workerBaseUrl)) {
            throw new Error('Der Medien-Worker hat keine gültige private Asset-Adresse zurückgegeben.');
        }
        return { ...result, identity: getCanonicalMediaIdentity(url, workerBaseUrl) };
    }

    async function replaceReference(previousUrl, nextUrl, updateReference) {
        if (typeof updateReference !== 'function') throw new TypeError('Ein Medienreferenz-Update ist erforderlich.');
        await updateReference(nextUrl || null);
        const previousIdentity = getCanonicalMediaIdentity(previousUrl, workerBaseUrl);
        const nextIdentity = getCanonicalMediaIdentity(nextUrl, workerBaseUrl);
        if (!previousIdentity || previousIdentity.key === nextIdentity?.key) {
            return { updated: true, cleanupError: null, deletion: null };
        }
        try {
            const deletion = await requestDeletion(previousIdentity.url, 'global');
            return { updated: true, cleanupError: null, deletion };
        } catch (cleanupError) {
            return { updated: true, cleanupError, deletion: null };
        }
    }

    return {
        deferOrphanCleanup,
        flushDeferredOrphanCleanups,
        deleteAsset(mediaUrl, options) {
            return requestDeletion(mediaUrl, 'global', options);
        },
        deleteIfUnreferenced(mediaUrl, options) {
            return requestDeletion(mediaUrl, 'orphan', options);
        },
        flushPendingDeletions,
        replaceReference,
        registerUploadedMedia
    };
}