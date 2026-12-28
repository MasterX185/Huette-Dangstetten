import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const chatMarkup = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const voiceSender = await import('../src/tabs/chat/services/voice-message-sender.mjs');
const callService = await import('../src/tabs/chat/services/webrtc-call-service.mjs');

function buttonMarkup(id) {
    return chatMarkup.match(new RegExp(`<button id="${id}"[^>]*>[\\s\\S]*?<\\/button>`))?.[0] || '';
}

test('dictation and voice-message controls use distinct icons', () => {
    const dictationButton = buttonMarkup('chat-speech-btn');
    const voiceMessageButton = buttonMarkup('chat-voice-record-btn');

    assert.match(dictationButton, /aria-label="Spracheingabe"/);
    assert.match(voiceMessageButton, /aria-label="Sprachnachricht aufnehmen"/);
    assert.notEqual(dictationButton.match(/<svg[\s\S]*?<\/svg>/)?.[0], voiceMessageButton.match(/<svg[\s\S]*?<\/svg>/)?.[0]);
});

test('voice-message send guard suppresses overlapping sends but allows a retry', async () => {
    assert.equal(typeof voiceSender.createVoiceMessageSendGuard, 'function');

    let sendCount = 0;
    let releaseSend;
    const send = voiceSender.createVoiceMessageSendGuard(async () => {
        sendCount += 1;
        if (sendCount === 1) await new Promise(resolve => { releaseSend = resolve; });
        return true;
    });
    const first = send();
    const second = send();

    assert.equal(await second, false);
    assert.equal(sendCount, 1);
    releaseSend();
    assert.equal(await first, true);
    assert.equal(await send(), true);
    assert.equal(sendCount, 2);
});

test('voice-message send guard shares a lock across handlers attached to the same button', async () => {
    const button = {};
    let sendCount = 0;
    let releaseSend;
    const send = async () => {
        sendCount += 1;
        await new Promise(resolve => { releaseSend = resolve; });
        return true;
    };
    const firstHandler = voiceSender.createVoiceMessageSendGuard(send, () => button);
    const duplicateHandler = voiceSender.createVoiceMessageSendGuard(send, () => button);

    const first = firstHandler();
    assert.equal(await duplicateHandler(), false);
    assert.equal(sendCount, 1);
    releaseSend();
    assert.equal(await first, true);
});

test('call failures distinguish microphone permission from Realtime Database rules', () => {
    assert.equal(typeof callService.describeWebRtcCallError, 'function');

    const microphoneError = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    const databaseError = Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' });

    assert.match(callService.describeWebRtcCallError(microphoneError), /Mikrofonzugriff/i);
    assert.match(callService.describeWebRtcCallError(databaseError), /database\.rules\.json/i);
});