import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
    getAuth,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
    getFirestore,
    addDoc,
    collection,
    deleteField,
    deleteDoc,
    doc,
    getDoc,
    getDocs,
    onSnapshot,
    query,
    serverTimestamp,
    setDoc,
    updateDoc,
    where,
    writeBatch
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyCLhOlcwKeqtdNNF_HrFA0xavgOgZjHMPw",
    authDomain: "huette-dangstetten-3a737.firebaseapp.com",
    databaseURL: "https://huette-dangstetten-3a737-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "huette-dangstetten-3a737",
    storageBucket: "huette-dangstetten-3a737.firebasestorage.app",
    appId: "1:700971650309:web:0793b2667578bc8eea7b6c"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const availableDesigns = [
    'forest', 'slate', 'terracotta', 'dashboard', 'pixel', 'nordic',
    'terminal', 'newspaper', 'blueprint', 'botanical', 'sunset',
    'monochrome', 'postcard', 'copper', 'minimal', 'liquid', 'frosted',
    'material3', 'brutalist', 'bauhaus', 'aurora', 'zen', 'retro',
    'highcontrast', 'compact', 'cyberpunk', 'clay', 'swiss',
    'sketchbook', 'gallery'
];

let currentUser;
let currentUserData;
let isAdmin = false;
let users = [];
let guestAccounts = [];
let invitations = [];
let drinks = [];
let flatRates = [];
let ledgerEntries = [];
let tasks = [];
let taskCompletions = new Map();
let taskCompletionUnsubscribers = new Map();
let shoppingItems = [];
let shoppingBudgetCents = 0;
let editingShoppingItemId = '';
let selectedUserId = '';
let selectedEventId = '';
let selectedCatalogue = 'drinks';
let editingDrinkId = '';
let editingFlatRateId = '';
let editingTaskId = '';
let excludedFlatRateDrinkIds = new Set();
const bookingCart = new Map();
let competenceModeActive = false;

function byId(id) {
    return document.getElementById(id);
}

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
}

function formatEuro(cents) {
    return (Number(cents || 0) / 100).toLocaleString('de-DE', {
        style: 'currency',
        currency: 'EUR'
    });
}

function parseEuroCents(value) {
    const amount = Number(String(value ?? '').trim().replace(',', '.'));
    return Number.isFinite(amount) ? Math.round(amount * 100) : NaN;
}

function setStatus(id, message, type = 'info') {
    const element = byId(id);
    if (!element) return;
    element.textContent = message;
    element.dataset.type = type;
    element.classList.toggle('visible', Boolean(message));
}

function userDisplayName(user) {
    return user?.name?.trim() || user?.displayName?.trim() || user?.email || 'Nutzer';
}

function bookingAvatarMarkup(user) {
    const initial = escapeHtml(userDisplayName(user).slice(0, 1).toLocaleUpperCase('de'));
    const photoUrl = typeof user?.photoURL === 'string' && /^https:\/\//i.test(user.photoURL)
        ? user.photoURL
        : '';
    return `<span class="booking-avatar-initial" aria-hidden="true">${initial}</span>${photoUrl
        ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
        : ''}`;
}

function bindBookingAvatarFallbacks(container) {
    container.querySelectorAll('.booking-user-avatar img').forEach(image => {
        image.addEventListener('error', () => image.remove(), { once: true });
    });
}

function renderSelectedBookingUser() {
    const user = getBookingUser(selectedUserId);
    const nameElement = byId('booking-selected-user-name');
    const avatarElement = byId('booking-selected-user-avatar');
    if (nameElement) {
        nameElement.textContent = user
            ? `${userDisplayName(user)}${user.isCashGuest ? ' · Gastkonto' : ''}`
            : '';
    }
    if (!avatarElement) return;
    avatarElement.setAttribute('aria-label', user ? `Profilbild von ${userDisplayName(user)}` : 'Profilbild');
    avatarElement.innerHTML = user ? bookingAvatarMarkup(user) : '';
    bindBookingAvatarFallbacks(avatarElement);
}

function currentUserName() {
    return userDisplayName({
        ...currentUserData,
        email: currentUserData?.email || currentUser?.email,
        displayName: currentUser?.displayName
    });
}

function getBookingUsers() {
    return [...users, ...guestAccounts.filter(guest => !guest.linkingTo)];
}

function getBookingUser(userId) {
    return getBookingUsers().find(user => user.id === userId);
}

function getInvitationName(invitation) {
    return invitation?.subject || invitation?.eventName || invitation?.name || 'Hüttenfest';
}

function toDate(value) {
    if (!value) return null;
    if (typeof value.toDate === 'function') {
        const date = value.toDate();
        return Number.isNaN(date.getTime()) ? null : date;
    }
    if (typeof value === 'object' && typeof value.seconds === 'number') {
        const date = new Date(value.seconds * 1000);
        return Number.isNaN(date.getTime()) ? null : date;
    }
    const text = String(value).trim();
    const germanDate = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[,\s]+(\d{1,2}):(\d{2}))?/);
    if (germanDate) {
        const [, day, month, year, hour = '0', minute = '0'] = germanDate;
        const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
        return Number.isNaN(date.getTime()) ? null : date;
    }
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
}

function getInvitationDate(invitation) {
    return toDate(invitation?.datetime || invitation?.date || invitation?.eventDate);
}

function dateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function applyDesignAndTheme() {
    const design = availableDesigns.includes(currentUserData?.design)
        ? currentUserData.design
        : 'forest';
    document.documentElement.dataset.design = design;

    const savedTheme = localStorage.getItem('huettenportal-theme');
    const isDark = savedTheme === 'dark' ||
        (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
}

function hideLoadingScreen() {
    const screen = byId('loading-screen');
    if (!screen) return;
    screen.classList.add('fade-out');
    window.setTimeout(() => screen.classList.add('hidden'), 280);
}

function showAccessDenied(message) {
    document.body.innerHTML = `
        <main class="access-denied">
            <h1>Verwaltung nicht verfügbar</h1>
            <p>${escapeHtml(message)}</p>
            <a class="back-to-home-link" href="index.html">Zurück zur App</a>
        </main>
    `;
    document.documentElement.classList.remove('admin-checking');
}

function setActivePanel(panelName) {
    document.querySelectorAll('[data-panel-tab]').forEach(button => {
        button.classList.toggle('active', button.dataset.panelTab === panelName);
    });
    document.querySelectorAll('.admin-panel-view').forEach(panel => {
        panel.classList.toggle('hidden', panel.id !== `admin-view-${panelName}`);
    });
}

function configurePanels() {
    const cashTab = document.querySelector('[data-panel-tab="cash"]');
    const shoppingTab = document.querySelector('[data-panel-tab="shopping"]');
    if (!isAdmin) {
        cashTab?.classList.add('hidden');
        shoppingTab?.classList.add('hidden');
        setActivePanel('tasks');
        byId('admin-panel-title').textContent = 'Hütten-Aufgaben';
    } else {
        const requestedView = new URLSearchParams(window.location.search).get('view');
        setActivePanel(['tasks', 'shopping'].includes(requestedView) ? requestedView : 'cash');
    }

    document.querySelectorAll('[data-panel-tab]').forEach(button => {
        button.addEventListener('click', () => setActivePanel(button.dataset.panelTab));
    });
}

function updateCashFullscreenButton() {
    const button = byId('cash-fullscreen-button');
    const cashView = byId('admin-view-cash');
    if (!button || !cashView) return;
    const isFullscreen = document.fullscreenElement === cashView;
    button.textContent = isFullscreen ? 'Vollbild beenden' : 'Vollbild';
    button.setAttribute('aria-pressed', String(isFullscreen));
    button.disabled = typeof cashView.requestFullscreen !== 'function';
    button.title = button.disabled ? 'Vollbild wird von diesem Browser nicht unterstützt.' : '';
}

function updateCompetenceModeButton() {
    const button = byId('cash-competence-mode-button');
    const cashView = byId('admin-view-cash');
    if (!button || !cashView) return;
    button.textContent = competenceModeActive ? 'Kompetenzmodus beenden' : 'Kompetenzmodus';
    button.setAttribute('aria-pressed', String(competenceModeActive));
    button.disabled = !competenceModeActive && typeof cashView.requestFullscreen !== 'function';
    button.title = button.disabled
        ? 'Der Kompetenzmodus benötigt Vollbild-Unterstützung in diesem Browser.'
        : competenceModeActive
            ? 'Zum normalen Admin-Panel zurückkehren'
            : 'Einfache Kassenansicht im Vollbild öffnen';
}

function handleCashFullscreenChange() {
    const cashView = byId('admin-view-cash');
    if (competenceModeActive && document.fullscreenElement !== cashView) {
        competenceModeActive = false;
        cashView?.classList.remove('competence-mode');
    }
    updateCashFullscreenButton();
    updateCompetenceModeButton();
}

async function toggleCashFullscreen() {
    const cashView = byId('admin-view-cash');
    try {
        if (document.fullscreenElement === cashView) {
            await document.exitFullscreen();
        } else if (cashView?.requestFullscreen) {
            await cashView.requestFullscreen();
        } else {
            throw new Error('Vollbild wird von diesem Browser nicht unterstützt.');
        }
    } catch (error) {
        console.error('Kasse konnte nicht im Vollbild geöffnet werden:', error);
        setStatus('cash-status', `Vollbild konnte nicht geändert werden: ${error.message}`, 'error');
    }
}

async function toggleCompetenceMode() {
    const cashView = byId('admin-view-cash');
    if (!cashView) return;

    if (competenceModeActive) {
        competenceModeActive = false;
        cashView.classList.remove('competence-mode');
        updateCompetenceModeButton();
        if (document.fullscreenElement === cashView) {
            try {
                await document.exitFullscreen();
            } catch (error) {
                console.error('Kompetenzmodus konnte nicht beendet werden:', error);
                setStatus('cash-status', `Vollbild konnte nicht beendet werden: ${error.message}`, 'error');
            }
        }
        return;
    }

    if (typeof cashView.requestFullscreen !== 'function') {
        setStatus('cash-status', 'Der Kompetenzmodus benötigt Vollbild-Unterstützung in diesem Browser.', 'error');
        return;
    }

    setActivePanel('cash');
    competenceModeActive = true;
    cashView.classList.add('competence-mode');
    updateCompetenceModeButton();
    try {
        if (document.fullscreenElement !== cashView) {
            await cashView.requestFullscreen();
        }
    } catch (error) {
        competenceModeActive = false;
        cashView.classList.remove('competence-mode');
        updateCompetenceModeButton();
        console.error('Kompetenzmodus konnte nicht geöffnet werden:', error);
        setStatus('cash-status', `Kompetenzmodus konnte nicht geöffnet werden: ${error.message}`, 'error');
    }
}

function setupSubscriptions() {
    if (isAdmin) {
        onSnapshot(collection(db, 'users'), snapshot => {
            users = snapshot.docs.map(userDoc => ({ id: userDoc.id, ...userDoc.data() }));
            users.sort((first, second) => userDisplayName(first).localeCompare(userDisplayName(second), 'de'));
            renderUserChoices();
            renderCashGuests();
            renderTaskAssignees();
            renderTasks();
        }, error => setStatus('tasks-status', `Nutzer konnten nicht geladen werden: ${error.message}`, 'error'));

        onSnapshot(collection(db, 'cashGuests'), snapshot => {
            guestAccounts = snapshot.docs.map(guestDoc => ({ id: guestDoc.id, isCashGuest: true, ...guestDoc.data() }));
            guestAccounts.sort((first, second) => userDisplayName(first).localeCompare(userDisplayName(second), 'de'));
            if (selectedUserId && !getBookingUser(selectedUserId)) {
                selectedUserId = '';
                bookingCart.clear();
                showNamesStep();
            }
            renderCashGuests();
            renderUserChoices();
            renderBookingViews();
        }, error => setStatus('cash-status', `Gastkonten konnten nicht geladen werden: ${error.message}`, 'error'));

        onSnapshot(collection(db, 'invitations'), snapshot => {
            invitations = snapshot.docs.map(invitationDoc => ({ id: invitationDoc.id, ...invitationDoc.data() }));
            renderInvitationOptions();
            renderBookingViews();
        }, error => setStatus('cash-status', `Hüttenfeste konnten nicht geladen werden: ${error.message}`, 'error'));

        onSnapshot(collection(db, 'drinks'), snapshot => {
            drinks = snapshot.docs.map(drinkDoc => ({ id: drinkDoc.id, ...drinkDoc.data() }));
            renderBookingViews();
            renderFlatRateDrinkOptions();
            renderCatalogueManagement();
        }, error => setStatus('cash-status', `Getränke konnten nicht geladen werden: ${error.message}`, 'error'));

        onSnapshot(collection(db, 'flatRates'), snapshot => {
            flatRates = snapshot.docs.map(rateDoc => ({ id: rateDoc.id, ...rateDoc.data() }));
            renderBookingViews();
            renderFlatRateDrinkOptions();
            renderCatalogueManagement();
        }, error => setStatus('cash-status', `Flatrates konnten nicht geladen werden: ${error.message}`, 'error'));

        onSnapshot(collection(db, 'drinkEntries'), snapshot => {
            ledgerEntries = snapshot.docs.map(entryDoc => ({ id: entryDoc.id, ...entryDoc.data() }));
            renderBookingViews();
            renderCashGuests();
        }, error => setStatus('cash-status', `Buchungen konnten nicht geladen werden: ${error.message}`, 'error'));

        onSnapshot(collection(db, 'amazonShoppingItems'), snapshot => {
            shoppingItems = snapshot.docs.map(itemDoc => ({ id: itemDoc.id, ...itemDoc.data() }));
            renderShoppingItems();
        }, error => setStatus('shopping-status', `Einkaufsliste konnte nicht geladen werden: ${error.message}`, 'error'));

        onSnapshot(doc(db, 'adminPanelConfig', 'shoppingBudget'), snapshot => {
            shoppingBudgetCents = snapshot.exists() ? Number(snapshot.data().budgetCents) || 0 : 0;
            byId('shopping-budget-input').value = (shoppingBudgetCents / 100).toFixed(2);
            renderShoppingItems();
        }, error => setStatus('shopping-status', `Budget konnte nicht geladen werden: ${error.message}`, 'error'));
    }

    const taskQuery = isAdmin
        ? collection(db, 'hutTasks')
        : query(collection(db, 'hutTasks'), where('assignedUserIds', 'array-contains', currentUser.uid));
    onSnapshot(taskQuery, snapshot => {
        tasks = snapshot.docs.map(taskDoc => ({ id: taskDoc.id, ...taskDoc.data() }));
        tasks.sort((first, second) => {
            const firstDate = first.dueDate || '9999-12-31';
            const secondDate = second.dueDate || '9999-12-31';
            return firstDate.localeCompare(secondDate) || (first.title || '').localeCompare(second.title || '', 'de');
        });
        syncTaskCompletionSubscriptions();
        renderTasks();
    }, error => setStatus('tasks-status', `Aufgaben konnten nicht geladen werden: ${error.message}`, 'error'));
}

function setupEventHandlers() {
    byId('cash-fullscreen-button').addEventListener('click', toggleCashFullscreen);
    byId('cash-competence-mode-button').addEventListener('click', toggleCompetenceMode);
    document.addEventListener('fullscreenchange', handleCashFullscreenChange);
    updateCashFullscreenButton();
    updateCompetenceModeButton();

    byId('booking-event-select').addEventListener('change', event => {
        selectedEventId = event.target.value;
        bookingCart.clear();
        renderBookingViews();
    });
    byId('cash-guest-form').addEventListener('submit', createCashGuest);
    byId('cash-guest-list').addEventListener('click', handleCashGuestAction);
    byId('booking-user-search').addEventListener('input', renderUserChoices);
    byId('booking-names-step-button').addEventListener('click', showNamesStep);
    byId('booking-products-step-button').addEventListener('click', () => {
        if (selectedUserId) showProductsStep();
    });
    byId('booking-change-user-button').addEventListener('click', showNamesStep);
    byId('booking-charge-mode').addEventListener('change', () => {
        renderProductGrid();
        setStatus('cash-status', '');
    });
    byId('booking-product-grid').addEventListener('click', event => {
        const button = event.target.closest('[data-add-drink]');
        if (button) addToCart('drink', button.dataset.addDrink);
    });
    byId('booking-flat-rate-grid').addEventListener('click', event => {
        const button = event.target.closest('[data-add-flat-rate]');
        if (button) addToCart('flatRate', button.dataset.addFlatRate);
    });
    document.querySelectorAll('[data-catalogue]').forEach(button => {
        button.addEventListener('click', () => {
            selectedCatalogue = button.dataset.catalogue;
            document.querySelectorAll('[data-catalogue]').forEach(tab =>
                tab.classList.toggle('active', tab === button)
            );
            byId('booking-product-grid').classList.toggle('hidden', selectedCatalogue !== 'drinks');
            byId('booking-flat-rate-grid').classList.toggle('hidden', selectedCatalogue !== 'flatRates');
        });
    });
    byId('booking-favorites').addEventListener('click', event => {
        const button = event.target.closest('[data-favorite-kind]');
        if (button) addToCart(button.dataset.favoriteKind, button.dataset.favoriteId);
    });
    byId('booking-cart-list').addEventListener('click', event => {
        const button = event.target.closest('[data-cart-action]');
        if (!button) return;
        changeCartQuantity(button.dataset.cartKey, button.dataset.cartAction === 'add' ? 1 : -1);
    });
    byId('confirm-booking-button').addEventListener('click', confirmBooking);
    byId('booking-day-filter').addEventListener('change', renderDayLedger);
    byId('booking-day-ledger').addEventListener('click', event => {
        const button = event.target.closest('[data-void-entry]');
        if (button) voidLedgerEntry(button.dataset.voidEntry);
    });

    byId('drink-form').addEventListener('submit', saveDrink);
    byId('cancel-drink-edit-button').addEventListener('click', resetDrinkForm);
    byId('flat-rate-form').addEventListener('submit', saveFlatRate);
    byId('cancel-flat-rate-edit-button').addEventListener('click', resetFlatRateForm);
    byId('flat-rate-drink-options').addEventListener('change', event => {
        const checkbox = event.target.closest('[data-flat-rate-drink]');
        if (!checkbox) return;
        if (checkbox.checked) excludedFlatRateDrinkIds.delete(checkbox.value);
        else excludedFlatRateDrinkIds.add(checkbox.value);
    });
    byId('drink-catalogue-list').addEventListener('click', handleCatalogueAction);
    byId('flat-rate-catalogue-list').addEventListener('click', handleCatalogueAction);

    byId('task-form').addEventListener('submit', saveTask);
    byId('cancel-task-edit-button').addEventListener('click', resetTaskForm);
    byId('task-list').addEventListener('click', handleTaskAction);
    byId('task-assignee-options').addEventListener('change', event => {
        const checkbox = event.target.closest('[data-task-assignee]');
        if (!checkbox) return;
        checkbox.closest('.task-assignee-option')?.classList.toggle('selected', checkbox.checked);
    });

    byId('shopping-budget-form').addEventListener('submit', saveShoppingBudget);
    byId('shopping-item-form').addEventListener('submit', saveShoppingItem);
    byId('cancel-shopping-item-edit-button').addEventListener('click', resetShoppingItemForm);
    byId('shopping-item-list').addEventListener('click', handleShoppingAction);
}

function renderInvitationOptions() {
    const select = byId('booking-event-select');
    const previousValue = selectedEventId || select.value;
    const sortedInvitations = invitations.slice().sort((first, second) => {
        const firstDate = getInvitationDate(first)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const secondDate = getInvitationDate(second)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return firstDate - secondDate;
    });
    select.innerHTML = `<option value="">${sortedInvitations.length ? 'Hüttenfest auswählen' : 'Noch keine Einladungen vorhanden'}</option>` +
        sortedInvitations.map(invitation => {
            const date = getInvitationDate(invitation);
            const dateLabel = date ? ` · ${date.toLocaleDateString('de-DE')}` : '';
            return `<option value="${escapeHtml(invitation.id)}">${escapeHtml(getInvitationName(invitation) + dateLabel)}</option>`;
        }).join('');

    selectedEventId = sortedInvitations.some(invitation => invitation.id === previousValue)
        ? previousValue
        : sortedInvitations[0]?.id || '';
    select.value = selectedEventId;
}

function renderUserChoices() {
    const list = byId('booking-user-list');
    if (!list) return;
    const searchTerm = byId('booking-user-search').value.trim().toLocaleLowerCase('de');
    const matchingUsers = getBookingUsers().filter(user =>
        userDisplayName(user).toLocaleLowerCase('de').includes(searchTerm) ||
        String(user.email || '').toLocaleLowerCase('de').includes(searchTerm)
    );
    list.innerHTML = matchingUsers.length
        ? matchingUsers.map(user => `
            <button type="button" class="booking-user-button ${selectedUserId === user.id ? 'selected' : ''}" data-select-user="${escapeHtml(user.id)}">
                <span class="booking-user-avatar" role="img" aria-label="Profilbild von ${escapeHtml(userDisplayName(user))}">${bookingAvatarMarkup(user)}</span>
                <span><strong>${escapeHtml(userDisplayName(user))}</strong><small>${user.isCashGuest ? 'Gast · ohne Konto' : escapeHtml(user.email || '')}</small></span>
                <span class="booking-user-arrow" aria-hidden="true">→</span>
            </button>
        `).join('')
        : '<p class="admin-empty-state">Keine passenden Personen gefunden.</p>';
    bindBookingAvatarFallbacks(list);
    renderSelectedBookingUser();

    list.onclick = event => {
        const button = event.target.closest('[data-select-user]');
        if (!button) return;
        selectedUserId = button.dataset.selectUser;
        bookingCart.clear();
        byId('booking-products-step-button').disabled = false;
        renderUserChoices();
        renderBookingViews();
        showProductsStep();
    };
}

function renderCashGuests() {
    const list = byId('cash-guest-list');
    if (!list) return;
    list.innerHTML = guestAccounts.length
        ? guestAccounts.map(guest => {
            const purchaseCount = ledgerEntries.filter(entry => entry.userId === guest.id).length;
            const linkedUser = users.find(user => user.id === guest.linkingTo);
            const targetOptions = users.map(user => `
                <option value="${escapeHtml(user.id)}" ${guest.linkingTo === user.id ? 'selected' : ''}>
                    ${escapeHtml(userDisplayName(user))}
                </option>
            `).join('');
            const missingTargetOption = guest.linkingTo && !linkedUser
                ? `<option value="${escapeHtml(guest.linkingTo)}" selected>Verknüpftes Konto nicht gefunden</option>`
                : '';
            return `
                <article class="cash-guest-row" data-guest-row="${escapeHtml(guest.id)}">
                    <div class="cash-guest-summary">
                        <strong>${escapeHtml(userDisplayName(guest))}</strong>
                        <small>${purchaseCount} ${purchaseCount === 1 ? 'Buchung' : 'Buchungen'}${guest.linkingTo ? ' · Übertragung begonnen' : ' · ohne Portal-Konto'}</small>
                    </div>
                    <div class="cash-guest-link-controls">
                        <label class="admin-field">
                            <span>Richtiges Konto</span>
                            <select data-guest-target aria-label="Richtiges Konto für ${escapeHtml(userDisplayName(guest))}" ${guest.linkingTo ? 'disabled' : ''}>
                                <option value="" ${guest.linkingTo ? '' : 'selected'}>Konto auswählen</option>
                                ${targetOptions}
                                ${missingTargetOption}
                            </select>
                        </label>
                        <button type="button" class="admin-secondary-button" data-link-guest="${escapeHtml(guest.id)}">
                            ${guest.linkingTo ? 'Übertragung fortsetzen' : 'Verknüpfen & Käufe übertragen'}
                        </button>
                    </div>
                </article>
            `;
        }).join('')
        : '<p class="admin-empty-state">Noch keine Gastkonten angelegt.</p>';
}

async function createCashGuest(event) {
    event.preventDefault();
    const name = byId('cash-guest-name-input').value.trim();
    if (!isAdmin || !name || name.length > 120) {
        setStatus('cash-status', 'Gib einen gültigen Namen mit höchstens 120 Zeichen ein.', 'error');
        return;
    }

    try {
        const guestRef = doc(db, 'cashGuests', `guest_${crypto.randomUUID()}`);
        await setDoc(guestRef, {
            name,
            createdAt: serverTimestamp(),
            createdBy: currentUser.uid,
            createdByName: currentUserName()
        });
        byId('cash-guest-form').reset();
        setStatus('cash-status', `Gastkonto für „${name}“ wurde angelegt.`, 'success');
    } catch (error) {
        console.error('Gastkonto konnte nicht angelegt werden:', error);
        setStatus('cash-status', `Gastkonto konnte nicht angelegt werden: ${error.message}`, 'error');
    }
}

async function linkCashGuest(guest, targetUserId) {
    if (!isAdmin || !guest) return;
    const targetUser = users.find(user => user.id === targetUserId);
    if (!targetUser) {
        setStatus('cash-status', 'Wähle ein vorhandenes echtes Nutzerkonto aus.', 'error');
        return;
    }
    if (typeof targetUser.name !== 'string' || !targetUser.name.trim()) {
        setStatus('cash-status', 'Das ausgewählte Konto hat keinen gültigen Namen. Bitte korrigiere zuerst das Nutzerprofil.', 'error');
        return;
    }
    const targetUserName = targetUser.name;
    if (guest.linkingTo && guest.linkingTo !== targetUser.id) {
        setStatus('cash-status', 'Die Übertragung wurde bereits für ein anderes Konto begonnen und kann nur dort fortgesetzt werden.', 'error');
        return;
    }

    let transferStarted = Boolean(guest.linkingTo);
    try {
        const guestRef = doc(db, 'cashGuests', guest.id);
        const existingEntries = await getDocs(query(collection(db, 'drinkEntries'), where('userId', '==', guest.id)));
        const confirmation = guest.linkingTo
            ? `Die Übertragung für „${userDisplayName(guest)}“ an „${userDisplayName(targetUser)}“ fortsetzen? Noch ${existingEntries.size} Buchungen werden übertragen.`
            : `Alle ${existingEntries.size} Käufe von „${userDisplayName(guest)}“ an „${userDisplayName(targetUser)}“ übertragen und danach das Gastkonto löschen?`;
        if (!window.confirm(confirmation)) return;

        if (!guest.linkingTo) {
            await updateDoc(guestRef, {
                linkingTo: targetUser.id,
                linkingAt: serverTimestamp(),
                linkingBy: currentUser.uid
            });
            transferStarted = true;
        }

        const entries = await getDocs(query(collection(db, 'drinkEntries'), where('userId', '==', guest.id)));
        for (let offset = 0; offset < entries.docs.length; offset += 400) {
            const chunk = entries.docs.slice(offset, offset + 400);
            const batch = writeBatch(db);
            chunk.forEach(entry => batch.update(entry.ref, {
                userId: targetUser.id,
                userName: targetUserName
            }));
            await batch.commit();
            setStatus('cash-status', `${Math.min(offset + chunk.length, entries.size)} von ${entries.size} Buchungen übertragen …`);
        }

        const remainingEntries = await getDocs(query(collection(db, 'drinkEntries'), where('userId', '==', guest.id)));
        if (!remainingEntries.empty) {
            throw new Error(`${remainingEntries.size} Buchungen sind noch nicht übertragen. Das Gastkonto bleibt gesperrt; setze die Übertragung erneut fort.`);
        }

        const auditRef = doc(collection(db, 'beverageAuditLogs'));
        const finalBatch = writeBatch(db);
        finalBatch.set(auditRef, {
            type: 'ledger',
            itemId: guest.id,
            action: 'guestLinked',
            before: { userId: guest.id, userName: userDisplayName(guest) },
            after: { userId: targetUser.id, userName: targetUserName },
            recordedBy: currentUser.uid,
            recordedByName: currentUserName(),
            createdAt: serverTimestamp()
        });
        finalBatch.delete(guestRef);
        await finalBatch.commit();
        setStatus('cash-status', `Käufe wurden auf „${userDisplayName(targetUser)}“ übertragen. Das Gastkonto wurde gelöscht.`, 'success');
    } catch (error) {
        console.error('Gastkonto konnte nicht verknüpft werden:', error);
        const resumeNote = transferStarted
            ? ' Das Gastkonto bleibt gesperrt; wähle dasselbe Zielkonto und setze die Übertragung fort.'
            : '';
        setStatus('cash-status', `Verknüpfung fehlgeschlagen: ${error.message}.${resumeNote}`, 'error');
    }
}

async function handleCashGuestAction(event) {
    const button = event.target.closest('[data-link-guest]');
    if (!button) return;
    const guest = guestAccounts.find(account => account.id === button.dataset.linkGuest);
    const row = button.closest('[data-guest-row]');
    const targetUserId = guest?.linkingTo || row?.querySelector('[data-guest-target]')?.value;
    button.disabled = true;
    try {
        await linkCashGuest(guest, targetUserId);
    } finally {
        button.disabled = false;
    }
}

function showNamesStep() {
    byId('booking-names-step').classList.remove('hidden');
    byId('booking-products-step').classList.add('hidden');
    byId('booking-names-step-button').classList.add('active');
    byId('booking-products-step-button').classList.remove('active');
}

function showProductsStep() {
    if (!selectedUserId) return;
    byId('booking-names-step').classList.add('hidden');
    byId('booking-products-step').classList.remove('hidden');
    byId('booking-names-step-button').classList.remove('active');
    byId('booking-products-step-button').classList.add('active');
}

function selectedInvitation() {
    return invitations.find(invitation => invitation.id === selectedEventId);
}

function activeDrinks() {
    return drinks.filter(drink => drink.active !== false).sort((first, second) =>
        (first.name || '').localeCompare(second.name || '', 'de')
    );
}

function activeFlatRates() {
    return flatRates.filter(rate => rate.active !== false).sort((first, second) =>
        (first.name || '').localeCompare(second.name || '', 'de')
    );
}

function renderProductGrid() {
    const mode = byId('booking-charge-mode').value;
    byId('booking-product-grid').innerHTML = activeDrinks().length
        ? activeDrinks().map(drink => {
            const entitlement = findFlatRateEntitlement(drink.id);
            const unitPrice = formatEuro(drink.priceCents);
            const detail = mode === 'gift'
                ? 'Geschenk / gratis'
                : mode === 'flatRate'
                    ? (entitlement ? 'Kostenlos · Flatrate' : 'Keine passende Flatrate')
                    : entitlement ? 'Kostenlos · Flatrate' : unitPrice;
            const disabled = mode === 'flatRate' && !entitlement;
            return `
                <button type="button" class="booking-product-button" data-add-drink="${escapeHtml(drink.id)}" ${disabled ? 'disabled' : ''}>
                    <span class="booking-product-name">${escapeHtml(drink.name)}</span>
                    <span class="booking-product-price">${escapeHtml(detail)}</span>
                    <span class="booking-product-add" aria-hidden="true">+</span>
                </button>
            `;
        }).join('')
        : '<p class="admin-empty-state">Es sind noch keine aktiven Getränke angelegt.</p>';

    byId('booking-flat-rate-grid').innerHTML = activeFlatRates().length
        ? activeFlatRates().map(rate => `
            <button type="button" class="booking-product-button" data-add-flat-rate="${escapeHtml(rate.id)}">
                <span class="booking-product-name">${escapeHtml(rate.name)}</span>
                <span class="booking-product-price">${formatEuro(rate.priceCents)}</span>
                <span class="booking-product-add" aria-hidden="true">+</span>
            </button>
        `).join('')
        : '<p class="admin-empty-state">Es sind noch keine aktiven Flatrates angelegt.</p>';
}

function isVoided(entry) {
    return Boolean(entry?.voidedAt);
}

function findFlatRateEntitlement(drinkId) {
    if (!selectedUserId || !selectedEventId) return null;
    return ledgerEntries
        .filter(entry =>
            entry.recordType === 'flatRatePurchase' &&
            entry.userId === selectedUserId &&
            entry.invitationId === selectedEventId &&
            !isVoided(entry) &&
            Array.isArray(entry.coveredDrinkIds) &&
            entry.coveredDrinkIds.includes(drinkId)
        )
        .sort((first, second) => (toDate(second.createdAt)?.getTime() || 0) - (toDate(first.createdAt)?.getTime() || 0))[0] || null;
}

function addToCart(kind, id) {
    if (!selectedUserId) {
        setStatus('cash-status', 'Wähle zuerst eine Person aus.', 'error');
        showNamesStep();
        return;
    }
    if (!selectedEventId) {
        setStatus('cash-status', 'Wähle zuerst ein Hüttenfest aus.', 'error');
        return;
    }

    const mode = byId('booking-charge-mode').value;
    const product = kind === 'drink'
        ? drinks.find(drink => drink.id === id && drink.active !== false)
        : flatRates.find(rate => rate.id === id && rate.active !== false);
    if (!product) {
        setStatus('cash-status', 'Dieser Artikel ist nicht mehr aktiv. Lade die Seite neu und versuche es erneut.', 'error');
        return;
    }

    let issueType = '';
    let purchaseId = '';
    if (kind === 'drink') {
        const entitlement = findFlatRateEntitlement(id);
        issueType = mode === 'single' && entitlement ? 'flatRate' : mode;
        if (issueType === 'flatRate') {
            if (!entitlement) {
                setStatus('cash-status', 'Für dieses Getränk wurde bei dieser Person keine passende Flatrate gebucht.', 'error');
                return;
            }
            purchaseId = entitlement.id;
        }
    }

    const key = [kind, id, issueType, purchaseId].join(':');
    const totalQuantity = Array.from(bookingCart.values()).reduce((sum, line) => sum + line.quantity, 0);
    if (totalQuantity >= 450) {
        setStatus('cash-status', 'Eine einzelne Buchung kann höchstens 450 Artikel enthalten.', 'error');
        return;
    }
    const existing = bookingCart.get(key);
    bookingCart.set(key, {
        key,
        kind,
        id,
        issueType,
        purchaseId,
        quantity: (existing?.quantity || 0) + 1
    });
    setStatus('cash-status', '');
    renderCart();
}

function getCartLineDetails(line) {
    if (line.kind === 'flatRate') {
        const rate = flatRates.find(item => item.id === line.id);
        return {
            name: rate?.name || 'Flatrate nicht mehr verfügbar',
            priceCents: rate?.priceCents || 0,
            active: rate?.active !== false
        };
    }
    const drink = drinks.find(item => item.id === line.id);
    return {
        name: drink?.name || 'Getränk nicht mehr verfügbar',
        priceCents: line.issueType === 'single' ? drink?.priceCents || 0 : 0,
        active: drink?.active !== false
    };
}

function changeCartQuantity(key, delta) {
    const line = bookingCart.get(key);
    if (!line) return;
    line.quantity += delta;
    if (line.quantity <= 0) bookingCart.delete(key);
    else bookingCart.set(key, line);
    renderCart();
}

function renderCart() {
    const lines = Array.from(bookingCart.values());
    const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);
    const totalCents = lines.reduce((sum, line) =>
        sum + getCartLineDetails(line).priceCents * line.quantity, 0
    );
    byId('booking-cart-list').innerHTML = lines.length
        ? lines.map(line => {
            const details = getCartLineDetails(line);
            const typeLabel = line.kind === 'flatRate'
                ? 'Flatrate'
                : ({ single: 'Einzelkauf', flatRate: 'Flatrate', gift: 'Geschenk' }[line.issueType]);
            return `
                <div class="booking-cart-item ${details.active ? '' : 'unavailable'}">
                    <div class="booking-cart-item-details">
                        <strong>${escapeHtml(details.name)}</strong>
                        <small>${escapeHtml(typeLabel)} · ${formatEuro(details.priceCents)} pro Stück</small>
                    </div>
                    <div class="booking-cart-quantity">
                        <button type="button" data-cart-action="remove" data-cart-key="${escapeHtml(line.key)}" aria-label="Menge verringern">−</button>
                        <span>${line.quantity}</span>
                        <button type="button" data-cart-action="add" data-cart-key="${escapeHtml(line.key)}" aria-label="Menge erhöhen">+</button>
                    </div>
                </div>
            `;
        }).join('')
        : '<p class="admin-empty-state">Dein Warenkorb ist noch leer.</p>';
    byId('booking-cart-count').textContent = totalQuantity
        ? `${totalQuantity} ${totalQuantity === 1 ? 'Artikel' : 'Artikel'}`
        : 'Noch keine Artikel';
    byId('booking-cart-total').textContent = formatEuro(totalCents);
    byId('confirm-booking-button').disabled = !lines.length || !selectedEventId || !selectedUserId;
}

