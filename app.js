import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
    getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword,
    signOut, onAuthStateChanged, updateEmail, GoogleAuthProvider, GithubAuthProvider,
    signInWithPopup, signInWithRedirect, getRedirectResult,
    sendPasswordResetEmail, sendEmailVerification, verifyBeforeUpdateEmail
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
    getFirestore, doc, setDoc, getDoc, collection, onSnapshot, addDoc,
    query, orderBy, where, serverTimestamp, deleteDoc, updateDoc, getDocs
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyCLhOlcwKeqtdNNF_HrFA0xavgOgZjHMPw",
    authDomain: "huette-dangstetten-3a737.firebaseapp.com",
    projectId: "huette-dangstetten-3a737",
    storageBucket: "huette-dangstetten-3a737.firebasestorage.app",
    appId: "1:700971650309:web:0793b2667578bc8eea7b6c"
};

const IMAGE_UPLOAD_WORKER_URL = "https://huettenportal-image-worker.j-s-schulze.workers.dev/upload";
const NOTIFICATION_WORKER_URL = "https://huettenportal-image-worker.j-s-schulze.workers.dev/notify";
const EMAIL_SETTINGS_WORKER_URL = "https://huettenportal-image-worker.j-s-schulze.workers.dev/email-settings";
const EVENT_REQUEST_WORKER_URL = "https://huettenportal-image-worker.j-s-schulze.workers.dev/event-request";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let isRegistering = false;
let currentUserData = null;
let usersList = [];
let tagsList = [];
let templatesList = [];
let festivalsList = [];
let drinkCatalog = [];
let flatRatesList = [];
let drinkEntriesList = [];
let selectedUserEmails = new Set();
let savedLocations = [];
let map = null;
let currentChatRoom = "global";
let latestChatMessageTimestamp = null;
let activeChatUnsubscribe = null;
let activeUnsubscribes = [];
let invitationsCache = {};
let appInitialized = false;
let guestRequestSession = null;
let adminEventRequests = [];
let activeAdminEventRequest = null;
let homePendingInvitations = [];
let homeUpcomingEvents = [];
let homeInvitationRequestId = 0;
let homeInvitationError = '';
const homeUnreadCounts = new Map();
const homeUnreadErrors = new Map();
const homeUnreadUnsubscribes = new Map();
const homeReadStateUnsubscribes = new Map();
const homeUnreadReadAt = new Map();
const homeUnreadLoading = new Set();

const DEFAULT_NOTIFICATION_PREFERENCES = {
    emailEnabled: true,
    blog: true,
    chat: true,
    invitations: true,
    eventRequests: true
};
const DEFAULT_DESIGN = 'forest';
const DEFAULT_BOTTOM_NAVIGATION = true;
const AVAILABLE_DESIGNS = [
    'forest', 'slate', 'terracotta', 'dashboard', 'pixel',
    'nordic', 'terminal', 'newspaper', 'blueprint', 'botanical',
    'sunset', 'monochrome', 'postcard', 'copper', 'minimal',
    'liquid', 'frosted', 'material3', 'brutalist', 'bauhaus',
    'aurora', 'zen', 'retro', 'highcontrast', 'compact',
    'cyberpunk', 'clay', 'swiss', 'sketchbook', 'gallery'
];

// --- Hilfsfunktionen für Profilanzeige & HTML-Escaping ---
function escapeHtml(value) {
    return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function getAvatarMarkup(user, fallback = 'U') {
    const photoUrl = typeof user?.photoURL === 'string' && /^https:\/\//i.test(user.photoURL) ? user.photoURL : '';
    return photoUrl
        ? `<img src="${escapeHtml(photoUrl)}" alt="" style="width:100%; height:100%; object-fit:cover; border-radius:50%; display:block;">`
        : escapeHtml((user?.name || fallback).slice(0, 1).toUpperCase());
}

function renderTagsHtml(tags = [], maxDisplay = null) {
    if (!tags || tags.length === 0) return '';
    const displayTags = maxDisplay ? tags.slice(0, maxDisplay) : tags;
    const overflowCount = maxDisplay && tags.length > maxDisplay ? tags.length - maxDisplay : 0;

    let html = displayTags.map(tag => 
        `<span class="badge-tag">#${escapeHtml(tag)}</span>`
    ).join(' ');

    if (overflowCount > 0) {
        html += ` <span class="badge-tag-more">+${overflowCount}</span>`;
    }
    return `<div class="user-tags-wrapper">${html}</div>`;
}

function renderUserProfileBadge(user, options = { maxTags: 2, showEmail: true }) {
    const avatar = getAvatarMarkup(user);
    const tagsHtml = renderTagsHtml(user?.tags || [], options.maxTags);
    
    return `
    <div class="user-profile-badge">
        <div class="user-profile-avatar">${avatar}</div>
        <div class="user-profile-info">
            <div class="user-profile-name">${escapeHtml(user?.name ?? 'Unbenannt')}</div>${options.showEmail && user?.email ? `<div class="user-profile-email">${escapeHtml(user.email)}</div>` : ''}
            ${tagsHtml}
        </div>
    </div>
`;
}

async function handleRSVPFromURL() {
    const urlParams = new URLSearchParams(window.location.search);
    const invId = urlParams.get('rsvp_inv');
    const status = urlParams.get('rsvp_status');

    if (invId && status && auth.currentUser) {
        try {
            const rsvpRef = doc(db, `invitations/${invId}/responses`, auth.currentUser.uid);
            await setDoc(rsvpRef, {
                userEmail: auth.currentUser.email,
                userName: currentUserData?.name || auth.currentUser.email,
                status: status,
                respondedAt: serverTimestamp()
            });

            refreshHomeInvitationOverview();
            window.history.replaceState({}, document.title, window.location.pathname);
            alert(status === 'yes' ? 'Vielen Dank! Deine Zusage wurde gespeichert.' : 'Schade! Deine Absage wurde gespeichert.');
        } catch (err) {
            console.error("Fehler beim Speichern der Rückmeldung:", err);
        }
    }
}

async function ensureUserDocument(user) {
    if (!user) return null;
    const userRef = doc(db, "users", user.uid);
    const userDoc = await getDoc(userRef);

    if (!userDoc.exists()) {
        const newUserData = {
            name: user.displayName || user.email?.split('@')[0] || 'Neuer Nutzer',
            email: user.email || '',
            role: 'user',
            tags: [],
            design: DEFAULT_DESIGN,
            bottomNavigation: DEFAULT_BOTTOM_NAVIGATION,
            notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES }
        };
        await setDoc(userRef, newUserData);
        return newUserData;
    }
    
    const data = userDoc.data();

    // Synchronisiert geänderte/bestätigte E-Mail-Adresse mit Firestore
    if (user.email && data.email !== user.email) {
        await updateDoc(userRef, { email: user.email });
        data.email = user.email;
    }

    if (!data.notificationPreferences) {
        await updateDoc(userRef, { notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES } });
        data.notificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES };
    }

    if (!AVAILABLE_DESIGNS.includes(data.design)) {
        await updateDoc(userRef, { design: DEFAULT_DESIGN });
        data.design = DEFAULT_DESIGN;
    }
    if (typeof data.bottomNavigation !== 'boolean') {
        await updateDoc(userRef, { bottomNavigation: DEFAULT_BOTTOM_NAVIGATION });
        data.bottomNavigation = DEFAULT_BOTTOM_NAVIGATION;
    }
    return data;
}

// Hilfsfunktion zur Anzeige des Verifizierungs-Status
async function updateVerificationStatusUI() {
    const statusEl = document.getElementById('email-verified-status');
    const user = auth.currentUser;
    if (!statusEl || !user) return;

    try {
        await user.reload(); // Status direkt bei Firebase abfragen
    } catch (e) {
        console.warn('User status reload fehlgeschlagen:', e);
    }

    if (user.emailVerified) {
        statusEl.innerHTML = 'Status: <strong style="color: var(--success);">Verifiziert ✓</strong>';
    } else {
        statusEl.innerHTML = 'Status: <strong style="color: var(--danger);">Nicht verifiziert ✗</strong>';
    }
}

// Event-Listener für den Neu-Senden-Button
document.getElementById('resend-verification-btn')?.addEventListener('click', async () => {
    const user = auth.currentUser;
    const msg = document.getElementById('verification-msg');
    const btn = document.getElementById('resend-verification-btn');

    if (!user) return;

    if (msg) msg.innerText = '';

    // Aktuellen Status neu laden (falls Nutzer den Link bereits im Tab angeklickt hat)
    await user.reload();

    if (user.emailVerified) {
        if (msg) {
            msg.style.color = 'var(--success)';
            msg.innerText = 'Deine E-Mail-Adresse ist bereits verifiziert!';
        }
        await updateVerificationStatusUI();
        return;
    }

    try {
        btn.disabled = true;
        await sendEmailVerification(user);
        if (msg) {
            msg.style.color = 'var(--success)';
            msg.innerText = 'Verifizierungs-E-Mail wurde gesendet. Bitte prüfe deinen Posteingang & Spam-Ordner.';
        }
    } catch (err) {
        if (msg) {
            msg.style.color = 'var(--danger)';
            if (err.code === 'auth/too-many-requests') {
                msg.innerText = 'Zu viele Anfragen kurz hintereinander. Bitte warte kurz und versuche es erneut.';
            } else {
                msg.innerText = 'Fehler: ' + err.message;
            }
        }
    } finally {
        // Sperrt den Button für 5 Sekunden, um versehentliches Mehrfachklicken zu verhindern
        setTimeout(() => {
            btn.disabled = false;
        }, 30000);
    }
});

getRedirectResult(auth).then(async (result) => {
    if (result && result.user) await ensureUserDocument(result.user);
}).catch((error) => {
    const authMessage = document.getElementById('auth-message');
    if (authMessage) authMessage.innerText = 'Anmeldung mit Anbieter fehlgeschlagen: ' + error.message;
});

function stopAllListeners() {
    activeUnsubscribes.forEach(unsub => {
        if (typeof unsub === 'function') unsub();
    });
    activeUnsubscribes = [];
    if (activeChatUnsubscribe) {
        activeChatUnsubscribe();
        activeChatUnsubscribe = null;
    }
    currentChatRoom = 'global';
    latestChatMessageTimestamp = null;
    homeUnreadUnsubscribes.forEach(unsubscribe => unsubscribe());
    homeUnreadUnsubscribes.clear();
    homeReadStateUnsubscribes.forEach(unsubscribe => unsubscribe());
    homeReadStateUnsubscribes.clear();
    homeUnreadCounts.clear();
    homeUnreadErrors.clear();
    homeUnreadReadAt.clear();
    homeUnreadLoading.clear();
}

window.toggleUserTag = async (uid, tagName, add) => {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    const userObj = usersList.find(u => u.id === uid);
    if (!userObj) return;
    let tags = Array.from(userObj.tags || []);
    if (add) {
        if (!tags.includes(tagName)) tags.push(tagName);
    } else {
        tags = tags.filter(t => t !== tagName);
    }
    try {
        await updateDoc(doc(db, "users", uid), { tags });
        if (currentChatRoom === "tag_" + tagName) setupTagSettingsPanel(tagName);
    } catch (err) {
        alert('Fehler beim Zuweisen des Tags: ' + err.message);
    }
};

window.deleteTag = async (tagId, tagName) => {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    if (!confirm(`Gruppe / Tag "${tagName}" wirklich löschen?`)) return;
    try {
        await deleteDoc(doc(db, "tags", tagId));
        if (currentChatRoom === "tag_" + tagName) {
            window.switchChatRoom('global', 'Hütten-Hauptchat', 'Öffentlicher Raum für alle', '<svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>');
        }
    } catch (err) {
        alert('Fehler beim Löschen: ' + err.message);
    }
};

window.deleteLocation = async (locationId) => {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    if (confirm("Möchtest du diesen gespeicherten Ort wirklich löschen?")) {
        try {
            await deleteDoc(doc(db, "locations", locationId));
        } catch (err) {
            alert('Fehler: ' + err.message);
        }
    }
};

window.deleteInvitation = async (invitationId) => {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    if (confirm("Möchtest du diesen Einladungs-Eintrag wirklich löschen?")) {
        try {
            await deleteDoc(doc(db, "invitations", invitationId));
            window.closeModal();
        } catch (err) {
            alert('Fehler: ' + err.message);
        }
    }
};

window.toggleUserRole = async (uid, currentRole) => {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    const newRole = currentRole === 'admin' ? 'user' : 'admin';
    await updateDoc(doc(db, "users", uid), { role: newRole });
};

window.deleteUserDoc = async (uid) => {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    if (confirm("Nutzer wirklich löschen?")) {
        await deleteDoc(doc(db, "users", uid));
    }
};

window.openInvitationModal = async (invId) => {
    const inv = invitationsCache[invId];
    if (!inv) return;

    const modal = document.getElementById('invitation-modal');
    const contentBox = document.getElementById('modal-content-box');
    const isAdmin = currentUserData && currentUserData.role === 'admin';
    const isRecipient = auth.currentUser && inv.recipients?.includes(auth.currentUser.email);
    if (!isAdmin && !isRecipient) return;
    const userUid = auth.currentUser ? auth.currentUser.uid : null;

    let yesList = [];
    let noList = [];
    let myCurrentStatus = null;

    try {
        const responsesSnap = await getDocs(collection(db, `invitations/${invId}/responses`));
        responsesSnap.forEach(docSnap => {
            const data = docSnap.data();
            const displayName = data.userName || data.userEmail;
            if (data.status === 'yes') yesList.push(displayName);
            if (data.status === 'no') noList.push(displayName);

            if (docSnap.id === userUid) {
                myCurrentStatus = data.status;
            }
        });
    } catch (err) {
        console.error("Fehler beim Laden der Rückmeldungen:", err);
    }

    contentBox.innerHTML = `
    <div class="inv-modal-header">
        <div>
            <div class="inv-modal-title">Einladung</div>
            <div class="inv-modal-subtitle">Erstellt von ${escapeHtml(inv.createdBy || 'Unbekannt')}</div>
        </div>
        <button class="inv-close-btn" onclick="window.closeModal()" aria-label="Schließen">&#x2715;</button>
    </div>

    ${inv.updatedAt ? '<div class="inv-updated-badge">&#x26A1; Aktualisiert</div>' : ''}

    <div class="inv-info-grid">
        <div class="inv-info-row">
            <div class="inv-info-icon">
                <svg class="icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            </div>
            <div>
                <div class="inv-info-label">Datum &amp; Uhrzeit</div>
                <div class="inv-info-value">${escapeHtml(inv.datetime || 'Nicht angegeben')}</div>
            </div>
        </div>
        ${inv.details ? `
        <div class="inv-info-row">
            <div class="inv-info-icon">
                <svg class="icon" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
            </div>
            <div>
                <div class="inv-info-label">Hinweise</div>
                <div class="inv-info-value">${escapeHtml(inv.details)}</div>
            </div>
        </div>` : ''}
        <div class="inv-info-row">
            <div class="inv-info-icon">
                <svg class="icon" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            </div>
            <div>
                <div class="inv-info-label">Empfänger</div>
                <div class="inv-info-value">${inv.recipients ? escapeHtml(inv.recipients.join(', ')) : 'Keine'}</div>
            </div>
        </div>
    </div>

    ${inv.mapsUrl ? `
    <a href="${escapeHtml(inv.mapsUrl)}" target="_blank" rel="noopener" class="inv-maps-btn">
        <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
        Standort auf Google Maps öffnen
        <svg class="icon icon-sm" style="margin-left:auto;opacity:0.5" viewBox="0 0 24 24"><path d="M14 3h7v7"/><path d="M10 14 21 3"/></svg>
    </a>` : ''}

    <div class="inv-rsvp-section">
        <div class="inv-rsvp-label">Deine Rückmeldung</div>
        <div class="inv-rsvp-btns">
            <button class="inv-rsvp-btn inv-rsvp-yes ${myCurrentStatus === 'yes' ? 'selected' : ''}" id="rsvp-yes-btn">
                <svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
                ${myCurrentStatus === 'yes' ? 'Zugesagt' : 'Ich komme'}
            </button>
            <button class="inv-rsvp-btn inv-rsvp-no ${myCurrentStatus === 'no' ? 'selected' : ''}" id="rsvp-no-btn">
                <svg class="icon icon-sm" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                ${myCurrentStatus === 'no' ? 'Abgesagt' : 'Ich kann nicht'}
            </button>
        </div>
    </div>

    <div class="inv-attendees">
        <div class="inv-attendees-title">Teilnehmer-Status</div>
        <div class="inv-attendees-row">
            <span class="inv-attendee-dot" style="background:var(--success)"></span>
            <span class="inv-info-label" style="color:var(--success)">Zusagen</span>
            <span class="inv-attendees-count">${yesList.length}</span>
        </div>
        <div style="padding:4px 0 8px 18px">
            ${yesList.length > 0 ? '<span class="inv-attendees-names">' + escapeHtml(yesList.join(', ')) + '</span>' : '<span class="inv-attendees-empty">Noch keine Zusagen</span>'}
        </div>
        <div class="inv-attendees-row">
            <span class="inv-attendee-dot" style="background:var(--danger)"></span>
            <span class="inv-info-label" style="color:var(--danger)">Absagen</span>
            <span class="inv-attendees-count">${noList.length}</span>
        </div>
        <div style="padding:4px 0 0 18px">
            ${noList.length > 0 ? '<span class="inv-attendees-names">' + escapeHtml(noList.join(', ')) + '</span>' : '<span class="inv-attendees-empty">Noch keine Absagen</span>'}
        </div>
    </div>

    ${isAdmin ? `
    <div class="inv-admin-actions">
        <button class="inv-admin-btn inv-admin-btn-delete" onclick="window.deleteInvitation('${invId}')">
            <svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
            Löschen
        </button>
        <button class="inv-admin-btn inv-admin-btn-edit" onclick="window.startEditingInvitation('${invId}')">
            <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            Bearbeiten &amp; Neu senden
        </button>
    </div>` : ''}`;

    document.getElementById('rsvp-yes-btn').onclick = () => window.submitRSVP(invId, 'yes');
    document.getElementById('rsvp-no-btn').onclick = () => window.submitRSVP(invId, 'no');

    modal.classList.remove('hidden');
};

