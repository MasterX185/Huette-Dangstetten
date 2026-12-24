import { replaceMarkdownTokens } from '../../../shared/utilities/markdown-renderer.js';
import { getRemovedMediaReferences, findPrivateMediaReferences } from '../../../shared/media/media-reference-manager.js';
import { BLOG_REACTIONS } from '../blog-constants.js';

function requireAdmin(getProfile) {
    if (getProfile()?.role !== 'admin') {
        throw new Error('Nur Administratoren können Blogbeiträge verwalten.');
    }
}

function requireSignedIn(getCurrentUser) {
    const user = getCurrentUser();
    if (!user) throw new Error('Bitte melde dich erneut an.');
    return user;
}

function getEmailBody(content, title) {
    return String(content || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/[#*_`>]/g, '')
        .replace(/\s+/g, ' ')
        .slice(0, 400) || title;
}

export function createBlogService({
    repository,
    getCurrentUser,
    getProfile,
    getUsers,
    dispatchNotifications,
    mediaLifecycle
}) {
    async function cleanRemovedMedia(previousValue, nextValue = '') {
        if (typeof mediaLifecycle?.deleteIfUnreferenced !== 'function') return [];
        const failures = [];
        for (const mediaUrl of getRemovedMediaReferences(previousValue, nextValue)) {
            try {
                await mediaLifecycle.deleteIfUnreferenced(mediaUrl);
            } catch (error) {
                failures.push({ mediaUrl, error });
            }
        }
        return failures;
    }

    async function savePost({ blogId = '', title, content }) {
        requireAdmin(getProfile);
        const user = requireSignedIn(getCurrentUser);
        const normalizedTitle = String(title || '').trim();
        const normalizedContent = replaceMarkdownTokens(String(content || '').trim());
        if (!normalizedTitle || !normalizedContent) {
            throw new Error('Bitte Titel und Inhalt für den Blogbeitrag eingeben.');
        }

        const post = {
            title: normalizedTitle,
            content: normalizedContent,
            author: getProfile()?.name || user.email
        };
        let previousContent = '';
        let savedBlogId = blogId;
        if (blogId) {
            if (typeof repository.getPost === 'function') {
                const previousPost = await repository.getPost(blogId);
                previousContent = previousPost.exists() ? String(previousPost.data()?.content || '') : '';
            }
            await repository.updatePost(blogId, {
                ...post,
                updatedAt: repository.serverTimestamp()
            });
        } else {
            const blogRef = await repository.createPost({
                ...post,
                createdAt: repository.serverTimestamp()
            });
            savedBlogId = blogRef.id;
        }
        const mediaCleanupErrors = await cleanRemovedMedia(previousContent, normalizedContent);

        let snapshot = null;
        let refreshError = null;
        try {
            snapshot = await repository.getPosts();
        } catch (error) {
            refreshError = error;
        }

        const action = blogId ? 'aktualisiert' : 'veröffentlicht';
        const subject = blogId ? `Blogbeitrag aktualisiert: ${normalizedTitle}` : `Neuer Blogbeitrag: ${normalizedTitle}`;
        try {
            const notification = await dispatchNotifications(
                user,
                'blog',
                getUsers().map(profile => profile.id),
                subject,
                getEmailBody(normalizedContent, normalizedTitle),
                { blogId: savedBlogId }
            );
            return { blogId: savedBlogId, action, notification, snapshot, refreshError, mediaCleanupErrors };
        } catch (error) {
            const notificationError = new Error(error?.message || String(error));
            notificationError.cause = error;
            notificationError.blogSaved = true;
            throw notificationError;
        }
    }

    return {
        async getPostForEditing(blogId) {
            requireAdmin(getProfile);
            const snapshot = await repository.getPost(blogId);
            return snapshot.exists() ? snapshot.data() : null;
        },
        savePost,
        async deletePost(blogId) {
            requireAdmin(getProfile);
            const previousPost = typeof repository.getPost === 'function' ? await repository.getPost(blogId) : null;
            const previousContent = previousPost?.exists() ? String(previousPost.data()?.content || '') : '';
            const result = await repository.deletePost(blogId);
            const mediaCleanupErrors = await cleanRemovedMedia(previousContent);
            return { result, mediaCleanupErrors, mediaCount: findPrivateMediaReferences(previousContent).length };
        },
        async toggleReaction(blogId, reaction, reactions) {
            const user = requireSignedIn(getCurrentUser);
            if (!BLOG_REACTIONS.some(option => option.id === reaction)) return;
            const ownReaction = reactions.find(item => item.userId === user.uid);
            if (ownReaction?.reaction === reaction) {
                return repository.deleteReaction(blogId, user.uid);
            }
            return repository.setReaction(blogId, user.uid, reaction);
        },
        async addComment(blogId, text) {
            const user = requireSignedIn(getCurrentUser);
            if (!getProfile()) throw new Error('Bitte melde dich erneut an, um zu kommentieren.');
            const normalizedText = String(text || '').trim();
            if (!normalizedText || normalizedText.length > 1000) {
                throw new Error('Kommentare müssen zwischen 1 und 1.000 Zeichen enthalten.');
            }
            return repository.addComment(blogId, {
                userId: user.uid,
                text: normalizedText,
                createdAt: repository.serverTimestamp()
            });
        },
        async deleteComment(blogId, comment) {
            const user = requireSignedIn(getCurrentUser);
            if (comment.userId !== user.uid && getProfile()?.role !== 'admin') {
                throw new Error('Du darfst diesen Kommentar nicht löschen.');
            }
            return repository.deleteComment(blogId, comment.id);
        }
    };
}