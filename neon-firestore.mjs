import {
    enqueuePendingMutation,
    getCachedRead,
    getCachedReads,
    getOfflineSyncDiagnostics,
    getPendingMutationCount,
    getPendingMutations,
    invalidateCachedReads,
    removePendingMutation,
    recordOfflineSyncSuccess,
    setCachedRead,
    updatePendingMutation
} from "./offline-data-cache.mjs";
import { syncQueuedNotification } from "./notification-queue.mjs";
import { syncQueuedCalendarEventRequest } from "./calendar-sync-queue.mjs";
import {
    acknowledgeNativeCompletedRequests,
    enqueueNativeBackgroundRequest,
    getNativeCompletedRequests,
    getNativePendingRequestIds,
    acknowledgeNativeSyncedRequests
} from "./native-app-features.mjs";

const DEFAULT_DATABASE_ENDPOINT = "https://huettenportal-image-worker.j-s-schulze.workers.dev/database";
const POLL_INTERVAL_MS = 5000;
const NATIVE_SYNC_STATUS_POLL_INTERVAL_MS = 5000;
const SNAPSHOT_REQUESTS_PER_MINUTE = 60;
const DEFAULT_RATE_LIMIT_RETRY_MS = 30_000;
const MAX_RATE_LIMIT_RETRY_MS = 300_000;
const MAX_SNAPSHOT_ERROR_RETRY_MS = 300_000;
const MAX_AUTOMATIC_MUTATION_ATTEMPTS = 8;
const pendingSyncUids = new Set();
const pendingSyncRequestedUids = new Set();
const pendingWriteRetryTimers = new Map();
const pendingWriteRetryCounts = new Map();
const knownFirestoreByUid = new Map();
const activeSnapshotCacheKeys = new Map();
const activeSnapshotRefreshers = new Map();
const portalWriteEvents = new EventTarget();

export function getSnapshotPollDelayMs(activeSubscriptions, retryAfterMs = 0) {
    const subscriptionCount = Number.isSafeInteger(activeSubscriptions)
        ? Math.max(1, activeSubscriptions)
        : 1;
    const retryDelay = Number.isFinite(retryAfterMs) ? Math.max(0, retryAfterMs) : 0;
    const budgetDelay = Math.ceil(subscriptionCount * 60_000 / SNAPSHOT_REQUESTS_PER_MINUTE);
    return Math.max(POLL_INTERVAL_MS, budgetDelay, retryDelay);
}

export function getRateLimitRetryDelayMs(retryAfterMs, retryCount = 0) {
    const retryDelay = Number.isFinite(retryAfterMs) ? Math.max(0, retryAfterMs) : 0;
    if (retryDelay > 0) return retryDelay;
    const attempts = Number.isSafeInteger(retryCount) ? Math.min(Math.max(0, retryCount), 4) : 0;
    return Math.min(MAX_RATE_LIMIT_RETRY_MS, DEFAULT_RATE_LIMIT_RETRY_MS * 2 ** attempts);
}

export function refreshActiveSnapshots() {
    const refreshers = [...activeSnapshotRefreshers.values()];
    const staggerMs = Math.max(1_000, Math.ceil(refreshers.length * 1_000 / SNAPSHOT_REQUESTS_PER_MINUTE));
    refreshers.forEach((scheduleRead, index) => scheduleRead(index * staggerMs));
    return refreshers.length;
}

class NeonTimestamp {
    constructor(value) {
        const serialized = value instanceof Date ? value.toISOString() : value;
        this.date = new Date(serialized);
        if (!Number.isFinite(this.date.getTime())) throw new TypeError("Ungültiger Zeitstempel");
        this.seconds = Math.floor(this.date.getTime() / 1000);
        const fraction = typeof serialized === "string" && serialized.match(/T\d{2}:\d{2}:\d{2}\.(\d+)(?:Z|[+-]\d{2}:?\d{2})$/)?.[1];
        this.nanoseconds = fraction ? Number(fraction.padEnd(9, "0").slice(0, 9)) : this.date.getUTCMilliseconds() * 1_000_000;
    }

    toDate() { return new Date(this.date); }
    toMillis() { return this.seconds * 1000 + this.nanoseconds / 1_000_000; }
    valueOf() { return this.toMillis(); }
    toJSON() {
        const base = new Date(this.seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "");
        const fraction = String(this.nanoseconds).padStart(9, "0").replace(/0+$/, "");
        return `${base}${fraction ? `.${fraction}` : ""}Z`;
    }
    isEqual(other) { return other instanceof NeonTimestamp && this.seconds === other.seconds && this.nanoseconds === other.nanoseconds; }
}

function reference(kind, firestore, path, extra = {}) {
    return { __neonKind: kind, firestore, path, ...extra };
}

function databaseConfig(value) {
    return value?.__neonKind === "firestore" ? value.firestore : value;
}

function appendPath(parent, segments) {
    const base = parent?.__neonKind === "firestore" ? "" : parent?.path || "";
    return [base, ...segments].filter(Boolean).join("/");
}

export function getFirestore(app, auth, endpoint = DEFAULT_DATABASE_ENDPOINT) {
    return reference("firestore", { app, auth, endpoint }, "");
}

export function collection(parent, ...segments) {
    const path = appendPath(parent, segments);
    if (!path || path.split("/").length % 2 !== 1) throw new TypeError("Ungültiger Firestore-Collection-Pfad");
    return reference("collection", parent.firestore || parent, path);
}