window.submitRSVP = async (invId, status) => {
    if (!auth.currentUser) return;
    try {
        const userRef = doc(db, `invitations/${invId}/responses`, auth.currentUser.uid);
        await setDoc(userRef, {
            userEmail: auth.currentUser.email,
            userName: currentUserData?.name || auth.currentUser.email,
            status: status,
            updatedAt: serverTimestamp()
        });

        refreshHomeInvitationOverview();
        window.openInvitationModal(invId);
    } catch (err) {
        alert('Fehler beim Speichern der Rückmeldung: ' + err.message);
    }
};

window.closeModal = () => {
    document.getElementById('invitation-modal').classList.add('hidden');
};

window.startEditingInvitation = (invId) => {
    const inv = invitationsCache[invId];
    if (!inv) return;
    window.closeModal();

    const pickerEl = document.getElementById('datetime-picker');
    if (pickerEl._flatpickr) {
        pickerEl._flatpickr.setDate(inv.datetime, true);
    } else {
        pickerEl.value = inv.datetime || '';
    }

    document.getElementById('email-subject-input').value = inv.subject || '';
    document.getElementById('email-message-input').value = inv.details || '';

    selectedUserEmails.clear();
    if (inv.recipients) {
        inv.recipients.forEach(email => selectedUserEmails.add(email));
    }
    renderUserChips();

    const sendBtn = document.getElementById('send-invite-btn');
    sendBtn.innerText = "Änderungen speichern & aktualisiert senden";
    sendBtn.onclick = () => window.updateAndResendInvitation(invId);

    document.getElementById('nav-invite-btn').click();
    window.scrollTo({ top: 0, behavior: 'smooth' });
};

function resetSendButtonToCreate() {
    const sendBtn = document.getElementById('send-invite-btn');
    sendBtn.innerHTML = `Einladung senden`;
    sendBtn.onclick = createNewInvitation;
}

const authSection = document.getElementById('auth-section');
const appSection = document.getElementById('app-section');
const authTitle = document.getElementById('auth-title');
const nameGroup = document.getElementById('name-group');
const authName = document.getElementById('auth-name');
const authEmail = document.getElementById('auth-email');
const authPassword = document.getElementById('auth-password');
const authSubmitBtn = document.getElementById('auth-submit-btn');
const googleLoginBtn = document.getElementById('google-login-btn');
const githubLoginBtn = document.getElementById('github-login-btn');
const authToggleBtn = document.getElementById('auth-toggle-btn');
const authToggleText = document.getElementById('auth-toggle-text');
const authMessage = document.getElementById('auth-message');
const forgotPasswordBtn = document.getElementById('forgot-password-btn');
const forgotPasswordContainer = document.getElementById('forgot-password-container');

const navHomeBtn = document.querySelector('#app-menu [data-menu-tab="home"]');
const navInviteBtn = document.getElementById('nav-invite-btn');
const navBlogBtn = document.getElementById('nav-blog-btn');
const navLeaderboardBtn = document.getElementById('nav-leaderboard-btn');
const navChatBtn = document.getElementById('nav-chat-btn');
const navProfileBtn = document.getElementById('nav-profile-btn');
const menuHelpBtn = document.getElementById('menu-help-btn');

const tabHomeContent = document.getElementById('tab-home-content');
const tabInviteContent = document.getElementById('tab-invite-content');
const tabBlogContent = document.getElementById('tab-blog-content');
const tabLeaderboardContent = document.getElementById('tab-leaderboard-content');
const tabChatContent = document.getElementById('tab-chat-content');
const tabProfileContent = document.getElementById('tab-profile-content');
const tabEventRequestsContent = document.getElementById('tab-event-requests-content');
const tabHelpContent = document.getElementById('tab-help-content');
const menuEventRequestsBtn = document.getElementById('menu-event-requests-btn');

function switchTab(activeBtn, activeContent) {
    document.querySelectorAll('[data-menu-tab]').forEach(button => button.classList.remove('active'));
    [tabHomeContent, tabInviteContent, tabBlogContent, tabLeaderboardContent, tabChatContent, tabProfileContent, tabEventRequestsContent, tabHelpContent].forEach(c => c && c.classList.add('hidden'));
    if (activeBtn) activeBtn.classList.add('active');
    if (activeContent) activeContent.classList.remove('hidden');
    if (activeContent === tabInviteContent && map) {
        setTimeout(() => map.invalidateSize(), 200);
    }
}

navInviteBtn?.addEventListener('click', () => switchTab(navInviteBtn, tabInviteContent));
navBlogBtn?.addEventListener('click', () => switchTab(navBlogBtn, tabBlogContent));
navLeaderboardBtn?.addEventListener('click', () => switchTab(navLeaderboardBtn, tabLeaderboardContent));
navChatBtn?.addEventListener('click', () => {
    switchTab(navChatBtn, tabChatContent);
    if (window.innerWidth < 768) {
        document.getElementById('chat-sidebar').style.display = 'flex';
        document.getElementById('chat-main').style.display = 'none';
    }
});
navProfileBtn?.addEventListener('click', () => {
    switchTab(navProfileBtn, tabProfileContent);
    renderProfileTags();
});

const appMenu = document.getElementById('app-menu');
const menuScrim = document.getElementById('menu-scrim');
const appBarTitle = document.getElementById('app-bar-title');
const openAppMenuBtn = document.getElementById('open-app-menu-btn');
const closeAppMenuBtn = document.getElementById('close-app-menu-btn');
const themeToggleBtn = document.getElementById('theme-toggle-btn');
const themeToggleState = document.getElementById('theme-toggle-state');
const designSelect = document.getElementById('design-select');
const designSaveStatus = document.getElementById('design-save-status');
const bottomNavigationCheckbox = document.getElementById('bottom-navigation-enabled');
const bottomNavigationStatus = document.getElementById('bottom-navigation-status');

function applyNavigationMode(useBottomNavigation) {
    document.documentElement.dataset.navigation = useBottomNavigation ? 'bottom' : 'menu';
    if (bottomNavigationCheckbox) bottomNavigationCheckbox.checked = useBottomNavigation;
}

async function saveNavigationPreference() {
    if (!bottomNavigationCheckbox || !auth.currentUser || !currentUserData) {
        if (bottomNavigationStatus) bottomNavigationStatus.innerText = 'Bitte erneut anmelden, um die Einstellung zu speichern.';
        return;
    }

    const useBottomNavigation = bottomNavigationCheckbox.checked;
    bottomNavigationCheckbox.disabled = true;
    try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), { bottomNavigation: useBottomNavigation });
        currentUserData.bottomNavigation = useBottomNavigation;
        applyNavigationMode(useBottomNavigation);
        if (bottomNavigationStatus) bottomNavigationStatus.innerText = 'Einstellung gespeichert.';
    } catch (error) {
        applyNavigationMode(Boolean(currentUserData.bottomNavigation));
        if (bottomNavigationStatus) bottomNavigationStatus.innerText = 'Speichern fehlgeschlagen. Bitte erneut versuchen.';
        console.error('Navigationseinstellung konnte nicht gespeichert werden:', error);
    } finally {
        bottomNavigationCheckbox.disabled = false;
    }
}

function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    localStorage.setItem('huettenportal-theme', isDark ? 'dark' : 'light');
    themeToggleBtn?.setAttribute('aria-pressed', String(isDark));
    if (themeToggleState) themeToggleState.innerText = isDark ? 'Dunkel' : 'Hell';
}

function applyDesign(design) {
    const selectedDesign = AVAILABLE_DESIGNS.includes(design) ? design : DEFAULT_DESIGN;
    document.documentElement.dataset.design = selectedDesign;
    if (designSelect) designSelect.value = selectedDesign;
    return selectedDesign;
}

async function saveDesignPreference() {
    if (!designSelect) return;

    const selectedDesign = applyDesign(designSelect.value);
    if (!auth.currentUser || !currentUserData) {
        applyDesign(currentUserData?.design || DEFAULT_DESIGN);
        if (designSaveStatus) designSaveStatus.innerText = 'Bitte erneut anmelden, um das Design zu speichern.';
        return;
    }

    designSelect.disabled = true;
    try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), { design: selectedDesign });
        currentUserData.design = selectedDesign;
        if (designSaveStatus) designSaveStatus.innerText = 'Design gespeichert.';
    } catch (error) {
        applyDesign(currentUserData.design || DEFAULT_DESIGN);
        if (designSaveStatus) designSaveStatus.innerText = 'Speichern fehlgeschlagen. Bitte erneut versuchen.';
        console.error('Design konnte nicht gespeichert werden:', error);
    } finally {
        designSelect.disabled = false;
    }
}

applyTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
applyDesign(DEFAULT_DESIGN);
themeToggleBtn?.addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});
designSelect?.addEventListener('change', saveDesignPreference);
bottomNavigationCheckbox?.addEventListener('change', saveNavigationPreference);

function setAppMenuOpen(isOpen) {
    appMenu?.classList.toggle('open', isOpen);
    menuScrim?.classList.toggle('hidden', !isOpen);
    openAppMenuBtn?.setAttribute('aria-expanded', String(isOpen));
}

function selectAppMenuTab(tabName, markCurrentChatAsRead = true) {
    const tabMap = {
        home: [navHomeBtn, tabHomeContent, 'Startseite'],
        invite: [navInviteBtn, tabInviteContent, 'Einladungen'],
        blog: [navBlogBtn, tabBlogContent, 'Blog'],
        leaderboard: [document.querySelector('#app-menu [data-menu-tab="leaderboard"]'), tabLeaderboardContent, 'Rangliste'],
        chat: [navChatBtn, tabChatContent, 'Chat'],
        profile: [navProfileBtn, tabProfileContent, 'Einstellungen'],
        'event-requests': [menuEventRequestsBtn, tabEventRequestsContent, 'Event-Anfragen'],
        help: [menuHelpBtn, tabHelpContent, 'Hilfe & Support']
    };
    const target = tabMap[tabName];
    if (!target) return;

    switchTab(target[0], target[1]);
    if (tabName === 'home') renderHomeOverview();
    if (tabName === 'profile') renderProfileTags();
    if (tabName === 'leaderboard') renderDrinkLeaderboard();
    if (tabName === 'event-requests') loadAdminEventRequests();
    if (tabName === 'chat' && window.innerWidth < 768) {
        document.getElementById('chat-sidebar').style.display = 'flex';
        document.getElementById('chat-main').style.display = 'none';
    }
    if (tabName === 'chat' && markCurrentChatAsRead) markVisibleChatRoomRead();
    if (tabName === 'help') {
        loadGitHubReadme();
    }
    if (appBarTitle) appBarTitle.innerText = target[2];
    document.querySelectorAll('[data-menu-tab]').forEach(item => {
        item.classList.toggle('active', item.dataset.menuTab === tabName);
    });
    setAppMenuOpen(false);
}

openAppMenuBtn?.addEventListener('click', () => setAppMenuOpen(true));
closeAppMenuBtn?.addEventListener('click', () => setAppMenuOpen(false));
menuScrim?.addEventListener('click', () => setAppMenuOpen(false));
document.querySelectorAll('[data-menu-tab]').forEach(item => {
    item.addEventListener('click', () => selectAppMenuTab(item.dataset.menuTab));
});

function markVisibleChatRoomRead() {
    const chatMain = document.getElementById('chat-main');
    if (document.visibilityState !== 'visible'
        || tabChatContent?.classList.contains('hidden')
        || !chatMain
        || getComputedStyle(chatMain).display === 'none'
        || !latestChatMessageTimestamp) return;
    markChatRoomRead(currentChatRoom, latestChatMessageTimestamp);
}

document.addEventListener('visibilitychange', markVisibleChatRoomRead);

// Hilfeseite-Modal auf dem Login-Bildschirm steuern
document.getElementById('open-help-modal-btn')?.addEventListener('click', () => {
    document.getElementById('help-modal')?.classList.remove('hidden');
    loadGitHubReadme('modal-github-readme-container');
});

document.getElementById('close-help-modal-btn')?.addEventListener('click', () => {
    document.getElementById('help-modal')?.classList.add('hidden');
});

document.getElementById('mobile-back-btn')?.addEventListener('click', () => {
    if (window.innerWidth < 768) {
        document.getElementById('chat-sidebar').style.display = 'flex';
        document.getElementById('chat-main').style.display = 'none';
    }
});


// Dynamisches Laden der HELP.md für beliebige Container
async function loadGitHubReadme(containerId = 'github-readme-container') {
    const container = document.getElementById(containerId);
    if (!container) return;

    container.innerHTML = '<span style="color: var(--text-muted); font-style: italic;">Anleitung wird geladen...</span>';

    try {
        const response = await fetch('https://raw.githubusercontent.com/MasterX185/Huette-Dangstetten/main/DOCUMENTATION/HELP.md');
        if (!response.ok) throw new Error('Anleitung konnte nicht geladen werden.');
        
        const markdownText = await response.text();
        container.innerHTML = renderMarkdownToHtml(markdownText);
    } catch (err) {
        container.innerHTML = `
            <p style="color: var(--danger);">Fehler beim Laden der Anleitung: ${escapeHtml(err.message)}</p>
            <p><a href="https://github.com/MasterX185/Huette-Dangstetten/blob/main/DOCUMENTATION/HELP.md" target="_blank" rel="noopener" style="color: var(--primary); font-weight: 600;">Direkt auf GitHub lesen</a></p>
        `;
    }
}


// 1. "Status öffnen"-Button auf der Login-Seite aktivieren
document.getElementById('open-event-status-btn')?.addEventListener('click', async () => {
    const accessKeyInput = document.getElementById('event-access-key-input');
    const accessKey = accessKeyInput ? accessKeyInput.value.trim() : '';

    if (!accessKey) {
        alert('Bitte gib zuerst deinen Anfrage-Schlüssel ein.');
        return;
    }

    try {
        await openGuestEventRequest(accessKey);
    } catch (error) {
        alert('Fehler beim Öffnen der Anfrage: ' + error.message);
    }
});

// 2. Gast-Nachricht senden
document.getElementById('guest-request-message-btn')?.addEventListener('click', async () => {
    const input = document.getElementById('guest-request-message-input');
    const text = input ? input.value.trim() : '';

    if (!text || !guestRequestSession?.accessKey) return;

    try {
        const result = await eventRequestApi({
            action: 'guest-message',
            accessKey: guestRequestSession.accessKey,
            text: text
        });
        input.value = '';
        renderGuestEventRequest(result);
    } catch (error) {
        alert('Fehler beim Senden der Nachricht: ' + error.message);
    }
});

// Enter-Taste im Gast-Chat unterstützen
document.getElementById('guest-request-message-input')?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        document.getElementById('guest-request-message-btn')?.click();
    }
});

