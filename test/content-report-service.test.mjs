import assert from 'node:assert/strict';
import test from 'node:test';
import { createContentReportService } from '../src/shared/services/content-report-service.js';

const user = { uid: 'member-1', getIdToken: async () => 'firebase-token' };

test('content reporting sends only an allowlisted target and the Firebase identity token', async () => {
    let request;
    const lifetime = new AbortController();
    const service = createContentReportService({
        workerBaseUrl: 'https://worker.example/',
        getCurrentUser: () => user,
        signal: lifetime.signal,
        fetchImpl: async (url, options) => {
            request = { url, options };
            return new Response(JSON.stringify({ report: { id: 'report-id' }, notificationQueued: true }), { status: 201 });
        }
    });

    const result = await service.submitReport({
        targetType: 'blog_comment',
        targetId: 'comment-1',
        parentId: 'blog-1',
        reason: 'Bitte prüfen'
    });

    assert.equal(request.url, 'https://worker.example/content-reports');
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.headers.Authorization, 'Bearer firebase-token');
    assert.equal(request.options.signal, lifetime.signal);
    assert.deepEqual(JSON.parse(request.options.body), {
        targetType: 'blog_comment',
        targetId: 'comment-1',
        parentId: 'blog-1',
        reason: 'Bitte prüfen'
    });
    assert.equal(result.report.id, 'report-id');
    assert.equal(result.notificationQueued, true);
});

test('content reporting rejects unsupported targets and propagates Worker errors', async () => {
    const service = createContentReportService({
        workerBaseUrl: 'https://worker.example',
        getCurrentUser: () => user,
        fetchImpl: async () => new Response(JSON.stringify({ error: 'Nicht gefunden.' }), { status: 404 })
    });

    await assert.rejects(service.submitReport({ targetType: 'arbitrary_path', targetId: '../../secrets' }), /Ungültiges Meldeziel/);
    await assert.rejects(service.submitReport({ targetType: 'gallery_photo', targetId: 'photo-1' }), /Nicht gefunden/);
});