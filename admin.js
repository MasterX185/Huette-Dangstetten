import {
    onAuthStateChanged
} from "firebase/auth";
import { onDisconnect, onValue, ref, remove, serverTimestamp as realtimeServerTimestamp, set } from "firebase/database";
import { auth, db, realtimeDb } from "./src/core/firebase.js";
import { createPortalPresenceService } from './src/core/presence-service.js';
import {
    getFirestore,
    arrayUnion,
    addDoc,
    collection,
    deleteField,
    deleteDoc,
    doc,
    getDoc,
    getDocs,
    increment,
    limit,
    onSnapshot,
    query,
    runTransaction,
    serverTimestamp,
    setDoc,
    startAfter,
    updateDoc,
    where,
    writeBatch,
    syncPendingWrites,
    refreshCachedReads,
    getDocFromCache
} from "./neon-firestore.mjs";
import { clearOfflineUserCache, getPendingMutationCount, retryPendingMutations } from './offline-data-cache.mjs';
import { initializeOfflineStatus } from './offline-status.mjs';
import { warmAdminOfflineCache } from './offline-admin-cache.mjs';
import { dispatchNotifications } from "./notifications.js";
import {
    IMAGE_UPLOAD_WORKER_URL,
    IMAGE_WORKER_BASE_URL,
    imageSourceAttribute,
    initializePrivateImageLoader
} from "./private-images.js";
import { achievementArtDataUri, AVATAR_ART_CATEGORIES, isValidAchievementRewardAsset } from './image-worker/src/achievement-art.js';
import { isValidProfileAvatarConfig, renderProfileAvatar } from './profile-avatar.mjs';
import { DEFAULT_DESIGN, applyDesign as applyDesignToRoot } from './src/core/design-system.js';
import { initializeCustomSelectMenus } from './src/core/custom-select-menus.js';

initializeOfflineStatus({
    onRetryPendingWrites: async uid => {
        if (!uid || auth.currentUser?.uid !== uid) throw new Error('Das angemeldete Konto stimmt nicht mit den wartenden Änderungen überein.');
        await retryPendingMutations(uid);
        if (auth.currentUser?.uid !== uid) throw new Error('Das Konto wurde vor dem erneuten Versuch gewechselt.');
        await syncPendingWrites(db);
    }
});
initializeCustomSelectMenus();
const portalPresence = createPortalPresenceService({
    auth,
    realtimeDb,
    realtime: {
        onDisconnect,
        onValue,
        ref,
        remove,
        serverTimestamp: realtimeServerTimestamp,
        set
    }
});

const NEWSLETTER_WORKER_URL = 'https://huettenportal-image-worker.j-s-schulze.workers.dev/newsletter';
const MEMBER_EMAIL_WORKER_URL = `${IMAGE_WORKER_BASE_URL}/member-email`;
const ACHIEVEMENT_ART_WORKER_URL = `${IMAGE_WORKER_BASE_URL}/ai/achievement-art`;
let currentUser;
let observedAuthenticatedUid = null;
let currentUserData;
let isAdmin = false;
let currentAnnouncement = null;
let users = [];
let newsletterAudienceInitialized = false;
let pendingMemberEmailRequest = null;
let guestAccounts = [];
let editingCashGuestId = '';
let invitations = [];
let invitationsLoaded = false;
let drinks = [];
let drinksLoaded = false;
let drinkIngredients = [];
let flatRates = [];
let ledgerEntries = [];
let ledgerEntriesLoaded = false;
let tasks = [];
let achievements = [];
let userAchievements = [];
let achievementVouchers = [];
let achievementAttendanceByUser = new Map();
let achievementAttendanceReady = false;
let achievementAttendanceRequested = false;
let achievementAttendanceRequestId = 0;
let taskCompletions = new Map();
let taskCompletionUnsubscribers = new Map();
const adminSubscriptionKeys = new Set();
let ledgerEntriesUnsubscribe = null;
let ledgerEntriesScope = '';
let ledgerEntriesComplete = false;
let shoppingItems = [];
let shoppingBudgetCents = 0;
let editingShoppingItemId = '';
let selectedUserId = '';
let selectedEventId = '';
let selectedCatalogue = 'drinks';
let editingDrinkId = '';
let editingDrinkIngredientId = '';
let drinkIngredientRecipeDraft = [];
let editingFlatRateId = '';
let editingTaskId = '';
let editingAchievementId = '';
let editingAchievementThumbnailUrl = '';
let editingAchievementRewardAsset = null;
let selectedRewardVoucherId = '';
let achievementEvaluationRunning = false;
let achievementEvaluationPending = false;
let voucherUnsubscribe = null;
let registrationVoucherUnsubscribe = null;
let registrationVoucher = null;
let useRegistrationVoucher = false;
let excludedFlatRateDrinkIds = new Set();
const bookingCart = new Map();
const selectedDiscountLineKeys = new Set();
const attemptedAchievementAwards = new Set();
let competenceModeActive = false;
let adminMediaInstance = null;
let adminMediaImport = null;
let adminChatReportsInstance = null;
let adminChatReportsImport = null;
let adminHutSocialsInstance = null;
let adminHutSocialsImport = null;

function byId(id) {
    return document.getElementById(id);
}

