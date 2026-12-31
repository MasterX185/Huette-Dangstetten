export function createPushTokenSyncGuard() {
    const attemptedUids = new Set();
    const pendingByUid = new Map();

    return {
        run(uid, operation) {
            if (typeof uid !== 'string' || !uid || typeof operation !== 'function') return Promise.resolve(false);
            if (pendingByUid.has(uid)) return pendingByUid.get(uid);
            if (attemptedUids.has(uid)) return Promise.resolve(false);

            attemptedUids.add(uid);
            const pending = Promise.resolve()
                .then(operation)
                .finally(() => {
                    if (pendingByUid.get(uid) === pending) pendingByUid.delete(uid);
                });
            pendingByUid.set(uid, pending);
            return pending;
        },
        markAttempted(uid) {
            if (typeof uid === 'string' && uid) attemptedUids.add(uid);
        },
        reset(uid) {
            if (typeof uid === 'string' && uid) attemptedUids.delete(uid);
            else if (uid === undefined) attemptedUids.clear();
        }
    };
}