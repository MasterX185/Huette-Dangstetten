import { initializeAuth } from "./core/auth.js";
import { createModuleLoadRecovery } from "./core/module-recovery.js";

const moduleRecovery = createModuleLoadRecovery();

async function initializePortal() {
    await initializeAuth();
    try {
        await import("../app.js");
        moduleRecovery.markHealthy();
    } catch (error) {
        if (moduleRecovery.reloadOnce(error)) return;
        throw error;
    }
}

initializePortal().catch(error => {
    console.error("Portal initialization failed:", error);

    const authMessage = document.getElementById("auth-message");
    if (authMessage) {
        authMessage.style.color = "var(--danger)";
        authMessage.textContent = `Portalstart fehlgeschlagen: ${error.message || "Unbekannter Fehler"}. Bitte lade die Seite neu.`;
    }
    document.getElementById("auth-section")?.classList.remove("hidden");
    document.getElementById("app-section")?.classList.add("hidden");

    const loadingScreen = document.getElementById("loading-screen");
    loadingScreen?.classList.add("fade-out");
    window.setTimeout(() => loadingScreen?.classList.add("hidden"), 280);
});