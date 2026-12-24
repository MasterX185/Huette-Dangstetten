const MEDIA_URL_PATTERN = /https?:\/\/[^\s"'<>()[\]{}]+/gi;
const REMOVED = Symbol('removed-media-reference');

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mediaUrlPattern(assetPath) {
    return new RegExp(`https?:\\/\\/[^\\s"'<>()[\\]{}]*${escapeRegExp(assetPath)}(?:\\?[^\\s"'<>()[\\]{}]*)?`, 'gi');
}

export function extractPrivateMediaPaths(value) {
    const text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
    const paths = new Set();
    for (const match of text.matchAll(MEDIA_URL_PATTERN)) {
        try {
            const path = new URL(match[0].replace(/[.,;!?]+$/, '')).pathname;
            if (/^\/(?:photo|media)\/(?:profile|blog|chat|album|event|video|voucher|static|achievement)\/[A-Za-z0-9-]+(?:\.(?:jpg|png|webp|gif|avif))?$/.test(path)) {
                paths.add(path);
            }
        } catch {}
    }
    return [...paths];
}

function removeFromString(value, assetPath) {
    const escapedPath = escapeRegExp(assetPath);
    const markdownLink = new RegExp(`!?\\[[^\\]]*\\]\\(https?:\\/\\/[^\\s)]*${escapedPath}(?:\\?[^)]*)?\\)`, 'gi');
    let updated = value.replace(markdownLink, '');
    updated = updated.replace(mediaUrlPattern(assetPath), '');
    return updated === value ? value : updated;
}

function removeFromValue(value, assetPath) {
    if (typeof value === 'string') {
        const pathPattern = new RegExp(`^https?:\\/\\/[^\\s"'<>()[\\]{}]*${escapeRegExp(assetPath)}(?:\\?[^\\s"'<>()[\\]{}]*)?$`, 'i');
        if (pathPattern.test(value.trim())) return REMOVED;
        return removeFromString(value, assetPath);
    }
    if (Array.isArray(value)) {
        return value.map(item => removeFromValue(item, assetPath)).filter(item => item !== REMOVED);
    }
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value)
            .map(([key, item]) => [key, removeFromValue(item, assetPath)])
            .filter(([, item]) => item !== REMOVED));
    }
    return value;
}

export function removePrivateMediaReference(data, assetPath) {
    if (typeof assetPath !== 'string' ||
        !/^\/(?:photo\/(?:profile|blog|chat|album|event|video|voucher|static|achievement)\/[A-Za-z0-9-]+\.(?:jpg|png|webp|gif|avif)|media\/(?:profile|blog|chat|album|event|video|voucher|static|achievement)\/[A-Fa-f0-9-]{36})$/.test(assetPath)) {
        throw new TypeError('Invalid canonical media path');
    }
    return removeFromValue(data, assetPath);
}

export function mediaReferencePaths(data) {
    return extractPrivateMediaPaths(data);
}