const DEFAULT_IMAGE_OPTIMIZATION_POLICY = Object.freeze({
    maxDimension: 2560,
    minInputBytes: 512 * 1024,
    minSavingsRatio: 0.08,
    quality: 0.88,
    jpegFallbackQuality: 0.9,
    preferWebp: true
});

const OPTIMIZABLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const FILE_EXTENSION_BY_TYPE = new Map([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp']
]);

function abortError() {
    if (typeof DOMException === 'function') return new DOMException('The operation was aborted.', 'AbortError');
    const error = new Error('The operation was aborted.');
    error.name = 'AbortError';
    return error;
}

function throwIfAborted(signal) {
    if (signal?.aborted) throw signal.reason || abortError();
}

function mergePolicy(policy = {}) {
    return { ...DEFAULT_IMAGE_OPTIMIZATION_POLICY, ...policy };
}

async function readImageDimensionsFromHeader(file) {
    if (typeof file?.slice !== 'function' || typeof file?.arrayBuffer !== 'function') return null;
    try {
        const bytes = new Uint8Array(await file.slice(0, Math.min(file.size, 64 * 1024)).arrayBuffer());
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
            return { width: view.getUint32(16), height: view.getUint32(20) };
        }
        if (bytes.length >= 30 &&
            String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
            String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP' &&
            String.fromCharCode(...bytes.subarray(12, 16)) === 'VP8X') {
            const width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16);
            const height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16);
            return { width, height };
        }
        if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

        const startOfFrameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
        let offset = 2;
        while (offset + 4 <= bytes.length) {
            if (bytes[offset] !== 0xff) {
                offset += 1;
                continue;
            }
            while (bytes[offset] === 0xff) offset += 1;
            const marker = bytes[offset++];
            if (marker === 0xd9 || marker === 0xda) break;
            if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
            if (offset + 2 > bytes.length) break;
            const segmentLength = view.getUint16(offset);
            if (segmentLength < 2 || offset + segmentLength > bytes.length) break;
            if (startOfFrameMarkers.has(marker) && segmentLength >= 7) {
                return {
                    height: view.getUint16(offset + 3),
                    width: view.getUint16(offset + 5)
                };
            }
            offset += segmentLength;
        }
    } catch {
        return null;
    }
    return null;
}

export function getResizedImageDimensions(width, height, maxDimension = DEFAULT_IMAGE_OPTIMIZATION_POLICY.maxDimension) {
    const sourceWidth = Number(width);
    const sourceHeight = Number(height);
    const maximum = Number(maxDimension);
    if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) || sourceWidth <= 0 || sourceHeight <= 0 || maximum <= 0) {
        return { width: 0, height: 0 };
    }
    const scale = Math.min(1, maximum / Math.max(sourceWidth, sourceHeight));
    return {
        width: Math.max(1, Math.round(sourceWidth * scale)),
        height: Math.max(1, Math.round(sourceHeight * scale))
    };
}

export function getImageOptimizationPlan(file, width, height, policyOptions = {}) {
    const policy = mergePolicy(policyOptions);
    const type = String(file?.type || '').toLowerCase();
    const dimensions = getResizedImageDimensions(width, height, policy.maxDimension);
    if (!OPTIMIZABLE_IMAGE_TYPES.has(type)) {
        return { shouldOptimize: false, reason: 'unsupported-format', dimensions, outputType: type };
    }
    if (!dimensions.width || !dimensions.height) {
        return { shouldOptimize: false, reason: 'invalid-dimensions', dimensions, outputType: type };
    }

    const resized = dimensions.width !== width || dimensions.height !== height;
    const jpegCompression = type === 'image/jpeg' && Number(file.size) >= policy.minInputBytes;
    if (!resized && !jpegCompression) {
        return { shouldOptimize: false, reason: 'already-optimized-or-small', dimensions, outputType: type };
    }

    return {
        shouldOptimize: true,
        reason: resized ? 'dimensions-exceed-policy' : 'jpeg-size-exceeds-threshold',
        dimensions,
        resized,
        outputType: type === 'image/jpeg' && policy.preferWebp ? 'image/webp' : type
    };
}

