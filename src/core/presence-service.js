const PRESENCE_HEARTBEAT_MS = 30_000;
const PRESENCE_STALE_MS = 90_000;

export function createPortalPresenceService({ auth, realtimeDb, realtime, onChange = () => {} }) {
    const presenceByUid = new Map();
    const subscribers = new Set();
    const unsubscribes = [];
    let activeUserUid = null;
    let isConnected = false;
    let serverOffsetMs = 0;
    let rawStatusSnapshot = null;
    let ownPresenceRef = null;
    let heartbeatInterval = null;
    let refreshInterval = null;
    let connectionId = null;
    let connectionGeneration = 0;
    let presenceSetupPromise = null;
    let presenceSetupConnectionId = null;
    let statusReadError = null;
    let presenceWriteError = null;
    let connectionError = null;
    let hasConnectionSnapshot = false;
    let lifecycleAbort = null;

    function createConnectionId() {
        const randomId = globalThis.crypto?.randomUUID?.() ||
            `${Date.now()}_${Math.random().toString(36).slice(2, 14)}`;
        return `conn_${randomId}`;
    }

    function getConnectionId() {
        connectionId ||= createConnectionId();
        return connectionId;
    }

    function notifySubscribers() {
        onChange(presenceByUid);
        subscribers.forEach(listener => {
            try {
                listener(presenceByUid);
            } catch (error) {
                console.error('Presence-Anzeige konnte nicht aktualisiert werden:', error);
            }
        });
    }

    function recompute(statusTree) {
        statusReadError = null;
        presenceByUid.clear();
        const now = Date.now() + serverOffsetMs;
        if (statusTree && typeof statusTree === 'object') {
            Object.entries(statusTree).forEach(([uid, connections]) => {
                if (!connections || typeof connections !== 'object') return;
                let lastSeen = 0;
                let isOnline = false;
                Object.values(connections).forEach(connection => {
                    if (!connection || typeof connection !== 'object') return;
                    const lastChanged = typeof connection.lastChanged === 'number' ? connection.lastChanged : 0;
                    lastSeen = Math.max(lastSeen, lastChanged);
                    if (connection.state === 'online' && lastChanged > 0 && now - lastChanged <= PRESENCE_STALE_MS) {
                        isOnline = true;
                    }
                });
                presenceByUid.set(uid, { isOnline, lastSeen });
            });
        }
        notifySubscribers();
    }

    function cleanupStaleConnections(uid, ownConnections) {
        if (!uid || !ownConnections || typeof ownConnections !== 'object' || auth.currentUser?.uid !== uid) return;
        const ownConnectionId = getConnectionId();
        const now = Date.now() + serverOffsetMs;
        const entries = Object.entries(ownConnections);
        let newestOfflineId = null;
        let newestOfflineTime = -1;

        entries.forEach(([connectionId, connection]) => {
            if (connectionId === ownConnectionId) return;
            const lastChanged = typeof connection?.lastChanged === 'number' ? connection.lastChanged : 0;
            if (connection?.state === 'offline' && lastChanged > newestOfflineTime) {
                newestOfflineTime = lastChanged;
                newestOfflineId = connectionId;
            }
        });

        entries.forEach(([connectionId, connection]) => {
            if (connectionId === ownConnectionId) return;
            const lastChanged = typeof connection?.lastChanged === 'number' ? connection.lastChanged : 0;
            const staleOnline = connection?.state === 'online' && (!lastChanged || now - lastChanged > PRESENCE_STALE_MS);
            const supersededOffline = connection?.state === 'offline' && connectionId !== newestOfflineId;
            if (staleOnline || supersededOffline) {
                realtime.remove(realtime.ref(realtimeDb, `status/${uid}/${connectionId}`)).catch(() => {});
            }
        });
    }

    async function setOnline(uid = activeUserUid) {
        if (!uid || auth.currentUser?.uid !== uid || activeUserUid !== uid || !isConnected) return;
        const currentConnectionId = getConnectionId();
        if (presenceSetupPromise && presenceSetupConnectionId === currentConnectionId) return presenceSetupPromise;
        const generation = connectionGeneration;
        const presenceRef = realtime.ref(realtimeDb, `status/${uid}/${currentConnectionId}`);
        const isCurrentConnection = () => auth.currentUser?.uid === uid && activeUserUid === uid &&
            isConnected && connectionGeneration === generation && connectionId === currentConnectionId;

        presenceSetupConnectionId = currentConnectionId;
        presenceSetupPromise = (async () => {
            try {
                await realtime.onDisconnect(presenceRef).set({ state: 'offline', lastChanged: realtime.serverTimestamp() });
                if (!isCurrentConnection()) return;
                await realtime.set(presenceRef, { state: 'online', lastChanged: realtime.serverTimestamp() });
                if (!isCurrentConnection()) {
                    await realtime.set(presenceRef, { state: 'offline', lastChanged: realtime.serverTimestamp() }).catch(() => {});
                    return;
                }
                ownPresenceRef = presenceRef;
                statusReadError = null;
                presenceWriteError = null;
                connectionError = null;
                const current = presenceByUid.get(uid);
                presenceByUid.set(uid, { isOnline: true, lastSeen: Math.max(current?.lastSeen || 0, Date.now() + serverOffsetMs) });
                notifySubscribers();
            } catch (error) {
                if (isCurrentConnection()) {
                    presenceWriteError = error;
                    presenceByUid.delete(uid);
                    notifySubscribers();
                    console.error('Online-Status konnte nicht gespeichert werden:', error);
                }
            } finally {
                if (presenceSetupConnectionId === currentConnectionId) {
                    presenceSetupPromise = null;
                    presenceSetupConnectionId = null;
                }
            }
        })();
        return presenceSetupPromise;
    }

    function setOffline() {
        if (!ownPresenceRef || auth.currentUser?.uid !== ownPresenceRef.parent?.key) return;
        realtime.set(ownPresenceRef, { state: 'offline', lastChanged: realtime.serverTimestamp() })
            .catch(error => console.error('Offline-Status konnte nicht gespeichert werden:', error));
    }

    function installPageLifecycle() {
        if (lifecycleAbort) return;
        lifecycleAbort = new AbortController();
        globalThis.addEventListener?.('pagehide', setOffline, { signal: lifecycleAbort.signal });
        globalThis.addEventListener?.('pageshow', () => {
            if (globalThis.document?.visibilityState !== 'hidden') void setOnline();
        }, { signal: lifecycleAbort.signal });
        globalThis.document?.addEventListener('visibilitychange', () => {
            if (globalThis.document.visibilityState === 'visible') void setOnline();
        }, { signal: lifecycleAbort.signal });
    }

    function start(user = auth.currentUser) {
        if (!user?.uid) return;
        if (activeUserUid === user.uid && unsubscribes.length) return;
        stop();
        activeUserUid = user.uid;
        installPageLifecycle();

        unsubscribes.push(realtime.onValue(
            realtime.ref(realtimeDb, '.info/serverTimeOffset'),
            snapshot => {
                const offset = snapshot.val();
                serverOffsetMs = typeof offset === 'number' ? offset : 0;
                if (rawStatusSnapshot) recompute(rawStatusSnapshot);
            }
        ));
        unsubscribes.push(realtime.onValue(
            realtime.ref(realtimeDb, 'status'),
            snapshot => {
                rawStatusSnapshot = snapshot.val();
                recompute(rawStatusSnapshot);
                cleanupStaleConnections(user.uid, rawStatusSnapshot?.[user.uid]);
            },
            error => {
                statusReadError = error || new Error('Presence-Leserechte fehlen');
                rawStatusSnapshot = null;
                presenceByUid.clear();
                notifySubscribers();
                console.error('Online-Status konnte nicht geladen werden:', error);
            }
        ));
        unsubscribes.push(realtime.onValue(
            realtime.ref(realtimeDb, '.info/connected'),
            async snapshot => {
                hasConnectionSnapshot = true;
                const connected = Boolean(snapshot.val());
                if (connected !== isConnected) {
                    isConnected = connected;
                    connectionGeneration++;
                    connectionId = null;
                    presenceSetupPromise = null;
                    presenceSetupConnectionId = null;
                    if (connected) connectionError = null;
                    else {
                        ownPresenceRef = null;
                        const ownPresence = presenceByUid.get(user.uid);
                        if (ownPresence) presenceByUid.set(user.uid, { ...ownPresence, isOnline: false });
                    }
                    notifySubscribers();
                }
                if (connected && auth.currentUser?.uid === user.uid && activeUserUid === user.uid) {
                    await setOnline(user.uid);
                }
            },
            error => {
                connectionError = error || new Error('Realtime-Database-Verbindung nicht verfügbar');
                hasConnectionSnapshot = true;
                isConnected = false;
                ownPresenceRef = null;
                notifySubscribers();
                console.error('Realtime-Database-Verbindung konnte nicht geladen werden:', error);
            }
        ));

        heartbeatInterval = setInterval(() => {
            if (auth.currentUser?.uid === user.uid && activeUserUid === user.uid && isConnected && ownPresenceRef) {
                realtime.set(ownPresenceRef, { state: 'online', lastChanged: realtime.serverTimestamp() }).catch(() => {});
            }
        }, PRESENCE_HEARTBEAT_MS);
        refreshInterval = setInterval(() => {
            if (rawStatusSnapshot) recompute(rawStatusSnapshot);
        }, PRESENCE_HEARTBEAT_MS);
    }

    function stop() {
        const previousUid = activeUserUid;
        activeUserUid = null;
        isConnected = false;
        connectionGeneration++;
        connectionId = null;
        presenceSetupPromise = null;
        presenceSetupConnectionId = null;
        lifecycleAbort?.abort();
        lifecycleAbort = null;
        clearInterval(heartbeatInterval);
        clearInterval(refreshInterval);
        heartbeatInterval = null;
        refreshInterval = null;
        unsubscribes.splice(0).forEach(unsubscribe => unsubscribe?.());
        if (ownPresenceRef && auth.currentUser?.uid === ownPresenceRef.parent?.key) {
            realtime.set(ownPresenceRef, { state: 'offline', lastChanged: realtime.serverTimestamp() })
                .catch(error => console.error('Offline-Status konnte nicht gespeichert werden:', error));
        }
        ownPresenceRef = null;
        rawStatusSnapshot = null;
        statusReadError = null;
        presenceWriteError = null;
        connectionError = null;
        hasConnectionSnapshot = false;
        presenceByUid.clear();
        if (previousUid) notifySubscribers();
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') return () => {};
        subscribers.add(listener);
        listener(presenceByUid);
        return () => subscribers.delete(listener);
    }

    function getPresenceState(userId) {
        if (statusReadError || presenceWriteError || connectionError || (activeUserUid && !isConnected)) return 'unavailable';
        const presence = presenceByUid.get(userId);
        if (!presence) return 'unknown';
        if (presence.isOnline) return 'online';
        if (!presence.lastSeen) return 'unknown';
        return 'offline';
    }

    function getPresenceLabel(userId) {
        const state = getPresenceState(userId);
        if (state === 'unavailable') {
            if (activeUserUid && !isConnected) return hasConnectionSnapshot
                ? 'Online-Status nicht erreichbar'
                : 'Online-Status wird verbunden …';
            return 'Online-Status nicht verfügbar';
        }
        if (state === 'unknown') return 'Online-Status unbekannt';
        if (state === 'online') return 'Online';
        const presence = presenceByUid.get(userId);
        return `Zuletzt online ${new Date(presence.lastSeen).toLocaleString('de-DE', {
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        })}`;
    }

    return {
        destroy: stop,
        getConnectionState: () => statusReadError || presenceWriteError || connectionError ? 'error' :
            !activeUserUid ? 'stopped' : !hasConnectionSnapshot ? 'connecting' :
                !isConnected ? 'disconnected' : ownPresenceRef ? 'online' : 'connecting',
        getActiveUserId: () => activeUserUid,
        getPresenceState,
        getPresenceLabel,
        getPresenceMap: () => presenceByUid,
        pause: setOffline,
        resume: () => setOnline(),
        start,
        stop,
        subscribe
    };
}