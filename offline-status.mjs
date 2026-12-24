export function initializeOfflineStatus() {
    const banner = document.getElementById("offline-status-banner");
    if (!banner) return;

    let cachedDataVisible = false;
    let serverUnavailable = false;
    let serverUnavailableReason = "";
    let pendingWriteCount = 0;
    let connectionState = "unknown";
    let browserOfflineHint = false;
    const render = () => {
        const offline = connectionState === "offline";
        const serverLabel = serverUnavailableReason || "Portalserver nicht erreichbar";
        banner.dataset.state = offline ? "offline" : serverUnavailable ? "service-error" : pendingWriteCount ? "pending" : "";
        banner.hidden = !offline && !cachedDataVisible && !serverUnavailable && !pendingWriteCount;
        banner.textContent = offline
            ? pendingWriteCount
                ? `Gerät offline · ${pendingWriteCount} Änderung${pendingWriteCount === 1 ? "" : "en"} warten auf Verbindung.`
                : "Gerät offline · Gespeicherte Inhalte bleiben verfügbar."
            : cachedDataVisible
                ? `${serverLabel} · Cache aktiv${pendingWriteCount ? ` · ${pendingWriteCount} Änderung${pendingWriteCount === 1 ? "" : "en"} warten` : ""}.`
                : serverUnavailable
                    ? `${serverLabel}${pendingWriteCount ? ` · ${pendingWriteCount} Änderung${pendingWriteCount === 1 ? "" : "en"} vorgemerkt` : ""}.`
                    : `${pendingWriteCount} Änderung${pendingWriteCount === 1 ? "" : "en"} warten auf Synchronisierung.`;
    };

    globalThis.addEventListener("offline", () => {
        browserOfflineHint = true;
        render();
    });
    globalThis.addEventListener("online", () => {
        browserOfflineHint = false;
        if (connectionState === "offline") {
            connectionState = "unknown";
            cachedDataVisible = false;
            serverUnavailable = false;
            serverUnavailableReason = "";
        }
        render();
    });
    globalThis.addEventListener("portal:offline-data", () => {
        cachedDataVisible = true;
        if (connectionState === "unknown") {
            connectionState = "service-error";
            serverUnavailable = true;
            serverUnavailableReason = "Portalserver nicht erreichbar";
        }
        render();
    });
    globalThis.addEventListener("portal:server-unavailable", event => {
        serverUnavailable = true;
        const { code, status } = event.detail || {};
        if (Number.isInteger(status)) {
            connectionState = "service-error";
            serverUnavailableReason = code === "RATE_LIMIT_UNAVAILABLE"
                ? "Portal-Dienst gestört (HTTP 503)"
                : `Portal-Dienst antwortet mit HTTP ${status}`;
        } else if (browserOfflineHint && event.detail?.networkError === true) {
            connectionState = "offline";
            serverUnavailable = false;
            serverUnavailableReason = "";
        } else {
            connectionState = "service-error";
            serverUnavailableReason = "Portalserver nicht erreichbar";
        }
        render();
    });
    globalThis.addEventListener("portal:server-data", () => {
        cachedDataVisible = false;
        serverUnavailable = false;
        serverUnavailableReason = "";
        connectionState = "online";
        render();
    });
    globalThis.addEventListener("portal:pending-write-count", event => {
        pendingWriteCount = Number.isFinite(event.detail?.count) ? event.detail.count : 0;
        render();
    });
    globalThis.addEventListener("portal:write-blocked", event => {
        serverUnavailable = true;
        connectionState = "service-error";
        serverUnavailableReason = "Eine Änderung wurde vom Portal-Dienst nicht angenommen";
        render();
    });
    render();
}