async function decodeImage(file) {
    if (typeof globalThis.createImageBitmap === 'function') {
        const bitmap = await globalThis.createImageBitmap(file);
        return { source: bitmap, width: bitmap.width, height: bitmap.height, dispose: () => bitmap.close?.() };
    }
    if (typeof document === 'undefined' || typeof Image !== 'function' || typeof URL?.createObjectURL !== 'function') {
        throw new Error('Image decoding is unavailable in this environment.');
    }

    const sourceUrl = URL.createObjectURL(file);
    const image = new Image();
    try {
        image.src = sourceUrl;
        if (typeof image.decode === 'function') await image.decode();
        else await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = () => reject(new Error('The image could not be decoded.'));
        });
        return {
            source: image,
            width: image.naturalWidth || image.width,
            height: image.naturalHeight || image.height,
            dispose: () => URL.revokeObjectURL(sourceUrl)
        };
    } catch (error) {
        URL.revokeObjectURL(sourceUrl);
        throw error;
    }
}

function createCanvas(width, height, preserveAlpha) {
    if (typeof OffscreenCanvas === 'function') {
        const canvas = new OffscreenCanvas(width, height);
        if (canvas.getContext('2d', { alpha: preserveAlpha })) return canvas;
    }
    if (typeof document === 'undefined') throw new Error('Image canvas is unavailable in this environment.');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    if (!canvas.getContext('2d', { alpha: preserveAlpha })) throw new Error('Image canvas is unavailable in this environment.');
    return canvas;
}

async function encodeImage(source, width, height, type, quality) {
    const preserveAlpha = type !== 'image/jpeg';
    const canvas = createCanvas(width, height, preserveAlpha);
    const context = canvas.getContext('2d', { alpha: preserveAlpha });
    if (!context) throw new Error('Image canvas is unavailable in this environment.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, width, height);
    if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type, quality });
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The image could not be encoded.')), type, quality);
    });
}

function fileNameForType(fileName, type) {
    const extension = FILE_EXTENSION_BY_TYPE.get(type);
    const baseName = String(fileName || 'image').replace(/\.[^.]*$/, '') || 'image';
    return extension ? `${baseName}.${extension}` : String(fileName || 'image');
}

function createOutputFile(blob, originalFile, type) {
    const name = fileNameForType(originalFile.name, type);
    const lastModified = Number.isFinite(originalFile.lastModified) ? originalFile.lastModified : Date.now();
    if (typeof File === 'function') return new File([blob], name, { type, lastModified });
    const output = new Blob([blob], { type });
    Object.defineProperties(output, {
        name: { value: name },
        lastModified: { value: lastModified }
    });
    return output;
}

function buildResult(file, optimized, reason, width = 0, height = 0) {
    const originalBytes = Number(file?.size) || 0;
    const optimizedBytes = optimized ? Number(optimized.size) || 0 : originalBytes;
    return {
        file: optimized || file,
        optimized: Boolean(optimized),
        reason,
        width,
        height,
        originalBytes,
        optimizedBytes,
        savingsRatio: originalBytes ? Math.max(0, (originalBytes - optimizedBytes) / originalBytes) : 0
    };
}

function isValidEncodedBlob(blob, expectedType) {
    return Boolean(blob && blob.size > 0 && String(blob.type || '').toLowerCase() === expectedType);
}

