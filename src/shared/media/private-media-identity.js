export const DEFAULT_MEDIA_WORKER_URL = 'https://huettenportal-image-worker.j-s-schulze.workers.dev';

const PRIVATE_IMAGE_PATH = /^\/photo\/(?:profile|blog|chat|album|achievement|voucher|static)\/[A-Za-z0-9-]+\.(?:jpg|png|webp|gif|avif)$/;
const PRIVATE_MEDIA_PATH = /^\/media\/(?:profile|blog|chat|album|event|video|voucher|static)\/[0-9a-f-]{36}$/i;

function isWorkerUrl(value, expectedBaseUrl, pattern) {
    try {
        const url = new URL(value);
        return url.origin === new URL(expectedBaseUrl).origin && pattern.test(url.pathname);
    } catch {
        return false;
    }
}

export function isPrivateImageUrl(value, workerBaseUrl = DEFAULT_MEDIA_WORKER_URL) {
    return isWorkerUrl(value, workerBaseUrl, PRIVATE_IMAGE_PATH);
}

export function isPrivateMediaUrl(value, workerBaseUrl = DEFAULT_MEDIA_WORKER_URL) {
    return isWorkerUrl(value, workerBaseUrl, PRIVATE_MEDIA_PATH);
}

export function getCanonicalMediaIdentity(value, workerBaseUrl = DEFAULT_MEDIA_WORKER_URL) {
    if (!isPrivateImageUrl(value, workerBaseUrl) && !isPrivateMediaUrl(value, workerBaseUrl)) return null;
    const url = new URL(value);
    return {
        key: url.pathname,
        path: url.pathname,
        url: `${url.origin}${url.pathname}`
    };
}