// 3. Zurück zur Anmeldung (Gastansicht verlassen)
document.getElementById('guest-request-logout-btn')?.addEventListener('click', () => {
    guestRequestSession = null;
    sessionStorage.removeItem('event-request-access-key');
    guestRequestSection.classList.add('hidden');
    authSection.classList.remove('hidden');
});

// 4. Automatisch den Status beim Neuladen oder per E-Mail-Link (?accessKey=) öffnen
window.addEventListener('DOMContentLoaded', async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const keyFromUrl = urlParams.get('accessKey') || urlParams.get('key');
    const savedKey = keyFromUrl || sessionStorage.getItem('event-request-access-key');

    if (savedKey && !auth.currentUser) {
        try {
            await openGuestEventRequest(savedKey);
        } catch (e) {
            console.warn('Automatische Gast-Anmeldung fehlgeschlagen:', e);
            sessionStorage.removeItem('event-request-access-key');
        }
    }
});

authToggleBtn?.addEventListener('click', () => {
    isRegistering = !isRegistering;
    authTitle.innerText = isRegistering ? 'Registrieren' : 'Anmelden';
    authSubmitBtn.innerText = isRegistering ? 'Account erstellen' : 'Anmelden';
    nameGroup.style.display = isRegistering ? 'block' : 'none';
    if (forgotPasswordContainer) {
        forgotPasswordContainer.style.display = isRegistering ? 'none' : 'block';
    }
    authToggleText.innerText = isRegistering ? 'Bereits einen Account?' : 'Noch keinen Account?';
    authToggleBtn.innerText = isRegistering ? 'Anmelden' : 'Registrieren';
    authMessage.innerText = '';
});

authSubmitBtn?.addEventListener('click', async () => {
    const email = authEmail.value.trim();
    const password = authPassword.value;
    const name = authName.value.trim();
    authMessage.innerText = '';
    authMessage.style.color = 'var(--danger)';

    if (!email || !password) {
        authMessage.innerText = 'Bitte E-Mail und Passwort eingeben.';
        return;
    }

    try {
        if (isRegistering) {
            if (!name) { 
                authMessage.innerText = 'Bitte Namen eingeben.'; 
                return; 
            }
            const cred = await createUserWithEmailAndPassword(auth, email, password);
            await setDoc(doc(db, "users", cred.user.uid), {
                name,
                email,
                role: 'user',
                tags: [],
                design: DEFAULT_DESIGN,
                bottomNavigation: DEFAULT_BOTTOM_NAVIGATION,
                notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES }
            }, { merge: true });
            await sendEmailVerification(cred.user);
            authMessage.style.color = 'var(--success)';
            authMessage.innerText = 'Account erstellt! Bitte prüfe deinen Posteingang und bestätige deine E-Mail-Adresse.';
        } else {
            await signInWithEmailAndPassword(auth, email, password);
        }
    } catch (error) {
        authMessage.style.color = 'var(--danger)';
        if (error.code === 'auth/too-many-requests') {
            authMessage.innerText = 'Zu viele Anfragen in kurzer Zeit. Bitte warte einige Minuten.';
        } else if (error.code === 'auth/email-already-in-use') {
            authMessage.innerText = 'Diese E-Mail-Adresse wird bereits verwendet.';
        } else {
            authMessage.innerText = 'Fehler: ' + error.message;
        }
    }
});



if (forgotPasswordBtn) {
    forgotPasswordBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        const email = authEmail.value.trim();
        authMessage.innerText = '';

        if (!email) {
            authMessage.style.color = 'var(--danger)';
            authMessage.innerText = 'Bitte gib zuerst deine E-Mail-Adresse in das E-Mail-Feld ein.';
            return;
        }

        try {
            await sendPasswordResetEmail(auth, email);
            authMessage.style.color = 'var(--success)';
            authMessage.innerText = 'E-Mail zum Zurücksetzen des Passworts wurde versendet! Bitte prüfe deinen Posteingang.';
        } catch (error) {
            authMessage.style.color = 'var(--danger)';
            authMessage.innerText = 'Fehler beim Senden: ' + error.message;
        }
    });
}

async function signInWithProvider(provider, providerName) {
    authMessage.innerText = '';
    authMessage.style.color = 'var(--danger)';
    try {
        const result = await signInWithPopup(auth, provider);
        await ensureUserDocument(result.user);
    } catch (error) {
        if (error.code === 'auth/popup-blocked' || error.code === 'auth/popup-closed-by-user') {
            try {
                await signInWithRedirect(auth, provider);
            } catch (redirectErr) {
                authMessage.innerText = `${providerName}-Anmeldung fehlgeschlagen:${redirectErr.message}`;
            }
        } else {
            authMessage.innerText = `${providerName}-Anmeldung fehlgeschlagen:${error.message}`;
        }
    }
}

googleLoginBtn?.addEventListener('click', () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    signInWithProvider(provider, 'Google');
});

githubLoginBtn?.addEventListener('click', () => {
    const provider = new GithubAuthProvider();
    provider.addScope('user:email');
    signInWithProvider(provider, 'GitHub');
});

async function eventRequestApi(payload, requiresAuth = false) {
    const headers = { 'Content-Type': 'application/json' };
    if (requiresAuth && auth.currentUser) headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
    try {
        const response = await fetch(EVENT_REQUEST_WORKER_URL, { method: 'POST', headers, body: JSON.stringify(payload) });
        const result = await response.json();
        if (!response.ok) throw new Error(result?.error || 'Anfrage konnte nicht verarbeitet werden.');
        return result;
    } catch (err) {
        if (err.name === 'TypeError' || err.message === 'Failed to fetch') {
            throw new Error('Verbindung zum Server fehlgeschlagen. Bitte versuche es erneut.');
        }
        throw err;
    }
}

const eventRequestModal = document.getElementById('event-request-modal');
const guestRequestSection = document.getElementById('guest-request-section');
document.getElementById('open-event-request-btn')?.addEventListener('click', () => eventRequestModal.classList.remove('hidden'));
document.getElementById('close-event-request-modal-btn')?.addEventListener('click', () => eventRequestModal.classList.add('hidden'));

document.getElementById('event-request-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const resultEl = document.getElementById('event-request-result');
    resultEl.innerText = 'Anfrage wird gesendet …';
    try {
        const result = await eventRequestApi({
            action: 'create',
            name: document.getElementById('event-request-name').value,
            email: document.getElementById('event-request-email').value,
            eventDate: document.getElementById('event-request-date').value,
            details: document.getElementById('event-request-details').value
        });
        resultEl.innerHTML = `Dein Anfrage-Schlüssel: <strong>${escapeHtml(result.accessKey)}</strong><br>Bitte sicher speichern. Mit ihm kannst du Status und Nachrichten später wieder öffnen.`;
        document.getElementById('event-access-key-input').value = result.accessKey;
        document.getElementById('event-request-form').reset();
    } catch (error) {
        resultEl.innerText = error.message;
    }
});

async function openGuestEventRequest(accessKey) {
    const result = await eventRequestApi({ action: 'guest-status', accessKey });
    guestRequestSession = { accessKey };
    sessionStorage.setItem('event-request-access-key', accessKey);
    authSection.classList.add('hidden');
    guestRequestSection.classList.remove('hidden');
    renderGuestEventRequest(result);
}

function getStatusBadge(status) {
    const labels = {
        'neu': 'Neu',
        'in_pruefung': 'In Prüfung',
        'angenommen': 'Angenommen',
        'abgelehnt': 'Abgelehnt'
    };
    const label = labels[status] || status || 'Neu';
    return `<span class="request-status-badge status-badge-${status}">${escapeHtml(label)}</span>`;
}

function renderGuestEventRequest(data) {
    const request = data.request;
    const statusContainer = document.getElementById('guest-request-status');
    if (statusContainer) {
        statusContainer.innerHTML = `
            <div class="req-card">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <span style="font-size:0.75rem; font-weight:700; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.05em;">Anfrage-Status</span>
                    ${getStatusBadge(request.status)}
                </div>
                <div style="font-size:1rem; font-weight:700; color:var(--text);">${escapeHtml(request.eventDate)}</div>
                <div style="font-size:0.88rem; color:var(--text-muted); margin-top:8px; line-height:1.5;">${escapeHtml(request.adminNote || 'Noch keine Rückmeldung vom Team.')}</div>
            </div>
        `;
    }
    const messages = document.getElementById('guest-request-messages');
    if (messages) {
        messages.innerHTML = '';
        (data.messages || []).forEach(message => {
            const item = document.createElement('div');
            item.className = `guest-message ${message.sender === 'admin' ? 'admin' : ''}`;
            item.innerHTML = `<strong>${message.sender === 'admin' ? 'HüttenPortal-Team' : 'Du'}</strong><br>${escapeHtml(message.text)}`;
            messages.appendChild(item);
        });
        messages.scrollTop = messages.scrollHeight;
    }
}

