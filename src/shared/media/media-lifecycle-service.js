import { createMediaCacheManager } from './media-cache-manager.js';
import {
    DEFAULT_MEDIA_WORKER_URL,
    getCanonicalMediaIdentity,
    isPrivateImageUrl,
    isPrivateMediaUrl
} from './private-media-identity.js';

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
        if (!response.ok || result?.deleted !== true) {
            if (shouldQueue && response.status >= 500) {
                enqueue(user.uid, identity.path, scope);
                if (scope === 'global') await resolvedCacheManager.invalidate(identity.path);
            }
            throw new Error(result?.error || 'Private Datei konnte nicht sicher gelöscht werden.');
        }
        dequeue(user.uid, identity.path, scope);
        if (!result.retained) await resolvedCacheManager.invalidate(identity.path);
        return { ...result, identity };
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

    globalThis.window?.addEventListener('online', flushPendingDeletions);
    void flushPendingDeletions();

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