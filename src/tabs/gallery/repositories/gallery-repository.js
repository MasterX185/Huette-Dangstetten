export const GALLERY_PAGE_SIZE = 30;

export function createGalleryRepository({ db, firestore }) {
    const {
        collection,
        deleteDoc,
        doc,
        getDocs,
        limit,
        onSnapshot,
        orderBy,
        query,
        serverTimestamp,
        setDoc,
        startAfter,
        updateDoc
    } = firestore;

    function photosCollection() {
        return collection(db, 'galleryPhotos');
    }

    function latestPhotosQuery() {
        return query(photosCollection(), orderBy('createdAt', 'desc'), limit(GALLERY_PAGE_SIZE));
    }

    return {
        subscribePhotos(next, error) {
            return onSnapshot(latestPhotosQuery(), next, error);
        },
        loadOlderPhotos(cursor) {
            if (!cursor) throw new TypeError('Ein Galerie-Cursor ist erforderlich.');
            return getDocs(query(
                photosCollection(),
                orderBy('createdAt', 'desc'),
                startAfter(cursor),
                limit(GALLERY_PAGE_SIZE)
            ));
        },
        createPendingPhoto(photoId, photo) {
            return setDoc(doc(db, 'galleryPhotos', photoId), photo);
        },
        markPhotoReady(photoId, metadata) {
            return updateDoc(doc(db, 'galleryPhotos', photoId), metadata);
        },
        deletePendingPhoto(photoId) {
            return deleteDoc(doc(db, 'galleryPhotos', photoId));
        },
        deletePhoto(photoId) {
            return deleteDoc(doc(db, 'galleryPhotos', photoId));
        },
        serverTimestamp
    };
}