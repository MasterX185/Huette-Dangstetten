import {
    DeleteObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client
} from "@aws-sdk/client-s3";
import { neon } from "@neondatabase/serverless";
import { DOMParser as WorkerDOMParser } from "@xmldom/xmldom";

const STORAGE_PROVIDERS = new Set(["neon", "b2"]);
const CATEGORIES = new Set(["profile", "blog", "achievement", "voucher", "static", "chat", "album", "event", "video"]);
const METADATA_COLUMNS = `id::text, storage_provider, object_key, original_filename, mime_type,
    file_size::bigint, checksum_sha256, owner_uid, category, legacy_path, created_at, updated_at, deleted_at`;

function mapMetadata(row) {
    if (!row) return null;
    return {
        id: row.id,
        storageProvider: row.storage_provider,
        objectKey: row.object_key,
        originalFilename: row.original_filename,
        mimeType: row.mime_type,
        fileSize: Number(row.file_size),
        checksumSha256: row.checksum_sha256,
        ownerUid: row.owner_uid,
        category: row.category,
        legacyPath: row.legacy_path,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        deletedAt: row.deleted_at
    };
}

function metadataStore(env) {
    if (env.__MEDIA_METADATA_STORE) return env.__MEDIA_METADATA_STORE;
    if (!env.DATABASE_URL) throw new Error("DATABASE_URL ist im Worker nicht konfiguriert");
    const sql = neon(env.DATABASE_URL);
    return {
        async getFileMetadata(legacyPath) {
            const rows = await sql.query(
                `SELECT ${METADATA_COLUMNS} FROM media_files WHERE legacy_path = $1`,
                [legacyPath]
            );
            return mapMetadata(rows[0]);
        },
        async getFileMetadataById(id) {
            const rows = await sql.query(
                `SELECT ${METADATA_COLUMNS} FROM media_files WHERE id = $1::uuid`,
                [id]
            );
            return mapMetadata(rows[0]);
        },
        async upsertFileMetadata(metadata) {
            const rows = await sql.query(
                `INSERT INTO media_files (
                    id, storage_provider, object_key, original_filename, mime_type,
                    file_size, checksum_sha256, owner_uid, category, legacy_path
                 ) VALUES ($1::uuid, $2, $3, $4, $5, $6::bigint, $7, $8, $9, $10)
                 ON CONFLICT (legacy_path) DO UPDATE SET
                    storage_provider = EXCLUDED.storage_provider,
                    object_key = EXCLUDED.object_key,
                    original_filename = EXCLUDED.original_filename,
                    mime_type = EXCLUDED.mime_type,
                    file_size = EXCLUDED.file_size,
                    checksum_sha256 = EXCLUDED.checksum_sha256,
                    owner_uid = EXCLUDED.owner_uid,
                    category = EXCLUDED.category,
                    deleted_at = NULL,
                    updated_at = now()
                 RETURNING ${METADATA_COLUMNS}`,
                [
                    metadata.id,
                    metadata.storageProvider,
                    metadata.objectKey,
                    metadata.originalFilename,
                    metadata.mimeType,
                    metadata.fileSize,
                    metadata.checksumSha256,
                    metadata.ownerUid,
                    metadata.category,
                    metadata.legacyPath
                ]
            );
            return mapMetadata(rows[0]);
        },
        async deleteFileMetadata(legacyPath) {
            const rows = await sql.query(
                "UPDATE media_files SET deleted_at = COALESCE(deleted_at, now()), updated_at = now() WHERE legacy_path = $1 RETURNING id",
                [legacyPath]
            );
            return rows.length > 0;
        }
    };
}

function assertObjectKey(key) {
    if (typeof key !== "string" || !key || key.length > 1024 || key.startsWith("/") ||
        key.split("/").some(segment => !segment || segment === "." || segment === "..") ||
        /[\u0000-\u001f\u007f\\]/.test(key)) {
        throw new TypeError("Ungültiger Objektschlüssel");
    }
}

function assertLegacyPath(legacyPath) {
    if (typeof legacyPath !== "string" || legacyPath.length > 1500 || !legacyPath.startsWith("/")) {
        throw new TypeError("Ungültiger Medienverweis");
    }
    const segments = legacyPath.slice(1).split("/");
    if (segments.length < 3 || !["photo", "media"].includes(segments[0]) ||
        segments.some(segment => !/^[A-Za-z0-9_.-]+$/.test(segment) || segment === "." || segment === "..")) {
        throw new TypeError("Ungültiger Medienverweis");
    }
}

