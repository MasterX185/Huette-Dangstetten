import './chat-reports.css';

const PAGE_SIZE = 25;

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Unbekannt' : new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function safePreviewUrl(value, workerBaseUrl) {
    try {
        const url = new URL(value);
        const base = new URL(workerBaseUrl);
        return url.origin === base.origin && /^\/admin\/media-preview\/[0-9a-f-]{36}$/i.test(url.pathname) &&
            url.searchParams.has('expires') && url.searchParams.has('signature') ? url.href : null;
    } catch {
        return null;
    }
}

export function mountAdminChatReports({ container, getCurrentUser, workerBaseUrl, fetchImpl = globalThis.fetch }) {
    if (!container || typeof getCurrentUser !== 'function' || typeof workerBaseUrl !== 'string') {
        throw new TypeError('Chatmeldungen benötigen Container, Benutzer und Worker-Adresse.');
    }
    const lifetime = new AbortController();
    const list = container.querySelector('#chat-reports-list');
    const detail = container.querySelector('#chat-reports-detail');
    const contentList = container.querySelector('#content-reports-list');
    const contentDetail = container.querySelector('#content-reports-detail');
    const status = container.querySelector('#chat-reports-status-message');
    let active = true;
    let offsets = [0];
    let pageIndex = 0;
    let hasMore = false;
    let listRequest = 0;
    let selectedReport = null;
    let messageCursor = null;
    let messageRows = [];
    let detailRequest = 0;
    let contentOffset = 0;
    let contentHasMore = false;
    let contentRequest = 0;
    let selectedContentReport = null;

    function setStatus(message = '', type = '') {
        status.textContent = message;
        status.classList.remove('error', 'success');
        if (type) status.classList.add(type);
    }

    async function api(path, { method = 'GET', body, signal = lifetime.signal } = {}) {
        const user = getCurrentUser();
        if (!user?.uid || typeof user.getIdToken !== 'function') throw new Error('Die Admin-Sitzung ist nicht verfügbar.');
        const token = await user.getIdToken();
        const response = await fetchImpl(`${workerBaseUrl.replace(/\/$/, '')}${path}`, {
            method,
            headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
            ...(body ? { body: JSON.stringify(body) } : {}),
            signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Chatmeldungsanfrage fehlgeschlagen (HTTP ${response.status}).`);
        return data;
    }

    function renderList(items) {
        if (!items.length) {
            list.innerHTML = '<section class="admin-card admin-empty-state">Keine Chatmeldungen in diesem Status.</section>';
            return;
        }
        list.innerHTML = items.map(report => `
            <article class="admin-card chat-report-card">
                <div>
                    <h3>${escapeHtml(report.roomLabel || 'Chat')}</h3>
                    <p>Meldung ${escapeHtml(formatDate(report.createdAt))} · Melder-ID ${escapeHtml(report.reporterUid)}</p>
                    <p>${escapeHtml(report.reason || 'Kein Grund angegeben')}</p>
                </div>
                <button type="button" class="admin-secondary-button" data-report-open="${escapeHtml(report.id)}">Verlauf ansehen</button>
            </article>`).join('');
    }

    function renderContentList(items) {
        if (!items.length) {
            contentList.innerHTML = '<section class="admin-card admin-empty-state">Keine weiteren Inhaltsmeldungen in diesem Status.</section>';
            return;
        }
        contentList.innerHTML = items.map(report => `
            <article class="admin-card chat-report-card">
                <div>
                    <h3>${escapeHtml(report.targetLabel || 'Portal-Inhalt')}</h3>
                    <p>${escapeHtml(({ blog_post: 'Blogbeitrag', blog_comment: 'Blog-Kommentar', gallery_photo: 'Galerie-Medium' })[report.targetType] || 'Inhalt')} · ${escapeHtml(formatDate(report.createdAt))}</p>
                    <p>Gemeldet von ${escapeHtml(report.reporterUid)}${report.reason ? ` · ${escapeHtml(report.reason)}` : ''}</p>
                </div>
                <button type="button" class="admin-secondary-button" data-content-report-open="${escapeHtml(report.id)}">Inhalt prüfen</button>
            </article>`).join('');
    }

    async function loadList(offset = offsets[pageIndex]) {
        const requestId = ++listRequest;
        const query = new URLSearchParams({ limit: String(PAGE_SIZE + 1), offset: String(offset), status: container.querySelector('#chat-reports-status').value });
        list.innerHTML = '<section class="admin-card admin-empty-state">Chatmeldungen werden geladen …</section>';
        try {
            const result = await api(`/admin/chat-reports?${query}`);
            if (!active || requestId !== listRequest) return;
            const items = Array.isArray(result.items) ? result.items : [];
            hasMore = items.length > PAGE_SIZE;
            renderList(items.slice(0, PAGE_SIZE));
            container.querySelector('#chat-reports-previous').disabled = pageIndex === 0;
            container.querySelector('#chat-reports-next').disabled = !hasMore;
            container.querySelector('#chat-reports-page-label').textContent = `Seite ${pageIndex + 1}`;
        } catch (error) {
            if (active && requestId === listRequest && error.name !== 'AbortError') {
                list.innerHTML = `<section class="admin-card admin-status error">${escapeHtml(error.message)}</section>`;
                setStatus(error.message, 'error');
            }
        }
    }

    async function loadContentList(offset = contentOffset) {
        const requestId = ++contentRequest;
        const query = new URLSearchParams({
            limit: String(PAGE_SIZE + 1),
            offset: String(offset),
            status: container.querySelector('#chat-reports-status').value
        });
        contentList.innerHTML = '<section class="admin-card admin-empty-state">Inhaltsmeldungen werden geladen …</section>';
        try {
            const result = await api(`/admin/content-reports?${query}`);
            if (!active || requestId !== contentRequest) return;
            const items = Array.isArray(result.items) ? result.items : [];
            contentHasMore = items.length > PAGE_SIZE;
            renderContentList(items.slice(0, PAGE_SIZE));
            container.querySelector('#content-reports-previous').disabled = offset <= 0;
            container.querySelector('#content-reports-next').disabled = !contentHasMore;
            container.querySelector('#content-reports-page-label').textContent = `Seite ${Math.floor(offset / PAGE_SIZE) + 1}`;
            contentOffset = offset;
        } catch (error) {
            if (active && requestId === contentRequest && error.name !== 'AbortError') {
                contentList.innerHTML = `<section class="admin-card admin-status error">${escapeHtml(error.message)}</section>`;
            }
        }
    }

    function renderContentDetail(report) {
        const snapshot = report.snapshot || {};
        const content = snapshot.content || snapshot.caption || '';
        const metadata = [
            snapshot.title ? `<p><strong>Beitrag:</strong> ${escapeHtml(snapshot.title)}</p>` : '',
            snapshot.author ? `<p><strong>Autor:</strong> ${escapeHtml(snapshot.author)}</p>` : '',
            snapshot.uploaderName ? `<p><strong>Uploader:</strong> ${escapeHtml(snapshot.uploaderName)}</p>` : '',
            snapshot.eventName ? `<p><strong>Album/Veranstaltung:</strong> ${escapeHtml(snapshot.eventName)}</p>` : '',
            snapshot.mediaName ? `<p><strong>Datei:</strong> ${escapeHtml(snapshot.mediaName)}</p>` : '',
            content ? `<div class="chat-report-message-content">${escapeHtml(content)}</div>` : ''
        ].filter(Boolean).join('');
        contentDetail.classList.remove('hidden');
        contentDetail.innerHTML = `
            <div class="chat-report-detail-header">
                <div><p class="admin-eyebrow">${report.status === 'reviewed' ? 'Geprüft' : 'Offen'} · ${escapeHtml(({ blog_post: 'Blogbeitrag', blog_comment: 'Blog-Kommentar', gallery_photo: 'Galerie-Medium' })[report.targetType] || 'Inhalt')}</p>
                    <h3>${escapeHtml(report.targetLabel || 'Gemeldeter Inhalt')}</h3>
                    <p class="settings-hint">Gemeldet von ${escapeHtml(report.reporterUid)} · ${escapeHtml(formatDate(report.createdAt))}</p>
                    <p>${escapeHtml(report.reason || 'Kein Grund angegeben')}</p>${metadata}</div>
                <div class="admin-form-actions">
                    ${report.status === 'open' ? '<button type="button" class="admin-primary-button" data-content-report-review>Als geprüft markieren</button>' : ''}
                    ${report.status === 'reviewed' ? '<button type="button" class="admin-secondary-button" data-content-report-delete>Meldung löschen</button>' : ''}
                    <button type="button" class="admin-secondary-button" data-content-report-close>Schließen</button>
                </div>
            </div>`;
    }

    async function openContentReport(reportId) {
        selectedContentReport = { id: reportId };
        contentDetail.classList.remove('hidden');
        contentDetail.textContent = 'Gemeldeter Inhalt wird geladen …';
        try {
            const result = await api(`/admin/content-reports/${encodeURIComponent(reportId)}`);
            if (!active || selectedContentReport?.id !== reportId) return;
            selectedContentReport = result.report;
            renderContentDetail(result.report);
        } catch (error) {
            if (active) contentDetail.textContent = error.message;
        }
    }

    async function handleContentListClick(event) {
        const button = event.target.closest('[data-content-report-open]');
        if (button) await openContentReport(button.dataset.contentReportOpen);
    }

    async function handleContentDetailClick(event) {
        if (event.target.closest('[data-content-report-close]')) {
            selectedContentReport = null;
            contentDetail.classList.add('hidden');
            return;
        }
        if (event.target.closest('[data-content-report-review]') && selectedContentReport?.status === 'open') {
            try {
                const result = await api(`/admin/content-reports/${encodeURIComponent(selectedContentReport.id)}/review`, { method: 'POST', body: {} });
                selectedContentReport = result.report;
                renderContentDetail(result.report);
                await loadContentList(contentOffset);
                setStatus('Inhaltsmeldung wurde als geprüft markiert.', 'success');
            } catch (error) {
                if (active) setStatus(error.message, 'error');
            }
            return;
        }
        if (event.target.closest('[data-content-report-delete]') && selectedContentReport?.status === 'reviewed') {
            if (!window.confirm('Diese geprüfte Inhaltsmeldung endgültig löschen? Der gemeldete Portal-Inhalt wird dadurch nicht gelöscht.')) return;
            try {
                await api(`/admin/content-reports/${encodeURIComponent(selectedContentReport.id)}`, { method: 'DELETE' });
                selectedContentReport = null;
                contentDetail.classList.add('hidden');
                contentDetail.replaceChildren();
                await loadContentList(contentOffset);
                setStatus('Inhaltsmeldung gelöscht; der Audit-Eintrag bleibt erhalten.', 'success');
            } catch (error) {
                if (active) setStatus(error.message, 'error');
            }
        }
    }

    function appendAttachment(target, attachment) {
        const card = document.createElement('div');
        card.className = 'chat-report-attachment';
        const label = document.createElement('strong');
        label.textContent = attachment.filename || 'Chat-Anhang';
        card.append(label);
        const previewUrl = safePreviewUrl(attachment.previewUrl, workerBaseUrl);
        if (attachment.unavailable || !previewUrl) {
            const unavailable = document.createElement('small');
            unavailable.textContent = 'Datei ist nicht mehr verfügbar oder nicht in der Medienablage registriert.';
            card.append(unavailable);
        } else if (attachment.mimeType?.startsWith('image/')) {
            const image = document.createElement('img');
            image.src = previewUrl;
            image.alt = attachment.filename || 'Gemeldetes Chatbild';
            image.loading = 'lazy';
            card.append(image);
        } else if (attachment.mimeType?.startsWith('video/')) {
            const video = document.createElement('video');
            video.controls = true;
            video.preload = 'metadata';
            video.src = previewUrl;
            card.append(video);
        } else if (attachment.mimeType === 'application/pdf') {
            const frame = document.createElement('iframe');
            frame.title = `PDF: ${attachment.filename || 'Chatdatei'}`;
            frame.setAttribute('sandbox', '');
            frame.src = previewUrl;
            card.append(frame);
        } else {
            const link = document.createElement('a');
            link.href = previewUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = 'Datei sicher öffnen oder herunterladen';
            card.append(link);
        }
        target.append(card);
    }

    function renderMessages() {
        const messages = detail.querySelector('.chat-report-messages');
        if (!messages) return;
        messages.replaceChildren();
        if (!messageRows.length) {
            const empty = document.createElement('p');
            empty.className = 'admin-empty-state';
            empty.textContent = 'In diesem Chatverlauf sind keine Nachrichten vorhanden.';
            messages.append(empty);
        }
        messageRows.forEach(message => {
            const article = document.createElement('article');
            article.className = 'chat-report-message';
            const heading = document.createElement('h4');
            heading.textContent = message.senderName || message.senderEmail || message.senderUid || 'Unbekannt';
            const time = document.createElement('time');
            time.textContent = formatDate(message.createdAt);
            article.append(heading, time);
            if (message.text) {
                const text = document.createElement('p');
                text.textContent = message.text;
                article.append(text);
            }
            if (message.attachments?.length) {
                const attachments = document.createElement('div');
                attachments.className = 'chat-report-attachments';
                message.attachments.forEach(attachment => appendAttachment(attachments, attachment));
                article.append(attachments);
            }
            const deleteButton = document.createElement('button');
            deleteButton.type = 'button';
            deleteButton.className = 'admin-secondary-button';
            deleteButton.dataset.reportMessageDelete = message.id;
            deleteButton.textContent = 'Nachricht löschen';
            article.append(deleteButton);
            messages.append(article);
        });
        const olderButton = detail.querySelector('#chat-reports-older');
        if (olderButton) olderButton.disabled = !messageCursor;
    }

    function renderDetail(report) {
        detail.classList.remove('hidden');
        detail.innerHTML = `
            <div class="chat-report-detail-header">
                <div><p class="admin-eyebrow">${report.status === 'reviewed' ? 'Geprüft' : 'Offen'}</p>
                    <h3>${escapeHtml(report.roomLabel || 'Chat')}</h3>
                    <p class="settings-hint">Gemeldet von ${escapeHtml(report.reporterUid)} · ${escapeHtml(formatDate(report.createdAt))}</p>
                    <p>${escapeHtml(report.reason || 'Kein Grund angegeben')}</p></div>
                <div class="admin-form-actions">
                    ${report.status === 'open' ? '<button type="button" class="admin-primary-button" data-report-review>Als geprüft markieren</button>' : ''}
                    ${report.status === 'reviewed' ? '<button type="button" class="admin-secondary-button" data-report-delete>Meldung löschen</button>' : ''}
                    <button type="button" class="admin-secondary-button" data-report-close>Schließen</button>
                </div>
            </div>
            <div id="chat-reports-messages" class="chat-report-messages" aria-live="polite"></div>
            <button id="chat-reports-older" type="button" class="admin-secondary-button" ${messageCursor ? '' : 'disabled'}>Ältere Nachrichten laden</button>`;
        renderMessages();
    }

    async function loadMessages(cursor = null) {
        if (!selectedReport) return;
        const requestId = ++detailRequest;
        const query = new URLSearchParams({ limit: '50' });
        if (cursor) query.set('cursor', JSON.stringify(cursor));
        const messages = detail.querySelector('.chat-report-messages');
        if (!cursor && messages) messages.textContent = 'Nachrichten und Anhänge werden geladen …';
        try {
            const result = await api(`/admin/chat-reports/${encodeURIComponent(selectedReport.id)}?${query}`);
            if (!active || requestId !== detailRequest || selectedReport?.id !== result.report?.id) return;
            selectedReport = result.report;
            const currentRows = Array.isArray(result.messages) ? result.messages : [];
            messageRows = cursor ? [...currentRows.reverse(), ...messageRows] : currentRows.reverse();
            messageCursor = result.nextCursor ? JSON.parse(result.nextCursor) : null;
            renderDetail(selectedReport);
        } catch (error) {
            if (active && error.name !== 'AbortError') setStatus(error.message, 'error');
        }
    }

    async function openReport(reportId) {
        selectedReport = { id: reportId };
        messageRows = [];
        messageCursor = null;
        detail.classList.remove('hidden');
        detail.innerHTML = '<p class="admin-empty-state">Chatverlauf wird geladen …</p>';
        await loadMessages();
    }

    async function handleListClick(event) {
        const button = event.target.closest('[data-report-open]');
        if (button) await openReport(button.dataset.reportOpen);
    }

    async function handleDetailClick(event) {
        if (event.target.closest('[data-report-close]')) {
            selectedReport = null;
            detail.classList.add('hidden');
            return;
        }
        if (event.target.closest('#chat-reports-older') && messageCursor) {
            await loadMessages(messageCursor);
            return;
        }
        const deleteMessageButton = event.target.closest('[data-report-message-delete]');
        if (deleteMessageButton && selectedReport) {
            const reportId = selectedReport.id;
            const messageId = deleteMessageButton.dataset.reportMessageDelete;
            const message = messageRows.find(row => row.id === messageId);
            if (!message || !window.confirm(`Nachricht von ${message.senderName || message.senderEmail || message.senderUid || 'Unbekannt'} vom ${formatDate(message.createdAt)} endgültig aus diesem Chat löschen?`)) return;
            deleteMessageButton.disabled = true;
            detailRequest += 1;
            try {
                await api(`/admin/chat-reports/${encodeURIComponent(reportId)}/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' });
                if (selectedReport?.id === reportId) {
                    messageRows = messageRows.filter(row => row.id !== messageId);
                    renderDetail(selectedReport);
                }
                setStatus('Chatnachricht gelöscht; die Moderationsaktion wurde protokolliert.', 'success');
            } catch (error) {
                if (active) {
                    deleteMessageButton.disabled = false;
                    setStatus(error.message, 'error');
                }
            }
            return;
        }
        if (event.target.closest('[data-report-delete]') && selectedReport?.status === 'reviewed') {
            if (!window.confirm('Diese geprüfte Chatmeldung endgültig löschen? Der Chatverlauf und seine Nachrichten werden dadurch nicht gelöscht. Der Audit-Eintrag bleibt erhalten.')) return;
            try {
                await api(`/admin/chat-reports/${encodeURIComponent(selectedReport.id)}`, { method: 'DELETE' });
                selectedReport = null;
                messageRows = [];
                detail.classList.add('hidden');
                detail.replaceChildren();
                await loadList();
                setStatus('Geprüfte Chatmeldung gelöscht; der Audit-Eintrag bleibt erhalten.', 'success');
            } catch (error) {
                if (active) setStatus(error.message, 'error');
            }
            return;
        }
        if (event.target.closest('[data-report-review]') && selectedReport) {
            try {
                const result = await api(`/admin/chat-reports/${encodeURIComponent(selectedReport.id)}/review`, { method: 'POST', body: {} });
                selectedReport = result.report;
                renderDetail(selectedReport);
                await loadList();
                setStatus('Meldung wurde als geprüft markiert.', 'success');
            } catch (error) {
                if (active) setStatus(error.message, 'error');
            }
        }
    }

    container.querySelector('#chat-reports-status').addEventListener('change', () => {
        offsets = [0];
        pageIndex = 0;
        selectedReport = null;
        selectedContentReport = null;
        contentOffset = 0;
        detail.classList.add('hidden');
        contentDetail.classList.add('hidden');
        void Promise.all([loadList(0), loadContentList(0)]);
    }, { signal: lifetime.signal });
    container.querySelector('#chat-reports-refresh').addEventListener('click', () => void Promise.all([loadList(), loadContentList()]), { signal: lifetime.signal });
    container.querySelector('#chat-reports-next').addEventListener('click', () => {
        if (!hasMore) return;
        offsets = offsets.slice(0, pageIndex + 1);
        offsets.push(offsets[pageIndex] + PAGE_SIZE);
        pageIndex += 1;
        void loadList(offsets[pageIndex]);
    }, { signal: lifetime.signal });
    container.querySelector('#chat-reports-previous').addEventListener('click', () => {
        if (pageIndex === 0) return;
        pageIndex -= 1;
        void loadList(offsets[pageIndex]);
    }, { signal: lifetime.signal });
    container.querySelector('#content-reports-next').addEventListener('click', () => {
        if (contentHasMore) void loadContentList(contentOffset + PAGE_SIZE);
    }, { signal: lifetime.signal });
    container.querySelector('#content-reports-previous').addEventListener('click', () => {
        if (contentOffset > 0) void loadContentList(Math.max(0, contentOffset - PAGE_SIZE));
    }, { signal: lifetime.signal });
    list.addEventListener('click', event => { void handleListClick(event); }, { signal: lifetime.signal });
    detail.addEventListener('click', event => { void handleDetailClick(event); }, { signal: lifetime.signal });
    contentList.addEventListener('click', event => { void handleContentListClick(event); }, { signal: lifetime.signal });
    contentDetail.addEventListener('click', event => { void handleContentDetailClick(event); }, { signal: lifetime.signal });

    void Promise.all([loadList(0), loadContentList(0)]);
    return {
        destroy() {
            if (!active) return;
            active = false;
            lifetime.abort();
            selectedReport = null;
            messageRows = [];
            selectedContentReport = null;
            detail.replaceChildren();
            contentDetail.replaceChildren();
        },
        refresh() { return loadList(offsets[pageIndex]); }
    };
}