export function doc(parent, ...segments) {
    let path = appendPath(parent, segments);
    if (!segments.length && parent?.__neonKind === "collection") {
        path = `${path}/${globalThis.crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
    }
    if (!path || path.split("/").length % 2 !== 0) throw new TypeError("Ungültiger Firestore-Dokumentpfad");
    return reference("document", parent.firestore || parent, path);
}

export function where(field, op, value) {
    return { __neonConstraint: "where", field, op, value };
}

export function orderBy(field, direction = "asc") {
    return { __neonConstraint: "orderBy", field, direction };
}

export function limit(value) {
    return { __neonConstraint: "limit", value };
}

export function startAfter(snapshot) {
    if (!snapshot?.ref?.path || !snapshot.id) throw new TypeError("startAfter benötigt einen Dokument-Snapshot");
    return { __neonConstraint: "startAfter", cursor: { path: snapshot.ref.path, id: snapshot.id, data: serializeValue(snapshot.data()) } };
}

export function query(collectionRef, ...constraints) {
    if (collectionRef?.__neonKind !== "collection") throw new TypeError("query benötigt eine Collection");
    const result = { filters: [], orderBy: [], limit: undefined, cursor: null };
    for (const constraint of constraints) {
        if (constraint?.__neonConstraint === "where") {
            result.filters.push({ field: constraint.field, op: constraint.op, value: serializeValue(constraint.value) });
        } else if (constraint?.__neonConstraint === "orderBy") {
            result.orderBy.push({ field: constraint.field, direction: constraint.direction });
        } else if (constraint?.__neonConstraint === "limit") {
            result.limit = constraint.value;
        } else if (constraint?.__neonConstraint === "startAfter") {
            result.cursor = constraint.cursor;
        } else {
            throw new TypeError("Nicht unterstützte Firestore-Abfragebedingung");
        }
    }
    return reference("query", collectionRef.firestore, collectionRef.path, result);
}

function serializeValue(value) {
    if (value instanceof NeonTimestamp) return value.toJSON();
    if (value instanceof Date) return value.toISOString();
    if (value && typeof value.toDate === "function") return value.toDate().toISOString();
    if (Array.isArray(value)) return value.map(serializeValue);
    if (value && typeof value === "object") {
        const result = {};
        for (const [key, child] of Object.entries(value)) {
            if (child === undefined) throw new TypeError("Firestore-Dokumente dürfen keine undefined-Werte enthalten");
            result[key] = serializeValue(child);
        }
        return result;
    }
    if (typeof value === "undefined") throw new TypeError("Firestore-Dokumente dürfen keine undefined-Werte enthalten");
    return value;
}

function deserializeValue(value, fieldName = "") {
    if (Array.isArray(value)) return value.map(item => deserializeValue(item));
    if (value && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, deserializeValue(child, key)]));
    }
    if (typeof value === "string" && (/(?:At|Timestamp|_at)$/i.test(fieldName) || fieldName.toLowerCase() === "timestamp") &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) {
        return new NeonTimestamp(value);
    }
    return value;
}

function isMutationPayload(payload) {
    if (payload.action === "write") return Boolean(payload.write);
    return ["batch", "transaction"].includes(payload.action) && Array.isArray(payload.writes) && payload.writes.length > 0;
}

function mutationWrites(payload) {
    if (payload?.action === "write") return payload.write ? [payload.write] : [];
    return ["batch", "transaction"].includes(payload?.action) && Array.isArray(payload.writes) ? payload.writes : [];
}

function mutationPaths(payload) {
    return mutationWrites(payload).map(write => write?.path).filter(path => typeof path === "string" && path);
}

function hasConfirmedMutationCommit(result, payload) {
    if (result?.committed !== true || result.operationId !== payload?.requestId ||
        !["committed", "duplicate"].includes(result.status) || !Number.isFinite(Date.parse(result.committedAt)) ||
        !Array.isArray(result.persistedPaths)) return false;
    const persistedPaths = new Set(result.persistedPaths);
    return mutationPaths(payload).every(path => persistedPaths.has(path));
}

function hasConfirmedQueuedOperation(result, mutation, requestId) {
    if (result?.committed !== true || result.operationId !== requestId ||
        !["committed", "duplicate"].includes(result.status) || !Number.isFinite(Date.parse(result.committedAt))) return false;
    if (mutation?.payload?.action === "write" || ["batch", "transaction"].includes(mutation?.payload?.action)) {
        return hasConfirmedMutationCommit(result, mutation.payload);
    }
    if (mutation?.payload?.action === "notify") return true;
    if (mutation?.payload?.queueType === "calendar") {
        return result.status === "committed" && (mutation.payload.action === "delete" ? result.deleted === true : result.synced === true);
    }
    return false;
}

function dispatchPortalEvent(eventName, detail = {}) {
    if (typeof globalThis.Event === "function") {
        const internalEvent = new Event(eventName);
        internalEvent.detail = detail;
        portalWriteEvents.dispatchEvent(internalEvent);
        if (typeof globalThis.dispatchEvent === "function") {
            const externalEvent = new Event(eventName);
            externalEvent.detail = detail;
            globalThis.dispatchEvent(externalEvent);
        }
    }
}

function isRetryableMutationFailure(error) {
    return globalThis.navigator?.onLine === false || error instanceof TypeError ||
        error?.code === "auth/network-request-failed" || error?.code === "firestore/unavailable" ||
        error?.status === 408 || error?.status === 429 || error?.status >= 500;
}

function isRetryableStoredMutation(mutation) {
    return mutation?.lastStatus === 408 || mutation?.lastStatus === 429 || mutation?.lastStatus >= 500 ||
        mutation?.lastError === "Datenbankanfrage fehlgeschlagen" ||
        /\b(?:offline|network|fetch|timeout|temporär|temporar|verbindung)\b/i.test(mutation?.lastError || "");
}

async function queueMutation(uid, payload, error) {
    await enqueuePendingMutation(uid, payload);
    const firestore = knownFirestoreByUid.get(uid);
    if (firestore?.auth?.currentUser?.uid === uid) {
        void enqueueNativeBackgroundRequest({
            user: firestore.auth.currentUser,
            auth: firestore.auth,
            endpoint: firestore.endpoint,
            body: payload
        }).catch(nativeError => {
            console.warn("Offlineänderung konnte nicht für die native Hintergrundsynchronisierung vorgemerkt werden:", nativeError);
        });
    }
    const count = await getPendingMutationCount(uid);
    const paths = mutationPaths(payload);
    if (knownFirestoreByUid.get(uid)?.auth?.currentUser?.uid === uid) {
        dispatchPortalEvent("portal:pending-write-count", { uid, count, requestId: payload.requestId });
        dispatchPortalEvent("portal:sync-diagnostics", { uid, state: "queued", ...(await getOfflineSyncDiagnostics(uid)) });
        dispatchPortalEvent("portal:write-queued", { uid, requestId: payload.requestId, paths, error: error?.message || "" });
    }
    if (firestore?.auth?.currentUser?.uid === uid && globalThis.navigator?.onLine === true && !pendingWriteRetryTimers.has(uid)) {
        const delay = Number.isFinite(error?.retryAfterMs)
            ? getRateLimitRetryDelayMs(error.retryAfterMs, pendingWriteRetryCounts.get(uid) || 0)
            : 0;
        const timer = setTimeout(() => {
            pendingWriteRetryTimers.delete(uid);
            void syncPendingWrites(firestore).catch(syncError => {
                console.warn("Erneuter Synchronisierungsversuch nach dem Einreihen fehlgeschlagen:", syncError);
            });
        }, delay);
        pendingWriteRetryTimers.set(uid, timer);
    }
    return { queued: true, requestId: payload.requestId };
}

async function databaseRequest(firestore, payload, { allowQueue = true, expectedUid = null } = {}) {
    const currentUser = firestore.auth?.currentUser;
    if (!currentUser || typeof currentUser.getIdToken !== "function") {
        throw Object.assign(new Error("Du musst angemeldet sein."), { code: "firestore/unauthenticated" });
    }
    if (expectedUid && currentUser.uid !== expectedUid) {
        throw Object.assign(new Error("Das Konto wurde während der Synchronisierung gewechselt."), { code: "firestore/account-changed" });
    }
    const requestPayload = isMutationPayload(payload)
        ? { ...payload, requestId: payload.requestId || globalThis.crypto.randomUUID() }
        : payload;
    const uid = currentUser.uid;
    if (uid) knownFirestoreByUid.set(uid, firestore);
    let response;
    try {
        const token = await currentUser.getIdToken();
        if (expectedUid && firestore.auth?.currentUser?.uid !== expectedUid) {
            throw Object.assign(new Error("Das Konto wurde während der Synchronisierung gewechselt."), { code: "firestore/account-changed" });
        }
        response = await fetch(firestore.endpoint, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify(requestPayload)
        });
    } catch (error) {
        if (allowQueue && uid && isMutationPayload(requestPayload) && isRetryableMutationFailure(error)) {
            return queueMutation(uid, requestPayload, error);
        }
        if (canUseCachedRead(error)) dispatchReadStatus("portal:server-unavailable", {
            status: Number.isInteger(error?.status) ? error.status : null,
            code: error?.workerCode || null,
            networkError: isNetworkRequestError(error)
        });
        throw error;
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(result.error || `Datenbankanfrage fehlgeschlagen (HTTP ${response.status})`);
        error.status = response.status;
        const retryAfter = response.headers.get("Retry-After");
        const retryAfterSeconds = Number(retryAfter);
        if (response.status === 429 && retryAfter?.trim() && Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
            error.retryAfterMs = retryAfterSeconds * 1000;
        }
        error.code = response.status === 401 ? "firestore/unauthenticated" :
            response.status === 403 ? "firestore/permission-denied" :
                response.status === 409 ? "firestore/aborted" :
                    response.status === 408 || response.status === 429 || response.status >= 500 ? "firestore/unavailable" : "firestore/failed-precondition";
        error.workerCode = typeof result.code === "string" ? result.code : null;
        error.conflict = response.status === 409 && result.conflict === true;
        if (allowQueue && uid && isMutationPayload(requestPayload) && isRetryableMutationFailure(error)) {
            return queueMutation(uid, requestPayload, error);
        }
        if (canUseCachedRead(error)) dispatchReadStatus("portal:server-unavailable", {
            status: Number.isInteger(error?.status) ? error.status : null,
            code: error?.workerCode || null,
            networkError: isNetworkRequestError(error)
        });
        throw error;
    }

    if (isMutationPayload(requestPayload)) {
        if (expectedUid && firestore.auth?.currentUser?.uid !== expectedUid) {
            throw Object.assign(new Error("Das Konto wurde während der Synchronisierung gewechselt."), { code: "firestore/account-changed" });
        }
        if (!hasConfirmedMutationCommit(result, requestPayload)) {
            const error = Object.assign(new Error("Der Server hat den Datenbank-Commit für diese Operation nicht bestätigt."), {
                status: 502,
                code: "firestore/unavailable"
            });
            if (allowQueue && uid && isMutationPayload(requestPayload)) return queueMutation(uid, requestPayload, error);
            throw error;
        }
        recordOfflineSyncSuccess(uid, result.committedAt);
    }

    if (["write", "batch", "transaction"].includes(requestPayload.action)) {
        const paths = mutationPaths(requestPayload);
        await invalidateCachedReads(currentUser.uid, paths);
        dispatchPortalEvent("portal:write-committed", { uid, requestId: requestPayload.requestId, paths });
    }
    dispatchReadStatus("portal:server-data");
    return result;
}

export async function syncPendingWrites(firestore, nativeSyncAdapters = {}) {
    const config = databaseConfig(firestore);
    const currentUser = config?.auth?.currentUser;
    const uid = currentUser?.uid;
    if (!uid) return 0;
    if (pendingSyncUids.has(uid)) {
        pendingSyncRequestedUids.add(uid);
        return 0;
    }
    pendingSyncUids.add(uid);
    knownFirestoreByUid.set(uid, config);
    const retryTimer = pendingWriteRetryTimers.get(uid);
    if (retryTimer) {
        clearTimeout(retryTimer);
        pendingWriteRetryTimers.delete(uid);
    }
    let synced = 0;
    let shouldRetry = false;
    let accountChanged = false;
    let hasNativePendingRequests = false;
    let retryAfterMs = 0;
    try {
        dispatchPortalEvent("portal:sync-diagnostics", { uid, state: "syncing", ...(await getOfflineSyncDiagnostics(uid)) });
        const getCompletedRequests = nativeSyncAdapters.getCompletedRequests || getNativeCompletedRequests;
        const getPendingRequestIds = nativeSyncAdapters.getPendingRequestIds || getNativePendingRequestIds;
        const acknowledgeCompletedRequests = nativeSyncAdapters.acknowledgeCompletedRequests || acknowledgeNativeCompletedRequests;
        const completedInBackground = await getCompletedRequests(uid).catch(() => []);
        const acknowledgedRequestIds = [];
        const serverConfirmedRequestIds = [];
        const localMutations = await getPendingMutations(uid);
        for (const completed of completedInBackground) {
            if (!completed?.requestId) continue;
            if (completed.uid && completed.uid !== uid) continue;
            acknowledgedRequestIds.push(completed.requestId);
            const mutation = localMutations.find(item => item.requestId === completed.requestId);
            if (!hasConfirmedQueuedOperation(completed, mutation, completed.requestId)) continue;
            if (!await removePendingMutation(uid, completed.requestId)) {
                throw Object.assign(new Error("Server hat den Auftrag bestätigt, aber lokale Warteschlange bleibt gespeichert."), { status: 503 });
            }
            recordOfflineSyncSuccess(uid, completed.committedAt);
            serverConfirmedRequestIds.push(completed.requestId);
            dispatchPortalEvent("portal:write-synced", {
                uid,
                requestId: completed.requestId,
                paths: mutation ? mutationPaths(mutation.payload) : []
            });
            synced += 1;
        }
        await acknowledgeCompletedRequests(uid, acknowledgedRequestIds).catch(() => {});
        const backgroundRequestIds = new Set(await getPendingRequestIds(uid).catch(() => []));
        hasNativePendingRequests = backgroundRequestIds.size > 0;
        const pending = await getPendingMutations(uid);
        const pendingByRequestId = new Map(pending.map(mutation => [mutation.requestId, mutation]));
        const blockedRequestIds = new Set(pending
            .filter(mutation => mutation.status === "blocked" && !isRetryableStoredMutation(mutation))
            .map(mutation => mutation.requestId));
        const completedRequestIds = new Set(serverConfirmedRequestIds);
        for (const mutation of pending) {
            if (config.auth?.currentUser?.uid !== uid) {
                accountChanged = true;
                break;
            }
            if (backgroundRequestIds.has(mutation.requestId) && globalThis.navigator?.onLine !== true) continue;
            const dependsOnRequestId = mutation.payload?.action === "notify"
                ? mutation.payload.dependsOnRequestId
                : null;
            const dependency = dependsOnRequestId ? pendingByRequestId.get(dependsOnRequestId) : null;
            if (dependency && !completedRequestIds.has(dependsOnRequestId)) {
                const dependencyFailed = blockedRequestIds.has(dependsOnRequestId) ||
                    (dependency.status === "blocked" && !isRetryableStoredMutation(dependency));
                if (dependencyFailed) {
                    await updatePendingMutation(uid, mutation.requestId, {
                        status: "blocked",
                        lastError: "Die zugehörige Chatnachricht konnte nicht synchronisiert werden.",
                        lastStatus: dependency.lastStatus ?? null
                    });
                    blockedRequestIds.add(mutation.requestId);
                } else {
                    pendingSyncRequestedUids.add(uid);
                }
                continue;
            }
            const retryableBlocked = mutation.status === "blocked" && isRetryableStoredMutation(mutation);
            if (!["pending", "sending"].includes(mutation.status) && !retryableBlocked) continue;
            const attempts = (mutation.attempts || 0) + 1;
            await updatePendingMutation(uid, mutation.requestId, {
                status: "sending",
                attempts,
                endpoint: mutation.payload?.queueType === "calendar" ? "/calendar-events" :
                    mutation.payload?.action === "notify" ? "/notify" : "/database",
                lastAttemptAt: Date.now(),
                commitConfirmed: false,
                lastError: "",
                lastStatus: null
            });
            try {
                let receipt;
                if (mutation.payload?.action === "notify") {
                    receipt = await syncQueuedNotification(currentUser, mutation.payload);
                } else if (mutation.payload?.queueType === "calendar") {
                    receipt = await syncQueuedCalendarEventRequest(currentUser, mutation.payload);
                } else {
                    receipt = await databaseRequest(config, mutation.payload, { allowQueue: false, expectedUid: uid });
                }
                if (!await removePendingMutation(uid, mutation.requestId)) {
                    throw Object.assign(new Error("Server hat den Auftrag bestätigt, aber lokale Warteschlange bleibt gespeichert."), { status: 503 });
                }
                recordOfflineSyncSuccess(uid, receipt?.committedAt);
                serverConfirmedRequestIds.push(mutation.requestId);
                completedRequestIds.add(mutation.requestId);
                synced += 1;
                dispatchPortalEvent("portal:write-synced", {
                    uid,
                    requestId: mutation.requestId,
                    paths: mutationPaths(mutation.payload)
                });
            } catch (error) {
                if (error?.code === "firestore/account-changed") {
                    accountChanged = true;
                    await updatePendingMutation(uid, mutation.requestId, {
                        status: "pending",
                        attempts: mutation.attempts || 0,
                        lastError: mutation.lastError || "",
                        lastStatus: mutation.lastStatus ?? null
                    });
                    break;
                }
                const blocked = error?.status >= 400 && error.status < 500 && ![408, 429].includes(error.status);
                const retryExhausted = !blocked && !isRetryableMutationFailure(error) &&
                    attempts >= MAX_AUTOMATIC_MUTATION_ATTEMPTS;
                await updatePendingMutation(uid, mutation.requestId, {
                    status: blocked || retryExhausted ? "blocked" : "pending",
                    lastError: error.message || "Synchronisierung fehlgeschlagen",
                    lastStatus: Number.isInteger(error?.status) ? error.status : null,
                    retryExhausted
                });
                if (blocked) {
                    blockedRequestIds.add(mutation.requestId);
                    for (const dependent of pending.filter(item => item.payload?.dependsOnRequestId === mutation.requestId)) {
                        await updatePendingMutation(uid, dependent.requestId, {
                            status: "blocked",
                            lastError: "Die zugehörige Chatnachricht konnte nicht synchronisiert werden.",
                            lastStatus: Number.isInteger(error?.status) ? error.status : null
                        });
                        blockedRequestIds.add(dependent.requestId);
                    }
                }
                if (blocked || retryExhausted) {
                    dispatchPortalEvent("portal:write-blocked", {
                        uid,
                        requestId: mutation.requestId,
                        error: error.message,
                        status: Number.isInteger(error?.status) ? error.status : null,
                        retryExhausted
                    });
                    continue;
                }
                shouldRetry = true;
                retryAfterMs = Number(error?.retryAfterMs) || 0;
                break;
            }
        }
        await acknowledgeNativeSyncedRequests(uid, serverConfirmedRequestIds).catch(error => {
            console.warn("Bestätigte Android-Aufträge konnten nicht entfernt werden:", error);
        });
    } finally {
        pendingSyncUids.delete(uid);
        const syncWasRequested = pendingSyncRequestedUids.delete(uid);
        const diagnostics = await getOfflineSyncDiagnostics(uid);
        const pendingCount = diagnostics.pendingCount;
        const isCurrentUser = config.auth?.currentUser?.uid === uid;
        if (isCurrentUser) {
            dispatchPortalEvent("portal:sync-diagnostics", {
                uid,
                state: accountChanged ? "account-changed" : shouldRetry ? "retry-wait" : pendingCount ? "pending" : "synced",
                ...diagnostics
            });
            dispatchPortalEvent("portal:pending-write-count", { uid, count: pendingCount });
        }
        if (pendingCount === 0) {
            pendingWriteRetryCounts.delete(uid);
        } else if (isCurrentUser && !accountChanged && (shouldRetry || hasNativePendingRequests) && globalThis.navigator?.onLine !== false) {
            const retryCount = pendingWriteRetryCounts.get(uid) || 0;
            const delay = shouldRetry
                ? getRateLimitRetryDelayMs(retryAfterMs, retryCount)
                : NATIVE_SYNC_STATUS_POLL_INTERVAL_MS;
            if (shouldRetry) pendingWriteRetryCounts.set(uid, retryCount + 1);
            const timer = setTimeout(() => {
                pendingWriteRetryTimers.delete(uid);
                return syncPendingWrites(config, nativeSyncAdapters).catch(error => {
                    console.warn("Erneuter Synchronisierungsversuch fehlgeschlagen:", error);
                });
            }, delay);
            pendingWriteRetryTimers.set(uid, timer);
        }
        if (syncWasRequested && isCurrentUser && globalThis.navigator?.onLine !== false) {
            queueMicrotask(() => {
                void syncPendingWrites(config, nativeSyncAdapters).catch(error => {
                    console.warn("Angeforderter Synchronisierungsversuch fehlgeschlagen:", error);
                });
            });
        }
    }
    if (synced && config.auth?.currentUser?.uid === uid) dispatchReadStatus("portal:server-data");
    return synced;
}

if (typeof globalThis.addEventListener === "function") {
    globalThis.addEventListener("online", () => {
        for (const firestore of knownFirestoreByUid.values()) void syncPendingWrites(firestore);
    });
}

function dispatchReadStatus(eventName, detail = {}) {
    if (typeof globalThis.dispatchEvent !== "function" || typeof globalThis.Event !== "function") return;
    const event = new Event(eventName);
    event.detail = detail;
    globalThis.dispatchEvent(event);
}

function canUseCachedRead(error) {
    if (error?.status >= 400 && error.status < 500 && ![408, 429].includes(error.status)) return false;
    return error instanceof TypeError || error?.code === "auth/network-request-failed" ||
        error?.code === "firestore/unavailable";
}

function isNetworkRequestError(error) {
    return error instanceof TypeError || error?.code === "auth/network-request-failed";
}

const LOCAL_DELETED = Symbol("local-deleted");

function isLocalTransform(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value) &&
        typeof value.__neonFieldTransform === "string";
}

function localClone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function resolveLocalValue(value, previous, commitTime) {
    if (isLocalTransform(value)) {
        switch (value.__neonFieldTransform) {
            case "serverTimestamp": return commitTime;
            case "deleteField": return LOCAL_DELETED;
            case "increment": return (typeof previous === "number" ? previous : 0) + value.amount;
            case "arrayUnion": {
                const result = Array.isArray(previous) ? localClone(previous) : [];
                for (const item of value.values || []) {
                    if (!result.some(existing => JSON.stringify(existing) === JSON.stringify(item))) result.push(localClone(item));
                }
                return result;
            }
            case "arrayRemove":
                return (Array.isArray(previous) ? previous : []).filter(existing =>
                    !(value.values || []).some(item => JSON.stringify(existing) === JSON.stringify(item)));
            default: return value;
        }
    }
    if (Array.isArray(value)) return value.map(item => resolveLocalValue(item, undefined, commitTime));
    if (value && typeof value === "object") {
        const result = {};
        for (const [key, child] of Object.entries(value)) {
            const resolved = resolveLocalValue(child, previous?.[key], commitTime);
            if (resolved !== LOCAL_DELETED) result[key] = resolved;
        }
        return result;
    }
    return value;
}

function mergeLocalObjects(previous, patch, commitTime) {
    const result = previous && typeof previous === "object" && !Array.isArray(previous) ? localClone(previous) : {};
    for (const [key, value] of Object.entries(patch || {})) {
        if (value && typeof value === "object" && !Array.isArray(value) && !isLocalTransform(value) &&
            result[key] && typeof result[key] === "object" && !Array.isArray(result[key])) {
            result[key] = mergeLocalObjects(result[key], value, commitTime);
            continue;
        }
        const resolved = resolveLocalValue(value, result[key], commitTime);
        if (resolved === LOCAL_DELETED) delete result[key];
        else result[key] = resolved;
    }
    return result;
}

function applyLocalWrite(write, existingDocument, commitTime) {
    if (write.type === "delete") return null;
    if (write.type === "set") {
        return {
            ...(existingDocument || {}),
            data: write.merge
                ? mergeLocalObjects(existingDocument?.data, write.data, commitTime)
                : resolveLocalValue(write.data, undefined, commitTime)
        };
    }
    if (write.type === "update" && existingDocument?.data) {
        const data = localClone(existingDocument.data);
        for (const [fieldPath, value] of Object.entries(write.data || {})) {
            const segments = fieldPath.split(".");
            let target = data;
            for (const segment of segments.slice(0, -1)) {
                if (!target[segment] || typeof target[segment] !== "object" || Array.isArray(target[segment])) target[segment] = {};
                target = target[segment];
            }
            const key = segments.at(-1);
            const resolved = resolveLocalValue(value, target[key], commitTime);
            if (resolved === LOCAL_DELETED) delete target[key];
            else target[key] = resolved;
        }
        return { ...existingDocument, data };
    }
    return existingDocument;
}

function localFieldValue(document, field) {
    if (field === "__name__") return document.id;
    return field.split(".").reduce((value, key) => value?.[key], document.data);
}

function compareLocalValues(left, right) {
    if (left === right) return 0;
    if (left === undefined || left === null) return -1;
    if (right === undefined || right === null) return 1;
    if (typeof left === "number" && typeof right === "number") return left - right;
    if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
    return String(left) < String(right) ? -1 : String(left) > String(right) ? 1 : 0;
}

function matchesLocalFilter(document, filter) {
    const actual = localFieldValue(document, filter.field);
    const expected = filter.value;
    switch (filter.op) {
        case "==": return JSON.stringify(actual) === JSON.stringify(expected);
        case "!=": return actual !== undefined && JSON.stringify(actual) !== JSON.stringify(expected);
        case "<": return actual !== undefined && compareLocalValues(actual, expected) < 0;
        case "<=": return actual !== undefined && compareLocalValues(actual, expected) <= 0;
        case ">": return actual !== undefined && compareLocalValues(actual, expected) > 0;
        case ">=": return actual !== undefined && compareLocalValues(actual, expected) >= 0;
        case "array-contains": return Array.isArray(actual) && actual.some(value => JSON.stringify(value) === JSON.stringify(expected));
        case "array-contains-any": return Array.isArray(actual) && Array.isArray(expected) &&
            actual.some(value => expected.some(candidate => JSON.stringify(value) === JSON.stringify(candidate)));
        case "in": return Array.isArray(expected) && expected.some(candidate => JSON.stringify(actual) === JSON.stringify(candidate));
        case "not-in": return actual !== undefined && Array.isArray(expected) &&
            expected.every(candidate => JSON.stringify(actual) !== JSON.stringify(candidate));
        default: return true;
    }
}

function compareLocalDocuments(left, right, orderBy) {
    for (const order of orderBy || []) {
        const comparison = compareLocalValues(localFieldValue(left, order.field), localFieldValue(right, order.field));
        if (comparison) return order.direction === "desc" ? -comparison : comparison;
    }
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function applyPendingWrites(value, details, mutations, filterCompleteCache = false) {
    const writes = mutations.flatMap(mutation => mutationWrites(mutation.payload)
        .map(write => ({ write, commitTime: new Date(mutation.createdAt || Date.now()).toISOString() })));
    if (details.kind === "document") {
        let document = value.document;
        let hasPendingWrites = false;
        for (const item of writes) {
            if (item.write.path !== details.path) continue;
            hasPendingWrites = true;
            document = applyLocalWrite(item.write, document, item.commitTime);
            if (document) {
                document = {
                    ...document,
                    path: details.path,
                    id: details.path.split("/").at(-1),
                    revision: document.revision ?? null,
                    hasPendingWrites: true
                };
            }
        }
        return { value: { ...value, document }, hasPendingWrites };
    }

    const documents = new Map((value.documents || []).map(document => [document.path, document]));
    const changedPaths = new Set();
    let hasPendingWrites = false;
    for (const item of writes) {
        const collectionPath = item.write.path.split("/").slice(0, -1).join("/");
        if (collectionPath !== details.collectionPath) continue;
        hasPendingWrites = true;
        changedPaths.add(item.write.path);
        const existingDocument = documents.get(item.write.path);
        const updatedDocument = applyLocalWrite(item.write, existingDocument, item.commitTime);
        if (!updatedDocument) {
            documents.delete(item.write.path);
            continue;
        }
        documents.set(item.write.path, {
            ...updatedDocument,
            path: item.write.path,
            id: item.write.path.split("/").at(-1),
            revision: updatedDocument.revision ?? null,
            hasPendingWrites: true
        });
    }

    let resultDocuments = [...documents.values()]
        .filter(document => (!filterCompleteCache && !changedPaths.has(document.path)) ||
            (details.filters || []).every(filter => matchesLocalFilter(document, filter)))
        .filter(document => (details.orderBy || []).every(order => localFieldValue(document, order.field) !== undefined));
    resultDocuments.sort((left, right) => compareLocalDocuments(left, right, details.orderBy));
    if (details.cursor) {
        const cursorDocument = { ...details.cursor, data: details.cursor.data || {} };
        resultDocuments = resultDocuments.filter(document => compareLocalDocuments(document, cursorDocument, details.orderBy) > 0);
    }
    if (Number.isInteger(details.limit)) resultDocuments = resultDocuments.slice(0, details.limit);
    return { value: { ...value, documents: resultDocuments }, hasPendingWrites };
}

async function readWithCache(firestore, key, readFromServer, cacheDetails, preloadedCache = null) {
    const uid = firestore.auth?.currentUser?.uid;
    let value;
    let fromCache = false;
    let filterCompleteCache = false;
    try {
        value = await readFromServer();
        if (uid) await setCachedRead(uid, key, value, cacheDetails);
        dispatchReadStatus("portal:server-data");
    } catch (error) {
        if (!canUseCachedRead(error)) throw error;
        dispatchReadStatus("portal:server-unavailable", {
            status: Number.isInteger(error?.status) ? error.status : null,
            code: error?.workerCode || null,
            networkError: isNetworkRequestError(error)
        });
        if (!uid) throw error;
        let cached = preloadedCache || await getCachedRead(uid, key);
        if (!cached && cacheDetails.kind === "query") {
            const cachedReads = await getCachedReads(uid);
            cached = cachedReads.find(record => record.kind === "query" &&
                record.collectionPath === cacheDetails.collectionPath &&
                Array.isArray(record.filters) && record.filters.length === 0 &&
                Array.isArray(record.orderBy) && record.orderBy.length === 0 &&
                record.limit == null && !record.cursor) || null;
            filterCompleteCache = Boolean(cached);
        }
        if (!cached) throw error;
        dispatchReadStatus("portal:offline-data");
        value = cached.value;
        fromCache = true;
    }
    const pending = uid
        ? (await getPendingMutations(uid)).filter(mutation => ["pending", "sending"].includes(mutation.status))
        : [];
    const optimistic = applyPendingWrites(value, cacheDetails, pending, filterCompleteCache);
    return { value: optimistic.value, fromCache, hasPendingWrites: optimistic.hasPendingWrites };
}

export class DocumentSnapshot {
    constructor(firestore, document, path = document?.path || "", fromCache = false, hasPendingWrites = document?.hasPendingWrites === true) {
        this.ref = reference("document", firestore, path);
        this.id = document?.id || path.split("/").at(-1);
        this.revision = document?.revision ?? null;
        this._data = document ? deserializeValue(document.data) : undefined;
        this.metadata = { hasPendingWrites, fromCache };
    }

    exists() { return this._data !== undefined; }
    data() { return this._data; }
    get(fieldPath) { return fieldPath.split(".").reduce((value, key) => value?.[key], this._data); }
}

export class QuerySnapshot {
    constructor(firestore, result, fromCache = false, hasPendingWrites = false) {
        this.docs = result.documents.map(document => new DocumentSnapshot(firestore, document, document.path, fromCache));
        this.size = this.docs.length;
        this.empty = this.size === 0;
        this.collectionRevision = result.collectionRevision;
        this.metadata = { hasPendingWrites, fromCache };
    }

    forEach(callback) { this.docs.forEach(callback); }
}

function makeQueryPayload(queryRef) {
    return {
        action: "query",
        collectionPath: queryRef.path,
        filters: queryRef.filters,
        orderBy: queryRef.orderBy,
        limit: queryRef.limit,
        cursor: queryRef.cursor
    };
}

function canUseConditionalQuery(payload) {
    const chatMessages = typeof payload.collectionPath === "string" && /^chats\/[^/]+\/messages$/.test(payload.collectionPath);
    const publicBlogPosts = payload.collectionPath === "blogs";
    return (chatMessages || publicBlogPosts) && Array.isArray(payload.filters) && payload.filters.length === 0 &&
        Array.isArray(payload.orderBy) && payload.orderBy.length === 1 &&
        payload.orderBy[0]?.field === "createdAt" && payload.orderBy[0]?.direction === "desc" &&
        (payload.limit == null || Number.isInteger(payload.limit) && payload.limit > 0 && payload.limit <= (chatMessages ? 101 : 5000));
}

function withKnownCollectionRevision(payload, cachedValue) {
    if (!canUseConditionalQuery(payload) || !Array.isArray(cachedValue?.documents) ||
        !Number.isInteger(cachedValue.collectionRevision) || cachedValue.collectionRevision < 0) return payload;
    return { ...payload, knownCollectionRevision: cachedValue.collectionRevision };
}

function reuseUnchangedQuery(result, cachedValue) {
    if (!result?.notModified) return result;
    if (!Array.isArray(cachedValue?.documents) || !Number.isInteger(result.collectionRevision)) {
        throw new TypeError("Der Server hat eine unveränderte Chatabfrage ohne lokalen Cache bestätigt.");
    }
    return { ...cachedValue, collectionRevision: result.collectionRevision };
}

async function readQuery(queryRef) {
    const payload = makeQueryPayload(queryRef);
    const cacheKey = `query:${JSON.stringify(payload)}`;
    const uid = queryRef.firestore.auth?.currentUser?.uid;
    const cached = uid ? await getCachedRead(uid, cacheKey) : null;
    const conditionalPayload = withKnownCollectionRevision(payload, cached?.value);
    const { value, fromCache, hasPendingWrites } = await readWithCache(
        queryRef.firestore,
        cacheKey,
        async () => reuseUnchangedQuery(
            await databaseRequest(queryRef.firestore, conditionalPayload),
            cached?.value
        ),
        {
            kind: "query",
            collectionPath: queryRef.path,
            filters: queryRef.filters,
            orderBy: queryRef.orderBy,
            limit: queryRef.limit,
            cursor: queryRef.cursor
        },
        cached
    );
    return new QuerySnapshot(queryRef.firestore, value, fromCache, hasPendingWrites);
}

export async function getDoc(documentRef) {
    const payload = { action: "get", path: documentRef.path };
    const { value, fromCache, hasPendingWrites } = await readWithCache(
        documentRef.firestore,
        `document:${documentRef.path}`,
        () => databaseRequest(documentRef.firestore, payload),
        { kind: "document", path: documentRef.path }
    );
    return new DocumentSnapshot(documentRef.firestore, value.document, documentRef.path, fromCache, hasPendingWrites);
}

export async function getDocFromCache(documentRef) {
    const firestore = documentRef.firestore;
    const uid = firestore.auth?.currentUser?.uid;
    if (!uid) return null;
    const path = documentRef.path;
    const cachedDocument = await getCachedRead(uid, `document:${path}`);
    if (cachedDocument) {
        return new DocumentSnapshot(firestore, cachedDocument.value?.document, path, true);
    }

    const collectionPath = path.split("/").slice(0, -1).join("/");
    const cachedReads = await getCachedReads(uid);
    const cachedCollection = cachedReads.find(record => record.kind === "query" &&
        record.collectionPath === collectionPath &&
        Array.isArray(record.filters) && record.filters.length === 0 &&
        Array.isArray(record.orderBy) && record.orderBy.length === 0 &&
        record.limit == null && !record.cursor);
    const document = cachedCollection?.value?.documents?.find(item => item.path === path);
    return document ? new DocumentSnapshot(firestore, document, path, true) : null;
}

export async function getDocs(queryRef) {
    return readQuery(queryRef.__neonKind === "collection" ? query(queryRef) : queryRef);
}

export async function getCountFromServer(queryRef) {
    const snapshot = await getDocs(queryRef);
    return { data: () => ({ count: snapshot.size }), metadata: snapshot.metadata };
}

export async function setDoc(documentRef, data, options = {}) {
    return databaseRequest(documentRef.firestore, {
        action: "write",
        write: { type: "set", path: documentRef.path, data: serializeValue(data), merge: options.merge === true }
    });
}

export async function updateDoc(documentRef, data) {
    return databaseRequest(documentRef.firestore, {
        action: "write",
        write: { type: "update", path: documentRef.path, data: serializeValue(data) }
    });
}

export async function deleteDoc(documentRef) {
    return databaseRequest(documentRef.firestore, { action: "write", write: { type: "delete", path: documentRef.path } });
}

export async function addDoc(collectionRef, data) {
    const documentRef = doc(collectionRef);
    const result = await setDoc(documentRef, data);
    documentRef.pendingOffline = result?.queued === true;
    documentRef.requestId = result?.requestId || null;
    return documentRef;
}

function snapshotCacheKey(referenceValue) {
    if (referenceValue.__neonKind === "document") return `document:${referenceValue.path}`;
    const queryRef = referenceValue.__neonKind === "collection" ? query(referenceValue) : referenceValue;
    return `query:${JSON.stringify(makeQueryPayload(queryRef))}`;
}

function snapshotReference(referenceValue) {
    return referenceValue.__neonKind === "collection" ? query(referenceValue) : referenceValue;
}

function writeAffectsSnapshot(referenceValue, paths) {
    if (!Array.isArray(paths) || paths.length === 0) return true;
    const normalized = snapshotReference(referenceValue);
    return paths.some(path => normalized.__neonKind === "document"
        ? path === normalized.path
        : path.split("/").slice(0, -1).join("/") === normalized.path);
}

export async function refreshCachedReads(firestore) {
    const config = databaseConfig(firestore);
    const uid = config?.auth?.currentUser?.uid;
    if (!uid || globalThis.navigator?.onLine === false) return 0;
    const records = await getCachedReads(uid);
    let refreshed = 0;
    let nextRecord = 0;
    let stop = false;

    const refreshNext = async () => {
        while (!stop && nextRecord < records.length) {
            const record = records[nextRecord++];
            if (activeSnapshotCacheKeys.has(record.cacheKey)) continue;
            let payload;
            if (record.kind === "document") {
                payload = { action: "get", path: record.path };
            } else if (record.kind === "query" && record.cacheKey?.startsWith("query:")) {
                try { payload = JSON.parse(record.cacheKey.slice("query:".length)); } catch { continue; }
                if (payload?.action !== "query" || payload.collectionPath !== record.collectionPath) continue;
            } else {
                continue;
            }

            try {
                const cachedValue = record.value;
                const requestPayload = withKnownCollectionRevision(payload, cachedValue);
                const value = reuseUnchangedQuery(
                    await databaseRequest(config, requestPayload),
                    cachedValue
                );
                await setCachedRead(uid, record.cacheKey, value, record);
                refreshed += 1;
            } catch (error) {
                if (canUseCachedRead(error)) stop = true;
            }
        }
    };

    await Promise.all(Array.from({ length: Math.min(4, records.length) }, () => refreshNext()));
    return refreshed;
}

export function onSnapshot(referenceValue, next, error) {
    let active = true;
    let previousFingerprint = null;
    let lastErrorSignature = "";
    let readInProgress = false;
    let readAgain = false;
    let pollTimer = null;
    let retryAfterMs = 0;
    let rateLimitRetryCount = 0;
    let rateLimitRetryAt = 0;
    let consecutiveReadErrors = 0;
    const cacheKey = snapshotCacheKey(referenceValue);
    activeSnapshotCacheKeys.set(cacheKey, (activeSnapshotCacheKeys.get(cacheKey) || 0) + 1);

    const releaseSnapshotKey = () => {
        const remaining = (activeSnapshotCacheKeys.get(cacheKey) || 1) - 1;
        if (remaining > 0) activeSnapshotCacheKeys.set(cacheKey, remaining);
        else activeSnapshotCacheKeys.delete(cacheKey);
    };

    const activeSubscriptionCount = () =>
        [...activeSnapshotCacheKeys.values()].reduce((total, count) => total + count, 0);

    const subscriptionId = Symbol(cacheKey);

    const scheduleRead = delayMs => {
        if (!active) return;
        if (pollTimer !== null) clearTimeout(pollTimer);
        pollTimer = setTimeout(() => {
            pollTimer = null;
            void read();
        }, Math.max(0, delayMs));
    };

    activeSnapshotRefreshers.set(subscriptionId, delayMs => {
        const cooldownRemaining = Math.max(retryAfterMs, rateLimitRetryAt - Date.now());
        scheduleRead(Math.max(delayMs, cooldownRemaining));
    });

    const onLocalWrite = event => {
        if (!active || !writeAffectsSnapshot(referenceValue, event.detail?.paths)) return;
        const cooldownRemaining = rateLimitRetryAt - Date.now();
        if (cooldownRemaining > 0) {
            if (pollTimer === null) {
                scheduleRead(getSnapshotPollDelayMs(activeSubscriptionCount(), cooldownRemaining));
            }
            return;
        }
        if (pollTimer !== null) clearTimeout(pollTimer);
        pollTimer = null;
        void read();
    };

    portalWriteEvents.addEventListener("portal:write-queued", onLocalWrite);
    portalWriteEvents.addEventListener("portal:write-committed", onLocalWrite);
    portalWriteEvents.addEventListener("portal:write-synced", onLocalWrite);

    const read = async () => {
        if (!active) return;
        if (readInProgress) {
            readAgain = true;
            return;
        }
        readInProgress = true;
        try {
            const snapshot = referenceValue.__neonKind === "document"
                ? await getDoc(referenceValue)
                : await getDocs(referenceValue.__neonKind === "collection" ? query(referenceValue) : referenceValue);
            retryAfterMs = 0;
            rateLimitRetryCount = 0;
            rateLimitRetryAt = 0;
            consecutiveReadErrors = 0;
            const fingerprint = JSON.stringify(snapshot instanceof DocumentSnapshot
                ? { exists: snapshot.exists(), data: snapshot.data(), revision: snapshot.revision, fromCache: snapshot.metadata.fromCache }
                : {
                    docs: snapshot.docs.map(document => ({
                        id: document.id,
                        data: document.data(),
                        revision: document.revision,
                        hasPendingWrites: document.metadata.hasPendingWrites
                    })),
                    fromCache: snapshot.metadata.fromCache,
                    hasPendingWrites: snapshot.metadata.hasPendingWrites
                });
            if (fingerprint !== previousFingerprint && active) {
                previousFingerprint = fingerprint;
                lastErrorSignature = "";
                next(snapshot);
            }
        } catch (caught) {
            consecutiveReadErrors += 1;
            if (caught?.status === 429) {
                retryAfterMs = getRateLimitRetryDelayMs(caught.retryAfterMs, rateLimitRetryCount);
                rateLimitRetryCount += 1;
                rateLimitRetryAt = Date.now() + retryAfterMs;
            } else if (canUseCachedRead(caught) && caught?.status < 500) {
                retryAfterMs = 0;
                rateLimitRetryCount = 0;
                rateLimitRetryAt = 0;
            } else {
                const exponent = Math.min(consecutiveReadErrors - 1, 4);
                const initialDelay = caught?.status >= 500 ? 30_000 : POLL_INTERVAL_MS;
                retryAfterMs = Math.min(MAX_SNAPSHOT_ERROR_RETRY_MS, initialDelay * 2 ** exponent);
                rateLimitRetryAt = 0;
            }
            if (active) {
                const signature = `${caught?.status || ""}:${caught?.code || ""}:${caught?.message || ""}`;
                if (signature !== lastErrorSignature) {
                    lastErrorSignature = signature;
                    error?.(caught);
                }
            }
        } finally {
            readInProgress = false;
        }
        if (active && readAgain) {
            readAgain = false;
            const cooldownRemaining = rateLimitRetryAt - Date.now();
            if (cooldownRemaining > 0) {
                scheduleRead(getSnapshotPollDelayMs(activeSubscriptionCount(), cooldownRemaining));
            } else {
                void read();
            }
        } else if (active) {
            const cooldownRemaining = Math.max(retryAfterMs, rateLimitRetryAt - Date.now());
            scheduleRead(getSnapshotPollDelayMs(activeSubscriptionCount(), cooldownRemaining));
        }
    };
    void read();
    return () => {
        if (!active) return;
        active = false;
        if (pollTimer !== null) clearTimeout(pollTimer);
        pollTimer = null;
        releaseSnapshotKey();
        activeSnapshotRefreshers.delete(subscriptionId);
        portalWriteEvents.removeEventListener("portal:write-queued", onLocalWrite);
        portalWriteEvents.removeEventListener("portal:write-committed", onLocalWrite);
        portalWriteEvents.removeEventListener("portal:write-synced", onLocalWrite);
    };
}

function makeTransform(name, fields = {}) {
    return { __neonFieldTransform: name, ...fields };
}

export function serverTimestamp() { return makeTransform("serverTimestamp"); }
export function deleteField() { return makeTransform("deleteField"); }
export function increment(amount) { return makeTransform("increment", { amount }); }
export function arrayUnion(...values) { return makeTransform("arrayUnion", { values: serializeValue(values) }); }
export function arrayRemove(...values) { return makeTransform("arrayRemove", { values: serializeValue(values) }); }

export function writeBatch(firestore) {
    const config = databaseConfig(firestore);
    const writes = [];
    return {
        set(documentRef, data, options = {}) {
            writes.push({ type: "set", path: documentRef.path, data: serializeValue(data), merge: options.merge === true });
            return this;
        },
        update(documentRef, data) {
            writes.push({ type: "update", path: documentRef.path, data: serializeValue(data) });
            return this;
        },
        delete(documentRef) {
            writes.push({ type: "delete", path: documentRef.path });
            return this;
        },
        async commit() {
            return databaseRequest(config, { action: "batch", writes });
        }
    };
}

export async function runTransaction(firestore, updateFunction, options = {}) {
    const config = databaseConfig(firestore);
    const maxAttempts = Number.isInteger(options.maxAttempts) ? Math.min(Math.max(options.maxAttempts, 1), 10) : 5;
    let lastConflict;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const readVersions = new Map();
        const collectionVersions = new Map();
        const writes = [];
        let hasWritten = false;
        const transaction = {
            async get(referenceValue) {
                if (hasWritten) throw new Error("Transaktions-Reads müssen vor Writes erfolgen.");
                if (referenceValue.__neonKind === "document") {
                    const snapshot = await getDoc(referenceValue);
                    readVersions.set(snapshot.ref.path, snapshot.revision);
                    return snapshot;
                }
                const snapshot = await getDocs(referenceValue.__neonKind === "collection" ? query(referenceValue) : referenceValue);
                for (const document of snapshot.docs) readVersions.set(document.ref.path, document.revision);
                collectionVersions.set(referenceValue.path, snapshot.collectionRevision);
                return snapshot;
            },
            set(documentRef, data, writeOptions = {}) {
                hasWritten = true;
                writes.push({ type: "set", path: documentRef.path, data: serializeValue(data), merge: writeOptions.merge === true });
                return this;
            },
            update(documentRef, data) {
                hasWritten = true;
                writes.push({ type: "update", path: documentRef.path, data: serializeValue(data) });
                return this;
            },
            delete(documentRef) {
                hasWritten = true;
                writes.push({ type: "delete", path: documentRef.path });
                return this;
            }
        };

        const result = await updateFunction(transaction);
        try {
            await databaseRequest(config, {
                action: "transaction",
                readVersions: [...readVersions].map(([path, revision]) => ({ path, revision })),
                collectionVersions: [...collectionVersions].map(([path, revision]) => ({ path, revision })),
                writes
            });
            return result;
        } catch (error) {
            if (error.code !== "firestore/aborted") throw error;
            lastConflict = error;
        }
    }
    throw lastConflict || Object.assign(new Error("Transaktion konnte nicht abgeschlossen werden"), { code: "firestore/aborted" });
}