export function normalizeS3Endpoint(endpoint) {
    const trimmed = typeof endpoint === "string" ? endpoint.trim() : "";
    if (!trimmed) return "";
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function ensureWorkerXmlParser() {
    if (typeof globalThis.DOMParser !== "function") {
        globalThis.DOMParser = WorkerDOMParser;
    }
}

function s3Client(env, provider) {
    const injected = env.__MEDIA_S3_CLIENTS?.[provider] ||
        (provider === "neon" ? env.__NEON_S3_CLIENT : env.__B2_S3_CLIENT);
    if (injected) return injected;

    const config = provider === "neon" ? {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
        endpoint: env.AWS_ENDPOINT_URL_S3,
        region: env.AWS_REGION,
        error: "Neon-Storage-Zugangsdaten oder S3-Endpunkt sind im Worker nicht vollständig konfiguriert"
    } : provider === "b2" ? {
        accessKeyId: env.B2_KEY_ID,
        secretAccessKey: env.B2_APPLICATION_KEY,
        endpoint: env.B2_ENDPOINT_URL_S3,
        region: env.B2_REGION,
        error: "Backblaze-B2-Zugangsdaten oder S3-Endpunkt sind im Worker nicht vollständig konfiguriert"
    } : null;
    if (!config) throw new TypeError("Unbekannter Storage-Provider");
    const endpoint = normalizeS3Endpoint(config.endpoint);
    if (!config.accessKeyId || !config.secretAccessKey || !endpoint || !config.region) {
        throw new Error(config.error);
    }
    ensureWorkerXmlParser();
    return new S3Client({
        endpoint,
        region: config.region,
        forcePathStyle: provider === "neon",
        credentials: {
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey
        },
        ...(provider === "b2" ? {
            requestChecksumCalculation: "WHEN_REQUIRED",
            responseChecksumValidation: "WHEN_REQUIRED"
        } : {}),
        ...(env.__MEDIA_S3_REQUEST_HANDLER ? { requestHandler: env.__MEDIA_S3_REQUEST_HANDLER } : {})
    });
}

function bucketName(env, provider) {
    if (provider === "neon") return env.NEON_STORAGE_BUCKET || "uploads";
    if (provider === "b2" && env.B2_BUCKET_NAME) return env.B2_BUCKET_NAME;
    if (provider === "b2") throw new Error("B2_BUCKET_NAME ist im Worker nicht konfiguriert");
    throw new TypeError("Unbekannter Storage-Provider");
}

function injectedBackend(env, provider) {
    return env.__MEDIA_STORAGE_BACKENDS?.[provider] || null;
}

function isNotFound(error) {
    return error?.name === "NotFound" || error?.name === "NoSuchKey" ||
        error?.$metadata?.httpStatusCode === 404 || error?.status === 404;
}

export function getStorageProvider(category, mimeType = "application/octet-stream") {
    if (!CATEGORIES.has(category)) throw new TypeError("Unbekannte Medienkategorie");
    return "b2";
}

export function createObjectKey(category, id, checksumSha256, extension = "") {
    if (!CATEGORIES.has(category) || !/^[A-Za-z0-9_-]{1,100}$/.test(id) || !/^[0-9a-f]{64}$/.test(checksumSha256)) {
        throw new TypeError("Ungültige Objektpfad-Komponenten");
    }
    const safeExtension = extension ? String(extension).toLowerCase() : "";
    if (safeExtension && !/^[a-z0-9]{1,10}$/.test(safeExtension)) throw new TypeError("Ungültige Dateiendung");
    return `${category}/${id}/${checksumSha256}${safeExtension ? `.${safeExtension}` : ""}`;
}

export async function uploadFile(env, { category, mimeType, key, body, cacheControl = "private, max-age=300", checksumSha256 }) {
    const provider = getStorageProvider(category, mimeType);
    assertObjectKey(key);
    if (!(body instanceof Uint8Array) && !(body instanceof ArrayBuffer)) throw new TypeError("Dateiinhalt muss binär vorliegen");
    const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
    const injected = injectedBackend(env, provider);
    if (injected) {
        await injected.uploadFile(key, bytes, { contentType: mimeType, cacheControl, checksumSha256 });
        return { provider, key };
    }
    await s3Client(env, provider).send(new PutObjectCommand({
        Bucket: bucketName(env, provider),
        Key: key,
        Body: bytes,
        ContentLength: bytes.byteLength,
        ContentType: mimeType,
        CacheControl: cacheControl,
        Metadata: checksumSha256 ? { sha256: checksumSha256 } : undefined
    }));
    return { provider, key };
}

export async function getFile(env, { provider, key, range }) {
    if (!STORAGE_PROVIDERS.has(provider)) throw new TypeError("Unbekannter Storage-Provider");
    assertObjectKey(key);
    const injected = injectedBackend(env, provider);
    if (injected) return injected.getFile(key, { range });

    let result;
    try {
        result = await s3Client(env, provider).send(new GetObjectCommand({
            Bucket: bucketName(env, provider),
            Key: key,
            ...(range ? { Range: `bytes=${range.start}-${range.end}` } : {})
        }));
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
    return {
        body: result.Body,
        contentType: result.ContentType || "application/octet-stream",
        contentLength: result.ContentLength,
        etag: result.ETag,
        cacheControl: result.CacheControl,
        contentRange: result.ContentRange,
        statusCode: range ? 206 : 200
    };
}

export async function deleteFile(env, { provider, key }) {
    if (!STORAGE_PROVIDERS.has(provider)) throw new TypeError("Unbekannter Storage-Provider");
    assertObjectKey(key);
    const injected = injectedBackend(env, provider);
    if (injected) return injected.deleteFile(key);
    await s3Client(env, provider).send(new DeleteObjectCommand({ Bucket: bucketName(env, provider), Key: key }));
    return true;
}

export async function fileExists(env, { provider, key }) {
    if (!STORAGE_PROVIDERS.has(provider)) throw new TypeError("Unbekannter Storage-Provider");
    assertObjectKey(key);
    const injected = injectedBackend(env, provider);
    if (injected) return injected.fileExists(key);
    try {
        await s3Client(env, provider).send(new HeadObjectCommand({ Bucket: bucketName(env, provider), Key: key }));
        return true;
    } catch (error) {
        if (isNotFound(error)) return false;
        throw error;
    }
}

export async function listBackblazeFiles(env, { continuationToken = null, limit = 1000 } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000 ||
        (continuationToken !== null && (typeof continuationToken !== "string" || continuationToken.length > 2048))) {
        throw new TypeError("Ungültige Backblaze-Inventarabfrage");
    }
    const injected = injectedBackend(env, "b2");
    if (injected) {
        if (typeof injected.listFiles !== "function") throw new Error("Der Backblaze-Speicher unterstützt keine Inventarliste");
        return injected.listFiles({ continuationToken, limit });
    }
    const result = await s3Client(env, "b2").send(new ListObjectsV2Command({
        Bucket: bucketName(env, "b2"),
        MaxKeys: limit,
        ...(continuationToken ? { ContinuationToken: continuationToken } : {})
    }));
    return {
        items: (result.Contents || []).map(item => ({
            key: item.Key,
            size: item.Size,
            lastModified: item.LastModified
        })),
        nextContinuationToken: result.IsTruncated ? result.NextContinuationToken || null : null
    };
}

export async function getFileMetadata(env, legacyPath) {
    assertLegacyPath(legacyPath);
    return metadataStore(env).getFileMetadata(legacyPath);
}

export async function getFileMetadataById(env, id) {
    if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        throw new TypeError("Ungültige Medien-ID");
    }
    return metadataStore(env).getFileMetadataById(id);
}

