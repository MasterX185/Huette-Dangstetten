import { GALLERY_PAGE_SIZE } from './repositories/gallery-repository.js';

function photoDate(photo) {
    const value = photo?.createdAt;
    if (value instanceof Date) return value.getTime();
    if (typeof value?.toDate === 'function') {
        const date = value.toDate();
        return date instanceof Date && !Number.isNaN(date.getTime()) ? date.getTime() : 0;
    }
    return typeof value?.seconds === 'number' ? value.seconds * 1000 : 0;
}

function snapshotPhotos(snapshot) {
    return (snapshot?.docs || [])
        .map(document => ({ id: document.id, ...document.data() }))
        .filter(photo => photo.uploadStatus === 'ready');
}

export function createGalleryController({ repository, view, signal, pageSize = GALLERY_PAGE_SIZE }) {
    let latestPhotos = [];
    let olderPhotos = [];
    let pageCursor = null;
    let hasMore = false;
    let isLoadingOlder = false;
    let hasLoadedOlderPages = false;
    let hasReceivedInitialSnapshot = false;
    let latestQueryFailed = false;
    let unsubscribe = null;
    let started = false;
    let destroyed = false;

    function photos() {
        const unique = new Map([...olderPhotos, ...latestPhotos].map(photo => [photo.id, photo]));
        return [...unique.values()].sort((first, second) => photoDate(second) - photoDate(first));
    }

    function render() {
        if (destroyed || signal?.aborted) return;
        view.renderPhotos(photos(), { hasMore, isLoadingOlder });
    }

    function onLatestPhotos(snapshot) {
        if (destroyed || signal?.aborted) return;
        latestPhotos = snapshotPhotos(snapshot);
        if (!hasLoadedOlderPages) {
            const docs = snapshot?.docs || [];
            pageCursor = docs.at(-1) || null;
            hasMore = docs.length === pageSize;
        }
        if (!hasReceivedInitialSnapshot || latestQueryFailed) view.setStatus('', 'info');
        hasReceivedInitialSnapshot = true;
        latestQueryFailed = false;
        render();
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        signal?.removeEventListener('abort', destroy);
        unsubscribe?.();
        unsubscribe = null;
        latestPhotos = [];
        olderPhotos = [];
        pageCursor = null;
        hasMore = false;
    }

    function start() {
        if (started || destroyed) return;
        started = true;
        if (signal?.aborted) {
            destroy();
            return;
        }
        signal?.addEventListener('abort', destroy, { once: true });
        view.setStatus('Medien werden geladen …', 'info');
        try {
            unsubscribe = repository.subscribePhotos(onLatestPhotos, error => {
                if (destroyed || signal?.aborted) return;
                latestQueryFailed = true;
                const message = `Fotoalbum konnte nicht geladen werden: ${error.message}`;
                view.setListError(message);
                view.setStatus(message, 'error');
                console.error('Fotoalbum konnte nicht geladen werden:', error);
            });
        } catch (error) {
            latestQueryFailed = true;
            const message = `Fotoalbum konnte nicht geladen werden: ${error.message}`;
            view.setListError(message);
            view.setStatus(message, 'error');
        }
    }

    async function loadOlderPhotos() {
        if (destroyed || signal?.aborted || !pageCursor || !hasMore || isLoadingOlder) return;
        isLoadingOlder = true;
        render();
        try {
            const snapshot = await repository.loadOlderPhotos(pageCursor);
            if (destroyed || signal?.aborted) return;
            const existingIds = new Set([...latestPhotos, ...olderPhotos].map(photo => photo.id));
            olderPhotos = [
                ...olderPhotos,
                ...snapshotPhotos(snapshot).filter(photo => !existingIds.has(photo.id))
            ];
            const docs = snapshot?.docs || [];
            pageCursor = docs.at(-1) || pageCursor;
            hasMore = docs.length === pageSize;
            hasLoadedOlderPages = true;
        } catch (error) {
            if (!destroyed && !signal?.aborted) {
                view.setStatus(`Ältere Medien konnten nicht geladen werden: ${error.message}`, 'error');
                console.error('Ältere Medien konnten nicht geladen werden:', error);
            }
        } finally {
            if (!destroyed && !signal?.aborted) {
                isLoadingOlder = false;
                render();
            }
        }
    }

    function removePhoto(photoId) {
        latestPhotos = latestPhotos.filter(photo => photo.id !== photoId);
        olderPhotos = olderPhotos.filter(photo => photo.id !== photoId);
        render();
    }

    return {
        start,
        destroy,
        loadOlderPhotos,
        removePhoto,
        photos,
        photoById: photoId => photos().find(photo => photo.id === photoId) || null
    };
}