async function loadAdminEventRequests() {
    if (currentUserData?.role !== 'admin') return;
    const list = document.getElementById('admin-event-request-list');
    if (!list) return;
    list.innerHTML = '<span style="font-size:0.85rem; color:var(--text-muted); font-style:italic;">Anfragen werden geladen …</span>';
    try {
        const result = await eventRequestApi({ action: 'admin-list' }, true);
        adminEventRequests = result.requests || [];
        list.innerHTML = adminEventRequests.length ? '' : '<span style="font-size:0.85rem; color:var(--text-muted); font-style:italic;">Keine Event-Anfragen vorhanden.</span>';
        adminEventRequests.forEach(request => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `request-list-item ${activeAdminEventRequest === request.id ? 'active' : ''}`;
            button.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:6px;">
                    <strong style="font-size:0.95rem; color:var(--text);">${escapeHtml(request.name)}</strong>${getStatusBadge(request.status)}
                </div>
                <div style="font-size:0.8rem; color:var(--text-muted); display:flex; align-items:center; gap:6px;">
                    <svg class="icon icon-sm" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                    ${escapeHtml(request.eventDate)}
                </div>
            `;
            button.onclick = () => openAdminEventRequest(request.id);
            list.appendChild(button);
        });
    } catch (error) { list.innerText = error.message; }
}

async function openAdminEventRequest(requestId) {
    try {
        activeAdminEventRequest = requestId;
        const result = await eventRequestApi({ action: 'admin-detail', requestId }, true);
        const request = result.request;
        const detail = document.getElementById('admin-event-request-detail');
        if (!detail) return;

        detail.innerHTML = `
            <div class="req-card" style="background:var(--surface); border-radius:18px; border:1px solid var(--border-strong); padding:20px; margin-bottom:16px;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:14px; gap:12px;">
                    <div>
                        <h3 style="margin:0; font-size:1.2rem; font-weight:700;">${escapeHtml(request.name)}</h3>
                        <div style="font-size:0.85rem; color:var(--text-muted); margin-top:3px;">
                            <a href="mailto:${escapeHtml(request.email)}" style="color:var(--primary); text-decoration:none; font-weight:600;">${escapeHtml(request.email)}</a>
                        </div>
                    </div>
                    ${getStatusBadge(request.status)}
                </div>

                <div class="inv-info-grid" style="margin-bottom:16px;">
                    <div class="inv-info-row">
                        <div class="inv-info-icon"><svg class="icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div>
                        <div>
                            <div class="inv-info-label">Wunschdatum</div>
                            <div class="inv-info-value">${escapeHtml(request.eventDate)}</div>
                        </div>
                    </div>
                    <div class="inv-info-row">
                        <div class="inv-info-icon"><svg class="icon" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg></div>
                        <div>
                            <div class="inv-info-label">Beschreibung / Wünsche</div>
                            <div class="inv-info-value" style="white-space:pre-wrap; margin-top:4px;">${escapeHtml(request.details)}</div>
                        </div>
                    </div>
                </div>

                <div style="border-top:1px solid var(--border-strong); padding-top:16px; margin-top:16px;">
                    <label style="display:block; font-size:0.75rem; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:var(--text-muted); margin-bottom:8px;">Status &amp; Rückmeldung bearbeiten</label>
                    <div style="display:flex; gap:10px; margin-bottom:10px; flex-wrap:wrap;">
                        <select id="admin-request-status" style="flex:1; min-width:140px;">
                            <option value="neu">Neu</option>
                            <option value="in_pruefung">In Prüfung</option>
                            <option value="angenommen">Angenommen</option>
                            <option value="abgelehnt">Abgelehnt</option>
                        </select>
                        <button id="admin-request-save-btn" class="small-btn" type="button" style="flex-shrink:0;">Status speichern</button>
                    </div>
                    <textarea id="admin-request-note" rows="3" placeholder="Interne Notiz oder Rückmeldung für den Anfrager">${escapeHtml(request.adminNote || '')}</textarea>
                </div>
            </div>

            <div class="req-card" style="background:var(--surface); border-radius:18px; border:1px solid var(--border-strong); padding:20px;">
                <h4 style="margin:0 0 12px; font-size:0.95rem; font-weight:700;">Nachrichtenverlauf</h4>
                <div id="admin-request-messages" class="guest-chat" style="margin-bottom:12px; max-height:280px; overflow-y:auto;"></div>
                <div style="display:flex; gap:8px;">
                    <input id="admin-request-message-input" type="text" placeholder="Nachricht an ${escapeHtml(request.name)} schreiben...">
                    <button id="admin-request-message-btn" class="small-btn" type="button" style="flex-shrink:0;">Senden</button>
                </div>
            </div>
        `;
        document.getElementById('admin-request-status').value = request.status;
        const messages = document.getElementById('admin-request-messages');
        (result.messages || []).forEach(message => {
            const item = document.createElement('div');
            item.className = `guest-message ${message.sender === 'admin' ? 'admin' : ''}`;
            item.innerHTML = `<strong>${message.sender === 'admin' ? 'HüttenPortal-Team' : escapeHtml(request.name)}</strong><br>${escapeHtml(message.text)}`;
            messages.appendChild(item);
        });
        messages.scrollTop = messages.scrollHeight;

        document.getElementById('admin-request-save-btn').onclick = async () => {
            const updated = await eventRequestApi({ action: 'admin-update', requestId, status: document.getElementById('admin-request-status').value, adminNote: document.getElementById('admin-request-note').value }, true);
            await openAdminEventRequest(requestId);
            await loadAdminEventRequests();
            return updated;
        };
        document.getElementById('admin-request-message-btn').onclick = async () => {
            const input = document.getElementById('admin-request-message-input');
            if (!input.value.trim()) return;
            await eventRequestApi({ action: 'admin-message', requestId, text: input.value }, true);
            await openAdminEventRequest(requestId);
        };
        await loadAdminEventRequests();
    } catch (error) { document.getElementById('admin-event-request-detail').innerText = error.message; }
}

onAuthStateChanged(auth, async (user) => {
    if (user) {
        guestRequestSection.classList.add('hidden');
        currentUserData = await ensureUserDocument(user);
        applyDesign(currentUserData.design || DEFAULT_DESIGN);
        authSection.classList.add('hidden');
        appSection.classList.remove('hidden');
        updateUIForCurrentUser();
        initApp();
        await handleRSVPFromURL();
    } else {
        if (guestRequestSession) return;
        currentUserData = null;
        homePendingInvitations = [];
        homeUpcomingEvents = [];
        homeInvitationError = '';
        homeInvitationRequestId++;
        applyNavigationMode(false);
        festivalsList = [];
        drinkCatalog = [];
        flatRatesList = [];
        drinkEntriesList = [];
        appInitialized = false;
        stopAllListeners();
        authSection.classList.remove('hidden');
        appSection.classList.add('hidden');
    }
});

function updateUIForCurrentUser() {
    if (!currentUserData) return;

    const nameEl = document.getElementById('user-display-name');
    const badgeEl = document.getElementById('header-user-badge');
    const roleBadge = document.getElementById('user-role-badge');

    if (nameEl) nameEl.innerText = currentUserData.name || 'Nutzer';
    if (badgeEl) badgeEl.innerText = currentUserData.name || 'Nutzer';

    const profileName = document.getElementById('profile-name-display');
    const profileAvatar = document.getElementById('user-profile-avatar');
    if (profileName) profileName.innerText = currentUserData.name || 'Profilbild';
    if (profileAvatar) profileAvatar.innerHTML = getAvatarMarkup(currentUserData);

    const isAdmin = currentUserData.role === 'admin';
    menuEventRequestsBtn?.classList.toggle('hidden', !isAdmin);
    if (roleBadge) {
        roleBadge.innerText = isAdmin ? 'Admin' : 'User';
        roleBadge.className = isAdmin ? 'badge-admin' : 'badge-user';
    }

    const adminElements = [
        document.getElementById('admin-section'),
        document.getElementById('admin-invite-creator-card'),
        document.getElementById('blog-admin-create')
    ];

    adminElements.forEach(el => {
        if (el) {
            if (isAdmin) el.classList.remove('hidden');
            else el.classList.add('hidden');
        }
    });

    renderProfileTags();
    renderNotificationSettings();
    applyNavigationMode(Boolean(currentUserData.bottomNavigation ?? DEFAULT_BOTTOM_NAVIGATION));
    const adminEmailControl = document.getElementById('admin-email-control');
    adminEmailControl?.classList.toggle('hidden', !isAdmin);
    document.getElementById('leaderboard-admin-controls')?.classList.toggle('hidden', !isAdmin);
    if (isAdmin) loadAdminEmailSetting();
    updateVerificationStatusUI();
}

const notificationPreferenceFields = {
    emailEnabled: 'notify-email-enabled',
    blog: 'notify-blog',
    chat: 'notify-chat',
    invitations: 'notify-invitations',
    eventRequests: 'notify-event-requests'
};

function renderNotificationSettings() {
    const preferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(currentUserData?.notificationPreferences || {}) };
    Object.entries(notificationPreferenceFields).forEach(([key, id]) => {
        const checkbox = document.getElementById(id);
        if (checkbox) checkbox.checked = Boolean(preferences[key]);
    });
    setEmailNotificationOptionsEnabled(preferences.emailEnabled);
}

function setEmailNotificationOptionsEnabled(enabled) {
    const options = document.getElementById('email-notification-options');
    if (options) {
        options.classList.toggle('notification-options-disabled', !enabled);
        options.setAttribute('aria-disabled', String(!enabled));
    }
    ['notify-blog', 'notify-chat', 'notify-invitations', 'notify-event-requests'].forEach(id => {
        const checkbox = document.getElementById(id);
        if (checkbox) checkbox.disabled = !enabled;
    });
}

async function saveNotificationPreferences() {
    if (!auth.currentUser) return;
    const notificationPreferences = {};
    Object.entries(notificationPreferenceFields).forEach(([key, id]) => {
        notificationPreferences[key] = Boolean(document.getElementById(id)?.checked);
    });
    await updateDoc(doc(db, 'users', auth.currentUser.uid), { notificationPreferences });
    currentUserData.notificationPreferences = notificationPreferences;
    const status = document.getElementById('notification-status');
    if (status) status.innerText = 'Einstellungen gespeichert.';
}

async function dispatchNotifications(type, recipientUids, title, body, data = {}) {
    if (!auth.currentUser || !recipientUids?.length) return null;
    const token = await auth.currentUser.getIdToken();
    const response = await fetch(NOTIFICATION_WORKER_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, recipientUids, title, body, data })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result?.error || 'E-Mail-Auftrag konnte nicht archiviert werden.');
    return result;
}

async function emailSettingsApi(action, enabled) {
    if (!auth.currentUser) throw new Error('Du musst angemeldet sein.');
    const token = await auth.currentUser.getIdToken();
    const response = await fetch(EMAIL_SETTINGS_WORKER_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...(typeof enabled === 'boolean' ? { enabled } : {}) })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result?.error || 'E-Mail-Einstellung konnte nicht gespeichert werden.');
    return result;
}

async function loadAdminEmailSetting() {
    const checkbox = document.getElementById('admin-email-enabled');
    const status = document.getElementById('admin-email-status');
    if (!checkbox || currentUserData?.role !== 'admin') return;
    checkbox.disabled = true;
    if (status) status.innerText = 'Einstellung wird geladen …';
    try {
        const result = await emailSettingsApi('get');
        checkbox.checked = result.enabled;
        checkbox.disabled = false;
        if (status) status.innerText = result.enabled ? 'E-Mail-Versand ist aktiviert.' : 'E-Mail-Versand ist pausiert.';
    } catch (error) {
        if (status) status.innerText = `Einstellung konnte nicht geladen werden: ${error.message}`;
    }
}

['notify-blog', 'notify-chat', 'notify-invitations', 'notify-event-requests'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', saveNotificationPreferences);
});
document.getElementById('notify-email-enabled')?.addEventListener('change', (event) => {
    setEmailNotificationOptionsEnabled(event.target.checked);
    saveNotificationPreferences();
});

document.getElementById('admin-email-enabled')?.addEventListener('change', async (event) => {
    const checkbox = event.currentTarget;
    const status = document.getElementById('admin-email-status');
    if (currentUserData?.role !== 'admin') {
        checkbox.checked = !checkbox.checked;
        return;
    }
    const enabled = checkbox.checked;
    checkbox.disabled = true;
    if (status) status.innerText = 'Einstellung wird gespeichert …';
    try {
        await emailSettingsApi('set', enabled);
        if (status) status.innerText = enabled ? 'E-Mail-Versand ist aktiviert.' : 'E-Mail-Versand ist pausiert.';
    } catch (error) {
        checkbox.checked = !enabled;
        if (status) status.innerText = `Einstellung konnte nicht gespeichert werden: ${error.message}`;
    } finally {
        checkbox.disabled = false;
    }
});

document.getElementById('change-email-btn')?.addEventListener('click', async () => {
    const newEmail = document.getElementById('new-email-input').value.trim();
    const msg = document.getElementById('email-change-msg');
    const user = auth.currentUser;

    if (!newEmail || !user) {
        if (msg) {
            msg.style.color = 'var(--danger)';
            msg.innerText = 'Bitte gib eine neue E-Mail-Adresse ein.';
        }
        return;
    }

    try {
        await verifyBeforeUpdateEmail(user, newEmail);
        msg.style.color = '#10b981';
        msg.innerText = 'Eine Bestätigungs-E-Mail wurde an die neue Adresse gesendet. Bitte klicke auf den Link in der E-Mail.';
    } catch (err) {
        msg.style.color = 'var(--danger)';
        
        // Neu-Anmeldung erforderlich abfangen
        if (err.code === 'auth/requires-recent-login') {
            msg.innerText = 'Aus Sicherheitsgründen musst du dich kurz ab- und wieder anmelden, um deine E-Mail-Adresse zu ändern.';
        } else {
            msg.innerText = 'Fehler: ' + err.message;
        }
    }
});

document.getElementById('logout-btn')?.addEventListener('click', () => signOut(auth));

document.getElementById('upload-profile-image-btn')?.addEventListener('click', async () => {
    const fileInput = document.getElementById('profile-image-file-input');
    const file = fileInput?.files?.[0];
    if (!file || !auth.currentUser) {
        alert('Bitte ein Bild auswählen.');
        return;
    }

    try {
        const result = await uploadImageToWorker(file, 'profile');
        await updateDoc(doc(db, 'users', auth.currentUser.uid), { photoURL: result.url });
        currentUserData.photoURL = result.url;
        updateUIForCurrentUser();
        updateChatRoomsList();
        fileInput.value = '';
        alert('Profilbild erfolgreich gespeichert.');
    } catch (err) {
        alert('Fehler beim Speichern des Profilbilds: ' + err.message);
    }
});

function initApp() {
    if (appInitialized) return;
    appInitialized = true;
    if (currentUserData && currentUserData.role === 'admin') {
        initMap();
        initFlatpickr();
    }
    loadUsers();
    loadTags();
    loadTemplates();
    loadLocations();
    loadInvitations();
    loadBlogs();
    loadDrinkLeaderboardData();
    selectAppMenuTab('home');
}

function initMap() {
    if (map) return;
    const mapContainer = document.getElementById('map');
    if (!mapContainer) return;

    map = L.map('map').setView([47.5750, 8.2860], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(map);
}

function initFlatpickr() {
    const pickerEl = document.getElementById('datetime-picker');
    if (pickerEl && !pickerEl._flatpickr) {
        flatpickr("#datetime-picker", {
            enableTime: true,
            dateFormat: "d.m.Y H:i",
            time_24hr: true,
            locale: "de",
            defaultDate: new Date()
        });
    }
}

function loadUsers() {
    const unsub = onSnapshot(collection(db, "users"), (snapshot) => {
        usersList = [];
        snapshot.forEach(docSnap => {
            const data = docSnap.data();
            if (auth.currentUser && docSnap.id === auth.currentUser.uid) {
                currentUserData = data;
                updateUIForCurrentUser();
            }
            usersList.push({ id: docSnap.id, ...data });
        });
        renderDrinkLeaderboard();
        if (currentUserData && currentUserData.role === 'admin') {
            renderUserChips();
            renderAdminUsers();
        }
        renderProfileTags();
        updateChatRoomsList();
        refreshHomeChatSubscriptions();
        renderHomeOverview();
    });
    activeUnsubscribes.push(unsub);
}

function loadTags() {
    const unsub = onSnapshot(collection(db, "tags"), (snapshot) => {
        tagsList = [];
        snapshot.forEach(docSnap => tagsList.push({ id: docSnap.id, ...docSnap.data() }));
        if (currentUserData && currentUserData.role === 'admin') {
            renderAdminTags();
            renderAdminUsers();
        }
        updateChatRoomsList();
        refreshHomeChatSubscriptions();
    });
    activeUnsubscribes.push(unsub);
}

window.deleteTemplate = async (templateId) => {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    if (!confirm('Möchtest du diese Vorlage wirklich löschen?')) return;
    try {
        await deleteDoc(doc(db, "templates", templateId));
        const select = document.getElementById('template-select');
        if (select && select.value === templateId) {
            select.value = '';
            document.getElementById('delete-template-btn')?.classList.add('hidden');
        }
    } catch (err) {
        alert('Fehler beim Löschen der Vorlage: ' + err.message);
    }
};

function renderAdminTemplates() {
    const container = document.getElementById('saved-templates-management-list');
    if (!container) return;
    if (!templatesList.length) {
        container.innerHTML = '<span style="font-size:0.8rem; color:var(--text-muted); font-style:italic;">Keine gespeicherten Vorlagen vorhanden.</span>';
        return;
    }
    container.innerHTML = '';
    templatesList.forEach(tpl => {
        const item = document.createElement('div');
        item.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:10px 14px; background:var(--surface-container); border:1px solid var(--border); border-radius:12px; margin-bottom:6px; gap:12px;';
        item.innerHTML = `
            <div style="min-width:0; flex:1;">
                <strong style="font-size:0.9rem; color:var(--text); display:block; text-overflow:ellipsis; overflow:hidden; white-space:nowrap;">${escapeHtml(tpl.name)}</strong>
                <div style="font-size:0.78rem; color:var(--text-muted); text-overflow:ellipsis; overflow:hidden; white-space:nowrap; margin-top:2px;">${escapeHtml(tpl.subject || 'Kein Betreff')}</div>
            </div>
            <button class="small-btn delete-btn" onclick="window.deleteTemplate('${tpl.id}')" style="padding:6px 12px; font-size:0.78rem; flex-shrink:0;">Löschen</button>
        `;
        container.appendChild(item);
    });
}

function loadTemplates() {
    const unsub = onSnapshot(collection(db, "templates"), (snapshot) => {
        templatesList = [];
        snapshot.forEach(docSnap => templatesList.push({ id: docSnap.id, ...docSnap.data() }));

        const select = document.getElementById('template-select');
        if (select) {
            const currentVal = select.value;
            select.innerHTML = '<option value="">-- Neue Nachricht / Keine Vorlage --</option>';
            templatesList.forEach(tpl => {
                const opt = document.createElement('option');
                opt.value = tpl.id;
                opt.innerText = tpl.name;
                select.appendChild(opt);
            });
            select.value = currentVal;
            const delBtn = document.getElementById('delete-template-btn');
            if (delBtn) delBtn.classList.toggle('hidden', !select.value);
        }
        renderAdminTemplates();
    });
    activeUnsubscribes.push(unsub);
}

document.getElementById('template-select')?.addEventListener('change', (e) => {
    const tplId = e.target.value;
    const delBtn = document.getElementById('delete-template-btn');
    if (delBtn) delBtn.classList.toggle('hidden', !tplId);
    const tpl = templatesList.find(t => t.id === tplId);
    if (tpl) {
        document.getElementById('email-subject-input').value = tpl.subject || '';
        document.getElementById('email-message-input').value = tpl.content || '';
    }
});

document.getElementById('delete-template-btn')?.addEventListener('click', () => {
    const select = document.getElementById('template-select');
    if (select && select.value) {
        window.deleteTemplate(select.value);
    }
});

document.getElementById('save-template-btn')?.addEventListener('click', async () => {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    const nameInput = document.getElementById('template-name-input');
    const name = nameInput.value.trim();
    const subject = document.getElementById('email-subject-input').value;
    const content = document.getElementById('email-message-input').value;

    if (!name) {
        alert('Bitte gib einen Namen für die Vorlage ein.');
        return;
    }

    try {
        await addDoc(collection(db, "templates"), {
            name,
            subject,
            content,
            createdAt: serverTimestamp()
        });
        alert('Vorlage erfolgreich gespeichert!');
        nameInput.value = '';
    } catch (err) {
        alert('Fehler beim Speichern der Vorlage: ' + err.message);
    }
});

function formatBlogDateTime(type) {
    const now = new Date();
    const date = now.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const time = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    if (type === 'date') return date;
    if (type === 'time') return time;
    return `${date}${time}`;
}

function replaceBlogTokens(value) {
    return String(value || '').replace(/\{\{\s*(date|time|datetime)\s*\}\}/gi, (_, token) => formatBlogDateTime(token.toLowerCase()));
}

function formatBlogInline(value) {
    return escapeHtml(value)
        .replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/gi, '<img src="$2" alt="$1" loading="lazy">')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, '<a href="$2" target="_blank" rel="noopener">$1</a>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/__(.+?)__/g, '<strong>$1</strong>')
        .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
        .replace(/_([^_\n]+)_/g, '<em>$1</em>')
        .replace(/~~(.+?)~~/g, '<del>$1</del>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\n/g, '<br>');
}

function renderMarkdownToHtml(markdownText) {
    if (!markdownText) return '';

    let html = replaceBlogTokens(markdownText)
        .replace(/\r\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n');

    const tokens = html.split(/\n\n+/);
    const formatted = tokens.map(block => {
        const trimmed = block.trim();
        if (!trimmed) return '';

        if (/^#{1,6}\s/.test(trimmed)) {
            const level = trimmed.match(/^#+/)[0].length;
            const text = trimmed.replace(/^#{1,6}\s*/, '');
            return `<h${level}>${formatBlogInline(text)}</h${level}>`;
        }

        if (/^>\s?/.test(trimmed)) {
            const quote = trimmed.replace(/^>\s?/gm, '');
            return `<blockquote>${formatBlogInline(quote)}</blockquote>`;
        }

        if (/^---+$/.test(trimmed)) {
            return '<hr>';
        }

        if (/^!\[[^\]]*\]\(https?:\/\/[^\s)]+\)$/i.test(trimmed)) {
            return `<figure>${formatBlogInline(trimmed)}</figure>`;
        }

        if (/^[-*+]\s+/.test(trimmed)) {
            const items = trimmed.split(/\n(?=[-*+]\s+)/).map(item => item.replace(/^[-*+]\s+/, '')).map(item => `<li>${formatBlogInline(item)}</li>`).join('');
            return `<ul>${items}</ul>`;
        }

        if (/^\d+\.\s+/.test(trimmed)) {
            const items = trimmed.split(/\n(?=\d+\.\s+)/).map(item => item.replace(/^\d+\.\s+/, '')).map(item => `<li>${formatBlogInline(item)}</li>`).join('');
            return `<ol>${items}</ol>`;
        }

        if (/^```/.test(trimmed)) {
            return `<pre><code>${escapeHtml(trimmed.replace(/^```\w*\n?|```$/g, ''))}</code></pre>`;
        }

        return `<p>${formatBlogInline(trimmed)}</p>`;
    });

    return formatted.join('');
}

function renderBlogContent(content) {
    const normalized = String(content || '');
    if (!normalized.trim()) return '<p>Kein Inhalt vorhanden.</p>';

    const hasHtml = /<\s*(p|div|h[1-6]|ul|ol|li|strong|em|a|blockquote|img|code|pre|br)\b/i.test(normalized);

    if (hasHtml) {
        const safeHtml = normalized
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/on\w+="[^"]*"/gi, '')
            .replace(/on\w+='[^']*'/gi, '')
            .replace(/href="javascript:[^"]*"/gi, 'href="#"');
        return replaceBlogTokens(safeHtml);
    }

    return renderMarkdownToHtml(normalized);
}