function renderFavorites() {
    const container = byId('booking-favorites');
    if (!selectedEventId) {
        container.innerHTML = '<p class="admin-empty-state">Wähle ein Hüttenfest aus.</p>';
        return;
    }
    const counts = new Map();
    ledgerEntries.filter(entry => entry.invitationId === selectedEventId && !isVoided(entry)).forEach(entry => {
        const key = entry.recordType === 'flatRatePurchase'
            ? `flatRate:${entry.flatRateId}`
            : `drink:${entry.drinkId}`;
        const current = counts.get(key) || {
            kind: entry.recordType === 'flatRatePurchase' ? 'flatRate' : 'drink',
            id: entry.recordType === 'flatRatePurchase' ? entry.flatRateId : entry.drinkId,
            name: entry.recordType === 'flatRatePurchase' ? entry.flatRateName : entry.drinkName,
            quantity: 0
        };
        current.quantity += 1;
        counts.set(key, current);
    });
    const favorites = Array.from(counts.values())
        .sort((first, second) => second.quantity - first.quantity || first.name.localeCompare(second.name, 'de'))
        .slice(0, 8);
    container.innerHTML = favorites.length
        ? favorites.map((favorite, index) => `
            <button type="button" class="booking-favorite-button" data-favorite-kind="${favorite.kind}" data-favorite-id="${escapeHtml(favorite.id)}">
                <span class="booking-favorite-rank">${index + 1}</span>
                <span><strong>${escapeHtml(favorite.name)}</strong><small>${favorite.quantity} ${favorite.quantity === 1 ? 'Buchung' : 'Buchungen'}</small></span>
                <span aria-hidden="true">+</span>
            </button>
        `).join('')
        : '<p class="admin-empty-state">Für dieses Fest gibt es noch keine Buchungen.</p>';
}

