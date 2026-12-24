import { neon } from "@neondatabase/serverless";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SORTS = new Set(["uploaded", "size", "filename"]);
const CATEGORIES = new Set(["profile", "blog", "achievement", "voucher", "static", "chat", "album", "event", "video"]);
const PROVIDERS = new Set(["neon", "b2", "github"]);
const MEDIA_COLUMNS = `media.id::text, media.storage_provider, media.original_filename, media.mime_type,
    media.file_size::bigint, media.owner_uid, media.category, media.legacy_path,
    media.created_at, media.uploaded_at, media.deleted_at, media.deletion_status,
    media.deletion_attempts, media.is_legacy, media.source_kind`;
const MEDIA_CTE = `WITH media AS (
    SELECT registered.id::text AS id, registered.storage_provider, registered.original_filename,
        registered.mime_type, registered.file_size, registered.owner_uid, registered.category,
        registered.legacy_path, registered.created_at, registered.created_at AS uploaded_at,
        registered.deleted_at, COALESCE(job.status, CASE WHEN registered.deleted_at IS NULL THEN 'active' ELSE 'completed' END) AS deletion_status,
        COALESCE(job.attempts, 0)::int AS deletion_attempts, FALSE AS is_legacy, NULL::text AS source_kind
    FROM media_files AS registered
    LEFT JOIN media_deletion_jobs AS job ON job.canonical_path = registered.legacy_path
    UNION ALL
    SELECT legacy.id::text AS id, 'github' AS storage_provider, legacy.original_filename,
        legacy.mime_type, legacy.file_size, legacy.owner_uid, legacy.category, legacy.canonical_path AS legacy_path,
        COALESCE(legacy.uploaded_at, legacy.discovered_at) AS created_at, legacy.uploaded_at,
        legacy.deleted_at, COALESCE(job.status, CASE WHEN legacy.deleted_at IS NULL THEN 'active' ELSE 'completed' END) AS deletion_status,
        COALESCE(job.attempts, 0)::int AS deletion_attempts, TRUE AS is_legacy, legacy.source_kind
    FROM legacy_media_inventory AS legacy
    LEFT JOIN media_deletion_jobs AS job ON job.canonical_path = legacy.canonical_path
    WHERE NOT EXISTS (SELECT 1 FROM media_files AS registered WHERE registered.legacy_path = legacy.canonical_path)
)`;

function mapMedia(row) {
    return {
        id: row.id,
        storageProvider: row.storage_provider,
        originalFilename: row.original_filename,
        mimeType: row.mime_type,
        fileSize: Number(row.file_size),
        ownerUid: row.owner_uid,
        category: row.category,
        canonicalPath: row.legacy_path,
        createdAt: row.created_at,
        uploadDateKnown: row.uploaded_at !== null && row.uploaded_at !== undefined,
        deletedAt: row.deleted_at,
        deletionStatus: row.deletion_status || (row.deleted_at ? "completed" : "active"),
        deletionAttempts: Number(row.deletion_attempts || 0),
        isLegacy: row.is_legacy === true,
        sourceKind: row.source_kind || null
    };
}

function filtersFor(query) {
    const values = [];
    const filters = [];
    const add = value => {
        values.push(value);
        return `$${values.length}`;
    };

    if (query.category) {
        if (!CATEGORIES.has(query.category)) throw new TypeError("Ungültiger Medienbereich");
        filters.push(`media.category = ${add(query.category)}`);
    }
    if (query.provider) {
        if (!PROVIDERS.has(query.provider)) throw new TypeError("Ungültiger Speicheranbieter");
        filters.push(`media.storage_provider = ${add(query.provider)}`);
    }
    if (query.ownerUid) {
        if (typeof query.ownerUid !== "string" || query.ownerUid.length > 256) throw new TypeError("Ungültige Uploader-ID");
        filters.push(`media.owner_uid = ${add(query.ownerUid)}`);
    }
    if (query.search) {
        if (typeof query.search !== "string" || query.search.length > 100) throw new TypeError("Ungültiger Suchbegriff");
        const escapedSearch = query.search.replace(/[\\%_]/g, character => `\\${character}`);
        filters.push(`lower(media.original_filename) LIKE lower(${add(escapedSearch)}) || '%' ESCAPE E'\\\\'`);
    }
    if (query.from) {
        if (!Number.isFinite(Date.parse(query.from))) throw new TypeError("Ungültiges Startdatum");
        filters.push(`media.created_at >= ${add(query.from)}::timestamptz`);
    }
    if (query.to) {
        if (!Number.isFinite(Date.parse(query.to))) throw new TypeError("Ungültiges Enddatum");
        filters.push(`media.created_at < (${add(query.to)}::date + interval '1 day')`);
    }
    if (query.kind) {
        const kinds = {
            image: "image/%",
            video: "video/%",
            pdf: "application/pdf",
            other: null
        };
        if (!Object.hasOwn(kinds, query.kind)) throw new TypeError("Ungültiger Dateityp");
        if (query.kind === "other") filters.push("media.mime_type NOT LIKE 'image/%' AND media.mime_type NOT LIKE 'video/%' AND media.mime_type <> 'application/pdf'");
        else filters.push(`media.mime_type LIKE ${add(kinds[query.kind])}`);
    }
    if (query.status === "active") filters.push("media.deleted_at IS NULL");
    else if (query.status === "deleted") filters.push("media.deleted_at IS NOT NULL");
    else if (query.status && query.status !== "all") throw new TypeError("Ungültiger Medienstatus");

    return { filters, values, add };
}