function resetCheckoutOptions() {
    selectedRewardVoucherId = '';
    useRegistrationVoucher = false;
    selectedDiscountLineKeys.clear();
    byId('booking-discount-value').value = '';
    byId('booking-discount-type').value = 'percent';
    byId('booking-discount-scope').value = 'all';
    const registrationCheckbox = byId('booking-registration-voucher-use');
    if (registrationCheckbox) registrationCheckbox.checked = false;
    updateDiscountInputLabel();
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

function formatEuroMilliEuros(milliEuros) {
    return `${(Number(milliEuros || 0) / 1000).toLocaleString('de-DE', {
        minimumFractionDigits: 3,
        maximumFractionDigits: 3
    })} €`;
}

function parseEuroCents(value) {
    const amount = Number(String(value ?? '').trim().replace(',', '.'));
    return Number.isFinite(amount) ? Math.round(amount * 100) : NaN;
}

function parseEuroMilliEuros(value) {
    const amount = Number(String(value ?? '').trim().replace(',', '.'));
    return Number.isFinite(amount) && Math.abs(amount) <= Number.MAX_SAFE_INTEGER / 1000
        ? Math.round(amount * 1000)
        : NaN;
}

function getDrinkCostMilliEuros(drink) {
    if (Array.isArray(drink?.ingredientRecipe) && drink.ingredientRecipe.length) {
        return calculateIngredientRecipeCost(drink.ingredientRecipe);
    }
    if (Number.isInteger(drink?.costMilliEuros)) return drink.costMilliEuros;
    if (Number.isInteger(drink?.costCents)) return drink.costCents * 10;
    return null;
}

function calculateIngredientRecipeCost(recipe, ingredientsList = drinkIngredients) {
    if (!Array.isArray(recipe) || !recipe.length) return null;
    let totalMilliEuros = 0;
    for (const component of recipe) {
        const ingredient = ingredientsList.find(item => item.id === component.ingredientId);
        if (!ingredient ||
            !Number.isInteger(ingredient.bottlePriceMilliEuros) ||
            !Number.isInteger(ingredient.bottleVolumeMl) ||
            ingredient.bottleVolumeMl <= 0 ||
            !Number.isInteger(component.amountMl) ||
            component.amountMl <= 0) {
            return null;
        }
        totalMilliEuros += ingredient.bottlePriceMilliEuros * component.amountMl / ingredient.bottleVolumeMl;
    }
    return Number.isSafeInteger(Math.round(totalMilliEuros)) ? Math.round(totalMilliEuros) : null;
}

function getIngredientById(ingredientId) {
    return drinkIngredients.find(ingredient => ingredient.id === ingredientId);
}

function getEntryCostMilliEuros(entry) {
    if (Number.isInteger(entry?.drinkCostMilliEuros)) return entry.drinkCostMilliEuros;
    if (Number.isInteger(entry?.drinkCostCents)) return entry.drinkCostCents * 10;
    return null;
}

function setStatus(id, message, type = 'info') {
    const element = byId(id);
    if (!element) return;
    element.textContent = message;
    element.dataset.type = type;
    element.classList.toggle('visible', Boolean(message));
}

function setCatalogueStatus(message, type = 'info') {
    const catalogueView = byId('admin-view-catalogue');
    setStatus(catalogueView && !catalogueView.classList.contains('hidden') ? 'catalogue-status' : 'cash-status', message, type);
}

function userDisplayName(user) {
    return user?.name?.trim() || user?.displayName?.trim() || user?.email || 'Nutzer';
}

function bookingAvatarMarkup(user) {
    if (isValidProfileAvatarConfig(user?.avatarConfig)) return renderProfileAvatar(user.avatarConfig);
    const initial = escapeHtml(userDisplayName(user).slice(0, 1).toLocaleUpperCase('de'));
    const photoUrl = typeof user?.photoURL === 'string' && /^https:\/\//i.test(user.photoURL)
        ? user.photoURL
        : '';
    return `<span class="booking-avatar-initial" aria-hidden="true">${initial}</span>${photoUrl
        ? `<img ${imageSourceAttribute(photoUrl)} alt="" loading="lazy" referrerpolicy="no-referrer">`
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
    const root = document.documentElement;
    const savedTheme = localStorage.getItem('huettenportal-theme');
    const isDark = savedTheme === 'dark' ||
        (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.dataset.theme = isDark ? 'dark' : 'light';
    root.dataset.bsTheme = isDark ? 'dark' : 'light';
    applyDesignToRoot(root, currentUserData?.design || DEFAULT_DESIGN, isDark);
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

function setActivePanel(panelName, historyMode = 'push') {
    if (['media', 'chat-reports', 'hut-socials'].includes(panelName) && !isAdmin) return;
    const panel = document.getElementById(`admin-view-${panelName}`);
    if (!panel) return;
    if (historyMode === 'push') {
        const state = history.state;
        if (state?.huettenPortalAdmin && state.panel !== panelName) {
            history.pushState({ ...state, panel: panelName }, '', location.href);
        }
    } else if (historyMode === 'replace') {
        history.replaceState({ ...(history.state || {}), huettenPortalAdmin: true, panel: panelName }, '', location.href);
    }

    document.querySelectorAll('[data-panel-tab]').forEach(button => {
        const isActive = button.dataset.panelTab === panelName;
        button.classList.toggle('active', isActive);
        if (isActive) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    });
    document.querySelectorAll('.admin-panel-view').forEach(panel => {
        panel.classList.toggle('hidden', panel.id !== `admin-view-${panelName}`);
    });
    if (panelName !== 'catalogue') setStatus('catalogue-status', '');
    setupSubscriptions(panelName);
    if (panelName === 'media') {
        adminChatReportsInstance?.destroy();
        adminChatReportsInstance = null;
        adminHutSocialsInstance?.destroy();
        adminHutSocialsInstance = null;
        void activateAdminMediaPanel();
    } else if (panelName === 'chat-reports') {
        adminMediaInstance?.destroy();
        adminMediaInstance = null;
        adminHutSocialsInstance?.destroy();
        adminHutSocialsInstance = null;
        void activateAdminChatReportsPanel();
    } else if (panelName === 'hut-socials') {
        adminMediaInstance?.destroy();
        adminMediaInstance = null;
        adminChatReportsInstance?.destroy();
        adminChatReportsInstance = null;
        void activateAdminHutSocialsPanel();
    } else {
        adminMediaInstance?.destroy();
        adminMediaInstance = null;
        adminChatReportsInstance?.destroy();
        adminChatReportsInstance = null;
        adminHutSocialsInstance?.destroy();
        adminHutSocialsInstance = null;
    }
}

async function activateAdminMediaPanel() {
    if (!isAdmin || adminMediaInstance) return;
    try {
        adminMediaImport ||= import('./src/admin/media-management.js');
        const { mountAdminMediaManagement } = await adminMediaImport;
        if (!isAdmin || document.querySelector('[data-panel-tab="media"].active') === null) return;
        adminMediaInstance = mountAdminMediaManagement({
            container: byId('admin-view-media'),
            getCurrentUser: () => currentUser,
            workerBaseUrl: IMAGE_WORKER_BASE_URL
        });
    } catch (error) {
        const status = byId('media-management-status');
        if (status) {
            status.textContent = `Medienverwaltung konnte nicht geladen werden: ${error.message}`;
            status.classList.add('error');
        }
    }
}

async function activateAdminChatReportsPanel() {
    if (!isAdmin || adminChatReportsInstance) return;
    try {
        adminChatReportsImport ||= import('./src/admin/chat-reports.js');
        const { mountAdminChatReports } = await adminChatReportsImport;
        if (!isAdmin || document.querySelector('[data-panel-tab="chat-reports"].active') === null) return;
        adminChatReportsInstance = mountAdminChatReports({
            container: byId('admin-view-chat-reports'),
            getCurrentUser: () => currentUser,
            workerBaseUrl: IMAGE_WORKER_BASE_URL
        });
    } catch (error) {
        const status = byId('chat-reports-status-message');
        if (status) {
            status.textContent = `Chatmeldungen konnten nicht geladen werden: ${error.message}`;
            status.classList.add('error');
        }
    }
}

async function activateAdminHutSocialsPanel() {
    if (!isAdmin || adminHutSocialsInstance) return;
    try {
        adminHutSocialsImport ||= import('./src/admin/hut-social-links.js');
        const { mountAdminHutSocials } = await adminHutSocialsImport;
        if (!isAdmin || document.querySelector('[data-panel-tab="hut-socials"].active') === null) return;
        adminHutSocialsInstance = mountAdminHutSocials({ container: byId('admin-view-hut-socials') });
    } catch (error) {
        const status = byId('hut-socials-status');
        if (status) status.textContent = `Hüttensocials konnten nicht geladen werden: ${error.message}`;
    }
}

function configurePanels() {
    const cashTab = document.querySelector('[data-panel-tab="cash"]');
    const catalogueTab = document.querySelector('[data-panel-tab="catalogue"]');
    const achievementsTab = document.querySelector('[data-panel-tab="achievements"]');
    const inventoryTab = document.querySelector('[data-panel-tab="inventory"]');
    const financeTab = document.querySelector('[data-panel-tab="finance"]');
    const announcementsTab = document.querySelector('[data-panel-tab="announcements"]');
    const newsletterTab = document.querySelector('[data-panel-tab="newsletter"]');
    const mediaTab = document.querySelector('[data-panel-tab="media"]');
    const chatReportsTab = document.querySelector('[data-panel-tab="chat-reports"]');
    const hutSocialsTab = document.querySelector('[data-panel-tab="hut-socials"]');
    const shoppingTab = document.querySelector('[data-panel-tab="shopping"]');
    if (!isAdmin) {
        cashTab?.classList.add('hidden');
        catalogueTab?.classList.add('hidden');
        achievementsTab?.classList.add('hidden');
        inventoryTab?.classList.add('hidden');
        financeTab?.classList.add('hidden');
        announcementsTab?.classList.add('hidden');
        newsletterTab?.classList.add('hidden');
        mediaTab?.classList.add('hidden');
        chatReportsTab?.classList.add('hidden');
        hutSocialsTab?.classList.add('hidden');
        shoppingTab?.classList.add('hidden');
        setActivePanel('tasks', 'replace');
        byId('admin-panel-title').textContent = 'Hütten-Aufgaben';
    } else {
        const requestedView = new URLSearchParams(window.location.search).get('view');
        setActivePanel(['catalogue', 'achievements', 'inventory', 'finance', 'announcements', 'newsletter', 'media', 'chat-reports', 'hut-socials', 'tasks', 'shopping'].includes(requestedView) ? requestedView : 'cash', 'replace');
    }

    window.addEventListener('popstate', event => {
        const state = event.state;
        if (!state?.huettenPortalAdmin) return;
        const panel = document.getElementById(`admin-view-${state.panel}`);
        if (panel) setActivePanel(state.panel, 'restore');
    });

    document.querySelectorAll('[data-panel-tab]').forEach(button => {
        button.addEventListener('click', () => setActivePanel(button.dataset.panelTab));
    });
    document.querySelectorAll('[data-open-panel]').forEach(button => {
        button.addEventListener('click', () => setActivePanel(button.dataset.openPanel));
    });
}

function updateCashFullscreenButton() {
    const button = byId('cash-fullscreen-button');
    const cashView = byId('admin-view-cash');
    if (!button || !cashView) return;
    const isFullscreen = getCashFullscreenElement() === cashView;
    button.textContent = isFullscreen ? 'Vollbild beenden' : 'Vollbild';
    button.setAttribute('aria-pressed', String(isFullscreen));
    button.disabled = !isFullscreen && !canRequestCashFullscreen(cashView);
    button.title = button.disabled ? 'Vollbild wird von diesem Browser nicht unterstützt.' : '';
}

function getCashFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function canRequestCashFullscreen(element) {
    return typeof element?.requestFullscreen === 'function' ||
        typeof element?.webkitRequestFullscreen === 'function';
}

async function requestCashFullscreen(element) {
    const request = element?.requestFullscreen || element?.webkitRequestFullscreen;
    if (!request) return false;
    await request.call(element);
    return true;
}

async function exitCashFullscreen() {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (!exit) return false;
    await exit.call(document);
    return true;
}

function updateCompetenceModeButton() {
    const button = byId('cash-competence-mode-button');
    const cashView = byId('admin-view-cash');
    if (!button || !cashView) return;
    button.textContent = competenceModeActive ? 'Kompetenzmodus beenden' : 'Kompetenzmodus';
    button.setAttribute('aria-pressed', String(competenceModeActive));
    button.disabled = false;
    button.title = competenceModeActive
        ? 'Zum normalen Admin-Panel zurückkehren'
        : canRequestCashFullscreen(cashView)
            ? 'Einfache Kassenansicht im Vollbild öffnen'
            : 'Einfache Kassenansicht im Browserfenster öffnen';
}

function handleCashFullscreenChange() {
    const cashView = byId('admin-view-cash');
    if (getCashFullscreenElement() === cashView) {
        document.documentElement.classList.remove('cash-competence-mode-fallback');
    } else if (competenceModeActive &&
        !document.documentElement.classList.contains('cash-competence-mode-fallback')) {
        competenceModeActive = false;
        cashView?.classList.remove('competence-mode');
    }
    updateCashFullscreenButton();
    updateCompetenceModeButton();
    updateCompetenceGuestButton();
}

async function toggleCashFullscreen() {
    const cashView = byId('admin-view-cash');
    try {
        if (getCashFullscreenElement() === cashView) {
            await exitCashFullscreen();
        } else if (canRequestCashFullscreen(cashView)) {
            await requestCashFullscreen(cashView);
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
        document.documentElement.classList.remove('cash-competence-mode-fallback');
        updateCompetenceModeButton();
        updateCompetenceGuestButton();
        if (getCashFullscreenElement() === cashView) {
            try {
                await exitCashFullscreen();
            } catch (error) {
                console.error('Kompetenzmodus konnte nicht beendet werden:', error);
                setStatus('cash-status', `Vollbild konnte nicht beendet werden: ${error.message}`, 'error');
            }
        }
        return;
    }

    setActivePanel('cash');
    competenceModeActive = true;
    cashView.classList.add('competence-mode');
    updateCompetenceModeButton();
    updateCompetenceGuestButton();
    if (!canRequestCashFullscreen(cashView)) {
        document.documentElement.classList.add('cash-competence-mode-fallback');
        return;
    }
    try {
        if (getCashFullscreenElement() !== cashView) {
            await requestCashFullscreen(cashView);
        }
    } catch (error) {
        console.error('Kompetenzmodus konnte nicht geöffnet werden:', error);
        document.documentElement.classList.add('cash-competence-mode-fallback');
        setStatus('cash-status', 'Der Browser hat den Vollbildmodus nicht freigegeben. Der Kompetenzmodus läuft stattdessen im Browserfenster; zum Beenden Esc oder den Button verwenden.', 'info');
    }
}

function subscribeAdminSnapshot(key, reference, onNext, onError) {
    if (adminSubscriptionKeys.has(key)) return;
    adminSubscriptionKeys.add(key);
    onSnapshot(reference, onNext, onError);
}

function subscribeAdminUsers() {
    subscribeAdminSnapshot('users', collection(db, 'users'), snapshot => {
        users = snapshot.docs.map(userDoc => ({ id: userDoc.id, ...userDoc.data() }));
        users.sort((first, second) => userDisplayName(first).localeCompare(userDisplayName(second), 'de'));
        renderUserChoices();
        renderNewsletterAudience();
        renderMemberEmailRecipients();
        renderCashGuests();
        renderTaskAssignees();
        renderTasks();
    }, error => setStatus('tasks-status', `Nutzer konnten nicht geladen werden: ${error.message}`, 'error'));
}

function subscribeAdminInvitations() {
    subscribeAdminSnapshot('invitations', collection(db, 'invitations'), snapshot => {
        invitations = snapshot.docs.map(invitationDoc => ({ id: invitationDoc.id, ...invitationDoc.data() }));
        invitationsLoaded = true;
        renderInvitationOptions();
        renderFinanceEventOptions();
        renderBookingViews();
        subscribeCashLedgerEntries();
        if (document.getElementById('admin-view-achievements')?.classList.contains('hidden') === false) {
            loadAchievementAttendance();
        }
        if (ledgerEntriesComplete) renderFinancialOverview();
    }, error => setStatus('cash-status', `Hüttenfeste konnten nicht geladen werden: ${error.message}`, 'error'));
}

function subscribeAdminDrinks() {
    subscribeAdminSnapshot('drinks', collection(db, 'drinks'), snapshot => {
        drinks = snapshot.docs.map(drinkDoc => ({ id: drinkDoc.id, ...drinkDoc.data() }));
        drinksLoaded = true;
        renderBookingViews();
        renderFlatRateDrinkOptions();
        renderCatalogueManagement();
        renderDrinkIngredientRecipe();
        renderIngredientInventory();
        renderInventoryManagement();
        renderFinancialOverview();
        renderAchievementDrinkOptions();
        if (ledgerEntriesComplete) evaluateAchievementAwards();
    }, error => {
        const message = `Getränke konnten nicht geladen werden: ${error.message}`;
        setStatus('cash-status', message, 'error');
        setStatus('achievements-status', message, 'error');
    });
}

function subscribeAdminIngredients() {
    subscribeAdminSnapshot('drinkIngredients', collection(db, 'drinkIngredients'), snapshot => {
        drinkIngredients = snapshot.docs.map(ingredientDoc => ({ id: ingredientDoc.id, ...ingredientDoc.data() }));
        renderDrinkIngredientRecipe();
        renderIngredientInventory();
        renderCatalogueManagement();
        renderFinancialOverview();
    }, error => setStatus('ingredient-status', `Bestandteile konnten nicht geladen werden: ${error.message}`, 'error'));
}

function subscribeAdminFlatRates() {
    subscribeAdminSnapshot('flatRates', collection(db, 'flatRates'), snapshot => {
        flatRates = snapshot.docs.map(rateDoc => ({ id: rateDoc.id, ...rateDoc.data() }));
        renderBookingViews();
        renderFlatRateDrinkOptions();
        renderCatalogueManagement();
    }, error => setStatus('cash-status', `Flatrates konnten nicht geladen werden: ${error.message}`, 'error'));
}

function subscribeAdminShopping() {
    subscribeAdminSnapshot('shoppingItems', collection(db, 'amazonShoppingItems'), snapshot => {
        shoppingItems = snapshot.docs.map(itemDoc => ({ id: itemDoc.id, ...itemDoc.data() }));
        renderShoppingItems();
        renderFinancialOverview();
    }, error => setStatus('shopping-status', `Einkaufsliste konnte nicht geladen werden: ${error.message}`, 'error'));
    subscribeAdminSnapshot('shoppingBudget', doc(db, 'adminPanelConfig', 'shoppingBudget'), snapshot => {
        shoppingBudgetCents = snapshot.exists() ? Number(snapshot.data().budgetCents) || 0 : 0;
        byId('shopping-budget-input').value = (shoppingBudgetCents / 100).toFixed(2);
        renderShoppingItems();
    }, error => setStatus('shopping-status', `Budget konnte nicht geladen werden: ${error.message}`, 'error'));
}

function subscribeAdminLedger(scope) {
    if (ledgerEntriesScope === 'all' || (ledgerEntriesScope === scope && (scope || ledgerEntriesLoaded))) return;
    ledgerEntriesUnsubscribe?.();
    ledgerEntriesScope = scope;
    ledgerEntriesComplete = false;
    ledgerEntriesLoaded = false;
    ledgerEntries = [];
    renderBookingViews();
    renderCashGuests();
    if (!scope) {
        ledgerEntriesLoaded = true;
        return;
    }
    const entriesReference = scope === 'all'
        ? collection(db, 'drinkEntries')
        : query(collection(db, 'drinkEntries'), where('invitationId', '==', scope));
    ledgerEntriesUnsubscribe = onSnapshot(entriesReference, snapshot => {
        ledgerEntries = snapshot.docs.map(entryDoc => ({ id: entryDoc.id, ...entryDoc.data() }));
        ledgerEntriesLoaded = true;
        ledgerEntriesComplete = scope === 'all';
        renderBookingViews();
        renderCashGuests();
        renderIngredientInventory();
        renderInventoryManagement();
        renderFinancialOverview();
        if (ledgerEntriesComplete) evaluateAchievementAwards();
    }, error => setStatus('cash-status', `Buchungen konnten nicht geladen werden: ${error.message}`, 'error'));
}

function subscribeCashLedgerEntries() {
    if (ledgerEntriesScope === 'all') return;
    subscribeAdminLedger(selectedEventId);
}

function setupSubscriptions(panelName) {
    if (panelName === 'tasks') {
        if (isAdmin) subscribeAdminUsers();
        subscribeAdminSnapshot('tasks', isAdmin
            ? collection(db, 'hutTasks')
            : query(collection(db, 'hutTasks'), where('assignedUserIds', 'array-contains', currentUser.uid)), snapshot => {
            tasks = snapshot.docs.map(taskDoc => ({ id: taskDoc.id, ...taskDoc.data() }));
            tasks.sort((first, second) => {
                const firstDate = first.dueDate || '9999-12-31';
                const secondDate = second.dueDate || '9999-12-31';
                return firstDate.localeCompare(secondDate) || (first.title || '').localeCompare(second.title || '', 'de');
            });
            syncTaskCompletionSubscriptions();
            renderTasks();
        }, error => setStatus('tasks-status', `Aufgaben konnten nicht geladen werden: ${error.message}`, 'error'));
        return;
    }
    if (!isAdmin) return;

    if (panelName === 'cash') {
        subscribeAdminUsers();
        subscribeAdminSnapshot('cashGuests', collection(db, 'cashGuests'), snapshot => {
            guestAccounts = snapshot.docs.map(guestDoc => ({ id: guestDoc.id, isCashGuest: true, ...guestDoc.data() }));
            guestAccounts.sort((first, second) => userDisplayName(first).localeCompare(userDisplayName(second), 'de'));
            if (selectedUserId && !getBookingUser(selectedUserId)) {
                selectedUserId = '';
                bookingCart.clear();
                resetCheckoutOptions();
                voucherUnsubscribe?.();
                voucherUnsubscribe = null;
                registrationVoucherUnsubscribe?.();
                registrationVoucherUnsubscribe = null;
                achievementVouchers = [];
                registrationVoucher = null;
                renderAchievementVouchers();
                showNamesStep();
            }
            renderCashGuests();
            renderUserChoices();
            renderBookingViews();
        }, error => setStatus('cash-status', `Gastkonten konnten nicht geladen werden: ${error.message}`, 'error'));
        subscribeAdminInvitations();
        subscribeAdminDrinks();
        subscribeAdminIngredients();
        subscribeAdminFlatRates();
        subscribeCashLedgerEntries();
        return;
    }

    if (panelName === 'catalogue') {
        subscribeAdminDrinks();
        subscribeAdminIngredients();
        subscribeAdminFlatRates();
        return;
    }

    if (panelName === 'achievements') {
        subscribeAdminUsers();
        subscribeAdminDrinks();
        subscribeAdminInvitations();
        subscribeAdminLedger('all');
        subscribeAdminSnapshot('achievements', collection(db, 'achievements'), snapshot => {
            achievements = snapshot.docs.map(achievementDoc => ({ id: achievementDoc.id, ...achievementDoc.data() }));
            renderAchievementDrinkOptions();
            renderAchievementsManagement();
            if (ledgerEntriesComplete) evaluateAchievementAwards();
        }, error => setStatus('achievements-status', `Auszeichnungen konnten nicht geladen werden: ${error.message}`, 'error'));
        subscribeAdminSnapshot('userAchievements', collection(db, 'userAchievements'), snapshot => {
            userAchievements = snapshot.docs.map(awardDoc => ({ id: awardDoc.id, ...awardDoc.data() }));
            renderAchievementsManagement();
            if (ledgerEntriesComplete) evaluateAchievementAwards();
        }, error => setStatus('achievements-status', `Erreichte Auszeichnungen konnten nicht geladen werden: ${error.message}`, 'error'));
        if (invitationsLoaded) loadAchievementAttendance();
        return;
    }

    if (panelName === 'inventory') {
        subscribeAdminDrinks();
        subscribeAdminIngredients();
        subscribeAdminLedger('all');
        return;
    }

    if (panelName === 'finance') {
        subscribeAdminInvitations();
        subscribeAdminDrinks();
        subscribeAdminIngredients();
        subscribeAdminLedger('all');
        subscribeAdminShopping();
        return;
    }

    if (panelName === 'announcements') {
        subscribeAdminSnapshot('announcement', doc(db, 'announcements', 'current'), snapshot => {
            currentAnnouncement = snapshot.exists() ? snapshot.data() : null;
            renderAnnouncementForm();
        }, error => setStatus('announcement-status', `Hinweis konnte nicht geladen werden: ${error.message}`, 'error'));
        return;
    }

    if (panelName === 'newsletter') {
        subscribeAdminUsers();
        return;
    }

    if (panelName === 'shopping') subscribeAdminShopping();
}

function renderAnnouncementForm() {
    byId('announcement-title-input').value = currentAnnouncement?.title || '';
    byId('announcement-message-input').value = currentAnnouncement?.message || '';
    byId('announcement-type-input').value = currentAnnouncement?.type || 'info';
    byId('announcement-active-input').checked = currentAnnouncement
        ? currentAnnouncement.active === true
        : true;
    byId('delete-announcement-button').disabled = !currentAnnouncement;
    setStatus('announcement-status', currentAnnouncement
        ? currentAnnouncement.active ? 'Der Hinweis wird auf der Mitglieder-Startseite angezeigt.' : 'Der Hinweis ist gespeichert, aber derzeit ausgeblendet.'
        : 'Noch kein Startseiten-Hinweis gespeichert.', 'info');
}

async function saveAnnouncement(event) {
    event.preventDefault();
    const title = byId('announcement-title-input').value.trim();
    const message = byId('announcement-message-input').value.trim();
    const type = byId('announcement-type-input').value;
    if (!title || title.length > 120 || !message || message.length > 2000 ||
        !['info', 'warning', 'maintenance'].includes(type)) {
        setStatus('announcement-status', 'Gib einen Titel, eine Nachricht und eine gültige Hinweisart ein.', 'error');
        return;
    }

    const saveButton = byId('announcement-form').querySelector('[type="submit"]');
    saveButton.disabled = true;
    try {
        await setDoc(doc(db, 'announcements', 'current'), {
            title,
            message,
            type,
            active: byId('announcement-active-input').checked,
            createdAt: currentAnnouncement?.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp()
        });
        setStatus('announcement-status', 'Startseiten-Hinweis gespeichert.', 'success');
    } catch (error) {
        console.error('Startseiten-Hinweis konnte nicht gespeichert werden:', error);
        setStatus('announcement-status', `Hinweis konnte nicht gespeichert werden: ${error.message}`, 'error');
    } finally {
        saveButton.disabled = false;
    }
}

async function deleteAnnouncement() {
    if (!currentAnnouncement || !window.confirm('Den Startseiten-Hinweis wirklich entfernen?')) return;
    try {
        await deleteDoc(doc(db, 'announcements', 'current'));
        setStatus('announcement-status', 'Startseiten-Hinweis entfernt.', 'success');
    } catch (error) {
        console.error('Startseiten-Hinweis konnte nicht entfernt werden:', error);
        setStatus('announcement-status', `Hinweis konnte nicht entfernt werden: ${error.message}`, 'error');
    }
}

function renderNewsletterAudience() {
    const countElement = byId('newsletter-recipient-count');
    const optionsElement = byId('newsletter-audience-options');
    if (!countElement || !optionsElement) return;
    const eligibleUsers = users
        .filter(user => user.notificationPreferences?.newsletter === true &&
            user.notificationPreferences?.emailEnabled !== false &&
            /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(String(user.email || '').trim()));
    const selectedIds = newsletterAudienceInitialized
        ? new Set(getSelectedNewsletterUserIds())
        : new Set(eligibleUsers.map(user => user.id));
    const eligibleIds = new Set(eligibleUsers.map(user => user.id));
    const selectedEligibleIds = new Set([...selectedIds].filter(id => eligibleIds.has(id)));
    optionsElement.innerHTML = eligibleUsers.length
        ? eligibleUsers.map(user => `
            <label class="task-assignee-option newsletter-recipient-option ${selectedEligibleIds.has(user.id) ? 'selected' : ''}">
                <input type="checkbox" data-newsletter-recipient value="${escapeHtml(user.id)}" ${selectedEligibleIds.has(user.id) ? 'checked' : ''}>
                <span>${escapeHtml(userDisplayName(user))}<small>${escapeHtml(user.email || '')}</small></span>
            </label>
        `).join('')
        : '<p class="admin-empty-state">Keine aktiven Newsletter-Abonnenten mit gültiger E-Mail-Adresse.</p>';
    newsletterAudienceInitialized = true;
    updateNewsletterAudienceStatus();
}

function renderMemberEmailRecipients() {
    const recipientSelect = byId('member-email-recipient');
    const searchInput = byId('member-email-search');
    const sendButton = byId('send-member-email-button');
    if (!recipientSelect || !searchInput || !sendButton) return;

    const selectedUid = recipientSelect.value;
    const searchTerm = searchInput.value.trim().toLocaleLowerCase('de');
    const eligibleUsers = users.filter(user => {
        const email = String(user.email || '').trim();
        if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)) return false;
        return `${userDisplayName(user)} ${email}`.toLocaleLowerCase('de').includes(searchTerm);
    });
    recipientSelect.innerHTML = '<option value="">Mitglied auswählen</option>' + eligibleUsers.map(user => `
        <option value="${escapeHtml(user.id)}">${escapeHtml(userDisplayName(user))} — ${escapeHtml(String(user.email).trim())}</option>
    `).join('');
    if (eligibleUsers.some(user => user.id === selectedUid)) recipientSelect.value = selectedUid;
    sendButton.disabled = !isAdmin || !recipientSelect.value;
}

function getSelectedNewsletterUserIds() {
    return Array.from(document.querySelectorAll('[data-newsletter-recipient]:checked'))
        .map(input => input.value);
}

function updateNewsletterAudienceStatus() {
    const countElement = byId('newsletter-recipient-count');
    if (!countElement) return;
    const eligibleCount = users.filter(user => user.notificationPreferences?.newsletter === true &&
        user.notificationPreferences?.emailEnabled !== false &&
        /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(String(user.email || '').trim())).length;
    const selectedCount = getSelectedNewsletterUserIds().length;
    countElement.textContent = `${selectedCount} ausgewählt von ${eligibleCount} aktiven Newsletter-Abonnenten mit E-Mail-Benachrichtigungen.`;
    byId('send-newsletter-button').disabled = !isAdmin || selectedCount === 0;
}

function setNewsletterAudienceSelection(checked) {
    byId('newsletter-audience-options').querySelectorAll('[data-newsletter-recipient]').forEach(input => {
        input.checked = checked;
        input.closest('label')?.classList.toggle('selected', checked);
    });
    updateNewsletterAudienceStatus();
}

async function sendNewsletter(event) {
    event.preventDefault();
    if (!isAdmin) return;
    const title = byId('newsletter-title-input').value.trim();
    const body = byId('newsletter-body-input').value.trim();
    if (!title || title.length > 120 || !body || body.length > 4500) {
        setStatus('newsletter-status', 'Gib einen Betreff und eine Nachricht mit maximal 4500 Zeichen ein.', 'error');
        return;
    }
    const selectedUserIds = getSelectedNewsletterUserIds();
    if (!selectedUserIds.length) {
        setStatus('newsletter-status', 'Wähle mindestens eine abonnierende Person aus.', 'error');
        return;
    }
    if (!window.confirm(`Den Newsletter „${title}“ jetzt an ${selectedUserIds.length} ausgewählte Abonnenten übergeben?`)) return;

    const button = byId('send-newsletter-button');
    button.disabled = true;
    setStatus('newsletter-status', 'Newsletter wird sicher archiviert und an den Versand übergeben …', 'info');
    try {
        const response = await fetch(NEWSLETTER_WORKER_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${await currentUser.getIdToken()}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ title, body, selectedUserIds })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true) {
            throw new Error(result.error || 'Der Newsletter konnte nicht zur Zustellung übergeben werden.');
        }
        byId('newsletter-form').reset();
        renderNewsletterAudience();
        setStatus('newsletter-status', `Newsletter wurde für ${result.recipientCount} Abonnenten an den E-Mail-Versand übergeben.`, 'success');
    } catch (error) {
        console.error('Newsletter konnte nicht versendet werden:', error);
        setStatus('newsletter-status', `Newsletter konnte nicht versendet werden: ${error.message}`, 'error');
    } finally {
        updateNewsletterAudienceStatus();
    }
}

async function sendMemberEmail(event) {
    event.preventDefault();
    if (!isAdmin) return;

    const recipientUid = byId('member-email-recipient').value;
    const recipient = users.find(user => user.id === recipientUid);
    const title = byId('member-email-title-input').value.trim();
    const body = byId('member-email-body-input').value.trim();
    const email = String(recipient?.email || '').trim();
    if (!recipient || !/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)) {
        setStatus('member-email-status', 'Wähle ein Mitglied mit gültiger E-Mail-Adresse aus.', 'error');
        return;
    }
    if (!title || title.length > 120 || !body || body.length > 4500) {
        setStatus('member-email-status', 'Gib einen Betreff und eine Nachricht mit maximal 4500 Zeichen ein.', 'error');
        return;
    }
    if (!window.confirm(`Direkt-E-Mail „${title}“ an ${userDisplayName(recipient)} (${email}) übergeben?`)) return;

    const requestFingerprint = JSON.stringify({ recipientUid, title, body });
    if (pendingMemberEmailRequest?.fingerprint !== requestFingerprint) {
        pendingMemberEmailRequest = { fingerprint: requestFingerprint, requestId: crypto.randomUUID() };
    }
    const button = byId('send-member-email-button');
    button.disabled = true;
    setStatus('member-email-status', 'Direkt-E-Mail wird sicher archiviert und an den Versand übergeben …', 'info');
    try {
        const response = await fetch(MEMBER_EMAIL_WORKER_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${await currentUser.getIdToken()}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                recipientUid,
                title,
                body,
                requestId: pendingMemberEmailRequest.requestId
            })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true || result.recipientCount !== 1) {
            throw new Error(result.error || 'Die Direkt-E-Mail konnte nicht zur Zustellung übergeben werden.');
        }
        pendingMemberEmailRequest = null;
        byId('member-email-form').reset();
        renderMemberEmailRecipients();
        setStatus('member-email-status', `Direkt-E-Mail wurde an ${userDisplayName(recipient)} zum Versand übergeben.`, 'success');
    } catch (error) {
        console.error('Direkt-E-Mail konnte nicht versendet werden:', error);
        setStatus('member-email-status', `Direkt-E-Mail konnte nicht versendet werden: ${error.message}`, 'error');
    } finally {
        renderMemberEmailRecipients();
    }
}

function setupEventHandlers() {
    updateDiscountInputLabel();
    updateAchievementRewardFields();
    byId('cash-fullscreen-button').addEventListener('click', toggleCashFullscreen);
    byId('cash-competence-mode-button').addEventListener('click', toggleCompetenceMode);
    byId('cash-catalogue-button').addEventListener('click', () => setActivePanel('catalogue'));
    byId('inventory-list').addEventListener('click', handleInventoryAction);
    byId('finance-event-select').addEventListener('change', renderFinancialOverview);
    byId('competence-add-guest-button').addEventListener('click', () => {
        byId('competence-guest-dialog').showModal();
        byId('competence-cash-guest-name-input').focus();
    });
    byId('competence-guest-dialog-close').addEventListener('click', () => byId('competence-guest-dialog').close());
    byId('competence-guest-dialog-cancel').addEventListener('click', () => byId('competence-guest-dialog').close());
    document.addEventListener('fullscreenchange', handleCashFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleCashFullscreenChange);
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !competenceModeActive ||
            !document.documentElement.classList.contains('cash-competence-mode-fallback') ||
            document.querySelector('dialog[open]')) return;
        toggleCompetenceMode();
    });
    updateCashFullscreenButton();
    updateCompetenceModeButton();

    byId('booking-event-select').addEventListener('change', event => {
        selectedEventId = event.target.value;
        bookingCart.clear();
        resetCheckoutOptions();
        subscribeCashLedgerEntries();
        updateEventEndButton();
        renderBookingViews();
    });
    byId('booking-end-event-button').addEventListener('click', endSelectedEvent);
    byId('cash-guest-form').addEventListener('submit', createCashGuest);
    byId('competence-cash-guest-form').addEventListener('submit', createCashGuest);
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
    byId('booking-cart-list').addEventListener('change', event => {
        const checkbox = event.target.closest('[data-discount-line]');
        if (!checkbox) return;
        if (checkbox.checked) selectedDiscountLineKeys.add(checkbox.dataset.discountLine);
        else selectedDiscountLineKeys.delete(checkbox.dataset.discountLine);
        renderCart();
    });
    byId('booking-discount-type').addEventListener('change', () => {
        updateDiscountInputLabel();
        renderCart();
    });
    byId('booking-discount-value').addEventListener('input', renderCart);
    byId('booking-discount-scope').addEventListener('change', () => {
        selectedDiscountLineKeys.clear();
        if (byId('booking-discount-scope').value === 'selected') {
            Array.from(bookingCart.values())
                .filter(line => getCartLineDetails(line).priceCents > 0)
                .forEach(line => selectedDiscountLineKeys.add(line.key));
        }
        renderCart();
    });
    byId('booking-reward-voucher').addEventListener('change', event => selectRewardVoucher(event.target.value));
    byId('booking-registration-voucher-use').addEventListener('change', event => {
        useRegistrationVoucher = event.target.checked;
        renderCart();
    });
    byId('confirm-booking-button').addEventListener('click', confirmBooking);
    byId('booking-day-filter').addEventListener('change', () => {
        renderCashSummaries();
        renderDayLedger();
    });
    byId('booking-day-ledger').addEventListener('click', event => {
        const button = event.target.closest('[data-void-entry]');
        if (button) voidLedgerEntry(button.dataset.voidEntry);
    });

    byId('drink-form').addEventListener('submit', saveDrink);
    byId('cancel-drink-edit-button').addEventListener('click', resetDrinkForm);
    byId('drink-ingredient-recipe-list').addEventListener('click', handleDrinkIngredientRecipeAction);
    byId('drink-ingredient-recipe-list').addEventListener('change', handleDrinkIngredientRecipeChange);
    byId('drink-ingredient-recipe-list').addEventListener('input', handleDrinkIngredientRecipeChange);
    byId('add-drink-ingredient-button').addEventListener('click', addDrinkIngredientRecipeRow);
    byId('ingredient-form').addEventListener('submit', saveDrinkIngredient);
    byId('cancel-ingredient-edit-button').addEventListener('click', resetDrinkIngredientForm);
    byId('ingredient-inventory-list').addEventListener('click', handleDrinkIngredientAction);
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
    byId('achievement-form').addEventListener('submit', saveAchievement);
    byId('cancel-achievement-edit-button').addEventListener('click', resetAchievementForm);
    byId('achievement-list').addEventListener('click', handleAchievementAction);
    byId('achievement-thumbnail-upload').addEventListener('click', uploadAchievementThumbnail);
    byId('achievement-thumbnail-remove').addEventListener('click', clearAchievementThumbnail);
    byId('generate-achievement-art').addEventListener('click', generateAchievementArtwork);
    byId('remove-achievement-art').addEventListener('click', clearAchievementArtwork);
    byId('achievement-art-type').addEventListener('change', updateAchievementArtworkType);
    byId('achievement-goal-type').addEventListener('change', updateAchievementGoalFields);
    byId('achievement-reward-type').addEventListener('change', updateAchievementRewardFields);
    byId('achievement-voucher-type').addEventListener('change', updateAchievementRewardFields);
    byId('achievement-discount-type').addEventListener('change', updateAchievementDiscountLabel);

    byId('shopping-budget-form').addEventListener('submit', saveShoppingBudget);
    byId('shopping-item-form').addEventListener('submit', saveShoppingItem);
    byId('cancel-shopping-item-edit-button').addEventListener('click', resetShoppingItemForm);
    byId('shopping-item-list').addEventListener('click', handleShoppingAction);
    byId('announcement-form').addEventListener('submit', saveAnnouncement);
    byId('delete-announcement-button').addEventListener('click', deleteAnnouncement);
    byId('newsletter-form').addEventListener('submit', sendNewsletter);
    byId('member-email-form').addEventListener('submit', sendMemberEmail);
    byId('member-email-search').addEventListener('input', renderMemberEmailRecipients);
    byId('member-email-recipient').addEventListener('change', renderMemberEmailRecipients);
    byId('newsletter-audience-options').addEventListener('change', event => {
        if (!(event.target instanceof HTMLInputElement) || !event.target.matches('[data-newsletter-recipient]')) return;
        event.target.closest('label')?.classList.toggle('selected', event.target.checked);
        updateNewsletterAudienceStatus();
    });
    byId('newsletter-select-all').addEventListener('click', () => setNewsletterAudienceSelection(true));
    byId('newsletter-clear-selection').addEventListener('click', () => setNewsletterAudienceSelection(false));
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
            const endedLabel = invitation.endedAt ? ' · beendet' : '';
            return `<option value="${escapeHtml(invitation.id)}">${escapeHtml(getInvitationName(invitation) + dateLabel + endedLabel)}</option>`;
        }).join('');

    selectedEventId = sortedInvitations.some(invitation => invitation.id === previousValue)
        ? previousValue
        : sortedInvitations[0]?.id || '';
    select.value = selectedEventId;
    updateEventEndButton();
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
        resetCheckoutOptions();
        subscribeAchievementVouchers();
        subscribeRegistrationVoucher();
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
            const isEditing = editingCashGuestId === guest.id && !guest.linkingTo;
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
                        ${isEditing ? `
                            <label class="admin-field">
                                <span>Gastname bearbeiten</span>
                                <input type="text" data-guest-name maxlength="120" value="${escapeHtml(userDisplayName(guest))}" required>
                            </label>
                            <div class="cash-guest-actions">
                                <button type="button" class="admin-primary-button" data-save-guest="${escapeHtml(guest.id)}">Speichern</button>
                                <button type="button" class="admin-secondary-button" data-cancel-guest="${escapeHtml(guest.id)}">Abbrechen</button>
                            </div>
                        ` : `
                            <strong>${escapeHtml(userDisplayName(guest))}</strong>
                            <small>${guest.linkingTo
                                ? `Übertragung aller Hüttenfest-Buchungen läuft${linkedUser ? ` an ${escapeHtml(userDisplayName(linkedUser))}` : ''}.`
                                : 'Bei der Verknüpfung werden alle Buchungen über sämtliche Hüttenfeste übertragen.'}</small>
                            <div class="cash-guest-actions">
                                ${!guest.linkingTo ? `<button type="button" class="admin-secondary-button" data-edit-guest="${escapeHtml(guest.id)}">Bearbeiten</button>` : ''}
                                <button type="button" class="admin-secondary-button" data-delete-guest="${escapeHtml(guest.id)}">Löschen</button>
                            </div>
                        `}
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
                            ${guest.linkingTo ? 'Übertragung fortsetzen' : 'Käufe aller Feste übertragen'}
                        </button>
                    </div>
                </article>
            `;
        }).join('')
        : '<p class="admin-empty-state">Noch keine Gastkonten angelegt.</p>';
}