function renderDayFilter() {
    const select = byId('booking-day-filter');
    const previousValue = select.value;
    const dayValues = new Set();
    ledgerEntries.filter(entry => entry.invitationId === selectedEventId).forEach(entry => {
        const date = toDate(entry.createdAt);
        if (date) dayValues.add(dateKey(date));
    });
    const days = Array.from(dayValues).sort((first, second) => second.localeCompare(first));
    select.innerHTML = '<option value="">Alle Tage</option>' + days.map(day => {
        const [year, month, date] = day.split('-').map(Number);
        return `<option value="${day}">${new Date(year, month - 1, date).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</option>`;
    }).join('');
    select.value = days.includes(previousValue) ? previousValue : '';
}

function renderDayLedger() {
    const container = byId('booking-day-ledger');
    if (!selectedEventId) {
        container.innerHTML = '<p class="admin-empty-state">Wähle ein Hüttenfest aus, um Buchungen zu sehen.</p>';
        return;
    }
    const selectedDay = byId('booking-day-filter').value;
    const entries = ledgerEntries
        .filter(entry => entry.invitationId === selectedEventId)
        .filter(entry => !selectedDay || (toDate(entry.createdAt) && dateKey(toDate(entry.createdAt)) === selectedDay))
        .sort((first, second) => (toDate(second.createdAt)?.getTime() || 0) - (toDate(first.createdAt)?.getTime() || 0));
    if (!entries.length) {
        container.innerHTML = '<p class="admin-empty-state">Für diesen Zeitraum gibt es noch keine Buchungen.</p>';
        return;
    }

    const grouped = new Map();
    entries.forEach(entry => {
        const date = toDate(entry.createdAt);
        const key = date ? dateKey(date) : 'unknown';
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(entry);
    });
    container.innerHTML = Array.from(grouped.entries()).map(([day, dayEntries]) => {
        const dayLabel = day === 'unknown'
            ? 'Tag unbekannt'
            : (() => {
                const [year, month, date] = day.split('-').map(Number);
                return new Date(year, month - 1, date).toLocaleDateString('de-DE', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric'
                });
            })();
        return `
            <section class="booking-day-group">
                <h4>${escapeHtml(dayLabel)}</h4>
                <div class="booking-day-entries">
                    ${dayEntries.map(entry => {
                        const date = toDate(entry.createdAt);
                        const itemName = entry.recordType === 'flatRatePurchase'
                            ? entry.flatRateName
                            : entry.drinkName;
                        const detail = entry.recordType === 'flatRatePurchase'
                            ? 'Flatrate'
                            : ({ single: 'Einzelkauf', flatRate: 'Flatrate', gift: 'Geschenk' }[entry.issueType] || 'Getränk');
                        return `
                            <article class="booking-ledger-row ${isVoided(entry) ? 'voided' : ''}">
                                <span class="booking-ledger-time">${date ? date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '–'}</span>
                                <div class="booking-ledger-description">
                                    <strong>${escapeHtml(entry.userName || 'Nutzer')} · ${escapeHtml(itemName || 'Artikel')}</strong>
                                    <small>${escapeHtml(detail)}${isVoided(entry) ? ' · Storniert' : ''}</small>
                                </div>
                                <strong class="booking-ledger-price">${formatEuro(entry.chargedCents)}</strong>
                                ${!isVoided(entry) ? `<button type="button" class="admin-danger-button" data-void-entry="${escapeHtml(entry.id)}">Stornieren</button>` : ''}
                            </article>
                        `;
                    }).join('')}
                </div>
            </section>
        `;
    }).join('');
}

