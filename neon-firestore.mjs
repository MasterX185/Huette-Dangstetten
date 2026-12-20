const DEFAULT_DATABASE_ENDPOINT = "https://huettenportal-image-worker.j-s-schulze.workers.dev/database";
const POLL_INTERVAL_MS = 5000;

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

async function databaseRequest(firestore, payload) {
    const currentUser = firestore.auth?.currentUser;
    if (!currentUser || typeof currentUser.getIdToken !== "function") {
        throw Object.assign(new Error("Du musst angemeldet sein."), { code: "firestore/unauthenticated" });
    }
    const token = await currentUser.getIdToken();
    const response = await fetch(firestore.endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(result.error || `Datenbankanfrage fehlgeschlagen (HTTP ${response.status})`);
        error.code = response.status === 401 ? "firestore/unauthenticated" :
            response.status === 403 ? "firestore/permission-denied" :
                response.status === 409 ? "firestore/aborted" : "firestore/unavailable";
        error.conflict = response.status === 409 && result.conflict === true;
        throw error;
    }
    return result;
}

export class DocumentSnapshot {
    constructor(firestore, document, path = document?.path || "") {
        this.ref = reference("document", firestore, path);
        this.id = document?.id || path.split("/").at(-1);
        this.revision = document?.revision ?? null;
        this._data = document ? deserializeValue(document.data) : undefined;
        this.metadata = { hasPendingWrites: false, fromCache: false };
    }

    exists() { return this._data !== undefined; }
    data() { return this._data; }
    get(fieldPath) { return fieldPath.split(".").reduce((value, key) => value?.[key], this._data); }
}

export class QuerySnapshot {
    constructor(firestore, result) {
        this.docs = result.documents.map(document => new DocumentSnapshot(firestore, document));
        this.size = this.docs.length;
        this.empty = this.size === 0;
        this.collectionRevision = result.collectionRevision;
        this.metadata = { hasPendingWrites: false, fromCache: false };
    }

    forEach(callback) { this.docs.forEach(callback); }
}

async function readQuery(queryRef) {
    const result = await databaseRequest(queryRef.firestore, {
        action: "query",
        collectionPath: queryRef.path,
        filters: queryRef.filters,
        orderBy: queryRef.orderBy,
        limit: queryRef.limit,
        cursor: queryRef.cursor
    });
    return new QuerySnapshot(queryRef.firestore, result);
}

export async function getDoc(documentRef) {
    const result = await databaseRequest(documentRef.firestore, { action: "get", path: documentRef.path });
    return new DocumentSnapshot(documentRef.firestore, result.document, documentRef.path);
}

export async function getDocs(queryRef) {
    return readQuery(queryRef.__neonKind === "collection" ? query(queryRef) : queryRef);
}

export async function getCountFromServer(queryRef) {
    const snapshot = await getDocs(queryRef);
    return { data: () => ({ count: snapshot.size }) };
}

export async function setDoc(documentRef, data, options = {}) {
    await databaseRequest(documentRef.firestore, {
        action: "write",
        write: { type: "set", path: documentRef.path, data: serializeValue(data), merge: options.merge === true }
    });
}

export async function updateDoc(documentRef, data) {
    await databaseRequest(documentRef.firestore, {
        action: "write",
        write: { type: "update", path: documentRef.path, data: serializeValue(data) }
    });
}

export async function deleteDoc(documentRef) {
    await databaseRequest(documentRef.firestore, { action: "write", write: { type: "delete", path: documentRef.path } });
}

export async function addDoc(collectionRef, data) {
    const documentRef = doc(collectionRef);
    await setDoc(documentRef, data);
    return documentRef;
}

export function onSnapshot(referenceValue, next, error) {
    let active = true;
    let previousFingerprint = null;
    const read = async () => {
        try {
            const snapshot = referenceValue.__neonKind === "document"
                ? await getDoc(referenceValue)
                : await getDocs(referenceValue.__neonKind === "collection" ? query(referenceValue) : referenceValue);
            const fingerprint = JSON.stringify(snapshot instanceof DocumentSnapshot
                ? { exists: snapshot.exists(), data: snapshot.data(), revision: snapshot.revision }
                : { docs: snapshot.docs.map(document => ({ id: document.id, data: document.data(), revision: document.revision })) });
            if (fingerprint !== previousFingerprint && active) {
                previousFingerprint = fingerprint;
                next(snapshot);
            }
        } catch (caught) {
            if (active) {
                active = false;
                error?.(caught);
            }
        }
        if (active) setTimeout(read, POLL_INTERVAL_MS);
    };
    void read();
    return () => { active = false; };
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
            await databaseRequest(config, { action: "batch", writes });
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