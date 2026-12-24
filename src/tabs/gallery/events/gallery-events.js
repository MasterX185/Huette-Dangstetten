export function initializeGalleryEvents({
    root,
    controller,
    galleryService,
    uploadService,
    reportService,
    signal
}) {
    const form = root.querySelector('#gallery-upload-form');
    const fileInput = root.querySelector('#gallery-image-input');
    const uploadButton = root.querySelector('#gallery-upload-button');
    let destroyed = false;

    function isActive() {
        return !destroyed && !signal?.aborted;
    }

    async function onSubmit(event) {
        event.preventDefault();
        const file = fileInput?.files?.[0];
        if (!file) {
            root.querySelector('#gallery-upload-status') && (root.querySelector('#gallery-upload-status').textContent = 'Melde dich an und wähle ein Bild, Video oder eine Datei aus.');
            return;
        }
        if (uploadButton) uploadButton.disabled = true;
        const status = root.querySelector('#gallery-upload-status');
        if (status) {
            status.textContent = 'Medium wird privat hochgeladen …';
            status.dataset.type = 'info';
        }
        try {
            await uploadService.upload({
                file,
                eventName: root.querySelector('#gallery-event-input')?.value,
                caption: root.querySelector('#gallery-caption-input')?.value,
                signal
            });
            if (!isActive()) return;
            form.reset();
            root.querySelector('#gallery-upload-status').textContent = 'Medium wurde für alle angemeldeten Mitglieder veröffentlicht.';
            root.querySelector('#gallery-upload-status').dataset.type = 'success';
        } catch (error) {
            if (!isActive()) return;
            root.querySelector('#gallery-upload-status').textContent = `Upload fehlgeschlagen: ${error.message}`;
            root.querySelector('#gallery-upload-status').dataset.type = 'error';
        } finally {
            if (isActive() && uploadButton) uploadButton.disabled = false;
        }
    }

    async function onClick(event) {
        if (!(event.target instanceof Element)) return;
        const loadMore = event.target.closest('[data-gallery-load-more]');
        if (loadMore) {
            void controller.loadOlderPhotos();
            return;
        }

        const deleteButton = event.target.closest('[data-gallery-delete]');
        const reportButton = event.target.closest('[data-gallery-report]');
        if (reportButton) {
            const reason = globalThis.prompt?.('Warum möchtest du dieses Medium melden?');
            if (reason === null) return;
            reportButton.disabled = true;
            try {
                await reportService.submitReport({
                    targetType: 'gallery_photo',
                    targetId: reportButton.dataset.galleryReport,
                    reason: reason || ''
                });
                if (isActive()) {
                    const status = root.querySelector('#gallery-upload-status');
                    if (status) {
                        status.textContent = 'Medium wurde zur Prüfung gemeldet.';
                        status.dataset.type = 'success';
                    }
                }
            } catch (error) {
                if (isActive()) {
                    const status = root.querySelector('#gallery-upload-status');
                    if (status) {
                        status.textContent = `Meldung fehlgeschlagen: ${error.message}`;
                        status.dataset.type = 'error';
                    }
                }
            } finally {
                if (isActive()) reportButton.disabled = false;
            }
            return;
        }
        if (deleteButton) {
            const photo = controller.photoById(deleteButton.dataset.galleryDelete);
            if (!photo || !galleryService.canDeletePhoto(photo)) return;
            const label = photo.caption || photo.eventName || photo.mediaName || 'Highlight';
            if (!globalThis.confirm(`„${label}“ wirklich löschen?`)) return;
            deleteButton.disabled = true;
            try {
                await galleryService.deletePhoto(photo);
                if (isActive()) controller.removePhoto(photo.id);
            } catch (error) {
                if (isActive()) {
                    const status = root.querySelector('#gallery-upload-status');
                    if (status) {
                        status.textContent = `Medium konnte nicht gelöscht werden: ${error.message}`;
                        status.dataset.type = 'error';
                    }
                }
            } finally {
                if (isActive()) deleteButton.disabled = false;
            }
            return;
        }

    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        signal?.removeEventListener('abort', destroy);
        form?.removeEventListener('submit', onSubmit);
        root.removeEventListener('click', onClick);
        if (uploadButton) uploadButton.disabled = false;
    }

    if (signal?.aborted) {
        destroyed = true;
        return { destroy };
    }
    form?.addEventListener('submit', onSubmit);
    root.addEventListener('click', onClick);
    signal?.addEventListener('abort', destroy, { once: true });
    return { destroy };
}