function loadBlogs() {
    const unsub = onSnapshot(query(collection(db, "blogs"), orderBy("createdAt", "desc")), (snapshot) => {
        const container = document.getElementById('blog-list');
        if (!container) return;
        container.innerHTML = '';

        if (snapshot.empty) {
            container.innerHTML = '<em>Es wurden noch keine Blogbeiträge veröffentlicht.</em>';
            return;
        }

        snapshot.forEach(docSnap => {
            const blog = docSnap.data();
            const article = document.createElement('article');
            article.className = 'card';
            article.dataset.blogId = docSnap.id;
            article.style.padding = '18px';
            article.innerHTML = `
                <div style="display:flex; justify-content:space-between; gap:12px; align-items:flex-start; margin-bottom:12px;">
                    <div>
                        <h4 style="margin:0 0 6px;">${escapeHtml(blog.title || 'Ohne Titel')}</h4>
                        <div style="font-size:0.75rem; color:var(--text-muted);">Von ${escapeHtml(blog.author || 'Unbekannt')} · ${blog.createdAt ? new Date(blog.createdAt.toDate()).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'Datum unbekannt'}</div>
                    </div>
                    ${currentUserData && currentUserData.role === 'admin' ? `
                        <div style="display:flex; gap:6px; flex-wrap:wrap;">
                            <button class="small-btn btn-secondary" onclick="window.editBlog('${docSnap.id}')">Bearbeiten</button>
                            <button class="small-btn delete-btn" onclick="window.deleteBlog('${docSnap.id}')">Löschen</button>
                        </div>
                    ` : ''}
                </div>
                <div class="blog-preview" style="margin-top:0; padding:0; border:none; background:transparent;">
                    <div class="blog-content">${renderBlogContent(blog.content)}</div>
                </div>
            `;
            container.appendChild(article);
        });
    });
    activeUnsubscribes.push(unsub);
}

window.editBlog = async (blogId) => {
    if (!currentUserData || currentUserData.role !== 'admin') return;

    try {
        const docSnap = await getDoc(doc(db, 'blogs', blogId));
        if (!docSnap.exists()) return;

        const blog = docSnap.data();
        const titleInput = document.getElementById('blog-title-input');
        const contentInput = document.getElementById('blog-content-input');
        const formTitle = document.getElementById('blog-form-title');
        const cancelBtn = document.getElementById('cancel-blog-edit-btn');
        const createBtn = document.getElementById('create-blog-btn');

        titleInput.value = blog.title || '';
        contentInput.value = blog.content || '';
        document.getElementById('blog-admin-create').classList.remove('hidden');
        formTitle.innerText = 'Blogbeitrag bearbeiten';
        createBtn.innerText = 'Änderungen speichern';
        cancelBtn.classList.remove('hidden');
        cancelBtn.dataset.blogId = blogId;
        createBtn.dataset.blogId = blogId;
        updateBlogPreview();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
        alert('Fehler beim Laden des Blogbeitrags: ' + err.message);
    }
};

window.deleteBlog = async (blogId) => {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    if (!confirm('Diesen Blogbeitrag wirklich löschen?')) return;

    try {
        await deleteDoc(doc(db, 'blogs', blogId));
    } catch (err) {
        alert('Fehler beim Löschen des Blogbeitrags: ' + err.message);
    }
};

function resetBlogForm() {
    document.getElementById('blog-title-input').value = '';
    document.getElementById('blog-content-input').value = '';
    document.getElementById('blog-form-title').innerText = 'Neuen Blogbeitrag erstellen';
    document.getElementById('create-blog-btn').innerText = 'Beitrag veröffentlichen';
    document.getElementById('create-blog-btn').removeAttribute('data-blog-id');
    document.getElementById('cancel-blog-edit-btn').classList.add('hidden');
    document.getElementById('cancel-blog-edit-btn').removeAttribute('data-blog-id');
    updateBlogPreview();
}

function insertBlogMarkdown(type) {
    const input = document.getElementById('blog-content-input');
    if (!input) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const selected = input.value.substring(start, end) || 'Text';
    const formats = {
        bold: `**${selected}**`, italic: `*${selected}*`, heading: `\n## ${selected}`,
        heading2: `\n### ${selected}`, quote: `\n> ${selected}`, list: `\n- ${selected}`,
        'ordered-list': `\n1. ${selected}`, link: `[${selected}](https://example.com)`,
        code: `\`${selected}\``, codeblock: `\n\n\`\`\`\n${selected}\n\`\`\``,
        image: `\n![Bild](${selected})\n`, separator: '\n\n---\n\n',
        date: '{{date}}', time: '{{time}}', datetime: '{{datetime}}'
    };
    input.setRangeText(formats[type] || selected, start, end, 'end');
    input.focus();
    updateBlogPreview();
}

window.insertBlogImageUrl = () => {
    const urlInput = document.getElementById('blog-image-url-input');
    const contentInput = document.getElementById('blog-content-input');
    const url = urlInput?.value.trim();
    if (!url || !contentInput) return alert('Bitte gib eine Bild-URL ein.');
    const markdown = `\n![Bild](${url})\n`;
    contentInput.setRangeText(markdown, contentInput.selectionStart, contentInput.selectionEnd, 'end');
    contentInput.focus();
    urlInput.value = '';
    updateBlogPreview();
};

window.uploadBlogImageToExternalApi = async () => {
    const fileInput = document.getElementById('blog-image-file-input');
    const contentInput = document.getElementById('blog-content-input');
    const file = fileInput?.files?.[0];
    if (!file || !contentInput) return alert('Bitte ein Bild auswählen.');
    try {
        const result = await uploadImageToWorker(file, 'blog');
        contentInput.setRangeText(`\n![Bild](${result.url})\n`, contentInput.selectionStart, contentInput.selectionEnd, 'end');
        contentInput.focus();
        fileInput.value = '';
        updateBlogPreview();
    } catch (err) {
        alert('Fehler beim Upload: ' + err.message);
    }
};

async function uploadImageToWorker(file, purpose) {
    if (IMAGE_UPLOAD_WORKER_URL.includes('YOUR_ACCOUNT')) {
        throw new Error('IMAGE_UPLOAD_WORKER_URL wurde in app.js noch nicht konfiguriert.');
    }
    if (!auth.currentUser) throw new Error('Du musst angemeldet sein.');

    const formData = new FormData();
    formData.append('image', file);
    formData.append('purpose', purpose);
    const token = await auth.currentUser.getIdToken();
    const response = await fetch(IMAGE_UPLOAD_WORKER_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData
    });
    const result = await response.json();
    if (!response.ok || !result?.url) throw new Error(result?.error || 'Bild-Upload fehlgeschlagen.');
    return result;
}

function applyBlogFormat(type) {
    insertBlogMarkdown(type);
}

function updateBlogPreview() {
    const preview = document.getElementById('blog-preview-content');
    const input = document.getElementById('blog-content-input');
    if (!preview || !input) return;
    preview.innerHTML = renderBlogContent(input.value);
}

document.querySelectorAll('.blog-toolbar-btn').forEach(button => {
    button.addEventListener('click', () => applyBlogFormat(button.dataset.format));
});

document.getElementById('blog-add-image-btn')?.addEventListener('click', window.insertBlogImageUrl);
document.getElementById('blog-upload-image-btn')?.addEventListener('click', window.uploadBlogImageToExternalApi);

document.getElementById('blog-content-input')?.addEventListener('input', updateBlogPreview);
document.getElementById('cancel-blog-edit-btn')?.addEventListener('click', resetBlogForm);

document.getElementById('create-blog-btn')?.addEventListener('click', async () => {
    if (!currentUserData || currentUserData.role !== 'admin') return;

    const titleInput = document.getElementById('blog-title-input');
    const contentInput = document.getElementById('blog-content-input');
    const title = titleInput.value.trim();
    const content = replaceBlogTokens(contentInput.value.trim());

    if (!title || !content) {
        alert('Bitte Titel und Inhalt für den Blogbeitrag eingeben.');
        return;
    }

    const blogId = document.getElementById('create-blog-btn').dataset.blogId;

    let blogSaved = false;
    try {
        if (blogId) {
            await updateDoc(doc(db, 'blogs', blogId), {
                title,
                content,
                author: currentUserData.name || auth.currentUser.email,
                updatedAt: serverTimestamp()
            });
            blogSaved = true;
            const result = await dispatchNotifications('blog', usersList.map(user => user.id), 'Blogbeitrag aktualisiert', title, { blogId });
            alert(result?.emailEnabled === false
                ? 'Blogbeitrag aktualisiert. Der globale E-Mail-Versand ist pausiert.'
                : result?.email
                    ? `Blogbeitrag aktualisiert; E-Mail-Aufträge für ${result.email} Empfänger wurden vorgemerkt.`
                    : 'Blogbeitrag aktualisiert; es gibt keine passenden E-Mail-Empfänger.');
        } else {
            const blogRef = await addDoc(collection(db, 'blogs'), {
                title,
                content,
                author: currentUserData.name || auth.currentUser.email,
                createdAt: serverTimestamp()
            });
            blogSaved = true;
            const result = await dispatchNotifications('blog', usersList.map(user => user.id), 'Neuer Blogbeitrag', title, { blogId: blogRef.id });
            alert(result?.emailEnabled === false
                ? 'Blogbeitrag veröffentlicht. Der globale E-Mail-Versand ist pausiert.'
                : result?.email
                    ? `Blogbeitrag veröffentlicht; E-Mail-Aufträge für ${result.email} Empfänger wurden vorgemerkt.`
                    : 'Blogbeitrag veröffentlicht; es gibt keine passenden E-Mail-Empfänger.');
        }

        resetBlogForm();
    } catch (err) {
        alert(blogSaved
            ? 'Blogbeitrag gespeichert, aber der E-Mail-Auftrag ist fehlgeschlagen: ' + err.message
            : 'Fehler beim Speichern des Blogbeitrags: ' + err.message);
    }
});

function formatEuro(cents) {
    return (Number(cents || 0) / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

function getFestivalLabel(festival) {
    const date = festival.date
        ? ` · ${new Date(`${festival.date}T00:00:00`).toLocaleDateString('de-DE')}`
        : '';
    return `${festival.name || 'Hüttenfest'}${date}`;
}

function populateLeaderboardSelect(selectId, options, placeholder, selectFirst = false) {
    const select = document.getElementById(selectId);
    if (!select) return;
    const previousValue = select.value;
    select.innerHTML = `<option value="">${escapeHtml(placeholder)}</option>${options.map(option =>
        `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`
    ).join('')}`;
    if (options.some(option => option.value === previousValue)) {
        select.value = previousValue;
    } else if (selectFirst && options.length) {
        select.value = options[0].value;
    }
}

function updateLeaderboardControls() {
    const festivals = festivalsList
        .slice()
        .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.name || '').localeCompare(b.name || ''))
        .map(festival => ({ value: festival.id, label: getFestivalLabel(festival) }));
    const festivalPlaceholder = festivals.length ? '-- Hüttenfest auswählen --' : 'Noch kein Hüttenfest angelegt';
    ['leaderboard-flatrate-festival', 'leaderboard-drink-festival', 'leaderboard-flat-purchase-festival'].forEach(id =>
        populateLeaderboardSelect(id, festivals, festivalPlaceholder, true)
    );
    populateLeaderboardSelect('leaderboard-festival-select', festivals, 'Hüttenfest auswählen', true);

    const users = usersList
        .slice()
        .sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || ''))
        .map(user => ({ value: user.id, label: user.name || user.email || 'Nutzer' }));
    const userPlaceholder = users.length ? '-- Account auswählen --' : 'Keine Nutzer verfügbar';
    ['leaderboard-drink-user', 'leaderboard-flat-purchase-user'].forEach(id =>
        populateLeaderboardSelect(id, users, userPlaceholder, false)
    );

    const drinks = drinkCatalog
        .slice()
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
        .map(drink => ({ value: drink.id, label: `${drink.name || 'Getränk'} · ${formatEuro(drink.priceCents)}` }));
    const drinkPlaceholder = drinks.length ? '-- Getränk auswählen --' : 'Noch kein Getränk angelegt';
    populateLeaderboardSelect('leaderboard-drink-choice', drinks, drinkPlaceholder, false);

    const multiSelect = document.getElementById('leaderboard-flatrate-drinks');
    if (multiSelect) {
        const selectedValues = new Set(Array.from(multiSelect.selectedOptions, option => option.value));
        multiSelect.innerHTML = drinks.map(drink =>
            `<option value="${escapeHtml(drink.value)}" ${selectedValues.has(drink.value) ? 'selected' : ''}>${escapeHtml(drink.label)}</option>`
        ).join('');
    }

    updateFlatRatePurchaseOptions();
    renderLeaderboardCatalogs();
}

function updateFlatRatePurchaseOptions() {
    const festivalId = document.getElementById('leaderboard-flat-purchase-festival')?.value;
    const rates = flatRatesList
        .filter(rate => rate.festivalId === festivalId)
        .slice()
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
        .map(rate => ({ value: rate.id, label: `${rate.name || 'Flatrate'} · ${formatEuro(rate.priceCents)}` }));
    populateLeaderboardSelect(
        'leaderboard-flat-purchase-choice',
        rates,
        rates.length ? '-- Flatrate auswählen --' : 'Keine passende Flatrate vorhanden',
        false
    );
}

function renderLeaderboardCatalogs() {
    const drinkList = document.getElementById('leaderboard-drink-list');
    if (drinkList) {
        drinkList.innerHTML = drinkCatalog.length
            ? drinkCatalog.map(drink => `<div>${escapeHtml(drink.name)} · ${formatEuro(drink.priceCents)}</div>`).join('')
            : '<span class="home-overview-empty">Noch keine Getränke.</span>';
    }

    const flatRateList = document.getElementById('leaderboard-flatrate-list');
    if (flatRateList) {
        flatRateList.innerHTML = flatRatesList.length
            ? flatRatesList.map(rate => {
                const festival = festivalsList.find(item => item.id === rate.festivalId);
                const includedDrinks = (rate.drinkIds || [])
                    .map(id => drinkCatalog.find(drink => drink.id === id)?.name)
                    .filter(Boolean);
                return `<div style="margin-bottom:6px;"><strong>${escapeHtml(rate.name)}</strong> · ${formatEuro(rate.priceCents)}<br><span class="home-overview-empty">${escapeHtml(festival?.name || rate.festivalName || 'Hüttenfest')} · ${escapeHtml(includedDrinks.join(', ') || 'Keine Getränke')}</span></div>`;
            }).join('')
            : '<span class="home-overview-empty">Noch keine Flatrates.</span>';
    }
}

function calculateLeaderboard(entries) {
    const totals = new Map();
    entries.forEach(entry => {
        if (!entry.userId) return;
        const total = totals.get(entry.userId) || {
            userId: entry.userId,
            name: entry.userName || 'Unbekannt',
            drinkCount: 0,
            spentCents: 0
        };
        total.name = entry.userName || total.name;
        if (entry.type === 'drink') total.drinkCount++;
        if (entry.type === 'drink' || entry.type === 'flatRate') total.spentCents += Number(entry.priceCents) || 0;
        totals.set(entry.userId, total);
    });
    return Array.from(totals.values());
}

function renderLeaderboardTable(stats, metric) {
    if (!stats.length) return '<span class="home-overview-empty">Noch keine Einträge.</span>';
    const sorted = stats.slice().sort((a, b) => {
        const primary = metric === 'spending'
            ? b.spentCents - a.spentCents
            : b.drinkCount - a.drinkCount;
        return primary || b.drinkCount - a.drinkCount || b.spentCents - a.spentCents || a.name.localeCompare(b.name);
    });
    const rows = sorted.map((entry, index) => `
        <tr>
            <td style="padding:7px 5px;">${index + 1}.</td>
            <td style="padding:7px 5px;">${escapeHtml(entry.name)}</td>
            <td style="padding:7px 5px; text-align:right;">${entry.drinkCount}</td>
            <td style="padding:7px 5px; text-align:right;">${formatEuro(entry.spentCents)}</td>
        </tr>
    `).join('');
    return `<div style="overflow-x:auto;"><table style="width:100%; border-collapse:collapse; font-size:.86rem;">
        <thead><tr style="border-bottom:1px solid var(--border-strong); text-align:left;"><th style="padding:7px 5px;">#</th><th style="padding:7px 5px;">Account</th><th style="padding:7px 5px; text-align:right;">Getränke</th><th style="padding:7px 5px; text-align:right;">Ausgaben</th></tr></thead>
        <tbody>${rows}</tbody>
    </table></div>`;
}

