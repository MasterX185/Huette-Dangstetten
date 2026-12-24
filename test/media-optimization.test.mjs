import assert from 'node:assert/strict';
import test from 'node:test';
import {
    createImageOptimizationService,
    getImageOptimizationPlan,
    getResizedImageDimensions
} from '../src/shared/media/image-optimization.js';

function makeFile(type, size, name = 'photo.jpg') {
    return new File([new Uint8Array(size)], name, { type, lastModified: 1_700_000_000_000 });
}

function makeService({ width = 4000, height = 2000, encodeBlob } = {}) {
    const calls = [];
    let disposed = 0;
    const service = createImageOptimizationService({
        decode: async () => ({ source: {}, width, height, dispose: () => { disposed += 1; } }),
        encode: async (source, outputWidth, outputHeight, type, quality) => {
            calls.push({ outputWidth, outputHeight, type, quality });
            return encodeBlob ? encodeBlob(type, calls.length) : new Blob([new Uint8Array(300_000)], { type });
        }
    });
    return { service, calls, disposed: () => disposed };
}

test('resizes oversized images proportionally without upscaling small images', () => {
    assert.deepEqual(getResizedImageDimensions(4000, 2000, 2560), { width: 2560, height: 1280 });
    assert.deepEqual(getResizedImageDimensions(800, 600, 2560), { width: 800, height: 600 });
    assert.deepEqual(getResizedImageDimensions(0, 600, 2560), { width: 0, height: 0 });
});

test('only JPEG, PNG and WebP are optimized; small and already-sized images avoid recompression', () => {
    const smallJpeg = makeFile('image/jpeg', 200_000);
    const largePng = makeFile('image/png', 2_000_000, 'logo.png');
    for (const type of ['image/gif', 'image/avif', 'application/pdf', 'video/mp4']) {
        assert.equal(getImageOptimizationPlan(makeFile(type, 900_000), 4000, 2000).shouldOptimize, false, type);
    }
    assert.equal(getImageOptimizationPlan(smallJpeg, 1200, 900).reason, 'already-optimized-or-small');
    assert.equal(getImageOptimizationPlan(largePng, 1200, 900).shouldOptimize, false);
});

test('reads image dimensions from the file header to skip decoding already-small PNGs', async () => {
    const header = new Uint8Array(1024);
    header.set([0x89, 0x50, 0x4e, 0x47], 0);
    const dimensions = new DataView(header.buffer);
    dimensions.setUint32(16, 1200);
    dimensions.setUint32(20, 900);
    const file = new File([header], 'small.png', { type: 'image/png' });
    const service = createImageOptimizationService({
        decode: async () => { throw new Error('Already-sized image should not be decoded.'); }
    });
    const result = await service.optimize(file);
    assert.equal(result.file, file);
    assert.equal(result.width, 1200);
    assert.equal(result.height, 900);
    assert.equal(result.reason, 'already-optimized-or-small');
});

test('prefers WebP for large JPEGs while keeping PNG transparency formats intact', () => {
    const jpegPlan = getImageOptimizationPlan(makeFile('image/jpeg', 900_000), 1200, 900);
    const pngPlan = getImageOptimizationPlan(makeFile('image/png', 900_000, 'icon.png'), 4000, 2000);
    assert.equal(jpegPlan.outputType, 'image/webp');
    assert.equal(pngPlan.outputType, 'image/png');
    assert.deepEqual(pngPlan.dimensions, { width: 2560, height: 1280 });
});

test('optimizes a resized JPEG while keeping filename stem and last-modified metadata', async () => {
    const original = makeFile('image/jpeg', 2_000_000, 'summer.photo.jpeg');
    const { service, calls, disposed } = makeService();
    const result = await service.optimize(original);
    assert.equal(result.optimized, true);
    assert.equal(result.file.type, 'image/webp');
    assert.equal(result.file.name, 'summer.photo.webp');
    assert.equal(result.file.lastModified, original.lastModified);
    assert.equal(result.width, 2560);
    assert.equal(result.height, 1280);
    assert.equal(result.originalBytes, original.size);
    assert.equal(result.optimizedBytes, 300_000);
    assert.ok(result.savingsRatio > 0.8);
    assert.deepEqual(calls.map(call => call.type), ['image/webp']);
    assert.equal(disposed(), 1);
    assert.equal(original.name, 'summer.photo.jpeg');
});

