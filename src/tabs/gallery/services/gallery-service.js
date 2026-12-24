export function createGalleryService({
    repository,
    mediaService,
    getCurrentUser,
    getProfile,
    mediaHelpers
}) {
    function canDeletePhoto(photo) {
        const user = getCurrentUser?.();
        return Boolean(user && photo && (
            getProfile?.()?.role === 'admin' || photo.uploadedBy === user.uid
        ));
    }

    function getPhotoMediaUrl(photo) {
        return [photo?.imageUrl, photo?.mediaUrl].find(url =>
            mediaHelpers.isPrivateImageUrl(url) || mediaHelpers.isPrivateMediaUrl(url)
        ) || '';
    }

    async function deletePhoto(photo) {
        if (!photo || !canDeletePhoto(photo)) {
            throw new Error('Du bist nicht berechtigt, dieses Medium zu löschen.');
        }
        const mediaUrl = getPhotoMediaUrl(photo);
        if (!mediaUrl) throw new Error('Das private Medium ist ungültig oder nicht verfügbar.');
        await mediaService.deletePrivateMediaAsset(mediaUrl);
        await repository.deletePhoto(photo.id);
    }

    return { canDeletePhoto, deletePhoto };
}