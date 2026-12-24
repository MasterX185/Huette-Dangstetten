import { escapeHtml } from '../../../shared/utilities/markdown-renderer.js';

export function renderHomeBlogActivity(container, snapshot) {
    if (!container) return;
    if (!snapshot) {
        container.innerHTML = '<span class="home-overview-empty">Beiträge werden geladen …</span>';
        return;
    }
    if (snapshot.empty) {
        container.innerHTML = '<span class="home-overview-empty">Noch keine Blogbeiträge veröffentlicht.</span>';
        return;
    }
    container.innerHTML = snapshot.docs.slice(0, 2).map(blogDoc => {
        const blog = blogDoc.data();
        const createdAt = blog.createdAt?.toDate?.();
        const dateLabel = createdAt instanceof Date && !Number.isNaN(createdAt.getTime())
            ? createdAt.toLocaleDateString('de-DE', { day: '2-digit', month: 'short' })
            : '';
        const meta = [blog.author || 'Mitglied', dateLabel].filter(Boolean).join(' · ');
        return `<button class="home-overview-item" type="button" data-home-tab="blog">
            <span>${escapeHtml(blog.title || 'Blogbeitrag')}<small>${escapeHtml(meta)}</small></span>
            <span aria-hidden="true">›</span>
        </button>`;
    }).join('');
}