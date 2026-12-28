import { neon } from "@neondatabase/serverless";
import { decodeChatRoomPathSegment, encodeChatRoomPathSegment } from "./chat-room-path.js";

const DOCUMENT_COLUMNS = "document_path, collection_path, document_id, data, revision, updated_at";
const MAX_DOCUMENT_BYTES = 1_048_576;
const MAX_COLLECTION_SIZE = 5000;

export function documentPathParts(path) {
    if (typeof path !== "string" || path.length > 1500 || path.startsWith("/") || path.endsWith("/")) {
        throw new TypeError("Ungültiger Dokumentpfad");
    }

    const segments = path.split("/");
    if (segments.length < 2 || segments.length % 2 !== 0 || segments.some(segment => !segment || segment === "." || segment === ".." || segment.includes("\0"))) {
        throw new TypeError("Ungültiger Dokumentpfad");
    }

    return {
        collectionPath: segments.slice(0, -1).join("/"),
        documentId: segments.at(-1)
    };
}

export function normalizeCollectionPath(path) {
    if (typeof path !== "string" || path.length > 1500 || path.startsWith("/") || path.endsWith("/")) {
        throw new TypeError("Ungültiger Collection-Pfad");
    }

    const segments = path.split("/");
    if (segments.length < 1 || segments.length % 2 !== 1 || segments.some(segment => !segment || segment === "." || segment === ".." || segment.includes("\0"))) {
        throw new TypeError("Ungültiger Collection-Pfad");
    }

    return path;
}

function serializeDocumentData(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new TypeError("Dokumentdaten müssen ein Objekt sein");
    }

    let serialized;
    try {
        serialized = JSON.stringify(data);
    } catch {
        throw new TypeError("Dokumentdaten sind nicht serialisierbar");
    }
    if (serialized === undefined || new TextEncoder().encode(serialized).byteLength > MAX_DOCUMENT_BYTES) {
        throw new TypeError("Dokumentdaten überschreiten die erlaubte Größe");
    }

    return serialized;
}

function mapDocument(row) {
    if (!row) return null;
    return {
        path: row.document_path,
        collectionPath: row.collection_path,
        id: row.document_id,
        data: row.data,
        revision: Number(row.revision),
        updatedAt: row.updated_at
    };
}

function valueAtPath(data, fieldPath) {
    if (fieldPath === "__name__") return data.id;
    return fieldPath.split(".").reduce((value, key) => value?.[key], data.data);
}

function timestampParts(value) {
    if (typeof value !== "string") return null;
    const match = value.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d+))?(?:Z|[+-]\d{2}:?\d{2})$/);
    if (!match) return null;
    const millis = Date.parse(value);
    if (!Number.isFinite(millis)) return null;
    const nanoseconds = match[1] ? Number(match[1].padEnd(9, "0").slice(0, 9)) : new Date(millis).getUTCMilliseconds() * 1_000_000;
    return [Math.floor(millis / 1000), nanoseconds];
}

function valuesEqual(left, right, fieldPath = "") {
    if (/(?:At|Timestamp|_at)$/i.test(fieldPath)) {
        const leftParts = timestampParts(left);
        const rightParts = timestampParts(right);
        if (leftParts && rightParts) return leftParts[0] === rightParts[0] && leftParts[1] === rightParts[1];
    }
    if (Object.is(left, right)) return true;
    if (left === undefined || right === undefined || left === null || right === null) return false;
    return JSON.stringify(left) === JSON.stringify(right);
}

function compareValues(left, right, fieldPath = "") {
    if (left === right) return 0;
    if (left === undefined || left === null) return -1;
    if (right === undefined || right === null) return 1;
    if (/(?:At|Timestamp|_at)$/i.test(fieldPath)) {
        const leftParts = timestampParts(left);
        const rightParts = timestampParts(right);
        if (leftParts && rightParts) return leftParts[0] - rightParts[0] || leftParts[1] - rightParts[1];
    }
    if (typeof left === "number" && typeof right === "number") return left - right;
    if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
    if (typeof left === "string" && typeof right === "string") return left < right ? -1 : 1;
    const leftSerialized = JSON.stringify(left);
    const rightSerialized = JSON.stringify(right);
    return leftSerialized < rightSerialized ? -1 : leftSerialized > rightSerialized ? 1 : 0;
}

