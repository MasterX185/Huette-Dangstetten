export function initializeOfflineStatus({ onRetryPendingWrites } = {}) {
    const banner = document.getElementById("offline-status-banner");
    if (!banner) return;
    const retryButton = document.getElementById("retry-offline-writes-btn");

    let cachedDataVisible = false;
    let serverUnavailable = false;
    let serverUnavailableReason = "";
    let pendingWriteCount = 0;
    let connectionState = "unknown";
    let browserOfflineHint = false;
    let blockedWrite = null;
    let retryInProgress = false;
    let activeUid = "";
    const userFacingSyncError = (error, status = null) => {
        const message = String(error || "").toLowerCase();
        if (status === 412 && message.includes("0007_offline_mutation_receipts.sql")) {
            return "Für die Synchronisierung fehlt ein Server-Update. Deine Änderung bleibt gespeichert.";
        }
        if (status === 401) return "Deine Anmeldung muss erneuert werden. Die Änderung bleibt gespeichert.";
        if (status === 403 || message.includes("berechtigung")) return "Diese Änderung wurde nicht freigegeben. Bitte wende dich an einen Administrator.";
        if (status === 409) return "Die Daten haben sich zwischenzeitlich geändert. Bitte versuche es erneut.";
        if (status === 429) return "Der Portalserver ist ausgelastet. Die Änderung bleibt gespeichert und kann später erneut versucht werden.";
        if (Number.isInteger(status) && status >= 500) return "Der Portalserver ist vorübergehend nicht verfügbar. Die Änderung bleibt gespeichert.";
        return "Der Server konnte die Änderung nicht bestätigen. Sie bleibt gespeichert und kann erneut versucht werden.";
    };
    const trackUid = uid => {
        if (typeof uid !== "string" || !uid) return;
        if (activeUid && activeUid !== uid) {
            pendingWriteCount = 0;
            blockedWrite = null;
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
            ? `${message} · ${blockedWrite.error}`
            : message;
        if (retryButton) {
            retryButton.hidden = !blockedWrite || typeof onRetryPendingWrites !== "function";
            retryButton.disabled = retryInProgress;
            retryButton.textContent = retryInProgress ? "Wird versucht …" : "Erneut versuchen";
        }
    };

    retryButton?.addEventListener("click", async () => {
        if (!blockedWrite || typeof onRetryPendingWrites !== "function" || retryInProgress) return;
        retryInProgress = true;
        render();
        try {
            await onRetryPendingWrites(blockedWrite.uid);
        } catch (error) {
            blockedWrite = { ...blockedWrite, error: userFacingSyncError(error?.message, error?.status) };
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
            error: userFacingSyncError(event.detail?.error, event.detail?.status)
        };
        serverUnavailable = true;
        connectionState = "service-error";
        serverUnavailableReason = "Eine Änderung wurde vom Portal-Dienst nicht angenommen";
        render();
    });
    globalThis.addEventListener("portal:sync-diagnostics", event => {
        const detail = event.detail || {};
        trackUid(detail.uid);
        if (Number.isFinite(detail.pendingCount)) pendingWriteCount = detail.pendingCount;
        if (detail.lastFailure && detail.uid) {
            const migrationMissing = detail.lastFailure.errorCategory === "Datenbankmigration fehlt";
            blockedWrite = {
                uid: detail.uid,
                error: userFacingSyncError(
                    migrationMissing ? "0007_offline_mutation_receipts.sql" : detail.lastFailure.lastError || detail.lastFailure.errorCategory,
                    detail.lastFailure.status
                )
            };
        } else if (detail.failedCount === 0 && detail.uid === blockedWrite?.uid) {
            blockedWrite = null;
        }
        if (pendingWriteCount === 0 && detail.uid === blockedWrite?.uid) blockedWrite = null;
        render();
    });
    render();
}