function renderLeaderboardScope(containerId, entries) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const stats = calculateLeaderboard(entries);
    container.innerHTML = `
        <section>
            <h4>Meiste Getränke</h4>
            ${renderLeaderboardTable(stats, 'drinks')}
        </section>
        <section>
            <h4>Meiste Ausgaben</h4>
            ${renderLeaderboardTable(stats, 'spending')}
        </section>
    `;
}

function renderDrinkLeaderboard() {
    updateLeaderboardControls();
    renderLeaderboardScope('leaderboard-overall', drinkEntriesList);

    const festivalId = document.getElementById('leaderboard-festival-select')?.value;
    const festivalEntries = festivalId
        ? drinkEntriesList.filter(entry => entry.festivalId === festivalId)
        : [];
    renderLeaderboardScope('leaderboard-festival', festivalEntries);
}

function renderLeaderboardError(error) {
    const status = document.getElementById('leaderboard-status');
    if (status) status.innerText = `Rangliste konnte nicht geladen werden: ${error.message}`;
    console.error('Rangliste konnte nicht geladen werden:', error);
}

function loadDrinkLeaderboardData() {
    const sources = [
        ['festivals', data => { festivalsList = data; }],
        ['drinks', data => { drinkCatalog = data; }],
        ['flatRates', data => { flatRatesList = data; }],
        ['drinkEntries', data => { drinkEntriesList = data; }]
    ];
    sources.forEach(([collectionName, assign]) => {
        const unsubscribe = onSnapshot(collection(db, collectionName), snapshot => {
            assign(snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() })));
            updateLeaderboardControls();
            renderDrinkLeaderboard();
        }, renderLeaderboardError);
        activeUnsubscribes.push(unsubscribe);
    });
}

function getSelectedUser(userSelectId) {
    return usersList.find(user => user.id === document.getElementById(userSelectId)?.value);
}

