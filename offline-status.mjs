export function initializeOfflineStatus({ onRetryPendingWrites } = {}) {
    const banner = document.getElementById("offline-status-banner");
    if (!banner) return;
    const retryButton = document.getElementById("retry-offline-writes-btn");
    const diagnosticsPanel = document.getElementById("offline-sync-diagnostics");
    const diagnosticsBody = document.getElementById("offline-sync-diagnostics-body");

    let cachedDataVisible = false;
    let serverUnavailable = false;
    let serverUnavailableReason = "";
    let pendingWriteCount = 0;
    let connectionState = "unknown";
    let browserOfflineHint = false;
    let blockedWrite = null;
    let retryInProgress = false;
    let activeUid = "";
    let diagnostics = null;
    const formatDate = value => Number.isFinite(value) ? new Date(value).toLocaleString() : "nicht verfügbar";
    const trackUid = uid => {
        if (typeof uid !== "string" || !uid) return;
        if (activeUid && activeUid !== uid) {
            pendingWriteCount = 0;
            blockedWrite = null;
            diagnostics = null;
            if (diagnosticsPanel) diagnosticsPanel.open = false;
            if (diagnosticsBody) diagnosticsBody.textContent = "";
        }
        activeUid = uid;
    };
    const render = () => {
        const offline = connectionState === "offline";
        const serverLabel = serverUnavailableReason || "Portalserver nicht erreichbar";
        banner.dataset.state = offline ? "offline" : serverUnavailable ? "service-error" : pendingWriteCount ? "pending" : "";
        banner.hidden = !offline && !cachedDataVisible && !serverUnavailable && !pendingWriteCount;
        const message = offline
            ? pendingWriteCount
                ? `Gerät offline · ${pendingWriteCount} Änderung${pendingWriteCount === 1 ? "" : "en"} warten auf Verbindung.`
                : "Gerät offline · Gespeicherte Inhalte bleiben verfügbar."
            : cachedDataVisible
                ? `${serverLabel} · Cache aktiv${pendingWriteCount ? ` · ${pendingWriteCount} Änderung${pendingWriteCount === 1 ? "" : "en"} warten` : ""}.`
                : serverUnavailable
                    ? `${serverLabel}${pendingWriteCount ? ` · ${pendingWriteCount} Änderung${pendingWriteCount === 1 ? "" : "en"} vorgemerkt` : ""}.`
                    : `${pendingWriteCount} Änderung${pendingWriteCount === 1 ? "" : "en"} warten auf Synchronisierung.`;
        banner.textContent = blockedWrite?.error
            ? `${message} · Synchronisierungsfehler: ${blockedWrite.error}`
            : message;
        if (retryButton) {
            retryButton.hidden = !blockedWrite || typeof onRetryPendingWrites !== "function";
            retryButton.disabled = retryInProgress;
            retryButton.textContent = retryInProgress ? "Wird erneut versucht …" : "Fehlerhafte Änderung erneut versuchen";
        }
        if (diagnosticsPanel && diagnosticsBody) {
            const details = diagnostics;
            const showDiagnostics = offline || Boolean(details && (details.pendingCount || details.failedCount || details.lastSuccessfulAt || details.storageAvailable === false));
            diagnosticsPanel.hidden = !showDiagnostics;
            if (showDiagnostics) {
                const stateLabels = {
                    syncing: "Synchronisierung läuft",
                    queued: "Änderung vorgemerkt",
                    "retry-wait": "Wiederholung geplant",
                    "account-changed": "Konto gewechselt; Vorgang bleibt gespeichert",
                    pending: "Wartet auf Synchronisierung",
                    synced: "Synchronisiert"
                };
                const lines = [];
                if (!details?.storageAvailable) lines.push("Lokaler Warteschlangenspeicher ist nicht verfügbar; ausstehende Änderungen können nicht bestätigt werden.");
                if (details) {
                    lines.push(`${stateLabels[details.state] || "Synchronisierungsstatus"} · ${details.pendingCount || 0} wartend · ${details.syncingCount || 0} aktiv · ${details.failedCount || 0} fehlerhaft`);
                    if (details.oldestPendingAt) lines.push(`Älteste Änderung: ${formatDate(details.oldestPendingAt)}`);
                    if (details.lastSuccessfulAt) lines.push(`Letzter bestätigter Server-Commit: ${formatDate(details.lastSuccessfulAt)}`);
                    if (details.lastFailure) {
                        const failure = details.lastFailure;
                        lines.push(`Letzter Fehler: ${failure.module || "Portal-Daten"} · ${failure.operationType || "Änderung"} · ${failure.errorCategory || "nicht bestätigt"}${failure.status ? ` (HTTP ${failure.status})` : ""} · ${failure.attempts || 0} Versuche`);
                    }
                } else if (offline) lines.push("Gerät ist offline; lokale Änderungen werden bei Wiederverbindung synchronisiert.");
                diagnosticsBody.textContent = lines.join("\n");
            }
        }
    };

    retryButton?.addEventListener("click", async () => {
        if (!blockedWrite || typeof onRetryPendingWrites !== "function" || retryInProgress) return;
        retryInProgress = true;
        render();
        try {
            await onRetryPendingWrites(blockedWrite.uid);
        } catch (error) {
            blockedWrite = { ...blockedWrite, error: error?.message || "Erneuter Versuch fehlgeschlagen." };
        } finally {
            retryInProgress = false;
            render();
        }
    });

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
        trackUid(event.detail?.uid);
        pendingWriteCount = Number.isFinite(event.detail?.count) ? event.detail.count : 0;
        if (pendingWriteCount === 0 && event.detail?.uid === blockedWrite?.uid) blockedWrite = null;
        render();
    });
    globalThis.addEventListener("portal:write-blocked", event => {
        trackUid(event.detail?.uid);
        blockedWrite = {
            uid: event.detail?.uid,
            error: event.detail?.error || "Die Änderung wurde nicht angenommen."
        };
        serverUnavailable = true;
        connectionState = "service-error";
        serverUnavailableReason = "Eine Änderung wurde vom Portal-Dienst nicht angenommen";
        render();
    });
    globalThis.addEventListener("portal:sync-diagnostics", event => {
        trackUid(event.detail?.uid);
        diagnostics = event.detail || null;
        if (diagnostics && Number.isFinite(diagnostics.pendingCount)) pendingWriteCount = diagnostics.pendingCount;
        if (pendingWriteCount === 0 && event.detail?.uid === blockedWrite?.uid) blockedWrite = null;
        render();
    });
    render();
}