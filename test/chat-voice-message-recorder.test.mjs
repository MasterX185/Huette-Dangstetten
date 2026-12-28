import assert from 'node:assert/strict';
import test from 'node:test';
import {
    createVoiceMessageRecorder,
    getVoiceRecordingMimeType,
    voiceRecordingExtension
} from '../src/tabs/chat/services/voice-message-recorder.mjs';

function createRecorderFixture({ getUserMedia, now = () => 10_000, timer = null } = {}) {
    const tracks = [{ stopped: false, stop() { this.stopped = true; } }];
    const stream = { getTracks: () => tracks, getAudioTracks: () => tracks };
    const recorderInstances = [];

    class FakeMediaRecorder {
        static isTypeSupported(type) { return type === 'audio/webm;codecs=opus'; }
        constructor(receivedStream, options = {}) {
            this.stream = receivedStream;
            this.mimeType = options.mimeType || 'audio/webm';
            this.state = 'inactive';
            this.listeners = new Map();
            recorderInstances.push(this);
        }
        addEventListener(type, callback) {
            const callbacks = this.listeners.get(type) || [];
            callbacks.push(callback);
            this.listeners.set(type, callbacks);
        }
        emit(type, event = {}) {
            for (const callback of [...(this.listeners.get(type) || [])]) callback(event);
        }
        start() { this.state = 'recording'; }
        stop() {
            this.state = 'inactive';
            this.emit('dataavailable', { data: { size: 12, type: this.mimeType } });
            this.emit('stop');
        }
    }

    class FakeFile {
        constructor(parts, name, options) {
            this.parts = parts;
            this.name = name;
            this.type = options.type;
            this.size = parts.reduce((total, part) => total + part.size, 0);
        }
    }

    const service = createVoiceMessageRecorder({
        mediaDevices: { getUserMedia: getUserMedia || (async () => stream) },
        MediaRecorderCtor: FakeMediaRecorder,
        FileCtor: FakeFile,
        now,
        setTimer: callback => {
            if (timer) timer.callback = callback;
            return 42;
        },
        clearTimer: () => {}
    });
    return { service, tracks, recorderInstances, stream, timer, MediaRecorderCtor: FakeMediaRecorder, FileCtor: FakeFile };
}

test('voice recorder produces a bounded audio file and releases the microphone', async () => {
    let time = 10_000;
    const fixture = createRecorderFixture({ now: () => time });
    await fixture.service.start();
    time += 4_100;

    const recording = await fixture.service.stop();

    assert.equal(recording.file.name, 'sprachnachricht.weba');
    assert.equal(recording.file.type, 'audio/webm;codecs=opus');
    assert.equal(recording.file.size, 12);
    assert.equal(recording.durationSeconds, 5);
    assert.equal(fixture.tracks[0].stopped, true);
});

test('voice recorder cancellation discards captured bytes and stops microphone tracks', async () => {
    const fixture = createRecorderFixture();
    await fixture.service.start();

    const result = await fixture.service.cancel();

    assert.equal(result, null);
    assert.equal(fixture.tracks[0].stopped, true);
});

test('voice recorder reports unsupported input and microphone permission failures', async () => {
    assert.equal(getVoiceRecordingMimeType(null), '');
    assert.equal(voiceRecordingExtension('audio/ogg;codecs=opus'), 'ogg');
    const permissionError = Object.assign(new Error('permission denied'), { name: 'NotAllowedError' });
    const fixture = createRecorderFixture({ getUserMedia: async () => { throw permissionError; } });

    await assert.rejects(fixture.service.start(), error => error === permissionError);
});

test('voice recorder enforces the maximum duration and notifies the view', async () => {
    let notified = 0;
    const fixture = createRecorderFixture({ timer: {} });
    const service = createVoiceMessageRecorder({
        mediaDevices: { getUserMedia: async () => fixture.stream },
        MediaRecorderCtor: fixture.MediaRecorderCtor,
        FileCtor: fixture.FileCtor,
        setTimer: callback => { fixture.timer.callback = callback; return 42; },
        clearTimer: () => {},
        maxDurationSeconds: 2,
        onLimitReached: () => { notified += 1; }
    });
    await service.start();
    fixture.timer.callback();
    const result = await service.stop();
    assert.equal(result.durationSeconds, 1);
    assert.equal(notified, 1);
});