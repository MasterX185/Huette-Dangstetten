import './media-management.css';
import { createMediaCacheManager } from '../shared/media/media-cache-manager.js';

const PAGE_SIZE = 25;

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

function formatBytes(bytes) {
    if (!Number.isFinite(Number(bytes)) || Number(bytes) < 0) return 'Unbekannt';
    return new Intl.NumberFormat('de-DE', { style: 'unit', unit: 'byte', unitDisplay: 'narrow', maximumFractionDigits: 1 })
        .format(Number(bytes));
}

function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Unbekannt' : new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function displaySource(source) {
    return ({ profile: 'Profil', blog: 'Blog', chat: 'Chat', album: 'Galerie', event: 'Veranstaltung', video: 'Video', achievement: 'Auszeichnung', voucher: 'Gutschein', static: 'Sonstiges' })[source] || source || 'Unbekannt';
}

function displayProvider(provider) {
    return ({ b2: 'Backblaze B2', neon: 'Neon Storage (Bestand)', github: 'GitHub (Altbestand)' })[provider] || 'Unbekannter Speicher';
}

function displayReference(reference) {
    const parts = String(reference.documentPath || '').split('/');
    if (parts[0] === 'chats' && parts.length >= 4) {
        return `Privater Chat · ${parts[1]} · ${parts[2] === 'messages' ? 'Nachricht' : 'Umfrage'} ${parts[3]}`;
    }
    if (parts[0] === 'users' && parts.length === 2) return `Profil · ${parts[1]}`;
    if (parts[0] === 'galleryPhotos' && parts.length === 2) return `Galerie · ${parts[1]}`;
    return `${displaySource(parts[0])} · ${parts.at(-1) || 'Referenz'}`;
}

function buildFilterQuery(form) {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
    for (const [key, value] of new FormData(form).entries()) {
        if (String(value).trim()) params.set(key, String(value).trim());
    }
    return params;
}

function safePreviewUrl(value, workerBaseUrl) {
    try {
        const url = new URL(value);
        const base = new URL(workerBaseUrl);
        if (url.origin !== base.origin || !/^\/admin\/media-preview\/[0-9a-f-]{36}$/i.test(url.pathname) ||
            !url.searchParams.has('expires') || !url.searchParams.has('signature')) return null;
        return url.href;
    } catch {
        return null;
    }
}

