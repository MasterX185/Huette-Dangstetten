import { neon } from "@neondatabase/serverless";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapReport(row) {
    if (!row) return null;
    return {
        id: row.id,
        roomId: row.room_id,
        reporterUid: row.reporter_uid,
        reason: row.reason || "",
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        reviewedAt: row.reviewed_at,
        reviewedBy: row.reviewed_by
    };
}

export function createChatReportStore(env, createSql = neon) {
    if (typeof env?.DATABASE_URL !== "string" || !env.DATABASE_URL.trim()) {
        throw new Error("DATABASE_URL ist im Worker nicht konfiguriert");
    }
    const sql = createSql(env.DATABASE_URL);
    return {
        async createReport({ id, roomId, reporterUid, reason }) {
            if (!UUID_PATTERN.test(id || "") || typeof roomId !== "string" || roomId.length > 512 ||
                typeof reporterUid !== "string" || reporterUid.length < 1 || reporterUid.length > 256 ||
                typeof reason !== "string" || reason.length > 1000) {
                throw new TypeError("Ungültige Chatmeldung");
            }
            const rows = await sql.query(
                `INSERT INTO chat_reports (id, room_id, reporter_uid, reason)
                 VALUES ($1::uuid, $2, $3, $4)
                 ON CONFLICT (reporter_uid, room_id) WHERE status = 'open'
                 DO UPDATE SET reason = EXCLUDED.reason, updated_at = now()
                 RETURNING id::text, room_id, reporter_uid, reason, status, created_at, updated_at, reviewed_at, reviewed_by`,
                [id, roomId, reporterUid, reason.trim()]
            );
            return mapReport(rows[0]);
        },

        async listReports({ limit = 25, offset = 0, status = "open" } = {}) {
            if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 100000 ||
                !["open", "reviewed", "all"].includes(status)) {
                throw new TypeError("Ungültige Chatmeldungs-Abfrage");
            }
            const rows = await sql.query(
                `SELECT id::text, room_id, reporter_uid, reason, status, created_at, updated_at, reviewed_at, reviewed_by
                 FROM chat_reports
                 ${status === "all" ? "" : "WHERE status = $1"}
                 ORDER BY created_at DESC, id DESC LIMIT $${status === "all" ? 1 : 2} OFFSET $${status === "all" ? 2 : 3}`,
                status === "all" ? [limit, offset] : [status, limit, offset]
            );
            return rows.map(mapReport);
        },

        async getReport(id) {
            if (!UUID_PATTERN.test(id || "")) throw new TypeError("Ungültige Chatmeldungs-ID");
            const rows = await sql.query(
                `SELECT id::text, room_id, reporter_uid, reason, status, created_at, updated_at, reviewed_at, reviewed_by
                 FROM chat_reports WHERE id = $1::uuid LIMIT 1`,
                [id]
            );
            return mapReport(rows[0]);
        },

        async markReviewed(id, adminUid) {
            if (!UUID_PATTERN.test(id || "") || typeof adminUid !== "string" || !adminUid || adminUid.length > 256) {
                throw new TypeError("Ungültige Chatmeldungs-Aktion");
            }
            const rows = await sql.query(
                `UPDATE chat_reports SET status = 'reviewed', reviewed_at = COALESCE(reviewed_at, now()),
                    reviewed_by = COALESCE(reviewed_by, $2), updated_at = now()
                 WHERE id = $1::uuid
                 RETURNING id::text, room_id, reporter_uid, reason, status, created_at, updated_at, reviewed_at, reviewed_by`,
                [id, adminUid]
            );
            return mapReport(rows[0]);
        },

        async deleteReport(id, adminUid, auditId) {
            if (!UUID_PATTERN.test(id || "") || !UUID_PATTERN.test(auditId || "") ||
                typeof adminUid !== "string" || !adminUid || adminUid.length > 256) {
                throw new TypeError("Ungültige Chatmeldungs-Aktion");
            }
            const rows = await sql.query(
                `WITH removed AS (
                    DELETE FROM chat_reports WHERE id = $1::uuid AND status = 'reviewed' RETURNING id
                 ), audited AS (
                    INSERT INTO chat_report_audit (id, admin_uid, report_id, action)
                    SELECT $2::uuid, $3, removed.id, 'report_deleted' FROM removed
                    RETURNING report_id
                 )
                 SELECT report_id::text FROM audited`,
                [id, auditId, adminUid]
            );
            return rows.length > 0;
        },

        async deleteReportedMessage({ id, adminUid, reportId, messageId }) {
            if (!UUID_PATTERN.test(id || "") || !UUID_PATTERN.test(reportId || "") ||
                typeof adminUid !== "string" || !adminUid || adminUid.length > 256 ||
                typeof messageId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(messageId)) {
                throw new TypeError("Ungültige Chatnachrichten-Aktion");
            }
            const rows = await sql.query(
                `WITH target_report AS (
                    SELECT id, room_id FROM chat_reports WHERE id = $2::uuid
                 ), removed AS (
                    DELETE FROM portal_documents document
                    USING target_report report
                    WHERE document.document_path = 'chats/' || report.room_id || '/messages/' || $4
                    RETURNING document.document_path
                 ), audited AS (
                    INSERT INTO chat_report_audit (id, admin_uid, report_id, action, message_id)
                    SELECT $1::uuid, $3, report.id, 'message_deleted', $4
                    FROM target_report report, removed
                    RETURNING message_id
                 )
                 SELECT message_id FROM audited`,
                [id, reportId, adminUid, messageId]
            );
            return rows.length > 0;
        },

        async recordAudit({ id, adminUid, reportId, action }) {
            if (!UUID_PATTERN.test(id || "") || !UUID_PATTERN.test(reportId || "") ||
                typeof adminUid !== "string" || !adminUid || adminUid.length > 256 ||
                !["report_opened", "report_reviewed", "report_deleted"].includes(action)) {
                throw new TypeError("Ungültiger Chatmeldungs-Audit-Eintrag");
            }
            await sql.query(
                "INSERT INTO chat_report_audit (id, admin_uid, report_id, action) VALUES ($1::uuid, $2, $3::uuid, $4)",
                [id, adminUid, reportId, action]
            );
            return id;
        }
    };
}