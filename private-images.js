import { IMAGE_WORKER_BASE_URL } from './src/core/worker-config.mjs';

export { IMAGE_WORKER_BASE_URL };
export const IMAGE_UPLOAD_WORKER_URL = `${IMAGE_WORKER_BASE_URL}/upload`;

const PRIVATE_IMAGE_PATH = /^\/photo\/(?:profile|blog|chat|album|achievement|voucher|static)\/[A-Za-z0-9-]+\.(?:jpg|png|webp|gif|avif)$/;
const PRIVATE_MEDIA_PATH = /^\/media\/(?:profile|blog|chat|album|event|video|voucher|static)\/[0-9a-f-]{36}$/i;

export function isPrivateImageUrl(value, workerBaseUrl = IMAGE_WORKER_BASE_URL) {
    try {
        const url = new URL(value);
        return url.origin === new URL(workerBaseUrl).origin && PRIVATE_IMAGE_PATH.test(url.pathname);
    } catch {
        return false;
    }
}

export function isPrivateMediaUrl(value, workerBaseUrl = IMAGE_WORKER_BASE_URL) {
    try {
        const url = new URL(value);
        return url.origin === new URL(workerBaseUrl).origin && PRIVATE_MEDIA_PATH.test(url.pathname);
    } catch {
        return false;
    }
}

export function imageSourceAttribute(value, contextPath = '') {
    const escaped = String(value).replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
    if (!isPrivateImageUrl(value)) return `src="${escaped}"`;
    const escapedContext = String(contextPath).replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
    return `data-private-image="${escaped}"${contextPath ? ` data-private-image-context="${escapedContext}"` : ''}`;
}

export function mediaSourceAttribute(value, contextPath = '') {
    const escaped = String(value).replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
    if (!isPrivateMediaUrl(value)) return '';
    const escapedContext = String(contextPath).replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
    return `data-private-media="${escaped}"${contextPath ? ` data-private-media-context="${escapedContext}"` : ''}`;
}

function isVideoOrAudioElement(element) {
    return element instanceof HTMLVideoElement ||
        (typeof HTMLAudioElement !== 'undefined' && element instanceof HTMLAudioElement);
}