function cursorFilter(sort, cursor, add) {
    if (!cursor) return "";
    if (!cursor || cursor.sort !== sort || !UUID_PATTERN.test(cursor.id || "")) throw new TypeError("Ungültiger Medien-Cursor");
    if (sort === "uploaded") {
        if (!Number.isFinite(Date.parse(cursor.value))) throw new TypeError("Ungültiger Medien-Cursor");
        return `(media.created_at, media.id) < (${add(cursor.value)}::timestamptz, ${add(cursor.id)}::text)`;
    }
    if (sort === "size") {
        const size = Number(cursor.value);
        if (!Number.isSafeInteger(size) || size < 0) throw new TypeError("Ungültiger Medien-Cursor");
        return `(media.file_size < ${add(size)}::bigint OR (media.file_size = ${add(size)}::bigint AND media.id < ${add(cursor.id)}::text))`;
    }
    if (typeof cursor.value !== "string" || cursor.value.length > 160) throw new TypeError("Ungültiger Medien-Cursor");
    return `(lower(media.original_filename) > ${add(cursor.value)} OR (lower(media.original_filename) = ${add(cursor.value)} AND media.id > ${add(cursor.id)}::text))`;
}

export function createAdminMediaStore(env, createSql = neon) {
    if (env?.__ADMIN_MEDIA_STORE) return env.__ADMIN_MEDIA_STORE;
    if (typeof env?.DATABASE_URL !== "string" || !env.DATABASE_URL.trim()) {
        throw new Error("DATABASE_URL ist im Worker nicht konfiguriert");
    }
    const sql = createSql(env.DATABASE_URL);

    return {
        async listMedia({ limit = 25, sort = "uploaded", cursor = null, ...query } = {}) {
            if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !SORTS.has(sort)) {
                throw new TypeError("Ungültige Seitengröße oder Sortierung");
            }
            const { filters, values, add } = filtersFor(query);
            const nextCursor = cursorFilter(sort, cursor, add);
            if (nextCursor) filters.push(nextCursor);
            const order = sort === "size"
                ? "media.file_size DESC, media.id DESC"
                : sort === "filename"
                    ? "lower(media.original_filename) ASC, media.id ASC"
                    : "media.created_at DESC, media.id DESC";
            const limitParameter = add(limit + 1);
            const rows = await sql.query(
                `${MEDIA_CTE}
                 SELECT ${MEDIA_COLUMNS}, COALESCE(reference_counts.reference_count, 0)::int AS reference_count
                 FROM media AS media
                 LEFT JOIN LATERAL (
                    SELECT COUNT(*) AS reference_count FROM media_references
                    WHERE canonical_path = media.legacy_path
                 ) AS reference_counts ON TRUE
                 ${filters.length ? `WHERE ${filters.join(" AND ")}` : ""}
                 ORDER BY ${order} LIMIT ${limitParameter}`,
                values
            );
            return rows.map(row => ({ ...mapMedia(row), referenceCount: Number(row.reference_count) }));
        },

        async syncBackblazeMedia(items) {
            if (!Array.isArray(items) || items.length > 1000) throw new TypeError("Ungültige Backblaze-Medienliste");
            for (const item of items) {
                const objectKey = typeof item.objectKey === "string" ? item.objectKey : "";
                const category = typeof item.category === "string" ? item.category : "";
                const objectKeyMatch = objectKey.match(/^([a-z]+)\/([A-Za-z0-9_-]{1,100})\/([0-9a-f]{64})(?:\.([a-z0-9]{1,10}))?$/i);
                const objectId = objectKeyMatch?.[2] || "";
                const uploadedIdMatch = objectId.match(/^([A-Za-z0-9_-]{1,100})-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
                const assetId = uploadedIdMatch?.[1] || (/^legacy-[0-9a-f]{40}$/i.test(objectId) ? objectId : null);
                const extension = objectKeyMatch?.[4]?.toLowerCase() || "";
                const allowedPaths = new Set([`/media/${category}/${assetId}`]);
                if (typeof item.mimeType === "string" && item.mimeType.startsWith("image/") &&
                    ["jpg", "png", "webp", "gif", "avif"].includes(extension)) {
                    allowedPaths.add(`/photo/${category}/${assetId}.${extension}`);
                }
                if (category === "achievement") allowedPaths.delete(`/media/${category}/${assetId}`);
                if (!UUID_PATTERN.test(item.id || "") || !CATEGORIES.has(category) || !assetId || !/^[A-Za-z0-9-]{1,100}$/.test(assetId) ||
                    objectKey.length > 1024 || objectKeyMatch?.[1]?.toLowerCase() !== category ||
                    objectKeyMatch?.[3]?.toLowerCase() !== item.checksumSha256 ||
                    !Array.isArray(item.legacyPaths) || item.legacyPaths.length < 1 || item.legacyPaths.length > 2 ||
                    item.legacyPaths.some(path => !allowedPaths.has(path)) ||
                    typeof item.originalFilename !== "string" || item.originalFilename.length < 1 || item.originalFilename.length > 160 ||
                    typeof item.mimeType !== "string" || item.mimeType.length < 1 || item.mimeType.length > 255 ||
                    !Number.isSafeInteger(item.fileSize) || item.fileSize < 0 ||
                    !/^[0-9a-f]{64}$/.test(item.checksumSha256 || "") ||
                    (item.uploadedAt !== null && item.uploadedAt !== undefined && !Number.isFinite(Date.parse(item.uploadedAt)))) {
                    throw new TypeError("Ungültiger Backblaze-Medieneintrag");
                }
            }
            if (!items.length) return 0;
            const rows = await sql.query(
                `WITH discovered AS (
                    SELECT * FROM jsonb_to_recordset($1::jsonb) AS item(
                        id uuid, object_key text, original_filename text, mime_type text, file_size bigint,
                        checksum_sha256 text, category text, legacy_paths text[], uploaded_at timestamptz
                    )
                 ), resolved AS (
                    SELECT discovered.*,
                        (SELECT candidate.path
                         FROM unnest(discovered.legacy_paths) WITH ORDINALITY AS candidate(path, position)
                         WHERE NOT EXISTS (SELECT 1 FROM media_files existing WHERE existing.legacy_path = candidate.path)
                         ORDER BY CASE WHEN EXISTS (
                             SELECT 1 FROM media_references reference WHERE reference.canonical_path = candidate.path
                         ) THEN 0 ELSE 1 END, candidate.position
                         LIMIT 1) AS legacy_path
                    FROM discovered
                 )
                 INSERT INTO media_files (
                    id, storage_provider, object_key, original_filename, mime_type, file_size,
                    checksum_sha256, owner_uid, category, legacy_path, created_at
                 )
                 SELECT id, 'b2', object_key, original_filename, mime_type, file_size,
                    checksum_sha256, NULL, category, legacy_path, COALESCE(uploaded_at, now())
                 FROM resolved
                 WHERE legacy_path IS NOT NULL
                    AND NOT EXISTS (SELECT 1 FROM media_files existing WHERE existing.object_key = resolved.object_key)
                 ON CONFLICT DO NOTHING
                 RETURNING id::text`,
                [JSON.stringify(items.map(item => ({
                    id: item.id,
                    object_key: item.objectKey,
                    original_filename: item.originalFilename,
                    mime_type: item.mimeType,
                    file_size: item.fileSize,
                    checksum_sha256: item.checksumSha256,
                    category: item.category,
                    legacy_paths: item.legacyPaths,
                    uploaded_at: item.uploadedAt || null
                })))]
            );
            return rows.length;
        },

        async getMediaById(id) {
            if (!UUID_PATTERN.test(id || "")) throw new TypeError("Ungültige Medien-ID");
            const rows = await sql.query(
                `${MEDIA_CTE} SELECT ${MEDIA_COLUMNS} FROM media WHERE media.id = $1::text LIMIT 1`,
                [id]
            );
            return rows[0] ? mapMedia(rows[0]) : null;
        },

        async getLegacyMediaSource(id) {
            if (!UUID_PATTERN.test(id || "")) throw new TypeError("Ungültige Medien-ID");
            const rows = await sql.query(
                "SELECT source_kind, source_path, release_asset_id::text FROM legacy_media_inventory WHERE id = $1::uuid AND deleted_at IS NULL LIMIT 1",
                [id]
            );
            if (!rows[0]) return null;
            return {
                source: rows[0].source_kind,
                sourcePath: rows[0].source_path,
                assetId: rows[0].release_asset_id
            };
        },

        async getLegacyMediaByPath(canonicalPath) {
            const rows = await sql.query(
                "SELECT source_kind, source_path, release_asset_id::text FROM legacy_media_inventory WHERE canonical_path = $1 LIMIT 1",
                [canonicalPath]
            );
            if (!rows[0]) return null;
            return {
                source: rows[0].source_kind,
                sourcePath: rows[0].source_path,
                assetId: rows[0].release_asset_id
            };
        },

        async syncLegacyMedia(items) {
            if (!Array.isArray(items) || items.length > 10000) throw new TypeError("Ungültige Legacy-Medienliste");
            for (const item of items) {
                const sourcePathValid = item.sourceKind !== "photo" ||
                    (typeof item.sourcePath === "string" &&
                        /^\/photo\/(?:profile|blog|chat|album|event|video|voucher|static|achievement)\/[A-Za-z0-9-]+\.(?:jpg|png|webp|gif|avif)$/i.test(`/photo/${item.sourcePath}`) &&
                        item.canonicalPath === `/photo/${item.sourcePath}`);
                const releaseCanonical = typeof item.canonicalPath === "string"
                    ? item.canonicalPath.match(/^\/media\/([a-z]+)\/([0-9a-f-]{36})$/i)
                    : null;
                const releaseIdValid = item.sourceKind !== "release" ||
                    (Number.isSafeInteger(Number(item.releaseAssetId)) && Number(item.releaseAssetId) > 0 &&
                        releaseCanonical?.[1]?.toLowerCase() === item.category && UUID_PATTERN.test(releaseCanonical?.[2] || ""));
                if (!UUID_PATTERN.test(item.id || "") ||
                    !/^\/(?:photo|media)\/(?:profile|blog|chat|album|event|video|voucher|static|achievement)\/[A-Za-z0-9-]+(?:\.(?:jpg|png|webp|gif|avif))?$/i.test(item.canonicalPath || "") ||
                    !["photo", "release"].includes(item.sourceKind) ||
                    !CATEGORIES.has(item.category) || typeof item.originalFilename !== "string" ||
                    item.originalFilename.length < 1 || item.originalFilename.length > 160 ||
                    typeof item.mimeType !== "string" || item.mimeType.length > 160 ||
                    !Number.isSafeInteger(item.fileSize) || item.fileSize < 0 ||
                    !sourcePathValid || !releaseIdValid) {
                    throw new TypeError("Ungültiger Legacy-Medieneintrag");
                }
            }
            if (!items.length) return 0;
            const rows = await sql.query(
                `INSERT INTO legacy_media_inventory (
                    id, canonical_path, source_kind, source_path, release_asset_id,
                    original_filename, mime_type, file_size, owner_uid, category, uploaded_at
                 )
                 SELECT item.id, item.canonical_path, item.source_kind, item.source_path, item.release_asset_id,
                    item.original_filename, item.mime_type, item.file_size, item.owner_uid, item.category, item.uploaded_at
                 FROM jsonb_to_recordset($1::jsonb) AS item(
                    id uuid, canonical_path text, source_kind text, source_path text, release_asset_id bigint,
                    original_filename text, mime_type text, file_size bigint, owner_uid text, category text, uploaded_at timestamptz
                 )
                 WHERE NOT EXISTS (SELECT 1 FROM media_files WHERE legacy_path = item.canonical_path)
                 ON CONFLICT (canonical_path) DO UPDATE SET
                    source_kind = EXCLUDED.source_kind, source_path = EXCLUDED.source_path,
                    release_asset_id = EXCLUDED.release_asset_id, original_filename = EXCLUDED.original_filename,
                    mime_type = EXCLUDED.mime_type, file_size = EXCLUDED.file_size,
                    category = EXCLUDED.category, uploaded_at = EXCLUDED.uploaded_at
                 WHERE legacy_media_inventory.deleted_at IS NULL
                    AND NOT EXISTS (SELECT 1 FROM media_files WHERE legacy_path = EXCLUDED.canonical_path)
                 RETURNING id::text`,
                [JSON.stringify(items.map(item => ({
                    id: item.id,
                    canonical_path: item.canonicalPath,
                    source_kind: item.sourceKind,
                    source_path: item.sourcePath || null,
                    release_asset_id: item.releaseAssetId || null,
                    original_filename: item.originalFilename,
                    mime_type: item.mimeType,
                    file_size: item.fileSize,
                    owner_uid: item.ownerUid || null,
                    category: item.category,
                    uploaded_at: item.uploadedAt || null
                })))]
            );
            return rows.length;
        },

        async markLegacyDeleted(canonicalPath) {
            await sql.query(
                "UPDATE legacy_media_inventory SET deleted_at = COALESCE(deleted_at, now()) WHERE canonical_path = $1",
                [canonicalPath]
            );
        },

        async getReferences(canonicalPath, limit = 100) {
            if (!Number.isInteger(limit) || limit < 1 || limit > 250) throw new TypeError("Ungültige Referenzbegrenzung");
            const rows = await sql.query(
                `SELECT reference.document_path, document.collection_path, document.document_id,
                    document.data->>'uploadedBy' AS uploaded_by,
                    document.data->>'senderUid' AS sender_uid,
                    document.data->>'createdBy' AS created_by,
                    document.data->>'eventName' AS event_name
                 FROM media_references AS reference
                 LEFT JOIN portal_documents AS document ON document.document_path = reference.document_path
                 WHERE reference.canonical_path = $1
                 ORDER BY reference.document_path ASC LIMIT $2`,
                [canonicalPath, limit]
            );
            return rows.map(row => ({
                documentPath: row.document_path,
                collectionPath: row.collection_path,
                documentId: row.document_id,
                uploaderUid: row.uploaded_by || row.sender_uid || row.created_by || null,
                eventName: row.event_name || null
            }));
        },

        async getStats() {
            const [totals, sources, jobs, orphans] = await Promise.all([
                sql.query(
                    `${MEDIA_CTE} SELECT COUNT(*)::bigint AS total_count,
                        COALESCE(SUM(file_size), 0)::bigint AS total_bytes,
                        COUNT(*) FILTER (WHERE mime_type LIKE 'image/%')::bigint AS image_count,
                        COUNT(*) FILTER (WHERE mime_type LIKE 'video/%')::bigint AS video_count,
                        COUNT(*) FILTER (WHERE mime_type NOT LIKE 'image/%' AND mime_type NOT LIKE 'video/%')::bigint AS other_count
                     FROM media WHERE deleted_at IS NULL`
                ),
                sql.query(`${MEDIA_CTE} SELECT category, COUNT(*)::bigint AS file_count FROM media WHERE deleted_at IS NULL GROUP BY category ORDER BY category`),
                sql.query("SELECT COUNT(*) FILTER (WHERE attempts = 0)::bigint AS pending_count, COUNT(*) FILTER (WHERE attempts > 0)::bigint AS failed_count FROM media_deletion_jobs WHERE status = 'pending'"),
                sql.query(
                    `${MEDIA_CTE} SELECT COUNT(*)::bigint AS orphan_count FROM media AS media
                     WHERE media.deleted_at IS NULL AND NOT EXISTS (
                        SELECT 1 FROM media_references WHERE canonical_path = media.legacy_path
                     )`
                )
            ]);
            const total = totals[0] || {};
            const deletion = jobs[0] || {};
            return {
                totalCount: Number(total.total_count || 0),
                totalBytes: Number(total.total_bytes || 0),
                imageCount: Number(total.image_count || 0),
                videoCount: Number(total.video_count || 0),
                otherCount: Number(total.other_count || 0),
                sourceCounts: sources.map(row => ({ source: row.category, count: Number(row.file_count) })),
                pendingDeletionCount: Number(deletion.pending_count || 0),
                failedDeletionCount: Number(deletion.failed_count || 0),
                orphanCount: Number(orphans[0]?.orphan_count || 0)
            };
        },

        async recordAudit(entry) {
            const rows = await sql.query(
                `INSERT INTO media_admin_audit (id, admin_uid, action, media_id, canonical_path, original_filename, source_feature, result, reason)
                 VALUES ($1::uuid, $2, $3, $4::uuid, $5, $6, $7, $8, $9)
                 RETURNING id::text`,
                [entry.id, entry.adminUid, entry.action, entry.mediaId, entry.canonicalPath, entry.filename, entry.source, entry.result, entry.reason || null]
            );
            return rows[0]?.id || entry.id;
        }
    };
}