export async function saveFileMetadata(env, metadata) {
    if (!metadata || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(metadata.id || "") || !STORAGE_PROVIDERS.has(metadata.storageProvider) ||
        !CATEGORIES.has(metadata.category) || typeof metadata.objectKey !== "string" ||
        typeof metadata.originalFilename !== "string" || metadata.originalFilename.length < 1 || metadata.originalFilename.length > 160 ||
        typeof metadata.mimeType !== "string" || metadata.mimeType.length < 1 || metadata.mimeType.length > 255 ||
        !Number.isSafeInteger(metadata.fileSize) || metadata.fileSize < 0 ||
        !/^[0-9a-f]{64}$/.test(metadata.checksumSha256 || "")) {
        throw new TypeError("Ungültige Medienmetadaten");
    }
    assertObjectKey(metadata.objectKey);
    assertLegacyPath(metadata.legacyPath);
    if (getStorageProvider(metadata.category, metadata.mimeType) !== metadata.storageProvider) {
        throw new TypeError("Medienkategorie und Storage-Provider stimmen nicht überein");
    }
    return metadataStore(env).upsertFileMetadata(metadata);
}

export async function removeFileMetadata(env, legacyPath) {
    assertLegacyPath(legacyPath);
    return metadataStore(env).deleteFileMetadata(legacyPath);
}