export function initializePrivateImageLoader(getIdToken) {
    const objectUrls = new Map();
    const loadingImages = new WeakSet();
    const loadingMedia = new WeakSet();
    const deletedMediaPaths = new Set();
    let intersectionObserver;

    function pathFor(value) {
        try {
            return new URL(value, window.location.origin).pathname;
        } catch {
            return '';
        }
    }

    function releaseImages(node) {
        if (node instanceof HTMLImageElement) releaseImage(node);
        node.querySelectorAll?.('img[data-private-image-object-url]').forEach(releaseImage);
    }

    function releaseImage(image) {
        const objectUrl = objectUrls.get(image);
        if (!objectUrl) return;
        URL.revokeObjectURL(objectUrl);
        objectUrls.delete(image);
        delete image.dataset.privateImageObjectUrl;
    }

    async function loadImage(image) {
        if (loadingImages.has(image) || !image.isConnected) return;
        loadingImages.add(image);
        try {
            const token = await getIdToken();
            const imageUrl = new URL(image.dataset.privateImage);
            if (image.dataset.privateImageContext) imageUrl.searchParams.set('contextPath', image.dataset.privateImageContext);
            const response = await fetch(imageUrl, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!response.ok) throw new Error(`Bild konnte nicht geladen werden (HTTP ${response.status}).`);
            if (deletedMediaPaths.has(imageUrl.pathname)) return;
            const objectUrl = URL.createObjectURL(await response.blob());
            if (!image.isConnected || deletedMediaPaths.has(imageUrl.pathname)) {
                URL.revokeObjectURL(objectUrl);
                return;
            }
            releaseImage(image);
            objectUrls.set(image, objectUrl);
            image.dataset.privateImageObjectUrl = objectUrl;
            image.src = objectUrl;
            const link = image.closest('a[data-private-image-link]');
            if (link) {
                link.href = objectUrl;
                link.removeAttribute('data-private-image-link');
            }
        } catch (error) {
            image.alt ||= 'Privates Bild konnte nicht geladen werden';
            image.dataset.privateImageError = 'true';
            console.error('Privates Bild konnte nicht geladen werden:', error);
        }
    }

    async function getSignedMediaUrl(mediaUrl, contextPath = '') {
        const token = await getIdToken();
        const response = await fetch(`${IMAGE_WORKER_BASE_URL}/media-url`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                path: new URL(mediaUrl).pathname,
                ...(contextPath ? { contextPath } : {})
            })
        });
        const result = await response.json();
        if (!response.ok || !isPrivateMediaUrl(result?.url)) {
            throw new Error(result?.error || 'Private Datei konnte nicht freigegeben werden.');
        }
        return result.url;
    }

    async function loadMedia(element) {
        if (loadingMedia.has(element) || !element.isConnected) return;
        const mediaUrl = element.dataset.privateMedia || element.dataset.privateMediaLink;
        if (!isPrivateMediaUrl(mediaUrl)) {
            element.dataset.privateMediaError = 'true';
            return;
        }
        if (deletedMediaPaths.has(pathFor(mediaUrl))) return;
        loadingMedia.add(element);
        try {
            const signedUrl = await getSignedMediaUrl(mediaUrl, element.dataset.privateMediaContext || '');
            if (!element.isConnected || deletedMediaPaths.has(pathFor(mediaUrl))) return;
            if (isVideoOrAudioElement(element)) {
                element.src = signedUrl;
                element.load();
            } else if (element instanceof HTMLImageElement) {
                element.src = signedUrl;
            } else {
                element.href = signedUrl;
                element.removeAttribute('aria-disabled');
            }
        } catch (error) {
            element.dataset.privateMediaError = 'true';
            loadingMedia.delete(element);
            if (element instanceof HTMLAnchorElement) {
                element.removeAttribute('aria-disabled');
                element.title = error.message;
            }
            console.error('Private Datei konnte nicht geladen werden:', error);
        }
    }

    function prepareMediaLink(link) {
        if (link.dataset.privateMediaClickBound) return;
        link.dataset.privateMediaClickBound = 'true';
        link.addEventListener('click', event => {
            if (link.getAttribute('aria-disabled') === 'true') {
                event.preventDefault();
                return;
            }
            try {
                const expires = Number(new URL(link.href).searchParams.get('expires'));
                if (!expires || expires <= Math.floor(Date.now() / 1000) + 10) {
                    event.preventDefault();
                    link.setAttribute('aria-disabled', 'true');
                    loadingMedia.delete(link);
                    void loadMedia(link);
                }
            } catch {
                event.preventDefault();
            }
        });
    }

    function observeImage(image) {
        if (!isPrivateImageUrl(image.dataset.privateImage)) {
            image.alt ||= 'Ungültige private Bildadresse';
            return;
        }
        if (intersectionObserver) intersectionObserver.observe(image);
        else void loadImage(image);
    }

    function observeMedia(element) {
        if (!isPrivateMediaUrl(element.dataset.privateMedia)) {
            element.dataset.privateMediaError = 'true';
            return;
        }
        if (intersectionObserver) intersectionObserver.observe(element);
        else void loadMedia(element);
    }

    function observeNode(node) {
        if (!(node instanceof Element)) return;
        if (node.matches('img[data-private-image]')) observeImage(node);
        node.querySelectorAll('img[data-private-image]').forEach(observeImage);
        if (node.matches('img[data-private-media]')) observeMedia(node);
        node.querySelectorAll('img[data-private-media]').forEach(observeMedia);
        if (node.matches('video[data-private-media]')) observeMedia(node);
        node.querySelectorAll('video[data-private-media]').forEach(observeMedia);
        if (node.matches('audio[data-private-media]')) observeMedia(node);
        node.querySelectorAll('audio[data-private-media]').forEach(observeMedia);
        if (node.matches('a[data-private-media-link]')) {
            prepareMediaLink(node);
            void loadMedia(node);
        }
        node.querySelectorAll('a[data-private-media-link]').forEach(link => {
            prepareMediaLink(link);
            void loadMedia(link);
        });
    }

    function invalidateDeletedMedia(event) {
        const assetPath = event.detail?.assetPath;
        if (typeof assetPath !== 'string' || !assetPath.startsWith('/')) return;
        deletedMediaPaths.add(assetPath);
        document.querySelectorAll('[data-private-image], [data-private-media], [data-private-media-link]').forEach(element => {
            const source = element.dataset.privateImage || element.dataset.privateMedia || element.dataset.privateMediaLink;
            if (pathFor(source) !== assetPath) return;
            intersectionObserver?.unobserve(element);
            loadingMedia.delete(element);
            if (element instanceof HTMLImageElement) {
                releaseImage(element);
                element.removeAttribute('src');
                element.dataset.privateImageError = 'true';
                const link = element.closest('a[data-private-image-link]');
                if (link) {
                    link.removeAttribute('href');
                    link.removeAttribute('data-private-image-link');
                }
            } else if (isVideoOrAudioElement(element)) {
                element.pause();
                element.removeAttribute('src');
                element.load();
                element.dataset.privateMediaError = 'true';
            } else if (element instanceof HTMLAnchorElement) {
                element.removeAttribute('href');
                element.setAttribute('aria-disabled', 'true');
                element.dataset.privateMediaError = 'true';
            }
        });
    }

    if ('IntersectionObserver' in window) {
        intersectionObserver = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                intersectionObserver.unobserve(entry.target);
                if (entry.target instanceof HTMLImageElement && entry.target.dataset.privateImage) void loadImage(entry.target);
                else void loadMedia(entry.target);
            });
        }, { rootMargin: '250px' });
    }

    const mutationObserver = new MutationObserver(records => {
        records.forEach(record => {
            record.addedNodes.forEach(observeNode);
            record.removedNodes.forEach(releaseImages);
        });
    });
    mutationObserver.observe(document.body, { childList: true, subtree: true });
    observeNode(document.body);
    window.addEventListener('huettenportal:media-deleted', invalidateDeletedMedia);

    window.addEventListener('beforeunload', () => {
        mutationObserver.disconnect();
        intersectionObserver?.disconnect();
        window.removeEventListener?.('huettenportal:media-deleted', invalidateDeletedMedia);
        objectUrls.forEach(objectUrl => URL.revokeObjectURL(objectUrl));
        objectUrls.clear();
    }, { once: true });
}
