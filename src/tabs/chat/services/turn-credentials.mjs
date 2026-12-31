export function createTurnIceServerProvider({ workerBaseUrl, getCurrentUser, fetchImpl = globalThis.fetch }) {
    return async () => {
        if (typeof workerBaseUrl !== 'string' || typeof fetchImpl !== 'function') {
            throw new Error('Der TURN-Dienst ist für Anrufe nicht erreichbar.');
        }
        const token = await getCurrentUser()?.getIdToken?.();
        if (!token) throw new Error('Für TURN-Zugangsdaten ist eine gültige Anmeldung erforderlich.');

        const endpoint = new URL('/turn-credentials', workerBaseUrl);
        const response = await fetchImpl(endpoint, {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` }
        });
        let payload = null;
        try {
            payload = await response.json();
        } catch { /* use the service status below */ }
        if (!response.ok) throw new Error(payload?.error || `TURN-Zugangsdaten konnten nicht geladen werden (HTTP ${response.status}).`);
        if (!Array.isArray(payload?.iceServers) || payload.iceServers.length === 0) {
            throw new Error('Der TURN-Dienst hat keine gültigen ICE-Server zurückgegeben.');
        }
        return payload.iceServers;
    };
}