function matchesFilter(document, filter) {
    const actual = valueAtPath(document, filter.field);
    const expected = filter.value;
    switch (filter.op) {
        case "==": return valuesEqual(actual, expected, filter.field);
        case "!=": return actual !== undefined && !valuesEqual(actual, expected, filter.field);
        case "<": return actual !== undefined && compareValues(actual, expected, filter.field) < 0;
        case "<=": return actual !== undefined && compareValues(actual, expected, filter.field) <= 0;
        case ">": return actual !== undefined && compareValues(actual, expected, filter.field) > 0;
        case ">=": return actual !== undefined && compareValues(actual, expected, filter.field) >= 0;
        case "array-contains": return Array.isArray(actual) && actual.some(value => valuesEqual(value, expected, filter.field));
        case "array-contains-any": return Array.isArray(actual) && Array.isArray(expected) && actual.some(value => expected.some(candidate => valuesEqual(value, candidate, filter.field)));
        case "in": return Array.isArray(expected) && expected.some(candidate => valuesEqual(actual, candidate, filter.field));
        case "not-in": return actual !== undefined && Array.isArray(expected) && !expected.some(candidate => valuesEqual(actual, candidate, filter.field));
        default: throw new TypeError(`Nicht unterstützter Firestore-Filter: ${filter.op}`);
    }
}

