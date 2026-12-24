export function createGalleryUploadService({
    repository,
    mediaService,
    getCurrentUser,
    getProfile,
    isSupportedImageFile = () => false,
    isSupportedVideoFile = () => false,
    createId = () => globalThis.crypto.randomUUID()
}) {
    async function upload({ file, eventName = '', caption = '', signal }) {
        const user = getCurrentUser?.();
        if (!user) throw new Error('Bitte melde dich an und wähle ein Medium aus.');
        if (!file) throw new Error('Bitte wähle ein Bild, Video oder eine Datei aus.');

        const isImage = isSupportedImageFile(file);
        const isVideo = isSupportedVideoFile(file);
        const maxSize = isImage ? 10 : isVideo ? 50 : 25;
        if (file.size > maxSize * 1024 * 1024) {
            throw new Error(`Dieses Medium darf höchstens ${maxSize} MB groß sein.`);
        }

        const photoId = createId();
        const profile = getProfile?.();
        await repository.createPendingPhoto(photoId, {
            caption: String(caption || '').trim().slice(0, 300),
            eventName: String(eventName || '').trim().slice(0, 120),
            uploadedBy: user.uid,
            uploadedByName: profile?.name || user.displayName || user.email || 'Mitglied',
            uploadStatus: 'pending',
            createdAt: repository.serverTimestamp()
        });

        let uploadedUrl = '';
        try {
            const result = await mediaService.upload(file, photoId, isImage, { signal });
            uploadedUrl = result.url;
            if (isImage) {
                await repository.markPhotoReady(photoId, {
                    imageUrl: result.url,
                    uploadStatus: 'ready'
                });
            } else {
                await repository.markPhotoReady(photoId, {
                    mediaUrl: result.url,
                    mediaName: result.name,
                    mediaType: result.mediaType,
                    uploadStatus: 'ready'
                });
            }
            return { photoId, media: result };
        } catch (error) {
            if (uploadedUrl) {
                try {
                    await mediaService.deletePrivateMediaAsset(uploadedUrl);
                } catch (cleanupError) {
                    const failure = new Error(
                        `Albumeintrag konnte nicht abgeschlossen werden. Die private Datei muss noch bereinigt werden: ${cleanupError.message}`,
                        { cause: error }
                    );
                    failure.cleanupError = cleanupError;
                    failure.photoId = photoId;
                    throw failure;
                }
            }
            try {
                await repository.deletePendingPhoto(photoId);
            } catch (cleanupError) {
                error.pendingCleanupError = cleanupError;
            }
            throw error;
        }
    }

    return { upload };
}