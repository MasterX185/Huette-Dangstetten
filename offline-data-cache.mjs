const DATABASE_NAME = "huettenportal-offline-data";
const DATABASE_VERSION = 2;
const STORE_NAME = "records";
const MUTATION_STORE_NAME = "mutations";
const LAST_SYNC_KEY_PREFIX = "portal-offline-sync:";
const USER_INDEX = "byUser";
const MAX_CACHE_RECORDS = 500;
const MAX_CACHE_RECORD_BYTES = 8 * 1024 * 1024;
const MAX_USER_CACHE_BYTES = 32 * 1024 * 1024;

let databasePromise;

function openDatabase() {
    if (!globalThis.indexedDB) return Promise.resolve(null);
    if (!databasePromise) {
        databasePromise = new Promise((resolve, reject) => {
            const request = globalThis.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
            request.onupgradeneeded = () => {
                const database = request.result;
                if (!database.objectStoreNames.contains(STORE_NAME)) {
                    const store = database.createObjectStore(STORE_NAME, { keyPath: "key" });
                    store.createIndex(USER_INDEX, "uid", { unique: false });
                }
                if (!database.objectStoreNames.contains(MUTATION_STORE_NAME)) {
                    const store = database.createObjectStore(MUTATION_STORE_NAME, { keyPath: "id" });
                    store.createIndex(USER_INDEX, "uid", { unique: false });
                }
            };
            request.onsuccess = () => {
                const database = request.result;
                database.onversionchange = () => {
                    database.close();
                    databasePromise = null;
                };
                resolve(database);
            };
            request.onerror = () => reject(request.error);
        }).catch(() => {
            databasePromise = null;
            return null;
        });
    }
    return databasePromise;
}

function cacheKey(uid, key) {
    return JSON.stringify([uid, key]);
}

