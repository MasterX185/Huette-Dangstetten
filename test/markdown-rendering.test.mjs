import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMarkdownBlocks } from '../markdown.mjs';
import { escapeHtml } from '../src/shared/utilities/markdown-renderer.js';

function formatInline(value) {
    return escapeHtml(value).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

test('renders announcement Markdown headings, lists, and quotes as blocks', () => {
    const html = renderMarkdownBlocks('## **Wartung**\n\n- Heute\n- Morgen\n\n> Bitte beachten', { formatInline });

    assert.equal(html, '<h2><strong>Wartung</strong></h2><ul><li>Heute</li><li>Morgen</li></ul><blockquote>Bitte beachten</blockquote>');
});

test('escapes raw HTML in Markdown text and fenced code blocks', () => {
    const html = renderMarkdownBlocks('Text <script>alert(1)</script>\n\n```html\n<img src=x>\n```', {
        formatInline,
        escapeHtml
    });

    assert.equal(html, '<p>Text &lt;script&gt;alert(1)&lt;/script&gt;</p><pre><code>&lt;img src=x&gt;\n</code></pre>');
});

test('escapes every HTML metacharacter in one pass', () => {
    assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
    assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
});