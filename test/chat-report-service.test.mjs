import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatReportService } from '../src/tabs/chat/services/chat-report-service.js';

test('chat report submission sends the selected room through the authenticated Worker endpoint', async () => {
    let request;
    const service = createChatReportService({
        workerBaseUrl: 'https://worker.example/',
        getCurrentUser: () => ({ uid: 'member-1', async getIdToken() { return 'id-token'; } }),
        fetchImpl: async (url, options) => {
            request = { url, options };
            return new Response(JSON.stringify({ report: { id: 'report-id', status: 'open' } }), { status: 201 });
        }
    });
    const report = await service.submitReport('dm_member-1_other', ' Bitte prüfen ');
    assert.equal(report.status, 'open');
    assert.equal(request.url, 'https://worker.example/chat-reports');
    assert.equal(request.options.headers.Authorization, 'Bearer id-token');
    assert.deepEqual(JSON.parse(request.options.body), { roomId: 'dm_member-1_other', reason: 'Bitte prüfen' });
});

test('chat report submission rejects missing authentication and malformed room input before network access', async () => {
    const service = createChatReportService({
        workerBaseUrl: 'https://worker.example',
        getCurrentUser: () => null,
        fetchImpl: async () => { throw new Error('network must not be used'); }
    });
    await assert.rejects(service.submitReport('global'), /Anmeldung/);
    await assert.rejects(service.submitReport('dm/other'), /Ungültige Chatmeldung/);
});