function getEuroCents(inputId) {
    const input = document.getElementById(inputId);
    const value = Number(input?.value.replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.round(value * 100);
}

document.getElementById('leaderboard-festival-select')?.addEventListener('change', renderDrinkLeaderboard);
document.getElementById('leaderboard-flat-purchase-festival')?.addEventListener('change', updateFlatRatePurchaseOptions);

document.getElementById('leaderboard-create-festival')?.addEventListener('click', async () => {
    if (currentUserData?.role !== 'admin') return;
    const nameInput = document.getElementById('leaderboard-festival-name');
    const name = nameInput.value.trim();
    if (!name) return alert('Bitte gib einen Namen für das Hüttenfest ein.');
    try {
        await addDoc(collection(db, 'festivals'), {
            name,
            date: document.getElementById('leaderboard-festival-date').value || '',
            createdAt: serverTimestamp()
        });
        nameInput.value = '';
        document.getElementById('leaderboard-festival-date').value = '';
    } catch (error) {
        alert(`Hüttenfest konnte nicht gespeichert werden: ${error.message}`);
    }
});

document.getElementById('leaderboard-create-drink')?.addEventListener('click', async () => {
    if (currentUserData?.role !== 'admin') return;
    const nameInput = document.getElementById('leaderboard-drink-name');
    const name = nameInput.value.trim();
    const priceCents = getEuroCents('leaderboard-drink-price');
    if (!name || priceCents === null) return alert('Bitte gib einen Getränkenamen und einen gültigen Preis ein.');
    try {
        await addDoc(collection(db, 'drinks'), { name, priceCents, createdAt: serverTimestamp() });
        nameInput.value = '';
        document.getElementById('leaderboard-drink-price').value = '';
    } catch (error) {
        alert(`Getränk konnte nicht gespeichert werden: ${error.message}`);
    }
});

document.getElementById('leaderboard-create-flatrate')?.addEventListener('click', async () => {
    if (currentUserData?.role !== 'admin') return;
    const nameInput = document.getElementById('leaderboard-flatrate-name');
    const name = nameInput.value.trim();
    const priceCents = getEuroCents('leaderboard-flatrate-price');
    const festivalId = document.getElementById('leaderboard-flatrate-festival').value;
    const festival = festivalsList.find(item => item.id === festivalId);
    const drinkIds = Array.from(document.getElementById('leaderboard-flatrate-drinks').selectedOptions, option => option.value);
    if (!name || priceCents === null || !festival || !drinkIds.length) {
        return alert('Bitte gib Name und Preis ein und wähle ein Hüttenfest sowie mindestens ein Getränk aus.');
    }
    try {
        await addDoc(collection(db, 'flatRates'), {
            name,
            priceCents,
            festivalId,
            festivalName: festival.name,
            drinkIds,
            createdAt: serverTimestamp()
        });
        nameInput.value = '';
        document.getElementById('leaderboard-flatrate-price').value = '';
        document.getElementById('leaderboard-flatrate-drinks').selectedIndex = -1;
    } catch (error) {
        alert(`Flatrate konnte nicht gespeichert werden: ${error.message}`);
    }
});

document.getElementById('leaderboard-record-drink')?.addEventListener('click', async () => {
    if (currentUserData?.role !== 'admin') return;
    const festivalId = document.getElementById('leaderboard-drink-festival').value;
    const festival = festivalsList.find(item => item.id === festivalId);
    const user = getSelectedUser('leaderboard-drink-user');
    const drink = drinkCatalog.find(item => item.id === document.getElementById('leaderboard-drink-choice').value);
    if (!festival || !user || !drink) return alert('Bitte wähle Hüttenfest, Account und Getränk aus.');

    const hasFlatRate = drinkEntriesList.some(entry =>
        entry.type === 'flatRate' &&
        entry.userId === user.id &&
        entry.festivalId === festival.id &&
        flatRatesList.some(rate =>
            rate.id === entry.flatRateId &&
            rate.festivalId === festival.id &&
            (rate.drinkIds || []).includes(drink.id)
        )
    );
    try {
        await addDoc(collection(db, 'drinkEntries'), {
            type: 'drink',
            festivalId: festival.id,
            festivalName: festival.name,
            userId: user.id,
            userName: user.name || user.email || 'Nutzer',
            drinkId: drink.id,
            drinkName: drink.name,
            priceCents: hasFlatRate ? 0 : drink.priceCents,
            coveredByFlatRate: hasFlatRate,
            createdAt: serverTimestamp(),
            recordedBy: auth.currentUser.uid
        });
        alert(hasFlatRate
            ? `${drink.name} wurde kostenlos über die Flatrate erfasst.`
            : `${drink.name} wurde mit ${formatEuro(drink.priceCents)} erfasst.`);
    } catch (error) {
        alert(`Getränk konnte nicht erfasst werden: ${error.message}`);
    }
});

document.getElementById('leaderboard-record-flat-purchase')?.addEventListener('click', async () => {
    if (currentUserData?.role !== 'admin') return;
    const festivalId = document.getElementById('leaderboard-flat-purchase-festival').value;
    const festival = festivalsList.find(item => item.id === festivalId);
    const user = getSelectedUser('leaderboard-flat-purchase-user');
    const flatRate = flatRatesList.find(rate =>
        rate.id === document.getElementById('leaderboard-flat-purchase-choice').value &&
        rate.festivalId === festivalId
    );
    if (!festival || !user || !flatRate) return alert('Bitte wähle Hüttenfest, Account und Flatrate aus.');
    try {
        await addDoc(collection(db, 'drinkEntries'), {
            type: 'flatRate',
            festivalId: festival.id,
            festivalName: festival.name,
            userId: user.id,
            userName: user.name || user.email || 'Nutzer',
            flatRateId: flatRate.id,
            flatRateName: flatRate.name,
            priceCents: flatRate.priceCents,
            createdAt: serverTimestamp(),
            recordedBy: auth.currentUser.uid
        });
        alert(`${flatRate.name} wurde für ${user.name || user.email} erfasst.`);
    } catch (error) {
        alert(`Flatrate-Kauf konnte nicht erfasst werden: ${error.message}`);
    }
});

function renderProfileTags() {
    const container = document.getElementById('user-profile-tags');
    if (!container || !currentUserData) return;
    const tags = currentUserData.tags || [];
    container.innerHTML = tags.length === 0 ? '<em>Keine</em>' : '';
    tags.forEach(t => {
        const badge = document.createElement('span');
        badge.className = 'tag-badge';
        badge.innerText = t;
        container.appendChild(badge);
    });
}

const createTagBtn = document.getElementById('create-tag-btn');
if (createTagBtn) {
    createTagBtn.onclick = async () => {
        if (!currentUserData || currentUserData.role !== 'admin') return;
        const input = document.getElementById('new-tag-name-input');
        const name = input.value.trim();
        if (!name) return;
        if (tagsList.some(t => t.name.toLowerCase() === name.toLowerCase())) {
            alert('Diesen Tag bzw. Kanal gibt es bereits.');
            return;
        }
        await addDoc(collection(db, "tags"), { name, createdAt: serverTimestamp() });
        input.value = '';
    };
}

function renderAdminTags() {
    const container = document.getElementById('admin-tags-list');
    if (!container) return;
    container.innerHTML = tagsList.length === 0 ? '<em>Keine Gruppen erstellt.</em>' : '';
    tagsList.forEach(t => {
        const div = document.createElement('div');
        div.className = 'card';
        div.style.padding = '8px 12px';
        div.style.marginBottom = '6px';
        div.style.display = 'flex';
        div.style.justifyContent = 'space-between';
        div.style.alignItems = 'center';
        div.innerHTML = `
        <span class="tag-badge">${escapeHtml(t.name)}</span>
        <button class="small-btn delete-btn" onclick="window.deleteTag('${t.id}', '${t.name}')">Gruppe löschen</button>
        `;
        container.appendChild(div);
    });
}

function renderUserChips() {
    const container = document.getElementById('user-chips');
    if (!container) return;
    container.innerHTML = '';
    usersList.forEach(u => {
        const chip = document.createElement('div');
        chip.className = `user-chip ${selectedUserEmails.has(u.email) ? 'selected' : ''}`;
        chip.innerHTML = renderUserProfileBadge(u, { maxTags: 2, showEmail: true });
        chip.onclick = () => {
            if (selectedUserEmails.has(u.email)) selectedUserEmails.delete(u.email);
            else selectedUserEmails.add(u.email);
            renderUserChips();
        };
        container.appendChild(chip);
    });
}

const selectAllBtn = document.getElementById('select-all-btn');
if (selectAllBtn) selectAllBtn.onclick = () => { usersList.forEach(u => selectedUserEmails.add(u.email)); renderUserChips(); };
const deselectAllBtn = document.getElementById('deselect-all-btn');
if (deselectAllBtn) deselectAllBtn.onclick = () => { selectedUserEmails.clear(); renderUserChips(); };

function loadLocations() {
    const unsub = onSnapshot(collection(db, "locations"), (snapshot) => {
        savedLocations = [];
        snapshot.forEach(docSnap => savedLocations.push({ id: docSnap.id, ...docSnap.data() }));

        const select = document.getElementById('location-select');
        if (select) {
            select.innerHTML = '<option value="custom">-- Eigene Karten-Pin verwenden --</option>';
            savedLocations.forEach(loc => {
                const opt = document.createElement('option');
                opt.value = loc.id;
                opt.innerText = loc.name;
                select.appendChild(opt);
            });
        }

        const managementContainer = document.getElementById('saved-locations-management-list');
        if (managementContainer) {
            managementContainer.innerHTML = savedLocations.length === 0 ? '<em>Keine gespeicherten Orte.</em>' : '';
            savedLocations.forEach(loc => {
                const itemDiv = document.createElement('div');
                itemDiv.className = 'card';
                itemDiv.style.display = 'flex';
                itemDiv.style.justifyContent = 'space-between';
                itemDiv.style.alignItems = 'center';
                itemDiv.style.padding = '10px 14px';
                itemDiv.style.marginBottom = '6px';
                itemDiv.innerHTML = `
                <div style="font-size:0.9rem; display:flex; align-items:center; gap:6px;">
                <svg class="icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                <strong>${escapeHtml(loc.name)}</strong>
                </div>
                <button class="small-btn delete-btn" onclick="window.deleteLocation('${loc.id}')">Löschen</button>
                `;
                managementContainer.appendChild(itemDiv);
            });
        }
    });
    activeUnsubscribes.push(unsub);
}

const locationSelect = document.getElementById('location-select');
if (locationSelect) {
    locationSelect.addEventListener('change', (e) => {
        const loc = savedLocations.find(l => l.id === e.target.value);
        if (loc && map) map.setView([loc.lat, loc.lng], 16);
    });
}

const saveLocationBtn = document.getElementById('save-location-btn');
if (saveLocationBtn) {
    saveLocationBtn.addEventListener('click', async () => {
        if (!currentUserData || currentUserData.role !== 'admin') return;
        if (!map) { alert('Karte nicht bereit.'); return; }
        const name = document.getElementById('location-name-input').value.trim();
        if (!name) { alert('Bitte Ortsnamen eingeben.'); return; }
        const center = map.getCenter();
        await addDoc(collection(db, "locations"), { name, lat: center.lat, lng: center.lng });
        alert('Ort gespeichert!');
        document.getElementById('location-name-input').value = '';
    });
}

async function createNewInvitation() {
    if (!currentUserData || currentUserData.role !== 'admin') return;

    const selectedUsers = usersList.filter(u => selectedUserEmails.has(u.email));

    if (selectedUsers.length === 0) {
        alert('Bitte wähle mindestens eine Person als Empfänger aus.');
        return;
    }

    const datetime = document.getElementById('datetime-picker').value;
    const subjectTemplate = document.getElementById('email-subject-input').value;
    const messageTemplate = document.getElementById('email-message-input').value;
    const center = map ? map.getCenter() : { lat: 47.5750, lng: 8.2860 };
    const mapsUrl = `https://www.google.com/maps?q=${center.lat},${center.lng}`;

    const recipientEmails = selectedUsers.map(u => u.email);

    let invitationSaved = false;
    try {
        const invitationRef = await addDoc(collection(db, "invitations"), {
            createdBy: auth.currentUser.email,
            recipients: recipientEmails,
            datetime,
            subject: subjectTemplate,
            details: messageTemplate,
            mapsUrl,
            createdAt: serverTimestamp()
        });
        invitationSaved = true;

        const result = await dispatchNotifications(
    'invitations', 
    selectedUsers.map(user => user.id), 
    subjectTemplate || 'Neue Einladung', 
    messageTemplate || datetime, 
    { 
        invitationId: invitationRef.id, 
        datetime, 
        maps_url: mapsUrl, 
        status_url: `https://huette-dangstetten.vercel.app/` // Deine Domain
    }
);

        alert(result?.emailEnabled === false
            ? 'Einladung im Portal gespeichert. Der E-Mail-Versand ist pausiert; nur die ausgewählten Personen können sie im Portal öffnen.'
            : result?.email
                ? `Einladung gespeichert und für ${result.email} ausgewählte Personen zum E-Mail-Versand vorgemerkt.`
                : 'Einladung gespeichert, aber es wurden keine gültigen E-Mail-Adressen gefunden. Die Portal-Zugriffsrechte bleiben bestehen.');
    } catch (err) {
        alert(invitationSaved
            ? 'Einladung im Portal gespeichert, aber der E-Mail-Auftrag ist fehlgeschlagen: ' + (err.message || JSON.stringify(err))
            : 'Fehler beim Speichern der Einladung: ' + (err.message || JSON.stringify(err)));
    }
}

window.updateAndResendInvitation = async (invId) => {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    const selectedUsers = usersList.filter(u => selectedUserEmails.has(u.email));

    if (selectedUsers.length === 0) {
        alert('Bitte wähle mindestens eine Person als Empfänger aus.');
        return;
    }

    const datetime = document.getElementById('datetime-picker').value;
    const subjectTemplate = document.getElementById('email-subject-input').value;
    const messageTemplate = document.getElementById('email-message-input').value;
    const center = map ? map.getCenter() : { lat: 47.5750, lng: 8.2860 };
    const mapsUrl = `https://www.google.com/maps?q=${center.lat},${center.lng}`;
    const recipientEmails = selectedUsers.map(u => u.email);

    let invitationSaved = false;
    try {
        await updateDoc(doc(db, "invitations", invId), {
            recipients: recipientEmails,
            datetime,
            subject: subjectTemplate,
            details: messageTemplate,
            mapsUrl,
            updatedAt: serverTimestamp()
        });
        invitationSaved = true;

        const result = await dispatchNotifications('invitations', selectedUsers.map(user => user.id), subjectTemplate || 'Einladung aktualisiert', messageTemplate || datetime, { invitationId: invId, datetime, mapsUrl });

        resetSendButtonToCreate();
        alert(result?.emailEnabled === false
            ? 'Einladung im Portal aktualisiert. Der E-Mail-Versand ist pausiert; nur die ausgewählten Personen können sie im Portal öffnen.'
            : result?.email
                ? `Einladung aktualisiert und für ${result.email} ausgewählte Personen zum E-Mail-Versand vorgemerkt.`
                : 'Einladung aktualisiert, aber es wurden keine gültigen E-Mail-Adressen gefunden. Die Portal-Zugriffsrechte bleiben bestehen.');
    } catch (err) {
        alert(invitationSaved
            ? 'Einladung im Portal aktualisiert, aber der E-Mail-Auftrag ist fehlgeschlagen: ' + (err.message || JSON.stringify(err))
            : 'Fehler beim Aktualisieren der Einladung: ' + (err.message || JSON.stringify(err)));
    }
};

const sendInviteBtn = document.getElementById('send-invite-btn');
if (sendInviteBtn) {
    sendInviteBtn.onclick = createNewInvitation;
}

function parseInvitationDate(value) {
    const text = String(value || '').trim();
    const germanDate = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
    if (germanDate) {
        const [, day, month, year, hour = '0', minute = '0'] = germanDate;
        if (Number(hour) > 23 || Number(minute) > 59) return null;
        const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
        return Number.isNaN(date.getTime())
            || date.getFullYear() !== Number(year)
            || date.getMonth() !== Number(month) - 1
            || date.getDate() !== Number(day)
            ? null
            : date;
    }
    const date = new Date(text);
    return text && !Number.isNaN(date.getTime()) ? date : null;
}

function formatOverviewDate(date) {
    return date.toLocaleString('de-DE', {
        weekday: 'short',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

async function refreshHomeInvitationOverview() {
    const requestId = ++homeInvitationRequestId;
    const uid = auth.currentUser?.uid;
    const email = auth.currentUser?.email;
    if (!uid || !email) return;

    const invitations = Object.entries(invitationsCache)
        .filter(([, invitation]) => invitation.recipients?.includes(email));
    homeInvitationError = '';
    try {
        const responses = await Promise.all(invitations.map(async ([invitationId, invitation]) => {
            const responseSnapshot = await getDoc(doc(db, `invitations/${invitationId}/responses`, uid));
            const response = responseSnapshot.exists() ? responseSnapshot.data() : null;
            return { invitationId, invitation, response, date: parseInvitationDate(invitation.datetime) };
        }));
        if (requestId !== homeInvitationRequestId) return;

        const now = new Date();
        homePendingInvitations = responses
            .filter(item => !item.response?.status || !['yes', 'no'].includes(item.response.status))
            .sort((a, b) => (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity));
        homeUpcomingEvents = responses
            .filter(item => item.response?.status === 'yes' && item.date && item.date >= now)
            .sort((a, b) => a.date.getTime() - b.date.getTime());
        renderHomeOverview();
    } catch (error) {
        if (requestId !== homeInvitationRequestId) return;
        console.error('Einladungsübersicht konnte nicht geladen werden:', error);
        homeInvitationError = 'Einladungen konnten nicht geladen werden.';
        renderHomeOverview();
    }
}

function loadInvitations() {
    const invitationsQuery = currentUserData?.role === 'admin'
        ? query(collection(db, "invitations"), orderBy("createdAt", "desc"))
        : query(collection(db, "invitations"), where("recipients", "array-contains", auth.currentUser.email));
    const unsub = onSnapshot(invitationsQuery, (snapshot) => {
        const container = document.getElementById('invitations-list');
        if (!container) return;
        container.innerHTML = '';
        invitationsCache = {};

        let count = 0;
        const invitationDocs = snapshot.docs.slice().sort((first, second) => {
            const firstCreated = first.data().createdAt?.toMillis?.() || 0;
            const secondCreated = second.data().createdAt?.toMillis?.() || 0;
            return secondCreated - firstCreated;
        });
        invitationDocs.forEach(docSnap => {
            const inv = docSnap.data();
            const invId = docSnap.id;
            invitationsCache[invId] = inv;

            const isAdmin = currentUserData && currentUserData.role === 'admin';
            const isRecipient = auth.currentUser && inv.recipients && inv.recipients.includes(auth.currentUser.email);

            if (isAdmin || isRecipient) {
                count++;
                const card = document.createElement('div');
                card.className = 'card invitation-card';
                card.style.cursor = 'pointer';
                card.onclick = () => window.openInvitationModal(invId);
                card.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                <div style="display:flex; flex-direction:column; gap:4px;">
                <div style="font-size:0.9rem; display:flex; align-items:center; gap:6px;">
                <svg class="icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                <strong>Datum: ${escapeHtml(inv.datetime || 'Kein Datum')}</strong>
                ${inv.updatedAt ? '<span class="badge-user" style="font-size:0.65rem; padding:1px 4px;">Aktualisiert</span>' : ''}
                </div>
                <div style="font-size:0.85rem; color:var(--text-muted);">Erstellt von: ${escapeHtml(inv.createdBy)} | Klick für Details</div>
                </div>
                </div>
                `;
                container.appendChild(card);
            }
        });

        if (count === 0) {
            container.innerHTML = '<em>Keine Einladungen vorhanden, in denen du eingetragen bist.</em>';
        }
        refreshHomeInvitationOverview();
    });
    activeUnsubscribes.push(unsub);
}

function getAccessibleChatRooms() {
    if (!auth.currentUser) return [];
    const rooms = [{ id: 'global', title: 'Hütten-Hauptchat' }];
    const userTags = currentUserData?.tags || [];
    tagsList.forEach(tag => {
        if (currentUserData?.role === 'admin' || userTags.includes(tag.name)) {
            rooms.push({ id: `tag_${tag.name}`, title: `# ${tag.name}` });
        }
    });
    usersList.forEach(user => {
        if (user.id !== auth.currentUser.uid && user.email) {
            rooms.push({
                id: `dm_${getDMId(auth.currentUser.email, user.email)}`,
                title: user.name || user.email
            });
        }
    });
    return rooms;
}

function isTimestampAfter(value, reference) {
    const parts = timestamp => {
        if (typeof timestamp?.seconds === 'number' && typeof timestamp?.nanoseconds === 'number') {
            return [timestamp.seconds, timestamp.nanoseconds];
        }
        const date = timestamp?.toDate ? timestamp.toDate() : timestamp instanceof Date ? timestamp : null;
        if (!date) return null;
        const milliseconds = date.getTime();
        return [Math.floor(milliseconds / 1000), (milliseconds % 1000) * 1_000_000];
    };
    const first = parts(value);
    const second = parts(reference);
    return Boolean(first && second && (
        first[0] > second[0] || (first[0] === second[0] && first[1] > second[1])
    ));
}

function subscribeHomeUnreadRoom(room) {
    if (homeUnreadUnsubscribes.has(room.id) || homeUnreadLoading.has(room.id) || !auth.currentUser || !currentUserData) return;
    const uid = auth.currentUser.uid;
    homeUnreadLoading.add(room.id);

    const loadRoomReadState = async () => {
        try {
            const readRef = doc(db, `users/${uid}/chatReads/${room.id}`);
            const readSnapshot = await getDoc(readRef);
            if (auth.currentUser?.uid !== uid) return;

            const savedReadAt = readSnapshot.exists() ? readSnapshot.data().readAt : null;
            const pendingReadAt = homeUnreadReadAt.get(room.id);
            let readAt = savedReadAt || pendingReadAt || new Date();
            if (pendingReadAt && isTimestampAfter(pendingReadAt, readAt)) readAt = pendingReadAt;
            const shouldSaveReadAt = !savedReadAt || (pendingReadAt && isTimestampAfter(pendingReadAt, savedReadAt));

            if (!getAccessibleChatRooms().some(item => item.id === room.id)) return;
            if (shouldSaveReadAt && !pendingReadAt) await setDoc(readRef, { readAt });
            if (auth.currentUser?.uid !== uid
                || homeUnreadUnsubscribes.has(room.id)
                || !getAccessibleChatRooms().some(item => item.id === room.id)) return;

            homeUnreadReadAt.set(room.id, readAt);
            if (!homeReadStateUnsubscribes.has(room.id)) {
                const unsubscribeReadState = onSnapshot(readRef, snapshot => {
                    if (auth.currentUser?.uid !== uid) return;
                    if (!snapshot.exists()) return;
                    const latestReadAt = snapshot.data().readAt;
                    const currentReadAt = homeUnreadReadAt.get(room.id);
                    if (!latestReadAt || !currentReadAt || !isTimestampAfter(latestReadAt, currentReadAt)) return;
                    homeUnreadReadAt.set(room.id, latestReadAt);
                    homeUnreadCounts.set(room.id, 0);
                    homeUnreadUnsubscribes.get(room.id)?.();
                    homeUnreadUnsubscribes.delete(room.id);
                    subscribeHomeUnreadRoom(room);
                    renderHomeOverview();
                }, error => {
                    if (auth.currentUser?.uid !== uid) return;
                    console.error(`Chat-Lesestatus für ${room.id} konnte nicht synchronisiert werden:`, error);
                    homeUnreadErrors.set(room.id, 'Der Lesestatus konnte nicht synchronisiert werden.');
                    renderHomeOverview();
                });
                homeReadStateUnsubscribes.set(room.id, unsubscribeReadState);
            }
            const messagesQuery = query(
                collection(db, `chats/${room.id}/messages`),
                where('createdAt', '>', readAt)
            );
            const unsubscribe = onSnapshot(messagesQuery, snapshot => {
                if (auth.currentUser?.uid !== uid) return;
                const latestReadAt = homeUnreadReadAt.get(room.id) || readAt;
                const unreadCount = snapshot.docs.filter(message => {
                    const data = message.data();
                    return data.senderEmail !== auth.currentUser?.email
                        && data.createdAt
                        && isTimestampAfter(data.createdAt, latestReadAt);
                }).length;
                homeUnreadErrors.delete(room.id);
                homeUnreadCounts.set(room.id, unreadCount);
                renderHomeOverview();
            }, error => {
                if (auth.currentUser?.uid !== uid) return;
                console.error(`Ungelesene Nachrichten in ${room.id} konnten nicht geladen werden:`, error);
                homeUnreadErrors.set(room.id, 'Nachrichten konnten nicht vollständig geladen werden.');
                renderHomeOverview();
            });
            homeUnreadUnsubscribes.set(room.id, unsubscribe);
        } catch (error) {
            console.error(`Chat-Lesestatus für ${room.id} konnte nicht geladen werden:`, error);
            homeUnreadErrors.set(room.id, 'Der Nachrichtenstatus konnte nicht geladen werden.');
            renderHomeOverview();
        } finally {
            homeUnreadLoading.delete(room.id);
        }
    };
    loadRoomReadState();
}

function refreshHomeChatSubscriptions() {
    if (!auth.currentUser || !currentUserData) return;
    const rooms = getAccessibleChatRooms();
    const roomIds = new Set(rooms.map(room => room.id));
    homeUnreadUnsubscribes.forEach((unsubscribe, roomId) => {
        if (!roomIds.has(roomId)) {
            unsubscribe();
            homeUnreadUnsubscribes.delete(roomId);
            homeUnreadCounts.delete(roomId);
            homeUnreadReadAt.delete(roomId);
            homeUnreadErrors.delete(roomId);
            homeReadStateUnsubscribes.get(roomId)?.();
            homeReadStateUnsubscribes.delete(roomId);
        }
    });
    rooms.forEach(subscribeHomeUnreadRoom);
    renderHomeOverview();
}

function markChatRoomRead(roomId, readAt) {
    if (!auth.currentUser || !currentUserData) return;
    const timestamp = readAt instanceof Date ? readAt : readAt?.toDate?.();
    if (!timestamp || Number.isNaN(timestamp.getTime())) return;
    const previousReadAt = homeUnreadReadAt.get(roomId);
    if (previousReadAt && !isTimestampAfter(readAt, previousReadAt)) return;

    const storedReadAt = readAt?.toDate ? readAt : timestamp;
    homeUnreadReadAt.set(roomId, storedReadAt);
    homeUnreadCounts.set(roomId, 0);
    const unsubscribe = homeUnreadUnsubscribes.get(roomId);
    if (unsubscribe) {
        unsubscribe();
        homeUnreadUnsubscribes.delete(roomId);
    }
    const room = getAccessibleChatRooms().find(item => item.id === roomId);
    if (room) subscribeHomeUnreadRoom(room);
    renderHomeOverview();

    setDoc(doc(db, `users/${auth.currentUser.uid}/chatReads/${roomId}`), { readAt: storedReadAt })
        .catch(error => {
            console.error('Chat-Lesezeit konnte nicht gespeichert werden:', error);
            homeUnreadErrors.set(roomId, 'Der Lesestatus konnte nicht synchronisiert werden.');
            renderHomeOverview();
        });
}

function setOverviewBadge(elementId, count) {
    const badge = document.getElementById(elementId);
    if (!badge) return;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.classList.toggle('hidden', count === 0);
}

function renderHomeOverview() {
    const unreadTotal = Array.from(homeUnreadCounts.values()).reduce((sum, count) => sum + count, 0);
    const unreadCount = document.getElementById('home-unread-count');
    const pendingCount = document.getElementById('home-pending-count');
    const upcomingCount = document.getElementById('home-upcoming-count');
    if (unreadCount) unreadCount.textContent = String(unreadTotal);
    if (pendingCount) pendingCount.textContent = String(homePendingInvitations.length);
    if (upcomingCount) upcomingCount.textContent = String(homeUpcomingEvents.length);
    const unreadStatus = document.getElementById('home-unread-status');
    if (unreadStatus) unreadStatus.textContent = homeUnreadErrors.size
        ? 'Nachrichten oder Lesestatus konnten nicht vollständig synchronisiert werden.'
        : '';
    setOverviewBadge('bottom-chat-badge', unreadTotal);
    setOverviewBadge('bottom-invitation-badge', homePendingInvitations.length);

    const unreadList = document.getElementById('home-unread-list');
    if (unreadList) {
        const roomsById = new Map(getAccessibleChatRooms().map(room => [room.id, room]));
        const unreadRooms = Array.from(homeUnreadCounts.entries())
            .filter(([, count]) => count > 0)
            .sort((a, b) => b[1] - a[1]);
        unreadList.innerHTML = unreadRooms.length
            ? unreadRooms.slice(0, 5).map(([roomId, count]) => {
                const room = roomsById.get(roomId);
                if (!room) return '';
                return `<button class="home-overview-item" type="button" data-home-chat-room="${escapeHtml(roomId)}">
                    <span>${escapeHtml(room.title)}<small>${count} ungelesene ${count === 1 ? 'Nachricht' : 'Nachrichten'}</small></span>
                    <span aria-hidden="true">›</span>
                </button>`;
            }).join('')
            : '<span class="home-overview-empty">Alles gelesen – keine neuen Nachrichten.</span>';
    }

    const pendingList = document.getElementById('home-pending-list');
    if (pendingList) {
        pendingList.innerHTML = homePendingInvitations.length
            ? homePendingInvitations.slice(0, 5).map(({ invitationId, invitation, date }) => `
                <button class="home-overview-item" type="button" data-home-invitation="${escapeHtml(invitationId)}">
                    <span>${escapeHtml(invitation.subject || 'Einladung')}<small>${date ? escapeHtml(formatOverviewDate(date)) : 'Termin ohne Datum'}</small></span>
                    <span aria-hidden="true">›</span>
                </button>`).join('')
            : `<span class="home-overview-empty">${homeInvitationError || 'Keine unbeantworteten Einladungen.'}</span>`;
    }

    const upcomingList = document.getElementById('home-upcoming-list');
    if (upcomingList) {
        upcomingList.innerHTML = homeUpcomingEvents.length
            ? homeUpcomingEvents.slice(0, 5).map(({ invitationId, invitation, date }) => `
                <button class="home-overview-item" type="button" data-home-invitation="${escapeHtml(invitationId)}">
                    <span>${escapeHtml(invitation.subject || 'Hütten-Termin')}<small>${escapeHtml(formatOverviewDate(date))}</small></span>
                    <span aria-hidden="true">›</span>
                </button>`).join('')
            : '<span class="home-overview-empty">Keine bestätigten Termine in nächster Zeit.</span>';
    }
}

document.getElementById('tab-home-content')?.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const invitationButton = event.target.closest('[data-home-invitation]');
    if (invitationButton) {
        window.openInvitationModal(invitationButton.dataset.homeInvitation);
        return;
    }
    const chatButton = event.target.closest('[data-home-chat-room]');
    if (chatButton) {
        const room = getAccessibleChatRooms().find(item => item.id === chatButton.dataset.homeChatRoom);
        if (!room) return;
        selectAppMenuTab('chat', false);
        window.switchChatRoom(room.id, room.title, 'Chat', '');
    }
});

function getDMId(email1, email2) { return [email1, email2].sort().join("_"); }

function updateChatRoomsList() {
    const sidebarList = document.getElementById('chat-rooms-list');
    if (!sidebarList || !auth.currentUser) return;
    sidebarList.innerHTML = '';

    const globalItem = document.createElement('div');
    globalItem.className = `chat-room-item ${currentChatRoom === 'global' ? 'active' : ''}`;
    globalItem.dataset.roomId = 'global';
    globalItem.innerHTML = `
    <div class="room-avatar" style="background:var(--primary-dark); color:white;">
    <svg class="icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
    </div>
    <div class="room-meta">
    <div class="room-name">Hütten-Hauptchat</div>
    <div class="room-sub">Öffentlicher Raum für alle</div>
    </div>
    `;
    globalItem.onclick = () => window.switchChatRoom('global', 'Hütten-Hauptchat', 'Öffentlicher Raum für alle', '<svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>');
    sidebarList.appendChild(globalItem);

    tagsList.forEach(tag => {
        const roomId = "tag_" + tag.name;
        const userTags = currentUserData?.tags || [];
        const hasThisTag = userTags.includes(tag.name);
        const isAdmin = currentUserData?.role === 'admin';

        if (hasThisTag || isAdmin) {
            const tagItem = document.createElement('div');
            tagItem.className = `chat-room-item ${currentChatRoom === roomId ? 'active' : ''}`;
            tagItem.dataset.roomId = roomId;
            tagItem.innerHTML = `
            <div class="room-avatar" style="background:var(--primary); color:white;">
            <svg class="icon" viewBox="0 0 24 24"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
            </div>
            <div class="room-meta">
            <div class="room-name"># ${escapeHtml(tag.name)}</div>
            <div class="room-sub">Gruppen-Kanal</div>
            </div>
            `;
            tagItem.onclick = () => window.switchChatRoom(roomId, `# ${tag.name}`, `Exklusiver Gruppen-Kanal`, '<svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>');
            sidebarList.appendChild(tagItem);
        }
    });

    usersList.forEach(u => {
    if (u.email !== auth.currentUser.email) {
        const dmId = "dm_" + getDMId(auth.currentUser.email, u.email);
        const dmItem = document.createElement('div');
        dmItem.className = `chat-room-item ${currentChatRoom === dmId ? 'active' : ''}`;
        dmItem.dataset.roomId = dmId;
        dmItem.innerHTML = renderUserProfileBadge(u, { maxTags: 2, showEmail: false });
        dmItem.onclick = () => window.switchChatRoom(dmId, u.name || u.email, `Privater Chat`, getAvatarMarkup(u));
        sidebarList.appendChild(dmItem);
    }
});
}

window.switchChatRoom = (roomId, title, subtitle, avatarHTML) => {
    currentChatRoom = roomId;
    latestChatMessageTimestamp = null;
    document.getElementById('active-chat-title').innerText = title;
    document.getElementById('active-chat-sub').innerText = subtitle;
    document.getElementById('active-chat-avatar').innerHTML = avatarHTML || '<svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

    if (window.innerWidth < 768) {
        document.getElementById('chat-sidebar').style.display = 'none';
        document.getElementById('chat-main').style.display = 'flex';
    }

    document.querySelectorAll('.chat-room-item').forEach(el => {
        if (el.dataset.roomId === roomId) el.classList.add('active');
        else el.classList.remove('active');
    });

    const settingsBtn = document.getElementById('toggle-chat-settings-btn');
    const settingsPanel = document.getElementById('chat-settings-panel');
    settingsPanel.classList.add('hidden');

    if (roomId.startsWith('tag_')) {
        const tagName = roomId.replace('tag_', '');
        if (currentUserData && currentUserData.role === 'admin') {
            settingsBtn.classList.remove('hidden');
            setupTagSettingsPanel(tagName);
        } else {
            settingsBtn.classList.add('hidden');
        }
    } else {
        settingsBtn.classList.add('hidden');
    }

    if (activeChatUnsubscribe) activeChatUnsubscribe();

    const q = query(collection(db, `chats/${roomId}/messages`), orderBy("createdAt", "asc"));
    activeChatUnsubscribe = onSnapshot(q, (snapshot) => {
        const container = document.getElementById('chat-messages');
        container.innerHTML = snapshot.empty ? '<em>Noch keine Nachrichten in diesem Kanal.</em>' : '';
        snapshot.forEach(docSnap => {
            const msg = docSnap.data();
            const isMe = auth.currentUser && auth.currentUser.email === msg.senderEmail;
            const sender = isMe
                ? currentUserData
                : usersList.find(user => user.email === msg.senderEmail) || { name: msg.senderName || msg.senderEmail, email: msg.senderEmail };
            
            const row = document.createElement('div');
            row.className = `message-row ${isMe ? 'mine' : ''}`;
            const msgDiv = document.createElement('div');
            msgDiv.className = `message-bubble ${isMe ? 'my-message' : 'other-message'}`;
            const timeStr = msg.createdAt ? new Date(msg.createdAt.toDate()).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : '';
            const imageUrl = /^https:\/\//i.test(msg.imageUrl || '') ? msg.imageUrl : '';
            const senderTags = sender?.tags && sender.tags.length > 0 ? renderTagsHtml(sender.tags, 3) : '';

            msgDiv.innerHTML = `
            ${!isMe ? `
                <div class="msg-sender" style="display: flex; flex-direction: column; gap: 2px; margin-bottom: 4px;">
                    <strong>${escapeHtml(sender?.name || msg.senderName || 'Unbenannt')}</strong>
                    <span style="font-size: 0.72rem; color: var(--text-muted); font-weight: normal;">${escapeHtml(sender?.email || msg.senderEmail)}</span>
                    ${senderTags}
                </div>
            ` : ''}
            ${msg.text ? `<div>${escapeHtml(msg.text)}</div>` : ''}
            ${imageUrl ? `<a href="${escapeHtml(imageUrl)}" target="_blank" rel="noopener noreferrer"><img class="chat-image" src="${escapeHtml(imageUrl)}" alt="Geteiltes Bild" loading="lazy"></a>` : ''}
            <div class="msg-time">${timeStr}</div>
            `;
            const avatar = document.createElement('div');
            avatar.className = 'message-avatar';
            avatar.innerHTML = getAvatarMarkup(sender);
            if (isMe) {
                row.appendChild(msgDiv);
                row.appendChild(avatar);
            } else {
                row.appendChild(avatar);
                row.appendChild(msgDiv);
            }
            container.appendChild(row);
        });
        const latestMessage = snapshot.docs[snapshot.docs.length - 1]?.data();
        if (latestMessage?.createdAt?.toDate) {
            latestChatMessageTimestamp = latestMessage.createdAt;
            markVisibleChatRoomRead();
        }
        container.scrollTop = container.scrollHeight;
    });
};

document.getElementById('toggle-chat-settings-btn').onclick = () => {
    document.getElementById('chat-settings-panel').classList.toggle('hidden');
};

function setupTagSettingsPanel(tagName) {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    const content = document.getElementById('group-settings-content');
    const tagObj = tagsList.find(t => t.name === tagName);

    let membersHtml = `<div style="font-size:0.85rem; margin-bottom:12px;"><strong>Mitglieder der Gruppe "${escapeHtml(tagName)}" verwalten:</strong><div style="max-height:120px; overflow-y:auto; border:1px solid var(--border); padding:6px; border-radius:6px; background:var(--background); margin-top:6px;">`;
    usersList.forEach(u => {
        const hasTag = u.tags && u.tags.includes(tagName);
        membersHtml += `<label style="display:block; margin-bottom:4px; font-weight:normal; font-size:0.85rem;">
        <input type="checkbox" ${hasTag ? 'checked' : ''} onchange="window.toggleUserTag('${u.id}', '${tagName}', this.checked)"> ${escapeHtml(u.name || u.email)} (${escapeHtml(u.email)})
        </label>`;
    });
    membersHtml += '</div></div>';

    if (tagObj) {
        membersHtml += `<div style="border-top:1px solid var(--border); padding-top:8px; display:flex; justify-content:flex-end;">
        <button class="small-btn delete-btn" onclick="window.deleteTag('${tagObj.id}', '${tagName}')">Diese Gruppe / Kanal komplett löschen</button>
        </div>`;
    }

    content.innerHTML = membersHtml;
}

document.getElementById('chat-send-btn').addEventListener('click', sendChatMessage);
document.getElementById('chat-input').addEventListener('keypress', (e) => { if (e.key === 'Enter') sendChatMessage(); });

function setChatInputStatus(message = '') {
    const status = document.getElementById('chat-input-status');
    if (status) status.innerText = message;
}

document.getElementById('chat-image-btn')?.addEventListener('click', () => {
    document.getElementById('chat-image-file-input')?.click();
});

document.getElementById('chat-image-file-input')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file || !auth.currentUser) return;
    const uploadButton = document.getElementById('chat-image-btn');
    uploadButton.disabled = true;
    setChatInputStatus('Bild wird hochgeladen …');
    try {
        const result = await uploadImageToWorker(file, 'chat');
        await sendChatMessage({ imageUrl: result.url });
        setChatInputStatus('Bild gesendet.');
    } catch (error) {
        console.error('Chat-Bildupload fehlgeschlagen:', error);
        setChatInputStatus(`Bild konnte nicht hochgeladen werden: ${error.message}`);
    } finally {
        event.target.value = '';
        uploadButton.disabled = false;
    }
});

document.getElementById('chat-speech-btn')?.addEventListener('click', () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        setChatInputStatus('Spracheingabe wird von diesem Browser nicht unterstützt.');
        return;
    }
    const button = document.getElementById('chat-speech-btn');
    const input = document.getElementById('chat-input');
    const recognition = new SpeechRecognition();
    recognition.lang = 'de-DE';
    recognition.interimResults = true;
    recognition.continuous = false;
    let transcript = '';
    recognition.onstart = () => {
        button.classList.add('recording');
        setChatInputStatus('Ich höre zu …');
    };
    recognition.onresult = (event) => {
        transcript = Array.from(event.results).map(result => result[0].transcript).join(' ');
        input.value = transcript.trim();
    };
    recognition.onerror = (event) => {
        setChatInputStatus(event.error === 'not-allowed' ? 'Mikrofonzugriff wurde nicht erlaubt.' : 'Spracheingabe fehlgeschlagen.');
    };
    recognition.onend = () => {
        button.classList.remove('recording');
        if (transcript) setChatInputStatus('Text übernommen – du kannst ihn vor dem Senden bearbeiten.');
    };
    recognition.start();
});

