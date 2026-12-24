import { renderMarkdownBlocks } from "../../../markdown.mjs";

const HTML_ESCAPE_MAP = Object.freeze({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
});

export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => HTML_ESCAPE_MAP[character]);
}

function formatTokenDateTime(type) {
    const now = new Date();
    const date = now.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const time = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    if (type === 'date') return date;
    if (type === 'time') return time;
    return `${date}${time}`;
}

export function replaceMarkdownTokens(value) {
    return String(value || '').replace(/\{\{\s*(date|time|datetime)\s*\}\}/gi, (_, token) => formatTokenDateTime(token.toLowerCase()));
}

function formatMarkdownInline(value, mediaHelpers = {}) {
    const privateImageMarkup = [];
    const privateMediaMarkup = [];
    const withImagePlaceholders = String(value || '').replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/gi, (match, alt, url) => {
        const placeholder = `%%HUETTEPRIVIMG${privateImageMarkup.length}TOKEN%%`;
        const imageAttributes = mediaHelpers.imageSourceAttribute
            ? mediaHelpers.imageSourceAttribute(url)
            : `src="${escapeHtml(url)}"`;
        privateImageMarkup.push(`<img ${imageAttributes} alt="${escapeHtml(alt)}" loading="lazy">`);
        return placeholder;
    });
    const withMediaPlaceholders = withImagePlaceholders.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, (match, label, url) => {
        if (!mediaHelpers.isPrivateMediaUrl?.(url)) return match;
        const placeholder = `%%HUETTEPRIVMEDIA${privateMediaMarkup.length}TOKEN%%`;
        privateMediaMarkup.push(`<a data-private-media-link="${escapeHtml(url)}" href="#" aria-disabled="true" rel="noopener">${escapeHtml(label)}</a>`);
        return placeholder;
    });
    return escapeHtml(withMediaPlaceholders)
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, '<a href="$2" target="_blank" rel="noopener">$1</a>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/__(.+?)__/g, '<strong>$1</strong>')
        .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
        .replace(/_([^_\n]+)_/g, '<em>$1</em>')
        .replace(/~~(.+?)~~/g, '<del>$1</del>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\n/g, '<br>')
        .replace(/%%HUETTEPRIVIMG(\d+)TOKEN%%/g, (match, index) => privateImageMarkup[Number(index)] || '')
        .replace(/%%HUETTEPRIVMEDIA(\d+)TOKEN%%/g, (match, index) => privateMediaMarkup[Number(index)] || '');
}

export function renderMarkdownToHtml(markdownText, mediaHelpers = {}) {
    return renderMarkdownBlocks(markdownText, {
        formatInline: value => formatMarkdownInline(value, mediaHelpers),
        replaceTokens: replaceMarkdownTokens,
        escapeHtml
    });
}