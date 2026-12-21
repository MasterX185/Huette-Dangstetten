export function renderMarkdownBlocks(markdownText, { formatInline, replaceTokens = value => value, escapeHtml = value => String(value) } = {}) {
    if (!markdownText) return '';
    if (typeof formatInline !== 'function') throw new TypeError('A Markdown inline formatter is required.');

    const html = replaceTokens(String(markdownText))
        .replace(/\r\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n');

    return html.split(/\n\n+/).map(block => {
        const trimmed = block.trim();
        if (!trimmed) return '';

        if (/^#{1,6}\s/.test(trimmed)) {
            const level = trimmed.match(/^#+/)[0].length;
            const text = trimmed.replace(/^#{1,6}\s*/, '');
            return `<h${level}>${formatInline(text)}</h${level}>`;
        }

        if (/^>\s?/.test(trimmed)) {
            const quote = trimmed.replace(/^>\s?/gm, '');
            return `<blockquote>${formatInline(quote)}</blockquote>`;
        }

        if (/^---+$/.test(trimmed)) return '<hr>';

        if (/^!\[[^\]]*\]\(https?:\/\/[^\s)]+\)$/i.test(trimmed)) {
            return `<figure>${formatInline(trimmed)}</figure>`;
        }

        if (/^[-*+]\s+/.test(trimmed)) {
            const items = trimmed.split(/\n(?=[-*+]\s+)/)
                .map(item => item.replace(/^[-*+]\s+/, ''))
                .map(item => `<li>${formatInline(item)}</li>`)
                .join('');
            return `<ul>${items}</ul>`;
        }

        if (/^\d+\.\s+/.test(trimmed)) {
            const items = trimmed.split(/\n(?=\d+\.\s+)/)
                .map(item => item.replace(/^\d+\.\s+/, ''))
                .map(item => `<li>${formatInline(item)}</li>`)
                .join('');
            return `<ol>${items}</ol>`;
        }

        if (/^```/.test(trimmed)) {
            return `<pre><code>${escapeHtml(trimmed.replace(/^```\w*\n?|```$/g, ''))}</code></pre>`;
        }

        return `<p>${formatInline(trimmed)}</p>`;
    }).join('');
}