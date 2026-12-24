import { createMediaLifecycleService } from '../../../shared/media/media-lifecycle-service.js';

export function createGalleryMediaService({
    getCurrentUser,
    uploadImage,
    uploadMedia,
    mediaHelpers,
    mediaLifecycle: sharedMediaLifecycle,
    workerBaseUrl,
    fetchImpl = globalThis.fetch
}) {
    const mediaLifecycle = sharedMediaLifecycle || createMediaLifecycleService({
        getCurrentUser,
        workerBaseUrl,
        fetchImpl
    });
    function isPrivateImageUrl(url) {
        return mediaHelpers?.isPrivateImageUrl?.(url) === true;
    }

    function isPrivateMediaUrl(url) {
        return mediaHelpers?.isPrivateMediaUrl?.(url) === true;
    }
    function requireUser() {
        const user = getCurrentUser?.();
        if (!user) throw new Error('Du musst angemeldet sein, um private Medien zu verwenden.');
        return user;
    }


    async function upload(file, photoId, isImage, { signal } = {}) {
        requireUser();
        const uploader = isImage ? uploadImage : uploadMedia;
        if (typeof uploader !== 'function') throw new Error('Der private Medien-Upload ist nicht verfügbar.');
        const result = await uploader(file, 'album', photoId, { signal });
        const isPrivateUrl = isImage
            ? isPrivateImageUrl(result?.url)
            : isPrivateMediaUrl(result?.url);
        if (!isPrivateUrl) throw new Error('Der Worker hat keine gültige private Medienadresse zurückgegeben.');
        return { ...result, isImage };
    }

    async function deletePrivateMediaAsset(mediaUrl) {
        requireUser();
        return mediaLifecycle.deleteAsset(mediaUrl);
    }

    return { upload, deletePrivateMediaAsset };
}