import { escapeHtml } from '../../../shared/utilities/markdown-renderer.js';

function toDate(value) {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (typeof value?.toDate === 'function') {
        const date = value.toDate();
        return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
    }
    if (typeof value?.seconds === 'number') {
        const date = new Date(value.seconds * 1000);
        return Number.isNaN(date.getTime()) ? null : date;
    }
    return null;
}

function photoSignature(photo) {
    const createdAt = photo.createdAt?.toJSON?.() || photo.createdAt?.seconds || photo.createdAt || '';
    return JSON.stringify([
        photo.caption, photo.eventName, photo.uploadedBy, photo.uploadedByName,
        photo.imageUrl, photo.mediaUrl, photo.mediaName, photo.mediaType, createdAt
    ]);
}

function renderMedia(photo, mediaHelpers) {
    if (mediaHelpers?.isPrivateImageUrl?.(photo.imageUrl)) {
        const alt = escapeHtml(photo.caption || 'Foto aus dem HüttenPortal');
        return `<img class="gallery-photo-image" ${mediaHelpers.imageSourceAttribute(photo.imageUrl)} alt="${alt}" loading="lazy" decoding="async" fetchpriority="low">`;
    }

    if (!mediaHelpers?.isPrivateMediaUrl?.(photo.mediaUrl)) return '';
    const className = String(photo.mediaType || '').startsWith('video/')
        ? 'gallery-photo-video'
        : 'gallery-file-link';
    return mediaHelpers.renderPrivateMediaAttachment?.(
        photo.mediaUrl,
        photo.mediaName,
        photo.mediaType,
        className
    ) || '';
}

export function renderGalleryPhotoMarkup(photo, { mediaHelpers, canDeletePhoto = () => false, canReportContent = () => false } = {}) {
    const uploadedAt = toDate(photo.createdAt);
    const eventName = escapeHtml(photo.eventName || 'Highlight');
    const uploader = escapeHtml(photo.uploadedByName || 'Mitglied');
    const caption = escapeHtml(photo.caption || 'Ohne Bildunterschrift');
    const content = renderMedia(photo, mediaHelpers) || '<p class="gallery-file-link">Medium nicht verfügbar.</p>';
    const dateLabel = uploadedAt ? ` · ${uploadedAt.toLocaleDateString('de-DE')}` : '';
    const deleteButton = canDeletePhoto(photo)
        ? `<button type="button" class="btn-secondary gallery-delete-button" data-gallery-delete="${escapeHtml(photo.id)}">Medium löschen</button>`
        : '';
    const reportButton = canReportContent(photo)
        ? `<button type="button" class="btn-secondary gallery-report-button" data-gallery-report="${escapeHtml(photo.id)}">Melden</button>`
        : '';

    return `<article class="gallery-photo-card" data-gallery-photo-id="${escapeHtml(photo.id)}">
        ${content}
        <div class="gallery-photo-details">
            <strong>${caption}</strong>
            <small>${eventName} · ${uploader}${dateLabel ? ` · ${escapeHtml(dateLabel.slice(3))}` : ''}</small>
            ${reportButton}
            ${deleteButton}
        </div>
    </article>`;
}

function createCard(photo, options) {
    const template = document.createElement('template');
    template.innerHTML = renderGalleryPhotoMarkup(photo, options);
    const card = template.content.firstElementChild;
    card.dataset.galleryPhotoSignature = photoSignature(photo);
    return card;
}

export function releaseGalleryResources(container) {
    if (!container) return;
    const videos = [
        ...(container.matches?.('video') ? [container] : []),
        ...(container.querySelectorAll?.('video') || [])
    ];
    videos.forEach(video => {
        try {
            video.pause();
            video.removeAttribute('src');
            video.querySelectorAll?.('source').forEach(source => source.removeAttribute('src'));
            video.load();
        } catch {
            // A detached or unsupported media element has nothing else to release.
        }
    });
}