function renderBookingViews() {
    if (!isAdmin) return;
    renderProductGrid();
    renderCart();
    renderFavorites();
    renderDayFilter();
    renderDayLedger();
}

async function confirmBooking() {
    if (!isAdmin || !selectedUserId || !selectedEventId || !bookingCart.size) return;
    const invitation = selectedInvitation();
    const user = getBookingUser(selectedUserId);
    if (!invitation || !user) {
        setStatus('cash-status', 'Das ausgewählte Fest oder die Person ist nicht mehr verfügbar.', 'error');
        return;
    }

    const totalQuantity = Array.from(bookingCart.values()).reduce((sum, line) => sum + line.quantity, 0);
    if (totalQuantity > 450) {
        setStatus('cash-status', 'Eine einzelne Buchung kann höchstens 450 Artikel enthalten.', 'error');
        return;
    }
    const batch = writeBatch(db);
    const eventName = getInvitationName(invitation);
    const personName = userDisplayName(user);
    const recordedByName = currentUserName();
    const entriesCollection = collection(db, 'drinkEntries');

    for (const line of bookingCart.values()) {
        for (let index = 0; index < line.quantity; index += 1) {
            const entryRef = doc(entriesCollection);
            if (line.kind === 'flatRate') {
                const rate = flatRates.find(item => item.id === line.id && item.active !== false);
                if (!rate) {
                    setStatus('cash-status', 'Eine Flatrate im Warenkorb ist nicht mehr aktiv.', 'error');
                    return;
                }
                batch.set(entryRef, {
                    recordType: 'flatRatePurchase',
                    invitationId: selectedEventId,
                    eventName,
                    userId: user.id,
                    userName: personName,
                    flatRateId: rate.id,
                    flatRateName: rate.name,
                    flatRatePriceCents: rate.priceCents,
                    coveredDrinkIds: Array.isArray(rate.drinkIds) ? rate.drinkIds : [],
                    chargedCents: rate.priceCents,
                    createdAt: serverTimestamp(),
                    recordedBy: currentUser.uid,
                    recordedByName
                });
            } else {
                const drink = drinks.find(item => item.id === line.id && item.active !== false);
                if (!drink) {
                    setStatus('cash-status', 'Ein Getränk im Warenkorb ist nicht mehr aktiv.', 'error');
                    return;
                }
                batch.set(entryRef, {
                    recordType: 'drinkIssue',
                    invitationId: selectedEventId,
                    eventName,
                    userId: user.id,
                    userName: personName,
                    drinkId: drink.id,
                    drinkName: drink.name,
                    drinkPriceCents: drink.priceCents,
                    issueType: line.issueType,
                    flatRatePurchaseId: line.issueType === 'flatRate' ? line.purchaseId : null,
                    chargedCents: line.issueType === 'single' ? drink.priceCents : 0,
                    createdAt: serverTimestamp(),
                    recordedBy: currentUser.uid,
                    recordedByName
                });
            }
        }
    }

    byId('confirm-booking-button').disabled = true;
    try {
        await batch.commit();
        bookingCart.clear();
        renderCart();
        setStatus('cash-status', `${totalQuantity} ${totalQuantity === 1 ? 'Artikel wurde' : 'Artikel wurden'} gebucht.`, 'success');
    } catch (error) {
        console.error('Buchung fehlgeschlagen:', error);
        setStatus('cash-status', `Buchung fehlgeschlagen: ${error.message}`, 'error');
        renderCart();
    }
}

async function voidLedgerEntry(entryId) {
    const entry = ledgerEntries.find(item => item.id === entryId);
    if (!isAdmin || !entry || isVoided(entry)) return;
    if (entry.recordType === 'flatRatePurchase' && ledgerEntries.some(item =>
        item.recordType === 'drinkIssue' &&
        item.issueType === 'flatRate' &&
        item.flatRatePurchaseId === entry.id &&
        !isVoided(item)
    )) {
        setStatus('cash-status', 'Diese Flatrate hat noch erfasste Getränke. Storniere zuerst die zugehörigen Getränkeausgaben.', 'error');
        return;
    }
    if (!window.confirm(`Buchung von ${entry.userName || 'Nutzer'} über ${formatEuro(entry.chargedCents)} wirklich stornieren?`)) return;
    const batch = writeBatch(db);
    const auditRef = doc(collection(db, 'beverageAuditLogs'));
    const before = {
        recordType: entry.recordType,
        invitationId: entry.invitationId,
        eventName: entry.eventName,
        userId: entry.userId,
        userName: entry.userName,
        drinkId: entry.drinkId || null,
        drinkName: entry.drinkName || null,
        flatRateId: entry.flatRateId || null,
        flatRateName: entry.flatRateName || null,
        issueType: entry.issueType || null,
        chargedCents: entry.chargedCents
    };
    batch.update(doc(db, 'drinkEntries', entryId), {
        voidedAt: serverTimestamp(),
        voidedBy: currentUser.uid,
        voidedByName: currentUserName()
    });
    batch.set(auditRef, {
        type: 'ledger',
        itemId: entryId,
        action: 'voided',
        before,
        after: { voided: true },
        recordedBy: currentUser.uid,
        recordedByName: currentUserName(),
        createdAt: serverTimestamp()
    });
    try {
        await batch.commit();
        setStatus('cash-status', 'Buchung wurde storniert.', 'success');
    } catch (error) {
        console.error('Buchung konnte nicht storniert werden:', error);
        setStatus('cash-status', `Buchung konnte nicht storniert werden: ${error.message}`, 'error');
    }
}

function catalogueSnapshot(type, id, name, priceCents, active, drinkIds) {
    const snapshot = { name, priceCents, active };
    if (type === 'flatRate') snapshot.drinkIds = drinkIds;
    return snapshot;
}

function addCatalogueAudit(batch, type, itemId, action, before, after) {
    const auditRef = doc(collection(db, 'beverageAuditLogs'));
    batch.set(auditRef, {
        type,
        itemId,
        action,
        before: before || null,
        after: after || null,
        recordedBy: currentUser.uid,
        recordedByName: currentUserName(),
        createdAt: serverTimestamp()
    });
}

