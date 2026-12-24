import {
    escapeHtml,
    renderMarkdownToHtml,
    replaceMarkdownTokens
} from '../../../shared/utilities/markdown-renderer.js';
import { BLOG_REACTIONS } from '../blog-constants.js';

function activityDate(value) {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (typeof value?.toDate === 'function') {
        const date = value.toDate();
        return Number.isNaN(date.getTime()) ? null : date;
    }
    if (typeof value?.seconds === 'number') {
        const date = new Date(value.seconds * 1000);
        return Number.isNaN(date.getTime()) ? null : date;
    }
    return null;
}

export function renderBlogContent(content, mediaHelpers = {}) {
    const normalized = String(content || '');
    if (!normalized.trim()) return '<p>Kein Inhalt vorhanden.</p>';

    const hasHtml = /<\s*(p|div|h[1-6]|ul|ol|li|strong|em|a|blockquote|img|code|pre|br)\b/i.test(normalized);
    if (hasHtml) {
        const safeHtml = normalized
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/on\w+="[^"]*"/gi, '')
            .replace(/on\w+='[^']*'/gi, '')
            .replace(/href="javascript:[^"]*"/gi, 'href="#"');
        return replaceMarkdownTokens(safeHtml);
    }

    return renderMarkdownToHtml(normalized, mediaHelpers);
}

function renderBlogInteractions(article, blogId, reactions, comments, dependencies) {
    const container = article?.querySelector('[data-blog-interactions]');
    if (!container) return;

    const draft = container.querySelector('textarea')?.value || '';
    const user = dependencies.getCurrentUser();
    const profile = dependencies.getProfile();
    const ownReaction = reactions.find(reaction => reaction.userId === user?.uid);
    const reactionButtons = BLOG_REACTIONS.map(option => {
        const count = reactions.filter(reaction => reaction.reaction === option.id).length;
        const selected = ownReaction?.reaction === option.id;
        return `<button type="button" class="blog-reaction-button ${selected ? 'selected' : ''}" data-blog-reaction="${option.id}" aria-pressed="${selected}" aria-label="${option.label}: ${count}"><span aria-hidden="true">${option.emoji}</span><span>${count}</span></button>`;
    }).join('');
    const commentMarkup = comments === undefined
        ? '<p class="blog-comments-empty" role="status">Kommentare werden geladen …</p>'
        : comments.length
            ? comments.map(comment => {
                const author = dependencies.getUsers().find(userItem => userItem.id === comment.userId);
                const name = author?.name || author?.displayName || 'Mitglied';
                const date = activityDate(comment.createdAt);
                const canDelete = comment.userId === user?.uid || profile?.role === 'admin';
                const canReport = Boolean(user?.uid && comment.userId !== user.uid);
                return `<article class="blog-comment">
                    <div class="blog-comment-heading"><strong>${escapeHtml(name)}</strong><time>${escapeHtml(date?.toLocaleString('de-DE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) || 'gerade eben')}</time>
                        ${canDelete ? `<button type="button" class="blog-comment-delete" data-blog-comment-delete="${escapeHtml(comment.id)}" aria-label="Kommentar von ${escapeHtml(name)} löschen">Löschen</button>` : ''}
                        ${canReport ? `<button type="button" class="blog-comment-report" data-blog-comment-report="${escapeHtml(comment.id)}" aria-label="Kommentar von ${escapeHtml(name)} melden">Melden</button>` : ''}
                    </div>
                    <p>${escapeHtml(comment.text || '')}</p>
                </article>`;
            }).join('')
            : '<p class="blog-comments-empty" role="status">Noch keine Kommentare. Starte die Unterhaltung.</p>';

    container.innerHTML = `
        <div class="blog-reactions" aria-label="Reaktionen">${reactionButtons}</div>
        <div class="blog-comments">
            <h5>Kommentare${comments ? ` <span>(${comments.length})</span>` : ''}</h5>
            <div class="blog-comment-list">${commentMarkup}</div>
            <form class="blog-comment-form" data-blog-comment-form="${escapeHtml(blogId)}">
                <label class="sr-only" for="blog-comment-input-${escapeHtml(blogId)}">Kommentar</label>
                <textarea id="blog-comment-input-${escapeHtml(blogId)}" maxlength="1000" rows="2" placeholder="Schreibe einen Kommentar …" required>${escapeHtml(draft)}</textarea>
                <div class="blog-comment-form-footer"><small>Maximal 1.000 Zeichen</small><button type="submit" class="small-btn btn-secondary">Kommentieren</button></div>
                <span class="blog-comment-status" data-blog-comment-status role="status" aria-live="polite"></span>
            </form>
        </div>`;
}

