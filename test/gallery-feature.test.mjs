import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createGalleryController } from '../src/tabs/gallery/gallery-controller.js';
import { initializeGalleryEvents } from '../src/tabs/gallery/events/gallery-events.js';
import { createGalleryRepository } from '../src/tabs/gallery/repositories/gallery-repository.js';
import { createGalleryService } from '../src/tabs/gallery/services/gallery-service.js';
import { createGalleryUploadService } from '../src/tabs/gallery/services/gallery-upload-service.js';
import { createGalleryMediaService } from '../src/tabs/gallery/services/gallery-media-service.js';
import { renderGalleryPhotoMarkup, releaseGalleryResources } from '../src/tabs/gallery/ui/gallery-view.js';

const galleryIndex = await readFile(new URL('../src/tabs/gallery/index.js', import.meta.url), 'utf8');
const router = await readFile(new URL('../src/core/router.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const admin = await readFile(new URL('../admin.js', import.meta.url), 'utf8');

function makeFirestore() {
    const calls = [];
    const method = name => (...args) => {
        calls.push({ name, args });
        return { name, args };
    };
    const firestore = Object.fromEntries([
        'collection', 'doc', 'onSnapshot', 'orderBy', 'query', 'limit', 'startAfter',
        'getDocs', 'setDoc', 'serverTimestamp', 'updateDoc', 'deleteDoc'
    ].map(name => [name, method(name)]));
    return { calls, firestore };
}

function snapshot(items) {
    const docs = items.map(({ id, ...data }) => ({ id, data: () => data }));
    return { docs, size: docs.length, empty: docs.length === 0 };
}

test('Gallery repository keeps the existing collection, descending ordering, 30-item cursor and record writes', async () => {
    const { calls, firestore } = makeFirestore();
    const repository = createGalleryRepository({ db: 'database', firestore });
    const cursor = { id: 'cursor', ref: { path: 'galleryPhotos/cursor' }, data: () => ({ createdAt: 1 }) };
    const next = () => {};
    const error = () => {};

    repository.subscribePhotos(next, error);
    const listenerQuery = calls.find(call => call.name === 'query');
    assert.deepEqual(listenerQuery.args[0], { name: 'collection', args: ['database', 'galleryPhotos'] });
    assert.deepEqual(listenerQuery.args.slice(1).map(item => item.name), ['orderBy', 'limit']);
    assert.deepEqual(listenerQuery.args[1].args, ['createdAt', 'desc']);
    assert.deepEqual(listenerQuery.args[2].args, [30]);

    repository.loadOlderPhotos(cursor);
    const pageQuery = calls.filter(call => call.name === 'query')[1];
    assert.deepEqual(pageQuery.args.slice(1).map(item => item.name), ['orderBy', 'startAfter', 'limit']);
    assert.equal(pageQuery.args[2].args[0], cursor);
    assert.deepEqual(pageQuery.args[3].args, [30]);

    repository.createPendingPhoto('photo-id', { uploadStatus: 'pending', caption: 'caption' });
    repository.markPhotoReady('photo-id', { imageUrl: 'private-url', uploadStatus: 'ready' });
    repository.deletePendingPhoto('photo-id');
    repository.deletePhoto('photo-id');
    assert.deepEqual(calls.filter(call => ['setDoc', 'updateDoc', 'deleteDoc'].includes(call.name)).map(call => call.name), [
        'setDoc', 'updateDoc', 'deleteDoc', 'deleteDoc'
    ]);
});

test('Gallery uploads preserve existing metadata and clean up private media and pending records after a failed ready write', async () => {
    const writes = [];
    const mediaCalls = [];
    const repository = {
        serverTimestamp: () => 'server-time',
        createPendingPhoto: async (id, fields) => writes.push({ kind: 'pending', id, fields }),
        markPhotoReady: async (id, fields) => {
            writes.push({ kind: 'ready', id, fields });
            throw new Error('ready write failed');
        },
        deletePendingPhoto: async id => writes.push({ kind: 'delete-pending', id })
    };
    const mediaService = {
        upload: async (file, id, isImage) => {
            mediaCalls.push({ kind: 'upload', file, id, isImage });
            return { url: 'https://worker.test/photo/album/photo-id.jpg', isImage: true };
        },
        deletePrivateMediaAsset: async url => mediaCalls.push({ kind: 'delete', url })
    };
    const uploadService = createGalleryUploadService({
        repository,
        mediaService,
        getCurrentUser: () => ({ uid: 'member-1', displayName: 'Mitglied' }),
        getProfile: () => ({ name: 'Mitglied' }),
        isSupportedImageFile: file => file.type === 'image/jpeg',
        isSupportedVideoFile: file => file.type === 'video/mp4',
        createId: () => 'photo-id'
    });

    await assert.rejects(uploadService.upload({
        file: { type: 'image/jpeg', size: 1024, name: 'photo.jpg' },
        eventName: ' Fest 2026 ',
        caption: ' Highlight '
    }), /ready write failed/);

    assert.deepEqual(writes[0], {
        kind: 'pending',
        id: 'photo-id',
        fields: {
            caption: 'Highlight',
            eventName: 'Fest 2026',
            uploadedBy: 'member-1',
            uploadedByName: 'Mitglied',
            uploadStatus: 'pending',
            createdAt: 'server-time'
        }
    });
    assert.deepEqual(mediaCalls, [
        { kind: 'upload', file: { type: 'image/jpeg', size: 1024, name: 'photo.jpg' }, id: 'photo-id', isImage: true },
        { kind: 'delete', url: 'https://worker.test/photo/album/photo-id.jpg' }
    ]);
    assert.equal(writes.at(-1).kind, 'delete-pending');
});

test('Gallery upload success preserves the existing image and non-image metadata contracts', async () => {
    const writes = [];
    let nextId = 0;
    const service = createGalleryUploadService({
        repository: {
            serverTimestamp: () => 'server-time',
            createPendingPhoto: async (id, fields) => writes.push({ kind: 'pending', id, fields }),
            markPhotoReady: async (id, fields) => writes.push({ kind: 'ready', id, fields })
        },
        mediaService: {
            upload: async (file, id, isImage) => isImage
                ? { url: `https://worker.test/photo/album/${id}.jpg`, isImage }
                : { url: `https://worker.test/media/album/${id}`, name: file.name, mediaType: file.type, isImage }
        },
        getCurrentUser: () => ({ uid: 'member-1' }),
        getProfile: () => ({ name: 'Mitglied' }),
        isSupportedImageFile: file => file.type === 'image/jpeg',
        isSupportedVideoFile: file => file.type === 'video/mp4',
        createId: () => `photo-${++nextId}`
    });

    await service.upload({ file: { type: 'image/jpeg', size: 1024, name: 'photo.jpg' } });
    await service.upload({ file: { type: 'video/mp4', size: 2048, name: 'clip.mp4' } });

    assert.deepEqual(writes.filter(write => write.kind === 'ready').map(({ id, fields }) => ({ id, fields })), [
        { id: 'photo-1', fields: { imageUrl: 'https://worker.test/photo/album/photo-1.jpg', uploadStatus: 'ready' } },
        {
            id: 'photo-2',
            fields: {
                mediaUrl: 'https://worker.test/media/album/photo-2',
                mediaName: 'clip.mp4',
                mediaType: 'video/mp4',
                uploadStatus: 'ready'
            }
        }
    ]);
    assert.equal(writes.filter(write => write.kind === 'pending').length, 2);
});

test('Gallery upload limits match the existing image, video and file limits and require a signed-in user', async () => {
    const uploaded = [];
    const service = createGalleryUploadService({
        repository: {
            serverTimestamp: () => 'server-time',
            createPendingPhoto: async () => {},
            markPhotoReady: async () => {},
            deletePendingPhoto: async () => {}
        },
        mediaService: {
            upload: async (...args) => {
                uploaded.push(args);
                return { url: 'https://worker.test/media/album/photo-id', name: 'clip.mp4', mediaType: 'video/mp4', isImage: false };
            },
            deletePrivateMediaAsset: async () => {}
        },
        getCurrentUser: () => ({ uid: 'member-1' }),
        getProfile: () => null,
        isSupportedImageFile: file => file.type === 'image/jpeg',
        isSupportedVideoFile: file => file.type === 'video/mp4',
        createId: () => 'photo-id'
    });

    await assert.rejects(service.upload({ file: { type: 'image/jpeg', size: 10 * 1024 * 1024 + 1 } }), /höchstens 10 MB/);
    await assert.rejects(service.upload({ file: { type: 'video/mp4', size: 50 * 1024 * 1024 + 1 } }), /höchstens 50 MB/);
    await assert.rejects(service.upload({ file: { type: 'application/pdf', size: 25 * 1024 * 1024 + 1 } }), /höchstens 25 MB/);
    await assert.rejects(createGalleryUploadService({
        repository: {},
        mediaService: {},
        getCurrentUser: () => null,
        getProfile: () => null
    }).upload({ file: { type: 'image/jpeg', size: 1 } }), /Bitte melde dich an/);
    assert.deepEqual(uploaded, []);
});

test('Gallery deletion requires owner or admin in the UI service and delegates private deletion before record removal', async () => {
    const calls = [];
    const photo = { id: 'photo-1', uploadedBy: 'owner-1', mediaUrl: 'https://worker.test/media/album/photo-1' };
    let uid = 'other-1';
    let profile = { role: 'member' };
    const service = createGalleryService({
        repository: { deletePhoto: async id => calls.push(['record', id]) },
        mediaService: { deletePrivateMediaAsset: async url => calls.push(['media', url]) },
        getCurrentUser: () => ({ uid }),
        getProfile: () => profile,
        mediaHelpers: {
            isPrivateImageUrl: () => false,
            isPrivateMediaUrl: url => url === photo.mediaUrl
        }
    });

    assert.equal(service.canDeletePhoto(photo), false);
    await assert.rejects(service.deletePhoto(photo), /nicht berechtigt/);
    assert.deepEqual(calls, []);

    uid = 'owner-1';
    assert.equal(service.canDeletePhoto(photo), true);
    await service.deletePhoto(photo);
    assert.deepEqual(calls.map(([kind]) => kind), ['media', 'record']);

    uid = 'other-1';
    profile = { role: 'admin' };
    assert.equal(service.canDeletePhoto(photo), true);
});

test('Gallery media service requires authentication and validates Worker upload/delete URLs', async () => {
    const calls = [];
    const user = { getIdToken: async () => 'firebase-id-token' };
    const mediaService = createGalleryMediaService({
        getCurrentUser: () => user,
        uploadImage: async (...args) => ({ url: 'https://worker.test/photo/album/photo-id.jpg', args }),
        uploadMedia: async (...args) => ({ url: 'https://worker.test/media/album/123e4567-e89b-12d3-a456-426614174000', args }),
        mediaHelpers: {
            isPrivateImageUrl: value => value.startsWith('https://worker.test/photo/'),
            isPrivateMediaUrl: value => value.startsWith('https://worker.test/media/')
        },
        workerBaseUrl: 'https://worker.test',
        fetchImpl: async (url, options) => {
            calls.push({ url, options });
            return { ok: true, status: 200, json: async () => ({ deleted: true }) };
        }
    });

    const uploadedImage = await mediaService.upload({ type: 'image/jpeg' }, 'photo-id', true);
    assert.equal(uploadedImage.url, 'https://worker.test/photo/album/photo-id.jpg');
    await mediaService.deletePrivateMediaAsset('https://worker.test/media/album/123e4567-e89b-12d3-a456-426614174000');
    assert.equal(calls[0].url, 'https://worker.test/media/album/123e4567-e89b-12d3-a456-426614174000?scope=global');
    assert.equal(calls[0].options.method, 'DELETE');
    assert.equal(calls[0].options.headers.Authorization, 'Bearer firebase-id-token');

    const unauthenticatedService = createGalleryMediaService({
        getCurrentUser: () => null,
        mediaHelpers: {
            isPrivateImageUrl: () => false,
            isPrivateMediaUrl: value => value.startsWith('https://worker.test/media/')
        },
        workerBaseUrl: 'https://worker.test'
    });
    await assert.rejects(unauthenticatedService.deletePrivateMediaAsset('https://worker.test/media/album/123e4567-e89b-12d3-a456-426614174000'), /angemeldet/);
});

test('Gallery controller pages from the latest cursor and unsubscribes on feature destruction', async () => {
    let listener;
    let unsubscribeCount = 0;
    let cursor = null;
    const olderPage = snapshot([{ id: 'older-1', uploadStatus: 'ready', caption: 'Older', createdAt: { seconds: 1 } }]);
    const repository = {
        subscribePhotos: next => {
            listener = next;
            return () => { unsubscribeCount += 1; };
        },
        loadOlderPhotos: async value => {
            cursor = value;
            return olderPage;
        }
    };
    const rendered = [];
    const view = {
        setStatus: (...args) => rendered.push(['status', ...args]),
        setListError: message => rendered.push(['error', message]),
        renderPhotos: (photos, state) => rendered.push(['photos', photos.map(photo => photo.id), state])
    };
    const controller = createGalleryController({ repository, view, pageSize: 2 });
    controller.start();
    const firstPage = snapshot([
        { id: 'newest-1', uploadStatus: 'ready', createdAt: { seconds: 3 } },
        { id: 'pending-1', uploadStatus: 'pending', createdAt: { seconds: 2 } }
    ]);
    const firstCursor = firstPage.docs.at(-1);
    listener(firstPage);
    await controller.loadOlderPhotos();
    const statusUpdateCount = rendered.filter(([kind]) => kind === 'status').length;
    listener(firstPage);

    assert.equal(cursor, firstCursor);
    assert.equal(rendered.filter(([kind]) => kind === 'status').length, statusUpdateCount);
    assert.deepEqual(controller.photos().map(photo => photo.id), ['newest-1', 'older-1']);
    assert.equal(rendered.at(-1)[2].hasMore, false);
    controller.destroy();
    controller.destroy();
    assert.equal(unsubscribeCount, 1);
    assert.deepEqual(controller.photos(), []);
});

test('Gallery event cleanup resets the persistent upload button and ignores a late completion', async () => {
    const formListeners = new Map();
    const rootListeners = new Map();
    const form = {
        addEventListener: (name, listener) => formListeners.set(name, listener),
        removeEventListener: name => formListeners.delete(name),
        reset() {}
    };
    const uploadButton = { disabled: false };
    const status = { textContent: '', dataset: {} };
    const fileInput = { files: [{ type: 'image/jpeg' }] };
    const root = {
        querySelector(selector) {
            return {
                '#gallery-upload-form': form,
                '#gallery-image-input': fileInput,
                '#gallery-upload-button': uploadButton,
                '#gallery-upload-status': status,
                '#gallery-event-input': { value: '' },
                '#gallery-caption-input': { value: '' }
            }[selector] || null;
        },
        addEventListener: (name, listener) => rootListeners.set(name, listener),
        removeEventListener: name => rootListeners.delete(name)
    };
    let finishUpload;
    const events = initializeGalleryEvents({
        root,
        controller: {},
        galleryService: {},
        mediaService: {},
        uploadService: { upload: () => new Promise(resolve => { finishUpload = resolve; }) }
    });

    const submission = formListeners.get('submit')({ preventDefault() {} });
    assert.equal(uploadButton.disabled, true);
    events.destroy();
    assert.equal(uploadButton.disabled, false);
    assert.equal(formListeners.has('submit'), false);
    assert.equal(rootListeners.has('click'), false);
    finishUpload();
    await submission;
    assert.equal(status.textContent, 'Medium wird privat hochgeladen …');
});

test('Gallery rendering uses protected lazy image attributes and clears active video resources', () => {
    const mediaHelpers = {
        isPrivateImageUrl: value => value.startsWith('https://worker.test/photo/'),
        isPrivateMediaUrl: value => value.startsWith('https://worker.test/media/'),
        imageSourceAttribute: value => `data-private-image="${value}"`,
        mediaSourceAttribute: value => `data-private-media="${value}"`
    };
    const photoMarkup = renderGalleryPhotoMarkup({
        id: 'photo-1',
        imageUrl: 'https://worker.test/photo/album/photo-1.jpg',
        caption: 'Private highlight',
        uploadedBy: 'member-1',
        createdAt: { toDate: () => new Date('2026-01-01T00:00:00Z') }
    }, { mediaHelpers, canDeletePhoto: () => false });
    assert.match(photoMarkup, /data-private-image="https:\/\/worker\.test\/photo/);
    assert.match(photoMarkup, /loading="lazy" decoding="async"/);
    assert.doesNotMatch(photoMarkup, /src="https:\/\/worker\.test\/photo/);
    assert.doesNotMatch(photoMarkup, /data-gallery-delete/);

    const fileMarkup = renderGalleryPhotoMarkup({
        id: 'file-1',
        mediaUrl: 'https://worker.test/media/album/file-1',
        mediaName: 'Anhang.pdf',
        mediaType: 'application/pdf',
        uploadStatus: 'ready'
    }, {
        mediaHelpers: {
            isPrivateImageUrl: () => false,
            isPrivateMediaUrl: value => value.startsWith('https://worker.test/media/'),
            renderPrivateMediaAttachment: (url, name) => `<a data-private-media-link="${url}" href="#" aria-disabled="true">${name}</a>`
        }
    });
    assert.match(fileMarkup, /data-private-media-link="https:\/\/worker\.test\/media/);
    assert.match(fileMarkup, /aria-disabled="true"/);
    assert.doesNotMatch(fileMarkup, /href="https:\/\/worker\.test\/media/);

    let paused = 0;
    let removed = 0;
    let loaded = 0;
    const video = {
        pause: () => { paused += 1; },
        removeAttribute: name => { if (name === 'src') removed += 1; },
        load: () => { loaded += 1; }
    };
    releaseGalleryResources({ querySelectorAll: () => [video] });
    assert.deepEqual([paused, removed, loaded], [1, 1, 1]);
});

test('Gallery is a routed feature; app.js no longer owns its query, upload, deletion or startup warmup', () => {
    assert.match(router, /gallery:\s*\(\)\s*=>\s*import\("\.\.\/tabs\/gallery\/index\.js"\)/);
    assert.match(galleryIndex, /createGalleryRepository/);
    assert.match(galleryIndex, /createGalleryUploadService/);
    assert.match(galleryIndex, /context\.registerCleanup/);
    assert.doesNotMatch(app, /function (loadGalleryPhotos|loadOlderGalleryPhotos|uploadGalleryPhoto|deleteGalleryPhoto|deletePrivateMediaAsset)\s*\(/);
    assert.doesNotMatch(app, /if \(tabName === 'gallery'\) loadGalleryPhotos\(\)/);
    assert.doesNotMatch(app, /loadGalleryPhotos\(\);/);
    assert.doesNotMatch(admin, /galleryPhotos|gallery-photo-list/);
});