export function createImageOptimizationService({
    decode = decodeImage,
    encode = encodeImage,
    createFile = createOutputFile
} = {}) {
    async function optimize(file, { signal, policy: policyOptions } = {}) {
        throwIfAborted(signal);
        const type = String(file?.type || '').toLowerCase();
        if (!OPTIMIZABLE_IMAGE_TYPES.has(type)) return buildResult(file, null, 'unsupported-format');

        const headerDimensions = await readImageDimensionsFromHeader(file);
        throwIfAborted(signal);
        if (headerDimensions) {
            const headerPlan = getImageOptimizationPlan(file, headerDimensions.width, headerDimensions.height, policyOptions);
            if (!headerPlan.shouldOptimize) {
                return buildResult(file, null, headerPlan.reason, headerDimensions.width, headerDimensions.height);
            }
        }

        let decoded;
        try {
            decoded = await decode(file);
            throwIfAborted(signal);
            const policy = mergePolicy(policyOptions);
            const plan = getImageOptimizationPlan(file, decoded.width, decoded.height, policy);
            if (!plan.shouldOptimize) return buildResult(file, null, plan.reason, decoded.width, decoded.height);

            let outputType = plan.outputType;
            let quality = policy.quality;
            let blob = await encode(decoded.source, plan.dimensions.width, plan.dimensions.height, outputType, quality);
            throwIfAborted(signal);
            if (!isValidEncodedBlob(blob, outputType) && outputType === 'image/webp' && type === 'image/jpeg') {
                outputType = 'image/jpeg';
                quality = policy.jpegFallbackQuality;
                blob = await encode(decoded.source, plan.dimensions.width, plan.dimensions.height, outputType, quality);
                throwIfAborted(signal);
            }
            if (!isValidEncodedBlob(blob, outputType)) return buildResult(file, null, 'encoding-unavailable', decoded.width, decoded.height);

            const savingsRatio = file.size ? (file.size - blob.size) / file.size : 0;
            const meetsSavingsPolicy = plan.resized
                ? blob.size < file.size
                : savingsRatio >= policy.minSavingsRatio;
            if (!meetsSavingsPolicy) return buildResult(file, null, 'no-meaningful-size-reduction', decoded.width, decoded.height);

            return buildResult(
                file,
                createFile(blob, file, outputType),
                plan.reason,
                plan.dimensions.width,
                plan.dimensions.height
            );
        } catch (error) {
            if (signal?.aborted || error?.name === 'AbortError') throw error;
            return buildResult(file, null, 'optimization-failed', decoded?.width, decoded?.height);
        } finally {
            decoded?.dispose?.();
        }
    }

    async function createPreview(file, { signal, maxDimension = 480, quality = 0.82, preferWebp = true } = {}) {
        throwIfAborted(signal);
        const type = String(file?.type || '').toLowerCase();
        if (!OPTIMIZABLE_IMAGE_TYPES.has(type)) return file;

        let decoded;
        try {
            decoded = await decode(file);
            throwIfAborted(signal);
            const dimensions = getResizedImageDimensions(decoded.width, decoded.height, maxDimension);
            if (!dimensions.width || !dimensions.height) return file;
            if (dimensions.width === decoded.width && dimensions.height === decoded.height) return file;
            let outputType = type === 'image/jpeg' && preferWebp ? 'image/webp' : type;
            let blob = await encode(decoded.source, dimensions.width, dimensions.height, outputType, quality);
            throwIfAborted(signal);
            if (!isValidEncodedBlob(blob, outputType) && outputType === 'image/webp' && type === 'image/jpeg') {
                outputType = 'image/jpeg';
                blob = await encode(decoded.source, dimensions.width, dimensions.height, outputType, 0.86);
                throwIfAborted(signal);
            }
            return isValidEncodedBlob(blob, outputType) ? blob : file;
        } catch (error) {
            if (signal?.aborted || error?.name === 'AbortError') throw error;
            return file;
        } finally {
            decoded?.dispose?.();
        }
    }

    return { optimize, createPreview };
}

const defaultImageOptimizationService = createImageOptimizationService();

export function optimizeImageForUpload(file, options) {
    return defaultImageOptimizationService.optimize(file, options);
}

export function createImagePreview(file, options) {
    return defaultImageOptimizationService.createPreview(file, options);
}