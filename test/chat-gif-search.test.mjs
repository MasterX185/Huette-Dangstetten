import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatGifSearchService, isTrustedChatGifAnalyticsUrl, isTrustedChatGifUrl, reportChatGifAnalytics } from '../src/tabs/chat/services/chat-gif-search.mjs';
import { createChatMessageSendGuard, createSharedChatMessageSendGuard } from '../src/tabs/chat/services/chat-message-sender.mjs';

test('GIPHY search uses authenticated Worker requests and keeps only trusted result URLs', async () => {
    let request;
    const service = createChatGifSearchService({
        workerBaseUrl: 'https://worker.example',
        getCurrentUser: () => ({ getIdToken: async () => 'firebase-token' }),
        fetchImpl: async (url, options) => {
            request = { url: new URL(url), options };
            return new Response(JSON.stringify({ items: [
                { id: 'good', title: 'Berge', url: 'https://media1.giphy.com/good.gif', previewUrl: 'https://i.giphy.com/good-small.gif' },
                { id: 'bad', title: 'Unsicher', url: 'https://example.net/bad.gif', previewUrl: 'https://media1.giphy.com/preview.gif' }
            ] }), { status: 200 });
        }
    });

    const items = await service.search({ query: ' Berge ', type: 'sticker' });
    assert.equal(request.url.pathname, '/chat-gifs');
    assert.equal(request.url.searchParams.get('type'), 'sticker');
    assert.equal(request.url.searchParams.get('q'), 'Berge');
    assert.equal(request.options.headers.Authorization, 'Bearer firebase-token');
    assert.deepEqual(items.map(item => item.id), ['good']);
});

test('GIPHY URL allowlist excludes non-HTTPS, deceptive and unrelated hosts', () => {
    assert.equal(isTrustedChatGifUrl('https://media2.giphy.com/asset.gif'), true);
    assert.equal(isTrustedChatGifUrl('https://i.giphy.com/asset.gif'), true);
    assert.equal(isTrustedChatGifUrl('http://media2.giphy.com/asset.gif'), false);
    assert.equal(isTrustedChatGifUrl('https://media2.giphy.com.attacker.example/asset.gif'), false);
    assert.equal(isTrustedChatGifUrl('https://attacker.example/asset.gif'), false);
});

test('GIPHY analytics accepts only official action URLs and cannot interrupt chat', async () => {
    const analyticsUrl = 'https://giphy-analytics.giphy.com/v2/pingback_simple?analytics_response_payload=opaque&action_type=SENT';
    assert.equal(isTrustedChatGifAnalyticsUrl(analyticsUrl), true);
    assert.equal(isTrustedChatGifAnalyticsUrl('https://attacker.example/v2/pingback_simple?analytics_response_payload=x&action_type=SENT'), false);
    assert.equal(isTrustedChatGifAnalyticsUrl('https://giphy-analytics.giphy.com/other?analytics_response_payload=x&action_type=SENT'), false);
    const requests = [];
    reportChatGifAnalytics(analyticsUrl, async (...args) => { requests.push(args); });
    reportChatGifAnalytics('https://attacker.example/track', async (...args) => { requests.push(args); });
    await Promise.resolve();
    assert.equal(requests.length, 1);
    const requestUrl = new URL(requests[0][0]);
    assert.equal(requestUrl.origin + requestUrl.pathname, 'https://giphy-analytics.giphy.com/v2/pingback_simple');
    assert.ok(requestUrl.searchParams.get('customer_id'));
    assert.ok(requestUrl.searchParams.get('ts'));
    assert.equal(requests[0][1].mode, 'no-cors');
});

test('message-send guard ignores overlapping submission attempts and permits later sends', async () => {
    let sendCount = 0;
    let release;
    const guard = createChatMessageSendGuard(() => {
        sendCount += 1;
        if (sendCount === 1) return new Promise(resolve => { release = resolve; });
        return Promise.resolve(true);
    });

    const first = guard('Hallo');
    await Promise.resolve();
    assert.equal(await guard('Hallo'), false);
    assert.equal(sendCount, 1);
    release(true);
    assert.equal(await first, true);
    assert.equal(await guard('Noch eine Nachricht'), true);
    assert.equal(sendCount, 2);
});

test('message-send guard coordinates handlers belonging to the same chat container', async () => {
    const chatRoot = {};
    let sendCount = 0;
    let release;
    const firstHandler = createSharedChatMessageSendGuard(() => {
        sendCount += 1;
        return new Promise(resolve => { release = resolve; });
    }, chatRoot);
    const secondHandler = createSharedChatMessageSendGuard(async () => {
        sendCount += 1;
        return true;
    }, chatRoot);

    const first = firstHandler('Hallo');
    await Promise.resolve();
    assert.equal(await secondHandler('Hallo'), false);
    assert.equal(sendCount, 1);
    release(true);
    assert.equal(await first, true);
    assert.equal(await secondHandler('Noch eine Nachricht'), true);
    assert.equal(sendCount, 2);
});

test('independent chat send guards remain isolated', async () => {
    const guards = [createChatMessageSendGuard(async () => true), createChatMessageSendGuard(async () => true)];
    assert.deepEqual(await Promise.all(guards.map(guard => guard('Hallo'))), [true, true]);
});