function compareDocuments(left, right, orderBy) {
    for (const order of orderBy) {
        const comparison = compareValues(valueAtPath(left, order.field), valueAtPath(right, order.field), order.field);
        if (comparison) return order.direction === "desc" ? -comparison : comparison;
    }
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function isAfterCursor(document, cursor, orderBy) {
    if (cursor.path === document.path) return false;
    if (!orderBy.length) return document.id > cursor.id;
    const cursorDocument = { ...cursor, data: cursor.data || {} };
    return compareDocuments(document, cursorDocument, orderBy) > 0;
}

export function createPortalStore(env, createSql = neon) {
    if (typeof env?.DATABASE_URL !== "string" || !env.DATABASE_URL.trim()) {
        throw new Error("DATABASE_URL ist im Worker nicht konfiguriert");
    }
    const sql = createSql(env.DATABASE_URL);

    return {
        async get(path) {
            documentPathParts(path);
            const rows = await sql.query(
                `SELECT ${DOCUMENT_COLUMNS} FROM portal_documents WHERE document_path = $1`,
                [path]
            );
            return mapDocument(rows[0]);
        },

        async list(collectionPath, limit = MAX_COLLECTION_SIZE) {
            normalizeCollectionPath(collectionPath);
            if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COLLECTION_SIZE) {
                throw new RangeError(`limit muss zwischen 1 und ${MAX_COLLECTION_SIZE} liegen`);
            }
            const rows = await sql.query(
                `SELECT ${DOCUMENT_COLUMNS} FROM portal_documents WHERE collection_path = $1 ORDER BY document_id ASC LIMIT $2`,
                [collectionPath, limit]
            );
            return rows.map(mapDocument);
        },

        async listSubcollectionDocuments(rootCollection, subcollection, limit = MAX_COLLECTION_SIZE) {
            if (typeof rootCollection !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(rootCollection) ||
                typeof subcollection !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(subcollection)) {
                throw new TypeError("Ungültiger Unterbereich");
            }
            if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COLLECTION_SIZE) {
                throw new RangeError(`limit muss zwischen 1 und ${MAX_COLLECTION_SIZE} liegen`);
            }
            const rows = await sql.query(
                `SELECT ${DOCUMENT_COLUMNS} FROM portal_documents
                 WHERE collection_path LIKE $1 AND array_length(string_to_array(collection_path, '/'), 1) = 3
                    AND split_part(collection_path, '/', 1) = $2 AND split_part(collection_path, '/', 3) = $3
                 ORDER BY collection_path ASC, document_id ASC LIMIT $4`,
                [`${rootCollection}/%/${subcollection}`, rootCollection, subcollection, limit]
            );
            return rows.map(mapDocument);
        },

        async findMediaReferences(canonicalPath, limit = 10001) {
            if (typeof canonicalPath !== "string" || !/^\/(?:photo|media)\//.test(canonicalPath) ||
                !Number.isInteger(limit) || limit < 1 || limit > 10001) {
                throw new TypeError("Ungültiger Medienverweis");
            }
            const rows = await sql.query(
                `SELECT DISTINCT ${DOCUMENT_COLUMNS.split(", ").map(column => `document.${column}`).join(", ")}
                 FROM media_references AS reference
                 JOIN portal_documents AS document ON document.document_path = reference.document_path
                 WHERE reference.canonical_path = $1
                 ORDER BY document.document_path ASC LIMIT $2`,
                [canonicalPath, limit]
            );
            return rows.map(mapDocument);
        },

        async getCollectionRevision(collectionPath) {
            normalizeCollectionPath(collectionPath);
            const rows = await sql.query(
                "SELECT revision FROM portal_collection_versions WHERE collection_path = $1",
                [collectionPath]
            );
            return Number(rows[0]?.revision || 0);
        },

        async query(collectionPath, { filters = [], orderBy = [], limit = MAX_COLLECTION_SIZE, cursor = null, knownCollectionRevision = null } = {}) {
            normalizeCollectionPath(collectionPath);
            if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COLLECTION_SIZE) {
                throw new RangeError(`limit muss zwischen 1 und ${MAX_COLLECTION_SIZE} liegen`);
            }
            if (!Array.isArray(filters) || filters.length > 10 || !Array.isArray(orderBy) || orderBy.length > 3) {
                throw new TypeError("Ungültige Firestore-Abfrage");
            }
            for (const filter of filters) {
                if (!filter || typeof filter.field !== "string" || !/^(?:__name__|[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)$/.test(filter.field)) {
                    throw new TypeError("Ungültiger Firestore-Abfragepfad");
                }
            }
            for (const order of orderBy) {
                if (!order || typeof order.field !== "string" || !/^(?:__name__|[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)$/.test(order.field) || !["asc", "desc"].includes(order.direction)) {
                    throw new TypeError("Ungültige Firestore-Sortierung");
                }
            }
            if (cursor && (typeof cursor.path !== "string" || typeof cursor.id !== "string")) {
                throw new TypeError("Ungültiger Firestore-Cursor");
            }

            const isPublicBlogQuery = collectionPath === "blogs" && filters.length === 0 && orderBy.length === 1 &&
                orderBy[0].field === "createdAt" && orderBy[0].direction === "desc";
            if (isPublicBlogQuery) {
                const collectionRevision = await this.getCollectionRevision(collectionPath);
                if (Number.isInteger(knownCollectionRevision) && knownCollectionRevision === collectionRevision) {
                    return { notModified: true, collectionRevision };
                }
                const documents = (await this.list(collectionPath, MAX_COLLECTION_SIZE))
                    .filter(document => orderBy.every(order => valueAtPath(document, order.field) !== undefined))
                    .sort((left, right) => compareDocuments(left, right, orderBy))
                    .filter(document => !cursor || isAfterCursor(document, cursor, orderBy))
                    .slice(0, limit);
                return { documents, collectionRevision };
            }

            const isGalleryPageQuery = collectionPath === "galleryPhotos" && filters.length === 0 && orderBy.length === 1 &&
                orderBy[0].field === "createdAt" && orderBy[0].direction === "desc" && limit <= 100;
            if (isGalleryPageQuery) {
                let cursorCreatedAt = null;
                if (cursor) {
                    const createdAt = cursor.data?.createdAt;
                    cursorCreatedAt = typeof createdAt === "string" && createdAt.length <= 64 ? createdAt : null;
                    if (!cursorCreatedAt || !/^[A-Za-z0-9_-]{1,128}$/.test(cursor.id) ||
                        cursor.path !== `${collectionPath}/${cursor.id}`) {
                        throw new TypeError("Ungültiger Galerie-Cursor");
                    }
                }
                const rows = await sql.query(
                    `SELECT ${DOCUMENT_COLUMNS} FROM portal_documents
                     WHERE collection_path = $1 AND data ? 'createdAt'
                        AND ($2::text IS NULL OR data->>'createdAt' < $2::text OR
                            (data->>'createdAt' = $2::text AND document_id > $3))
                     ORDER BY data->>'createdAt' DESC, document_id ASC LIMIT $4`,
                    [collectionPath, cursorCreatedAt, cursor?.id || "", limit]
                );
                return { documents: rows.map(mapDocument) };
            }

            const chatMessagesMatch = collectionPath.match(/^chats\/([^/]+)\/messages$/);
            const chatRoomId = chatMessagesMatch ? decodeChatRoomPathSegment(chatMessagesMatch[1]) : null;
            const canUseChatMessageQuery = chatRoomId !== null && filters.length === 0 && orderBy.length === 1 &&
                orderBy[0].field === "createdAt" && orderBy[0].direction === "desc" && limit <= 101;
            if (canUseChatMessageQuery) {
                const collectionRevision = await this.getCollectionRevision(collectionPath);
                if (Number.isInteger(knownCollectionRevision) && knownCollectionRevision === collectionRevision) {
                    return { notModified: true, collectionRevision };
                }
                let messageCursor = null;
                if (cursor) {
                    const createdAt = cursor.data?.createdAt;
                    const cursorDate = typeof createdAt === "string" && Number.isFinite(Date.parse(createdAt))
                        ? new Date(createdAt).toISOString()
                        : null;
                    if (!cursorDate || !/^[A-Za-z0-9_-]{1,128}$/.test(cursor.id) ||
                        cursor.path !== `${collectionPath}/${cursor.id}`) {
                        throw new TypeError("Ungültiger Chatverlauf-Cursor");
                    }
                    messageCursor = { createdAt: cursorDate, id: cursor.id };
                }
                const documents = await this.queryChatMessages(chatRoomId, { limit, cursor: messageCursor });
                return { documents, collectionRevision };
            }

            if (collectionPath === "drinkEntries" && filters.length === 1 && filters[0].field === "userId" &&
                filters[0].op === "==" && typeof filters[0].value === "string" && orderBy.length === 0) {
                const collectionRevision = await this.getCollectionRevision(collectionPath);
                const rows = await sql.query(
                    `SELECT ${DOCUMENT_COLUMNS} FROM portal_documents
                    WHERE collection_path = $1 AND data @> jsonb_build_object('userId', $2::text)
                        AND ($3::text IS NULL OR document_id > $3)
                    ORDER BY document_id ASC LIMIT $4`,
                    [collectionPath, filters[0].value, cursor?.id || null, limit]
                );
                return {
                    documents: rows.map(mapDocument),
                    collectionRevision
                };
            }

            const documents = (await this.list(collectionPath))
                .filter(document => filters.every(filter => matchesFilter(document, filter)))
                .filter(document => orderBy.every(order => valueAtPath(document, order.field) !== undefined))
                .sort((left, right) => compareDocuments(left, right, orderBy));
            const page = documents.filter(document => !cursor || isAfterCursor(document, cursor, orderBy)).slice(0, limit);
            return {
                documents: page,
                collectionRevision: await this.getCollectionRevision(collectionPath)
            };
        },

        async queryChatMessages(roomId, { limit = 51, cursor = null } = {}) {
            if (typeof roomId !== "string" || roomId.length > 512 || !/^(?:global|tag_.{1,120}|dm_.{3,500})$/u.test(roomId) ||
                /[\u0000-\u001f]/.test(roomId) || !Number.isInteger(limit) || limit < 1 || limit > 101) {
                throw new TypeError("Ungültige Chatverlaufsabfrage");
            }
            let cursorDate = null;
            let cursorId = "";
            if (cursor) {
                cursorDate = typeof cursor.createdAt === "string" && Number.isFinite(Date.parse(cursor.createdAt))
                    ? new Date(cursor.createdAt).toISOString()
                    : null;
                cursorId = cursor.id;
                if (!cursorDate || typeof cursorId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(cursorId)) {
                    throw new TypeError("Ungültiger Chatverlauf-Cursor");
                }
            }
            const rows = await sql.query(
                `SELECT ${DOCUMENT_COLUMNS} FROM portal_documents
                 WHERE collection_path = $1 AND collection_path LIKE 'chats/%/messages'
                    AND ($2::timestamptz IS NULL OR (COALESCE(data->>'createdAt', data->>'timestamp', '1970-01-01T00:00:00Z')::timestamptz, document_id) < ($2::timestamptz, $3::text))
                 ORDER BY COALESCE(data->>'createdAt', data->>'timestamp', '1970-01-01T00:00:00Z')::timestamptz DESC, document_id DESC LIMIT $4`,
                [`chats/${encodeChatRoomPathSegment(roomId)}/messages`, cursorDate, cursorId, limit]
            );
            return rows.map(mapDocument);
        },

        async applyWrites(expectedDocuments = [], expectedCollections = [], writes = []) {
            if (!Array.isArray(expectedDocuments) || !Array.isArray(expectedCollections) || !Array.isArray(writes) || writes.length > 500) {
                throw new TypeError("Ungültiger Firestore-Schreibvorgang");
            }
            for (const expected of expectedDocuments) {
                documentPathParts(expected?.path);
                if (expected.revision !== null && (!Number.isInteger(expected.revision) || expected.revision < 1)) {
                    throw new TypeError("Ungültige Dokumentrevision");
                }
            }
            for (const expected of expectedCollections) {
                normalizeCollectionPath(expected?.path);
                if (!Number.isInteger(expected.revision) || expected.revision < 0) {
                    throw new TypeError("Ungültige Collection-Revision");
                }
            }
            const normalizedWrites = writes.map(write => {
                documentPathParts(write?.path);
                if (!["set", "update", "delete"].includes(write.type)) {
                    throw new TypeError("Ungültiger Firestore-Schreibtyp");
                }
                return {
                    type: write.type,
                    path: write.path,
                    data: write.type === "delete" ? null : JSON.parse(serializeDocumentData(write.data))
                };
            });
            const rows = await sql.query(
                "SELECT portal_apply_document_writes($1::jsonb, $2::jsonb, $3::jsonb) AS committed",
                [JSON.stringify(expectedDocuments), JSON.stringify(expectedCollections), JSON.stringify(normalizedWrites)]
            );
            return rows[0]?.committed === true;
        },

        async getMutationReceipt(ownerUid, requestId) {
            if (typeof ownerUid !== "string" || !ownerUid || typeof requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(requestId)) {
                throw new TypeError("Ungültiger Offline-Schreibbeleg");
            }
            const rows = await sql.query(
                "SELECT request_hash FROM portal_mutation_receipts WHERE owner_uid = $1 AND request_id = $2::uuid",
                [ownerUid, requestId]
            );
            return rows[0]?.request_hash || null;
        },

        async applyIdempotentWrites(ownerUid, requestId, requestHash, expectedDocuments = [], expectedCollections = [], writes = []) {
            if (typeof ownerUid !== "string" || !ownerUid || typeof requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(requestId) ||
                typeof requestHash !== "string" || !/^[0-9a-f]{64}$/.test(requestHash)) {
                throw new TypeError("Ungültiger Offline-Schreibbeleg");
            }
            const rows = await sql.query(
                "SELECT portal_apply_idempotent_document_writes($1, $2::uuid, $3, $4::jsonb, $5::jsonb, $6::jsonb) AS result",
                [ownerUid, requestId, requestHash, JSON.stringify(expectedDocuments), JSON.stringify(expectedCollections), JSON.stringify(writes)]
            );
            return rows[0]?.result || "conflict";
        },

        async put(path, data) {
            const { collectionPath, documentId } = documentPathParts(path);
            const serialized = serializeDocumentData(data);
            const rows = await sql.query(
                `INSERT INTO portal_documents (document_path, collection_path, document_id, data)
                 VALUES ($1, $2, $3, $4::jsonb)
                 ON CONFLICT (document_path) DO UPDATE
                 SET data = EXCLUDED.data, revision = portal_documents.revision + 1, updated_at = now()
                 RETURNING ${DOCUMENT_COLUMNS}`,
                [path, collectionPath, documentId, serialized]
            );
            return mapDocument(rows[0]);
        },

        async delete(path) {
            documentPathParts(path);
            const rows = await sql.query(
                "DELETE FROM portal_documents WHERE document_path = $1 RETURNING document_path",
                [path]
            );
            return rows.length > 0;
        }
    };
}