async function sendChatMessage({ imageUrl = '' } = {}) {
    const input = document.getElementById('chat-input');
    const text = input.value.trim();
    if ((!text && !imageUrl) || !auth.currentUser) return;
    input.value = '';
    await addDoc(collection(db, `chats/${currentChatRoom}/messages`), {
        text,
        imageUrl,
        senderEmail: auth.currentUser.email,
        senderName: currentUserData ? currentUserData.name : auth.currentUser.email,
        createdAt: serverTimestamp()
    });

    const recipientUids = usersList
        .filter(user => user.id !== auth.currentUser.uid && (
            currentChatRoom === 'global' ||
            (currentChatRoom.startsWith('tag_') && (user.tags || []).includes(currentChatRoom.slice(4))) ||
            (currentChatRoom.startsWith('dm_') && currentChatRoom.includes(user.email))
        ))
        .map(user => user.id);
    const preview = text || 'hat ein Bild geteilt.';
    try {
        const result = await dispatchNotifications('chat', recipientUids, 'Neue Chatnachricht', `${currentUserData?.name || auth.currentUser.email}: ${preview}`, { roomId: currentChatRoom });
        if (result?.emailEnabled === false) setChatInputStatus('Nachricht gesendet. Der globale E-Mail-Versand ist pausiert.');
    } catch (error) {
        console.error('E-Mail-Auftrag für Chatnachricht fehlgeschlagen:', error);
        setChatInputStatus(`Nachricht gesendet, E-Mail-Auftrag fehlgeschlagen: ${error.message}`);
    }
}

function renderAdminUsers() {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    const container = document.getElementById('admin-user-list');
    if (!container) return;
    container.innerHTML = '';
    usersList.forEach(u => {
        let tagsCheckboxes = '<div class="admin-tag-assignment" style="margin: 6px 0; font-size:0.8rem;"><strong>Gruppen zuweisen:</strong><div class="admin-tag-options">';
        tagsList.forEach(t => {
            const hasTag = u.tags && u.tags.includes(t.name);
            tagsCheckboxes += `<label class="admin-tag-option">
            <input type="checkbox" ${hasTag ? 'checked' : ''} onchange="window.toggleUserTag('${u.id}', '${t.name}', this.checked)"> ${escapeHtml(t.name)}
            </label>`;
        });
        tagsCheckboxes += '</div></div>';

        const div = document.createElement('div');
        div.className = 'card';
        div.style.padding = '12px';
        div.style.marginBottom = '8px';
        div.innerHTML = `
        ${renderUserProfileBadge(u, { maxTags: 4, showEmail: true })}
        <div style="font-size:0.8rem; margin-top:4px; color:var(--text-muted);">Rolle: ${escapeHtml(u.role)}</div>
        ${tagsCheckboxes}
        <div style="margin-top:6px; display:flex; gap:6px;">
        <button class="small-btn btn-secondary" onclick="window.toggleUserRole('${u.id}', '${u.role}')">Rolle ändern</button>
        <button class="small-btn delete-btn" onclick="window.deleteUserDoc('${u.id}')">Nutzer löschen</button>
        </div>
        `;
        container.appendChild(div);
    });
}

document.getElementById('new-chat-btn')?.addEventListener('click', () => {
    const modal = document.getElementById('new-chat-modal');
    const userListContainer = document.getElementById('new-chat-user-list');
    const adminSection = document.getElementById('admin-create-channel-section');

    if (!modal || !userListContainer) return;

    userListContainer.innerHTML = '';

    if (currentUserData && currentUserData.role === 'admin') {
        adminSection?.classList.remove('hidden');
    } else {
        adminSection?.classList.add('hidden');
    }

    usersList.forEach(u => {
        if (u.email !== auth.currentUser.email) {
            const item = document.createElement('div');
            item.className = 'chat-room-item';
            item.style.borderRadius = 'var(--radius-sm)';
            item.style.border = '1px solid var(--border-strong)';
            item.innerHTML = renderUserProfileBadge(u, { maxTags: 3, showEmail: true });
            item.onclick = () => {
                const dmId = "dm_" + getDMId(auth.currentUser.email, u.email);
                window.switchChatRoom(dmId, u.name || u.email, 'Privater Chat', getAvatarMarkup(u));
                modal.classList.add('hidden');
            };
            userListContainer.appendChild(item);
        }
    });

    modal.classList.remove('hidden');
});

document.getElementById('modal-create-tag-btn')?.addEventListener('click', async () => {
    if (!currentUserData || currentUserData.role !== 'admin') return;
    const input = document.getElementById('modal-new-tag-input');
    const name = input.value.trim();
    if (!name) return;

    if (tagsList.some(t => t.name.toLowerCase() === name.toLowerCase())) {
        alert('Diesen Tag bzw. Kanal gibt es bereits.');
        return;
    }

    try {
        await addDoc(collection(db, "tags"), { name, createdAt: serverTimestamp() });
        input.value = '';
        document.getElementById('new-chat-modal')?.classList.add('hidden');
    } catch (err) {
        alert('Fehler beim Erstellen des Kanals: ' + err.message);
    }
});