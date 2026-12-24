import { getCanonicalMediaIdentity } from './private-media-identity.js';

export { getCanonicalMediaIdentity } from './private-media-identity.js';

export function findPrivateMediaReferences(value) {
    const text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
    const candidatePattern = /https?:\/\/[^\s"'<>()[\]{}]+/gi;
    const references = new Map();
    for (const match of text.matchAll(candidatePattern)) {
        const candidate = match[0].replace(/[.,;!?]+$/, '');
        const identity = getCanonicalMediaIdentity(candidate);
        if (identity) references.set(identity.key, identity.url);
    }
    return [...references.values()];
}

export function getRemovedMediaReferences(previousValue, nextValue) {
    const next = new Set(findPrivateMediaReferences(nextValue).map(url => getCanonicalMediaIdentity(url)?.key));
    return findPrivateMediaReferences(previousValue)
        .filter(url => !next.has(getCanonicalMediaIdentity(url)?.key));
}