test('supports caller-selected dimension and quality policies', async () => {
    const original = makeFile('image/jpeg', 2_000_000);
    const { service, calls } = makeService();
    const result = await service.optimize(original, { policy: { maxDimension: 512, quality: 0.94 } });
    assert.equal(result.width, 512);
    assert.equal(result.height, 256);
    assert.equal(calls[0].quality, 0.94);
});

test('preserves alpha when resizing PNG and WebP through the browser canvas', async () => {
    const originalOffscreenCanvas = globalThis.OffscreenCanvas;
    const contextOptions = [];
    globalThis.OffscreenCanvas = class {
        constructor(width, height) {
            this.width = width;
            this.height = height;
        }

        getContext(_type, options) {
            contextOptions.push(options);
            return { drawImage() {} };
        }

        async convertToBlob({ type }) {
            return new Blob([new Uint8Array(300_000)], { type });
        }
    };

    try {
        for (const type of ['image/png', 'image/webp']) {
            const service = createImageOptimizationService({
                decode: async () => ({ source: {}, width: 4000, height: 2000, dispose() {} })
            });
            const result = await service.optimize(makeFile(type, 2_000_000, `transparent.${type === 'image/png' ? 'png' : 'webp'}`));
            assert.equal(result.optimized, true);
            assert.ok(contextOptions.slice(-2).every(options => options.alpha === true), type);
        }
    } finally {
        if (originalOffscreenCanvas === undefined) delete globalThis.OffscreenCanvas;
        else globalThis.OffscreenCanvas = originalOffscreenCanvas;
    }
});

test('falls back to JPEG when WebP encoding is unavailable', async () => {
    const original = makeFile('image/jpeg', 900_000);
    const { service, calls } = makeService({
        width: 1200,
        height: 900,
        encodeBlob: type => type === 'image/webp'
            ? new Blob([new Uint8Array(1)], { type: 'image/png' })
            : new Blob([new Uint8Array(400_000)], { type })
    });
    const result = await service.optimize(original);
    assert.equal(result.optimized, true);
    assert.equal(result.file.type, 'image/jpeg');
    assert.equal(result.file.name, 'photo.jpg');
    assert.deepEqual(calls.map(call => call.type), ['image/webp', 'image/jpeg']);
});

test('keeps the original WebP when its encoder fallback would discard alpha', async () => {
    const original = makeFile('image/webp', 2_000_000, 'transparent.webp');
    const { service, calls } = makeService({
        encodeBlob: type => new Blob([new Uint8Array(100_000)], { type: type === 'image/webp' ? 'image/png' : type })
    });
    const result = await service.optimize(original);
    assert.equal(result.file, original);
    assert.equal(result.reason, 'encoding-unavailable');
    assert.deepEqual(calls.map(call => call.type), ['image/webp']);
});

test('preserves the original if encoding fails or yields no meaningful size reduction', async () => {
    const original = makeFile('image/jpeg', 900_000);
    const failed = createImageOptimizationService({
        decode: async () => { throw new Error('decoder failed'); }
    });
    assert.equal((await failed.optimize(original)).file, original);

    const { service } = makeService({
        width: 1200,
        height: 900,
        encodeBlob: type => new Blob([new Uint8Array(850_000)], { type })
    });
    const result = await service.optimize(original);
    assert.equal(result.file, original);
    assert.equal(result.reason, 'no-meaningful-size-reduction');
});

test('creates a bounded preview and propagates upload cancellation', async () => {
    const original = makeFile('image/jpeg', 900_000);
    const { service, calls } = makeService();
    const preview = await service.createPreview(original, { maxDimension: 480 });
    assert.equal(preview.type, 'image/webp');
    assert.equal(calls[0].outputWidth, 480);
    assert.equal(calls[0].outputHeight, 240);

    const abortController = new AbortController();
    abortController.abort();
    await assert.rejects(service.optimize(original, { signal: abortController.signal }), { name: 'AbortError' });
});