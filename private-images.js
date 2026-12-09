export const IMAGE_WORKER_BASE_URL = 'https://huettenportal-image-worker.j-s-schulze.workers.dev';
export const IMAGE_UPLOAD_WORKER_URL = `${IMAGE_WORKER_BASE_URL}/upload`;

const PRIVATE_IMAGE_PATH = /^\/photo\/(?:profile|blog|chat|album|achievement)\/[A-Za-z0-9-]+\.(?:jpg|png|webp|gif|avif)$/;

export function isPrivateImageUrl(value) {
    try {
        const url = new URL(value);
        return url.origin === IMAGE_WORKER_BASE_URL && PRIVATE_IMAGE_PATH.test(url.pathname);
    } catch {
        return false;
    }
}

export function imageSourceAttribute(value) {
    const escaped = String(value).replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
    return isPrivateImageUrl(value)
        ? `data-private-image="${escaped}"`
        : `src="${escaped}"`;
}

export function initializePrivateImageLoader(getIdToken) {
    const objectUrls = new Map();
    const loadingImages = new WeakSet();
    let intersectionObserver;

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
            const response = await fetch(image.dataset.privateImage, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (!response.ok) throw new Error(`Bild konnte nicht geladen werden (HTTP ${response.status}).`);
            const objectUrl = URL.createObjectURL(await response.blob());
            if (!image.isConnected) {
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

    function observeImage(image) {
        if (!isPrivateImageUrl(image.dataset.privateImage)) {
            image.alt ||= 'Ungültige private Bildadresse';
            return;
        }
        if (intersectionObserver) intersectionObserver.observe(image);
        else void loadImage(image);
    }

    function observeNode(node) {
        if (!(node instanceof Element)) return;
        if (node.matches('img[data-private-image]')) observeImage(node);
        node.querySelectorAll('img[data-private-image]').forEach(observeImage);
    }

    if ('IntersectionObserver' in window) {
        intersectionObserver = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                intersectionObserver.unobserve(entry.target);
                void loadImage(entry.target);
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

    window.addEventListener('beforeunload', () => {
        mutationObserver.disconnect();
        intersectionObserver?.disconnect();
        objectUrls.forEach(objectUrl => URL.revokeObjectURL(objectUrl));
        objectUrls.clear();
    }, { once: true });
}