async function saveDrink(event) {
    event.preventDefault();
    const name = byId('drink-name-input').value.trim();
    const priceCents = parseEuroCents(byId('drink-price-input').value);
    if (!name || name.length > 100 || !Number.isInteger(priceCents) || priceCents <= 0) {
        setStatus('cash-status', 'Gib einen Namen und einen Preis größer als 0 € ein.', 'error');
        return;
    }
    const existing = drinks.find(drink => drink.id === editingDrinkId);
    const drinkRef = existing ? doc(db, 'drinks', existing.id) : doc(collection(db, 'drinks'));
    const after = catalogueSnapshot('drink', drinkRef.id, name, priceCents, existing?.active !== false);
    const batch = writeBatch(db);
    if (existing) {
        batch.update(drinkRef, { name, priceCents, updatedAt: serverTimestamp() });
        addCatalogueAudit(batch, 'drink', drinkRef.id, 'updated',
            catalogueSnapshot('drink', existing.id, existing.name, existing.priceCents, existing.active !== false),
            after);
    } else {
        batch.set(drinkRef, { name, priceCents, active: true, createdAt: serverTimestamp() });
        addCatalogueAudit(batch, 'drink', drinkRef.id, 'created', null,
            catalogueSnapshot('drink', drinkRef.id, name, priceCents, true));
    }
    try {
        await batch.commit();
        resetDrinkForm();
        setStatus('cash-status', existing ? 'Getränk wurde aktualisiert.' : 'Getränk wurde hinzugefügt.', 'success');
    } catch (error) {
        console.error('Getränk konnte nicht gespeichert werden:', error);
        setStatus('cash-status', `Getränk konnte nicht gespeichert werden: ${error.message}`, 'error');
    }
}

async function saveFlatRate(event) {
    event.preventDefault();
    const name = byId('flat-rate-name-input').value.trim();
    const priceCents = parseEuroCents(byId('flat-rate-price-input').value);
    const drinkIds = activeDrinks()
        .filter(drink => !excludedFlatRateDrinkIds.has(drink.id))
        .map(drink => drink.id);
    if (!name || name.length > 100 || !Number.isInteger(priceCents) || priceCents <= 0 || !drinkIds.length) {
        setStatus('cash-status', 'Gib Name und Preis ein und wähle mindestens ein enthaltenes Getränk.', 'error');
        return;
    }
    const existing = flatRates.find(rate => rate.id === editingFlatRateId);
    const rateRef = existing ? doc(db, 'flatRates', existing.id) : doc(collection(db, 'flatRates'));
    const after = catalogueSnapshot('flatRate', rateRef.id, name, priceCents, existing?.active !== false, drinkIds);
    const batch = writeBatch(db);
    if (existing) {
        batch.update(rateRef, { name, priceCents, drinkIds, updatedAt: serverTimestamp() });
        addCatalogueAudit(batch, 'flatRate', rateRef.id, 'updated',
            catalogueSnapshot('flatRate', existing.id, existing.name, existing.priceCents, existing.active !== false, existing.drinkIds || []),
            after);
    } else {
        batch.set(rateRef, { name, priceCents, active: true, drinkIds, createdAt: serverTimestamp() });
        addCatalogueAudit(batch, 'flatRate', rateRef.id, 'created', null,
            catalogueSnapshot('flatRate', rateRef.id, name, priceCents, true, drinkIds));
    }
    try {
        await batch.commit();
        resetFlatRateForm();
        setStatus('cash-status', existing ? 'Flatrate wurde aktualisiert.' : 'Flatrate wurde hinzugefügt.', 'success');
    } catch (error) {
        console.error('Flatrate konnte nicht gespeichert werden:', error);
        setStatus('cash-status', `Flatrate konnte nicht gespeichert werden: ${error.message}`, 'error');
    }
}

function renderFlatRateDrinkOptions() {
    const container = byId('flat-rate-drink-options');
    if (!container) return;
    const activeItems = activeDrinks();
    container.innerHTML = activeItems.length
        ? activeItems.map(drink => `
            <label class="flat-rate-drink-option">
                <input type="checkbox" data-flat-rate-drink value="${escapeHtml(drink.id)}" ${excludedFlatRateDrinkIds.has(drink.id) ? '' : 'checked'}>
                <span>${escapeHtml(drink.name)}</span>
            </label>
        `).join('')
        : '<p class="admin-empty-state">Lege zuerst ein aktives Getränk an.</p>';
}

