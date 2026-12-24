import { escapeHtml, renderMarkdownToHtml } from "../../../shared/utilities/markdown-renderer.js";
import { fetchHelpDocument, resolveHelpDocument } from "../services/help-document-service.js";

const documentRequests = new WeakMap();
let selectedDocumentKey = 'help';
let selectedWikiPage = 'Home';
let modalController = null;
let modalCloseHandlerRegistered = false;

async function renderHelpDocument(container, documentKey, wikiPage, signal, mediaHelpers) {
    if (!container) return;
    const request = { id: (documentRequests.get(container)?.id || 0) + 1 };
    documentRequests.set(container, request);
    const requestIsCurrent = () => documentRequests.get(container) === request && !signal?.aborted;

    container.innerHTML = `<span style="color: var(--text-muted); font-style: italic;">Dokument wird geladen …</span>`;
    try {
        const document = await fetchHelpDocument(documentKey, wikiPage, { signal });
        if (!requestIsCurrent()) return;
        container.innerHTML = renderMarkdownToHtml(document.markdownText, mediaHelpers);
    } catch (error) {
        if (!requestIsCurrent()) return;
        const document = resolveHelpDocument(documentKey, wikiPage);
        if (!requestIsCurrent()) return;
        container.innerHTML = `
            <p style="color: var(--danger);">Fehler beim Laden von ${escapeHtml(document.documentLabel)}: ${escapeHtml(error?.message ?? String(error))}</p>
            <p><a href="${document.githubUrl}" target="_blank" rel="noopener" style="color: var(--primary); font-weight: 600;">Direkt auf GitHub lesen</a></p>
        `;
    }
}

export function initializeHelpDocuments({ signal, mediaHelpers } = {}) {
    const controller = new AbortController();
    let destroyed = false;

    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        signal?.removeEventListener('abort', destroy);
        controller.abort();
    };
    if (signal?.aborted) destroy();
    else signal?.addEventListener('abort', destroy, { once: true });

    const renderSelection = () => {
        document.querySelectorAll('[data-support-document]').forEach(button => {
            const selected = button.dataset.supportDocument === selectedDocumentKey;
            button.classList.toggle('active', selected);
            button.setAttribute('aria-pressed', String(selected));
        });
        document.getElementById('help-wiki-page-picker')?.classList.toggle('hidden', selectedDocumentKey !== 'wiki');
        const pageSelect = document.getElementById('help-wiki-page-select');
        if (pageSelect) pageSelect.value = selectedWikiPage;
    };

    const refresh = () => destroyed ? Promise.resolve() : renderHelpDocument(
        document.getElementById('github-readme-container'),
        selectedDocumentKey,
        selectedWikiPage,
        controller.signal,
        mediaHelpers
    );

    document.querySelectorAll('[data-support-document]').forEach(button => {
        button.addEventListener('click', () => {
            if (destroyed) return;
            selectedDocumentKey = ['help', 'readme', 'wiki'].includes(button.dataset.supportDocument)
                ? button.dataset.supportDocument
                : 'help';
            renderSelection();
            void refresh();
        }, { signal: controller.signal });
    });

    document.getElementById('help-wiki-page-select')?.addEventListener('change', event => {
        if (destroyed || selectedDocumentKey !== 'wiki') return;
        selectedWikiPage = event.target.value;
        renderSelection();
        void refresh();
    }, { signal: controller.signal });

    renderSelection();
    void refresh();
    return { refresh, destroy };
}

function closeLoginHelpModal() {
    document.getElementById('help-modal')?.classList.add('hidden');
    modalController?.abort();
    modalController = null;
}

export async function openLoginHelpModal({ mediaHelpers } = {}) {
    const modal = document.getElementById('help-modal');
    const container = document.getElementById('modal-github-readme-container');
    if (!modal || !container) return;

    modal.classList.remove('hidden');
    if (!modalCloseHandlerRegistered) {
        document.getElementById('close-help-modal-btn')?.addEventListener('click', closeLoginHelpModal);
        modalCloseHandlerRegistered = true;
    }
    modalController?.abort();
    modalController = new AbortController();
    await renderHelpDocument(container, 'help', 'Home', modalController.signal, mediaHelpers);
}