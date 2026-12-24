import { createBlogController } from './blog-controller.js';
import { initializeBlogEvents } from './events/blog-events.js';
import { createBlogRepository } from './repositories/blog-repository.js';
import { createBlogService } from './services/blog-service.js';
import { createContentReportService } from '../../shared/services/content-report-service.js';
import { createBlogEditor } from './ui/blog-editor.js';
import { createBlogView } from './ui/blog-view.js';

export async function render(container, context = {}) {
    const dependencies = await context.renderLegacyTab('blog', context);
    if (!dependencies || context.signal?.aborted) return;

    const repository = createBlogRepository(dependencies);
    let controller;
    const view = createBlogView({
        root: container,
        dependencies,
        getReactions: blogId => controller?.reactionsFor(blogId) || [],
        getComments: blogId => controller?.commentsFor(blogId)
    });
    controller = createBlogController({ repository, view, signal: context.signal });
    const service = createBlogService({ repository, ...dependencies });
    const reportService = createContentReportService({
        workerBaseUrl: dependencies.workerBaseUrl,
        getCurrentUser: dependencies.getCurrentUser,
        signal: context.signal
    });
    const editor = createBlogEditor({
        root: container,
        service,
        dependencies,
        signal: context.signal,
        onSaved: result => {
            if (context.signal?.aborted) return;
            if (result.snapshot) controller.renderPosts(result.snapshot);
            if (result.refreshError) {
                view.setStatus(`Beitrag gespeichert, die Liste konnte aber nicht aktualisiert werden: ${result.refreshError.message}`);
                console.error('Blogliste konnte nach dem Speichern nicht aktualisiert werden:', result.refreshError);
            }
        }
    });
    const cleanup = () => {
        controller.destroy();
        editor.destroy();
    };
    context.registerCleanup(cleanup);

    editor.mount();
    initializeBlogEvents({
        root: container,
        dependencies,
        service,
        reportService,
        controller,
        view,
        editor,
        signal: context.signal
    });
    controller.start();
}