function mediaLifecycleStore(env) {
    if (env.__MEDIA_LIFECYCLE_STORE) return env.__MEDIA_LIFECYCLE_STORE;
    if (!env.DATABASE_URL) throw new Error("DATABASE_URL ist im Worker nicht konfiguriert");
    const sql = neon(env.DATABASE_URL);
    const mapJob = row => row ? {
        canonicalPath: row.canonical_path,
        requestedBy: row.requested_by,
        scope: row.deletion_scope,
        status: row.status,
        attempts: Number(row.attempts),
        lastError: row.last_error,
        updatedAt: row.updated_at
    } : null;
    return {
        async getDeletionJob(canonicalPath) {
            const rows = await sql.query(
                "SELECT canonical_path, requested_by, deletion_scope, status, attempts, last_error, updated_at FROM media_deletion_jobs WHERE canonical_path = $1",
                [canonicalPath]
            );
            return mapJob(rows[0]);
        },
        async beginDeletion(canonicalPath, requestedBy, scope) {
            const rows = await sql.query(
                "SELECT canonical_path, requested_by, deletion_scope, status, attempts, last_error, updated_at FROM begin_portal_media_deletion($1, $2, $3)",
                [canonicalPath, requestedBy, scope]
            );
            return mapJob(rows[0]);
        },
        async completeDeletion(canonicalPath) {
            await sql.query(
                "UPDATE media_deletion_jobs SET status = 'completed', completed_at = COALESCE(completed_at, now()), updated_at = now(), last_error = NULL WHERE canonical_path = $1",
                [canonicalPath]
            );
        },
        async recordDeletionFailure(canonicalPath, error) {
            await sql.query(
                "UPDATE media_deletion_jobs SET attempts = attempts + 1, last_error = $2, updated_at = now() WHERE canonical_path = $1 AND status = 'pending'",
                [canonicalPath, String(error?.message || error || "Media deletion failed").slice(0, 1000)]
            );
        },
        async listPendingDeletions(limit = 25) {
            const rows = await sql.query(
                "SELECT canonical_path, requested_by, deletion_scope, status, attempts, last_error, updated_at FROM media_deletion_jobs WHERE status = 'pending' ORDER BY updated_at ASC LIMIT $1",
                [limit]
            );
            return rows.map(mapJob);
        }
    };
}

export async function getMediaDeletionJob(env, canonicalPath) {
    return mediaLifecycleStore(env).getDeletionJob(canonicalPath);
}

export async function beginMediaDeletion(env, canonicalPath, requestedBy, scope) {
    return mediaLifecycleStore(env).beginDeletion(canonicalPath, requestedBy, scope);
}

export async function completeMediaDeletion(env, canonicalPath) {
    return mediaLifecycleStore(env).completeDeletion(canonicalPath);
}

export async function recordMediaDeletionFailure(env, canonicalPath, error) {
    return mediaLifecycleStore(env).recordDeletionFailure(canonicalPath, error);
}

export async function listPendingMediaDeletions(env, limit = 25) {
    return mediaLifecycleStore(env).listPendingDeletions(limit);
}

export async function sha256(bytes) {
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function readFileBytes(body) {
    if (body instanceof Uint8Array) return body;
    if (body instanceof ArrayBuffer) return new Uint8Array(body);
    if (body?.transformToByteArray) return new Uint8Array(await body.transformToByteArray());
    if (body instanceof ReadableStream) return new Uint8Array(await new Response(body).arrayBuffer());
    throw new TypeError("Storage hat keinen lesbaren Dateiinhalt zurückgegeben");
}

export async function fileMatchesBytes(body, expectedBytes) {
    const expected = expectedBytes instanceof Uint8Array ? expectedBytes : new Uint8Array(expectedBytes);
    const stream = body?.transformToWebStream ? body.transformToWebStream() : body;
    if (stream?.getReader) {
        const reader = stream.getReader();
        let offset = 0;
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) return offset === expected.byteLength;
                const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
                if (offset + chunk.byteLength > expected.byteLength) {
                    await reader.cancel();
                    return false;
                }
                for (let index = 0; index < chunk.byteLength; index += 1) {
                    if (chunk[index] !== expected[offset + index]) {
                        await reader.cancel();
                        return false;
                    }
                }
                offset += chunk.byteLength;
            }
        } finally {
            reader.releaseLock();
        }
    }
    return equalBytes(await readFileBytes(body), expected);
}

function equalBytes(actual, expected) {
    if (actual.byteLength !== expected.byteLength) return false;
    for (let index = 0; index < actual.byteLength; index += 1) {
        if (actual[index] !== expected[index]) return false;
    }
    return true;
}