import { createGalleryController } from './gallery-controller.js';
import { initializeGalleryEvents } from './events/gallery-events.js';
import { createGalleryRepository } from './repositories/gallery-repository.js';
import { createGalleryMediaService } from './services/gallery-media-service.js';
import { createGalleryService } from './services/gallery-service.js';
import { createGalleryUploadService } from './services/gallery-upload-service.js';
import { createGalleryView } from './ui/gallery-view.js';
import { createContentReportService } from '../../shared/services/content-report-service.js';

export async function render(container, context = {}) {
    const dependencies = await context.renderLegacyTab('gallery', context);
    if (!dependencies || context.signal?.aborted) return;

    const repository = createGalleryRepository(dependencies);
    const mediaService = createGalleryMediaService({
        getCurrentUser: dependencies.getCurrentUser,
        uploadImage: dependencies.uploadImage,
        uploadMedia: dependencies.uploadMedia,
        mediaHelpers: dependencies.mediaHelpers,
        workerBaseUrl: dependencies.workerBaseUrl
    });
    const galleryService = createGalleryService({
        repository,
        mediaService,
        getCurrentUser: dependencies.getCurrentUser,
        getProfile: dependencies.getProfile,
        mediaHelpers: dependencies.mediaHelpers
    });
    const uploadService = createGalleryUploadService({
        repository,
        mediaService,
        getCurrentUser: dependencies.getCurrentUser,
        getProfile: dependencies.getProfile,
        isSupportedImageFile: dependencies.isSupportedImageFile,
        isSupportedVideoFile: dependencies.isSupportedVideoFile
    });
    const reportService = createContentReportService({
        workerBaseUrl: dependencies.workerBaseUrl,
        getCurrentUser: dependencies.getCurrentUser,
        signal: context.signal
    });
    const view = createGalleryView({
        root: container,
        mediaHelpers: dependencies.mediaHelpers,
        canDeletePhoto: galleryService.canDeletePhoto,
        canReportContent: () => Boolean(dependencies.getCurrentUser?.()?.uid)
    });
    const controller = createGalleryController({ repository, view, signal: context.signal });
    const events = initializeGalleryEvents({
        root: container,
        controller,
        galleryService,
        uploadService,
        reportService,
        signal: context.signal
    });
    const cleanup = () => {
        events.destroy();
        controller.destroy();
        view.destroy();
    };
    context.registerCleanup?.(cleanup);
    controller.start();
}