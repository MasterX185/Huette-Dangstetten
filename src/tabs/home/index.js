export async function render(container, context = {}) {
    const dependencies = await context.renderLegacyTab('home', context);
    if (!dependencies || context.signal?.aborted) return;

    const { initializeBlogHomeActivity } = await import('../blog/home-activity.js');
    if (context.signal?.aborted) return;
    initializeBlogHomeActivity(
        document.getElementById('home-blog-list'),
        dependencies,
        context
    );

    const { mountHomeHutSocialLinks } = await import('./hut-social-links.js');
    if (context.signal?.aborted) return;
    const cleanupSocialLinks = mountHomeHutSocialLinks(
        document.getElementById('home-hut-social-links'),
        dependencies
    );
    context.registerCleanup?.(cleanupSocialLinks);
}