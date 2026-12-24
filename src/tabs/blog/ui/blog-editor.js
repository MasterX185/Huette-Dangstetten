import { renderBlogContent } from './blog-view.js';

const blogFormats = {
    bold: selected => `**${selected}**`,
    italic: selected => `*${selected}*`,
    heading: selected => `\n## ${selected}`,
    heading2: selected => `\n### ${selected}`,
    quote: selected => `\n> ${selected}`,
    list: selected => `\n- ${selected}`,
    'ordered-list': selected => `\n1. ${selected}`,
    link: selected => `[${selected}](https://example.com)`,
    code: selected => `\`${selected}\``,
    codeblock: selected => `\n\n\`\`\`\n${selected}\n\`\`\``,
    image: selected => `\n![Bild](${selected})\n`,
    separator: () => '\n\n---\n\n',
    date: () => '{{date}}',
    time: () => '{{time}}',
    datetime: () => '{{datetime}}'
};

export function createBlogEditor({ root, service, dependencies, signal, onSaved }) {
    const titleInput = root.querySelector('#blog-title-input');
    const contentInput = root.querySelector('#blog-content-input');
    const createButton = root.querySelector('#create-blog-btn');
    const listPanel = root.querySelector('#blog-articles-panel');
    const editorPanel = root.querySelector('#blog-admin-create');
    let destroyed = false;

    function renderPreview() {
        const preview = root.querySelector('#blog-preview-content');
        if (preview && contentInput) {
            preview.innerHTML = renderBlogContent(contentInput.value, dependencies.mediaHelpers);
        }
    }

    function setView(view) {
        const activeView = view === 'editor' && dependencies.getProfile()?.role === 'admin' ? 'editor' : 'list';
        editorPanel?.classList.toggle('hidden', activeView !== 'editor');
        listPanel?.classList.toggle('hidden', activeView !== 'list');
        root.querySelectorAll('[data-blog-view]').forEach(button => {
            const isActive = button.dataset.blogView === activeView;
            button.classList.toggle('active', isActive);
            button.setAttribute('aria-pressed', String(isActive));
        });
    }

    function resetForm() {
        if (titleInput) titleInput.value = '';
        if (contentInput) contentInput.value = '';
        const formTitle = root.querySelector('#blog-form-title');
        if (formTitle) formTitle.innerText = 'Neuen Blogbeitrag erstellen';
        if (createButton) {
            createButton.innerText = 'Beitrag veröffentlichen';
            createButton.removeAttribute('data-blog-id');
        }
        const cancelButton = root.querySelector('#cancel-blog-edit-btn');
        cancelButton?.classList.add('hidden');
        cancelButton?.removeAttribute('data-blog-id');
        renderPreview();
        setView('list');
    }

    function insertMarkdown(type) {
        if (!contentInput) return;
        const start = contentInput.selectionStart;
        const end = contentInput.selectionEnd;
        const selected = contentInput.value.substring(start, end) || 'Text';
        contentInput.setRangeText((blogFormats[type] || (() => selected))(selected), start, end, 'end');
        contentInput.focus();
        renderPreview();
    }

    async function editPost(blogId) {
        if (dependencies.getProfile()?.role !== 'admin') return;
        try {
            const blog = await service.getPostForEditing(blogId);
            if (destroyed || signal?.aborted || !blog) return;
            titleInput.value = blog.title || '';
            contentInput.value = blog.content || '';
            setView('editor');
            root.querySelector('#blog-form-title').innerText = 'Blogbeitrag bearbeiten';
            createButton.innerText = 'Änderungen speichern';
            const cancelButton = root.querySelector('#cancel-blog-edit-btn');
            cancelButton.classList.remove('hidden');
            cancelButton.dataset.blogId = blogId;
            createButton.dataset.blogId = blogId;
            renderPreview();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (error) {
            if (!destroyed && !signal?.aborted) window.alert(`Fehler beim Laden des Blogbeitrags: ${error.message}`);
        }
    }

    async function deletePost(blogId) {
        if (dependencies.getProfile()?.role !== 'admin') return;
        if (!window.confirm('Diesen Blogbeitrag wirklich löschen?')) return;
        try {
            const result = await service.deletePost(blogId);
            if (result?.mediaCleanupErrors?.length && !destroyed && !signal?.aborted) {
                window.alert(`Blogbeitrag gelöscht. ${result.mediaCleanupErrors.length} Medienlöschung(en) bleiben zur Bereinigung vorgemerkt.`);
            }
        } catch (error) {
            if (!destroyed && !signal?.aborted) window.alert(`Fehler beim Löschen des Blogbeitrags: ${error.message}`);
        }
    }

    async function savePost() {
        if (dependencies.getProfile()?.role !== 'admin') return;
        try {
            const result = await service.savePost({
                blogId: createButton.dataset.blogId || '',
                title: titleInput.value,
                content: contentInput.value
            });
            if (destroyed || signal?.aborted) return;
            onSaved(result);
            const message = result.notification?.emailEnabled === false
                ? `Blogbeitrag ${result.action}. Der globale E-Mail-Versand ist pausiert.`
                : result.notification?.email
                    ? `Blogbeitrag ${result.action}; E-Mail-Aufträge für ${result.notification.email} Empfänger wurden vorgemerkt.`
                    : `Blogbeitrag ${result.action}; es gibt keine passenden E-Mail-Empfänger.`;
            const cleanupMessage = result.mediaCleanupErrors?.length
                ? ` ${result.mediaCleanupErrors.length} alte Mediendatei(en) bleiben zur Bereinigung vorgemerkt.`
                : '';
            window.alert(`${message}${cleanupMessage}`);
            resetForm();
        } catch (error) {
            if (destroyed || signal?.aborted) return;
            window.alert(error.blogSaved
                ? `Blogbeitrag gespeichert, aber der E-Mail-Auftrag ist fehlgeschlagen: ${error.message}`
                : `Fehler beim Speichern des Blogbeitrags: ${error.message}`);
        }
    }

    async function uploadMedia() {
        const fileInput = root.querySelector('#blog-image-file-input');
        const file = fileInput?.files?.[0];
        if (!file || !contentInput) {
            window.alert('Bitte ein Bild, Video oder eine Datei auswählen.');
            return;
        }
        try {
            const result = await dependencies.uploadBlogMedia(file, { signal });
            if (destroyed || signal?.aborted) return;
            const markdown = result.isImage
                ? `\n![Bild](${result.url})\n`
                : `\n[${result.name}](${result.url})\n`;
            contentInput.setRangeText(markdown, contentInput.selectionStart, contentInput.selectionEnd, 'end');
            contentInput.focus();
            fileInput.value = '';
            renderPreview();
        } catch (error) {
            if (!destroyed && !signal?.aborted) window.alert(`Fehler beim Upload: ${error.message}`);
        }
    }

    function insertImageUrl() {
        const urlInput = root.querySelector('#blog-image-url-input');
        const url = urlInput?.value.trim();
        if (!url || !contentInput) {
            window.alert('Bitte gib eine Bild-URL ein.');
            return;
        }
        contentInput.setRangeText(`\n![Bild](${url})\n`, contentInput.selectionStart, contentInput.selectionEnd, 'end');
        contentInput.focus();
        urlInput.value = '';
        renderPreview();
    }

    function onClick(event) {
        const formatButton = event.target.closest('.blog-toolbar-btn');
        if (formatButton) {
            insertMarkdown(formatButton.dataset.format);
            return;
        }
        const viewButton = event.target.closest('[data-blog-view]');
        if (viewButton) {
            if (viewButton.dataset.blogView === 'editor' && dependencies.getProfile()?.role !== 'admin') return;
            setView(viewButton.dataset.blogView);
            if (viewButton.dataset.blogView === 'editor') titleInput?.focus();
            return;
        }
        if (event.target.closest('#blog-add-image-btn')) insertImageUrl();
        if (event.target.closest('#blog-upload-image-btn')) void uploadMedia();
        if (event.target.closest('#cancel-blog-edit-btn')) resetForm();
        if (event.target.closest('#create-blog-btn')) void savePost();
    }

    function onProfileUpdated(event) {
        if (event.detail?.profile?.role !== 'admin') resetForm();
    }

    function mount() {
        root.addEventListener('click', onClick, { signal });
        contentInput?.addEventListener('input', renderPreview, { signal });
        window.addEventListener('portal:profile-updated', onProfileUpdated, { signal });
        setView('list');
    }

    function destroy() {
        if (destroyed) return;
        destroyed = true;
    }

    return { mount, destroy, editPost, deletePost };
}