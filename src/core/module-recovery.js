const RELOAD_PARAMETER = "__portal_module_refresh";
const RELOAD_STORAGE_PREFIX = "huettenportal-module-refresh:";

export function isRecoverableModuleLoadError(error) {
    const message = typeof error === "string" ? error : error?.message || "";
    return /dynamically imported module|dynamically module|module script|chunk|preload|importing .*module/i.test(message);
}

export function createModuleLoadRecovery({ windowRef = globalThis, storage, locationRef } = {}) {
    const currentLocation = locationRef || windowRef.location;
    const sessionStore = storage === undefined
        ? (() => {
            try { return windowRef.sessionStorage; } catch { return null; }
        })()
        : storage;
    const storageKey = `${RELOAD_STORAGE_PREFIX}${currentLocation?.pathname || "portal"}`;
    let reloadRequested = false;

    const reloadOnce = error => {
        if (reloadRequested) return true;
        if (!isRecoverableModuleLoadError(error) || !currentLocation?.href) return false;
        let url;
        try {
            url = new URL(currentLocation.href);
            if (url.searchParams.has(RELOAD_PARAMETER)) return false;
        } catch {
            return false;
        }
        try {
            if (sessionStore?.getItem(storageKey) === "1") return false;
            sessionStore?.setItem(storageKey, "1");
        } catch { /* The URL marker still prevents a refresh loop without session storage. */ }

        reloadRequested = true;
        url.searchParams.set(RELOAD_PARAMETER, String(Date.now()));
        if (typeof currentLocation.replace === "function") currentLocation.replace(url.href);
        else currentLocation.href = url.href;
        return true;
    };

    const handlePreloadError = event => {
        const error = event?.payload || new Error("Vite module preload failed");
        if (reloadOnce(error)) event.preventDefault?.();
    };
    windowRef.addEventListener?.("vite:preloadError", handlePreloadError);

    return {
        reloadOnce,
        markHealthy() {
            try { sessionStore?.removeItem(storageKey); } catch { /* Storage can be disabled by the browser. */ }
            reloadRequested = false;
            try {
                const url = new URL(currentLocation.href);
                if (!url.searchParams.has(RELOAD_PARAMETER)) return;
                url.searchParams.delete(RELOAD_PARAMETER);
                windowRef.history?.replaceState?.(windowRef.history.state, "", url.href);
            } catch { /* The app remains usable if URL cleanup is unavailable. */ }
        },
        destroy() {
            windowRef.removeEventListener?.("vite:preloadError", handlePreloadError);
        }
    };
}