async function createCashGuest(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const inputId = form.id === 'competence-cash-guest-form'
        ? 'competence-cash-guest-name-input'
        : 'cash-guest-name-input';
    const name = byId(inputId).value.trim();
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
        form.reset();
        if (form.id === 'competence-cash-guest-form') byId('competence-guest-dialog').close();
        setStatus('cash-status', `Gastkonto für „${name}“ wurde angelegt.`, 'success');
    } catch (error) {
        console.error('Gastkonto konnte nicht angelegt werden:', error);
        setStatus('cash-status', `Gastkonto konnte nicht angelegt werden: ${error.message}`, 'error');
    }
}

const CASH_GUEST_BOOKING_PAGE_SIZE = 400;

function cashGuestBookingQuery(guestId, cursor = null, pageSize = CASH_GUEST_BOOKING_PAGE_SIZE) {
    const constraints = [where('userId', '==', guestId)];
    if (cursor) constraints.push(startAfter(cursor));
    constraints.push(limit(pageSize));
    return query(collection(db, 'drinkEntries'), ...constraints);
}

async function countCashGuestBookings(guestId) {
    let count = 0;
    let cursor = null;
    while (true) {
        const page = await getDocs(cashGuestBookingQuery(guestId, cursor));
        count += page.size;
        if (page.size < CASH_GUEST_BOOKING_PAGE_SIZE) return count;
        cursor = page.docs.at(-1);
    }
}

async function saveCashGuestName(guest, row) {
    const name = row?.querySelector('[data-guest-name]')?.value.trim();
    if (!isAdmin || !guest || !name || name.length > 120 || guest.linkingTo) {
        setStatus('cash-status', 'Gib einen gültigen Gastnamen mit höchstens 120 Zeichen ein.', 'error');
        return;
    }
    await updateDoc(doc(db, 'cashGuests', guest.id), { name });
    editingCashGuestId = '';
    setStatus('cash-status', `Gastkonto wurde in „${name}“ umbenannt.`, 'success');
}

async function deleteCashGuest(guest) {
    if (!isAdmin || !guest) return;
    const historyNotice = guest.linkingTo
        ? 'Buchungen bleiben unverändert; bereits übertragene Buchungen bleiben dem Zielkonto zugeordnet. Es findet keine weitere Übertragung statt.'
        : 'Bereits erfasste Buchungen bleiben als historische Einträge erhalten und werden nicht übertragen.';
    if (!window.confirm(`Gastkonto „${userDisplayName(guest)}“ löschen? ${historyNotice}`)) return;
    await deleteDoc(doc(db, 'cashGuests', guest.id));
    if (editingCashGuestId === guest.id) editingCashGuestId = '';
    setStatus('cash-status', `Gastkonto „${userDisplayName(guest)}“ wurde gelöscht.`, 'success');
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
        const existingEntryCount = await countCashGuestBookings(guest.id);
        const confirmation = guest.linkingTo
            ? `Die Übertragung aller Hüttenfest-Buchungen für „${userDisplayName(guest)}“ an „${userDisplayName(targetUser)}“ fortsetzen? Noch ${existingEntryCount} Buchungen werden übertragen.`
            : `Alle ${existingEntryCount} Buchungen aus sämtlichen Hüttenfesten von „${userDisplayName(guest)}“ an „${userDisplayName(targetUser)}“ übertragen und danach das Gastkonto löschen?`;
        if (!window.confirm(confirmation)) return;

        if (!guest.linkingTo) {
            await updateDoc(guestRef, {
                linkingTo: targetUser.id,
                linkingAt: serverTimestamp(),
                linkingBy: currentUser.uid
            });
            transferStarted = true;
        }

        let cursor = null;
        let transferredCount = 0;
        while (true) {
            const entries = await getDocs(cashGuestBookingQuery(guest.id, cursor));
            if (entries.empty) break;
            const batch = writeBatch(db);
            entries.docs.forEach(entry => batch.update(entry.ref, {
                userId: targetUser.id,
                userName: targetUserName
            }));
            await batch.commit();
            transferredCount += entries.size;
            cursor = entries.docs.at(-1);
            setStatus('cash-status', `${transferredCount} von ${existingEntryCount} Hüttenfest-Buchungen übertragen …`);
            if (entries.size < CASH_GUEST_BOOKING_PAGE_SIZE) break;
        }

        const remainingEntries = await getDocs(cashGuestBookingQuery(guest.id, null, 1));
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
    const button = event.target.closest('[data-link-guest], [data-edit-guest], [data-save-guest], [data-cancel-guest], [data-delete-guest]');
    if (!button) return;
    const action = button.dataset;
    const guestId = action.linkGuest || action.editGuest || action.saveGuest || action.cancelGuest || action.deleteGuest;
    const guest = guestAccounts.find(account => account.id === guestId);
    const row = button.closest('[data-guest-row]');
    if (!guest) return;
    if (action.editGuest) {
        editingCashGuestId = guest.id;
        renderCashGuests();
        byId('cash-guest-list')?.querySelector('[data-guest-name]')?.focus();
        return;
    }
    if (action.cancelGuest) {
        editingCashGuestId = '';
        renderCashGuests();
        return;
    }
    button.disabled = true;
    try {
        if (action.saveGuest) {
            await saveCashGuestName(guest, row);
        } else if (action.deleteGuest) {
            await deleteCashGuest(guest);
        } else {
            const targetUserId = guest.linkingTo || row?.querySelector('[data-guest-target]')?.value;
            await linkCashGuest(guest, targetUserId);
        }
    } catch (error) {
        console.error('Gastkonto konnte nicht geändert werden:', error);
        setStatus('cash-status', `Gastkonto konnte nicht geändert werden: ${error.message}`, 'error');
    } finally {
        button.disabled = false;
    }
}

function showNamesStep() {
    byId('booking-names-step').classList.remove('hidden');
    byId('booking-products-step').classList.add('hidden');
    updateCompetenceGuestButton();
    byId('booking-names-step-button').classList.add('active');
    byId('booking-products-step-button').classList.remove('active');
}

function showProductsStep() {
    if (!selectedUserId) return;
    byId('booking-names-step').classList.add('hidden');
    byId('booking-products-step').classList.remove('hidden');
    updateCompetenceGuestButton();
    byId('booking-names-step-button').classList.remove('active');
    byId('booking-products-step-button').classList.add('active');
}

function updateCompetenceGuestButton() {
    const button = byId('competence-add-guest-button');
    const namesStep = byId('booking-names-step');
    if (button && namesStep) {
        button.classList.toggle('hidden', !competenceModeActive || namesStep.classList.contains('hidden'));
    }
}

function selectedInvitation() {
    return invitations.find(invitation => invitation.id === selectedEventId);
}

