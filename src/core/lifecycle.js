export function createFeatureLifecycle() {
    const controller = new AbortController();
    const cleanups = new Set();
    const cleanupErrors = [];
    let destroyed = false;
    let destroyPromise = null;

    async function runCleanup(cleanup) {
        try {
            await cleanup();
        } catch (error) {
            cleanupErrors.push(error);
        }
    }

    function throwCleanupErrors() {
        const errors = cleanupErrors.splice(0);
        if (errors.length) {
            throw new AggregateError(errors, "Feature-Lifecycle konnte nicht vollständig bereinigt werden.");
        }
    }

    function registerCleanup(cleanup) {
        if (typeof cleanup !== "function") {
            throw new TypeError("Feature-Cleanup muss eine Funktion sein.");
        }

        if (destroyed) {
            const pendingCleanup = runCleanup(cleanup);
            destroyPromise = Promise.resolve(destroyPromise)
                .catch(() => {})
                .then(() => pendingCleanup)
                .then(() => {
                    throwCleanupErrors();
                })
                .catch(error => {
                    console.error("Nachträglich registriertes Feature-Cleanup ist fehlgeschlagen:", error);
                });
            return () => {};
        }

        cleanups.add(cleanup);
        return () => cleanups.delete(cleanup);
    }

    function destroy() {
        if (destroyed) return destroyPromise || Promise.resolve();

        destroyed = true;
        controller.abort();
        const pendingCleanups = [...cleanups].reverse();
        cleanups.clear();
        destroyPromise = (async () => {
            for (const cleanup of pendingCleanups) await runCleanup(cleanup);
            throwCleanupErrors();
        })();
        return destroyPromise;
    }

    return {
        signal: controller.signal,
        registerCleanup,
        destroy,
        get destroyed() {
            return destroyed;
        }
    };
}