export function initializeBlogEvents({ root, dependencies, service, reportService, controller, view, editor, signal }) {
    const list = root.querySelector('#blog-list');
    if (!list) return;

    list.addEventListener('click', event => {
        const article = event.target.closest('[data-blog-id]');
        if (!article) return;
        const blogId = article.dataset.blogId;
        const reportCommentButton = event.target.closest('[data-blog-comment-report]');
        if (reportCommentButton) {
            const reason = globalThis.prompt?.('Warum möchtest du diesen Kommentar melden?');
            if (reason === null) return;
            reportCommentButton.disabled = true;
            void reportService.submitReport({
                targetType: 'blog_comment',
                targetId: reportCommentButton.dataset.blogCommentReport,
                parentId: blogId,
                reason: reason || ''
            }).then(() => { if (!signal?.aborted) view.setCommentStatus(blogId, 'Kommentar wurde zur Prüfung gemeldet.'); })
                .catch(error => { if (!signal?.aborted) view.setCommentStatus(blogId, `Meldung fehlgeschlagen: ${error.message}`); })
                .finally(() => { if (!signal?.aborted && reportCommentButton.isConnected) reportCommentButton.disabled = false; });
            return;
        }
        const reportPostButton = event.target.closest('[data-blog-report]');
        if (reportPostButton) {
            const reason = globalThis.prompt?.('Warum möchtest du diesen Beitrag melden?');
            if (reason === null) return;
            reportPostButton.disabled = true;
            void reportService.submitReport({ targetType: 'blog_post', targetId: reportPostButton.dataset.blogReport, reason: reason || '' })
                .then(() => { if (!signal?.aborted) view.setCommentStatus(blogId, 'Beitrag wurde zur Prüfung gemeldet.'); })
                .catch(error => { if (!signal?.aborted) view.setCommentStatus(blogId, `Meldung fehlgeschlagen: ${error.message}`); })
                .finally(() => { if (!signal?.aborted && reportPostButton.isConnected) reportPostButton.disabled = false; });
            return;
        }
        const editButton = event.target.closest('[data-blog-edit]');
        if (editButton) {
            void editor.editPost(editButton.dataset.blogEdit);
            return;
        }
        const deleteButton = event.target.closest('[data-blog-delete]');
        if (deleteButton) {
            void editor.deletePost(deleteButton.dataset.blogDelete);
            return;
        }
        const reactionButton = event.target.closest('[data-blog-reaction]');
        if (reactionButton) {
            void service.toggleReaction(blogId, reactionButton.dataset.blogReaction, controller.reactionsFor(blogId))
                .catch(error => {
                    if (!signal?.aborted) view.setCommentStatus(blogId, `Reaktion konnte nicht gespeichert werden: ${error.message}`);
                });
            return;
        }
        const deleteCommentButton = event.target.closest('[data-blog-comment-delete]');
        if (!deleteCommentButton) return;
        const comment = (controller.commentsFor(blogId) || [])
            .find(item => item.id === deleteCommentButton.dataset.blogCommentDelete);
        if (!comment) return;
        void service.deleteComment(blogId, comment)
            .catch(error => {
                if (!signal?.aborted) view.setCommentStatus(blogId, `Kommentar konnte nicht gelöscht werden: ${error.message}`);
            });
    }, { signal });

    list.addEventListener('submit', event => {
        const form = event.target.closest('[data-blog-comment-form]');
        if (!form) return;
        event.preventDefault();
        const blogId = form.dataset.blogCommentForm;
        const textarea = form.querySelector('textarea');
        const status = form.querySelector('[data-blog-comment-status]');
        const submitButton = form.querySelector('button[type="submit"]');
        if (!dependencies.getCurrentUser() || !dependencies.getProfile()) {
            if (status) status.textContent = 'Bitte melde dich erneut an, um zu kommentieren.';
            return;
        }
        if (submitButton) submitButton.disabled = true;
        if (status) status.textContent = 'Kommentar wird gespeichert …';
        void service.addComment(blogId, textarea?.value || '')
            .then(() => {
                if (signal?.aborted || !form.isConnected) return;
                textarea.value = '';
                if (status) status.textContent = 'Kommentar veröffentlicht.';
            })
            .catch(error => {
                if (!signal?.aborted && status) status.textContent = `Kommentar konnte nicht gespeichert werden: ${error.message}`;
            })
            .finally(() => {
                if (!signal?.aborted && form.isConnected && submitButton) submitButton.disabled = false;
            });
    }, { signal });
}