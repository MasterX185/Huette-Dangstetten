import assert from "node:assert/strict";
import test from "node:test";
import { createChatReportStore } from "../src/chat-report-store.js";

function makeStore(queryImpl = async () => []) {
    const calls = [];
    const store = createChatReportStore({ DATABASE_URL: "postgres://test.invalid/db" }, connectionString => {
        assert.equal(connectionString, "postgres://test.invalid/db");
        return { async query(statement, parameters = []) {
            calls.push({ statement, parameters });
            return queryImpl(statement, parameters);
        } };
    });
    return { store, calls };
}

const reportId = "691b13fb-9bbb-4c7f-bbfb-3bb6e97a8345";

test("chat reports use parameterized writes, deduplication and bounded admin pagination", async () => {
    const { store, calls } = makeStore(async statement => statement.includes("INSERT INTO chat_reports") ? [{
        id: reportId, room_id: "global", reporter_uid: "member-1", reason: "prüfen", status: "open",
        created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z"
    }] : []);
    const report = await store.createReport({ id: reportId, roomId: "global", reporterUid: "member-1", reason: " prüfen " });
    assert.equal(report.reason, "prüfen");
    assert.match(calls[0].statement, /ON CONFLICT \(reporter_uid, room_id\) WHERE status = 'open'/);
    assert.deepEqual(calls[0].parameters, [reportId, "global", "member-1", "prüfen"]);

    await store.listReports({ limit: 26, offset: 25, status: "open" });
    assert.match(calls[1].statement, /LIMIT \$2 OFFSET \$3/);
    assert.deepEqual(calls[1].parameters, ["open", 26, 25]);
    await assert.rejects(store.listReports({ limit: 51 }), /Chatmeldungs-Abfrage/);
    await assert.rejects(store.createReport({ id: "bad", roomId: "global", reporterUid: "u", reason: "" }), /Chatmeldung/);
});

test("chat report review and audit operations are explicit and validated", async () => {
    const { store, calls } = makeStore(async statement => statement.includes("UPDATE chat_reports") ? [{
        id: reportId, room_id: "global", reporter_uid: "member-1", reason: "", status: "reviewed",
        created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:01:00Z", reviewed_at: "2026-12-01T10:01:00Z", reviewed_by: "admin-1"
    }] : []);
    assert.equal((await store.markReviewed(reportId, "admin-1")).status, "reviewed");
    await store.recordAudit({ id: "381b9004-6612-4c70-8b2e-8e3b96087d10", adminUid: "admin-1", reportId, action: "report_opened" });
    assert.equal(calls.length, 2);
    assert.match(calls[1].statement, /INSERT INTO chat_report_audit/);
    await assert.rejects(store.recordAudit({ id: reportId, adminUid: "admin-1", reportId, action: "invalid" }), /Audit-Eintrag/);
});

test("only reviewed reports can be deleted and the deletion audit is written atomically", async () => {
    const auditId = "381b9004-6612-4c70-8b2e-8e3b96087d10";
    let deleteCount = 0;
    const { store, calls } = makeStore(async statement => statement.includes("WITH removed") && deleteCount++ === 0 ? [{ report_id: reportId }] : []);
    assert.equal(await store.deleteReport(reportId, "admin-1", auditId), true);
    assert.match(calls[0].statement, /DELETE FROM chat_reports WHERE id = \$1::uuid AND status = 'reviewed'/);
    assert.match(calls[0].statement, /'report_deleted'/);
    assert.deepEqual(calls[0].parameters, [reportId, auditId, "admin-1"]);
    assert.equal(await store.deleteReport(reportId, "admin-1", auditId), false);
    assert.equal(calls.length, 2);
    await assert.rejects(store.deleteReport(reportId, "admin-1", "bad"), /Chatmeldungs-Aktion/);
});

test("reported chat messages are deleted only inside their report room and audited atomically", async () => {
    const auditId = "381b9004-6612-4c70-8b2e-8e3b96087d10";
    let deleteCount = 0;
    const { store, calls } = makeStore(async statement => statement.includes("WITH target_report") && deleteCount++ === 0 ? [{ message_id: "message-1" }] : []);

    assert.equal(await store.deleteReportedMessage({ id: auditId, adminUid: "admin-1", reportId, messageId: "message-1" }), true);
    assert.match(calls[0].statement, /DELETE FROM portal_documents document\s+USING target_report report/);
    assert.match(calls[0].statement, /document\.document_path = 'chats\/' \|\| report\.room_id \|\| '\/messages\/' \|\| \$4/);
    assert.match(calls[0].statement, /'message_deleted'/);
    assert.deepEqual(calls[0].parameters, [auditId, reportId, "admin-1", "message-1"]);
    assert.equal(await store.deleteReportedMessage({ id: auditId, adminUid: "admin-1", reportId, messageId: "message-1" }), false);
    await assert.rejects(store.deleteReportedMessage({ id: auditId, adminUid: "admin-1", reportId, messageId: "../other" }), /Chatnachrichten-Aktion/);
    assert.equal(calls.length, 2);
});