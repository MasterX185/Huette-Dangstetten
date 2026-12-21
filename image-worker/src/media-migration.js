import {
    createObjectKey,
    deleteFile,
    fileExists,
    fileMatchesBytes,
    getFile,
    getFileMetadata,
    getStorageProvider,
    readFileBytes,
    saveFileMetadata,
    sha256,
    uploadFile
} from "./media-storage.js";

const MAX_MIGRATION_SIZE = 50 * 1024 * 1024;

export async function migrateMediaBatch({ env, items, offset = 0, limit = 5, dryRun = true, readLegacyFile, ownerUid = null }) {
    if (!Array.isArray(items) || !Number.isInteger(offset) || offset < 0 ||
        !Number.isInteger(limit) || limit < 1 || limit > 5 || typeof readLegacyFile !== "function") {
        throw new TypeError("Ungültige Migrationsparameter");
    }
    const page = items.slice(offset, offset + limit);
    const results = [];

    for (const item of page) {
        try {
            const storageProvider = getStorageProvider(item.category, item.mimeType);
            const existing = await getFileMetadata(env, item.legacyPath);
            if (existing?.deletedAt) {
                results.push({ legacyPath: item.legacyPath, status: "deleted" });
                continue;
            }
            if (existing && await fileExists(env, { provider: existing.storageProvider, key: existing.objectKey })) {
                results.push({ legacyPath: item.legacyPath, status: "already-migrated", storageProvider: existing.storageProvider });
                continue;
            }
            if (!Number.isSafeInteger(item.size) || item.size < 0 || item.size > MAX_MIGRATION_SIZE) {
                throw new Error("Dateigröße fehlt, ist ungültig oder überschreitet das Worker-Limit von 50 MiB");
            }
            if (dryRun) {
                results.push({ legacyPath: item.legacyPath, status: "ready", storageProvider });
                continue;
            }

            const source = await readLegacyFile(item);
            const bytes = await readFileBytes(source.body);
            if (bytes.byteLength !== item.size) throw new Error("Quelldateigröße stimmt nicht mit dem GitHub-Inventar überein");
            const checksumSha256 = await sha256(bytes);
            const legacyId = await sha256(new TextEncoder().encode(item.legacyPath));
            const extension = item.extension || "";
            const objectKey = createObjectKey(item.category, `legacy-${legacyId.slice(0, 40)}`, checksumSha256, extension);
            await uploadFile(env, {
                category: item.category,
                mimeType: item.mimeType,
                key: objectKey,
                body: bytes,
                cacheControl: "private, max-age=300",
                checksumSha256
            });

            try {
                const target = await getFile(env, { provider: storageProvider, key: objectKey });
                if (!target) throw new Error("Zieldatei fehlt nach dem Upload");
                if (!await fileMatchesBytes(target.body, bytes)) {
                    throw new Error("Prüfsumme der Zieldatei stimmt nicht überein");
                }
            } catch (error) {
                await deleteFile(env, { provider: storageProvider, key: objectKey }).catch(() => {});
                throw error;
            }

            const metadata = await saveFileMetadata(env, {
                id: crypto.randomUUID(),
                storageProvider,
                objectKey,
                originalFilename: item.originalFilename,
                mimeType: item.mimeType,
                fileSize: bytes.byteLength,
                checksumSha256,
                ownerUid,
                category: item.category,
                legacyPath: item.legacyPath
            });
            results.push({ legacyPath: item.legacyPath, status: "migrated", storageProvider, checksumSha256, metadataId: metadata?.id });
        } catch (error) {
            results.push({ legacyPath: item.legacyPath, status: "failed", error: error.message || "Migration fehlgeschlagen" });
        }
    }

    return {
        dryRun,
        total: items.length,
        offset,
        processed: results.length,
        nextOffset: offset + results.length < items.length ? offset + results.length : null,
        results
    };
}