function renderCatalogueManagement() {
    byId('drink-catalogue-list').innerHTML = drinks.length
        ? drinks.slice().sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de')).map(drink => `
            <div class="catalogue-list-row ${drink.active === false ? 'inactive' : ''}">
                <span><strong>${escapeHtml(drink.name)}</strong><small>${formatEuro(drink.priceCents)}${drink.active === false ? ' · archiviert' : ''}</small></span>
                <span class="catalogue-row-actions">
                    <button type="button" class="admin-secondary-button" data-catalogue-action="edit-drink" data-catalogue-id="${escapeHtml(drink.id)}">Bearbeiten</button>
                    <button type="button" class="admin-secondary-button" data-catalogue-action="toggle-drink" data-catalogue-id="${escapeHtml(drink.id)}">${drink.active === false ? 'Aktivieren' : 'Archivieren'}</button>
                    <button type="button" class="admin-danger-button" data-catalogue-action="delete-drink" data-catalogue-id="${escapeHtml(drink.id)}">Löschen</button>
                </span>
            </div>
        `).join('')
        : '<p class="admin-empty-state">Noch keine Getränke angelegt.</p>';
    byId('flat-rate-catalogue-list').innerHTML = flatRates.length
        ? flatRates.slice().sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de')).map(rate => `
            <div class="catalogue-list-row ${rate.active === false ? 'inactive' : ''}">
                <span><strong>${escapeHtml(rate.name)}</strong><small>${formatEuro(rate.priceCents)}${rate.active === false ? ' · archiviert' : ''}</small></span>
                <span class="catalogue-row-actions">
                    <button type="button" class="admin-secondary-button" data-catalogue-action="edit-rate" data-catalogue-id="${escapeHtml(rate.id)}">Bearbeiten</button>
                    <button type="button" class="admin-secondary-button" data-catalogue-action="toggle-rate" data-catalogue-id="${escapeHtml(rate.id)}">${rate.active === false ? 'Aktivieren' : 'Archivieren'}</button>
                    <button type="button" class="admin-danger-button" data-catalogue-action="delete-rate" data-catalogue-id="${escapeHtml(rate.id)}">Löschen</button>
                </span>
            </div>
        `).join('')
        : '<p class="admin-empty-state">Noch keine Flatrates angelegt.</p>';
}

function editDrink(drink) {
    editingDrinkId = drink.id;
    byId('drink-name-input').value = drink.name || '';
    byId('drink-price-input').value = (Number(drink.priceCents) / 100).toFixed(2);
    byId('drink-form-heading').textContent = 'Getränk bearbeiten';
    byId('save-drink-button').textContent = 'Änderungen speichern';
    byId('cancel-drink-edit-button').classList.remove('hidden');
    byId('drink-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetDrinkForm() {
    editingDrinkId = '';
    byId('drink-form').reset();
    byId('drink-form-heading').textContent = 'Getränk hinzufügen';
    byId('save-drink-button').textContent = 'Getränk speichern';
    byId('cancel-drink-edit-button').classList.add('hidden');
}

function editFlatRate(rate) {
    editingFlatRateId = rate.id;
    const included = new Set(rate.drinkIds || []);
    excludedFlatRateDrinkIds = new Set(activeDrinks().filter(drink => !included.has(drink.id)).map(drink => drink.id));
    byId('flat-rate-name-input').value = rate.name || '';
    byId('flat-rate-price-input').value = (Number(rate.priceCents) / 100).toFixed(2);
    byId('flat-rate-form-heading').textContent = 'Flatrate bearbeiten';
    byId('save-flat-rate-button').textContent = 'Änderungen speichern';
    byId('cancel-flat-rate-edit-button').classList.remove('hidden');
    renderFlatRateDrinkOptions();
    byId('flat-rate-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetFlatRateForm() {
    editingFlatRateId = '';
    excludedFlatRateDrinkIds = new Set();
    byId('flat-rate-form').reset();
    byId('flat-rate-form-heading').textContent = 'Flatrate hinzufügen';
    byId('save-flat-rate-button').textContent = 'Flatrate speichern';
    byId('cancel-flat-rate-edit-button').classList.add('hidden');
    renderFlatRateDrinkOptions();
}

async function handleCatalogueAction(event) {
    const button = event.target.closest('[data-catalogue-action]');
    if (!button) return;
    const id = button.dataset.catalogueId;
    const action = button.dataset.catalogueAction;
    const isDrink = action.includes('drink');
    const source = isDrink ? drinks : flatRates;
    const item = source.find(entry => entry.id === id);
    if (!item) return;

    if (action === 'edit-drink') return editDrink(item);
    if (action === 'edit-rate') return editFlatRate(item);

    const collectionName = isDrink ? 'drinks' : 'flatRates';
    const type = isDrink ? 'drink' : 'flatRate';
    if (action.startsWith('delete-')) {
        if (isDrink && flatRates.some(rate =>
            rate.active !== false && (rate.drinkIds || []).includes(item.id)
        )) {
            setStatus('cash-status', 'Dieses Getränk ist in einer aktiven Flatrate enthalten. Entferne es zuerst aus allen Flatrates.', 'error');
            return;
        }
        if (!window.confirm(`„${item.name}“ wirklich endgültig aus dem Katalog löschen?`)) return;
        const batch = writeBatch(db);
        batch.delete(doc(db, collectionName, item.id));
        addCatalogueAudit(batch, type, item.id, 'deleted',
            catalogueSnapshot(type, item.id, item.name, item.priceCents, item.active !== false, item.drinkIds || []),
            null);
        try {
            await batch.commit();
            setStatus('cash-status', `${item.name} wurde gelöscht.`, 'success');
        } catch (error) {
            console.error('Artikel konnte nicht gelöscht werden:', error);
            setStatus('cash-status', `Artikel konnte nicht gelöscht werden: ${error.message}`, 'error');
        }
        return;
    }
    const nextActive = item.active === false;
    if (isDrink && item.active !== false && flatRates.some(rate =>
        rate.active !== false && (rate.drinkIds || []).includes(item.id)
    )) {
        setStatus('cash-status', 'Dieses Getränk ist in einer aktiven Flatrate enthalten. Entferne es zuerst aus allen Flatrates.', 'error');
        return;
    }
    if (!isDrink && nextActive && (item.drinkIds || []).some(id =>
        !activeDrinks().some(drink => drink.id === id)
    )) {
        setStatus('cash-status', 'Diese Flatrate enthält archivierte Getränke. Bearbeite sie zuerst und wähle aktive Getränke aus.', 'error');
        return;
    }
    const before = catalogueSnapshot(type, item.id, item.name, item.priceCents, item.active !== false, item.drinkIds || []);
    const after = catalogueSnapshot(type, item.id, item.name, item.priceCents, nextActive, item.drinkIds || []);
    const batch = writeBatch(db);
    batch.update(doc(db, collectionName, item.id), { active: nextActive, updatedAt: serverTimestamp() });
    addCatalogueAudit(batch, type, item.id, nextActive ? 'reactivated' : 'archived', before, after);
    try {
        await batch.commit();
        setStatus('cash-status', `${item.name} wurde ${nextActive ? 'aktiviert' : 'archiviert'}.`, 'success');
    } catch (error) {
        console.error('Katalogstatus konnte nicht geändert werden:', error);
        setStatus('cash-status', `Katalogstatus konnte nicht geändert werden: ${error.message}`, 'error');
    }
}

function renderTaskAssignees(selectedIds = []) {
    const container = byId('task-assignee-options');
    if (!container) return;
    const selected = new Set(selectedIds);
    container.innerHTML = users.length
        ? users.map(user => `
            <label class="task-assignee-option ${selected.has(user.id) ? 'selected' : ''}">
                <input type="checkbox" data-task-assignee value="${escapeHtml(user.id)}" ${selected.has(user.id) ? 'checked' : ''}>
                <span>${escapeHtml(userDisplayName(user))}</span>
            </label>
        `).join('')
        : '<p class="admin-empty-state">Nutzerliste wird geladen …</p>';
}

function syncTaskCompletionSubscriptions() {
    const activeTaskIds = new Set(tasks.map(task => task.id));
    taskCompletionUnsubscribers.forEach((unsubscribe, taskId) => {
        if (activeTaskIds.has(taskId)) return;
        unsubscribe();
        taskCompletionUnsubscribers.delete(taskId);
        taskCompletions.delete(taskId);
    });

    tasks.forEach(task => {
        if (taskCompletionUnsubscribers.has(task.id)) return;
        const completionCollection = collection(db, 'hutTasks', task.id, 'completions');
        const completionRef = isAdmin
            ? completionCollection
            : doc(completionCollection, currentUser.uid);
        const unsubscribe = onSnapshot(completionRef, snapshot => {
            const completedUserIds = isAdmin
                ? new Set(snapshot.docs.map(completion => completion.id))
                : new Set(snapshot.exists() ? [currentUser.uid] : []);
            taskCompletions.set(task.id, completedUserIds);
            renderTasks();
        }, error => setStatus('tasks-status', `Erledigt-Status konnte nicht geladen werden: ${error.message}`, 'error'));
        taskCompletionUnsubscribers.set(task.id, unsubscribe);
    });
}

function renderTasks() {
    const container = byId('task-list');
    if (!container) return;
    const assignedToMe = task => (task.assignedUserIds || []).includes(currentUser.uid);
    container.innerHTML = tasks.length
        ? tasks.map(task => {
            const assignedUsers = isAdmin ? (task.assignedUserIds || [])
                .map(id => users.find(user => user.id === id))
                .filter(Boolean).map(userDisplayName) : [];
            const completedIds = taskCompletions.get(task.id) || new Set();
            const completedCount = (task.assignedUserIds || []).filter(id => completedIds.has(id)).length;
            const canComplete = assignedToMe(task);
            const completionSummary = isAdmin
                ? `${completedCount}/${(task.assignedUserIds || []).length} erledigt`
                : completedIds.has(currentUser.uid) ? 'Dein Status: erledigt' : 'Dein Status: offen';
            const dueLabel = task.dueDate
                ? new Date(`${task.dueDate}T00:00:00`).toLocaleDateString('de-DE')
                : 'Kein Fälligkeitsdatum';
            return `
                <article class="task-card ${completedIds.has(currentUser.uid) ? 'completed' : ''}">
                    <div class="task-card-main">
                        <div class="task-card-heading">
                            <h3>${escapeHtml(task.title || 'Aufgabe')}</h3>
                            <span class="task-due-date">${escapeHtml(dueLabel)}</span>
                        </div>
                        ${task.description ? `<p>${escapeHtml(task.description)}</p>` : ''}
                        <div class="task-card-meta">
                            <span>Zugewiesen: ${escapeHtml(isAdmin ? assignedUsers.join(', ') || 'Nutzer' : 'Dir')}</span>
                            <span>${escapeHtml(completionSummary)}</span>
                        </div>
                    </div>
                    <div class="task-card-actions">
                        ${canComplete ? `<button type="button" class="${completedIds.has(currentUser.uid) ? 'admin-secondary-button' : 'admin-primary-button'}" data-task-action="toggle-completion" data-task-id="${escapeHtml(task.id)}">${completedIds.has(currentUser.uid) ? 'Erledigt ✓' : 'Als erledigt markieren'}</button>` : ''}
                        ${isAdmin ? `
                            <button type="button" class="admin-secondary-button" data-task-action="edit" data-task-id="${escapeHtml(task.id)}">Bearbeiten</button>
                            <button type="button" class="admin-danger-button" data-task-action="delete" data-task-id="${escapeHtml(task.id)}">Löschen</button>
                        ` : ''}
                    </div>
                </article>
            `;
        }).join('')
        : '<section class="admin-card"><p class="admin-empty-state">Aktuell gibt es keine zugewiesenen Aufgaben.</p></section>';
}

async function saveTask(event) {
    event.preventDefault();
    if (!isAdmin) return;
    const title = byId('task-title-input').value.trim();
    const description = byId('task-description-input').value.trim();
    const dueDate = byId('task-due-date-input').value;
    const assignedUserIds = Array.from(document.querySelectorAll('[data-task-assignee]:checked'))
        .map(input => input.value);
    if (!title || !assignedUserIds.length) {
        setStatus('tasks-status', 'Gib einen Aufgabentitel ein und wähle mindestens eine Person aus.', 'error');
        return;
    }

    try {
        if (editingTaskId) {
            await updateDoc(doc(db, 'hutTasks', editingTaskId), {
                title,
                description,
                dueDate,
                assignedUserIds,
                updatedAt: serverTimestamp()
            });
            setStatus('tasks-status', 'Aufgabe wurde aktualisiert.', 'success');
        } else {
            await addDoc(collection(db, 'hutTasks'), {
                title,
                description,
                dueDate,
                assignedUserIds,
                createdBy: currentUser.uid,
                createdByName: currentUserName(),
                createdAt: serverTimestamp()
            });
            setStatus('tasks-status', 'Aufgabe wurde erstellt.', 'success');
        }
        resetTaskForm();
    } catch (error) {
        console.error('Aufgabe konnte nicht gespeichert werden:', error);
        setStatus('tasks-status', `Aufgabe konnte nicht gespeichert werden: ${error.message}`, 'error');
    }
}

function resetTaskForm() {
    editingTaskId = '';
    byId('task-form').reset();
    byId('task-form-heading').textContent = 'Neue Aufgabe';
    byId('save-task-button').textContent = 'Aufgabe erstellen';
    byId('cancel-task-edit-button').classList.add('hidden');
    renderTaskAssignees();
}

function editTask(task) {
    editingTaskId = task.id;
    byId('task-title-input').value = task.title || '';
    byId('task-description-input').value = task.description || '';
    byId('task-due-date-input').value = task.dueDate || '';
    byId('task-form-heading').textContent = 'Aufgabe bearbeiten';
    byId('save-task-button').textContent = 'Änderungen speichern';
    byId('cancel-task-edit-button').classList.remove('hidden');
    renderTaskAssignees(task.assignedUserIds || []);
    byId('task-admin-tools').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function handleTaskAction(event) {
    const button = event.target.closest('[data-task-action]');
    if (!button) return;
    const task = tasks.find(item => item.id === button.dataset.taskId);
    if (!task) return;
    const action = button.dataset.taskAction;

    if (action === 'edit' && isAdmin) return editTask(task);
    if (action === 'toggle-completion' && (isAdmin || (task.assignedUserIds || []).includes(currentUser.uid))) {
        const completionRef = doc(db, 'hutTasks', task.id, 'completions', currentUser.uid);
        try {
            if ((taskCompletions.get(task.id) || new Set()).has(currentUser.uid)) {
                await deleteDoc(completionRef);
                setStatus('tasks-status', 'Aufgabe ist wieder offen.', 'success');
            } else {
                await setDoc(completionRef, {
                    userId: currentUser.uid,
                    completedAt: serverTimestamp()
                });
                setStatus('tasks-status', 'Aufgabe als erledigt markiert.', 'success');
            }
        } catch (error) {
            console.error('Erledigt-Status konnte nicht gespeichert werden:', error);
            setStatus('tasks-status', `Erledigt-Status konnte nicht gespeichert werden: ${error.message}`, 'error');
        }
        return;
    }
    if (action === 'delete' && isAdmin) {
        if (!window.confirm(`Aufgabe „${task.title}“ wirklich löschen?`)) return;
        try {
            const completionSnapshot = await getDocs(collection(db, 'hutTasks', task.id, 'completions'));
            const batch = writeBatch(db);
            completionSnapshot.docs.forEach(completion => batch.delete(completion.ref));
            batch.delete(doc(db, 'hutTasks', task.id));
            await batch.commit();
            setStatus('tasks-status', 'Aufgabe wurde gelöscht.', 'success');
        } catch (error) {
            console.error('Aufgabe konnte nicht gelöscht werden:', error);
            setStatus('tasks-status', `Aufgabe konnte nicht gelöscht werden: ${error.message}`, 'error');
        }
    }
}

function renderShoppingItems() {
    const container = byId('shopping-item-list');
    if (!container) return;
    const totalCents = shoppingItems.reduce((sum, item) =>
        sum + (Number.isInteger(item.priceCents) ? item.priceCents : 0), 0);
    const remaining = shoppingBudgetCents - totalCents;
    byId('shopping-total').textContent = formatEuro(totalCents);
    byId('shopping-remaining').textContent = formatEuro(remaining);
    byId('shopping-remaining').classList.toggle('over-budget', remaining < 0);
    const missingPriceCount = shoppingItems.filter(item => !Number.isInteger(item.priceCents)).length;
    byId('shopping-price-status').textContent = missingPriceCount
        ? missingPriceCount === 1
            ? 'Für ein Produkt fehlt noch der Preis. Es wird nicht in die Gesamtsumme eingerechnet.'
            : `Für ${missingPriceCount} Produkte fehlen noch Preise. Sie werden nicht in die Gesamtsumme eingerechnet.`
        : '';
    const sortedItems = shoppingItems.slice().sort((first, second) =>
        Number(Boolean(first.purchased)) - Number(Boolean(second.purchased)) ||
        (toDate(second.createdAt)?.getTime() || 0) - (toDate(first.createdAt)?.getTime() || 0)
    );
    container.innerHTML = sortedItems.length
        ? sortedItems.map(item => {
            const name = item.name || (item.asin ? `Amazon-Produkt (${item.asin})` : 'Unbenanntes Produkt');
            const url = item.url || (item.asin ? `https://www.amazon.de/dp/${encodeURIComponent(item.asin)}` : '');
            const nameMarkup = url
                ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(name)}</a>`
                : `<span class="shopping-item-name">${escapeHtml(name)}</span>`;
            const price = Number.isInteger(item.priceCents) ? formatEuro(item.priceCents) : 'Preis fehlt';
            const detail = item.asin
                ? `ASIN ${escapeHtml(item.asin)}`
                : (url ? escapeHtml(url) : 'Manuell eingetragen');
            return `
            <article class="shopping-item ${item.purchased ? 'purchased' : ''}">
                <label class="shopping-item-checkbox">
                    <input type="checkbox" data-shopping-action="toggle" data-shopping-id="${escapeHtml(item.id)}" ${item.purchased ? 'checked' : ''}>
                    <span class="sr-only">${item.purchased ? 'Als nicht gekauft markieren' : 'Als gekauft markieren'}</span>
                </label>
                <span class="shopping-item-image-placeholder" aria-hidden="true">Artikel</span>
                <div class="shopping-item-details">
                    ${nameMarkup}
                    <small>${detail}</small>
                </div>
                <div class="shopping-item-price-wrap">
                    <strong class="shopping-item-price">${escapeHtml(price)}</strong>
                </div>
                <div class="shopping-item-actions">
                    <button type="button" class="admin-secondary-button" data-shopping-action="edit" data-shopping-id="${escapeHtml(item.id)}">Bearbeiten</button>
                    <button type="button" class="admin-danger-button" data-shopping-action="delete" data-shopping-id="${escapeHtml(item.id)}">Entfernen</button>
                </div>
            </article>
        `;
        }).join('')
        : '<p class="admin-empty-state">Die Einkaufsliste ist noch leer.</p>';
}

async function saveShoppingBudget(event) {
    event.preventDefault();
    const budgetCents = parseEuroCents(byId('shopping-budget-input').value);
    if (!Number.isInteger(budgetCents) || budgetCents < 0) {
        setStatus('shopping-status', 'Gib ein gültiges Budget ab 0 € ein.', 'error');
        return;
    }
    try {
        await setDoc(doc(db, 'adminPanelConfig', 'shoppingBudget'), {
            budgetCents,
            updatedAt: serverTimestamp(),
            updatedBy: currentUser.uid
        });
        setStatus('shopping-status', 'Budget wurde gespeichert.', 'success');
    } catch (error) {
        console.error('Budget konnte nicht gespeichert werden:', error);
        setStatus('shopping-status', `Budget konnte nicht gespeichert werden: ${error.message}`, 'error');
    }
}

function resetShoppingItemForm() {
    editingShoppingItemId = '';
    byId('shopping-item-form').reset();
    byId('shopping-item-form-heading').textContent = 'Produkt hinzufügen';
    byId('save-shopping-item-button').textContent = 'Produkt hinzufügen';
    byId('cancel-shopping-item-edit-button').classList.add('hidden');
}

function editShoppingItem(item) {
    editingShoppingItemId = item.id;
    byId('shopping-name-input').value = item.name || (item.asin ? `Amazon-Produkt (${item.asin})` : '');
    byId('shopping-url-input').value = item.url || (item.asin ? `https://www.amazon.de/dp/${encodeURIComponent(item.asin)}` : '');
    byId('shopping-price-input').value = Number.isInteger(item.priceCents)
        ? (item.priceCents / 100).toFixed(2)
        : '';
    byId('shopping-item-form-heading').textContent = 'Produkt bearbeiten';
    byId('save-shopping-item-button').textContent = 'Änderungen speichern';
    byId('cancel-shopping-item-edit-button').classList.remove('hidden');
    byId('shopping-item-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function saveShoppingItem(event) {
    event.preventDefault();
    const name = byId('shopping-name-input').value.trim();
    const urlValue = byId('shopping-url-input').value.trim();
    const priceValue = byId('shopping-price-input').value.trim();
    const priceCents = parseEuroCents(priceValue);
    if (!name || name.length > 200 || !priceValue || !Number.isInteger(priceCents) || priceCents < 0) {
        setStatus('shopping-status', 'Gib einen Produktnamen und einen gültigen Preis ab 0 € ein.', 'error');
        return;
    }

    let url = '';
    if (urlValue) {
        try {
            const parsedUrl = new URL(urlValue);
            if (parsedUrl.protocol !== 'https:') throw new Error('Der Link muss mit https:// beginnen.');
            url = parsedUrl.href;
        } catch (error) {
            setStatus('shopping-status', error.message || 'Gib einen gültigen HTTPS-Link ein.', 'error');
            return;
        }
    }

    try {
        if (editingShoppingItemId) {
            await updateDoc(doc(db, 'amazonShoppingItems', editingShoppingItemId), {
                name,
                url: url || deleteField(),
                priceCents,
                updatedAt: serverTimestamp(),
                updatedBy: currentUser.uid
            });
            setStatus('shopping-status', 'Produkt wurde aktualisiert.', 'success');
        } else {
            await addDoc(collection(db, 'amazonShoppingItems'), {
                name,
                ...(url ? { url } : {}),
                priceCents,
                purchased: false,
                createdAt: serverTimestamp(),
                createdBy: currentUser.uid
            });
            setStatus('shopping-status', 'Produkt wurde zur Einkaufsliste hinzugefügt.', 'success');
        }
        resetShoppingItemForm();
    } catch (error) {
        console.error('Einkaufslisteneintrag konnte nicht gespeichert werden:', error);
        setStatus('shopping-status', `Produkt konnte nicht gespeichert werden: ${error.message}`, 'error');
    }
}

