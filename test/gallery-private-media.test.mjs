import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { IMAGE_WORKER_BASE_URL } from '../src/core/worker-config.mjs';

const privateImagesSource = (await readFile(new URL('../private-images.js', import.meta.url), 'utf8'))
    .replace("import { IMAGE_WORKER_BASE_URL } from './src/core/worker-config.mjs';", `const IMAGE_WORKER_BASE_URL = ${JSON.stringify(IMAGE_WORKER_BASE_URL)};`);
const privateImages = await import(`data:text/javascript;base64,${Buffer.from(privateImagesSource).toString('base64')}`);

test('detaching a Gallery private-image card revokes its object URL after authenticated lazy loading', async () => {
    let mutationObserver;
    let intersectionObserver;
    let beforeUnload;
    const authorizationHeaders = [];
    const revokedObjectUrls = [];

    class TestElement {
        constructor(children = []) {
            this.children = children;
            this.dataset = {};
            this.isConnected = true;
        }

        matches(selector) {
            return (selector === 'img[data-private-image]' && this instanceof TestImage && this.dataset.privateImage) ||
                (selector === 'img[data-private-media]' && this instanceof TestImage && this.dataset.privateMedia);
        }

        querySelectorAll(selector) {
            if (selector.startsWith('img[data-private-image')) {
                return this.children.filter(child => child instanceof TestImage && (
                    !selector.includes('object-url') || child.dataset.privateImageObjectUrl
                ));
            }
            if (selector === 'img[data-private-media]') {
                return this.children.filter(child => child instanceof TestImage && child.dataset.privateMedia);
            }
            if (selector === 'a[data-private-media-link]') {
                return this.children.filter(child => child instanceof TestAnchor);
            }
            return [];
        }
    }

    class TestImage extends TestElement {
        constructor(url, type = 'image') {
            super();
            if (type === 'media') this.dataset.privateMedia = url;
            else this.dataset.privateImage = url;
            this.alt = '';
        }

        closest() {
            return null;
        }
    }

    class TestAnchor extends TestElement {
        constructor(url) {
            super();
            this.dataset.privateMediaLink = url;
            this.attributes = new Map([['aria-disabled', 'true']]);
            this.href = '#';
        }

        addEventListener() {}

        getAttribute(name) {
            return this.attributes.get(name) || null;
        }

        removeAttribute(name) {
            this.attributes.delete(name);
        }
    }

    class TestMutationObserver {
        constructor(callback) {
            this.callback = callback;
            mutationObserver = this;
        }

        observe() {}
        disconnect() {}
    }

    class TestIntersectionObserver {
        constructor(callback) {
            this.callback = callback;
            intersectionObserver = this;
        }

        observe() {}
        unobserve() {}
        disconnect() {}
    }

    const image = new TestImage(`${privateImages.IMAGE_WORKER_BASE_URL}/photo/album/gallery-photo.jpg`);
    const privateMediaUrl = `${privateImages.IMAGE_WORKER_BASE_URL}/media/album/a7e70944-2e96-4360-b177-bbdcff441e67`;
    const signedMediaUrl = `${privateMediaUrl}?expires=1900000000&signature=worker-signature`;
    const privateMediaImage = new TestImage(privateMediaUrl, 'media');
    const fileLink = new TestAnchor(privateMediaUrl);
    const body = new TestElement([image, privateMediaImage, fileLink]);
    const listeners = new Map();
    const globals = ['Element', 'HTMLImageElement', 'HTMLVideoElement', 'HTMLAnchorElement', 'MutationObserver', 'IntersectionObserver', 'document', 'window', 'fetch'];
    const originalGlobals = new Map(globals.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;

    try {
        Object.assign(globalThis, {
            Element: TestElement,
            HTMLImageElement: TestImage,
            HTMLVideoElement: class TestVideo extends TestElement {},
            HTMLAnchorElement: TestAnchor,
            MutationObserver: TestMutationObserver,
            IntersectionObserver: TestIntersectionObserver,
            document: { body },
            window: {
                IntersectionObserver: TestIntersectionObserver,
                addEventListener: (name, callback) => listeners.set(name, callback)
            },
            fetch: async (_url, options) => {
                authorizationHeaders.push(options.headers.Authorization);
                if (String(_url).endsWith('/media-url')) {
                    return { ok: true, json: async () => ({ url: signedMediaUrl }) };
                }
                return { ok: true, blob: async () => new Blob(['private image']) };
            }
        });
        Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:gallery-private-image' });
        Object.defineProperty(URL, 'revokeObjectURL', {
            configurable: true,
            value: objectUrl => revokedObjectUrls.push(objectUrl)
        });

        privateImages.initializePrivateImageLoader(async () => 'firebase-id-token');
        beforeUnload = listeners.get('beforeunload');
        intersectionObserver.callback([
            { target: image, isIntersecting: true },
            { target: privateMediaImage, isIntersecting: true },
            { target: fileLink, isIntersecting: true }
        ]);
        await new Promise(resolve => setImmediate(resolve));

        assert.deepEqual(authorizationHeaders, ['Bearer firebase-id-token', 'Bearer firebase-id-token', 'Bearer firebase-id-token']);
        assert.equal(image.src, 'blob:gallery-private-image');
        assert.equal(privateMediaImage.src, signedMediaUrl);
        assert.equal(fileLink.href, signedMediaUrl);
        assert.equal(fileLink.getAttribute('aria-disabled'), null);
        assert.equal(mutationObserver instanceof TestMutationObserver, true);
        mutationObserver.callback([{ addedNodes: [], removedNodes: [image, privateMediaImage, fileLink] }]);
        assert.deepEqual(revokedObjectUrls, ['blob:gallery-private-image']);
        assert.equal(image.dataset.privateImageObjectUrl, undefined);
        beforeUnload?.();
    } finally {
        globals.forEach(name => {
            const descriptor = originalGlobals.get(name);
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else delete globalThis[name];
        });
        Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreateObjectURL });
        Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevokeObjectURL });
    }
});