export async function getCachedRead(uid, key) {
    if (!uid || !key) return null;
    const database = await openDatabase();
    if (!database) return null;

    return new Promise(resolve => {
        let transaction;
        try {
            transaction = database.transaction(STORE_NAME, "readonly");
            const request = transaction.objectStore(STORE_NAME).get(cacheKey(uid, key));
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => resolve(null);
            transaction.onabort = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

export async function getCachedReads(uid) {
    if (!uid) return [];
    const database = await openDatabase();
    if (!database) return [];

    return new Promise(resolve => {
        let transaction;
        try {
            transaction = database.transaction(STORE_NAME, "readonly");
            const request = transaction.objectStore(STORE_NAME).index(USER_INDEX).getAll(uid);
            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => resolve([]);
            transaction.onabort = () => resolve([]);
        } catch {
            resolve([]);
        }
    });
}

export async function setCachedRead(uid, key, value, details = {}) {
    if (!uid || !key) return false;
    let serializedSize;
    try {
        serializedSize = new TextEncoder().encode(JSON.stringify(value)).byteLength;
    } catch {
        return false;
    }
    if (serializedSize > MAX_CACHE_RECORD_BYTES) return false;

    const database = await openDatabase();
    if (!database) return false;

    return new Promise(resolve => {
        let transaction;
        try {
            transaction = database.transaction(STORE_NAME, "readwrite");
            const store = transaction.objectStore(STORE_NAME);
            store.put({
                key: cacheKey(uid, key),
                uid,
                cacheKey: key,
                value,
                kind: details.kind || "query",
                path: details.path || "",
                collectionPath: details.collectionPath || "",
                filters: Array.isArray(details.filters) ? details.filters : [],
                orderBy: Array.isArray(details.orderBy) ? details.orderBy : [],
                limit: details.limit ?? null,
                cursor: details.cursor || null,
                size: serializedSize,
                updatedAt: Date.now()
            });

            const request = store.index(USER_INDEX).getAll(uid);
            request.onsuccess = () => {
                const records = request.result.sort((left, right) => left.updatedAt - right.updatedAt);
                let totalBytes = records.reduce((sum, record) => sum + record.size, 0);
                let recordCount = records.length;
                for (const record of records) {
                    if (recordCount <= MAX_CACHE_RECORDS && totalBytes <= MAX_USER_CACHE_BYTES) break;
                    store.delete(record.key);
                    recordCount -= 1;
                    totalBytes -= record.size;
                }
            };
            transaction.oncomplete = () => resolve(true);
            transaction.onerror = () => resolve(false);
            transaction.onabort = () => resolve(false);
        } catch {
            try { transaction?.abort(); } catch { /* The transaction may already be finished. */ }
            resolve(false);
        }
    });
}

export async function invalidateCachedReads(uid, documentPaths) {
    if (!uid || !Array.isArray(documentPaths) || documentPaths.length === 0) return;
    const database = await openDatabase();
    if (!database) return;

    const paths = new Set(documentPaths.filter(path => typeof path === "string" && path));
    const collections = new Set([...paths].map(path => path.split("/").slice(0, -1).join("/")));
    if (paths.size === 0) return;

    await new Promise(resolve => {
        let transaction;
        try {
            transaction = database.transaction(STORE_NAME, "readwrite");
            const store = transaction.objectStore(STORE_NAME);
            const request = store.index(USER_INDEX).getAll(uid);
            request.onsuccess = () => {
                for (const record of request.result) {
                    if ((record.kind === "document" && paths.has(record.path)) ||
                        (record.kind === "query" && collections.has(record.collectionPath))) {
                        store.delete(record.key);
                    }
                }
            };
            transaction.oncomplete = resolve;
            transaction.onerror = resolve;
            transaction.onabort = resolve;
        } catch {
            resolve();
        }
    });
}

export async function invalidateCachedMediaReferences(uid, canonicalPath) {
    if (!uid || typeof canonicalPath !== "string" || !canonicalPath.startsWith("/")) return 0;
    const database = await openDatabase();
    if (!database) return 0;

    return new Promise(resolve => {
        let transaction;
        let removed = 0;
        try {
            transaction = database.transaction(STORE_NAME, "readwrite");
            const store = transaction.objectStore(STORE_NAME);
            const request = store.index(USER_INDEX).getAll(uid);
            request.onsuccess = () => {
                for (const record of request.result) {
                    let serialized;
                    try {
                        serialized = JSON.stringify(record.value);
                    } catch {
                        continue;
                    }
                    if (serialized?.includes(canonicalPath)) {
                        store.delete(record.key);
                        removed += 1;
                    }
                }
            };
            transaction.oncomplete = () => resolve(removed);
            transaction.onerror = () => resolve(0);
            transaction.onabort = () => resolve(0);
        } catch {
            resolve(0);
        }
    });
}

export async function enqueuePendingMutation(uid, payload) {
    if (!uid || !payload?.requestId) throw new TypeError("Für eine Offlineänderung werden Nutzer und Request-ID benötigt.");
    const database = await openDatabase();
    if (!database) throw new Error("Lokaler Speicher ist nicht verfügbar; Änderung wurde nicht vorgemerkt.");

    const id = cacheKey(uid, payload.requestId);
    return new Promise((resolve, reject) => {
        let transaction;
        try {
            transaction = database.transaction(MUTATION_STORE_NAME, "readwrite");
            const createdAt = Date.now();
            transaction.objectStore(MUTATION_STORE_NAME).put({
                id,
                uid,
                requestId: payload.requestId,
                payload,
                status: "pending",
                attempts: 0,
                endpoint: diagnosticEndpointForMutation(payload),
                lastAttemptAt: null,
                commitConfirmed: false,
                createdAt,
                updatedAt: createdAt
            });
            transaction.oncomplete = () => resolve(true);
            transaction.onerror = () => reject(transaction.error || new Error("Offlineänderung konnte nicht gespeichert werden."));
            transaction.onabort = () => reject(transaction.error || new Error("Offlineänderung konnte nicht gespeichert werden."));
        } catch (error) {
            try { transaction?.abort(); } catch { /* The transaction may already be finished. */ }
            reject(error);
        }
    });
}

export async function getPendingMutations(uid) {
    if (!uid) return [];
    const database = await openDatabase();
    if (!database) return [];

    return new Promise(resolve => {
        let transaction;
        try {
            transaction = database.transaction(MUTATION_STORE_NAME, "readonly");
            const request = transaction.objectStore(MUTATION_STORE_NAME).index(USER_INDEX).getAll(uid);
            request.onsuccess = () => resolve(request.result.sort((left, right) => left.createdAt - right.createdAt));
            request.onerror = () => resolve([]);
            transaction.onabort = () => resolve([]);
        } catch {
            resolve([]);
        }
    });
}

export async function getPendingMutationCount(uid) {
    return (await getPendingMutations(uid)).length;
}

export async function getOfflineSyncDiagnostics(uid) {
    if (!uid) return { storageAvailable: false, pendingCount: 0, syncingCount: 0, failedCount: 0, oldestPendingAt: null, lastFailure: null, lastSuccessfulAt: null };
    const database = await openDatabase();
    if (!database) return { storageAvailable: false, pendingCount: 0, syncingCount: 0, failedCount: 0, oldestPendingAt: null, lastFailure: null, lastSuccessfulAt: getOfflineLastSuccessfulAt(uid) };

    const mutations = await new Promise(resolve => {
        try {
            const transaction = database.transaction(MUTATION_STORE_NAME, "readonly");
            const request = transaction.objectStore(MUTATION_STORE_NAME).index(USER_INDEX).getAll(uid);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => resolve(null);
            transaction.onabort = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
    if (!Array.isArray(mutations)) return { storageAvailable: false, pendingCount: 0, syncingCount: 0, failedCount: 0, oldestPendingAt: null, lastFailure: null, lastSuccessfulAt: getOfflineLastSuccessfulAt(uid) };

    const pending = mutations.filter(mutation => mutation.status !== "completed");
    const failed = pending.filter(mutation => mutation.status === "blocked");
    const latestFailure = failed.slice().sort((left, right) => (right.updatedAt || right.createdAt) - (left.updatedAt || left.createdAt))[0];
    const oldestPending = pending.slice().sort((left, right) => (left.createdAt || 0) - (right.createdAt || 0))[0];
    return {
        storageAvailable: true,
        pendingCount: pending.length,
        syncingCount: pending.filter(mutation => mutation.status === "sending").length,
        failedCount: failed.length,
        oldestPendingAt: pending.length ? Math.min(...pending.map(mutation => mutation.createdAt || Date.now())) : null,
        oldestPendingOperation: oldestPending ? mutationDiagnosticSummary(oldestPending) : null,
        lastFailure: latestFailure ? {
            ...mutationDiagnosticSummary(latestFailure),
            operationType: latestFailure.payload?.action || "unknown",
            module: diagnosticModuleForMutation(latestFailure.payload),
            attempts: Number.isSafeInteger(latestFailure.attempts) ? latestFailure.attempts : 0,
            status: Number.isInteger(latestFailure.lastStatus) ? latestFailure.lastStatus : null,
            errorCategory: diagnosticErrorCategory(latestFailure),
            lastError: diagnosticErrorMessage(latestFailure)
        } : null,
        lastSuccessfulAt: getOfflineLastSuccessfulAt(uid)
    };
}

function mutationDiagnosticSummary(mutation) {
    return {
        operationId: mutation.requestId || "",
        category: diagnosticModuleForMutation(mutation.payload),
        createdAt: Number.isFinite(mutation.createdAt) ? mutation.createdAt : null,
        lastAttemptAt: Number.isFinite(mutation.lastAttemptAt) ? mutation.lastAttemptAt : null,
        status: mutation.status || "pending",
        endpoint: mutation.endpoint || diagnosticEndpointForMutation(mutation.payload),
        commitConfirmed: mutation.commitConfirmed === true
    };
}

function diagnosticEndpointForMutation(payload) {
    if (payload?.queueType === "calendar") return "/calendar-events";
    if (payload?.action === "notify") return "/notify";
    if (["write", "batch", "transaction"].includes(payload?.action)) return "/database";
    return "unbekannt";
}

function diagnosticModuleForMutation(payload) {
    const paths = payload?.write?.path ? [payload.write.path] : Array.isArray(payload?.writes) ? payload.writes.map(write => write?.path) : [];
    if (paths.some(path => /^users\//.test(path || ""))) return "Profil/Einstellungen";
    if (paths.some(path => /^(?:chatRooms|chatMessages|chatPolls|chatReactions|messages)\//.test(path || ""))) return "Chat";
    if (paths.some(path => /^(?:eventRequests|events|invitations)\//.test(path || ""))) return "Events";
    if (paths.some(path => /^supportTickets\//.test(path || ""))) return "Support";
    if (payload?.queueType === "calendar") return "Kalender";
    if (payload?.action === "notify") return "Benachrichtigungen";
    return "Portal-Daten";
}

function diagnosticErrorCategory(mutation) {
    if (mutation.lastStatus === 401) return "Anmeldung erneuern";
    if (mutation.lastStatus === 403) return "Berechtigung fehlt";
    if (mutation.lastStatus === 409) return "Datenkonflikt";
    if (mutation.lastStatus === 429) return "Anfragelimit erreicht";
    if (mutation.lastStatus === 412 && mutation.lastError?.includes("0007_offline_mutation_receipts.sql")) return "Datenbankmigration fehlt";
    if (mutation.lastStatus >= 500) return "Portaldienst vorübergehend nicht verfügbar";
    if (mutation.retryExhausted) return "Automatische Wiederholung ausgeschöpft";
    return "Änderung konnte nicht bestätigt werden";
}

function diagnosticErrorMessage(mutation) {
    if (mutation.lastStatus === 412 && mutation.lastError?.includes("0007_offline_mutation_receipts.sql")) {
        return "Erforderliche Datenbankmigration 0007 fehlt.";
    }
    return diagnosticErrorCategory(mutation);
}

function getOfflineLastSuccessfulAt(uid) {
    try {
        const value = Number(globalThis.localStorage?.getItem(`${LAST_SYNC_KEY_PREFIX}${uid}`));
        return Number.isFinite(value) && value > 0 ? value : null;
    } catch {
        return null;
    }
}

export function recordOfflineSyncSuccess(uid, committedAt) {
    if (!uid || !Number.isFinite(Date.parse(committedAt))) return false;
    try {
        if (!globalThis.localStorage) return false;
        globalThis.localStorage.setItem(`${LAST_SYNC_KEY_PREFIX}${uid}`, String(Date.parse(committedAt)));
        return true;
    } catch {
        return false;
    }
}

export async function updatePendingMutation(uid, requestId, changes) {
    if (!uid || !requestId) return false;
    const database = await openDatabase();
    if (!database) return false;

    return new Promise(resolve => {
        let transaction;
        try {
            transaction = database.transaction(MUTATION_STORE_NAME, "readwrite");
            const store = transaction.objectStore(MUTATION_STORE_NAME);
            const request = store.get(cacheKey(uid, requestId));
            request.onsuccess = () => {
                if (request.result) store.put({ ...request.result, ...changes, updatedAt: Date.now() });
            };
            transaction.oncomplete = () => resolve(true);
            transaction.onerror = () => resolve(false);
            transaction.onabort = () => resolve(false);
        } catch {
            resolve(false);
        }
    });
}

export async function removePendingMutation(uid, requestId) {
    if (!uid || !requestId) return false;
    const database = await openDatabase();
    if (!database) return false;

    return new Promise(resolve => {
        let transaction;
        try {
            transaction = database.transaction(MUTATION_STORE_NAME, "readwrite");
            transaction.objectStore(MUTATION_STORE_NAME).delete(cacheKey(uid, requestId));
            transaction.oncomplete = () => resolve(true);
            transaction.onerror = () => resolve(false);
            transaction.onabort = () => resolve(false);
        } catch {
            resolve(false);
        }
    });
}

export async function retryPendingMutations(uid) {
    const mutations = await getPendingMutations(uid);
    await Promise.all(mutations.map(mutation => updatePendingMutation(uid, mutation.requestId, {
        status: "pending",
        attempts: 0,
        lastError: "",
        lastStatus: null,
        retryExhausted: false
    })));
    return mutations.length;
}

export async function clearOfflineUserCache(uid) {
    if (!uid) return;
    const database = await openDatabase();
    if (!database) return;

    await new Promise(resolve => {
        let transaction;
        try {
            transaction = database.transaction(STORE_NAME, "readwrite");
            const store = transaction.objectStore(STORE_NAME);
            const request = store.index(USER_INDEX).getAll(uid);
            request.onsuccess = () => request.result.forEach(record => store.delete(record.key));
            transaction.oncomplete = resolve;
            transaction.onerror = resolve;
            transaction.onabort = resolve;
        } catch {
            resolve();
        }
    });
}