async function handleShoppingAction(event) {
    const inputOrButton = event.target.closest('[data-shopping-action]');
    if (!inputOrButton) return;
    const item = shoppingItems.find(entry => entry.id === inputOrButton.dataset.shoppingId);
    if (!item) return;
    try {
        if (inputOrButton.dataset.shoppingAction === 'edit') {
            editShoppingItem(item);
            return;
        }
        if (inputOrButton.dataset.shoppingAction === 'toggle') {
            await updateDoc(doc(db, 'amazonShoppingItems', item.id), {
                purchased: inputOrButton.checked,
                updatedAt: serverTimestamp(),
                updatedBy: currentUser.uid
            });
            return;
        }
        if (inputOrButton.dataset.shoppingAction === 'delete') {
            if (!window.confirm(`„${item.name || item.asin || 'Produkt'}“ aus der Einkaufsliste entfernen?`)) return;
            await deleteDoc(doc(db, 'amazonShoppingItems', item.id));
            setStatus('shopping-status', 'Produkt wurde entfernt.', 'success');
        }
    } catch (error) {
        console.error('Einkaufslisteneintrag konnte nicht geändert werden:', error);
        setStatus('shopping-status', `Einkaufslisteneintrag konnte nicht geändert werden: ${error.message}`, 'error');
    }
}

function initializePage() {
    byId('admin-user-label').textContent = currentUserName();
    byId('task-admin-tools').classList.toggle('hidden', !isAdmin);
    configurePanels();
    setupEventHandlers();
    setupSubscriptions();
    renderCart();
    renderTasks();
    renderShoppingItems();
}

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.replace('index.html');
        return;
    }
    currentUser = user;
    try {
        const userSnapshot = await getDoc(doc(db, 'users', user.uid));
        if (!userSnapshot.exists()) {
            showAccessDenied('Dein Nutzerkonto konnte nicht gefunden werden.');
            hideLoadingScreen();
            return;
        }
        currentUserData = userSnapshot.data();
        isAdmin = currentUserData.role === 'admin';
        applyDesignAndTheme();
        document.documentElement.classList.remove('admin-checking');
        document.body.classList.add('admin-authorized');
        initializePage();
        hideLoadingScreen();
    } catch (error) {
        console.error('Verwaltung konnte nicht geladen werden:', error);
        showAccessDenied(`Deine Berechtigung konnte nicht überprüft werden: ${error.message}`);
        hideLoadingScreen();
    }
});