export function createBlogView({ root, dependencies, getReactions, getComments }) {
    const list = root.querySelector('#blog-list');
    const status = root.querySelector('#blog-list-status');

    function renderPosts(snapshot) {
        if (!list) return;
        if (status) status.textContent = '';
        list.replaceChildren();
        if (snapshot.empty) {
            list.innerHTML = '<p class="blog-empty-state" role="status">Es wurden noch keine Blogbeiträge veröffentlicht.</p>';
            return;
        }

        snapshot.forEach(docSnap => {
            const blog = docSnap.data();
            const createdAtDate = blog.createdAt?.toDate?.();
            const hasValidCreatedAt = createdAtDate instanceof Date && !Number.isNaN(createdAtDate.getTime());
            const createdAtText = hasValidCreatedAt
                ? createdAtDate.toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' })
                : 'Datum unbekannt';
            const article = document.createElement('article');
            article.className = 'card blog-article';
            article.dataset.blogId = docSnap.id;
            article.innerHTML = `
                <header class="blog-article-header">
                    <div class="blog-article-heading">
                        <h3 class="blog-article-title">${escapeHtml(blog.title || 'Ohne Titel')}</h3>
                        <p class="blog-article-meta">Von ${escapeHtml(blog.author || 'Unbekannt')} <span aria-hidden="true">·</span> <time${hasValidCreatedAt ? ` datetime="${createdAtDate.toISOString()}"` : ''}>${escapeHtml(createdAtText)}</time></p>
                    </div>
                    ${dependencies.getProfile()?.role === 'admin' ? `
                        <div class="blog-admin-actions" role="group" aria-label="Beitragsverwaltung">
                            <button type="button" class="small-btn btn-secondary" data-blog-edit="${escapeHtml(docSnap.id)}">Bearbeiten</button>
                            <button type="button" class="small-btn delete-btn" data-blog-delete="${escapeHtml(docSnap.id)}">Löschen</button>
                        </div>
                    ` : ''}
                    ${dependencies.getCurrentUser()?.uid ? `<button type="button" class="small-btn btn-secondary blog-report-button" data-blog-report="${escapeHtml(docSnap.id)}">Beitrag melden</button>` : ''}
                </header>
                <div class="blog-preview blog-article-preview">
                    <div class="blog-content">${renderBlogContent(blog.content, dependencies.mediaHelpers)}</div>
                </div>
                <section class="blog-interactions" data-blog-interactions aria-label="Reaktionen und Kommentare"></section>
            `;
            list.appendChild(article);
            renderBlogInteractions(article, docSnap.id, getReactions(docSnap.id), getComments(docSnap.id), dependencies);
        });
    }

    return {
        renderPosts,
        renderInteractions(blogId) {
            const article = Array.from(list?.querySelectorAll('[data-blog-id]') || [])
                .find(item => item.dataset.blogId === blogId);
            renderBlogInteractions(article, blogId, getReactions(blogId), getComments(blogId), dependencies);
        },
        setStatus(message) {
            if (status) status.textContent = message;
        },
        setCommentStatus(blogId, message) {
            const article = Array.from(list?.querySelectorAll('[data-blog-id]') || [])
                .find(item => item.dataset.blogId === blogId);
            const statusElement = article?.querySelector('[data-blog-comment-status]');
            if (statusElement) statusElement.textContent = message;
        }
    };
}