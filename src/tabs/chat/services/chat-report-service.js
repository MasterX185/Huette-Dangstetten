export function createChatReportService({ workerBaseUrl, getCurrentUser, fetchImpl = globalThis.fetch }) {
    if (typeof workerBaseUrl !== 'string' || typeof getCurrentUser !== 'function' || typeof fetchImpl !== 'function') {
        throw new TypeError('Chatmeldungen benötigen Worker-Adresse, Sitzung und Fetch-Provider.');
    }

    async function submitReport(roomId, reason = '') {
        if (typeof roomId !== 'string' || !roomId || roomId.length > 512 || /[\/\u0000-\u001f]/.test(roomId) ||
            typeof reason !== 'string' || reason.length > 1000) {
            throw new TypeError('Ungültige Chatmeldung.');
        }
        const user = getCurrentUser();
        if (!user?.uid || typeof user.getIdToken !== 'function') throw new Error('Die Anmeldung ist nicht verfügbar.');
        const token = await user.getIdToken();
        const response = await fetchImpl(`${workerBaseUrl.replace(/\/$/, '')}/chat-reports`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ roomId, reason: reason.trim() })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.report?.id) {
            throw new Error(result.error || `Chatmeldung fehlgeschlagen (HTTP ${response.status}).`);
        }
        return result.report;
    }

    return { submitReport };
}