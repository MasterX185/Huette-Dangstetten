import { neon } from '@neondatabase/serverless';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TARGET_TYPES = new Set(['blog_post', 'blog_comment', 'gallery_photo']);

function mapReport(row) {
    if (!row) return null;
    return {
        id: row.id,
        targetType: row.target_type,
        targetId: row.target_id,
        parentId: row.parent_id || '',
        targetPath: row.target_path,
        targetLabel: row.target_label,
        snapshot: row.snapshot,
        reporterUid: row.reporter_uid,
        reason: row.reason || '',
        status: row.status,
        createdAt: row.created_at,
        reviewedAt: row.reviewed_at,
        reviewedBy: row.reviewed_by
    };
}

export function createContentReportStore(env, createSql = neon) {
    if (typeof env?.DATABASE_URL !== 'string' || !env.DATABASE_URL.trim()) {
        throw new Error('DATABASE_URL ist im Worker nicht konfiguriert');
    }
    const sql = createSql(env.DATABASE_URL);

    return {
        async createReport({ id, targetType, targetId, parentId = '', targetPath, targetLabel, snapshot, reporterUid, reason }) {
            if (!UUID_PATTERN.test(id || '') || !TARGET_TYPES.has(targetType) ||
                typeof targetId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(targetId) ||
                (parentId && (typeof parentId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(parentId))) ||
                (targetType === 'blog_comment' ? !parentId : Boolean(parentId)) ||
                typeof targetPath !== 'string' || targetPath.length > 1500 || targetPath.startsWith('/') ||
                typeof targetLabel !== 'string' || targetLabel.length < 1 || targetLabel.length > 120 ||
                !snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) ||
                typeof reporterUid !== 'string' || reporterUid.length < 1 || reporterUid.length > 256 ||
                typeof reason !== 'string' || reason.length > 1000) {
                throw new TypeError('Ungültige Inhaltsmeldung');
            }
            const serializedSnapshot = JSON.stringify(snapshot);
            if (new TextEncoder().encode(serializedSnapshot).byteLength > 12000) {
                throw new TypeError('Inhaltsmeldung überschreitet die erlaubte Größe');
            }
            const rows = await sql.query(
                `INSERT INTO content_reports (
                    id, target_type, target_id, parent_id, target_path, target_label, snapshot, reporter_uid, reason
                 ) VALUES ($1::uuid, $2, $3, NULLIF($4, ''), $5, $6, $7::jsonb, $8, $9)
                 ON CONFLICT (reporter_uid, target_path) WHERE status = 'open'
                 DO UPDATE SET reason = EXCLUDED.reason, snapshot = EXCLUDED.snapshot, updated_at = now()
                 RETURNING id::text, target_type, target_id, parent_id, target_path, target_label, snapshot,
                    reporter_uid, reason, status, created_at, reviewed_at, reviewed_by`,
                [id, targetType, targetId, parentId, targetPath, targetLabel, serializedSnapshot, reporterUid, reason.trim()]
            );
            return mapReport(rows[0]);
        },

        async listReports({ limit = 25, offset = 0, status = 'open' } = {}) {
            if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 100000 ||
                !['open', 'reviewed', 'all'].includes(status)) {
                throw new TypeError('Ungültige Inhaltsmeldungs-Abfrage');
            }
            const rows = await sql.query(
                `SELECT id::text, target_type, target_id, parent_id, target_path, target_label, snapshot,
                    reporter_uid, reason, status, created_at, reviewed_at, reviewed_by
                 FROM content_reports
                 ${status === 'all' ? '' : 'WHERE status = $1'}
                 ORDER BY created_at DESC, id DESC LIMIT $${status === 'all' ? 1 : 2} OFFSET $${status === 'all' ? 2 : 3}`,
                status === 'all' ? [limit, offset] : [status, limit, offset]
            );
            return rows.map(mapReport);
        },

        async getReport(id) {
            if (!UUID_PATTERN.test(id || '')) throw new TypeError('Ungültige Inhaltsmeldungs-ID');
            const rows = await sql.query(
                `SELECT id::text, target_type, target_id, parent_id, target_path, target_label, snapshot,
                    reporter_uid, reason, status, created_at, reviewed_at, reviewed_by
                 FROM content_reports WHERE id = $1::uuid LIMIT 1`,
                [id]
            );
            return mapReport(rows[0]);
        },

        async markReviewed(id, adminUid, auditId) {
            if (!UUID_PATTERN.test(id || '') || !UUID_PATTERN.test(auditId || '') ||
                typeof adminUid !== 'string' || !adminUid || adminUid.length > 256) {
                throw new TypeError('Ungültige Inhaltsmeldungs-Aktion');
            }
            const rows = await sql.query(
                `WITH updated AS (
                    UPDATE content_reports SET status = 'reviewed', reviewed_at = COALESCE(reviewed_at, now()),
                        reviewed_by = COALESCE(reviewed_by, $2), updated_at = now()
                    WHERE id = $1::uuid
                    RETURNING id, target_type, target_id, parent_id, target_path, target_label, snapshot,
                        reporter_uid, reason, status, created_at, reviewed_at, reviewed_by
                 ), audited AS (
                    INSERT INTO content_report_audit (id, admin_uid, report_id, action)
                    SELECT $3::uuid, $2, updated.id, 'report_reviewed' FROM updated
                    RETURNING report_id
                 )
                 SELECT updated.id::text, updated.target_type, updated.target_id, updated.parent_id,
                    updated.target_path, updated.target_label, updated.snapshot, updated.reporter_uid,
                    updated.reason, updated.status, updated.created_at, updated.reviewed_at, updated.reviewed_by
                 FROM updated JOIN audited ON audited.report_id = updated.id`,
                [id, adminUid, auditId]
            );
            return mapReport(rows[0]);
        },

        async deleteReport(id, adminUid, auditId) {
            if (!UUID_PATTERN.test(id || '') || !UUID_PATTERN.test(auditId || '') ||
                typeof adminUid !== 'string' || !adminUid || adminUid.length > 256) {
                throw new TypeError('Ungültige Inhaltsmeldungs-Aktion');
            }
            const rows = await sql.query(
                `WITH removed AS (
                    DELETE FROM content_reports WHERE id = $1::uuid AND status = 'reviewed' RETURNING id
                 ), audited AS (
                    INSERT INTO content_report_audit (id, admin_uid, report_id, action)
                    SELECT $2::uuid, $3, removed.id, 'report_deleted' FROM removed
                    RETURNING report_id
                 )
                 SELECT report_id::text FROM audited`,
                [id, auditId, adminUid]
            );
            return rows.length > 0;
        },

        async recordAudit({ id, adminUid, reportId, action }) {
            if (!UUID_PATTERN.test(id || '') || !UUID_PATTERN.test(reportId || '') ||
                typeof adminUid !== 'string' || !adminUid || adminUid.length > 256 ||
                !['report_opened', 'report_reviewed', 'report_deleted'].includes(action)) {
                throw new TypeError('Ungültiger Inhaltsmeldungs-Audit-Eintrag');
            }
            await sql.query(
                'INSERT INTO content_report_audit (id, admin_uid, report_id, action) VALUES ($1::uuid, $2, $3::uuid, $4)',
                [id, adminUid, reportId, action]
            );
            return id;
        }
    };
}