import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemberAccessService } from '../src/admin/member-access.js';

function createFixture(profile = { role: 'admin' }, responseBody = {}) {
    const calls = [];
    const user = { getIdToken: async () => 'firebase-id-token' };
    return {
        calls,
        service: createMemberAccessService({
            getProfile: () => profile,
            getCurrentUser: () => user,
            workerBaseUrl: 'https://worker.example',
            fetchImpl: async (url, options) => {
                calls.push({ url, options });
                return new Response(JSON.stringify(responseBody), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
        })
    };
}

test('admin approval client lists worker-managed registrations without using Firebase UIDs', async () => {
    const { calls, service } = createFixture({ role: 'admin' }, { requests: [{ id: 'random-review-id', name: 'Neue Person' }] });
    const requests = await service.listRegistrationRequests();

    assert.deepEqual(requests, [{ id: 'random-review-id', name: 'Neue Person' }]);
    assert.equal(calls[0].url, 'https://worker.example/registration-requests');
    assert.equal(calls[0].options.method, 'GET');
    assert.equal(calls[0].options.headers.Authorization, 'Bearer firebase-id-token');
    assert.equal(calls[0].options.body, undefined);
});

test('admin decisions use opaque review references and validate client role and payload', async () => {
    const { calls, service } = createFixture({ role: 'admin' }, { status: 'approved', emailQueued: true });
    const result = await service.decideRegistrationRequest('random-review-id', 'approve');
    assert.deepEqual(result, { status: 'approved', emailQueued: true });
    const payload = JSON.parse(calls[0].options.body);
    assert.deepEqual(payload, { action: 'approve', requestId: 'random-review-id' });

    const nonAdmin = createFixture({ role: 'user' });
    await assert.rejects(() => nonAdmin.service.listRegistrationRequests(), /Nur Administratoren/);
    assert.equal(nonAdmin.calls.length, 0);
    await assert.rejects(() => service.decideRegistrationRequest('../private-user-id', 'approve'), /Ungültige Anfrage/);
    await assert.rejects(() => service.decideRegistrationRequest('random-review-id', 'grant'), /Ungültige Registrierungsaktion/);
});