export function createGalleryView({ root, mediaHelpers, canDeletePhoto, canReportContent }) {
    const list = root.querySelector('#gallery-photo-list');
    const status = root.querySelector('#gallery-upload-status');

    function cards() {
        return Array.from(list?.querySelectorAll('[data-gallery-photo-id]') || []);
    }

    function removeCard(card) {
        releaseGalleryResources(card);
        card.remove();
    }

    function clearList() {
        if (!list) return;
        releaseGalleryResources(list);
        list.replaceChildren();
    }

    function renderPhotos(photos, { hasMore, isLoadingOlder }) {
        if (!list) return;
        const visiblePhotos = photos.filter(photo => photo.uploadStatus === 'ready');
        const desiredIds = new Set(visiblePhotos.map(photo => photo.id));
        const currentCards = new Map(cards().map(card => [card.dataset.galleryPhotoId, card]));

        currentCards.forEach((card, photoId) => {
            if (desiredIds.has(photoId)) return;
            removeCard(card);
            currentCards.delete(photoId);
        });

        list.querySelector('[data-gallery-empty], [data-gallery-list-error], .gallery-empty-state')?.remove();

        visiblePhotos.forEach(photo => {
            const existing = currentCards.get(photo.id);
            const signature = photoSignature(photo);
            if (existing?.dataset.galleryPhotoSignature === signature) return;
            const replacement = createCard(photo, { mediaHelpers, canDeletePhoto, canReportContent });
            if (existing) {
                removeCard(existing);
                currentCards.delete(photo.id);
            }
            currentCards.set(photo.id, replacement);
        });

        if (visiblePhotos.length) {
            visiblePhotos.forEach((photo, index) => {
                const card = currentCards.get(photo.id);
                const currentOrder = cards();
                const currentAtIndex = currentOrder[index];
                if (card !== currentAtIndex) {
                    const loadMore = list.querySelector('[data-gallery-load-more]');
                    list.insertBefore(card, currentAtIndex || loadMore || null);
                }
            });
        } else {
            const empty = document.createElement('p');
            empty.className = 'gallery-empty-state';
            empty.dataset.galleryEmpty = 'true';
            empty.setAttribute('role', 'status');
            empty.textContent = 'Noch keine Medien. Teile das erste Fest-Highlight!';
            const loadMore = list.querySelector('[data-gallery-load-more]');
            list.insertBefore(empty, loadMore || null);
        }

        let loadMoreButton = list.querySelector('[data-gallery-load-more]');
        if (hasMore || isLoadingOlder) {
            if (!loadMoreButton) {
                loadMoreButton = document.createElement('button');
                loadMoreButton.type = 'button';
                loadMoreButton.className = 'btn-secondary gallery-load-more-button';
                loadMoreButton.dataset.galleryLoadMore = 'true';
            }
            loadMoreButton.disabled = isLoadingOlder;
            loadMoreButton.textContent = isLoadingOlder ? 'Ältere Medien werden geladen …' : 'Ältere Medien laden';
            list.appendChild(loadMoreButton);
        } else {
            loadMoreButton?.remove();
        }
    }

    function setListError(message) {
        if (!list) return;
        clearList();
        const error = document.createElement('p');
        error.className = 'gallery-empty-state';
        error.dataset.galleryListError = 'true';
        error.setAttribute('role', 'alert');
        error.textContent = message;
        list.appendChild(error);
    }

    function destroy() {
        clearList();
        const fileInput = root.querySelector('#gallery-image-input');
        if (fileInput) fileInput.value = '';
        if (list) {
            const placeholder = document.createElement('p');
            placeholder.className = 'gallery-empty-state';
            placeholder.setAttribute('role', 'status');
            placeholder.textContent = 'Medien werden geladen …';
            list.appendChild(placeholder);
        }
    }

    return {
        renderPhotos,
        setListError,
        setStatus(message, type = 'info') {
            if (!status) return;
            status.textContent = message;
            status.dataset.type = type;
        },
        destroy
    };
}