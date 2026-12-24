import assert from 'node:assert/strict';
import test from 'node:test';
import { createContentReportStore } from '../src/content-report-store.js';

function makeStore(queryImpl = async () => []) {
    const calls = [];
    const store = createContentReportStore({ DATABASE_URL: 'postgres://test.invalid/db' }, () => ({
        async query(statement, parameters = []) {
            calls.push({ statement, parameters });
            return queryImpl(statement, parameters);
        }
    }));
    return { store, calls };
}

const reportId = 'c41b1bb3-6eb1-4d55-83a8-88f0572e5720';
const auditId = 'e09ce3c1-c91c-4c79-9b65-80170e416d34';
const reportRow = {
    id: reportId,
    target_type: 'blog_comment',
    target_id: 'comment-1',
    parent_id: 'blog-1',
    target_path: 'blogs/blog-1/comments/comment-1',
    target_label: 'Blog-Kommentar',
    snapshot: { text: 'Bitte prüfen' },
    reporter_uid: 'member-1',
    reason: 'Meldungsgrund',
    status: 'open',
    created_at: '2026-12-01T10:00:00Z'
};

test('content report persistence validates targets, snapshots and bounded admin pagination', async () => {
    const { store, calls } = makeStore(async statement => statement.includes('INSERT INTO content_reports') ? [reportRow] : []);
    const report = await store.createReport({
        id: reportId,
        targetType: 'blog_comment',
        targetId: 'comment-1',
        parentId: 'blog-1',
        targetPath: 'blogs/blog-1/comments/comment-1',
        targetLabel: 'Blog-Kommentar',
        snapshot: { text: 'Bitte prüfen' },
        reporterUid: 'member-1',
        reason: ' Meldungsgrund '
    });

    assert.equal(report.targetType, 'blog_comment');
    assert.deepEqual(JSON.parse(calls[0].parameters[6]), { text: 'Bitte prüfen' });
    assert.match(calls[0].statement, /ON CONFLICT \(reporter_uid, target_path\) WHERE status = 'open'/);
    await store.listReports({ limit: 26, offset: 25, status: 'open' });
    assert.match(calls[1].statement, /LIMIT \$2 OFFSET \$3/);
    assert.deepEqual(calls[1].parameters, ['open', 26, 25]);
    await assert.rejects(store.createReport({ ...reportRow, targetType: 'arbitrary' }), /Inhaltsmeldung/);
    await assert.rejects(store.listReports({ limit: 51 }), /Inhaltsmeldungs-Abfrage/);
});

test('content report review and reviewed deletion retain a tamper-resistant audit', async () => {
    let deleteResult = true;
    const { store, calls } = makeStore(async statement => {
        if (statement.includes('WITH updated')) return [{ ...reportRow, status: 'reviewed', reviewed_by: 'admin-1' }];
        if (statement.includes('WITH removed')) return deleteResult ? [{ report_id: reportId }] : [];
        return [];
    });

    assert.equal((await store.markReviewed(reportId, 'admin-1', auditId)).status, 'reviewed');
    assert.match(calls[0].statement, /INSERT INTO content_report_audit/);
    assert.equal(await store.deleteReport(reportId, 'admin-1', auditId), true);
    assert.match(calls[1].statement, /status = 'reviewed'/);
    assert.match(calls[1].statement, /INSERT INTO content_report_audit/);
    deleteResult = false;
    assert.equal(await store.deleteReport(reportId, 'admin-1', auditId), false);
    await assert.rejects(store.deleteReport(reportId, 'admin-1', 'invalid'), /Inhaltsmeldungs-Aktion/);
});