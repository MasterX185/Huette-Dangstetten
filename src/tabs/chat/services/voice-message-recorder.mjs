export const MAX_VOICE_MESSAGE_SECONDS = 120;
export const MAX_VOICE_MESSAGE_BYTES = 10 * 1024 * 1024;

const AUDIO_MIME_TYPES = [
    'audio/webm;codecs=opus',
    'audio/ogg;codecs=opus',
    'audio/mp4',
    'audio/webm',
    'audio/ogg'
];

export function getVoiceRecordingMimeType(MediaRecorderCtor = globalThis.MediaRecorder) {
    if (!MediaRecorderCtor) return '';
    return AUDIO_MIME_TYPES.find(type => MediaRecorderCtor.isTypeSupported?.(type)) || '';
}

export function voiceRecordingExtension(mimeType) {
    const type = String(mimeType || '').split(';')[0].trim().toLowerCase();
    if (type === 'audio/webm') return 'weba';
    if (type === 'audio/ogg') return 'ogg';
    if (type === 'audio/mp4' || type === 'audio/aac') return 'm4a';
    return 'webm';
}

export function createVoiceMessageRecorder({
    mediaDevices = globalThis.navigator?.mediaDevices,
    MediaRecorderCtor = globalThis.MediaRecorder,
    FileCtor = globalThis.File,
    now = () => Date.now(),
    setTimer = globalThis.setTimeout,
    clearTimer = globalThis.clearTimeout,
    maxDurationSeconds = MAX_VOICE_MESSAGE_SECONDS,
    onLimitReached = () => {}
} = {}) {
    let stream = null;
    let recorder = null;
    let chunks = [];
    let startedAt = 0;
    let timer = null;
    let completion = null;
    let resolveCompletion = null;
    let rejectCompletion = null;
    let cancelled = false;

    function releaseStream() {
        for (const track of stream?.getTracks?.() || []) track.stop();
        stream = null;
    }

    function finish() {
        clearTimer(timer);
        timer = null;
        releaseStream();
        const durationSeconds = Math.max(1, Math.min(maxDurationSeconds, Math.ceil((now() - startedAt) / 1000)));
        const type = recorder?.mimeType || chunks.find(chunk => chunk.type)?.type || 'audio/webm';
        const parts = chunks;
        chunks = [];
        recorder = null;
        const resolve = resolveCompletion;
        const reject = rejectCompletion;
        resolveCompletion = null;
        rejectCompletion = null;
        if (cancelled) {
            resolve?.(null);
            return;
        }
        try {
            if (!FileCtor) throw new Error('Dateien werden von diesem Gerät nicht unterstützt.');
            const file = new FileCtor(parts, `sprachnachricht.${voiceRecordingExtension(type)}`, { type });
            if (!file.size) throw new Error('Die Aufnahme enthält keine Audiodaten.');
            if (file.size > MAX_VOICE_MESSAGE_BYTES) throw new Error('Die Sprachnachricht überschreitet 10 MB.');
            resolve?.({ file, durationSeconds, mimeType: type });
        } catch (error) {
            reject?.(error);
        }
    }

    async function start() {
        if (recorder) throw new Error('Eine Aufnahme läuft bereits.');
        if (!mediaDevices?.getUserMedia || !MediaRecorderCtor) {
            throw new Error('Audioaufnahmen werden von diesem Browser oder Gerät nicht unterstützt.');
        }
        const mimeType = getVoiceRecordingMimeType(MediaRecorderCtor);
        stream = await mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false
        });
        try {
            recorder = new MediaRecorderCtor(stream, mimeType ? { mimeType, audioBitsPerSecond: 64_000 } : undefined);
        } catch (error) {
            releaseStream();
            throw error;
        }
        chunks = [];
        cancelled = false;
        startedAt = now();
        completion = new Promise((resolve, reject) => {
            resolveCompletion = resolve;
            rejectCompletion = reject;
        });
        recorder.addEventListener('dataavailable', event => {
            if (event.data?.size) chunks.push(event.data);
        });
        recorder.addEventListener('error', event => {
            const reject = rejectCompletion;
            rejectCompletion = null;
            resolveCompletion = null;
            clearTimer(timer);
            timer = null;
            releaseStream();
            recorder = null;
            chunks = [];
            reject?.(event.error || new Error('Audioaufnahme fehlgeschlagen.'));
        }, { once: true });
        recorder.addEventListener('stop', finish, { once: true });
        try {
            recorder.start(1000);
        } catch (error) {
            recorder = null;
            completion = null;
            resolveCompletion = null;
            rejectCompletion = null;
            chunks = [];
            releaseStream();
            throw error;
        }
        timer = setTimer(() => {
            if (recorder?.state === 'recording') {
                onLimitReached();
                recorder.stop();
            }
        }, maxDurationSeconds * 1000);
        return { mimeType: recorder.mimeType || mimeType, startedAt };
    }

    function stop() {
        if (!recorder) return completion || Promise.resolve(null);
        if (recorder.state === 'recording' || recorder.state === 'paused') recorder.stop();
        return completion;
    }

    async function cancel() {
        cancelled = true;
        if (!recorder) {
            releaseStream();
            chunks = [];
            return null;
        }
        if (recorder.state === 'recording' || recorder.state === 'paused') recorder.stop();
        return completion;
    }

    return {
        cancel,
        getDurationSeconds: () => recorder ? Math.max(0, Math.floor((now() - startedAt) / 1000)) : 0,
        start,
        stop
    };
}