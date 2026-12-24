import { createBlogRepository } from './repositories/blog-repository.js';
import { renderHomeBlogActivity } from './ui/blog-home-view.js';

export function initializeBlogHomeActivity(container, dependencies, context = {}) {
    if (!container) return () => {};
    const repository = createBlogRepository(dependencies);
    const { signal } = context;
    let destroyed = false;
    let unsubscribe = null;

    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        signal?.removeEventListener('abort', destroy);
        unsubscribe?.();
        unsubscribe = null;
    };
    if (signal?.aborted) {
        destroy();
        return destroy;
    }

    container.innerHTML = '<span class="home-overview-empty">Beiträge werden geladen …</span>';
    signal?.addEventListener('abort', destroy, { once: true });
    unsubscribe = repository.subscribePosts(snapshot => {
        if (destroyed || signal?.aborted) return;
        renderHomeBlogActivity(container, snapshot);
    }, error => {
        if (destroyed || signal?.aborted) return;
        container.innerHTML = '<span class="home-overview-empty" role="alert">Blogbeiträge konnten nicht geladen werden.</span>';
        console.error('Blogbeiträge konnten nicht geladen werden:', error);
    });
    context.registerCleanup?.(destroy);
    return destroy;
}