function updateEventEndButton() {
    const button = byId('booking-end-event-button');
    if (!button) return;
    const invitation = selectedInvitation();
    button.disabled = !invitation;
    button.textContent = invitation?.endedAt
        ? 'Offene Abschlussberichte senden'
        : 'Hüttenfest beenden & Bericht senden';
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
    const eventEnded = Boolean(selectedInvitation()?.endedAt);
    byId('booking-product-grid').innerHTML = activeDrinks().length
        ? activeDrinks().map(drink => {
            const entitlement = findFlatRateEntitlement(drink.id);
            const unitPrice = formatEuro(drink.priceCents);
            const detail = eventEnded
                ? 'Hüttenfest beendet'
                : mode === 'gift'
                    ? 'Geschenk / gratis'
                    : mode === 'flatRate'
                        ? (entitlement ? 'Kostenlos · Flatrate' : 'Keine passende Flatrate')
                        : entitlement ? 'Kostenlos · Flatrate' : unitPrice;
            const disabled = eventEnded || (mode === 'flatRate' && !entitlement);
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
            <button type="button" class="booking-product-button" data-add-flat-rate="${escapeHtml(rate.id)}" ${eventEnded ? 'disabled' : ''}>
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
    if (selectedInvitation()?.endedAt) {
        setStatus('cash-status', 'Dieses Hüttenfest wurde bereits beendet. Neue Buchungen sind nicht mehr möglich.', 'error');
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
        const matchingVoucher = achievementVouchers.find(voucher =>
            voucher.id === selectedRewardVoucherId &&
            voucher.status === 'available' &&
            voucher.drinkId === id
        );
        issueType = mode === 'single' && entitlement && !matchingVoucher ? 'flatRate' : mode;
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
    if (byId('booking-discount-scope').value === 'selected' && getCartLineDetails(bookingCart.get(key)).priceCents > 0) {
        selectedDiscountLineKeys.add(key);
    }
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
        active: drink?.active !== false,
        alcoholFree: drink?.alcoholFree === true
    };
}

function changeCartQuantity(key, delta) {
    const line = bookingCart.get(key);
    if (!line) return;
    line.quantity += delta;
    if (line.quantity <= 0) {
        bookingCart.delete(key);
        selectedDiscountLineKeys.delete(key);
    }
    else bookingCart.set(key, line);
    renderCart();
}

function updateDiscountInputLabel() {
    byId('booking-discount-value-label').textContent =
        byId('booking-discount-type').value === 'percent' ? 'Rabatt in Prozent' : 'Rabatt in Euro';
}

function getRegistrationPromoState() {
    if (!selectedUserId || selectedUserId.startsWith('guest_') || !registrationVoucher) {
        return { available: false, message: '' };
    }
    if (registrationVoucher.status === 'redeemed') {
        return { available: false, message: 'Der einmalige Registrierungsgutschein wurde bereits eingelöst.' };
    }
    if (registrationVoucher.status !== 'available') {
        return { available: false, message: 'Der Registrierungsgutschein ist nicht verfügbar.' };
    }
    const invitation = selectedInvitation();
    if (!invitation) return { available: false, message: 'Wähle ein Hüttenfest aus.' };
    if (invitation.endedAt) return { available: false, message: 'Dieses Hüttenfest ist beendet; der Fortschritt ist verfallen.' };
    const start = getInvitationDate(invitation);
    if (!start) return { available: false, message: 'Für dieses Hüttenfest ist kein Startzeitpunkt hinterlegt.' };
    if (start.getTime() > Date.now()) {
        return { available: false, message: `Der Zähler startet am ${start.toLocaleString('de-DE')}.` };
    }

    const eventEntries = ledgerEntries.filter(entry =>
        entry.userId === selectedUserId && entry.invitationId === selectedEventId && !isVoided(entry)
    );
    if (eventEntries.some(entry => entry.recordType === 'flatRatePurchase')) {
        return { available: false, message: 'Eine Flatrate bei diesem Hüttenfest schließt den Gutschein aus.' };
    }
    const count = eventEntries.filter(entry => {
        if (entry.recordType !== 'drinkIssue' ||
            entry.issueType !== 'single' ||
            entry.drinkAlcoholFree !== true ||
            entry.rewardVoucherId ||
            entry.registrationVoucherId ||
            (Number(entry.chargedCents) || 0) <= (Number(entry.checkoutDiscountCents) || 0)) {
            return false;
        }
        const createdAt = toDate(entry.createdAt);
        return createdAt && createdAt.getTime() >= start.getTime();
    }).length;
    return count >= 10
        ? { available: true, message: '10 von 10 bezahlten Einzelkäufen erreicht. Ein alkoholfreies Getränk kann jetzt gratis eingelöst werden.' }
        : { available: false, message: `${count}/10 bezahlte Einzelkäufe alkoholfreier Getränke bei diesem Fest.` };
}

function renderRegistrationVoucher() {
    const control = byId('registration-voucher-control');
    const label = byId('registration-voucher-use-label');
    const checkbox = byId('booking-registration-voucher-use');
    const progress = byId('registration-voucher-progress');
    if (!control || !label || !checkbox || !progress) return;
    const state = getRegistrationPromoState();
    const hasVoucher = Boolean(registrationVoucher && selectedUserId && !selectedUserId.startsWith('guest_'));
    control.classList.toggle('hidden', !hasVoucher);
    if (!hasVoucher) {
        useRegistrationVoucher = false;
        checkbox.checked = false;
        return;
    }
    label.classList.toggle('hidden', !state.available);
    progress.textContent = state.message;
    if (!state.available) {
        useRegistrationVoucher = false;
        checkbox.checked = false;
    } else {
        checkbox.checked = useRegistrationVoucher;
    }
}

function calculateCheckoutDiscounts() {
    const lines = Array.from(bookingCart.values());
    const units = lines.flatMap(line => {
        const details = getCartLineDetails(line);
        return Array.from({ length: line.quantity }, (_, index) => ({
            lineKey: line.key,
            index,
            line,
            details,
            priceCents: details.priceCents
        }));
    });
    const discounts = new Map(lines.map(line => [line.key, Array(line.quantity).fill(0)]));
    const voucher = achievementVouchers.find(item => item.id === selectedRewardVoucherId && item.status === 'available');
    let voucherUnit = null;
    let voucherDiscountCents = 0;
    let registrationVoucherUnit = null;
    let error = '';

    if (selectedRewardVoucherId && !voucher) {
        error = 'Der ausgewählte Gutschein ist nicht mehr verfügbar.';
    } else if (voucher) {
        voucherUnit = units.find(unit =>
            unit.line.kind === 'drink' &&
            unit.line.issueType === 'single' &&
            unit.line.id === voucher.drinkId &&
            unit.priceCents > 0
        ) || null;
        if (!voucherUnit) {
            error = `Lege ein Einzelkauf-Getränk „${drinks.find(drink => drink.id === voucher.drinkId)?.name || 'des Gutscheins'}“ in den Warenkorb.`;
        } else if (voucher.rewardType === 'freeDrink') {
            voucherDiscountCents = voucherUnit.priceCents;
        } else if (voucher.rewardType === 'discount' && voucher.discountType === 'percent') {
            voucherDiscountCents = Math.min(voucherUnit.priceCents, Math.round(voucherUnit.priceCents * Number(voucher.discountValue) / 100));
        } else if (voucher.rewardType === 'discount' && voucher.discountType === 'amount') {
            voucherDiscountCents = Math.min(voucherUnit.priceCents, Number(voucher.discountValueCents) || 0);
        } else {
            error = 'Der Gutschein enthält ungültige Rabattdaten.';
        }
        if (voucherDiscountCents <= 0 && !error) error = 'Der Gutschein kann auf dieses Getränk nicht angewendet werden.';
    }

    const registrationPromo = getRegistrationPromoState();
    if (useRegistrationVoucher && !registrationPromo.available) {
        error ||= registrationPromo.message || 'Der Registrierungsgutschein ist nicht verfügbar.';
    } else if (useRegistrationVoucher) {
        registrationVoucherUnit = units.find(unit =>
            unit.line.kind === 'drink' &&
            unit.line.issueType === 'single' &&
            unit.details.alcoholFree &&
            unit.priceCents > 0 &&
            !(voucherUnit && unit.lineKey === voucherUnit.lineKey && unit.index === voucherUnit.index)
        ) || null;
        if (!registrationVoucherUnit) {
            error ||= 'Lege ein kostenpflichtiges Einzelkauf-Getränk, das als alkoholfrei markiert ist, in den Warenkorb.';
        }
    }

    if (voucherUnit && voucherDiscountCents > 0) {
        discounts.get(voucherUnit.lineKey)[voucherUnit.index] += voucherDiscountCents;
    }
    if (registrationVoucherUnit) {
        discounts.get(registrationVoucherUnit.lineKey)[registrationVoucherUnit.index] += registrationVoucherUnit.priceCents;
    }

    const scope = byId('booking-discount-scope').value;
    const manualUnits = units.filter(unit =>
        unit.priceCents > 0 &&
        (scope !== 'selected' || selectedDiscountLineKeys.has(unit.lineKey)) &&
        !(voucherUnit && unit.lineKey === voucherUnit.lineKey && unit.index === voucherUnit.index) &&
        !(registrationVoucherUnit && unit.lineKey === registrationVoucherUnit.lineKey && unit.index === registrationVoucherUnit.index)
    );
    const eligibleCents = manualUnits.reduce((sum, unit) => sum + unit.priceCents, 0);
    const rawValue = byId('booking-discount-value').value.trim();
    let manualDiscountCents = 0;
    if (rawValue && eligibleCents > 0) {
        if (byId('booking-discount-type').value === 'percent') {
            const percent = Number(rawValue.replace(',', '.'));
            if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
                error ||= 'Der prozentuale Rabatt muss zwischen 0 und 100 liegen.';
            } else {
                manualDiscountCents = Math.round(eligibleCents * percent / 100);
            }
        } else {
            const amountCents = parseEuroCents(rawValue);
            if (!Number.isInteger(amountCents) || amountCents < 0) {
                error ||= 'Gib einen gültigen Rabatt in Euro ein.';
            } else {
                manualDiscountCents = Math.min(eligibleCents, amountCents);
            }
        }
    } else if (rawValue && !eligibleCents && Number(rawValue.replace(',', '.')) > 0) {
        error ||= 'Für den Rabatt gibt es keine kostenpflichtigen ausgewählten Artikel.';
    }

    if (manualDiscountCents > 0 && manualUnits.length) {
        const allocation = manualUnits.map(unit => {
            const exact = manualDiscountCents * unit.priceCents / eligibleCents;
            return { ...unit, discountCents: Math.floor(exact), remainder: exact % 1 };
        });
        let centsLeft = manualDiscountCents - allocation.reduce((sum, unit) => sum + unit.discountCents, 0);
        allocation.sort((first, second) => second.remainder - first.remainder);
        for (let index = 0; centsLeft > 0; index += 1, centsLeft -= 1) {
            allocation[index % allocation.length].discountCents += 1;
        }
        allocation.forEach(unit => {
            discounts.get(unit.lineKey)[unit.index] += unit.discountCents;
        });
    }

    const subtotalCents = units.reduce((sum, unit) => sum + unit.priceCents, 0);
    const discountCents = Array.from(discounts.values()).flat().reduce((sum, value) => sum + value, 0);
    return {
        discounts,
        subtotalCents,
        discountCents,
        totalCents: Math.max(0, subtotalCents - discountCents),
        voucher,
        voucherUnit,
        voucherDiscountCents,
        registrationVoucher: useRegistrationVoucher ? registrationVoucher : null,
        registrationVoucherUnit,
        error
    };
}

function renderAchievementVouchers() {
    const select = byId('booking-reward-voucher');
    if (!select) return;
    const available = achievementVouchers.filter(voucher => voucher.status === 'available');
    const previous = selectedRewardVoucherId;
    select.innerHTML = '<option value="">Keinen Gutschein verwenden</option>' + available.map(voucher => {
        const drinkName = drinks.find(drink => drink.id === voucher.drinkId)?.name || 'Getränk';
        const reward = voucher.rewardType === 'freeDrink'
            ? `Gratis: ${drinkName}`
            : voucher.discountType === 'percent'
                ? `${voucher.discountValue}% auf ${drinkName}`
                : `${formatEuro(voucher.discountValueCents)} Rabatt auf ${drinkName}`;
        return `<option value="${escapeHtml(voucher.id)}">${escapeHtml(voucher.achievementName || 'Auszeichnung')} · ${escapeHtml(reward)}</option>`;
    }).join('');
    selectedRewardVoucherId = available.some(voucher => voucher.id === previous) ? previous : '';
    select.value = selectedRewardVoucherId;
}

function subscribeAchievementVouchers() {
    voucherUnsubscribe?.();
    voucherUnsubscribe = null;
    achievementVouchers = [];
    if (!isAdmin || !selectedUserId || selectedUserId.startsWith('guest_')) {
        renderAchievementVouchers();
        renderCart();
        return;
    }
    voucherUnsubscribe = onSnapshot(
        query(collection(db, 'achievementVouchers'), where('userId', '==', selectedUserId)),
        snapshot => {
            achievementVouchers = snapshot.docs.map(voucherDoc => ({ id: voucherDoc.id, ...voucherDoc.data() }));
            renderAchievementVouchers();
            renderCart();
        },
        error => {
            console.error('Gutscheine konnten nicht geladen werden:', error);
            setStatus('booking-discount-status', `Gutscheine konnten nicht geladen werden: ${error.message}`, 'error');
        }
    );
}

function subscribeRegistrationVoucher() {
    registrationVoucherUnsubscribe?.();
    registrationVoucherUnsubscribe = null;
    registrationVoucher = null;
    useRegistrationVoucher = false;
    if (!isAdmin || !selectedUserId || selectedUserId.startsWith('guest_')) {
        renderRegistrationVoucher();
        renderCart();
        return;
    }
    registrationVoucherUnsubscribe = onSnapshot(
        doc(db, 'registrationVouchers', selectedUserId),
        snapshot => {
            registrationVoucher = snapshot.exists()
                ? { id: snapshot.id, ...snapshot.data() }
                : null;
            renderRegistrationVoucher();
            renderCart();
        },
        error => {
            console.error('Registrierungsbonus konnte nicht geladen werden:', error);
            setStatus('booking-discount-status', `Registrierungsbonus konnte nicht geladen werden: ${error.message}`, 'error');
        }
    );
}

function selectRewardVoucher(voucherId) {
    selectedRewardVoucherId = voucherId;
    const voucher = achievementVouchers.find(item => item.id === voucherId && item.status === 'available');
    if (voucher) {
        Array.from(bookingCart.values())
            .filter(line => line.kind === 'drink' && line.id === voucher.drinkId && line.issueType === 'flatRate')
            .forEach(line => {
                bookingCart.delete(line.key);
                selectedDiscountLineKeys.delete(line.key);
                const replacement = { ...line, key: ['drink', line.id, 'single', ''].join(':'), issueType: 'single', purchaseId: '' };
                const existing = bookingCart.get(replacement.key);
                replacement.quantity += existing?.quantity || 0;
                bookingCart.set(replacement.key, replacement);
            });
    }
    renderCart();
}

function renderCart() {
    renderRegistrationVoucher();
    const lines = Array.from(bookingCart.values());
    const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);
    const checkout = calculateCheckoutDiscounts();
    const activeLineKeys = new Set(lines.map(line => line.key));
    Array.from(selectedDiscountLineKeys).forEach(key => {
        if (!activeLineKeys.has(key)) selectedDiscountLineKeys.delete(key);
    });
    byId('booking-cart-list').innerHTML = lines.length
        ? lines.map(line => {
            const details = getCartLineDetails(line);
            const typeLabel = line.kind === 'flatRate'
                ? 'Flatrate'
                : ({ single: 'Einzelkauf', flatRate: 'Flatrate', gift: 'Geschenk' }[line.issueType]);
            const lineDiscounts = checkout.discounts.get(line.key) || [];
            const discountLineCents = lineDiscounts.reduce((sum, value) => sum + value, 0);
            const unitLabel = details.priceCents > 0 && byId('booking-discount-scope').value === 'selected'
                ? `<label class="booking-discount-select"><input type="checkbox" data-discount-line="${escapeHtml(line.key)}" ${selectedDiscountLineKeys.has(line.key) ? 'checked' : ''}> Rabatt anwenden</label>`
                : '';
            return `
                <div class="booking-cart-item ${details.active ? '' : 'unavailable'}">
                    <div class="booking-cart-item-details">
                        <strong>${escapeHtml(details.name)}</strong>
                        <small>${escapeHtml(typeLabel)} · ${formatEuro(details.priceCents)} pro Stück</small>
                        ${discountLineCents ? `<small>Rabatt: −${formatEuro(discountLineCents)}</small>` : ''}
                        ${unitLabel}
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
    byId('booking-cart-total-label').textContent = checkout.discountCents ? 'Zu zahlen' : 'Gesamt';
    byId('booking-cart-total').textContent = formatEuro(checkout.totalCents);
    setStatus('booking-discount-status', checkout.error, 'error');
    byId('confirm-booking-button').disabled = !lines.length || !selectedEventId || !selectedUserId || Boolean(checkout.error);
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

function renderCashSummaryValues(entries) {
    const activeEntries = entries.filter(entry => !isVoided(entry));
    const drinksSold = activeEntries.filter(entry => entry.recordType === 'drinkIssue');
    const flatRatesSold = activeEntries.filter(entry => entry.recordType === 'flatRatePurchase');
    const discountCents = activeEntries.reduce((sum, entry) => sum + (Number(entry.checkoutDiscountCents) || 0), 0);
    const incomeCents = activeEntries.reduce((sum, entry) =>
        sum + Math.max(0, (Number(entry.chargedCents) || 0) - (Number(entry.checkoutDiscountCents) || 0)), 0
    );
    const costedDrinks = drinksSold.filter(entry => getEntryCostMilliEuros(entry) !== null);
    const knownCostMilliEuros = costedDrinks.reduce((sum, entry) =>
        sum + getEntryCostMilliEuros(entry), 0);
    const missingCosts = drinksSold.length - costedDrinks.length;
    const netMilliEuros = incomeCents * 10 - knownCostMilliEuros;

    return `
        <div class="cash-summary-metric"><strong>${formatEuro(incomeCents)}</strong><span>Einnahmen nach Rabatten</span></div>
        <div class="cash-summary-metric"><strong>${formatEuro(discountCents)}</strong><span>Rabatte</span></div>
        <div class="cash-summary-metric"><strong>${drinksSold.length}</strong><span>Getränke ausgegeben</span></div>
        <div class="cash-summary-metric"><strong>${flatRatesSold.length}</strong><span>Flatrates verkauft</span></div>
        <div class="cash-summary-metric">
            <strong>${formatEuroMilliEuros(netMilliEuros)}</strong>
            <span>Überschuss nach bekannten Getränkekosten</span>
            <small>${missingCosts ? `${missingCosts} Getränke ohne hinterlegte Kosten` : 'Kosten für alle Getränke hinterlegt'}</small>
        </div>
        <p class="cash-cost-disclaimer">Überschuss = Einnahmen minus bekannte Getränkekosten; Steuern und sonstige Kosten sind nicht berücksichtigt.</p>
    `;
}

function getDrinkInventorySummary(drink, now = Date.now()) {
    const stockQuantity = Number(drink.stockQuantity);
    const countedAt = toDate(drink.stockCountedAt);
    if (!Number.isInteger(stockQuantity) || stockQuantity < 0 || !countedAt) {
        return { counted: false, currentStock: null, usedInForecast: 0, daysObserved: 90 };
    }

    const drinkIssues = ledgerEntries.filter(entry =>
        entry.recordType === 'drinkIssue' &&
        entry.drinkId === drink.id &&
        !isVoided(entry)
    );
    const usedSinceCount = drinkIssues.filter(entry => {
        const issuedAt = toDate(entry.createdAt);
        return issuedAt && issuedAt > countedAt;
    }).length;
    const cutoff = now - 90 * 24 * 60 * 60 * 1000;
    const createdAt = toDate(drink.createdAt);
    const observedSince = Math.max(cutoff, createdAt?.getTime() || cutoff);
    const daysObserved = Math.max(1, (now - observedSince) / (24 * 60 * 60 * 1000));
    const usedInForecast = drinkIssues.filter(entry => {
        const issuedAt = toDate(entry.createdAt);
        return issuedAt && issuedAt.getTime() >= observedSince && issuedAt.getTime() <= now;
    }).length;

    return {
        counted: true,
        currentStock: stockQuantity - usedSinceCount,
        usedInForecast,
        daysObserved
    };
}

function renderInventoryManagement() {
    const container = byId('inventory-list');
    if (!container) return;
    const sortedDrinks = drinks.slice().sort((first, second) =>
        (first.name || '').localeCompare(second.name || '', 'de')
    );
    if (!sortedDrinks.length) {
        container.innerHTML = '<p class="admin-empty-state">Es sind noch keine Getränke angelegt.</p>';
        return;
    }

    const now = Date.now();
    container.innerHTML = sortedDrinks.map(drink => {
        const inventory = getDrinkInventorySummary(drink, now);
        const unit = drink.stockUnit || 'Stück';
        const currentLabel = !inventory.counted
            ? 'Noch keine Inventur erfasst'
            : inventory.currentStock < 0
                ? `${Math.abs(inventory.currentStock)} ${escapeHtml(unit)} unter Soll · bitte Bestand prüfen`
                : `${inventory.currentStock} ${escapeHtml(unit)} verfügbar`;
        const averagePerDay = inventory.usedInForecast / inventory.daysObserved;
        const forecast = !inventory.counted
            ? 'Nach der ersten Inventur verfügbar'
            : inventory.currentStock <= 0
                ? 'Bestand aufgebraucht · bitte neu zählen'
                : inventory.usedInForecast === 0
                    ? 'Keine Ausgaben im Beobachtungszeitraum'
                    : `Reicht voraussichtlich noch ca. ${(inventory.currentStock / averagePerDay).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Tage`;
        const countedAt = toDate(drink.stockCountedAt);
        const currentInput = inventory.counted ? Math.max(0, inventory.currentStock) : '';
        return `
            <article class="inventory-stock-row ${drink.active === false ? 'inactive' : ''}">
                <div class="inventory-stock-details">
                    <h4>${escapeHtml(drink.name)}${drink.active === false ? ' · archiviert' : ''}</h4>
                    <strong>${currentLabel}</strong>
                    <small>${forecast}</small>
                    <small>${inventory.counted
                        ? `Ø ${averagePerDay.toLocaleString('de-DE', { maximumFractionDigits: 2 })} ${escapeHtml(unit)} pro Tag · gezählt ${countedAt.toLocaleDateString('de-DE')}`
                        : 'Erfasse den aktuellen Bestand, um die Reichweite zu berechnen.'}</small>
                </div>
                <div class="inventory-stock-controls">
                    <label class="admin-field">
                        <span>Gezählter Bestand</span>
                        <input type="number" min="0" max="1000000" step="1" inputmode="numeric" data-stock-quantity="${escapeHtml(drink.id)}" value="${currentInput}" placeholder="Anzahl">
                    </label>
                    <label class="admin-field">
                        <span>Einheit</span>
                        <input type="text" maxlength="32" data-stock-unit="${escapeHtml(drink.id)}" value="${escapeHtml(unit)}" required>
                    </label>
                    <button type="button" class="admin-primary-button" data-stock-save="${escapeHtml(drink.id)}">Inventur speichern</button>
                </div>
            </article>
        `;
    }).join('');
}

async function handleInventoryAction(event) {
    const button = event.target.closest('[data-stock-save]');
    if (!button) return;
    const drink = drinks.find(item => item.id === button.dataset.stockSave);
    const quantityInput = [...byId('inventory-list').querySelectorAll('[data-stock-quantity]')]
        .find(input => input.dataset.stockQuantity === button.dataset.stockSave);
    const unitInput = [...byId('inventory-list').querySelectorAll('[data-stock-unit]')]
        .find(input => input.dataset.stockUnit === button.dataset.stockSave);
    const quantityValue = quantityInput?.value.trim() || '';
    const stockQuantity = Number(quantityValue);
    const stockUnit = unitInput?.value.trim();
    if (!drink || !quantityValue || !Number.isInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 1000000 || !stockUnit || stockUnit.length > 32) {
        setStatus('inventory-status', 'Gib eine ganze Bestandszahl zwischen 0 und 1.000.000 sowie eine gültige Einheit ein.', 'error');
        return;
    }

    button.disabled = true;
    try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'drinks', drink.id), {
            stockQuantity,
            stockUnit,
            stockCountedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        });
        addCatalogueAudit(batch, 'drink', drink.id, 'updated',
            {
                stockQuantity: Number.isInteger(drink.stockQuantity) ? drink.stockQuantity : null,
                stockUnit: drink.stockUnit || 'Stück'
            },
            { stockQuantity, stockUnit }
        );
        await batch.commit();
        setStatus('inventory-status', `Inventur für „${drink.name}“ gespeichert. Künftige Ausgaben werden automatisch abgezogen.`, 'success');
    } catch (error) {
        console.error('Inventur konnte nicht gespeichert werden:', error);
        setStatus('inventory-status', `Inventur konnte nicht gespeichert werden: ${error.message}`, 'error');
    } finally {
        button.disabled = false;
    }
}

function ingredientIsInUse(ingredientId) {
    return !drinksLoaded || !ledgerEntriesLoaded || drinks.some(drink =>
        Array.isArray(drink.ingredientRecipe) &&
        drink.ingredientRecipe.some(component => component.ingredientId === ingredientId)
    ) || ledgerEntries.some(entry =>
        !isVoided(entry) &&
        Array.isArray(entry.ingredientConsumption) &&
        entry.ingredientConsumption.some(component =>
            component.ingredientId === ingredientId && component.stockMode === 'auto'
        )
    );
}

function renderIngredientInventory() {
    const container = byId('ingredient-inventory-list');
    if (!container) return;
    const sortedIngredients = drinkIngredients.slice().sort((first, second) =>
        (first.name || '').localeCompare(second.name || '', 'de')
    );
    if (!sortedIngredients.length) {
        container.innerHTML = '<p class="admin-empty-state">Noch keine Bestandteile angelegt.</p>';
        return;
    }

    container.innerHTML = sortedIngredients.map(ingredient => {
        const remainingMl = Number(ingredient.remainingMl) || 0;
        const bottleCount = remainingMl / ingredient.bottleVolumeMl;
        const costPerMl = ingredient.bottlePriceMilliEuros / ingredient.bottleVolumeMl;
        const inUse = ingredientIsInUse(ingredient.id);
        const stockLabel = remainingMl < 0
            ? `${Math.abs(remainingMl).toLocaleString('de-DE')} ml unter Soll`
            : `${remainingMl.toLocaleString('de-DE')} ml · ca. ${bottleCount.toLocaleString('de-DE', { maximumFractionDigits: 3 })} Flaschen`;
        return `
            <article class="ingredient-stock-row ${remainingMl < 0 ? 'below-target' : ''}">
                <div class="ingredient-stock-details">
                    <h4>${escapeHtml(ingredient.name)}</h4>
                    <strong>${stockLabel}</strong>
                    <small>${formatEuroMilliEuros(ingredient.bottlePriceMilliEuros)} pro Flasche · ${ingredient.bottleVolumeMl.toLocaleString('de-DE')} ml · ${formatEuroMilliEuros(costPerMl)} / ml</small>
                    <small>Abbuchung: ${ingredient.stockMode === 'auto' ? 'automatisch bei Getränkeausgabe' : 'manuell im Lager'}</small>
                </div>
                <div class="ingredient-stock-actions">
                    <button type="button" class="admin-secondary-button" data-ingredient-action="edit" data-ingredient-id="${escapeHtml(ingredient.id)}">Bearbeiten</button>
                    <button type="button" class="admin-danger-button" data-ingredient-action="delete" data-ingredient-id="${escapeHtml(ingredient.id)}" ${inUse ? 'disabled title="Bestandteil wird noch von einem Getränk oder einer offenen Buchung verwendet."' : ''}>Löschen</button>
                </div>
            </article>
        `;
    }).join('');
}

function ingredientSnapshot(ingredient) {
    return {
        name: ingredient.name,
        bottlePriceMilliEuros: ingredient.bottlePriceMilliEuros,
        bottleVolumeMl: ingredient.bottleVolumeMl,
        remainingMl: ingredient.remainingMl,
        stockMode: ingredient.stockMode
    };
}

function addIngredientAudit(batch, ingredientId, action, before, after) {
    const auditRef = doc(collection(db, 'beverageAuditLogs'));
    batch.set(auditRef, {
        type: 'ingredient',
        itemId: ingredientId,
        action,
        before: before || null,
        after: after || null,
        recordedBy: currentUser.uid,
        recordedByName: currentUserName(),
        createdAt: serverTimestamp()
    });
}

async function saveDrinkIngredient(event) {
    event.preventDefault();
    const name = byId('ingredient-name-input').value.trim();
    const bottlePriceMilliEuros = parseEuroMilliEuros(byId('ingredient-price-input').value);
    const bottleVolumeMl = Number(byId('ingredient-volume-input').value);
    const bottleCount = Number(byId('ingredient-bottles-input').value);
    const stockMode = byId('ingredient-stock-mode-input').value;
    const remainingMl = Math.round(bottleCount * bottleVolumeMl);
    if (!name || name.length > 100 ||
        !Number.isInteger(bottlePriceMilliEuros) || bottlePriceMilliEuros < 0 || bottlePriceMilliEuros > 1000000000 ||
        !Number.isInteger(bottleVolumeMl) || bottleVolumeMl < 1 || bottleVolumeMl > 1000000 ||
        !Number.isFinite(bottleCount) || bottleCount < 0 || bottleCount > 1000000 ||
        !Number.isSafeInteger(remainingMl) || remainingMl > 1000000000 ||
        !['auto', 'manual'].includes(stockMode)) {
        setStatus('ingredient-status', 'Gib einen Namen, gültigen Flaschenpreis, eine Füllmenge und eine passende Flaschenanzahl ein.', 'error');
        return;
    }

    const existing = drinkIngredients.find(ingredient => ingredient.id === editingDrinkIngredientId);
    const ingredientRef = existing
        ? doc(db, 'drinkIngredients', existing.id)
        : doc(collection(db, 'drinkIngredients'));
    const after = {
        name,
        bottlePriceMilliEuros,
        bottleVolumeMl,
        remainingMl,
        stockMode
    };
    const nextIngredients = existing
        ? drinkIngredients.map(ingredient => ingredient.id === existing.id ? { ...ingredient, ...after } : ingredient)
        : [...drinkIngredients, { id: ingredientRef.id, ...after }];
    const costChanged = !existing ||
        existing.bottlePriceMilliEuros !== bottlePriceMilliEuros ||
        existing.bottleVolumeMl !== bottleVolumeMl;
    const affectedDrinks = costChanged ? drinks.filter(drink =>
        Array.isArray(drink.ingredientRecipe) &&
        drink.ingredientRecipe.some(component => component.ingredientId === ingredientRef.id)
    ) : [];
    const drinkCostUpdates = affectedDrinks.map(drink => ({
        drink,
        costMilliEuros: calculateIngredientRecipeCost(drink.ingredientRecipe, nextIngredients)
    }));
    const uncalculableDrink = drinkCostUpdates.find(update => update.costMilliEuros === null);
    if (uncalculableDrink) {
        setStatus('ingredient-status', `Die Bestandteile von „${uncalculableDrink.drink.name}“ können nicht vollständig berechnet werden.`, 'error');
        return;
    }
    if (drinkCostUpdates.length > 249) {
        setStatus('ingredient-status', 'Die Preisänderung würde mehr als 500 Firestore-Schreibvorgänge auslösen. Reduziere zuerst die Zahl der zugeordneten Getränke.', 'error');
        return;
    }
    const batch = writeBatch(db);
    if (existing) {
        batch.update(ingredientRef, { ...after, updatedAt: serverTimestamp() });
    } else {
        batch.set(ingredientRef, { ...after, createdAt: serverTimestamp() });
    }
    drinkCostUpdates.forEach(({ drink, costMilliEuros }) => {
        batch.update(doc(db, 'drinks', drink.id), {
            costCents: deleteField(),
            costMilliEuros,
            updatedAt: serverTimestamp()
        });
        addCatalogueAudit(batch, 'drink', drink.id, 'updated',
            catalogueSnapshot('drink', drink.id, drink.name, drink.priceCents, drink.active !== false, [], getDrinkCostMilliEuros(drink), drink.alcoholFree),
            catalogueSnapshot('drink', drink.id, drink.name, drink.priceCents, drink.active !== false, [], costMilliEuros, drink.alcoholFree, drink.ingredientRecipe));
    });
    addIngredientAudit(batch, ingredientRef.id, existing ? 'updated' : 'created',
        existing ? ingredientSnapshot(existing) : null,
        after);

    const saveButton = byId('save-ingredient-button');
    saveButton.disabled = true;
    try {
        await batch.commit();
        resetDrinkIngredientForm();
        setStatus('ingredient-status', existing ? 'Bestandteil wurde aktualisiert.' : 'Bestandteil wurde hinzugefügt.', 'success');
    } catch (error) {
        console.error('Bestandteil konnte nicht gespeichert werden:', error);
        setStatus('ingredient-status', `Bestandteil konnte nicht gespeichert werden: ${error.message}`, 'error');
    } finally {
        saveButton.disabled = false;
    }
}

function editDrinkIngredient(ingredient) {
    editingDrinkIngredientId = ingredient.id;
    byId('ingredient-name-input').value = ingredient.name || '';
    byId('ingredient-price-input').value = (ingredient.bottlePriceMilliEuros / 1000).toFixed(3);
    byId('ingredient-volume-input').value = ingredient.bottleVolumeMl;
    byId('ingredient-bottles-input').value = Math.max(0, ingredient.remainingMl / ingredient.bottleVolumeMl)
        .toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
    byId('ingredient-stock-mode-input').value = ingredient.stockMode || 'manual';
    byId('ingredient-form-heading').textContent = 'Bestandteil bearbeiten';
    byId('save-ingredient-button').textContent = 'Änderungen speichern';
    byId('cancel-ingredient-edit-button').classList.remove('hidden');
    byId('ingredient-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetDrinkIngredientForm() {
    editingDrinkIngredientId = '';
    byId('ingredient-form').reset();
    byId('ingredient-form-heading').textContent = 'Bestandteil hinzufügen';
    byId('save-ingredient-button').textContent = 'Bestandteil speichern';
    byId('cancel-ingredient-edit-button').classList.add('hidden');
}

async function handleDrinkIngredientAction(event) {
    const button = event.target.closest('[data-ingredient-action]');
    if (!button) return;
    const ingredient = getIngredientById(button.dataset.ingredientId);
    if (!ingredient) return;
    if (button.dataset.ingredientAction === 'edit') return editDrinkIngredient(ingredient);
    if (button.dataset.ingredientAction !== 'delete') return;
    if (ingredientIsInUse(ingredient.id)) {
        setStatus('ingredient-status', 'Dieser Bestandteil wird noch in einem Getränkerezept oder einer offenen Abbuchung verwendet.', 'error');
        return;
    }
    if (!window.confirm(`„${ingredient.name}“ wirklich aus dem Lager löschen?`)) return;
    const batch = writeBatch(db);
    batch.delete(doc(db, 'drinkIngredients', ingredient.id));
    addIngredientAudit(batch, ingredient.id, 'deleted', ingredientSnapshot(ingredient), null);
    try {
        await batch.commit();
        setStatus('ingredient-status', `${ingredient.name} wurde gelöscht.`, 'success');
    } catch (error) {
        console.error('Bestandteil konnte nicht gelöscht werden:', error);
        setStatus('ingredient-status', `Bestandteil konnte nicht gelöscht werden: ${error.message}`, 'error');
    }
}

function renderFinanceEventOptions() {
    const select = byId('finance-event-select');
    if (!select) return;
    const previousValue = select.value;
    const options = invitations
        .slice()
        .sort((first, second) => (getInvitationDate(second)?.getTime() || 0) - (getInvitationDate(first)?.getTime() || 0))
        .map(invitation => `<option value="${escapeHtml(invitation.id)}">${escapeHtml(getInvitationName(invitation))}</option>`)
        .join('');
    select.innerHTML = '<option value="">Alle Hüttenfeste</option>' + options;
    select.value = invitations.some(invitation => invitation.id === previousValue) ? previousValue : '';
}

function renderFinancialOverview() {
    const allTime = byId('finance-all-time-summary');
    const eventSummary = byId('finance-event-summary');
    const purchasesSummary = byId('finance-purchases-summary');
    if (!allTime || !eventSummary || !purchasesSummary) return;

    allTime.innerHTML = renderCashSummaryValues(ledgerEntries);
    renderFinanceEventChart();
    const eventId = byId('finance-event-select').value;
    const eventEntries = eventId
        ? ledgerEntries.filter(entry => entry.invitationId === eventId)
        : ledgerEntries;
    eventSummary.innerHTML = renderCashSummaryValues(eventEntries);

    const plannedCents = shoppingItems.reduce((sum, item) =>
        sum + (Number.isInteger(item.priceCents) ? item.priceCents : 0), 0);
    const purchasedItems = shoppingItems.filter(item => item.purchased);
    const purchasedCents = purchasedItems.reduce((sum, item) =>
        sum + (Number.isInteger(item.priceCents) ? item.priceCents : 0), 0);
    const countedDrinks = drinks
        .map(drink => ({ drink, inventory: getDrinkInventorySummary(drink) }))
        .filter(item => item.inventory.counted);
    const knownInventoryValue = countedDrinks.reduce((sum, item) => {
        const cost = getDrinkCostMilliEuros(item.drink);
        return sum + (cost !== null ? Math.max(0, item.inventory.currentStock) * cost : 0);
    }, 0);
    const missingInventoryCosts = countedDrinks.filter(item => getDrinkCostMilliEuros(item.drink) === null).length;
    purchasesSummary.innerHTML = `
        <div class="cash-summary-metric"><strong>${formatEuro(purchasedCents)}</strong><span>Als gekauft markiert</span></div>
        <div class="cash-summary-metric"><strong>${formatEuro(plannedCents)}</strong><span>Einkaufsliste gesamt</span></div>
        <div class="cash-summary-metric"><strong>${formatEuroMilliEuros(knownInventoryValue)}</strong><span>Bekannter Warenwert im Lager</span><small>${missingInventoryCosts ? `Kosten fehlen bei ${missingInventoryCosts} gezählten Getränken` : 'Nur gezählte Bestände mit hinterlegten Stückkosten'}</small></div>
    `;
}

function renderFinanceEventChart() {
    const container = byId('finance-event-chart');
    if (!container) return;
    const events = invitations.map(invitation => {
        const eventEntries = ledgerEntries.filter(entry =>
            entry.invitationId === invitation.id && !isVoided(entry));
        const incomeCents = eventEntries.reduce((sum, entry) =>
            sum + Math.max(0, (Number(entry.chargedCents) || 0) - (Number(entry.checkoutDiscountCents) || 0)), 0);
        const costMilliEuros = eventEntries
            .filter(entry => entry.recordType === 'drinkIssue')
            .reduce((sum, entry) => sum + (getEntryCostMilliEuros(entry) || 0), 0);
        return { invitation, incomeCents, costMilliEuros };
    }).sort((first, second) =>
        (getInvitationDate(first.invitation)?.getTime() || 0) -
        (getInvitationDate(second.invitation)?.getTime() || 0)
    );
    if (!events.length) {
        container.innerHTML = '<p class="admin-empty-state">Noch keine Hüttenfeste vorhanden.</p>';
        return;
    }

    const maxValue = Math.max(1, ...events.flatMap(event => [
        event.incomeCents * 10,
        event.costMilliEuros
    ]));
    container.innerHTML = `
        <div class="finance-chart-legend">
            <span><i class="finance-chart-income" aria-hidden="true"></i>Einnahmen</span>
            <span><i class="finance-chart-cost" aria-hidden="true"></i>Bekannte Getränkekosten</span>
        </div>
        <div class="finance-chart-scroll">
            <div class="finance-chart-columns">
                ${events.map(({ invitation, incomeCents, costMilliEuros }) => `
                    <div class="finance-chart-event" aria-label="${escapeHtml(getInvitationName(invitation))}: Einnahmen ${escapeHtml(formatEuro(incomeCents))}, bekannte Getränkekosten ${escapeHtml(formatEuroMilliEuros(costMilliEuros))}">
                        <div class="finance-chart-bars">
                            <span class="finance-chart-bar finance-chart-income" style="--bar-height:${incomeCents ? Math.max(3, incomeCents * 1000 / maxValue) : 0}%" title="Einnahmen ${escapeHtml(formatEuro(incomeCents))}"></span>
                            <span class="finance-chart-bar finance-chart-cost" style="--bar-height:${costMilliEuros ? Math.max(3, costMilliEuros * 100 / maxValue) : 0}%" title="Bekannte Getränkekosten ${escapeHtml(formatEuroMilliEuros(costMilliEuros))}"></span>
                        </div>
                        <div class="finance-chart-values" aria-hidden="true">
                            <span class="finance-chart-value-income">${formatEuro(incomeCents)}</span>
                            <span class="finance-chart-value-cost">${formatEuroMilliEuros(costMilliEuros)}</span>
                        </div>
                        <span class="finance-chart-event-label">${escapeHtml(getInvitationName(invitation))}</span>
                    </div>
                `).join('')}
            </div>
        </div>
    `;
}

function renderCashSummaries() {
    byId('cash-all-time-summary').innerHTML = renderCashSummaryValues(ledgerEntries);

    const invitation = selectedInvitation();
    const title = byId('cash-event-summary-title');
    const summary = byId('cash-event-summary');
    if (!invitation) {
        title.textContent = 'Ausgewähltes Hüttenfest';
        summary.innerHTML = '<p class="admin-empty-state">Wähle ein Hüttenfest aus.</p>';
        renderFinancialOverview();
        return;
    }

    const selectedDay = byId('booking-day-filter').value;
    const entries = ledgerEntries
        .filter(entry => entry.invitationId === invitation.id)
        .filter(entry => !selectedDay || (toDate(entry.createdAt) && dateKey(toDate(entry.createdAt)) === selectedDay));
    const dayLabel = selectedDay
        ? new Date(`${selectedDay}T00:00:00`).toLocaleDateString('de-DE')
        : 'Alle Tage';
    title.textContent = `${getInvitationName(invitation)} · ${dayLabel}`;
    summary.innerHTML = renderCashSummaryValues(entries);
    renderFinancialOverview();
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
                                <strong class="booking-ledger-price">${formatEuro(Math.max(0, (Number(entry.chargedCents) || 0) - (Number(entry.checkoutDiscountCents) || 0)))}</strong>
                                ${!isVoided(entry) ? `<button type="button" class="admin-danger-button" data-void-entry="${escapeHtml(entry.id)}">Stornieren</button>` : ''}
                            </article>
                        `;
                    }).join('')}
                </div>
            </section>
        `;
    }).join('');
}

function renderDrinkIngredientRecipe() {
    const container = byId('drink-ingredient-recipe-list');
    if (!container) return;
    const options = drinkIngredients
        .slice()
        .sort((first, second) => first.name.localeCompare(second.name, 'de'));
    container.innerHTML = drinkIngredientRecipeDraft.map((component, index) => `
        <div class="drink-ingredient-recipe-row">
            <label class="admin-field">
                <span>Bestandteil</span>
                <select data-drink-ingredient-index="${index}" data-drink-ingredient-field="ingredientId" required>
                    <option value="">Bestandteil auswählen</option>
                    ${options.map(ingredient => `
                        <option value="${escapeHtml(ingredient.id)}" ${component.ingredientId === ingredient.id ? 'selected' : ''}>
                            ${escapeHtml(ingredient.name)} · ${formatEuroMilliEuros(ingredient.bottlePriceMilliEuros)} / ${ingredient.bottleVolumeMl} ml
                        </option>
                    `).join('')}
                </select>
            </label>
            <label class="admin-field">
                <span>Menge pro Getränk (ml)</span>
                <input type="number" min="1" max="1000000" step="1" inputmode="numeric"
                    data-drink-ingredient-index="${index}" data-drink-ingredient-field="amountMl"
                    value="${escapeHtml(component.amountMl)}" required>
            </label>
            <button type="button" class="admin-secondary-button" data-remove-drink-ingredient="${index}">Entfernen</button>
        </div>
    `).join('');
    updateDrinkIngredientCostPreview();
}

function updateDrinkIngredientCostPreview() {
    const costInput = byId('drink-cost-input');
    const preview = byId('drink-ingredient-cost-preview');
    if (!costInput || !preview) return;
    const hasRecipe = drinkIngredientRecipeDraft.length > 0;
    costInput.readOnly = hasRecipe;
    if (!hasRecipe) {
        preview.textContent = 'Ohne Bestandteile kannst du die Herstellungskosten manuell hinterlegen.';
        return;
    }

    const recipe = drinkIngredientRecipeDraft.map(component => ({
        ingredientId: component.ingredientId,
        amountMl: Number(component.amountMl)
    }));
    const cost = calculateIngredientRecipeCost(recipe);
    if (cost === null) {
        preview.textContent = 'Wähle für jede Zeile einen vorhandenen Bestandteil und eine gültige Milliliter-Menge.';
        return;
    }
    costInput.value = (cost / 1000).toFixed(3);
    preview.textContent = `Automatisch berechnete Herstellungskosten: ${formatEuroMilliEuros(cost)} pro Getränk.`;
}

function addDrinkIngredientRecipeRow() {
    if (!drinkIngredients.length) {
        setCatalogueStatus('Lege zuerst im Lager einen Bestandteil an.', 'error');
        return;
    }
    if (drinkIngredientRecipeDraft.length >= 20) {
        setCatalogueStatus('Ein Getränk kann höchstens 20 Bestandteile enthalten.', 'error');
        return;
    }
    const usedIds = new Set(drinkIngredientRecipeDraft.map(component => component.ingredientId).filter(Boolean));
    const nextIngredient = drinkIngredients.find(ingredient => !usedIds.has(ingredient.id)) || drinkIngredients[0];
    drinkIngredientRecipeDraft.push({ ingredientId: nextIngredient.id, amountMl: '' });
    renderDrinkIngredientRecipe();
}

function handleDrinkIngredientRecipeAction(event) {
    const button = event.target.closest('[data-remove-drink-ingredient]');
    if (!button) return;
    const index = Number(button.dataset.removeDrinkIngredient);
    if (!Number.isInteger(index) || index < 0 || index >= drinkIngredientRecipeDraft.length) return;
    drinkIngredientRecipeDraft.splice(index, 1);
    if (!drinkIngredientRecipeDraft.length) byId('drink-cost-input').value = '';
    renderDrinkIngredientRecipe();
}

function handleDrinkIngredientRecipeChange(event) {
    const field = event.target.closest('[data-drink-ingredient-field]');
    if (!field) return;
    const index = Number(field.dataset.drinkIngredientIndex);
    if (!Number.isInteger(index) || !drinkIngredientRecipeDraft[index]) return;
    drinkIngredientRecipeDraft[index][field.dataset.drinkIngredientField] =
        field.dataset.drinkIngredientField === 'amountMl' ? field.value.trim() : field.value;
    updateDrinkIngredientCostPreview();
}

function buildPersonalEventSummary(userId, invitation, eventEntries) {
    const userEntries = eventEntries.filter(entry => entry.userId === userId && !isVoided(entry));
    const drinksIssued = userEntries.filter(entry => entry.recordType === 'drinkIssue');
    const flatRatesBought = userEntries.filter(entry => entry.recordType === 'flatRatePurchase');
    const spentCents = userEntries.reduce((sum, entry) =>
        sum + Math.max(0, (Number(entry.chargedCents) || 0) - (Number(entry.checkoutDiscountCents) || 0)), 0
    );
    const itemCounts = new Map();
    userEntries.forEach(entry => {
        const name = entry.recordType === 'flatRatePurchase' ? entry.flatRateName : entry.drinkName;
        if (name) itemCounts.set(name, (itemCounts.get(name) || 0) + 1);
    });
    const items = Array.from(itemCounts, ([name, count]) => `${count}× ${name}`);
    const itemSummary = items.length
        ? `${items.slice(0, 6).join(', ')}${items.length > 6 ? ` und ${items.length - 6} weitere Artikel` : ''}`
        : 'Keine Artikel gebucht';
    const body = `Deine Fest-Statistik: ${drinksIssued.length} Getränke, ${flatRatesBought.length} Flatrates. ${itemSummary}. Ausgegeben: ${formatEuro(spentCents)}.`;
    return {
        title: `Hüttenfest beendet: ${getInvitationName(invitation)}`,
        body: body.slice(0, 500)
    };
}

async function endSelectedEvent() {
    if (!isAdmin) return;
    const invitation = selectedInvitation();
    if (!invitation) {
        setStatus('cash-status', 'Wähle zuerst ein Hüttenfest aus.', 'error');
        return;
    }

    const invitationRef = doc(db, 'invitations', invitation.id);
    const isAlreadyEnded = Boolean(invitation.endedAt);
    const confirmation = isAlreadyEnded
        ? `Nicht versendete Abschlussberichte für „${getInvitationName(invitation)}“ erneut prüfen und senden? Bereits bestätigte Empfänger werden übersprungen.`
        : `„${getInvitationName(invitation)}“ beenden? Danach sind keine neuen Kassenbuchungen mehr möglich. Teilnehmende mit Zusage erhalten ihre Artikel- und Ausgabenstatistik.`;
    if (!window.confirm(confirmation)) return;

    const button = byId('booking-end-event-button');
    button.disabled = true;
    try {
        if (!isAlreadyEnded) {
            await updateDoc(invitationRef, {
                endedAt: serverTimestamp(),
                endedBy: currentUser.uid
            });
            invitations = invitations.map(item =>
                item.id === invitation.id ? { ...item, endedAt: new Date() } : item
            );
            renderInvitationOptions();
            renderBookingViews();
        }

        const [responsesSnapshot, entriesSnapshot] = await Promise.all([
            getDocs(collection(db, 'invitations', invitation.id, 'responses')),
            getDocs(query(collection(db, 'drinkEntries'), where('invitationId', '==', invitation.id)))
        ]);
        const latestInvitationSnapshot = await getDoc(invitationRef);
        if (!latestInvitationSnapshot.exists()) {
            throw new Error('Das Hüttenfest wurde nicht gefunden.');
        }
        const attendeeIds = responsesSnapshot.docs
            .filter(response => response.data().status === 'yes')
            .map(response => response.id);
        const alreadySent = new Set(Array.isArray(latestInvitationSnapshot.data().summarySentTo)
            ? latestInvitationSnapshot.data().summarySentTo
            : []);
        const pendingIds = attendeeIds.filter(uid => !alreadySent.has(uid));
        if (!pendingIds.length) {
            setStatus('cash-status', attendeeIds.length
                ? 'Hüttenfest beendet. Alle Abschlussberichte für Zusagen wurden bereits übermittelt.'
                : 'Hüttenfest beendet. Es gab keine Zusagen, daher wurde kein Abschlussbericht versendet.',
            'success');
            return;
        }

        const eventEntries = entriesSnapshot.docs.map(entry => ({ id: entry.id, ...entry.data() }));
        let sentCount = 0;
        let skippedCount = 0;
        const deliveryErrors = [];
        for (const [index, uid] of pendingIds.entries()) {
            const report = buildPersonalEventSummary(uid, invitation, eventEntries);
            setStatus('cash-status', `Hüttenfest beendet · Abschlussberichte: ${index + 1}/${pendingIds.length} …`);
            try {
                const result = await dispatchNotifications(
                    currentUser,
                    'eventSummary',
                    [uid],
                    report.title,
                    report.body,
                    { invitationId: invitation.id }
                );
                const recipientErrors = [...(result?.emailErrors || []), ...(result?.pushErrors || [])];
                const delivered = Number(result?.email) > 0 || Number(result?.push) > 0;
                if (delivered) {
                    await updateDoc(invitationRef, {
                        summarySentTo: arrayUnion(uid),
                        summaryLastSentAt: serverTimestamp()
                    });
                    alreadySent.add(uid);
                    sentCount += 1;
                } else {
                    skippedCount += 1;
                }
                recipientErrors.forEach(error => {
                    deliveryErrors.push(typeof error === 'string' ? error : error.message || error.code || 'Unbekannter Versandfehler');
                });
            } catch (error) {
                deliveryErrors.push(`${users.find(user => user.id === uid)?.name || uid}: ${error.message}`);
            }
        }

        if (deliveryErrors.length) {
            setStatus('cash-status', `Hüttenfest beendet. ${sentCount} Bericht(e) über mindestens einen Kanal übermittelt; ${deliveryErrors.length} Versand-/Protokollfehler. Nicht übermittelte Berichte kannst du erneut anstoßen.`, 'error');
        } else {
            setStatus('cash-status', `Hüttenfest beendet. ${sentCount} Bericht(e) übermittelt${skippedCount ? `, ${skippedCount} ohne verfügbaren Kanal übersprungen` : ''}.`, sentCount || skippedCount ? 'success' : 'info');
        }
    } catch (error) {
        console.error('Hüttenfest konnte nicht abgeschlossen werden:', error);
        setStatus('cash-status', `Hüttenfest konnte nicht abgeschlossen werden: ${error.message}`, 'error');
    } finally {
        button.disabled = false;
        updateEventEndButton();
    }
}

function renderBookingViews() {
    if (!isAdmin) return;
    renderProductGrid();
    renderCart();
    renderFavorites();
    renderDayFilter();
    renderCashSummaries();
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
    if (invitation.endedAt) {
        setStatus('cash-status', 'Dieses Hüttenfest wurde bereits beendet. Neue Buchungen sind nicht mehr möglich.', 'error');
        bookingCart.clear();
        renderCart();
        return;
    }

    const checkout = calculateCheckoutDiscounts();
    if (checkout.error) {
        setStatus('cash-status', checkout.error, 'error');
        return;
    }

    const totalQuantity = Array.from(bookingCart.values()).reduce((sum, line) => sum + line.quantity, 0);
    if (totalQuantity > 450) {
        setStatus('cash-status', 'Eine einzelne Buchung kann höchstens 450 Artikel enthalten.', 'error');
        return;
    }
    const eventName = getInvitationName(invitation);
    const personName = userDisplayName(user);
    const recordedByName = currentUserName();
    const entriesCollection = collection(db, 'drinkEntries');
    const entriesToWrite = [];

    for (const line of bookingCart.values()) {
        for (let index = 0; index < line.quantity; index += 1) {
            const entryRef = doc(entriesCollection);
            const checkoutDiscountCents = checkout.discounts.get(line.key)?.[index] || 0;
            if (line.kind === 'flatRate') {
                const rate = flatRates.find(item => item.id === line.id && item.active !== false);
                if (!rate) {
                    setStatus('cash-status', 'Eine Flatrate im Warenkorb ist nicht mehr aktiv.', 'error');
                    return;
                }
                entriesToWrite.push({
                    ref: entryRef,
                    data: {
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
                        checkoutDiscountCents,
                        createdAt: serverTimestamp(),
                        recordedBy: currentUser.uid,
                        recordedByName
                    }
                });
            } else {
                const drink = drinks.find(item => item.id === line.id && item.active !== false);
                if (!drink) {
                    setStatus('cash-status', 'Ein Getränk im Warenkorb ist nicht mehr aktiv.', 'error');
                    return;
                }
                const isVoucherUnit = checkout.voucherUnit?.lineKey === line.key && checkout.voucherUnit.index === index;
                const isRegistrationVoucherUnit = checkout.registrationVoucherUnit?.lineKey === line.key &&
                    checkout.registrationVoucherUnit.index === index;
                const ingredientConsumption = Array.isArray(drink.ingredientRecipe)
                    ? drink.ingredientRecipe.map(component => ({
                        ingredientId: component.ingredientId,
                        amountMl: component.amountMl,
                        stockMode: getIngredientById(component.ingredientId)?.stockMode || 'manual'
                    }))
                    : [];
                entriesToWrite.push({
                    ref: entryRef,
                    data: {
                        recordType: 'drinkIssue',
                        invitationId: selectedEventId,
                        eventName,
                        userId: user.id,
                        userName: personName,
                        drinkId: drink.id,
                        drinkName: drink.name,
                        drinkPriceCents: drink.priceCents,
                        drinkAlcoholFree: drink.alcoholFree === true,
                        ...(Number.isInteger(drink.costMilliEuros)
                            ? { drinkCostMilliEuros: drink.costMilliEuros }
                            : Number.isInteger(drink.costCents)
                                ? { drinkCostCents: drink.costCents }
                                : {}),
                        ...(ingredientConsumption.length ? { ingredientConsumption } : {}),
                        issueType: line.issueType,
                        flatRatePurchaseId: line.issueType === 'flatRate' ? line.purchaseId : null,
                        chargedCents: line.issueType === 'single' ? drink.priceCents : 0,
                        checkoutDiscountCents,
                        ...(isVoucherUnit ? { rewardVoucherId: checkout.voucher.id } : {}),
                        ...(isRegistrationVoucherUnit
                            ? { registrationVoucherId: checkout.registrationVoucher.id }
                            : {}),
                        createdAt: serverTimestamp(),
                        recordedBy: currentUser.uid,
                        recordedByName
                    }
                });
            }
        }
    }

    byId('confirm-booking-button').disabled = true;
    try {
        await runTransaction(db, async transaction => {
            const ingredientIds = [...new Set(entriesToWrite.flatMap(entry =>
                (entry.data.ingredientConsumption || []).map(component => component.ingredientId)
            ))];
            const ingredientSnapshots = await Promise.all(ingredientIds.map(ingredientId =>
                transaction.get(doc(db, 'drinkIngredients', ingredientId))
            ));
            const ingredientDataById = new Map(ingredientSnapshots.map(snapshot =>
                [snapshot.id, snapshot.exists() ? snapshot.data() : null]
            ));
            const autoUsageByIngredient = new Map();
            entriesToWrite.forEach(entry => {
                if (!Array.isArray(entry.data.ingredientConsumption)) return;
                entry.data.ingredientConsumption = entry.data.ingredientConsumption.map(component => {
                    const ingredient = ingredientDataById.get(component.ingredientId);
                    if (!ingredient) {
                        throw new Error('Ein Bestandteil dieses Getränks ist nicht mehr im Lager vorhanden.');
                    }
                    const stockMode = ingredient.stockMode;
                    if (stockMode === 'auto') {
                        autoUsageByIngredient.set(
                            component.ingredientId,
                            (autoUsageByIngredient.get(component.ingredientId) || 0) + component.amountMl
                        );
                    }
                    return { ...component, stockMode };
                });
            });
            let voucherRef = null;
            let registrationVoucherRef = null;
            if (checkout.voucher) {
                voucherRef = doc(db, 'achievementVouchers', checkout.voucher.id);
                const voucherSnapshot = await transaction.get(voucherRef);
                if (!voucherSnapshot.exists() || voucherSnapshot.data().userId !== user.id ||
                    voucherSnapshot.data().status !== 'available') {
                    throw new Error('Der Gutschein wurde bereits eingelöst oder ist nicht mehr verfügbar.');
                }
            }

            if (checkout.registrationVoucher && checkout.registrationVoucherUnit) {
                registrationVoucherRef = doc(db, 'registrationVouchers', user.id);
                const registrationSnapshot = await transaction.get(registrationVoucherRef);
                const invitationRef = doc(db, 'invitations', selectedEventId);
                const invitationSnapshot = await transaction.get(invitationRef);
                const userEntriesSnapshot = await transaction.get(
                    query(collection(db, 'drinkEntries'), where('userId', '==', user.id))
                );
                const registrationData = registrationSnapshot.data();
                const currentInvitation = invitationSnapshot.data();
                const currentStart = getInvitationDate(currentInvitation || {});
                const currentEventEntries = userEntriesSnapshot.docs
                    .map(entrySnapshot => entrySnapshot.data())
                    .filter(entry => entry.invitationId === selectedEventId && !isVoided(entry));
                const currentCount = currentEventEntries.filter(entry => {
                    if (entry.recordType !== 'drinkIssue' ||
                        entry.issueType !== 'single' ||
                        entry.drinkAlcoholFree !== true ||
                        entry.rewardVoucherId ||
                        entry.registrationVoucherId ||
                        (Number(entry.chargedCents) || 0) <= (Number(entry.checkoutDiscountCents) || 0)) {
                        return false;
                    }
                    const createdAt = toDate(entry.createdAt);
                    return createdAt && currentStart && createdAt.getTime() >= currentStart.getTime();
                }).length;
                const existingFlatRate = currentEventEntries.some(entry => entry.recordType === 'flatRatePurchase');
                if (!registrationSnapshot.exists() ||
                    registrationData?.userId !== user.id ||
                    registrationData?.status !== 'available' ||
                    !currentInvitation ||
                    currentInvitation.endedAt ||
                    !currentStart ||
                    currentStart.getTime() > Date.now() ||
                    existingFlatRate ||
                    currentCount < 10) {
                    throw new Error('Der Registrierungsgutschein ist für dieses Hüttenfest nicht mehr verfügbar.');
                }
            }

            autoUsageByIngredient.forEach((amountMl, ingredientId) => {
                const ingredient = ingredientDataById.get(ingredientId);
                const remainingMl = Number(ingredient.remainingMl) - amountMl;
                if (!Number.isInteger(remainingMl) || remainingMl < -1000000000) {
                    throw new Error(`Der Bestand von „${ingredient.name}“ würde den zulässigen Lagerbereich unterschreiten.`);
                }
                transaction.update(doc(db, 'drinkIngredients', ingredientId), {
                    remainingMl,
                    updatedAt: serverTimestamp()
                });
            });
            entriesToWrite.forEach(entry => transaction.set(entry.ref, entry.data));
            if (voucherRef && checkout.voucherUnit) {
                const voucherEntry = entriesToWrite.find((entry, index) =>
                    entry.data.rewardVoucherId === checkout.voucher.id
                );
                if (!voucherEntry) throw new Error('Die Gutscheineinlösung konnte keinem Getränk zugeordnet werden.');
                transaction.update(voucherRef, {
                    status: 'redeemed',
                    redeemedAt: serverTimestamp(),
                    redeemedBy: currentUser.uid,
                    redeemedEntryId: voucherEntry.ref.id
                });
            }
            if (registrationVoucherRef && checkout.registrationVoucherUnit) {
                const promoEntry = entriesToWrite.find(entry =>
                    entry.data.registrationVoucherId === user.id
                );
                if (!promoEntry) throw new Error('Die Registrierungsgutschein-Einlösung konnte keinem Getränk zugeordnet werden.');
                transaction.update(registrationVoucherRef, {
                    status: 'redeemed',
                    redeemedAt: serverTimestamp(),
                    redeemedBy: currentUser.uid,
                    redeemedEventId: selectedEventId,
                    redeemedEntryId: promoEntry.ref.id
                });
            }
        });
        bookingCart.clear();
        resetCheckoutOptions();
        renderAchievementVouchers();
        renderRegistrationVoucher();
        renderCart();
        setStatus('cash-status', `${totalQuantity} ${totalQuantity === 1 ? 'Artikel wurde' : 'Artikel wurden'} gebucht. Zu zahlen: ${formatEuro(checkout.totalCents)}.`, 'success');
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
    const paidCents = Math.max(0, (Number(entry.chargedCents) || 0) - (Number(entry.checkoutDiscountCents) || 0));
    if (!window.confirm(`Buchung von ${entry.userName || 'Nutzer'} über ${formatEuro(paidCents)} wirklich stornieren?`)) return;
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
        chargedCents: entry.chargedCents,
        checkoutDiscountCents: entry.checkoutDiscountCents || 0,
        drinkAlcoholFree: entry.drinkAlcoholFree === true,
        rewardVoucherId: entry.rewardVoucherId || null,
        ingredientConsumption: entry.ingredientConsumption || []
    };
    batch.update(doc(db, 'drinkEntries', entryId), {
        voidedAt: serverTimestamp(),
        voidedBy: currentUser.uid,
        voidedByName: currentUserName()
    });
    const restoredUsage = new Map();
    (entry.ingredientConsumption || []).forEach(component => {
        if (component.stockMode !== 'auto' || !Number.isInteger(component.amountMl) || component.amountMl <= 0) return;
        restoredUsage.set(component.ingredientId,
            (restoredUsage.get(component.ingredientId) || 0) + component.amountMl);
    });
    restoredUsage.forEach((amountMl, ingredientId) => {
        batch.update(doc(db, 'drinkIngredients', ingredientId), {
            remainingMl: increment(amountMl),
            updatedAt: serverTimestamp()
        });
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

function catalogueSnapshot(type, id, name, priceCents, active, drinkIds, costMilliEuros = null, alcoholFree = false, ingredientRecipe = null) {
    const snapshot = { name, priceCents, active };
    if (type === 'flatRate') snapshot.drinkIds = drinkIds;
    if (type === 'drink') {
        snapshot.costMilliEuros = Number.isInteger(costMilliEuros) ? costMilliEuros : null;
        snapshot.alcoholFree = alcoholFree === true;
        const recipe = ingredientRecipe || drinks.find(drink => drink.id === id)?.ingredientRecipe || [];
        if (recipe.length) snapshot.ingredientRecipe = recipe;
    }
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
    const rawCost = byId('drink-cost-input').value.trim();
    const recipe = drinkIngredientRecipeDraft.map(component => ({
        ingredientId: component.ingredientId,
        amountMl: Number(component.amountMl)
    }));
    const manualCostMilliEuros = rawCost ? parseEuroMilliEuros(rawCost) : null;
    const alcoholFree = byId('drink-alcohol-free-input').checked;
    if (!name || name.length > 100 || !Number.isInteger(priceCents) || priceCents <= 0) {
        setCatalogueStatus('Gib einen Namen und einen Preis größer als 0 € ein.', 'error');
        return;
    }
    if (recipe.length > 20 || recipe.some(component =>
        !getIngredientById(component.ingredientId) ||
        !Number.isInteger(component.amountMl) ||
        component.amountMl < 1 ||
        component.amountMl > 1000000
    ) || new Set(recipe.map(component => component.ingredientId)).size !== recipe.length) {
        setCatalogueStatus('Wähle für jede Zeile einen vorhandenen Bestandteil mit einer gültigen Milliliter-Menge. Bestandteile dürfen nur einmal pro Getränk vorkommen.', 'error');
        return;
    }
    const recipeCostMilliEuros = recipe.length ? calculateIngredientRecipeCost(recipe) : null;
    if (recipe.length && recipeCostMilliEuros === null) {
        setCatalogueStatus('Die Kosten des Rezepts konnten nicht berechnet werden. Prüfe Flaschenpreise und Füllmengen im Lager.', 'error');
        return;
    }
    const costMilliEuros = recipe.length ? recipeCostMilliEuros : manualCostMilliEuros;
    if (costMilliEuros !== null && (!Number.isInteger(costMilliEuros) || costMilliEuros < 0)) {
        setCatalogueStatus('Gib gültige optionale Herstellungs-/Produktionskosten ab 0 € ein.', 'error');
        return;
    }
    const existing = drinks.find(drink => drink.id === editingDrinkId);
    const drinkRef = existing ? doc(db, 'drinks', existing.id) : doc(collection(db, 'drinks'));
    const after = catalogueSnapshot('drink', drinkRef.id, name, priceCents, existing?.active !== false, [], costMilliEuros, alcoholFree, recipe);
    const batch = writeBatch(db);
    if (existing) {
        batch.update(drinkRef, {
            name,
            priceCents,
            costCents: deleteField(),
            costMilliEuros: costMilliEuros === null ? deleteField() : costMilliEuros,
            ingredientRecipe: recipe.length ? recipe : deleteField(),
            alcoholFree,
            updatedAt: serverTimestamp()
        });
        addCatalogueAudit(batch, 'drink', drinkRef.id, 'updated',
            catalogueSnapshot('drink', existing.id, existing.name, existing.priceCents, existing.active !== false, [], getDrinkCostMilliEuros(existing), existing.alcoholFree, existing.ingredientRecipe),
            after);
    } else {
        batch.set(drinkRef, {
            name,
            priceCents,
            ...(costMilliEuros === null ? {} : { costMilliEuros }),
            ...(recipe.length ? { ingredientRecipe: recipe } : {}),
            alcoholFree,
            active: true,
            createdAt: serverTimestamp()
        });
        addCatalogueAudit(batch, 'drink', drinkRef.id, 'created', null, after);
    }
    try {
        await batch.commit();
        resetDrinkForm();
        setCatalogueStatus(existing ? 'Getränk wurde aktualisiert.' : 'Getränk wurde hinzugefügt.', 'success');
    } catch (error) {
        console.error('Getränk konnte nicht gespeichert werden:', error);
        setCatalogueStatus(`Getränk konnte nicht gespeichert werden: ${error.message}`, 'error');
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
        setCatalogueStatus('Gib Name und Preis ein und wähle mindestens ein enthaltenes Getränk.', 'error');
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
        setCatalogueStatus(existing ? 'Flatrate wurde aktualisiert.' : 'Flatrate wurde hinzugefügt.', 'success');
    } catch (error) {
        console.error('Flatrate konnte nicht gespeichert werden:', error);
        setCatalogueStatus(`Flatrate konnte nicht gespeichert werden: ${error.message}`, 'error');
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
                <span><strong>${escapeHtml(drink.name)}</strong><small>${formatEuro(drink.priceCents)} · Kosten ${getDrinkCostMilliEuros(drink) !== null ? formatEuroMilliEuros(getDrinkCostMilliEuros(drink)) : 'nicht hinterlegt'}${drink.alcoholFree === true ? ' · alkoholfrei' : ''}${drink.active === false ? ' · archiviert' : ''}</small></span>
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
    const costMilliEuros = getDrinkCostMilliEuros(drink);
    byId('drink-cost-input').value = costMilliEuros !== null ? (costMilliEuros / 1000).toFixed(3) : '';
    byId('drink-alcohol-free-input').checked = drink.alcoholFree === true;
    drinkIngredientRecipeDraft = Array.isArray(drink.ingredientRecipe)
        ? drink.ingredientRecipe.map(component => ({
            ingredientId: component.ingredientId,
            amountMl: String(component.amountMl)
        }))
        : [];
    renderDrinkIngredientRecipe();
    byId('drink-form-heading').textContent = 'Getränk bearbeiten';
    byId('save-drink-button').textContent = 'Änderungen speichern';
    byId('cancel-drink-edit-button').classList.remove('hidden');
    byId('drink-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetDrinkForm() {
    editingDrinkId = '';
    byId('drink-form').reset();
    drinkIngredientRecipeDraft = [];
    renderDrinkIngredientRecipe();
    byId('drink-form-heading').textContent = 'Getränk hinzufügen';
    byId('save-drink-button').textContent = 'Getränk speichern';
    byId('cancel-drink-edit-button').classList.add('hidden');
}

function updateAchievementDiscountLabel() {
    byId('achievement-discount-value-label').textContent =
        byId('achievement-discount-type').value === 'percent' ? 'Rabatt in Prozent' : 'Rabatt in Euro';
}

function updateAchievementRewardFields() {
    const wantsVoucher = byId('achievement-reward-type').value === 'voucher';
    const wantsDiscount = wantsVoucher && byId('achievement-voucher-type').value === 'discount';
    byId('achievement-voucher-fields').classList.toggle('hidden', !wantsVoucher);
    byId('achievement-discount-type-field').classList.toggle('hidden', !wantsDiscount);
    byId('achievement-discount-value-field').classList.toggle('hidden', !wantsDiscount);
    byId('achievement-reward-drink-select').required = wantsVoucher;
    byId('achievement-discount-value').required = wantsDiscount;
    updateAchievementDiscountLabel();
}

function updateAchievementGoalFields() {
    const isAttendance = byId('achievement-goal-type').value === 'festivalAttendance';
    byId('achievement-drink-goal-fields').classList.toggle('hidden', isAttendance);
    byId('achievement-attendance-hint').classList.toggle('hidden', !isAttendance);
    byId('achievement-target-label').textContent = isAttendance
        ? 'Benötigte Anzahl besuchter Hüttenfeste'
        : 'Benötigte Anzahl Getränke';
}

function updateAchievementThumbnailPreview() {
    const preview = byId('achievement-thumbnail-preview-wrap');
    const removeButton = byId('achievement-thumbnail-remove');
    if (!preview || !removeButton) return;
    if (editingAchievementThumbnailUrl) {
        preview.innerHTML = `<img class="achievement-thumbnail-preview" ${imageSourceAttribute(editingAchievementThumbnailUrl)} alt="Vorschaubild der Auszeichnung" loading="lazy" referrerpolicy="no-referrer">`;
        preview.classList.remove('hidden');
        removeButton.classList.remove('hidden');
    } else {
        preview.replaceChildren();
        preview.classList.add('hidden');
        removeButton.classList.add('hidden');
    }
}

function renderAchievementArtworkPreview() {
    const preview = byId('achievement-art-preview');
    const removeButton = byId('remove-achievement-art');
    if (!preview || !removeButton) return;
    if (!isValidAchievementRewardAsset(editingAchievementRewardAsset)) {
        preview.replaceChildren();
        preview.classList.add('hidden');
        removeButton.classList.add('hidden');
        return;
    }
    const image = document.createElement('img');
    image.src = achievementArtDataUri(editingAchievementRewardAsset);
    image.alt = `Vorschau: ${editingAchievementRewardAsset.title}`;
    preview.replaceChildren(image);
    preview.classList.remove('hidden');
    removeButton.classList.remove('hidden');
}

function updateAchievementArtworkType() {
    const selectedType = byId('achievement-art-type').value;
    if (editingAchievementRewardAsset && editingAchievementRewardAsset.type !== selectedType) {
        editingAchievementRewardAsset = null;
        renderAchievementArtworkPreview();
    }
    byId('achievement-art-category-field').classList.toggle('hidden', selectedType !== 'avatarPart');
}

function clearAchievementArtwork() {
    editingAchievementRewardAsset = null;
    byId('achievement-art-type').value = '';
    updateAchievementArtworkType();
    renderAchievementArtworkPreview();
    byId('achievement-art-status').textContent = 'Grafik entfernt. Speichere die Auszeichnung, um die Änderung zu übernehmen.';
}

async function generateAchievementArtwork() {
    const button = byId('generate-achievement-art');
    const type = byId('achievement-art-type').value;
    const prompt = byId('achievement-art-prompt').value.trim();
    const status = byId('achievement-art-status');
    if (!isAdmin || !currentUser) {
        status.textContent = 'Nur angemeldete Administratoren können Belohnungsgrafiken erstellen.';
        return;
    }
    if (!['avatarPart', 'appIcon'].includes(type) || !prompt) {
        status.textContent = 'Wähle eine Grafikart aus und gib eine kurze Anweisung ein.';
        return;
    }

    button.disabled = true;
    status.textContent = 'Die KI entwirft eine sichere Vektorgrafik …';
    try {
        const response = await fetch(ACHIEVEMENT_ART_WORKER_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${await currentUser.getIdToken()}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                type,
                prompt,
                achievementName: byId('achievement-name-input').value.trim(),
                achievementDescription: byId('achievement-description-input').value.trim()
            })
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !isValidAchievementRewardAsset(result?.asset) || result.asset.type !== type) {
            throw new Error(result?.error || 'Die KI hat keine verwendbare Grafik zurückgegeben.');
        }
        editingAchievementRewardAsset = result.asset;
        renderAchievementArtworkPreview();
        status.textContent = 'Entwurf erstellt. Speichere die Auszeichnung, um die Grafik als Belohnung freizugeben.';
    } catch (error) {
        console.error('KI-Grafik für Auszeichnung konnte nicht erstellt werden:', error);
        status.textContent = `Grafik konnte nicht erstellt werden: ${error.message}`;
    } finally {
        button.disabled = false;
    }
}

async function uploadAchievementThumbnail() {
    const button = byId('achievement-thumbnail-upload');
    const fileInput = byId('achievement-thumbnail-file');
    const file = fileInput.files?.[0];
    const status = byId('achievement-thumbnail-status');
    if (!isAdmin || !currentUser) {
        status.textContent = 'Nur angemeldete Administratoren können ein Auszeichnungsbild hochladen.';
        return;
    }
    if (!file) {
        status.textContent = 'Wähle zuerst ein Bild aus.';
        return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(file.type) ||
        file.size > 10 * 1024 * 1024) {
        status.textContent = 'Erlaubt sind JPEG, PNG, WebP, GIF und AVIF bis maximal 10 MB.';
        return;
    }

    button.disabled = true;
    status.textContent = 'Bild wird sicher hochgeladen …';
    try {
        const formData = new FormData();
        formData.append('image', file);
        formData.append('purpose', 'achievement');
        const token = await currentUser.getIdToken();
        const response = await fetch(IMAGE_UPLOAD_WORKER_URL, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
            body: formData
        });
        const result = await response.json();
        if (!response.ok || !result?.url) {
            throw new Error(result?.error || 'Bild-Upload fehlgeschlagen.');
        }
        editingAchievementThumbnailUrl = result.url;
        fileInput.value = '';
        updateAchievementThumbnailPreview();
        status.textContent = 'Bild hochgeladen. Speichere die Auszeichnung, um es zu übernehmen.';
    } catch (error) {
        console.error('Auszeichnungsbild konnte nicht hochgeladen werden:', error);
        status.textContent = `Bild-Upload fehlgeschlagen: ${error.message}`;
    } finally {
        button.disabled = false;
    }
}

function clearAchievementThumbnail() {
    editingAchievementThumbnailUrl = '';
    byId('achievement-thumbnail-file').value = '';
    updateAchievementThumbnailPreview();
    byId('achievement-thumbnail-status').textContent =
        'Bild entfernt. Speichere die Auszeichnung, um die Änderung zu übernehmen.';
}

function renderAchievementDrinkOptions() {
    const drinkOptions = byId('achievement-drink-options');
    const rewardSelect = byId('achievement-reward-drink-select');
    if (!drinkOptions || !rewardSelect) return;
    const editedAchievement = achievements.find(item => item.id === editingAchievementId);
    const selectedDrinkIds = new Set(
        Array.from(document.querySelectorAll('[data-achievement-drink-id]:checked'), input => input.value)
    );
    if (!selectedDrinkIds.size) {
        const savedIds = editedAchievement?.drinkIds ||
            (editedAchievement?.drinkId ? [editedAchievement.drinkId] : []);
        savedIds.forEach(id => selectedDrinkIds.add(id));
    }
    const previousReward = rewardSelect.value || achievements.find(item => item.id === editingAchievementId)?.rewardDrinkId || '';
    const sortedDrinks = drinks.slice().sort((first, second) =>
        (first.name || '').localeCompare(second.name || '', 'de')
    );
    drinkOptions.innerHTML = sortedDrinks.length
        ? sortedDrinks.map(drink => `
            <label class="achievement-drink-option ${drink.active === false ? 'inactive' : ''}">
                <input type="checkbox" data-achievement-drink-id value="${escapeHtml(drink.id)}"
                    ${selectedDrinkIds.has(drink.id) ? 'checked' : ''}
                    ${drink.active === false ? 'disabled' : ''}>
                <span>${escapeHtml(drink.name)}${drink.active === false ? ' · archiviert' : drink.alcoholFree === true ? ' · alkoholfrei' : ' · alkoholisch'}</span>
            </label>
        `).join('')
        : '<p class="admin-empty-state">Noch keine Getränke im Katalog.</p>';
    rewardSelect.innerHTML = '<option value="">Getränk auswählen</option>' +
        sortedDrinks.map(drink =>
            `<option value="${escapeHtml(drink.id)}" ${drink.active === false ? 'disabled' : ''}>${escapeHtml(drink.name)}${drink.active === false ? ' · archiviert' : ''}</option>`
        ).join('');
    rewardSelect.value = drinks.some(drink =>
        drink.id === previousReward && drink.active !== false
    ) ? previousReward : '';

    const hint = byId('achievement-drink-hint');
    if (hint) {
        const selectableCount = drinks.filter(drink => drink.active !== false).length;
        hint.textContent = selectableCount
            ? 'Getränke können mehrfach ausgewählt werden; alkoholische Getränke und verschiedene Größen zählen gemeinsam. Als Gutscheinpreis sind alle aktiven Getränke verfügbar.'
            : 'Keine aktiven Getränke verfügbar. Lege Getränke unter „Produkte & Preise“ an oder aktiviere archivierte Getränke.';
    }
}

function renderAchievementsManagement() {
    const container = byId('achievement-list');
    if (!container) return;
    container.innerHTML = achievements.length
        ? achievements.slice().sort((first, second) =>
            (first.name || '').localeCompare(second.name || '', 'de')
        ).map(achievement => {
            const awards = userAchievements.filter(award => award.achievementId === achievement.id);
            const goalDescription = achievement.goalType === 'festivalAttendance'
                ? 'Vergangene Hüttenfeste mit Zusage'
                : (achievement.drinkIds || [achievement.drinkId])
                    .map(id => drinks.find(item => item.id === id)?.name)
                    .filter(Boolean)
                    .join(', ') || achievement.drinkName || 'Getränke';
            const reward = achievement.rewardType === 'voucher'
                ? achievement.voucherType === 'freeDrink'
                    ? `Gutschein: Gratisgetränk`
                    : `Gutschein: ${achievement.discountType === 'percent' ? `${achievement.discountValue}%` : formatEuro(achievement.discountValueCents)} Rabatt`
                : 'Nur Nachricht';
            return `
                <article class="achievement-management-row ${achievement.active === false ? 'inactive' : ''}">
                    ${achievement.thumbnailUrl
                        ? `<img class="achievement-list-thumbnail" ${imageSourceAttribute(achievement.thumbnailUrl)} alt="" loading="lazy" referrerpolicy="no-referrer">`
                        : '<span class="achievement-list-thumbnail-placeholder" aria-hidden="true">🏅</span>'}
                    <div>
                        <strong>${escapeHtml(achievement.name || 'Auszeichnung')}${achievement.active === false ? ' · archiviert' : ''}</strong>
                        <small>${escapeHtml(goalDescription)} · Ziel ${Number(achievement.targetCount) || 1} · ${awards.length} erhalten · ${escapeHtml(reward)}</small>
                    </div>
                    <div class="catalogue-row-actions">
                        <button type="button" class="admin-secondary-button" data-achievement-action="edit" data-achievement-id="${escapeHtml(achievement.id)}">Bearbeiten</button>
                        <button type="button" class="admin-secondary-button" data-achievement-action="toggle" data-achievement-id="${escapeHtml(achievement.id)}">${achievement.active === false ? 'Aktivieren' : 'Archivieren'}</button>
                    </div>
                </article>
            `;
        }).join('')
        : '<p class="admin-empty-state">Noch keine Auszeichnungen angelegt.</p>';
}

function getAchievementDrinkCount(userId, achievement) {
    const allowedIssueTypes = new Set(achievement.countIssueTypes || []);
    const drinkIds = new Set(achievement.drinkIds || (achievement.drinkId ? [achievement.drinkId] : []));
    return ledgerEntries.filter(entry =>
        entry.userId === userId &&
        entry.recordType === 'drinkIssue' &&
        !isVoided(entry) &&
        !entry.rewardVoucherId &&
        drinkIds.has(entry.drinkId) &&
        allowedIssueTypes.has(entry.issueType)
    ).length;
}

function loadAchievementAttendance() {
    if (!invitationsLoaded || achievementAttendanceRequested) return;
    achievementAttendanceRequested = true;
    const requestId = ++achievementAttendanceRequestId;
    const now = Date.now();
    const completedInvitations = invitations.filter(invitation => {
        const date = getInvitationDate(invitation);
        return Boolean(invitation.endedAt || (date && date.getTime() < now));
    });

    Promise.all(completedInvitations.map(async invitation => {
        const snapshot = await getDocs(collection(db, 'invitations', invitation.id, 'responses'));
        return snapshot.docs
            .filter(response => response.data().status === 'yes')
            .map(response => [response.id, invitation.id]);
    })).then(results => {
        if (requestId !== achievementAttendanceRequestId) return;
        const attendance = new Map();
        results.flat().forEach(([userId, invitationId]) => {
            if (!attendance.has(userId)) attendance.set(userId, new Set());
            attendance.get(userId).add(invitationId);
        });
        achievementAttendanceByUser = attendance;
        achievementAttendanceReady = true;
        renderAchievementsManagement();
        evaluateAchievementAwards();
    }).catch(error => {
        if (requestId !== achievementAttendanceRequestId) return;
        achievementAttendanceRequested = false;
        achievementAttendanceReady = false;
        console.error('Hüttenfest-Zusagen konnten nicht geladen werden:', error);
        setStatus('achievements-status', `Hüttenfest-Zusagen für Auszeichnungen konnten nicht geladen werden: ${error.message}`, 'error');
    });
}

function resetAchievementForm() {
    editingAchievementId = '';
    editingAchievementThumbnailUrl = '';
    editingAchievementRewardAsset = null;
    byId('achievement-form').reset();
    byId('achievement-art-category').value = 'accessory';
    updateAchievementArtworkType();
    byId('achievement-art-status').textContent = '';
    renderAchievementArtworkPreview();
    byId('achievement-thumbnail-status').textContent =
        'Das Bild erscheint als Vorschaubild bei der Auszeichnung.';
    updateAchievementThumbnailPreview();
    byId('achievement-form-heading').textContent = 'Neue Auszeichnung';
    byId('save-achievement-button').textContent = 'Auszeichnung speichern';
    byId('cancel-achievement-edit-button').classList.add('hidden');
    updateAchievementGoalFields();
    updateAchievementRewardFields();
    renderAchievementDrinkOptions();
}

function editAchievement(achievement) {
    editingAchievementId = achievement.id;
    editingAchievementThumbnailUrl = achievement.thumbnailUrl || '';
    editingAchievementRewardAsset = isValidAchievementRewardAsset(achievement.rewardAsset)
        ? achievement.rewardAsset
        : null;
    byId('achievement-art-type').value = editingAchievementRewardAsset?.type || '';
    byId('achievement-art-category').value = AVATAR_ART_CATEGORIES.some(category => category.id === editingAchievementRewardAsset?.category)
        ? editingAchievementRewardAsset.category
        : 'accessory';
    updateAchievementArtworkType();
    byId('achievement-art-prompt').value = '';
    byId('achievement-art-status').textContent = editingAchievementRewardAsset
        ? 'Gespeicherte Grafikbelohnung. Du kannst sie ersetzen oder entfernen.'
        : '';
    renderAchievementArtworkPreview();
    byId('achievement-thumbnail-file').value = '';
    byId('achievement-thumbnail-status').textContent = editingAchievementThumbnailUrl
        ? 'Aktuelles Auszeichnungsbild. Ein neues Bild ersetzt es beim Speichern.'
        : 'Das Bild erscheint als Vorschaubild bei der Auszeichnung.';
    updateAchievementThumbnailPreview();
    byId('achievement-goal-type').value = achievement.goalType || 'drinks';
    byId('achievement-name-input').value = achievement.name || '';
    byId('achievement-description-input').value = achievement.description || '';
    byId('achievement-target-input').value = Number(achievement.targetCount) || 1;
    document.querySelectorAll('[data-achievement-issue-type]').forEach(input => {
        input.checked = (achievement.countIssueTypes || []).includes(input.dataset.achievementIssueType);
    });
    byId('achievement-reward-type').value = achievement.rewardType || 'message';
    byId('achievement-voucher-type').value = achievement.voucherType || 'freeDrink';
    byId('achievement-discount-type').value = achievement.discountType || 'percent';
    byId('achievement-discount-value').value = achievement.discountType === 'amount'
        ? ((Number(achievement.discountValueCents) || 0) / 100).toFixed(2)
        : achievement.discountValue || '';
    updateAchievementGoalFields();
    renderAchievementDrinkOptions();
    byId('achievement-reward-drink-select').value = achievement.rewardDrinkId || '';
    byId('achievement-form-heading').textContent = 'Auszeichnung bearbeiten';
    byId('save-achievement-button').textContent = 'Änderungen speichern';
    byId('cancel-achievement-edit-button').classList.remove('hidden');
    updateAchievementRewardFields();
    byId('achievement-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function saveAchievement(event) {
    event.preventDefault();
    if (!isAdmin) return;
    const goalType = byId('achievement-goal-type').value;
    const name = byId('achievement-name-input').value.trim();
    const description = byId('achievement-description-input').value.trim();
    const drinkIds = Array.from(document.querySelectorAll('[data-achievement-drink-id]:checked'), input => input.value);
    const selectedDrinks = drinks.filter(item => drinkIds.includes(item.id) && item.active !== false);
    const targetCount = Number(byId('achievement-target-input').value);
    const countIssueTypes = Array.from(document.querySelectorAll('[data-achievement-issue-type]:checked'))
        .map(input => input.dataset.achievementIssueType);
    const rewardType = byId('achievement-reward-type').value;
    const voucherType = byId('achievement-voucher-type').value;
    const rewardDrink = drinks.find(item => item.id === byId('achievement-reward-drink-select').value && item.active !== false);
    if (!name || name.length > 100 ||
        !['drinks', 'festivalAttendance'].includes(goalType) ||
        (goalType === 'drinks' && (!drinkIds.length || selectedDrinks.length !== drinkIds.length || !countIssueTypes.length)) ||
        !Number.isInteger(targetCount) || targetCount < 1 || targetCount > 100000) {
        setStatus('achievements-status', 'Gib einen Namen und ein gültiges Ziel ein. Für Getränke-Ziele musst du mindestens ein aktives Getränk und eine Buchungsart auswählen.', 'error');
        return;
    }
    if (!['message', 'voucher'].includes(rewardType) ||
        (rewardType === 'voucher' && (!rewardDrink || !['freeDrink', 'discount'].includes(voucherType)))) {
        setStatus('achievements-status', 'Wähle für den Gutschein ein aktives Getränk und eine gültige Gutscheinart.', 'error');
        return;
    }
    const discountType = byId('achievement-discount-type').value;
    const rawDiscount = byId('achievement-discount-value').value.trim();
    let discountValue = null;
    let discountValueCents = null;
    if (rewardType === 'voucher' && voucherType === 'discount') {
        if (discountType === 'percent') {
            discountValue = Number(rawDiscount.replace(',', '.'));
            if (!Number.isFinite(discountValue) || discountValue <= 0 || discountValue > 100) {
                setStatus('achievements-status', 'Der Gutsche Rabatt muss größer als 0 und höchstens 100 Prozent sein.', 'error');
                return;
            }
        } else {
            discountValueCents = parseEuroCents(rawDiscount);
            if (!Number.isInteger(discountValueCents) || discountValueCents <= 0) {
                setStatus('achievements-status', 'Gib einen gültigen Gutscheinrabatt in Euro ein.', 'error');
                return;
            }
        }
    }

    const existing = achievements.find(item => item.id === editingAchievementId);
    if (byId('achievement-thumbnail-file').files?.length) {
        setStatus('achievements-status', 'Lade das ausgewählte Auszeichnungsbild zuerst hoch oder entferne die Dateiauswahl.', 'error');
        return;
    }
    const achievementRef = existing
        ? doc(db, 'achievements', existing.id)
        : doc(collection(db, 'achievements'));
    const data = {
        name,
        description,
        goalType,
        drinkIds: goalType === 'drinks' ? drinkIds : [],
        targetCount,
        countIssueTypes: goalType === 'drinks' ? countIssueTypes : [],
        rewardType,
        active: existing?.active !== false,
        createdAt: existing?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp()
    };
    if (editingAchievementThumbnailUrl) data.thumbnailUrl = editingAchievementThumbnailUrl;
    if (editingAchievementRewardAsset) {
        data.rewardAsset = editingAchievementRewardAsset.type === 'avatarPart'
            ? { ...editingAchievementRewardAsset, category: byId('achievement-art-category').value }
            : editingAchievementRewardAsset;
    }
    if (rewardType === 'voucher') {
        Object.assign(data, {
            voucherType,
            rewardDrinkId: rewardDrink.id,
            rewardDrinkName: rewardDrink.name
        });
        if (voucherType === 'discount') {
            data.discountType = discountType;
            if (discountType === 'percent') data.discountValue = discountValue;
            else data.discountValueCents = discountValueCents;
        }
    }
    try {
        if (existing) {
            await updateDoc(achievementRef, {
                ...data,
                thumbnailUrl: editingAchievementThumbnailUrl || deleteField(),
                rewardAsset: editingAchievementRewardAsset || deleteField(),
                drinkId: deleteField(),
                drinkName: deleteField(),
                voucherType: rewardType === 'voucher' ? voucherType : deleteField(),
                rewardDrinkId: rewardType === 'voucher' ? rewardDrink.id : deleteField(),
                rewardDrinkName: rewardType === 'voucher' ? rewardDrink.name : deleteField(),
                discountType: rewardType === 'voucher' && voucherType === 'discount' ? discountType : deleteField(),
                discountValue: rewardType === 'voucher' && voucherType === 'discount' && discountType === 'percent'
                    ? discountValue
                    : deleteField(),
                discountValueCents: rewardType === 'voucher' && voucherType === 'discount' && discountType === 'amount'
                    ? discountValueCents
                    : deleteField()
            });
        } else {
            await setDoc(achievementRef, data);
        }
        resetAchievementForm();
        setStatus('achievements-status', existing ? 'Auszeichnung wurde aktualisiert.' : 'Auszeichnung wurde erstellt.', 'success');
    } catch (error) {
        console.error('Auszeichnung konnte nicht gespeichert werden:', error);
        setStatus('achievements-status', `Auszeichnung konnte nicht gespeichert werden: ${error.message}`, 'error');
    }
}

async function handleAchievementAction(event) {
    const button = event.target.closest('[data-achievement-action]');
    if (!button || !isAdmin) return;
    const achievement = achievements.find(item => item.id === button.dataset.achievementId);
    if (!achievement) return;
    if (button.dataset.achievementAction === 'edit') {
        editAchievement(achievement);
        return;
    }
    const active = achievement.active === false;
    try {
        await updateDoc(doc(db, 'achievements', achievement.id), {
            active,
            updatedAt: serverTimestamp()
        });
        setStatus('achievements-status', `Auszeichnung wurde ${active ? 'aktiviert' : 'archiviert'}.`, 'success');
    } catch (error) {
        console.error('Auszeichnung konnte nicht geändert werden:', error);
        setStatus('achievements-status', `Auszeichnung konnte nicht geändert werden: ${error.message}`, 'error');
    }
}

async function evaluateAchievementAwards() {
    if (!isAdmin || !ledgerEntriesComplete || !users.length || !achievements.length) return;
    if (!achievementAttendanceReady && achievements.some(item =>
        item.active !== false && item.goalType === 'festivalAttendance')) return;
    if (achievementEvaluationRunning) {
        achievementEvaluationPending = true;
        return;
    }
    achievementEvaluationRunning = true;
    try {
        do {
            achievementEvaluationPending = false;
            for (const achievement of achievements.filter(item => item.active !== false)) {
                const goalType = achievement.goalType || 'drinks';
                const goalDrinkIds = achievement.drinkIds || (achievement.drinkId ? [achievement.drinkId] : []);
                const goalDrinks = drinks.filter(drink =>
                    goalDrinkIds.includes(drink.id) && drink.active !== false);
                const rewardDrink = achievement.rewardType === 'voucher'
                    ? drinks.find(drink => drink.id === achievement.rewardDrinkId && drink.active !== false)
                    : true;
                if ((goalType === 'drinks' && !goalDrinks.length) || !rewardDrink) continue;
                const targetCount = Number(achievement.targetCount) || 1;
                for (const user of users) {
                    const progressCount = goalType === 'festivalAttendance'
                        ? achievementAttendanceByUser.get(user.id)?.size || 0
                        : getAchievementDrinkCount(user.id, achievement);
                    const awardId = `${user.id}_${achievement.id}`;
                    if (userAchievements.some(award => award.id === awardId || (award.userId === user.id && award.achievementId === achievement.id)) ||
                        attemptedAchievementAwards.has(awardId) ||
                        progressCount < targetCount) {
                        continue;
                    }
                    attemptedAchievementAwards.add(awardId);
                    const awardRef = doc(db, 'userAchievements', awardId);
                    const voucherRef = doc(db, 'achievementVouchers', awardId);
                    try {
                        const created = await runTransaction(db, async transaction => {
                            const existingAward = await transaction.get(awardRef);
                            if (existingAward.exists()) return false;
                            const awardData = {
                                userId: user.id,
                                achievementId: achievement.id,
                                achievementName: achievement.name,
                                description: achievement.description || '',
                                earnedAt: serverTimestamp(),
                                rewardType: achievement.rewardType || 'message'
                            };
                            if (achievement.thumbnailUrl) {
                                awardData.thumbnailUrl = achievement.thumbnailUrl;
                            }
                            transaction.set(awardRef, awardData);
                            if (achievement.rewardType === 'voucher') {
                                const voucherData = {
                                    userId: user.id,
                                    achievementId: achievement.id,
                                    achievementName: achievement.name,
                                    rewardType: achievement.voucherType,
                                    drinkId: achievement.rewardDrinkId,
                                    drinkName: achievement.rewardDrinkName,
                                    status: 'available',
                                    createdAt: serverTimestamp()
                                };
                                if (achievement.voucherType === 'discount') {
                                    voucherData.discountType = achievement.discountType;
                                    if (achievement.discountType === 'percent') {
                                        voucherData.discountValue = achievement.discountValue;
                                    } else {
                                        voucherData.discountValueCents = achievement.discountValueCents;
                                    }
                                }
                                transaction.set(voucherRef, voucherData);
                            }
                            return true;
                        });
                        if (!created) continue;
                        try {
                            const result = await dispatchNotifications(
                                currentUser,
                                'achievementAwards',
                                [user.id],
                                `Neue Auszeichnung: ${achievement.name}`,
                                achievement.rewardType === 'voucher'
                                    ? `Du hast „${achievement.name}“ erhalten. Dein Gutschein ist beim nächsten Kassenbesuch einlösbar.`
                                    : `Du hast die Auszeichnung „${achievement.name}“ erhalten.`,
                                { url: new URL('index.html', document.baseURI).href }
                            );
                            const deliveryErrors = [...(result?.emailErrors || []), ...(result?.pushErrors || [])];
                            if (deliveryErrors.length) {
                                setStatus('achievements-status', `„${achievement.name}“ wurde vergeben, aber die Benachrichtigung meldet Versandfehler.`, 'error');
                            } else if (!Number(result?.email) && !Number(result?.push)) {
                                setStatus('achievements-status', `„${achievement.name}“ wurde vergeben; für ${userDisplayName(user)} war kein Benachrichtigungskanal verfügbar.`, 'info');
                            }
                        } catch (error) {
                            console.error('Auszeichnungsbenachrichtigung konnte nicht gesendet werden:', error);
                            setStatus('achievements-status', `„${achievement.name}“ wurde vergeben, aber die Benachrichtigung schlug fehl: ${error.message}`, 'error');
                        }
                    } catch (error) {
                        attemptedAchievementAwards.delete(awardId);
                        console.error('Auszeichnung konnte nicht vergeben werden:', error);
                        setStatus('achievements-status', `Auszeichnung für ${userDisplayName(user)} konnte nicht vergeben werden: ${error.message}`, 'error');
                    }
                }
            }
        } while (achievementEvaluationPending);
    } finally {
        achievementEvaluationRunning = false;
    }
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
            setCatalogueStatus('Dieses Getränk ist in einer aktiven Flatrate enthalten. Entferne es zuerst aus allen Flatrates.', 'error');
            return;
        }
        if (!window.confirm(`„${item.name}“ wirklich endgültig aus dem Katalog löschen?`)) return;
        const batch = writeBatch(db);
        batch.delete(doc(db, collectionName, item.id));
        addCatalogueAudit(batch, type, item.id, 'deleted',
            catalogueSnapshot(type, item.id, item.name, item.priceCents, item.active !== false, item.drinkIds || [], getDrinkCostMilliEuros(item), item.alcoholFree),
            null);
        try {
            await batch.commit();
            setCatalogueStatus(`${item.name} wurde gelöscht.`, 'success');
        } catch (error) {
            console.error('Artikel konnte nicht gelöscht werden:', error);
            setCatalogueStatus(`Artikel konnte nicht gelöscht werden: ${error.message}`, 'error');
        }
        return;
    }
    const nextActive = item.active === false;
    if (isDrink && item.active !== false && flatRates.some(rate =>
        rate.active !== false && (rate.drinkIds || []).includes(item.id)
    )) {
        setCatalogueStatus('Dieses Getränk ist in einer aktiven Flatrate enthalten. Entferne es zuerst aus allen Flatrates.', 'error');
        return;
    }
    if (!isDrink && nextActive && (item.drinkIds || []).some(id =>
        !activeDrinks().some(drink => drink.id === id)
    )) {
        setCatalogueStatus('Diese Flatrate enthält archivierte Getränke. Bearbeite sie zuerst und wähle aktive Getränke aus.', 'error');
        return;
    }
    const before = catalogueSnapshot(type, item.id, item.name, item.priceCents, item.active !== false, item.drinkIds || [], getDrinkCostMilliEuros(item), item.alcoholFree);
    const after = catalogueSnapshot(type, item.id, item.name, item.priceCents, nextActive, item.drinkIds || [], getDrinkCostMilliEuros(item), item.alcoholFree);
    const batch = writeBatch(db);
    batch.update(doc(db, collectionName, item.id), { active: nextActive, updatedAt: serverTimestamp() });
    addCatalogueAudit(batch, type, item.id, nextActive ? 'reactivated' : 'archived', before, after);
    try {
        await batch.commit();
        setCatalogueStatus(`${item.name} wurde ${nextActive ? 'aktiviert' : 'archiviert'}.`, 'success');
    } catch (error) {
        console.error('Katalogstatus konnte nicht geändert werden:', error);
        setCatalogueStatus(`Katalogstatus konnte nicht geändert werden: ${error.message}`, 'error');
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
    const previousAssigneeIds = editingTaskId
        ? tasks.find(task => task.id === editingTaskId)?.assignedUserIds || []
        : [];
    const newlyAssignedUserIds = assignedUserIds.filter(uid => !previousAssigneeIds.includes(uid));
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
        return;
    }

    if (newlyAssignedUserIds.length) {
        try {
            const result = await dispatchNotifications(
                currentUser,
                'taskAssignments',
                newlyAssignedUserIds,
                'Du wurdest einer Hütten-Aufgabe zugewiesen',
                `Aufgabe: ${title}${dueDate ? ` · Fällig am ${new Date(`${dueDate}T00:00:00`).toLocaleDateString('de-DE')}` : ''}`,
                { url: new URL('admin.html?view=tasks', document.baseURI).href }
            );
            const deliveryErrors = [...(result?.emailErrors || []), ...(result?.pushErrors || [])];
            if (deliveryErrors.length) {
                const firstError = deliveryErrors[0];
                const errorMessage = typeof firstError === 'string'
                    ? firstError
                    : firstError.message || firstError.code || 'Unbekannter Fehler';
                setStatus('tasks-status', `Aufgabe gespeichert, aber bei Benachrichtigungen gab es Fehler: ${errorMessage}`, 'error');
            } else if (!result?.email && !result?.push) {
                setStatus('tasks-status', 'Aufgabe gespeichert. Für die neu Zugewiesenen war kein Benachrichtigungskanal aktiviert oder verfügbar.', 'info');
            } else {
                setStatus('tasks-status', `Aufgabe gespeichert; Benachrichtigungen wurden versendet (E-Mail: ${result.email}, Push: ${result.push}).`, 'success');
            }
        } catch (error) {
            console.error('Benachrichtigung für Aufgaben-Zuweisung fehlgeschlagen:', error);
            setStatus('tasks-status', `Aufgabe gespeichert, aber Benachrichtigungen konnten nicht versendet werden: ${error.message}`, 'error');
        }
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
    initializePrivateImageLoader(() => currentUser.getIdToken());
    byId('admin-user-label').textContent = currentUserName();
    byId('task-admin-tools').classList.toggle('hidden', !isAdmin);
    configurePanels();
    setupEventHandlers();
    renderCart();
    renderTasks();
    renderShoppingItems();
    if (isAdmin) {
        const uid = currentUser.uid;
        void warmAdminOfflineCache({
            uid,
            isCurrentUser: expectedUid => auth.currentUser?.uid === expectedUid,
            loadCollection: name => getDocs(collection(db, name)),
            loadDocument: (name, id) => getDoc(doc(db, name, id)),
            loadTaskCompletions: taskId => getDocs(collection(db, 'hutTasks', taskId, 'completions')),
            onError: (name, error) => console.warn(`Admin-Daten ${name} konnten nicht vorgeladen werden:`, error)
        });
    } else {
        warmAssignedOfflineTaskData();
    }
}

function warmAssignedOfflineTaskData() {
    const uid = currentUser?.uid;
    if (!uid) return;
    void (async () => {
        try {
            const tasks = await getDocs(query(collection(db, 'hutTasks'), where('assignedUserIds', 'array-contains', uid)));
            for (let index = 0; index < tasks.docs.length; index += 5) {
                if (auth.currentUser?.uid !== uid) return;
                await Promise.all(tasks.docs.slice(index, index + 5).map(task =>
                    getDoc(doc(db, 'hutTasks', task.id, 'completions', uid)).catch(error => {
                        if (auth.currentUser?.uid === uid) console.warn(`Aufgabenstatus ${task.id} konnte nicht offline vorgeladen werden:`, error);
                    })
                ));
            }
        } catch (error) {
            if (auth.currentUser?.uid === uid) console.warn('Eigene Aufgaben konnten nicht offline vorgeladen werden:', error);
        }
    })();
}

function activateAdminSession(user, profile) {
    currentUser = user;
    currentUserData = profile;
    portalPresence.start(user);
    isAdmin = currentUserData.role === 'admin';
    void getPendingMutationCount(user.uid).then(count => {
        window.dispatchEvent(new CustomEvent('portal:pending-write-count', { detail: { uid: user.uid, count } }));
    });
    applyDesignAndTheme();
    document.documentElement.classList.remove('admin-checking');
    document.body.classList.add('admin-authorized');
    initializePage();
    void syncPendingWrites(db).then(() => refreshCachedReads(db));
    hideLoadingScreen();
}

onAuthStateChanged(auth, async user => {
    if (!user) {
        portalPresence.stop();
        if (observedAuthenticatedUid) await clearOfflineUserCache(observedAuthenticatedUid);
        window.location.replace('index.html');
        return;
    }
    observedAuthenticatedUid = user.uid;
    currentUser = user;
    try {
        const profileRef = doc(db, 'users', user.uid);
        const cachedProfile = await getDocFromCache(profileRef);
        if (cachedProfile?.exists()) {
            activateAdminSession(user, cachedProfile.data());
            void getDoc(profileRef).then(userSnapshot => {
                if (auth.currentUser?.uid !== user.uid) return;
                if (!userSnapshot.exists()) {
                    window.location.replace('index.html');
                    return;
                }
                const freshProfile = userSnapshot.data();
                const roleChanged = (currentUserData?.role === 'admin') !== (freshProfile.role === 'admin');
                currentUserData = freshProfile;
                if (roleChanged) {
                    window.location.reload();
                    return;
                }
                byId('admin-user-label').textContent = currentUserName();
                applyDesignAndTheme();
            }).catch(error => console.info('Admin-Start verwendet das zuletzt gespeicherte Profil:', error.message));
            return;
        }

        const userSnapshot = await getDoc(profileRef);
        if (!userSnapshot.exists()) {
            showAccessDenied('Dein Nutzerkonto konnte nicht gefunden werden.');
            hideLoadingScreen();
            return;
        }
        activateAdminSession(user, userSnapshot.data());
    } catch (error) {
        console.error('Verwaltung konnte nicht geladen werden:', error);
        showAccessDenied(`Deine Berechtigung konnte nicht überprüft werden: ${error.message}`);
        hideLoadingScreen();
    }
});
