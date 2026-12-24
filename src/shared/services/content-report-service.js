const TARGET_TYPES = new Set(['blog_post', 'blog_comment', 'gallery_photo']);
const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

export function createContentReportService({ workerBaseUrl, getCurrentUser, fetchImpl = globalThis.fetch, signal }) {
    if (typeof workerBaseUrl !== 'string' || typeof getCurrentUser !== 'function' || typeof fetchImpl !== 'function') {
        throw new TypeError('Inhaltsmeldungen benötigen Worker-Adresse, Sitzung und Fetch-Provider.');
    }

    async function submitReport({ targetType, targetId, parentId = '', reason = '' } = {}) {
        if (!TARGET_TYPES.has(targetType) || !SAFE_ID.test(targetId || '') ||
            (targetType === 'blog_comment' ? !SAFE_ID.test(parentId || '') : Boolean(parentId)) ||
            typeof reason !== 'string' || reason.length > 1000) {
            throw new TypeError('Ungültiges Meldeziel oder Meldungsgrund.');
        }
        const user = getCurrentUser();
        if (!user?.uid || typeof user.getIdToken !== 'function') throw new Error('Die Anmeldung ist nicht verfügbar.');
        const token = await user.getIdToken();
        const response = await fetchImpl(`${workerBaseUrl.replace(/\/$/, '')}/content-reports`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetType, targetId, parentId, reason: reason.trim() }),
            ...(signal ? { signal } : {})
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.report?.id) {
            throw new Error(result.error || `Meldung fehlgeschlagen (HTTP ${response.status}).`);
        }
        return result;
    }

    return { submitReport };
}