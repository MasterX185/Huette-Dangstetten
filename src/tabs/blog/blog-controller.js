export function createBlogController({ repository, view, signal }) {
    const reactionsByBlogId = new Map();
    const commentsByBlogId = new Map();
    const interactionUnsubscribes = new Map();
    let postsUnsubscribe = null;
    let started = false;
    let destroyed = false;

    function syncInteractions(blogIds) {
        const visibleIds = new Set(blogIds);
        interactionUnsubscribes.forEach((unsubscribes, blogId) => {
            if (visibleIds.has(blogId)) return;
            unsubscribes.forEach(unsubscribe => unsubscribe());
            interactionUnsubscribes.delete(blogId);
            reactionsByBlogId.delete(blogId);
            commentsByBlogId.delete(blogId);
        });

        visibleIds.forEach(blogId => {
            if (interactionUnsubscribes.has(blogId)) return;
            const unsubscribes = [];
            interactionUnsubscribes.set(blogId, unsubscribes);
            unsubscribes.push(repository.subscribeReactions(blogId, reactions => {
                if (destroyed || signal?.aborted) return;
                reactionsByBlogId.set(blogId, reactions);
                view.renderInteractions(blogId);
            }, error => console.error(`Blog-Reaktionen für ${blogId} konnten nicht geladen werden:`, error)));
            unsubscribes.push(repository.subscribeComments(blogId, comments => {
                if (destroyed || signal?.aborted) return;
                commentsByBlogId.set(blogId, comments);
                view.renderInteractions(blogId);
            }, error => {
                if (destroyed || signal?.aborted) return;
                console.error(`Blog-Kommentare für ${blogId} konnten nicht geladen werden:`, error);
                view.setCommentStatus(blogId, 'Kommentare konnten nicht geladen werden. Prüfe die aktualisierten Firestore-Regeln.');
            }));
        });
    }

    function onPosts(snapshot) {
        if (destroyed || signal?.aborted) return;
        view.renderPosts(snapshot);
        syncInteractions(snapshot.docs.map(document => document.id));
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        signal?.removeEventListener('abort', destroy);
        postsUnsubscribe?.();
        postsUnsubscribe = null;
        interactionUnsubscribes.forEach(unsubscribes => unsubscribes.forEach(unsubscribe => unsubscribe()));
        interactionUnsubscribes.clear();
        reactionsByBlogId.clear();
        commentsByBlogId.clear();
    }

    function start() {
        if (started || destroyed) return;
        started = true;
        if (signal?.aborted) {
            destroy();
            return;
        }
        signal?.addEventListener('abort', destroy, { once: true });
        postsUnsubscribe = repository.subscribePosts(onPosts, error => {
            if (destroyed || signal?.aborted) return;
            view.setStatus(`Blogbeiträge konnten nicht geladen werden: ${error.message}`);
            console.error('Blogbeiträge konnten nicht geladen werden:', error);
        });
    }

    return {
        start,
        destroy,
        renderPosts: onPosts,
        reactionsFor: blogId => reactionsByBlogId.get(blogId) || [],
        commentsFor: blogId => commentsByBlogId.get(blogId)
    };
}