export function mountAdminMediaManagement({ container, getCurrentUser, workerBaseUrl, fetchImpl = globalThis.fetch }) {
    if (!container || typeof getCurrentUser !== 'function' || typeof workerBaseUrl !== 'string') {
        throw new TypeError('Admin-Medienverwaltung benötigt Container, Benutzer und Worker-Adresse.');
    }
    const lifetime = new AbortController();
    const filterForm = container.querySelector('#media-management-filters');
    const list = container.querySelector('#media-management-list');
    const stats = container.querySelector('#media-management-stats');
    const status = container.querySelector('#media-management-status');
    const details = container.querySelector('#media-management-details');
    const previewDialog = container.querySelector('#media-management-preview');
    const previewContent = container.querySelector('#media-management-preview-content');
    const b2SyncButton = container.querySelector('#media-management-sync-b2');
    const mediaCacheManager = createMediaCacheManager({ getCurrentUser });
    let active = true;
    let cursorStack = [null];
    let pageIndex = 0;
    let nextCursor = null;
    let requestId = 0;
    let selectedMediaId = '';
    let b2ContinuationToken = null;
    let mediaListIsEmpty = false;

    function setStatus(message = '', type = '') {
        status.textContent = message;
        status.classList.remove('error', 'success');
        if (type) status.classList.add(type);
    }

    async function api(path, { method = 'GET', body } = {}) {
        const user = getCurrentUser();
        if (!user?.uid || typeof user.getIdToken !== 'function') throw new Error('Die Admin-Sitzung ist nicht verfügbar.');
        const token = await user.getIdToken();
        const response = await fetchImpl(`${workerBaseUrl.replace(/\/$/, '')}${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${token}`,
                ...(body ? { 'Content-Type': 'application/json' } : {})
            },
            ...(body ? { body: JSON.stringify(body) } : {}),
            signal: lifetime.signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Medienanfrage fehlgeschlagen (HTTP ${response.status}).`);
        return data;
    }

    function renderStats(data) {
        const sourceList = Array.isArray(data.sourceCounts) && data.sourceCounts.length
            ? data.sourceCounts.map(item => `<li><span>${escapeHtml(displaySource(item.source))}</span><strong>${Number(item.count) || 0}</strong></li>`).join('')
            : '<li><span>Noch keine Quellen</span><strong>0</strong></li>';
        stats.innerHTML = `
            <article class="admin-card media-stat-card"><span>Dateien</span><strong>${Number(data.totalCount) || 0}</strong><small>${escapeHtml(formatBytes(data.totalBytes))} Speicherbedarf</small></article>
            <article class="admin-card media-stat-card"><span>Typen</span><strong>${Number(data.imageCount) || 0} Bilder</strong><small>${Number(data.videoCount) || 0} Videos · ${Number(data.otherCount) || 0} weitere</small></article>
            <article class="admin-card media-stat-card"><span>Löschaufträge</span><strong>${Number(data.pendingDeletionCount) || 0} ausstehend</strong><small>${Number(data.failedDeletionCount) || 0} mit fehlgeschlagenem Versuch</small></article>
            <article class="admin-card media-stat-card"><span>Ohne bekannte Referenz</span><strong>${Number(data.orphanCount) || 0}</strong><small>Nur aus dem registrierten Referenzindex</small></article>
            <article class="admin-card media-stat-card media-source-summary"><span>Dateien pro Quelle</span><ul>${sourceList}</ul></article>`;
    }

    function renderList(items) {
        if (!items.length) {
            list.innerHTML = '<section class="admin-card admin-empty-state">Keine registrierten Dateien passen zu diesen Filtern. Wenn du Backblaze-Dateien erwartest, nutze oben „Backblaze-Bestand prüfen“.</section>';
            return;
        }
        list.innerHTML = items.map(media => `
            <article class="admin-card media-file-card">
                <div class="media-file-type" aria-hidden="true">${media.mimeType?.startsWith('image/') ? 'Bild' : media.mimeType?.startsWith('video/') ? 'Video' : 'Datei'}</div>
                <div class="media-file-main">
                    <h3>${escapeHtml(media.originalFilename)}</h3>
                    <p>${escapeHtml(media.mimeType)} · ${escapeHtml(formatBytes(media.fileSize))}</p>
                    <div class="media-file-meta">
                        <span>${escapeHtml(displaySource(media.category))}</span>
                        <span>${escapeHtml(displayProvider(media.storageProvider))}</span>
                        <span>${media.uploadDateKnown === false ? 'Indexiert' : 'Hochgeladen'} ${escapeHtml(formatDate(media.createdAt))}</span>
                        <span>${Number(media.referenceCount) || 0} Referenz(en)</span>
                        ${media.ownerUid ? `<span>Uploader ${escapeHtml(media.ownerUid)}</span>` : ''}
                        ${media.deletedAt ? `<span class="media-deleted-badge">${media.deletionStatus === 'pending' ? `Löschung ausstehend · ${Number(media.deletionAttempts) || 0} Versuch(e)` : 'Als gelöscht markiert'}</span>` : ''}
                    </div>
                </div>
                <div class="media-file-actions">
                    <button type="button" class="admin-secondary-button" data-media-action="preview" data-media-id="${escapeHtml(media.id)}" ${media.deletedAt ? 'disabled' : ''}>Vorschau</button>
                    <button type="button" class="admin-secondary-button" data-media-action="details" data-media-id="${escapeHtml(media.id)}">Details</button>
                    <button type="button" class="admin-danger-button" data-media-action="delete" data-media-id="${escapeHtml(media.id)}" ${media.deletedAt ? 'disabled' : ''}>Löschen</button>
                    ${media.deletionStatus === 'pending' ? `<button type="button" class="admin-secondary-button" data-media-action="retry" data-media-id="${escapeHtml(media.id)}">Löschung erneut versuchen</button>` : ''}
                </div>
            </article>`).join('');
    }

    async function loadStats() {
        try {
            const result = await api('/admin/media/stats');
            if (!active) return false;
            renderStats(result);
            return true;
        } catch (error) {
            if (active && error.name !== 'AbortError') stats.innerHTML = `<p class="admin-status error">${escapeHtml(error.message)}</p>`;
            return false;
        }
    }

    async function loadPage(cursor = null) {
        const thisRequest = ++requestId;
        const params = buildFilterQuery(filterForm);
        if (cursor) params.set('cursor', JSON.stringify(cursor));
        list.innerHTML = '<section class="admin-card admin-empty-state">Dateien werden geladen …</section>';
        setStatus('');
        try {
            const result = await api(`/admin/media?${params}`);
            if (!active || thisRequest !== requestId) return false;
            const items = Array.isArray(result.items) ? result.items : [];
            mediaListIsEmpty = items.length === 0;
            renderList(items);
            nextCursor = result.nextCursor || null;
            container.querySelector('#media-management-next').disabled = !nextCursor;
            container.querySelector('#media-management-previous').disabled = pageIndex === 0;
            container.querySelector('#media-management-page-label').textContent = `Seite ${pageIndex + 1}`;
            return true;
        } catch (error) {
            if (active && error.name !== 'AbortError' && thisRequest === requestId) {
                list.innerHTML = `<section class="admin-card admin-status error">${escapeHtml(error.message)}</section>`;
                setStatus(error.message, 'error');
            }
            return false;
        }
    }

    async function syncBackblazeInventory() {
        if (!b2SyncButton || b2SyncButton.disabled) return;
        b2SyncButton.disabled = true;
        setStatus('Backblaze-Bestand wird sicher eingelesen …');
        try {
            const result = await api('/admin/media/sync-b2', {
                method: 'POST',
                body: { continuationToken: b2ContinuationToken }
            });
            if (!active) return;
            b2ContinuationToken = result.nextContinuationToken || null;
            b2SyncButton.textContent = b2ContinuationToken ? 'Weitere B2-Dateien einlesen' : 'Backblaze-Bestand prüfen';
            const scanned = Number(result.scannedCount) || 0;
            const discovered = Number(result.discoveredCount) || 0;
            const skipped = Number(result.skippedCount) || 0;
            const registered = Number(result.registeredCount) || 0;
            const message = scanned === 0
                ? 'Backblaze hat keine Objekte zurückgegeben. Prüfe B2_BUCKET_NAME sowie ListBucket-Zugriff des Worker-Schlüssels.'
                : `${registered} neue B2-Datei(en) erfasst; ${discovered} unterstützte Objekte aus ${scanned} gescannten Dateien erkannt.${skipped ? ` ${skipped} nicht unterstützte oder nicht zuordenbare Objekte übersprungen.` : ''}${discovered > 0 && registered === 0 ? ' Die erkannten Dateien waren bereits registriert oder konnten wegen eines vorhandenen Medienpfads nicht erneut aufgenommen werden.' : ''}`;
            const [statsLoaded, pageLoaded] = await Promise.all([loadStats(), loadPage(cursorStack[pageIndex])]);
            if (active && statsLoaded && pageLoaded) setStatus(message, scanned === 0 ? 'error' : 'success');
        } catch (error) {
            if (active && error.name !== 'AbortError') setStatus(`Backblaze-Inventar konnte nicht geladen werden: ${error.message}`, 'error');
        } finally {
            if (active) b2SyncButton.disabled = false;
        }
    }

    async function loadDetails(mediaId) {
        selectedMediaId = mediaId;
        details.classList.remove('hidden');
        details.innerHTML = '<p class="admin-empty-state">Metadaten und Referenzen werden geladen …</p>';
        try {
            const result = await api(`/admin/media/${encodeURIComponent(mediaId)}`);
            if (!active || selectedMediaId !== mediaId) return;
            const media = result.media;
            const references = Array.isArray(result.references) ? result.references : [];
            const referenceMarkup = references.length
                ? references.map(reference => `
                    <li>
                        <div><strong>${escapeHtml(displayReference(reference))}</strong>
                            ${reference.uploaderUid ? `<small>Uploader ${escapeHtml(reference.uploaderUid)}</small>` : ''}
                            ${reference.eventName ? `<small>${escapeHtml(reference.eventName)}</small>` : ''}
                            <small>${escapeHtml(reference.documentPath)}</small>
                        </div>
                        <button type="button" class="admin-secondary-button" data-media-action="remove-reference" data-media-id="${escapeHtml(mediaId)}" data-document-path="${escapeHtml(reference.documentPath)}">Diesen Bezug lösen</button>
                    </li>`).join('')
                : '<li>Keine Referenzen im Index gefunden.</li>';
            details.innerHTML = `
                <div class="admin-card-heading"><div><p class="admin-eyebrow">Datei-Metadaten</p><h3>${escapeHtml(media.originalFilename)}</h3></div><button type="button" class="admin-secondary-button" data-media-action="close-details">Schließen</button></div>
                <dl class="media-detail-grid">
                    <div><dt>MIME-Typ</dt><dd>${escapeHtml(media.mimeType)}</dd></div>
                    <div><dt>Größe</dt><dd>${escapeHtml(formatBytes(media.fileSize))}</dd></div>
                    <div><dt>${media.uploadDateKnown === false ? 'Im Portal erfasst' : 'Hochgeladen'}</dt><dd>${escapeHtml(formatDate(media.createdAt))}</dd></div>
                    <div><dt>Uploader</dt><dd>${escapeHtml(media.ownerUid || 'Unbekannt')}</dd></div>
                    <div><dt>Quelle</dt><dd>${escapeHtml(displaySource(media.category))}</dd></div>
                    <div><dt>Speicheranbieter</dt><dd>${escapeHtml(displayProvider(media.storageProvider))}</dd></div>
                    <div><dt>Status</dt><dd>${media.deletionStatus === 'pending' ? `Löschung ausstehend (${Number(media.deletionAttempts) || 0} Versuch(e))` : media.deletedAt ? 'Als gelöscht markiert' : 'Aktiv'}</dd></div>
                    <div><dt>Referenzen</dt><dd>${Number(media.referenceCount) || 0}</dd></div>
                </dl>
                <h4>Verknüpfungen</h4><ul class="media-reference-list">${referenceMarkup}</ul>`;
        } catch (error) {
            if (active && selectedMediaId === mediaId && error.name !== 'AbortError') details.innerHTML = `<p class="admin-status error">${escapeHtml(error.message)}</p>`;
        }
    }

    async function openPreview(mediaId) {
        try {
            const { url } = await api(`/admin/media/${encodeURIComponent(mediaId)}/preview`);
            const previewUrl = safePreviewUrl(url, workerBaseUrl);
            if (!previewUrl) throw new Error('Der Worker hat keine gültige Vorschau-Adresse zurückgegeben.');
            const mediaCard = list.querySelector(`[data-media-id="${CSS.escape(mediaId)}"]`)?.closest('.media-file-card');
            const mimeType = mediaCard?.querySelector('.media-file-main > p')?.textContent.split(' · ')[0] || '';
            const heading = document.createElement('h3');
            heading.textContent = mediaCard?.querySelector('h3')?.textContent || 'Medienvorschau';
            previewContent.replaceChildren(heading);
            if (mimeType.startsWith('image/')) {
                const image = document.createElement('img');
                image.src = previewUrl;
                image.alt = heading.textContent;
                image.loading = 'eager';
                previewContent.append(image);
            } else if (mimeType.startsWith('video/')) {
                const video = document.createElement('video');
                video.controls = true;
                video.preload = 'metadata';
                video.src = previewUrl;
                previewContent.append(video);
            } else if (mimeType === 'application/pdf') {
                const frame = document.createElement('iframe');
                frame.title = `PDF-Vorschau: ${heading.textContent}`;
                frame.setAttribute('sandbox', '');
                frame.src = previewUrl;
                previewContent.append(frame);
            } else {
                const link = document.createElement('a');
                link.href = previewUrl;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = 'Datei sicher öffnen oder herunterladen';
                previewContent.append(link);
            }
            if (typeof previewDialog.showModal === 'function') previewDialog.showModal();
            else previewDialog.setAttribute('open', '');
        } catch (error) {
            if (active && error.name !== 'AbortError') setStatus(error.message, 'error');
        }
    }

    async function removeReference(mediaId, documentPath) {
        if (!window.confirm(`Nur den Bezug „${displayReference({ documentPath })}“ entfernen? Die Datei selbst bleibt bestehen, solange sie noch referenziert wird.`)) return;
        try {
            const result = await api(`/admin/media/${encodeURIComponent(mediaId)}/references/remove`, {
                method: 'POST', body: { documentPath }
            });
            setStatus(`Bezug entfernt. Verbleibende Verweise: ${result.remainingReferences}.`, 'success');
            await Promise.all([loadDetails(mediaId), loadStats(), loadPage(cursorStack[pageIndex])]);
        } catch (error) {
            if (active && error.name !== 'AbortError') setStatus(error.message, 'error');
        }
    }

    async function deleteMedia(mediaId) {
        try {
            const { media, references } = await api(`/admin/media/${encodeURIComponent(mediaId)}`);
            const referenceCount = Number(media.referenceCount) || 0;
            const referenceSummary = references.slice(0, 8).map(displayReference).join('\n• ');
            const detail = referenceCount
                ? `\n\n${referenceCount} bekannte Referenz(en):\n• ${referenceSummary}${referenceCount > references.length ? '\n• … weitere Referenzen' : ''}\n\nDie bestätigte globale Löschung löst alle diese Verweise und entfernt anschließend die physische Datei.`
                : '\n\nEs sind keine Referenzen im registrierten Index bekannt. Die physische Datei wird entfernt.';
            if (!window.confirm(`„${media.originalFilename}“ (${formatBytes(media.fileSize)}, Quelle ${displaySource(media.category)}) wirklich vollständig löschen?${detail}`)) return;
            const reason = window.prompt('Optionaler Grund für das Audit-Protokoll:', '') ?? '';
            const result = await api(`/admin/media/${encodeURIComponent(mediaId)}`, {
                method: 'DELETE', body: { confirmGlobal: true, reason }
            });
            await mediaCacheManager.invalidate(media.canonicalPath);
            setStatus(`Datei physisch gelöscht. Entfernte Referenzen: ${Number(result.referencesRemoved) || 0}.`, 'success');
            details.classList.add('hidden');
            await Promise.all([loadStats(), loadPage(cursorStack[pageIndex])]);
        } catch (error) {
            if (active && error.name !== 'AbortError') setStatus(error.message, 'error');
        }
    }

    async function retryDeletion(mediaId) {
        try {
            const result = await api(`/admin/media/${encodeURIComponent(mediaId)}/retry`, { method: 'POST', body: {} });
            setStatus(result.physicalDeleted ? 'Die physische Löschung wurde abgeschlossen.' : 'Löschauftrag wurde verarbeitet.', 'success');
            await Promise.all([loadStats(), loadPage(cursorStack[pageIndex])]);
        } catch (error) {
            if (active && error.name !== 'AbortError') setStatus(error.message, 'error');
        }
    }

    function resetPaging() {
        cursorStack = [null];
        pageIndex = 0;
        nextCursor = null;
        void loadPage(null);
    }

    function handleAction(event) {
        const button = event.target.closest('[data-media-action]');
        if (!button) return;
        const { mediaAction, mediaId, documentPath } = button.dataset;
        if (mediaAction === 'preview') void openPreview(mediaId);
        else if (mediaAction === 'details') void loadDetails(mediaId);
        else if (mediaAction === 'delete') void deleteMedia(mediaId);
        else if (mediaAction === 'remove-reference') void removeReference(mediaId, documentPath);
        else if (mediaAction === 'retry') void retryDeletion(mediaId);
        else if (mediaAction === 'close-details') details.classList.add('hidden');
    }

    filterForm.addEventListener('submit', event => {
        event.preventDefault();
        details.classList.add('hidden');
        resetPaging();
    }, { signal: lifetime.signal });
    container.querySelector('#media-management-reset').addEventListener('click', () => {
        filterForm.reset();
        details.classList.add('hidden');
        resetPaging();
    }, { signal: lifetime.signal });
    container.querySelector('#media-management-refresh').addEventListener('click', () => {
        void Promise.all([loadStats(), loadPage(cursorStack[pageIndex])]);
    }, { signal: lifetime.signal });
    b2SyncButton?.addEventListener('click', () => void syncBackblazeInventory(), { signal: lifetime.signal });
    container.querySelector('#media-management-next').addEventListener('click', () => {
        if (!nextCursor) return;
        cursorStack = cursorStack.slice(0, pageIndex + 1);
        cursorStack.push(JSON.parse(nextCursor));
        pageIndex += 1;
        void loadPage(cursorStack[pageIndex]);
    }, { signal: lifetime.signal });
    container.querySelector('#media-management-previous').addEventListener('click', () => {
        if (pageIndex < 1) return;
        pageIndex -= 1;
        void loadPage(cursorStack[pageIndex]);
    }, { signal: lifetime.signal });
    list.addEventListener('click', handleAction, { signal: lifetime.signal });
    details.addEventListener('click', handleAction, { signal: lifetime.signal });
    previewDialog.addEventListener('close', () => previewContent.replaceChildren(), { signal: lifetime.signal });

    void Promise.all([loadStats(), loadPage(null)]).then(([, pageLoaded]) => {
        if (active && pageLoaded && mediaListIsEmpty) void syncBackblazeInventory();
    });
    return {
        destroy() {
            if (!active) return;
            active = false;
            lifetime.abort();
            if (previewDialog.open) previewDialog.close();
            previewContent.replaceChildren();
            details.replaceChildren();
        },
        refresh() {
            return Promise.all([loadStats(), loadPage(cursorStack[pageIndex])]);
        }
    };
}