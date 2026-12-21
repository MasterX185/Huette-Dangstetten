export function initializeOfflineStatus() {
    const banner = document.getElementById("offline-status-banner");
    if (!banner) return;

    let cachedDataVisible = false;
    let serverUnavailable = false;
    let pendingWriteCount = 0;
    const render = () => {
        const offline = globalThis.navigator?.onLine === false;
        banner.hidden = !offline && !cachedDataVisible && !serverUnavailable;
        banner.textContent = offline
            ? pendingWriteCount
                ? `Offline · ${pendingWriteCount} Änderung${pendingWriteCount === 1 ? "" : "en"} lokal vorgemerkt. Sie werden bei der nächsten Verbindung synchronisiert.`
                : "Offline · Gespeicherte Bereiche sind verfügbar; Datenbankänderungen werden lokal vorgemerkt."
            : cachedDataVisible
                ? `Server nicht erreichbar · Zwischengespeicherte Daten${pendingWriteCount ? `, ${pendingWriteCount} Änderung${pendingWriteCount === 1 ? "" : "en"} warten auf Synchronisierung` : " werden angezeigt"}.`
                : `Server nicht erreichbar${pendingWriteCount ? ` · ${pendingWriteCount} Änderung${pendingWriteCount === 1 ? "" : "en"} lokal vorgemerkt` : ""}.`;
    };

    globalThis.addEventListener("offline", render);
    globalThis.addEventListener("online", render);
    globalThis.addEventListener("portal:offline-data", () => {
        cachedDataVisible = true;
        serverUnavailable = true;
        render();
    });
    globalThis.addEventListener("portal:server-unavailable", () => {
        serverUnavailable = true;
        render();
    });
    globalThis.addEventListener("portal:server-data", () => {
        cachedDataVisible = false;
        serverUnavailable = false;
        render();
    });
    globalThis.addEventListener("portal:pending-write-count", event => {
        pendingWriteCount = Number.isFinite(event.detail?.count) ? event.detail.count : 0;
        render();
    });
    globalThis.addEventListener("portal:write-blocked", () => {
        serverUnavailable = true;
        render();
    });
    render();
}