import assert from 'node:assert/strict';
import test from 'node:test';
import { createTurnIceServerProvider } from '../src/tabs/chat/services/turn-credentials.mjs';

test('loads TURN ICE servers with the authenticated portal token', async () => {
    let request;
    const iceServers = [{ urls: 'turn:free.expressturn.com:3478', username: 'temporary', credential: 'signed' }];
    const getIceServers = createTurnIceServerProvider({
        workerBaseUrl: 'https://worker.example/',
        getCurrentUser: () => ({ getIdToken: async () => 'firebase-id-token' }),
        fetchImpl: async (url, options) => {
            request = { url: String(url), options };
            return new Response(JSON.stringify({ iceServers }), { status: 200 });
        }
    });

    assert.deepEqual(await getIceServers(), iceServers);
    assert.equal(request.url, 'https://worker.example/turn-credentials');
    assert.equal(request.options.method, 'GET');
    assert.equal(request.options.headers.Authorization, 'Bearer firebase-id-token');
});

test('reports server errors instead of silently falling back to STUN-only calls', async () => {
    const getIceServers = createTurnIceServerProvider({
        workerBaseUrl: 'https://worker.example',
        getCurrentUser: () => ({ getIdToken: async () => 'firebase-id-token' }),
        fetchImpl: async () => new Response(JSON.stringify({ error: 'Expressturn ist nicht konfiguriert.' }), { status: 503 })
    });

    await assert.rejects(getIceServers(), /Expressturn ist nicht konfiguriert/);
});