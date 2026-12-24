import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchHelpDocument, resolveHelpDocument } from '../src/tabs/help/services/help-document-service.js';
import { renderMarkdownToHtml, replaceMarkdownTokens } from '../src/shared/utilities/markdown-renderer.js';

test('resolves known Help documents and safely falls back for unknown pages', () => {
    assert.equal(resolveHelpDocument('help').rawUrl,
        'https://raw.githubusercontent.com/MasterX185/Huette-Dangstetten/main/DOCUMENTATION/HELP.md');
    assert.equal(resolveHelpDocument('wiki', 'Getraenke-und-Auszeichnungen').rawUrl,
        'https://raw.githubusercontent.com/wiki/MasterX185/Huette-Dangstetten/Getraenke-und-Auszeichnungen.md');
    assert.equal(resolveHelpDocument('unknown', 'unknown').documentKey, 'help');
    assert.equal(resolveHelpDocument('wiki', 'unknown').wikiPage, 'Home');
});

test('falls back from the GitHub wiki raw host to the repository wiki document', async () => {
    const calls = [];
    const result = await fetchHelpDocument('wiki', 'Home', {
        fetchImpl: async (url, options) => {
            calls.push({ url, signal: options.signal });
            return calls.length === 1
                ? { ok: false }
                : { ok: true, text: async () => '# Wiki' };
        }
    });

    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://raw.githubusercontent.com/wiki/MasterX185/Huette-Dangstetten/Home.md');
    assert.equal(calls[1].url, 'https://raw.githubusercontent.com/MasterX185/Huette-Dangstetten/main/DOCUMENTATION/WIKI/Home.md');
    assert.equal(result.markdownText, '# Wiki');
});

test('does not retry aborted or non-Wiki document requests', async () => {
    const controller = new AbortController();
    const calls = [];
    await assert.rejects(fetchHelpDocument('wiki', 'Home', {
        signal: controller.signal,
        fetchImpl: async () => {
            calls.push('called');
            controller.abort();
            throw new DOMException('Aborted', 'AbortError');
        }
    }), { name: 'AbortError' });
    assert.equal(calls.length, 1);

    await assert.rejects(fetchHelpDocument('help', 'Home', {
        fetchImpl: async () => ({ ok: false })
    }), /Benutzerhilfe konnte nicht geladen werden/);
});

test('shared Markdown rendering retains escaping, private media links, and blog token replacement', () => {
    const html = renderMarkdownToHtml('## Hilfe\n\n**wichtig** & <script>\n\n[Anleitung](https://example.test/help)');
    assert.match(html, /<h2>Hilfe<\/h2>/);
    assert.match(html, /<strong>wichtig<\/strong> &amp; &lt;script&gt;/);
    assert.match(html, /<a href="https:\/\/example\.test\/help" target="_blank" rel="noopener">Anleitung<\/a>/);
    assert.doesNotMatch(html, /<script>/);
    assert.match(replaceMarkdownTokens('{{date}}'), /^\d{2}\.\d{2}\.\d{4}$/);

    const privateMediaHtml = renderMarkdownToHtml(
        '![Foto](https://media.test/private-image)\n\n[Video](https://media.test/private-video)',
        {
            imageSourceAttribute: url => `data-private-image="${url}"`,
            isPrivateMediaUrl: url => url.endsWith('private-video')
        }
    );
    assert.match(privateMediaHtml, /data-private-image="https:\/\/media\.test\/private-image"/);
    assert.match(privateMediaHtml, /data-private-media-link="https:\/\/media\.test\/private-video"/);
});

class FakeElement {
    constructor(dataset = {}) {
        this.dataset = dataset;
        this.attributes = new Map();
        this.listeners = new Map();
        this.value = '';
        this.innerHTML = '';
        this.classList = {
            values: new Set(),
            toggle: (name, force) => force ? this.classList.values.add(name) : this.classList.values.delete(name)
        };
    }

    addEventListener(type, listener, { signal } = {}) {
        const entry = { listener, active: !signal?.aborted };
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(entry);
        signal?.addEventListener('abort', () => { entry.active = false; }, { once: true });
    }

    setAttribute(name, value) {
        this.attributes.set(name, value);
    }

    dispatch(type, event = {}) {
        for (const entry of this.listeners.get(type) || []) {
            if (entry.active) entry.listener({ target: this, ...event });
        }
    }
}

test('Help UI aborts document work and removes selection handlers on feature teardown', async () => {
    const previousDocument = globalThis.document;
    const previousFetch = globalThis.fetch;
    const buttons = ['help', 'readme', 'wiki'].map(documentKey => new FakeElement({ supportDocument: documentKey }));
    const container = new FakeElement();
    const elements = new Map([
        ['github-readme-container', container],
        ['help-wiki-page-picker', new FakeElement()],
        ['help-wiki-page-select', new FakeElement()]
    ]);
    globalThis.document = {
        querySelectorAll: selector => selector === '[data-support-document]' ? buttons : [],
        getElementById: id => elements.get(id) || null
    };

    let resolveFetch;
    let fetchCalls = 0;
    globalThis.fetch = () => {
        fetchCalls += 1;
        return new Promise(resolve => { resolveFetch = resolve; });
    };

    try {
        const { initializeHelpDocuments } = await import('../src/tabs/help/ui/help-documents.js');
        const lifecycle = new AbortController();
        initializeHelpDocuments({ signal: lifecycle.signal });
        const loadingMarkup = container.innerHTML;
        assert.equal(fetchCalls, 1);

        lifecycle.abort();
        resolveFetch({ ok: true, text: async () => '# Too late' });
        await new Promise(resolve => setImmediate(resolve));

        assert.equal(container.innerHTML, loadingMarkup);
        buttons[2].dispatch('click');
        assert.equal(fetchCalls, 1);
    } finally {
        globalThis.document = previousDocument;
        globalThis.fetch = previousFetch;
    }
});