import { Capacitor } from "@capacitor/core";
import {
    signInWithEmailAndPassword, createUserWithEmailAndPassword,
    signOut, onAuthStateChanged, updateEmail, GoogleAuthProvider, GithubAuthProvider,
    signInWithPopup, signInWithRedirect, getRedirectResult,
    linkWithPopup, linkWithCredential, fetchSignInMethodsForEmail,
    sendPasswordResetEmail, sendEmailVerification, verifyBeforeUpdateEmail,
    EmailAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup,
    multiFactor, TotpMultiFactorGenerator, getMultiFactorResolver
} from "firebase/auth";
import { ref, set, remove, onDisconnect, onValue, push, serverTimestamp as realtimeServerTimestamp } from "firebase/database";
import { getToken, onMessage, isSupported as isMessagingSupported } from "firebase/messaging";
import { auth, db, firebaseApp as app, getPortalMessaging, realtimeDb } from "./src/core/firebase.js";
import { clearState, updateState } from "./src/core/app-state.js";
import { openTab, registerLegacyTabRenderer } from "./src/core/router.js";
import {
    DEFAULT_BOTTOM_NAVIGATION_CAPACITY,
    DEFAULT_BOTTOM_NAVIGATION_ITEMS,
    getBottomNavigationLayout,
    moveNavigationItem,
    normalizeNavigationCapacity,
    normalizeNavigationPreferences,
    placeNavigationItemsInOrder
} from "./src/core/navigation-preferences.js";
import {
    findNextInvitedFestival,
    formatFestivalCountdown,
    isInvitationRecipient
} from "./src/core/festival-countdown.js";
import { createRecaptchaLoader } from './src/core/recaptcha-loader.js';
import { setBrandFavicon } from './src/core/brand-favicon.js';
import { reauthenticateWithMfaChallenge } from './mfa-reauthentication.mjs';
import { renderMarkdownBlocks } from './markdown.mjs';
import { checkForNativeAppUpdate, LATEST_APK_DOWNLOAD_URL } from './app-updates.mjs';
import { clearOfflineUserCache, getPendingMutationCount } from './offline-data-cache.mjs';
import { initializeOfflineStatus } from './offline-status.mjs';
import { warmAdminOfflineCache } from './offline-admin-cache.mjs';
import {
    getFirestore, doc, setDoc, getDoc, collection, onSnapshot, addDoc,
    query, orderBy, where, limit, startAfter, getCountFromServer, serverTimestamp, deleteDoc, deleteField, updateDoc, getDocs, writeBatch,
    runTransaction, syncPendingWrites, refreshCachedReads, getDocFromCache
} from "./neon-firestore.mjs";
import { dispatchNotifications } from "./notifications.js";
import { syncCalendarEventRequest } from "./calendar-sync-queue.mjs";
import {
    ensureNativePushPermission,
    getAppBackAction,
    getNativeSpeechTranscript,
    getSafeNotificationUrl,
    isNativePushDisabledForBuild,
    mergePushTokenForUser,
    registerNativePushNotifications,
    removePushToken,
    syncNativeAppIcon,
    shouldRegisterNativePushForUser,
    writeTextToClipboard
} from './native-app-features.mjs';
import { EXTRA_DESIGNS } from './design-presets.mjs';
import { BRAND_DESIGNS, DEFAULT_BRAND_DESIGN, normalizeBrandDesign } from './brand-designs.mjs';
import { achievementArtDataUri, AVATAR_ART_CATEGORIES, isValidAchievementRewardAsset } from './image-worker/src/achievement-art.js';
import {
    AVAILABLE_DESIGNS,
    DEFAULT_DESIGN,
    applyDesign as applyDesignToRoot,
    applyDesignPalette as applyDesignPaletteToRoot,
    getDesignPreviewPalette
} from './src/core/design-system.js';
import {
    IMAGE_UPLOAD_WORKER_URL, IMAGE_WORKER_BASE_URL, imageSourceAttribute,
    initializePrivateImageLoader, isPrivateImageUrl, isPrivateMediaUrl, mediaSourceAttribute
} from "./private-images.js";
import {
    DEFAULT_PROFILE_AVATAR,
    isValidProfileAvatarConfig,
    normalizeProfileAvatarConfig,
    PROFILE_AVATAR_COLOR_SWATCHES,
    PROFILE_AVATAR_SELECT_OPTIONS,
    renderProfileAvatar,
    shouldSyncProfileAvatarControls
} from './profile-avatar.mjs';
import { initializeCustomSelectMenus } from './src/core/custom-select-menus.js';
import { initializeSupportTickets } from './src/tabs/help/support-tickets.mjs';

initializeCustomSelectMenus();

function showAppConfirmDialog(message) {
    return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.className = 'portal-confirm-dialog';
        const card = document.createElement('div');
        card.className = 'portal-confirm-card';
        const eyebrow = document.createElement('span');
        eyebrow.className = 'portal-confirm-eyebrow';
        eyebrow.textContent = 'HÜTTENPORTAL';
        const title = document.createElement('h2');
        title.textContent = 'Bitte bestätigen';
        const copy = document.createElement('p');
        copy.textContent = message;
        const actions = document.createElement('div');
        actions.className = 'portal-confirm-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'portal-confirm-cancel';
        cancel.textContent = 'Abbrechen';
        const confirm = document.createElement('button');
        confirm.type = 'button';
        confirm.className = 'portal-confirm-accept';
        confirm.textContent = 'Fortfahren';
        actions.append(cancel, confirm);
        card.append(eyebrow, title, copy, actions);
        dialog.append(card);
        document.body.append(dialog);

        let settled = false;
        const finish = result => {
            if (settled) return;
            settled = true;
            resolve(result);
            if (dialog.open) dialog.close();
            dialog.remove();
        };
        cancel.addEventListener('click', () => finish(false));
        confirm.addEventListener('click', () => finish(true));
        dialog.addEventListener('cancel', event => {
            event.preventDefault();
            finish(false);
        });
        dialog.addEventListener('click', event => {
            if (event.target === dialog) finish(false);
        });
        dialog.showModal();
        confirm.focus();
    });
}

initializeOfflineStatus();
void checkForNativeAppUpdate({
    installedVersion: __HUETTENPORTAL_APP_VERSION__,
    confirmUpdate: showAppConfirmDialog
});

document.getElementById('download-app-update-btn')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    const status = document.getElementById('app-update-status');
    button.disabled = true;
    if (status) status.textContent = 'Prüfe die veröffentlichte Android-Version …';
    try {
        if (Capacitor.isNativePlatform()) {
            const update = await checkForNativeAppUpdate({
                installedVersion: __HUETTENPORTAL_APP_VERSION__,
                fallbackToLatestDownload: true,
                confirmUpdate: showAppConfirmDialog,
                onNoUpdate: ({ reason, release, installedVersion }) => {
                    if (!status) return;
                    status.textContent = reason === 'missing-apk'
                        ? `Im GitHub-Release ${release?.tag_name || ''} ist noch keine APK verfügbar.`
                        : reason === 'release-check-failed'
                            ? 'Die Version konnte nicht geprüft werden; der direkte APK-Download wurde abgebrochen.'
                            : `Keine neuere APK verfügbar. Installierte Version: ${installedVersion}.`;
                },
                onError: error => {
                    if (status) status.textContent = `Updateprüfung fehlgeschlagen: ${error.message}`;
                }
            });
            if (update && !update.downloadStarted && status) {
                status.textContent = `Version ${update.version} ist verfügbar. Bestätige den Android-Installationsdialog, um fortzufahren.`;
            } else if (update?.downloadStarted && status) {
                status.textContent = update.version
                    ? `HüttenPortal ${update.version} wird heruntergeladen. Android öffnet den Installer nach Abschluss.`
                    : 'Der direkte APK-Download wurde gestartet. Android öffnet den Installer nach Abschluss.';
            }
        } else {
            window.location.assign(LATEST_APK_DOWNLOAD_URL);
        }
    } catch (error) {
        if (status) status.textContent = `APK konnte nicht geöffnet werden: ${error.message}`;
    } finally {
        button.disabled = false;
    }
});

const EMAIL_SETTINGS_WORKER_URL = "https://huettenportal-image-worker.j-s-schulze.workers.dev/email-settings";
const EVENT_REQUEST_WORKER_URL = "https://huettenportal-image-worker.j-s-schulze.workers.dev/event-request";
const CALENDAR_FEED_LINK_WORKER_URL = `${IMAGE_WORKER_BASE_URL}/calendar-feed-link`;
const AI_ASSISTANT_WORKER_URL = "https://huettenportal-image-worker.j-s-schulze.workers.dev/ai/chat";
const RECAPTCHA_VERIFY_WORKER_URL = "https://huettenportal-image-worker.j-s-schulze.workers.dev/recaptcha/verify-registration";
const RECAPTCHA_SITE_KEY = "6Ld6K0UuAAAAAMemZHYLnl-g1hNbPf0zvk3WYs0r";
const loadRegistrationRecaptcha = createRecaptchaLoader({
    windowRef: window,
    documentRef: document,
    scriptUrl: `https://www.google.com/recaptcha/api.js?render=${RECAPTCHA_SITE_KEY}`
});

async function syncInvitationWithGoogleCalendar(invitation) {
    if (!auth.currentUser) throw new Error('Du musst angemeldet sein.');
    return syncCalendarEventRequest(auth.currentUser, {
        invitationId: invitation.id,
        datetime: invitation.datetime,
        endTime: invitation.endTime,
        subject: invitation.subject,
        details: invitation.details,
        location: invitation.location,
        mapsUrl: invitation.mapsUrl
    });
}

async function deleteInvitationFromGoogleCalendar(invitationId) {
    if (!auth.currentUser) throw new Error('Du musst angemeldet sein.');
    return syncCalendarEventRequest(auth.currentUser, { action: 'delete', invitationId });
}

async function syncCalendarEventWithGoogleCalendar(event) {
    if (!auth.currentUser) throw new Error('Du musst angemeldet sein.');
    return syncCalendarEventRequest(auth.currentUser, {
        eventType: 'calendarEvent',
        eventId: event.id,
        datetime: event.datetime,
        endTime: event.endTime,
        subject: event.subject,
        details: event.details,
        location: event.location
    });
}

async function deleteCalendarEventFromGoogleCalendar(eventId) {
    if (!auth.currentUser) throw new Error('Du musst angemeldet sein.');
    return syncCalendarEventRequest(auth.currentUser, { action: 'delete', eventType: 'calendarEvent', eventId });
}

let isRegistering = false;
let currentUserData = null;
let observedAuthenticatedUid = null;
let currentUserProfileUid = null;
let usersList = [];
let tagsList = [];
let templatesList = [];
let usersListenerStarted = false;
let tagsListenerStarted = false;
let templatesListenerStarted = false;
let locationsListenerStarted = false;
let blogsListenerStarted = false;
let latestBlogSnapshot = null;
let galleryListenerStarted = false;
let leaderboardListenersStarted = false;
let usersDataLoaded = false;
let tagsDataLoaded = false;
let leaderboardEventsList = [];
let drinkCatalog = [];
let flatRatesList = [];
let drinkEntriesList = [];
let beverageAuditLogs = [];
let achievementDefinitionsList = [];
let userAchievementAwardsList = [];
let ownAchievementVouchers = [];
let ownRegistrationVoucher = null;
let selectedUserProfileId = '';
let editingDrinkId = null;
let editingFlatRateId = null;
let selectedFlatRateDrinkIds = new Set();
let selectedUserEmails = new Set();
let savedLocations = [];
let map = null;
let leafletModulePromise = null;
let flatpickrModulePromise = null;
const initialNotificationParams = new URLSearchParams(globalThis.location?.search || '');
const supportedInitialTabs = new Set(['home', 'invite', 'blog', 'gallery', 'leaderboard', 'members', 'chat', 'profile', 'event-requests', 'help']);
const initialNotificationTab = initialNotificationParams.get('tab');
const initialNotificationRoomId = initialNotificationParams.get('roomId') || '';
let currentChatRoom = initialNotificationRoomId && !/[\/\u0000-\u001f]/.test(initialNotificationRoomId)
    ? initialNotificationRoomId
    : 'global';
let latestChatMessageTimestamp = null;
let activeChatUnsubscribe = null;
let activeReadReceiptsUnsubscribe = null;
let activeChatPollUnsubscribe = null;
let activeTypingUnsubscribe = null;
let activeUnsubscribes = [];
let invitationsCache = {};
let calendarEventsCache = {};
let calendarEventsUnsubscribers = [];
let invitationSnapshotSources = new Map();
const blogReactionOptions = [
    { id: 'like', label: 'Gefällt mir', emoji: '👍' },
    { id: 'love', label: 'Herz', emoji: '❤️' },
    { id: 'laugh', label: 'Lustig', emoji: '😂' },
    { id: 'wow', label: 'Wow', emoji: '🎉' }
];
const blogInteractionUnsubscribes = new Map();
const blogReactionStates = new Map();
const blogCommentStates = new Map();
let homeCalendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let appInitialized = false;
let appBackNavigationInitialized = false;
let currentAppTab = supportedInitialTabs.has(initialNotificationTab) ? initialNotificationTab : 'home';
let pendingNotificationCalendarEventId = initialNotificationParams.get('calendarEventId') || '';
let pendingNotificationInvitationId = initialNotificationParams.get('invitationId') || '';
let guestRequestSession = null;
let adminEventRequests = [];
let activeAdminEventRequest = null;
let homePendingInvitations = [];
let homeUpcomingEvents = [];
let homeInvitedEvents = [];
let homeFestivalCountdownTimer = null;
let homeFestivalCountdownKey = '';
let homeInvitationRequestId = 0;
let homeInvitationError = '';
let activeHomeAnnouncement = null;
let homeAttendedFestivalCount = null;
let activeSupportDocument = 'help';
let activeWikiPage = 'Home';
let assistantThreads = [];
let assistantActiveThreadId = '';
let assistantActiveRequestController = null;
let assistantPendingAction = null;
let portalTourStarted = false;
let portalTourIndex = 0;
let portalTourRenderSequence = 0;
let portalTourHighlightedElement = null;
let galleryPhotos = [];
let galleryOlderPhotos = [];
let galleryPageCursor = null;
let hasMoreGalleryPhotos = false;
let isLoadingOlderGalleryPhotos = false;
let galleryHasLoadedOlderPages = false;
let activeChatMessages = [];
let activeChatPolls = [];
let replyingToChatMessage = null;
let activeChatOldestCursor = null;
let activeChatLatestMessageIds = new Set();
let activeChatSnapshotSequence = 0;
let hasOlderChatMessages = false;
let isLoadingOlderChatMessages = false;
let roomReadReceiptsByUid = new Map();
let messageReadByReaders = new Map();
let activeMessageReadByUnsubscribes = new Map();
let messageReactionsByMessageId = new Map();
let activeMessageReactionsUnsubscribes = new Map();
let openReactionPickerMessageId = null;
let pollVotesById = new Map();
let presenceByUid = new Map();
let typingUserIds = new Set();
let activePollVoteUnsubscribes = new Map();
let lastAcknowledgedReadKeyByRoom = new Map();
let acknowledgedLegacyReadByKeys = new Set();
let pendingLegacyReadByKeys = new Set();
let readReceiptsPermissionDenied = false;
let presenceUnsubscribes = [];
let presenceRef = null;
let currentTypingRef = null;
let typingTimeout = null;
let lastRawStatusSnapshot = null;
let realtimeServerOffsetMs = 0;
let presenceHeartbeatInterval = null;
let presenceRefreshInterval = null;
let activePresenceUserUid = null;
let isRealtimeConnected = false;
let hasLoadedActiveChatMessages = false;

const PRESENCE_HEARTBEAT_MS = 30000;
const PRESENCE_STALE_MS = 90000;
const HOME_UNREAD_REFRESH_INTERVAL_MS = 60000;
const HOME_UNREAD_READ_AT_CACHE_MS = 300000;
const HOME_INVITATION_RESPONSE_CACHE_MS = 60000;
const homeUnreadCounts = new Map();
const homeUnreadErrors = new Map();
const homeUnreadReadAt = new Map();
const homeUnreadReadAtFetchedAt = new Map();
const homeUnreadRefreshAt = new Map();
const homeUnreadLoading = new Set();
let homeUnreadHasLoaded = false;
const homeInvitationResponsesCache = new Map();
const homeInvitationResponseRequests = new Map();

const DEFAULT_NOTIFICATION_PREFERENCES = {
    emailEnabled: true,
    newsletter: false,
    calendarEvents: true,
    blog: true,
    chat: true,
    invitations: true,
    taskAssignments: true,
    eventSummary: true,
    achievementAwards: true,
    eventRequests: true
};
const DEFAULT_PUSH_PREFERENCES = {
    pushEnabled: false,
    calendarEvents: true,
    blog: true,
    chat: true,
    invitations: true,
    taskAssignments: true,
    eventSummary: true,
    achievementAwards: true,
    eventRequests: true
};
const FCM_VAPID_KEY = window.FCM_VAPID_KEY || '';
let loadedPushVapidKey = '';
let pushServiceWorkerRegistration = null;
let foregroundPushInitialized = false;
let nativePushRegistrationPromise = null;
let nativePushRegistrationUid = null;
let nativeFcmToken = '';
let nativePushSigningOutUid = null;

function getEffectiveVapidKey() {
    return (FCM_VAPID_KEY || loadedPushVapidKey || '').trim();
}
const DEFAULT_BOTTOM_NAVIGATION = true;
const BOTTOM_NAV_ITEMS = [
    { id: 'home', adminOnly: false },
    { id: 'invite', adminOnly: false },
    { id: 'chat', adminOnly: false },
    { id: 'blog', adminOnly: false },
    { id: 'gallery', adminOnly: false },
    { id: 'leaderboard', adminOnly: false },
    { id: 'members', adminOnly: false },
    { id: 'profile', adminOnly: false },
    { id: 'hut-tasks', adminOnly: false },
    { id: 'event-requests', adminOnly: true },
    { id: 'admin-panel', adminOnly: true },
    { id: 'help', adminOnly: false }
];
const APP_HISTORY_TABS = ['home', 'invite', 'blog', 'gallery', 'leaderboard', 'members', 'chat', 'profile', 'event-requests', 'help'];

function isValidBottomNavigationItems(items) {
    return Array.isArray(items) &&
        items.length <= BOTTOM_NAV_ITEMS.length &&
        new Set(items).size === items.length &&
        items.every(item => BOTTOM_NAV_ITEMS.some(option => option.id === item));
}

function normalizeBottomNavigationItems(items) {
    return normalizeNavigationPreferences({ bottomNavigationItems: items }, BOTTOM_NAV_ITEMS).bottomNavigationItems;
}

// --- Hilfsfunktionen für Profilanzeige & HTML-Escaping ---
function escapeHtml(value) {
    return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function getAchievementRewardAsset(achievementId, expectedType, userId = auth.currentUser?.uid) {
    if (!userId || typeof achievementId !== 'string' || !achievementId) return null;
    const earned = userAchievementAwardsList.some(award =>
        award.userId === userId && award.achievementId === achievementId
    );
    if (!earned) return null;
    const asset = achievementDefinitionsList.find(achievement => achievement.id === achievementId)?.rewardAsset;
    return isValidAchievementRewardAsset(asset) && asset.type === expectedType ? asset : null;
}

function getEarnedAchievementArtwork(expectedType, userId = auth.currentUser?.uid) {
    if (!userId) return [];
    const earnedIds = new Set(userAchievementAwardsList
        .filter(award => award.userId === userId)
        .map(award => award.achievementId));
    return achievementDefinitionsList
        .filter(achievement => earnedIds.has(achievement.id) &&
            isValidAchievementRewardAsset(achievement.rewardAsset) && achievement.rewardAsset.type === expectedType)
        .map(achievement => ({ id: achievement.id, asset: achievement.rewardAsset }));
}

function getAchievementUnlockInstruction(achievement) {
    const target = Number(achievement.targetCount) || 1;
    if (achievement.goalType === 'festivalAttendance') {
        return `Besuche ${target} vergangene Hüttenfeste mit deiner Zusage.`;
    }
    const drinkIds = achievement.drinkIds || (achievement.drinkId ? [achievement.drinkId] : []);
    const drinkNames = drinkIds
        .map(id => drinkCatalog.find(drink => drink.id === id)?.name)
        .filter(Boolean);
    const issueLabels = {
        single: 'Einzelkauf',
        gift: 'Geschenk',
        flatRate: 'Getränk über Flatrate'
    };
    const issueTypes = (achievement.countIssueTypes || []).map(type => issueLabels[type]).filter(Boolean);
    const drinks = drinkNames.length ? drinkNames.join(', ') : 'Getränke';
    const issueText = issueTypes.length ? ` als ${issueTypes.join(' oder ')}` : '';
    return `Erfasse insgesamt ${target} ${drinks}${issueText}.`;
}

function getAvatarMarkup(user, fallback = 'U') {
    if (isValidProfileAvatarConfig(user?.avatarConfig)) {
        return renderProfileAvatar(
            user.avatarConfig,
            getAchievementRewardAsset(user.avatarConfig.achievementPartId, 'avatarPart', user.id || auth.currentUser?.uid)
        );
    }
    const photoUrl = typeof user?.photoURL === 'string' && /^https:\/\//i.test(user.photoURL) ? user.photoURL : '';
    if (photoUrl && isPrivateMediaUrl(photoUrl)) {
        return `<video class="private-media-avatar" ${mediaSourceAttribute(photoUrl)} muted playsinline controls preload="none" aria-label="Profilvideo"></video>`;
    }
    return photoUrl
        ? `<img ${imageSourceAttribute(photoUrl)} alt="" style="width:100%; height:100%; object-fit:cover; border-radius:50%; display:block;">`
        : escapeHtml((user?.name || fallback).slice(0, 1).toUpperCase());
}

const profileAvatarFieldIds = {
    skinTone: 'profile-avatar-skin-tone',
    hairColor: 'profile-avatar-hair-color',
    eyebrowColor: 'profile-avatar-eyebrow-color',
    eyeColor: 'profile-avatar-eye-color',
    facialHairColor: 'profile-avatar-facial-hair-color',
    hairstyle: 'profile-avatar-hairstyle',
    outfitColor: 'profile-avatar-outfit-color',
    accessoryColor: 'profile-avatar-accessory-color',
    backgroundColor: 'profile-avatar-background-color',
    noseColor: 'profile-avatar-nose-color',
    mouthColor: 'profile-avatar-mouth-color',
    accessory: 'profile-avatar-accessory',
    eyeStyle: 'profile-avatar-eye-style',
    facialHair: 'profile-avatar-facial-hair',
    clothingStyle: 'profile-avatar-clothing-style',
    faceShape: 'profile-avatar-face-shape',
    eyebrowStyle: 'profile-avatar-eyebrow-style',
    noseStyle: 'profile-avatar-nose-style',
    mouthStyle: 'profile-avatar-mouth-style',
    achievementPartId: 'profile-avatar-reward-part'
};

let profileAvatarEditorDirty = false;
let profileAvatarEditorUserId = null;
let profileAvatarEditorSyncedConfig = null;

function markProfileAvatarEditorDirty() {
    profileAvatarEditorDirty = true;
}

Object.entries(PROFILE_AVATAR_SELECT_OPTIONS).forEach(([field, options]) => {
    const select = document.getElementById(profileAvatarFieldIds[field]);
    if (!select) return;
    options.forEach(({ value, label }) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        select.append(option);
    });
});

function renderProfileAvatarOptionPreviews(avatar) {
    Object.entries(PROFILE_AVATAR_SELECT_OPTIONS).forEach(([field, options]) => {
        const picker = document.querySelector(`[data-profile-avatar-option-picker="${field}"]`);
        if (!picker) return;
        if (picker.childElementCount !== options.length) {
            picker.replaceChildren(...options.map(({ value, label }) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'profile-avatar-option-button';
                button.dataset.profileAvatarOption = value;
                button.setAttribute('aria-label', label);
                button.setAttribute('aria-pressed', 'false');

                const preview = document.createElement('span');
                preview.className = 'profile-avatar-option-preview';
                preview.setAttribute('aria-hidden', 'true');
                button.append(preview);

                const optionLabel = document.createElement('span');
                optionLabel.className = 'profile-avatar-option-label';
                optionLabel.textContent = label;
                button.append(optionLabel);
                return button;
            }));
        }

        picker.querySelectorAll('.profile-avatar-option-button').forEach(button => {
            const option = options.find(candidate => candidate.value === button.dataset.profileAvatarOption);
            const selected = option?.value === avatar[field];
            button.setAttribute('aria-pressed', String(selected));
            const preview = button.querySelector('.profile-avatar-option-preview');
            if (option && preview) {
                preview.innerHTML = renderProfileAvatar(
                    { ...avatar, [field]: option.value },
                    getAchievementRewardAsset(avatar.achievementPartId, 'avatarPart')
                )
                    .replace('<svg ', '<svg aria-hidden="true" ');
            }
        });
    });
}

const profileAvatarColorDialog = document.createElement('dialog');
profileAvatarColorDialog.className = 'profile-avatar-color-dialog';
profileAvatarColorDialog.setAttribute('aria-labelledby', 'profile-avatar-color-dialog-title');
profileAvatarColorDialog.innerHTML = `
    <div class="profile-avatar-color-dialog-card">
        <div class="profile-avatar-color-dialog-header">
            <div><span class="profile-avatar-color-dialog-eyebrow">AVATAR · FARBE</span><h2 id="profile-avatar-color-dialog-title"></h2></div>
            <button class="profile-avatar-color-dialog-close" type="button" data-avatar-color-close aria-label="Farbauswahl schließen">×</button>
        </div>
        <p class="profile-avatar-color-dialog-hint">Wähle einen Farbton aus der Palette oder gib einen eigenen Hex-Farbcode ein.</p>
        <div class="profile-avatar-color-custom">
            <span class="profile-avatar-color-current" aria-hidden="true"></span>
            <label for="profile-avatar-custom-color">Eigener Farbcode</label>
            <input id="profile-avatar-custom-color" type="text" inputmode="text" maxlength="7" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="#RRGGBB">
            <button class="profile-avatar-color-apply" type="button" data-avatar-color-apply>Übernehmen</button>
        </div>
        <p class="profile-avatar-color-error" role="alert" hidden>Bitte gib einen gültigen Farbcode wie #3A705B ein.</p>
        <div class="profile-avatar-color-dialog-swatches" role="group" aria-label="Farbpalette"></div>
        <button class="profile-avatar-color-cancel" type="button" data-avatar-color-close>Abbrechen</button>
    </div>`;
document.body.append(profileAvatarColorDialog);

const profileAvatarColorDialogTitle = profileAvatarColorDialog.querySelector('#profile-avatar-color-dialog-title');
const profileAvatarColorHexInput = profileAvatarColorDialog.querySelector('#profile-avatar-custom-color');
const profileAvatarColorDialogSwatches = profileAvatarColorDialog.querySelector('.profile-avatar-color-dialog-swatches');
const profileAvatarColorCurrentPreview = profileAvatarColorDialog.querySelector('.profile-avatar-color-current');
const profileAvatarColorError = profileAvatarColorDialog.querySelector('.profile-avatar-color-error');
let activeProfileAvatarColorField = null;
let activeProfileAvatarColorTrigger = null;

function renderProfileAvatarColorTrigger(field) {
    const colorInput = document.getElementById(profileAvatarFieldIds[field]);
    const trigger = document.querySelector(`[data-profile-avatar-color-picker="${field}"] .profile-avatar-color-trigger`);
    if (!colorInput || !trigger) return;
    trigger.querySelector('.profile-avatar-color-trigger-chip')?.style.setProperty('--profile-avatar-swatch-color', colorInput.value);
    const colorValue = trigger.querySelector('.profile-avatar-color-trigger-value');
    if (colorValue) colorValue.textContent = colorInput.value.toUpperCase();
}

function openProfileAvatarColorDialog(field, trigger) {
    const picker = document.querySelector(`[data-profile-avatar-color-picker="${field}"]`);
    const colorInput = document.getElementById(profileAvatarFieldIds[field]);
    const fieldLabel = picker?.querySelector('label')?.textContent.trim();
    if (!picker || !colorInput || !fieldLabel) return;

    activeProfileAvatarColorField = field;
    activeProfileAvatarColorTrigger = trigger;
    profileAvatarColorDialogTitle.textContent = `${fieldLabel} wählen`;
    profileAvatarColorHexInput.value = colorInput.value.toUpperCase();
    profileAvatarColorCurrentPreview.style.setProperty('--profile-avatar-swatch-color', colorInput.value);
    profileAvatarColorError.hidden = true;
    profileAvatarColorDialogSwatches.replaceChildren(...PROFILE_AVATAR_COLOR_SWATCHES[field].map(({ value, label }) => {
        const swatch = document.createElement('button');
        swatch.type = 'button';
        swatch.className = 'profile-avatar-swatch';
        swatch.dataset.avatarColor = value;
        swatch.style.setProperty('--profile-avatar-swatch-color', value);
        swatch.setAttribute('aria-label', label);
        swatch.setAttribute('aria-pressed', String(value.toLowerCase() === colorInput.value.toLowerCase()));
        return swatch;
    }));
    profileAvatarColorDialog.showModal();
}

Object.keys(PROFILE_AVATAR_COLOR_SWATCHES).forEach(field => {
    const picker = document.querySelector(`[data-profile-avatar-color-picker="${field}"]`);
    const colorInput = document.getElementById(profileAvatarFieldIds[field]);
    if (!picker || !colorInput) return;
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'profile-avatar-color-trigger';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-label', `${picker.querySelector('label')?.textContent.trim() || 'Avatarfarbe'} ändern`);
    trigger.innerHTML = '<span class="profile-avatar-color-trigger-chip" aria-hidden="true"></span><span>Farbe ändern</span><span class="profile-avatar-color-trigger-value"></span>';
    colorInput.insertAdjacentElement('afterend', trigger);
    trigger.addEventListener('click', () => openProfileAvatarColorDialog(field, trigger));
});

profileAvatarColorDialogSwatches.addEventListener('click', event => {
    const swatch = event.target.closest('.profile-avatar-swatch');
    if (!swatch || !activeProfileAvatarColorField) return;
    const colorInput = document.getElementById(profileAvatarFieldIds[activeProfileAvatarColorField]);
    if (!colorInput) return;
    markProfileAvatarEditorDirty();
    colorInput.value = swatch.dataset.avatarColor;
    renderProfileAvatarEditorPreview();
    profileAvatarColorDialog.close();
});

profileAvatarColorDialog.querySelectorAll('[data-avatar-color-close]').forEach(button => {
    button.addEventListener('click', () => profileAvatarColorDialog.close());
});
profileAvatarColorDialog.querySelector('[data-avatar-color-apply]').addEventListener('click', () => {
    const color = profileAvatarColorHexInput.value.trim();
    if (!/^#[\da-f]{6}$/i.test(color)) {
        profileAvatarColorError.hidden = false;
        profileAvatarColorHexInput.focus();
        return;
    }
    const colorInput = document.getElementById(profileAvatarFieldIds[activeProfileAvatarColorField]);
    if (!colorInput) return;
    markProfileAvatarEditorDirty();
    colorInput.value = color.toLowerCase();
    renderProfileAvatarEditorPreview();
    profileAvatarColorDialog.close();
});
profileAvatarColorDialog.addEventListener('close', () => {
    activeProfileAvatarColorTrigger?.focus();
    activeProfileAvatarColorTrigger = null;
    activeProfileAvatarColorField = null;
});
profileAvatarColorDialog.addEventListener('click', event => {
    if (event.target === profileAvatarColorDialog) profileAvatarColorDialog.close();
});

function readProfileAvatarControls() {
    return Object.fromEntries(Object.entries(profileAvatarFieldIds).map(([field, id]) => [
        field,
        document.getElementById(id)?.value || DEFAULT_PROFILE_AVATAR[field]
    ]));
}

function renderProfileAvatarEditorPreview() {
    const avatar = readProfileAvatarControls();
    const preview = document.getElementById('profile-avatar-preview');
    if (preview) preview.innerHTML = renderProfileAvatar(avatar, getAchievementRewardAsset(avatar.achievementPartId, 'avatarPart'));
    renderProfileAvatarOptionPreviews(avatar);
    syncProfileAvatarRewardGallerySelection();
    Object.entries(PROFILE_AVATAR_COLOR_SWATCHES).forEach(([field]) => {
        const input = document.getElementById(profileAvatarFieldIds[field]);
        const currentColor = input?.value.toLowerCase();
        renderProfileAvatarColorTrigger(field);
        if (activeProfileAvatarColorField === field) profileAvatarColorDialogSwatches.querySelectorAll('.profile-avatar-swatch').forEach(swatch => {
            swatch.setAttribute('aria-pressed', String(swatch.dataset.avatarColor === currentColor));
        });
    });
}

function syncProfileAvatarControls(config, force = false) {
    const userId = auth.currentUser?.uid || null;
    if (!force && !shouldSyncProfileAvatarControls(
        profileAvatarEditorDirty,
        profileAvatarEditorUserId,
        userId,
        readProfileAvatarControls(),
        profileAvatarEditorSyncedConfig
    )) return;
    profileAvatarEditorUserId = userId;
    profileAvatarEditorDirty = false;
    const avatar = normalizeProfileAvatarConfig(config);
    profileAvatarEditorSyncedConfig = avatar;
    Object.entries(profileAvatarFieldIds).forEach(([field, id]) => {
        const select = document.getElementById(id);
        if (select) select.value = avatar[field];
    });
    renderProfileAvatarEditorPreview();
}

Object.values(profileAvatarFieldIds).forEach(id => {
    const control = document.getElementById(id);
    control?.addEventListener('change', () => {
        markProfileAvatarEditorDirty();
        renderProfileAvatarEditorPreview();
    });
    if (control?.type === 'color') control.addEventListener('input', () => {
        markProfileAvatarEditorDirty();
        renderProfileAvatarEditorPreview();
    });
});

document.querySelectorAll('[data-profile-avatar-option-picker]').forEach(container => {
    container.addEventListener('click', event => {
        const optionButton = event.target.closest('.profile-avatar-option-button');
        if (!optionButton) return;
        const field = container.dataset.profileAvatarOptionPicker;
        const select = document.getElementById(profileAvatarFieldIds[field]);
        if (!select) return;
        markProfileAvatarEditorDirty();
        select.value = optionButton.dataset.profileAvatarOption;
        renderProfileAvatarEditorPreview();
    });
});

const profileSettingsOverview = document.getElementById('profile-settings-overview');
const profileAvatarSubmenu = document.getElementById('profile-avatar-submenu');
const profileAvatarOpenButton = document.getElementById('profile-avatar-open-btn');
const profileAvatarBackButton = document.getElementById('profile-avatar-back-btn');

function setProfileAvatarSubmenuOpen(isOpen, moveFocus = true) {
    profileSettingsOverview?.classList.toggle('hidden', isOpen);
    profileAvatarSubmenu?.classList.toggle('hidden', !isOpen);
    profileAvatarOpenButton?.setAttribute('aria-expanded', String(isOpen));
    if (moveFocus) (isOpen ? profileAvatarBackButton : profileAvatarOpenButton)?.focus();
}

profileAvatarOpenButton?.addEventListener('click', () => setProfileAvatarSubmenuOpen(true));
profileAvatarBackButton?.addEventListener('click', () => setProfileAvatarSubmenuOpen(false));
renderProfileAvatarEditorPreview();
renderProfileAvatarRewardGallery();
document.getElementById('profile-avatar-reward-gallery')?.addEventListener('click', event => {
    const choice = event.target.closest('[data-avatar-reward-id], [data-avatar-reward-clear]');
    if (!choice) return;
    if (choice.dataset.avatarRewardLocked === 'true') {
        const details = choice.nextElementSibling;
        if (!details) return;
        const expanded = details.hidden;
        details.hidden = !expanded;
        choice.setAttribute('aria-expanded', String(expanded));
        const status = choice.querySelector('.avatar-reward-status');
        if (status) status.textContent = expanded ? 'Gesperrt · Hinweise verbergen' : 'Gesperrt · Details ansehen';
        return;
    }
    const rewardSelect = document.getElementById(profileAvatarFieldIds.achievementPartId);
    if (!rewardSelect) return;
    rewardSelect.value = choice.dataset.avatarRewardId || '';
    rewardSelect.dispatchEvent(new Event('change', { bubbles: true }));
});

document.getElementById('profile-avatar-save-btn')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    const status = document.getElementById('profile-avatar-status');
    const user = auth.currentUser;
    const avatarConfig = readProfileAvatarControls();
    if (!user || !isValidProfileAvatarConfig(avatarConfig)) {
        if (status) status.textContent = 'Bitte melde dich an und wähle gültige Avataroptionen.';
        return;
    }

    button.disabled = true;
    if (status) status.textContent = 'Avatar wird gespeichert …';
    try {
        await updateDoc(doc(db, 'users', user.uid), { avatarConfig, photoURL: null });
        currentUserData.avatarConfig = avatarConfig;
        currentUserData.photoURL = null;
        profileAvatarEditorDirty = false;
        profileAvatarEditorSyncedConfig = normalizeProfileAvatarConfig(avatarConfig);
        usersList = usersList.map(profile => profile.id === user.uid ? { ...profile, avatarConfig, photoURL: null } : profile);
        updateUIForCurrentUser();
        updateChatRoomsList();
        renderUserDirectory();
        if (status) status.textContent = 'Dein Avatar wurde gespeichert und wird jetzt als Profilbild verwendet.';
    } catch (error) {
        if (status) status.textContent = `Avatar konnte nicht gespeichert werden: ${error.message}`;
    } finally {
        button.disabled = false;
    }
});

function isSupportedImageFile(file) {
    return ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(file?.type);
}

function isSupportedVideoFile(file) {
    return ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'].includes(file?.type);
}

function renderPrivateMediaAttachment(url, name, type, className = '', contextPath = '') {
    if (!isPrivateMediaUrl(url)) return '';
    const safeName = escapeHtml(name || 'Datei herunterladen');
    const classAttribute = className ? ` class="${escapeHtml(className)}"` : '';
    const contextAttribute = contextPath ? ` data-private-media-context="${escapeHtml(contextPath)}"` : '';
    if (String(type || '').startsWith('video/')) {
        return `<video${classAttribute} ${mediaSourceAttribute(url, contextPath)} controls playsinline preload="none" aria-label="${safeName}"></video>`;
    }
    return `<a${classAttribute} data-private-media-link="${escapeHtml(url)}"${contextAttribute} href="#" aria-disabled="true" rel="noopener">${safeName}</a>`;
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

const PENDING_RSVP_STORAGE_KEY = 'pending_rsvp';
const ALLOWED_RSVP_STATUSES = new Set(['yes', 'no', 'maybe']);
let activeModalResponsesUnsubscribe = null;
let rsvpToastTimeout = null;

function showRsvpToast(message, variant = 'info') {
    const toast = document.getElementById('rsvp-toast');
    if (!toast) {
        console.log(`[RSVP ${variant}]:`, message);
        return;
    }
    clearTimeout(rsvpToastTimeout);
    toast.textContent = message;
    toast.style.borderColor = variant === 'error'
        ? 'var(--danger)'
        : variant === 'success'
            ? 'var(--success)'
            : 'var(--border-strong)';
    toast.style.color = variant === 'error'
        ? 'var(--danger)'
        : variant === 'success'
            ? 'var(--success)'
            : 'var(--text)';
    toast.classList.remove('hidden');
    rsvpToastTimeout = setTimeout(() => {
        toast.classList.add('hidden');
    }, 4200);
}

function normalizeRsvpStatus(status) {
    const normalized = String(status || '').trim().toLowerCase();
    return ALLOWED_RSVP_STATUSES.has(normalized) ? normalized : null;
}

function capturePendingRSVPFromURL() {
    try {
        const url = new URL(window.location.href);
        const invId = (url.searchParams.get('rsvp_inv') || '').trim();
        const rawStatus = url.searchParams.get('rsvp_status');

        if (invId || rawStatus !== null) {
            const normalizedStatus = normalizeRsvpStatus(rawStatus);
            if (invId && normalizedStatus) {
                sessionStorage.setItem(PENDING_RSVP_STORAGE_KEY, JSON.stringify({
                    invId,
                    status: normalizedStatus
                }));
            } else if (invId) {
                // Ungültigen Status markieren, damit pending_rsvp nach Login bereinigt wird
                sessionStorage.setItem(PENDING_RSVP_STORAGE_KEY, JSON.stringify({
                    invId,
                    status: rawStatus || '__invalid__'
                }));
            }

            url.searchParams.delete('rsvp_inv');
            url.searchParams.delete('rsvp_status');
            const cleanSearch = url.searchParams.toString();
            const cleanUrl = `${url.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${url.hash}`;
            window.history.replaceState({}, document.title, cleanUrl);
        }
    } catch (err) {
        console.error('Fehler beim Auslesen der RSVP-URL-Parameter:', err);
    }
}

capturePendingRSVPFromURL();

function canUserRespondToInvitation(inv, user = auth.currentUser) {
    if (!inv || !user) return false;
    if (currentUserData?.role === 'admin') return true;
    if (Array.isArray(inv.recipientIds) && inv.recipientIds.includes(user.uid)) return true;
    const recipients = Array.isArray(inv.recipients) ? inv.recipients : [];
    const userEmail = (user.email || '').toLowerCase();
    return recipients.some(rec => {
        const normalized = String(rec || '').trim().toLowerCase();
        return normalized === 'all' || (userEmail && normalized === userEmail) || normalized === user.uid.toLowerCase();
    });
}

function getInvitationRecipientLabels(inv) {
    if (Array.isArray(inv?.recipientIds)) {
        return inv.recipientIds.map(uid => {
            const user = usersList.find(item => item.id === uid);
            return user?.name || user?.email || uid;
        });
    }
    return Array.isArray(inv?.recipients) ? inv.recipients : [];
}

async function saveRSVPResponse(invId, rawStatus) {
    if (!auth.currentUser) {
        showRsvpToast('Bitte melde dich an, um auf die Einladung zu antworten.', 'error');
        return false;
    }

    const status = normalizeRsvpStatus(rawStatus);
    if (!status) {
        showRsvpToast('Ungültiger RSVP-Status. Erlaubt sind nur Zusagen oder Absagen.', 'error');
        return false;
    }

    let inv = invitationsCache[invId];
    if (!inv) {
        try {
            const invSnap = await getDoc(doc(db, 'invitations', invId));
            if (invSnap.exists()) {
                inv = invSnap.data();
                invitationsCache[invId] = inv;
            }
        } catch (err) {
            if (err?.code === 'permission-denied') {
                showRsvpToast('Keine Berechtigung für diese Einladung.', 'error');
                return false;
            }
            throw err;
        }
    }

    if (!inv) {
        showRsvpToast('Die angefragte Einladung wurde nicht gefunden.', 'error');
        return false;
    }

    if (!canUserRespondToInvitation(inv, auth.currentUser)) {
        showRsvpToast('Du bist nicht als Empfänger für diese Einladung eingetragen.', 'error');
        return false;
    }

    try {
        const responseCacheKey = `${auth.currentUser.uid}:${invId}`;
        const responseData = {
            userId: auth.currentUser.uid,
            userEmail: auth.currentUser.email || '',
            userName: String(currentUserData?.name || auth.currentUser.email || 'Nutzer').slice(0, 120),
            status,
            respondedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        };
        const responseRef = doc(db, `invitations/${invId}/responses`, auth.currentUser.uid);
        await setDoc(responseRef, responseData, { merge: true });
        homeInvitationResponseRequests.delete(responseCacheKey);
        homeInvitationResponsesCache.set(responseCacheKey, {
            response: responseData,
            expiresAt: Date.now() + HOME_INVITATION_RESPONSE_CACHE_MS
        });

        await refreshHomeInvitationOverview();
        showRsvpToast(
            status === 'yes'
                ? 'Vielen Dank! Deine Zusage wurde gespeichert.'
                : status === 'no'
                    ? 'Deine Absage wurde gespeichert.'
                    : 'Deine Rückmeldung wurde gespeichert.',
            'success'
        );
        return true;
    } catch (err) {
        if (err?.code === 'permission-denied') {
            showRsvpToast('Zugriff verweigert: Du darfst nur deine eigene Rückmeldung speichern.', 'error');
        } else {
            console.error('Fehler beim Speichern der Rückmeldung:', err);
            showRsvpToast(`Fehler beim Speichern der Rückmeldung: ${err.message}`, 'error');
        }
        return false;
    }
}

async function handleRSVPFromURL() {
    capturePendingRSVPFromURL();
    const rawPending = sessionStorage.getItem(PENDING_RSVP_STORAGE_KEY);
    if (!rawPending || !auth.currentUser) return;

    let parsed = null;
    try {
        parsed = JSON.parse(rawPending);
    } catch {
        sessionStorage.removeItem(PENDING_RSVP_STORAGE_KEY);
        return;
    }

    const invId = (parsed?.invId || '').trim();
    const status = normalizeRsvpStatus(parsed?.status);

    try {
        if (!invId || !status) {
            showRsvpToast('Der RSVP-Link enthält einen ungültigen Status.', 'error');
            return;
        }
        const ok = await saveRSVPResponse(invId, status);
if (ok) {
    if (!invitationsCache[invId]) {
        const snap = await getDoc(doc(db, 'invitations', invId));
        if (snap.exists()) invitationsCache[invId] = snap.data();
    }
    if (invitationsCache[invId]) {
        await window.openInvitationModal(invId);
    }
}
    } finally {
        sessionStorage.removeItem(PENDING_RSVP_STORAGE_KEY);
    }
}

async function ensureUserDocument(user, profileDetails = {}) {
    if (!user) return null;
    const userRef = doc(db, "users", user.uid);
    const { data, created } = await runTransaction(db, async transaction => {
        const userSnapshot = await transaction.get(userRef);
        if (!userSnapshot.exists()) {
            const voucherRef = doc(db, 'registrationVouchers', user.uid);
            const voucherSnapshot = await transaction.get(voucherRef);
            if (voucherSnapshot.exists()) {
                const voucher = voucherSnapshot.data();
                if (voucher.userId !== user.uid ||
                    voucher.promoType !== 'signupBuyTenGetOne' ||
                    voucher.status !== 'available') {
                    throw new Error('Das Nutzerprofil fehlt und das Registrierungsgeschenk kann nicht sicher wiederhergestellt werden.');
                }
            }
            const newUserData = {
                name: profileDetails.name?.trim() || user.displayName || user.email?.split('@')[0] || 'Neuer Nutzer',
                email: user.email || '',
                role: 'user',
                tags: [],
                design: DEFAULT_DESIGN,
                logoDesign: DEFAULT_BRAND_DESIGN,
                bottomNavigation: DEFAULT_BOTTOM_NAVIGATION,
                bottomNavigationItems: [...DEFAULT_BOTTOM_NAVIGATION_ITEMS],
                assistantChatContextEnabled: false,
                assistantPortalContextEnabled: false,
                notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES },
                pushPreferences: { ...DEFAULT_PUSH_PREFERENCES },
                onboardingCompleted: false
            };
            transaction.set(userRef, newUserData);
            if (!voucherSnapshot.exists()) {
                transaction.set(voucherRef, {
                    userId: user.uid,
                    promoType: 'signupBuyTenGetOne',
                    status: 'available',
                    createdAt: serverTimestamp()
                });
            }
            return { data: newUserData, created: true };
        }

        const existingData = userSnapshot.data();
        const requestedName = profileDetails.name?.trim();
        if (requestedName && requestedName !== existingData.name) {
            transaction.update(userRef, { name: requestedName });
            existingData.name = requestedName;
        }
        return { data: existingData, created: false };
    });

    // Synchronisiert geänderte/bestätigte E-Mail-Adresse mit Firestore
    if (user.email && data.email !== user.email) {
        await updateDoc(userRef, { email: user.email });
        data.email = user.email;
    }

    if (!data.notificationPreferences) {
        await updateDoc(userRef, { notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES } });
        data.notificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES };
    }

    if (!data.pushPreferences) {
        try {
            await updateDoc(userRef, { pushPreferences: { ...DEFAULT_PUSH_PREFERENCES } });
        } catch (err) {
            console.warn('Push-Einstellungen konnten noch nicht initialisiert werden:', err?.message || err);
        }
        data.pushPreferences = { ...DEFAULT_PUSH_PREFERENCES };
    }

    if (!AVAILABLE_DESIGNS.includes(data.design)) {
        await updateDoc(userRef, { design: DEFAULT_DESIGN });
        data.design = DEFAULT_DESIGN;
    }
    if (normalizeBrandDesign(data.logoDesign) !== data.logoDesign) {
        data.logoDesign = DEFAULT_BRAND_DESIGN;
        await updateDoc(userRef, { logoDesign: data.logoDesign });
    }
    if (typeof data.bottomNavigation !== 'boolean') {
        await updateDoc(userRef, { bottomNavigation: DEFAULT_BOTTOM_NAVIGATION });
        data.bottomNavigation = DEFAULT_BOTTOM_NAVIGATION;
    }
    if (!isValidBottomNavigationItems(data.bottomNavigationItems)) {
        data.bottomNavigationItems = normalizeBottomNavigationItems(data.bottomNavigationItems);
        await updateDoc(userRef, { bottomNavigationItems: data.bottomNavigationItems });
    }
    if (created) showRegistrationOnboardingPopup();
    return data;
}

function showRegistrationOnboardingPopup() {
    const dialog = document.getElementById('registration-newsletter-dialog');
    if (!dialog || typeof dialog.showModal !== 'function') {
        showRegistrationVoucherPopup();
        return;
    }
    if (!dialog.open) dialog.showModal();
}

function showRegistrationVoucherPopup() {
    const dialog = document.getElementById('registration-voucher-dialog');
    if (!dialog || dialog.open) return;
    const image = dialog.querySelector('img[data-src]');
    if (image && !image.hasAttribute('src')) {
        image.src = image.dataset.src;
        image.loading = 'eager';
    }
    dialog.showModal();
}

async function subscribeFromRegistration() {
    const dialog = document.getElementById('registration-newsletter-dialog');
    const status = document.getElementById('registration-newsletter-status');
    const buttons = dialog?.querySelectorAll('button') || [];
    const user = auth.currentUser;
    if (!dialog || !user) return;

    buttons.forEach(button => { button.disabled = true; });
    if (status) status.textContent = 'Deine Anmeldung wird gespeichert …';
    try {
        const userRef = doc(db, 'users', user.uid);
        const snapshot = await getDoc(userRef);
        if (!snapshot.exists()) throw new Error('Das Nutzerprofil wurde noch nicht angelegt. Bitte versuche es erneut.');
        const notificationPreferences = {
            ...DEFAULT_NOTIFICATION_PREFERENCES,
            ...(snapshot.data().notificationPreferences || {}),
            emailEnabled: true,
            newsletter: true
        };
        await updateDoc(userRef, { notificationPreferences });
        if (auth.currentUser?.uid === user.uid && currentUserData) {
            currentUserData.notificationPreferences = notificationPreferences;
        }
        dialog.close();
    } catch (error) {
        if (status) status.textContent = `Anmeldung konnte nicht gespeichert werden: ${error.message}`;
        buttons.forEach(button => { button.disabled = false; });
    }
}

const registrationNewsletterDialog = document.getElementById('registration-newsletter-dialog');
registrationNewsletterDialog?.addEventListener('close', showRegistrationVoucherPopup);
document.getElementById('registration-newsletter-accept')?.addEventListener('click', subscribeFromRegistration);
document.getElementById('registration-newsletter-decline')?.addEventListener('click', () => {
    registrationNewsletterDialog?.close();
});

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
    if (handleMfaSignInRequired(error)) return;
    const authMessage = document.getElementById('auth-message');
    if (authMessage) authMessage.innerText = 'Anmeldung mit Anbieter fehlgeschlagen: ' + error.message;
});

function stopAllListeners() {
    activeUnsubscribes.forEach(unsub => {
        if (typeof unsub === 'function') unsub();
    });
    activeUnsubscribes = [];
    usersListenerStarted = false;
    tagsListenerStarted = false;
    templatesListenerStarted = false;
    locationsListenerStarted = false;
    blogsListenerStarted = false;
    latestBlogSnapshot = null;
    galleryListenerStarted = false;
    leaderboardListenersStarted = false;
    usersDataLoaded = false;
    tagsDataLoaded = false;
    homeInvitationResponsesCache.clear();
    homeInvitationResponseRequests.clear();
    blogInteractionUnsubscribes.forEach(unsubscribes => unsubscribes.forEach(unsubscribe => unsubscribe()));
    blogInteractionUnsubscribes.clear();
    blogReactionStates.clear();
    blogCommentStates.clear();
    if (activeChatUnsubscribe) {
        activeChatUnsubscribe();
        activeChatUnsubscribe = null;
    }
    if (activeReadReceiptsUnsubscribe) {
        activeReadReceiptsUnsubscribe();
        activeReadReceiptsUnsubscribe = null;
    }
    if (activeChatPollUnsubscribe) {
        activeChatPollUnsubscribe();
        activeChatPollUnsubscribe = null;
    }
    if (activeTypingUnsubscribe) {
        activeTypingUnsubscribe();
        activeTypingUnsubscribe = null;
    }
    if (currentTypingRef) {
        remove(currentTypingRef).catch(error => console.error('Schreibstatus konnte nicht beendet werden:', error));
        currentTypingRef = null;
    }
    clearTimeout(typingTimeout);
    activePollVoteUnsubscribes.forEach(unsubscribe => unsubscribe());
    activePollVoteUnsubscribes.clear();
    activeMessageReadByUnsubscribes.forEach(unsubscribe => unsubscribe());
    activeMessageReadByUnsubscribes.clear();
    activeMessageReactionsUnsubscribes.forEach(unsubscribe => unsubscribe());
    activeMessageReactionsUnsubscribes.clear();
    stopPresenceTracking();
    currentChatRoom = 'global';
    latestChatMessageTimestamp = null;
    activeChatMessages = [];
    activeChatPolls = [];
    activeChatOldestCursor = null;
    hasOlderChatMessages = false;
    isLoadingOlderChatMessages = false;
    replyingToChatMessage = null;
    renderChatReplyPreview();
    roomReadReceiptsByUid.clear();
    messageReadByReaders.clear();
    messageReactionsByMessageId.clear();
    openReactionPickerMessageId = null;
    pollVotesById.clear();
    lastAcknowledgedReadKeyByRoom.clear();
    acknowledgedLegacyReadByKeys.clear();
    pendingLegacyReadByKeys.clear();
    typingUserIds.clear();
    hasLoadedActiveChatMessages = false;
    homeUnreadCounts.clear();
    homeUnreadErrors.clear();
    homeUnreadReadAt.clear();
    homeUnreadReadAtFetchedAt.clear();
    homeUnreadRefreshAt.clear();
    homeUnreadLoading.clear();
    homeUnreadHasLoaded = false;
    renderHomeBlogActivity();
}

function toRealtimeKey(value) {
    return encodeURIComponent(String(value || '')).replace(/[.#$\[\]]/g, ch =>
        `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
    );
}

let fallbackPresenceConnId = null;
function getTabPresenceConnectionId() {
    try {
        let connId = sessionStorage.getItem('huettenportal-presence-conn-id');
        if (!connId) {
            connId = `conn_${typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`}`;
            sessionStorage.setItem('huettenportal-presence-conn-id', connId);
        }
        return connId;
    } catch {
        if (!fallbackPresenceConnId) {
            fallbackPresenceConnId = `conn_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        }
        return fallbackPresenceConnId;
    }
}

function getRealtimeServerNow() {
    return Date.now() + realtimeServerOffsetMs;
}

function recomputePresenceMap(statusTree) {
    presenceByUid.clear();
    const serverNow = getRealtimeServerNow();
    if (statusTree && typeof statusTree === 'object') {
        Object.entries(statusTree).forEach(([uid, connections]) => {
            if (!connections || typeof connections !== 'object') return;
            let latestSeen = 0;
            let isOnline = false;
            Object.values(connections).forEach(connection => {
                if (!connection || typeof connection !== 'object') return;
                const lastChanged = typeof connection.lastChanged === 'number' ? connection.lastChanged : 0;
                if (lastChanged > 0) {
                    latestSeen = Math.max(latestSeen, lastChanged);
                }
                if (connection.state === 'online' && lastChanged > 0 && (serverNow - lastChanged) <= PRESENCE_STALE_MS) {
                    isOnline = true;
                }
            });
            presenceByUid.set(uid, { isOnline, lastSeen: latestSeen });
        });
    }
    updateChatRoomsPresenceUI();
    renderChatPresence();
}

function cleanupStaleOwnConnections(uid, ownConnections) {
    if (!uid || !ownConnections || typeof ownConnections !== 'object' || auth.currentUser?.uid !== uid) return;
    const myConnId = getTabPresenceConnectionId();
    const serverNow = getRealtimeServerNow();
    const entries = Object.entries(ownConnections);
    let newestOtherOfflineKey = null;
    let newestOtherOfflineTime = -1;

    entries.forEach(([connId, connection]) => {
        if (connId === myConnId) return;
        const lastChanged = typeof connection?.lastChanged === 'number' ? connection.lastChanged : 0;
        if (connection?.state === 'offline' && lastChanged > newestOtherOfflineTime) {
            newestOtherOfflineTime = lastChanged;
            newestOtherOfflineKey = connId;
        }
    });

    entries.forEach(([connId, connection]) => {
        if (connId === myConnId) return;
        const lastChanged = typeof connection?.lastChanged === 'number' ? connection.lastChanged : 0;
        const isStaleOnline = connection?.state === 'online' && (!lastChanged || (serverNow - lastChanged) > PRESENCE_STALE_MS);
        const isOldOffline = connection?.state === 'offline' && connId !== newestOtherOfflineKey;
        if (isStaleOnline || isOldOffline) {
            remove(ref(realtimeDb, `status/${uid}/${connId}`)).catch(() => {});
        }
    });
}

async function setOwnPresenceOnline(userUid) {
    if (!userUid || auth.currentUser?.uid !== userUid || activePresenceUserUid !== userUid || !isRealtimeConnected) return;
    const connId = getTabPresenceConnectionId();
    const nextPresenceRef = ref(realtimeDb, `status/${userUid}/${connId}`);
    try {
        await onDisconnect(nextPresenceRef).set({
            state: 'offline',
            lastChanged: realtimeServerTimestamp()
        });
        if (auth.currentUser?.uid !== userUid || activePresenceUserUid !== userUid) return;
        await set(nextPresenceRef, {
            state: 'online',
            lastChanged: realtimeServerTimestamp()
        });
        if (auth.currentUser?.uid !== userUid || activePresenceUserUid !== userUid) {
            await set(nextPresenceRef, {
                state: 'offline',
                lastChanged: realtimeServerTimestamp()
            }).catch(() => {});
            return;
        }
        presenceRef = nextPresenceRef;
    } catch (error) {
        console.error('Online-Status konnte nicht gespeichert werden:', error);
        setChatInputStatus(`Online-Status konnte nicht gespeichert werden: ${error.message}`);
    }
}

async function clearPresenceAndTypingBeforeSignOut() {
    clearTimeout(typingTimeout);
    const operations = [];
    if (currentTypingRef && auth.currentUser) {
        const refToClear = currentTypingRef;
        currentTypingRef = null;
        operations.push(remove(refToClear).catch(() => {}));
    }
    if (presenceRef && auth.currentUser?.uid === presenceRef.parent?.key) {
        const refToOffline = presenceRef;
        presenceRef = null;
        operations.push(
            set(refToOffline, { state: 'offline', lastChanged: realtimeServerTimestamp() })
                .then(() => onDisconnect(refToOffline).cancel().catch(() => {}))
                .catch(() => {})
        );
    }
    if (!operations.length) return;
    await Promise.race([
        Promise.all(operations),
        new Promise(resolve => setTimeout(resolve, 1200))
    ]);
}

function stopPresenceTracking() {
    activePresenceUserUid = null;
    isRealtimeConnected = false;
    clearInterval(presenceHeartbeatInterval);
    presenceHeartbeatInterval = null;
    clearInterval(presenceRefreshInterval);
    presenceRefreshInterval = null;
    presenceUnsubscribes.forEach(unsubscribe => unsubscribe());
    presenceUnsubscribes = [];
    if (presenceRef && auth.currentUser?.uid === presenceRef.parent?.key) {
        set(presenceRef, { state: 'offline', lastChanged: realtimeServerTimestamp() })
            .catch(error => console.error('Offline-Status konnte nicht gespeichert werden:', error));
    }
    presenceRef = null;
    lastRawStatusSnapshot = null;
    presenceByUid.clear();
}

function startPresenceTracking(user) {
    stopPresenceTracking();
    activePresenceUserUid = user.uid;

    const offsetListener = onValue(ref(realtimeDb, '.info/serverTimeOffset'), snapshot => {
        const offset = snapshot.val();
        realtimeServerOffsetMs = typeof offset === 'number' ? offset : 0;
        if (lastRawStatusSnapshot) recomputePresenceMap(lastRawStatusSnapshot);
    });
    presenceUnsubscribes.push(offsetListener);

    const statusListener = onValue(ref(realtimeDb, 'status'), snapshot => {
        lastRawStatusSnapshot = snapshot.val();
        recomputePresenceMap(lastRawStatusSnapshot);
        cleanupStaleOwnConnections(user.uid, lastRawStatusSnapshot?.[user.uid]);
    }, error => {
        console.error('Online-Status konnte nicht geladen werden:', error);
        setChatInputStatus(`Online-Status konnte nicht geladen werden: ${error.message}`);
    });
    presenceUnsubscribes.push(statusListener);

    const connectionListener = onValue(ref(realtimeDb, '.info/connected'), async snapshot => {
        isRealtimeConnected = Boolean(snapshot.val());
        if (!isRealtimeConnected || auth.currentUser?.uid !== user.uid || activePresenceUserUid !== user.uid) return;
        await setOwnPresenceOnline(user.uid);
    }, error => {
        console.error('Realtime-Database-Verbindung konnte nicht geladen werden:', error);
    });
    presenceUnsubscribes.push(connectionListener);

    presenceHeartbeatInterval = setInterval(() => {
        if (auth.currentUser?.uid === user.uid && activePresenceUserUid === user.uid && isRealtimeConnected && presenceRef) {
            set(presenceRef, {
                state: 'online',
                lastChanged: realtimeServerTimestamp()
            }).catch(() => {});
        }
    }, PRESENCE_HEARTBEAT_MS);

    presenceRefreshInterval = setInterval(() => {
        if (lastRawStatusSnapshot) recomputePresenceMap(lastRawStatusSnapshot);
    }, PRESENCE_HEARTBEAT_MS);
}

window.addEventListener('pagehide', () => {
    if (currentTypingRef && auth.currentUser) {
        remove(currentTypingRef).catch(() => {});
    }
    if (presenceRef && auth.currentUser?.uid === presenceRef.parent?.key) {
        set(presenceRef, { state: 'offline', lastChanged: realtimeServerTimestamp() }).catch(() => {});
    }
});

window.addEventListener('pageshow', () => {
    if (activePresenceUserUid && auth.currentUser?.uid === activePresenceUserUid && isRealtimeConnected) {
        setOwnPresenceOnline(activePresenceUserUid);
    }
});

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && activePresenceUserUid && auth.currentUser?.uid === activePresenceUserUid && isRealtimeConnected) {
        setOwnPresenceOnline(activePresenceUserUid);
    }
});

function getPresenceLabel(userId) {
    const presence = presenceByUid.get(userId);
    if (presence?.isOnline) return 'Online';
    if (!presence?.lastSeen) return 'Offline';
    return `Zuletzt online ${new Date(presence.lastSeen).toLocaleString('de-DE', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
    })}`;
}

function getActiveChatParticipants() {
    if (!auth.currentUser) return [];
    if (currentChatRoom === 'global') return usersList;
    if (currentChatRoom.startsWith('tag_')) {
        const tagName = currentChatRoom.slice(4);
        return usersList.filter(user => user.role === 'admin' || (user.tags || []).includes(tagName));
    }
    return usersList.filter(user =>
        user.id === auth.currentUser.uid ||
        `dm_${getDMId(auth.currentUser.email, user.email)}` === currentChatRoom
    );
}

function renderChatPresence() {
    const statusElement = document.getElementById('chat-presence-status');
    const typingElement = document.getElementById('chat-typing-status');
    const typingBanner = document.getElementById('chat-typing-banner');
    const participants = getActiveChatParticipants();
    const onlineCount = participants.filter(user => presenceByUid.get(user.id)?.isOnline).length;
    if (statusElement) {
        const otherParticipant = currentChatRoom.startsWith('dm_')
            ? participants.find(user => user.id !== auth.currentUser?.uid)
            : null;
        statusElement.innerText = otherParticipant
            ? getPresenceLabel(otherParticipant.id)
            : `${onlineCount} ${onlineCount === 1 ? 'Person online' : 'Personen online'}`;
    }
    const typingNames = Array.from(typingUserIds)
        .map(uid => {
            const user = usersList.find(u => u.id === uid);
            return user?.name || user?.email || 'Jemand';
        });
    const typingText = typingNames.length
        ? `${typingNames.join(', ')} ${typingNames.length === 1 ? 'tippt' : 'tippen'} gerade …`
        : '';
    if (typingElement) {
        typingElement.innerText = typingText;
    }
    if (typingBanner) {
        if (typingText) {
            typingBanner.innerHTML = `<span class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></span><span>${escapeHtml(typingText)}</span>`;
            typingBanner.classList.remove('hidden');
        } else {
            typingBanner.innerHTML = '';
            typingBanner.classList.add('hidden');
        }
    }
}

function subscribeToChatTyping(roomId) {
    activeTypingUnsubscribe?.();
    activeTypingUnsubscribe = null;
    typingUserIds.clear();
    if (currentTypingRef) {
        remove(currentTypingRef).catch(error => console.error('Schreibstatus konnte nicht beendet werden:', error));
        currentTypingRef = null;
    }
    renderChatPresence();
    const uid = auth.currentUser?.uid;
    if (!uid || !roomId) return;

    try {
        const safeRoomKey = toRealtimeKey(roomId);
        const roomTypingRef = ref(realtimeDb, `typing/${safeRoomKey}`);
        activeTypingUnsubscribe = onValue(roomTypingRef, snapshot => {
            if (currentChatRoom !== roomId) return;
            typingUserIds = new Set();
            snapshot.forEach(userSnapshot => {
                if (userSnapshot.key !== uid && userSnapshot.val() === true) typingUserIds.add(userSnapshot.key);
            });
            renderChatPresence();
        }, error => {
            console.error('Schreibstatus konnte nicht geladen werden:', error);
        });
        currentTypingRef = ref(realtimeDb, `typing/${safeRoomKey}/${uid}`);
        onDisconnect(currentTypingRef).remove().catch(error => {
            console.error('Schreibstatus konnte nicht automatisch beendet werden:', error);
        });
    } catch (error) {
        console.error('Schreibstatus-Listener konnte nicht gestartet werden:', error);
    }
}

function updateTypingState() {
    if (!currentTypingRef) return;
    const hasText = Boolean(document.getElementById('chat-input')?.value.trim());
    clearTimeout(typingTimeout);
    if (!hasText) {
        remove(currentTypingRef).catch(error => console.error('Schreibstatus konnte nicht beendet werden:', error));
        return;
    }
    set(currentTypingRef, true).catch(error => console.error('Schreibstatus konnte nicht gespeichert werden:', error));
    typingTimeout = setTimeout(() => {
        if (currentTypingRef) {
            remove(currentTypingRef).catch(error => console.error('Schreibstatus konnte nicht beendet werden:', error));
        }
    }, 3000);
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
    if (confirm("Möchtest du diese Einladung und den Termin im Google Kalender wirklich löschen?")) {
        try {
            const calendarResult = await deleteInvitationFromGoogleCalendar(invitationId);
            await deleteDoc(doc(db, "invitations", invitationId));
            window.closeModal();
            if (calendarResult?.queued) showRsvpToast('Löschung ist vorgemerkt und wird bei Netzwerkverbindung an Google Kalender gesendet.', 'info');
        } catch (err) {
            alert('Einladung konnte nicht vollständig gelöscht werden: ' + err.message);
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

function renderModalResponses(responsesSnap, contentBox) {
    if (!contentBox) return;
    const yesList = [];
    const noList = [];
    let myCurrentStatus = null;
    const myUid = auth.currentUser?.uid;
    const myEmail = (auth.currentUser?.email || '').toLowerCase();

    responsesSnap.forEach(docSnap => {
        const data = docSnap.data() || {};
        const responseEmail = typeof data.userEmail === 'string' ? data.userEmail.toLowerCase() : '';
        const matchedUser = usersList.find(u => u.id === docSnap.id || u.id === data.userId || (responseEmail && u.email?.toLowerCase() === responseEmail));
        const displayName = matchedUser?.name || data.userName || data.userEmail || 'Unbekannt';
        if (data.status === 'yes') yesList.push(displayName);
        else if (data.status === 'no') noList.push(displayName);

        if ((myUid && (docSnap.id === myUid || data.userId === myUid)) || (myEmail && responseEmail === myEmail)) {
            myCurrentStatus = data.status;
        }
    });

    const yesBtn = contentBox.querySelector('#rsvp-yes-btn');
    const noBtn = contentBox.querySelector('#rsvp-no-btn');
    yesBtn?.classList.toggle('selected', myCurrentStatus === 'yes');
    noBtn?.classList.toggle('selected', myCurrentStatus === 'no');

    const attendeesContainer = contentBox.querySelector('#inv-attendees-dynamic');
    if (!attendeesContainer) return;

    if (!yesList.length && !noList.length) {
        attendeesContainer.innerHTML = `
            <div class="inv-attendees-title">Teilnehmer-Status</div>
            <span class="inv-attendees-empty">Noch keine Rückmeldungen vorhanden.</span>
        `;
        return;
    }

    attendeesContainer.innerHTML = `
        <div class="inv-attendees-title">Teilnehmer-Status</div>
        <div class="inv-attendees-row">
            <span class="inv-attendee-dot" style="background: var(--success);"></span>
            <span class="inv-attendees-names"><strong>Zusagen:</strong> ${yesList.length ? yesList.map(escapeHtml).join(', ') : '–'}</span>
            <span class="inv-attendees-count">${yesList.length}</span>
        </div>
        <div class="inv-attendees-row">
            <span class="inv-attendee-dot" style="background: var(--danger);"></span>
            <span class="inv-attendees-names"><strong>Absagen:</strong> ${noList.length ? noList.map(escapeHtml).join(', ') : '–'}</span>
            <span class="inv-attendees-count">${noList.length}</span>
        </div>
    `;
}

window.openInvitationModal = async (invId) => {
    const inv = invitationsCache[invId];
    if (!inv) return;

    if (activeModalResponsesUnsubscribe) {
        activeModalResponsesUnsubscribe();
        activeModalResponsesUnsubscribe = null;
    }

    const modal = document.getElementById('invitation-modal');
    const contentBox = document.getElementById('modal-content-box');
    const isAdmin = currentUserData && currentUserData.role === 'admin';
    const isRecipient = canUserRespondToInvitation(inv, auth.currentUser);
    if (!isAdmin && !isRecipient) return;

    contentBox.innerHTML = `
    <div class="inv-modal-header">
        <div>
            <div class="inv-modal-title">Einladung</div>
            <div class="inv-modal-subtitle">${isAdmin ? `Erstellt von ${escapeHtml(inv.createdBy || 'Unbekannt')}` : 'HüttenPortal-Einladung'}</div>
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
                <div class="inv-info-value">${escapeHtml(inv.datetime || 'Nicht angegeben')}${inv.endTime ? `–${escapeHtml(inv.endTime)}` : ''}</div>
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
        ${inv.location ? `<div class="inv-info-row">
            <div class="inv-info-icon">
                <svg class="icon" viewBox="0 0 24 24"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>
            </div>
            <div><div class="inv-info-label">Ort</div><div class="inv-info-value">${escapeHtml(inv.location)}</div></div>
        </div>` : ''}
        ${isAdmin ? `<div class="inv-info-row">
            <div class="inv-info-icon">
                <svg class="icon" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            </div>
            <div>
                <div class="inv-info-label">Empfänger</div>
                <div class="inv-info-value">${escapeHtml(getInvitationRecipientLabels(inv).join(', ') || 'Keine')}</div>
            </div>
        </div>` : ''}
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
            <button class="inv-rsvp-btn inv-rsvp-yes" id="rsvp-yes-btn">
                <svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
                Ich komme
            </button>
            <button class="inv-rsvp-btn inv-rsvp-no" id="rsvp-no-btn">
                <svg class="icon icon-sm" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                Ich kann nicht
            </button>
        </div>
    </div>

    <div id="inv-attendees-dynamic" class="inv-attendees">
        <div class="inv-attendees-title">Teilnehmer-Status</div>
        <span class="inv-attendees-empty">Lade Teilnehmerstatus …</span>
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

    activeModalResponsesUnsubscribe = onSnapshot(
        collection(db, `invitations/${invId}/responses`),
        (responsesSnap) => renderModalResponses(responsesSnap, contentBox),
        (err) => {
            const attendeesContainer = contentBox.querySelector('#inv-attendees-dynamic');
            if (attendeesContainer) {
                attendeesContainer.innerHTML = `
                    <div class="inv-attendees-title">Teilnehmer-Status</div>
                    <span class="inv-attendees-empty">Teilnehmerstatus konnte nicht geladen werden. Bitte später erneut versuchen.</span>
                `;
            }
            if (err?.code === 'permission-denied') {
                showRsvpToast('Keine Berechtigung zum Lesen der Teilnehmerliste.', 'error');
            } else {
                console.error('Fehler beim Live-Laden der Rückmeldungen:', err);
            }
        }
    );
};


window.submitRSVP = async (invId, status) => {
    await saveRSVPResponse(invId, status);
};

window.closeModal = () => {
    if (activeModalResponsesUnsubscribe) {
        activeModalResponsesUnsubscribe();
        activeModalResponsesUnsubscribe = null;
    }
    document.getElementById('invitation-modal').classList.add('hidden');
};

window.startEditingInvitation = async (invId) => {
    if (currentUserData?.role !== 'admin') return;
    const inv = invitationsCache[invId];
    if (!inv) return;
    window.closeModal();
    const inviteEditor = document.querySelector('.invite-editor-disclosure');
    if (inviteEditor) inviteEditor.open = true;
    await initFlatpickr();

    const pickerEl = document.getElementById('datetime-picker');
    if (pickerEl._flatpickr) {
        pickerEl._flatpickr.setDate(inv.datetime, true);
    } else {
        pickerEl.value = inv.datetime || '';
    }

    document.getElementById('email-subject-input').value = inv.subject || '';
    document.getElementById('email-message-input').value = inv.details || '';
    document.getElementById('invitation-end-time-picker').value = inv.endTime || '';
    document.getElementById('invitation-location-input').value = inv.location || '';

    selectedUserEmails.clear();
    const recipientIds = Array.isArray(inv.recipientIds) ? inv.recipientIds : [];
    const legacyRecipients = Array.isArray(inv.recipients) ? inv.recipients : [];
    usersList.forEach(user => {
        if (recipientIds.includes(user.id) || legacyRecipients.some(recipient =>
            String(recipient).trim().toLowerCase() === String(user.email || '').trim().toLowerCase()
        )) {
            if (user.email) selectedUserEmails.add(user.email);
        }
    });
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
const tabGalleryContent = document.getElementById('tab-gallery-content');
const tabLeaderboardContent = document.getElementById('tab-leaderboard-content');
const tabMembersContent = document.getElementById('tab-members-content');
const tabChatContent = document.getElementById('tab-chat-content');
const tabProfileContent = document.getElementById('tab-profile-content');
const tabEventRequestsContent = document.getElementById('tab-event-requests-content');
const tabHelpContent = document.getElementById('tab-help-content');
const menuEventRequestsBtn = document.getElementById('menu-event-requests-btn');
const refreshSupportTickets = initializeSupportTickets({ db, auth, getProfile: () => currentUserData });

const settingsPanels = [...document.querySelectorAll('[data-settings-panel]')];
const settingsOverview = document.getElementById('settings-overview');
const settingsDetail = document.getElementById('settings-detail');
const settingsDetailTitle = document.getElementById('settings-detail-title');
const settingsDetailDescription = document.getElementById('settings-detail-description');
const settingsBackButton = document.getElementById('settings-back-btn');
const settingsSearchInput = document.getElementById('settings-search-input');
const settingsMenuList = document.querySelector('.settings-menu-list');
const settingsSearchItems = [...document.querySelectorAll('[data-settings-open]')];
const settingsSearchStatus = document.getElementById('settings-search-status');
const settingsAdminMenuItem = settingsSearchItems.find(item => item.dataset.settingsOpen === 'admin');
const adminSettingsPanels = [...document.querySelectorAll('[data-admin-settings-panel]')];
const adminSettingsOverview = document.getElementById('admin-settings-overview');
const adminSettingsDetail = document.getElementById('admin-settings-detail');
const adminSettingsDetailTitle = document.getElementById('admin-settings-detail-title');
const adminSettingsDetailDescription = document.getElementById('admin-settings-detail-description');
const adminSettingsBackButton = document.getElementById('admin-settings-back-btn');
const adminSettingsSearchInput = document.getElementById('admin-settings-search-input');
const adminSettingsMenuList = document.getElementById('admin-settings-menu-list');
const adminSettingsSearchItems = [...document.querySelectorAll('[data-admin-settings-open]')];
const adminSettingsSearchStatus = document.getElementById('admin-settings-search-status');
let lastOpenedSettingsItem = null;
let lastOpenedAdminSettingsItem = null;

function normalizeSettingsSearchText(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/ß/g, 'ss').toLocaleLowerCase('de').replace(/[^a-z0-9]+/g, ' ').trim();
}

function openSettingsDetail(item, moveFocus = true) {
    const panel = settingsPanels.find(candidate => candidate.dataset.settingsPanel === item.dataset.settingsOpen);
    if (!panel) return;

    lastOpenedSettingsItem = item;
    settingsSearchItems.forEach(menuItem => menuItem.setAttribute('aria-expanded', String(menuItem === item)));
    settingsPanels.forEach(candidate => candidate.classList.toggle('hidden', candidate !== panel));
    settingsDetailTitle.textContent = item.dataset.settingsTitle;
    settingsDetailDescription.textContent = item.dataset.settingsDescription;
    settingsOverview.classList.add('hidden');
    settingsDetail.classList.remove('hidden');
    if (moveFocus) settingsBackButton.focus();
}

function closeSettingsDetail(moveFocus = false) {
    setProfileAvatarSubmenuOpen(false, false);
    settingsDetail.classList.add('hidden');
    settingsOverview.classList.remove('hidden');
    settingsPanels.forEach(panel => panel.classList.add('hidden'));
    settingsSearchItems.forEach(item => item.setAttribute('aria-expanded', 'false'));
    if (moveFocus) (lastOpenedSettingsItem || settingsSearchInput).focus();
}

settingsSearchItems.forEach(item => item.addEventListener('click', () => openSettingsDetail(item)));
settingsBackButton?.addEventListener('click', () => closeSettingsDetail(true));
settingsSearchInput?.addEventListener('input', () => {
    const terms = normalizeSettingsSearchText(settingsSearchInput.value).trim().split(/\s+/).filter(Boolean);
    let visibleCount = 0;

    settingsSearchItems.forEach(item => {
        const panel = settingsPanels.find(candidate => candidate.dataset.settingsPanel === item.dataset.settingsOpen);
        const placeholders = [...(panel?.querySelectorAll('input[placeholder], textarea[placeholder]') || [])]
            .map(field => field.getAttribute('placeholder'))
            .join(' ');
        const searchableText = normalizeSettingsSearchText(`${item.textContent} ${item.dataset.settingsDescription} ${panel?.textContent} ${placeholders}`);
        const compactSearchText = searchableText.replace(/\s+/g, '');
        const hasAccess = item.dataset.settingsOpen !== 'admin' || currentUserData?.role === 'admin';
        const matches = hasAccess && terms.every(term => searchableText.includes(term) || compactSearchText.includes(term));
        item.classList.toggle('hidden', !matches);
        if (matches) visibleCount += 1;
    });

    settingsMenuList?.classList.toggle('hidden', terms.length > 0 && visibleCount === 0);
    if (settingsSearchStatus) {
        settingsSearchStatus.classList.toggle('hidden', terms.length === 0 || visibleCount > 0);
        settingsSearchStatus.textContent = terms.length > 0 && visibleCount === 0
            ? 'Keine passenden Einstellungen gefunden.'
            : '';
    }
});

function openAdminSettingsDetail(item, moveFocus = true) {
    const panel = adminSettingsPanels.find(candidate => candidate.dataset.adminSettingsPanel === item.dataset.adminSettingsOpen);
    if (!panel) return;

    lastOpenedAdminSettingsItem = item;
    adminSettingsSearchItems.forEach(menuItem => menuItem.setAttribute('aria-expanded', String(menuItem === item)));
    adminSettingsPanels.forEach(candidate => candidate.classList.toggle('hidden', candidate !== panel));
    adminSettingsDetailTitle.textContent = item.dataset.adminSettingsTitle;
    adminSettingsDetailDescription.textContent = item.dataset.adminSettingsDescription;
    adminSettingsOverview.classList.add('hidden');
    adminSettingsDetail.classList.remove('hidden');
    if (moveFocus) adminSettingsBackButton.focus();
}

function closeAdminSettingsDetail(moveFocus = false) {
    adminSettingsDetail?.classList.add('hidden');
    adminSettingsOverview?.classList.remove('hidden');
    adminSettingsPanels.forEach(panel => panel.classList.add('hidden'));
    adminSettingsSearchItems.forEach(item => item.setAttribute('aria-expanded', 'false'));
    if (moveFocus) (lastOpenedAdminSettingsItem || adminSettingsSearchInput)?.focus();
}

adminSettingsSearchItems.forEach(item => item.addEventListener('click', () => openAdminSettingsDetail(item)));
adminSettingsBackButton?.addEventListener('click', () => closeAdminSettingsDetail(true));
adminSettingsSearchInput?.addEventListener('input', () => {
    const terms = normalizeSettingsSearchText(adminSettingsSearchInput.value).split(/\s+/).filter(Boolean);
    let visibleCount = 0;

    adminSettingsSearchItems.forEach(item => {
        const panel = adminSettingsPanels.find(candidate => candidate.dataset.adminSettingsPanel === item.dataset.adminSettingsOpen);
        const placeholders = [...(panel?.querySelectorAll('input[placeholder], textarea[placeholder]') || [])]
            .map(field => field.getAttribute('placeholder'))
            .join(' ');
        const searchableText = normalizeSettingsSearchText(`${item.textContent} ${item.dataset.adminSettingsDescription} ${panel?.textContent} ${placeholders}`);
        const compactSearchText = searchableText.replace(/\s+/g, '');
        const matches = terms.every(term => searchableText.includes(term) || compactSearchText.includes(term));
        item.classList.toggle('hidden', !matches);
        if (matches) visibleCount += 1;
    });

    adminSettingsMenuList?.classList.toggle('hidden', terms.length > 0 && visibleCount === 0);
    if (adminSettingsSearchStatus) {
        adminSettingsSearchStatus.classList.toggle('hidden', terms.length === 0 || visibleCount > 0);
        adminSettingsSearchStatus.textContent = terms.length > 0 && visibleCount === 0
            ? 'Keine passenden Verwaltungsbereiche gefunden.'
            : '';
    }
});

function switchTab(activeBtn, activeContent) {
    document.querySelectorAll('[data-menu-tab]').forEach(button => button.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(button => button.classList.remove('active'));
    [tabHomeContent, tabInviteContent, tabBlogContent, tabGalleryContent, tabLeaderboardContent, tabMembersContent, tabChatContent, tabProfileContent, tabEventRequestsContent, tabHelpContent].forEach(c => c && c.classList.add('hidden'));
    if (activeBtn) activeBtn.classList.add('active');
    if (activeContent) {
        activeContent.classList.remove('hidden', 'app-tab-entering');
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            activeContent.classList.add('app-tab-entering');
            requestAnimationFrame(() => requestAnimationFrame(() => activeContent.classList.remove('app-tab-entering')));
        }
    }
    if (activeContent === tabInviteContent && map) {
        setTimeout(() => map.invalidateSize(), 200);
    }
}

navInviteBtn?.addEventListener('click', () => { void openTab('invite'); });
navBlogBtn?.addEventListener('click', () => { void openTab('blog'); });
navLeaderboardBtn?.addEventListener('click', () => { void openTab('leaderboard'); });
navChatBtn?.addEventListener('click', () => { void openTab('chat'); });
navProfileBtn?.addEventListener('click', () => { void openTab('profile'); });

const appMenu = document.getElementById('app-menu');
const menuScrim = document.getElementById('menu-scrim');
const appBarTitle = document.getElementById('app-bar-title');
const openAppMenuBtn = document.getElementById('open-app-menu-btn');
const settingsRecoveryBtn = document.getElementById('open-settings-recovery-btn');
const closeAppMenuBtn = document.getElementById('close-app-menu-btn');
const themeToggleBtn = document.getElementById('theme-toggle-btn');
const themeToggleState = document.getElementById('theme-toggle-state');
const designSelect = document.getElementById('design-select');
const designSaveStatus = document.getElementById('design-save-status');
const brandDesignOptions = document.getElementById('brand-design-options');
const brandDesignStatus = document.getElementById('brand-design-status');
const bottomNavigationCheckbox = document.getElementById('bottom-navigation-enabled');
const bottomNavigationStatus = document.getElementById('bottom-navigation-status');
const bottomNavigationItemsStatus = document.getElementById('bottom-navigation-items-status');
const bottomNavigationItemCheckboxes = document.querySelectorAll('[data-bottom-navigation-item]');
const sidebarNavigationItemCheckboxes = document.querySelectorAll('[data-sidebar-navigation-item]');
const navigationPlacementCheckboxes = [...bottomNavigationItemCheckboxes, ...sidebarNavigationItemCheckboxes];
const bottomNavigationCapacityInput = document.getElementById('bottom-navigation-capacity');
const bottomNavigationCapacityValue = document.getElementById('bottom-navigation-capacity-value');
const bottomNavigationOrder = document.getElementById('bottom-navigation-order');
const bottomNav = document.getElementById('bottom-nav');
const bottomNavMoreButton = document.getElementById('bottom-nav-more-button');
const bottomNavMoreMenu = document.getElementById('bottom-nav-more-menu');
const assistantChatContextCheckbox = document.getElementById('assistant-chat-context-enabled');
const assistantChatContextStatus = document.getElementById('assistant-chat-context-status');
const assistantPortalContextCheckbox = document.getElementById('assistant-portal-context-enabled');
const assistantPortalContextStatus = document.getElementById('assistant-portal-context-status');

function applyNavigationMode(useBottomNavigation) {
    document.documentElement.dataset.navigation = useBottomNavigation ? 'bottom' : 'menu';
    if (bottomNavigationCheckbox) bottomNavigationCheckbox.checked = useBottomNavigation;
    applyBottomNavigationItems();
}

function getNavigationPreferences() {
    return normalizeNavigationPreferences(currentUserData, BOTTOM_NAV_ITEMS);
}

function setBottomNavMoreMenuOpen(isOpen, restoreFocus = false) {
    const shouldOpen = Boolean(isOpen && bottomNavMoreButton && !bottomNavMoreButton.classList.contains('hidden'));
    bottomNavMoreMenu?.classList.toggle('hidden', !shouldOpen);
    bottomNavMoreButton?.setAttribute('aria-expanded', String(shouldOpen));
    if (!shouldOpen && restoreFocus) bottomNavMoreButton?.focus();
}

function updateBottomNavMoreActiveState() {
    const activeOverflowItem = bottomNavMoreMenu?.querySelector('.bottom-nav-item.active:not(.hidden)');
    bottomNavMoreButton?.classList.toggle('active', Boolean(activeOverflowItem));
    bottomNavMoreButton?.setAttribute(
        'aria-label',
        activeOverflowItem
            ? `Weitere Bereiche öffnen. Aktiver Bereich: ${activeOverflowItem.getAttribute('aria-label') || 'ausgewählt'}`
            : 'Weitere Bereiche öffnen'
    );
}

function applyBottomNavigationItems() {
    const preferences = getNavigationPreferences();
    const isAdmin = currentUserData?.role === 'admin';
    const useBottomNavigation = Boolean(currentUserData?.bottomNavigation ?? DEFAULT_BOTTOM_NAVIGATION);
    const navigationLayout = getBottomNavigationLayout(preferences, BOTTOM_NAV_ITEMS, isAdmin);
    const directItems = new Set(navigationLayout.directItems);
    const overflowItems = new Set(navigationLayout.overflowItems);
    const sidebarItems = new Set(preferences.sidebarNavigationItems);
    const hasCurrentPreferences = Number(currentUserData?.navigationPreferencesVersion) >= 2;

    const bottomNavigationElements = new Map(
        [...document.querySelectorAll('[data-bottom-nav-item]')]
            .map(item => [item.dataset.bottomNavItem, item])
    );
    bottomNavigationElements.forEach(item => {
        const itemId = item.dataset.bottomNavItem;
        const isDirect = useBottomNavigation && directItems.has(itemId);
        const isOverflow = useBottomNavigation && overflowItems.has(itemId);
        if (!isOverflow && bottomNav) bottomNav.insertBefore(item, bottomNavMoreButton);
        item.classList.toggle('hidden', !isDirect && !isOverflow);
    });
    placeNavigationItemsInOrder(
        bottomNav,
        navigationLayout.directItems.map(itemId => bottomNavigationElements.get(itemId)),
        bottomNavMoreButton
    );
    placeNavigationItemsInOrder(
        bottomNavMoreMenu,
        navigationLayout.overflowItems.map(itemId => bottomNavigationElements.get(itemId))
    );

    const moreIsVisible = useBottomNavigation && navigationLayout.showMore;
    bottomNavMoreButton?.classList.toggle('hidden', !moreIsVisible);
    if (!moreIsVisible) setBottomNavMoreMenuOpen(false);
    bottomNav?.classList.toggle('hidden', useBottomNavigation && !directItems.size && !overflowItems.size);

    if (bottomNavigationCapacityInput) {
        bottomNavigationCapacityInput.value = String(preferences.bottomNavigationCapacity);
    }
    updateBottomNavigationCapacityValue();

    document.querySelectorAll('#app-menu [data-menu-tab], #app-menu [data-menu-navigation-item]').forEach(item => {
        const itemId = item.dataset.menuNavigationItem || item.dataset.menuTab?.toLowerCase();
        const itemConfig = BOTTOM_NAV_ITEMS.find(option => option.id === itemId);
        const isAvailable = !itemConfig?.adminOnly || isAdmin;
        const isOnSidebar = sidebarItems.has(itemId) || (!hasCurrentPreferences && !useBottomNavigation);
        item.classList.toggle('hidden', !isAvailable || !isOnSidebar);
    });
    const settingsReachable = sidebarItems.has('profile') ||
        (useBottomNavigation && (directItems.has('profile') || overflowItems.has('profile')));
    settingsRecoveryBtn?.classList.toggle('hidden', settingsReachable || !currentUserData);

    document.querySelectorAll('[data-bottom-navigation-option], [data-sidebar-navigation-option]').forEach(option => {
        const itemId = option.dataset.bottomNavigationOption;
        const navigationItemId = itemId || option.dataset.sidebarNavigationOption;
        const itemConfig = BOTTOM_NAV_ITEMS.find(item => item.id === navigationItemId);
        const input = option.querySelector('input');
        option.classList.toggle('hidden', Boolean(itemConfig?.adminOnly && !isAdmin));
        if (input) {
            input.checked = option.hasAttribute('data-bottom-navigation-option')
                ? preferences.bottomNavigationItems.includes(navigationItemId)
                : preferences.sidebarNavigationItems.includes(navigationItemId);
        }
    });

    renderBottomNavigationOrder();
    updateBottomNavMoreActiveState();
}

function renderBottomNavigationOrder() {
    if (!bottomNavigationOrder) return;
    const selectedItems = getNavigationPreferences().bottomNavigationItems.filter(itemId =>
        [...bottomNavigationItemCheckboxes].some(checkbox =>
            checkbox.dataset.bottomNavigationItem === itemId && checkbox.checked
        )
    );

    if (!selectedItems.length) {
        const emptyState = document.createElement('li');
        emptyState.className = 'navigation-order-empty';
        emptyState.textContent = 'Keine Bereiche für die untere Leiste ausgewählt.';
        bottomNavigationOrder.replaceChildren(emptyState);
        return;
    }

    bottomNavigationOrder.replaceChildren(...selectedItems.map((itemId, index) => {
        const checkbox = [...bottomNavigationItemCheckboxes].find(input => input.dataset.bottomNavigationItem === itemId);
        const label = checkbox?.closest('label')?.querySelector('span')?.textContent.trim() || itemId;
        const row = document.createElement('li');
        row.className = 'navigation-order-item';

        const title = document.createElement('span');
        title.textContent = label;
        row.append(title);

        const controls = document.createElement('span');
        controls.className = 'navigation-order-controls';
        [['up', '↑', 'nach oben verschieben', index === 0], ['down', '↓', 'nach unten verschieben', index === selectedItems.length - 1]]
            .forEach(([direction, glyph, action, disabled]) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'navigation-order-button';
                button.dataset.navigationOrderItem = itemId;
                button.dataset.navigationOrderMove = direction;
                button.setAttribute('aria-label', `${label} ${action}`);
                button.disabled = disabled;
                button.textContent = glyph;
                controls.append(button);
            });
        row.append(controls);
        return row;
    }));
}

function updateBottomNavigationCapacityValue() {
    if (!bottomNavigationCapacityInput || !bottomNavigationCapacityValue) return;
    const capacity = normalizeNavigationCapacity(bottomNavigationCapacityInput.value);
    bottomNavigationCapacityValue.textContent = `${capacity} ${capacity === 1 ? 'Bereich' : 'Bereiche'}`;
}

function handleNavigationPlacementChange(input) {
    const itemId = input.dataset.bottomNavigationItem || input.dataset.sidebarNavigationItem;
    renderBottomNavigationOrder();
    if (bottomNavigationItemsStatus && itemId) {
        const itemConfig = BOTTOM_NAV_ITEMS.find(item => item.id === itemId);
        const otherInput = [...navigationPlacementCheckboxes].find(checkbox =>
            checkbox !== input &&
            (checkbox.dataset.bottomNavigationItem || checkbox.dataset.sidebarNavigationItem) === itemId
        );
        if (!input.checked && !otherInput?.checked) {
            const label = input.closest('label')?.querySelector('span')?.textContent.trim() || itemConfig?.id || itemId;
            bottomNavigationItemsStatus.textContent = `${label} wird in keiner Navigation angezeigt.`;
        }
    }
    void saveBottomNavigationItems();
}

bottomNavigationOrder?.addEventListener('click', event => {
    const button = event.target instanceof Element
        ? event.target.closest('[data-navigation-order-move]')
        : null;
    if (!button) return;
    const nextOrder = moveNavigationItem(
        getNavigationPreferences().bottomNavigationItems,
        button.dataset.navigationOrderItem,
        button.dataset.navigationOrderMove
    );
    void saveBottomNavigationItems(nextOrder);
});

document.getElementById('bottom-nav')?.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    event.currentTarget.scrollBy({
        left: event.key === 'ArrowRight' ? 180 : -180,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    });
});

bottomNavMoreButton?.addEventListener('click', () => {
    setBottomNavMoreMenuOpen(bottomNavMoreMenu?.classList.contains('hidden'));
});

bottomNavMoreMenu?.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('[data-bottom-nav-item]')) {
        setBottomNavMoreMenuOpen(false);
    }
});

document.addEventListener('pointerdown', event => {
    if (bottomNavMoreMenu?.classList.contains('hidden')) return;
    const eventPath = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (eventPath.includes(bottomNavMoreButton) || eventPath.includes(bottomNavMoreMenu) ||
        bottomNavMoreButton?.contains(event.target) || bottomNavMoreMenu?.contains(event.target)) return;
    setBottomNavMoreMenuOpen(false);
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && bottomNavMoreMenu && !bottomNavMoreMenu.classList.contains('hidden')) {
        setBottomNavMoreMenuOpen(false, true);
    }
});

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
        updateState({ profile: currentUserData });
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

async function saveBottomNavigationItems(requestedBottomOrder = null) {
    if (!auth.currentUser || !currentUserData) {
        applyBottomNavigationItems();
        if (bottomNavigationItemsStatus) bottomNavigationItemsStatus.innerText = 'Bitte erneut anmelden, um die Navigation zu speichern.';
        return;
    }

    const isAdmin = currentUserData.role === 'admin';
    const previousPreferences = getNavigationPreferences();
    const availableItems = BOTTOM_NAV_ITEMS.filter(item => !item.adminOnly || isAdmin);
    const checkedBottomItems = new Set([...bottomNavigationItemCheckboxes]
        .filter(checkbox => checkbox.checked)
        .map(checkbox => checkbox.dataset.bottomNavigationItem));
    let selectedItems = Array.isArray(requestedBottomOrder)
        ? requestedBottomOrder.filter(item => checkedBottomItems.has(item))
        : previousPreferences.bottomNavigationItems.filter(item => checkedBottomItems.has(item));
    for (const checkbox of bottomNavigationItemCheckboxes) {
        const itemId = checkbox.dataset.bottomNavigationItem;
        if (checkbox.checked && !selectedItems.includes(itemId)) selectedItems.push(itemId);
    }
    let sidebarItems = [...sidebarNavigationItemCheckboxes]
        .filter(checkbox => checkbox.checked)
        .map(checkbox => checkbox.dataset.sidebarNavigationItem);

    if (!isAdmin) {
        const hiddenAdminItems = BOTTOM_NAV_ITEMS.filter(item => item.adminOnly).map(item => item.id);
        selectedItems.push(...previousPreferences.bottomNavigationItems.filter(item => hiddenAdminItems.includes(item)));
        sidebarItems.push(...previousPreferences.sidebarNavigationItems.filter(item => hiddenAdminItems.includes(item)));
    }

    const preferences = normalizeNavigationPreferences({
        ...currentUserData,
        bottomNavigationItems: [...new Set(selectedItems)],
        sidebarNavigationItems: [...new Set(sidebarItems)],
        bottomNavigationCapacity: bottomNavigationCapacityInput?.value ?? DEFAULT_BOTTOM_NAVIGATION_CAPACITY,
        navigationPreferencesVersion: 2
    }, BOTTOM_NAV_ITEMS);
    const settingsInputs = [...navigationPlacementCheckboxes];
    settingsInputs.push(...(bottomNavigationCapacityInput ? [bottomNavigationCapacityInput] : []));
    settingsInputs.push(...(bottomNavigationOrder?.querySelectorAll('button') || []));
    settingsInputs.forEach(input => {
        input.disabled = true;
    });
    try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), preferences);
        Object.assign(currentUserData, preferences);
        updateState({ profile: currentUserData });
        applyBottomNavigationItems();
        const hiddenCount = availableItems.filter(item =>
            !preferences.bottomNavigationItems.includes(item.id) &&
            !preferences.sidebarNavigationItems.includes(item.id)
        ).length;
        if (bottomNavigationItemsStatus) {
            bottomNavigationItemsStatus.innerText = hiddenCount
                ? `Navigationseinstellungen gespeichert. ${hiddenCount} ${hiddenCount === 1 ? 'Bereich ist' : 'Bereiche sind'} ausgeblendet.`
                : 'Navigationseinstellungen gespeichert.';
        }
    } catch (error) {
        applyBottomNavigationItems();
        if (bottomNavigationItemsStatus) bottomNavigationItemsStatus.innerText = 'Speichern fehlgeschlagen. Bitte erneut versuchen.';
        console.error('Auswahl der unteren Navigation konnte nicht gespeichert werden:', error);
    } finally {
        settingsInputs.forEach(input => { input.disabled = false; });
    }
}

function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    localStorage.setItem('huettenportal-theme', isDark ? 'dark' : 'light');
    applyDesignPaletteToRoot(document.documentElement, document.documentElement.dataset.design, isDark);
    themeToggleBtn?.setAttribute('aria-pressed', String(isDark));
    if (themeToggleState) themeToggleState.innerText = isDark ? 'Dunkel' : 'Hell';
}

function applyDesign(design) {
    const selectedDesign = applyDesignToRoot(
        document.documentElement,
        design,
        document.documentElement.dataset.theme === 'dark'
    );
    if (designSelect) designSelect.value = selectedDesign;
    updateDesignPicker();
    return selectedDesign;
}

let designPickerTrigger = null;
let designPickerDialog = null;
let designPickerGrid = null;
let designPickerSearch = null;
let designPickerFilters = null;
let designPickerResultCount = null;
let designPickerEmptyState = null;
let designPickerActiveFilter = 'all';

const DESIGN_PICKER_PREVIEW_TOKENS = Object.freeze({
    '--preview-background': '--background',
    '--preview-surface': '--surface',
    '--preview-primary': '--primary',
    '--preview-secondary': '--secondary',
    '--preview-accent': '--accent',
    '--preview-text': '--text',
    '--preview-text-muted': '--text-muted',
    '--preview-border': '--border'
});

function updateDesignPickerPreview(preview, design) {
    preview.dataset.designPreview = design;
    const palette = getDesignPreviewPalette(
        document.documentElement,
        design,
        document.documentElement.dataset.theme === 'dark'
    );
    Object.entries(DESIGN_PICKER_PREVIEW_TOKENS).forEach(([previewToken, designToken]) => {
        preview.style.setProperty(previewToken, palette[designToken]);
    });
}

function refreshDesignPickerPreviews() {
    designPickerGrid?.querySelectorAll('[data-design-preview]').forEach(preview => {
        updateDesignPickerPreview(preview, preview.dataset.designPreview);
    });
}

function updateDesignPicker() {
    if (!designSelect || !designPickerTrigger) return;
    const selectedOption = designSelect.selectedOptions[0];
    designPickerTrigger.querySelector('.design-picker-current-name').textContent = selectedOption?.textContent || 'Design auswählen';
    designPickerTrigger.disabled = designSelect.disabled;
    designPickerGrid?.querySelectorAll('[data-design-choice]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.designChoice === designSelect.value));
    });
}

function updateDesignPickerResults() {
    if (!designPickerGrid || !designPickerSearch) return;
    const query = designPickerSearch.value.trim().toLocaleLowerCase('de');
    let visibleCount = 0;

    designPickerGrid.querySelectorAll('.design-picker-group').forEach(group => {
        let groupCount = 0;
        group.querySelectorAll('.design-picker-choice').forEach(button => {
            const isVisible = (designPickerActiveFilter === 'all' || group.dataset.designGroup === designPickerActiveFilter) &&
                button.dataset.searchText.includes(query);
            button.hidden = !isVisible;
            if (isVisible) groupCount += 1;
        });
        group.hidden = groupCount === 0;
        const groupCountLabel = group.querySelector('.design-picker-group-count');
        if (groupCountLabel) groupCountLabel.textContent = `${groupCount} ${groupCount === 1 ? 'Design' : 'Designs'}`;
        group.open = query || designPickerActiveFilter !== 'all'
            ? groupCount > 0
            : Boolean(group.querySelector('[data-design-choice][aria-pressed="true"]'));
        visibleCount += groupCount;
    });

    if (designPickerResultCount) {
        designPickerResultCount.textContent = `${visibleCount} ${visibleCount === 1 ? 'Design' : 'Designs'}${query ? ' gefunden' : ' verfügbar'}`;
    }
    if (designPickerEmptyState) designPickerEmptyState.hidden = visibleCount > 0;
}

function initializeDesignPicker() {
    const settings = designSelect?.closest('.menu-design-setting');
    if (!settings || designPickerDialog) return;

    designPickerTrigger = document.createElement('button');
    designPickerTrigger.type = 'button';
    designPickerTrigger.className = 'design-picker-trigger';
    designPickerTrigger.setAttribute('aria-haspopup', 'dialog');
    designPickerTrigger.setAttribute('aria-label', 'App-Design auswählen');
    designPickerTrigger.innerHTML = '<span class="design-picker-trigger-mark" aria-hidden="true">Aa</span><span class="design-picker-current-name"></span><span class="design-picker-trigger-chevron" aria-hidden="true">⌄</span>';
    designSelect.classList.add('design-select-source');
    designSelect.setAttribute('aria-hidden', 'true');
    designSelect.tabIndex = -1;
    settings.insertBefore(designPickerTrigger, designSelect);

    designPickerDialog = document.createElement('dialog');
    designPickerDialog.className = 'design-picker-dialog';
    designPickerDialog.setAttribute('aria-labelledby', 'design-picker-title');
    designPickerDialog.innerHTML = `
        <div class="design-picker-card">
            <div class="design-picker-header">
                <div><span class="design-picker-eyebrow">HÜTTENPORTAL · ERSCHEINUNGSBILD</span><h2 id="design-picker-title">Dein Design</h2><p>Finde deinen Stil: von klassischen Designs über Farbwelten bis zu Layouts.</p></div>
                <button class="design-picker-close" type="button" aria-label="Designauswahl schließen" data-design-picker-close>×</button>
            </div>
            <div class="design-picker-toolbar">
                <label class="design-picker-search-label" for="design-picker-search">Design suchen</label>
                <input id="design-picker-search" class="design-picker-search" type="search" placeholder="Zum Beispiel: Wald, Frost oder Layout">
                <div class="design-picker-filters" role="group" aria-label="Designart filtern"></div>
                <p class="design-picker-result-count" role="status" aria-live="polite" aria-atomic="true"></p>
            </div>
            <div class="design-picker-grid" role="group" aria-label="Verfügbare App-Designs"></div>
            <p class="design-picker-empty" hidden>Keine passenden Designs gefunden. Ändere den Suchbegriff oder wähle eine andere Designart.</p>
            <button class="design-picker-done" type="button" data-design-picker-close>Fertig</button>
        </div>`;
    document.body.append(designPickerDialog);
    designPickerGrid = designPickerDialog.querySelector('.design-picker-grid');
    designPickerSearch = designPickerDialog.querySelector('#design-picker-search');
    designPickerFilters = designPickerDialog.querySelector('.design-picker-filters');
    designPickerResultCount = designPickerDialog.querySelector('.design-picker-result-count');
    designPickerEmptyState = designPickerDialog.querySelector('.design-picker-empty');

    const options = Array.from(designSelect.options);
    const extraDesignsById = new Map(EXTRA_DESIGNS.map(design => [design.id, design]));
    const groups = new Map();
    const counts = { base: 0, color: 0, layout: 0, platform: 0 };
    const typeLabels = {
        base: 'Grunddesigns',
        color: 'Farbwelten',
        layout: 'Layoutdesigns',
        platform: 'Plattformstile'
    };

    options.forEach(option => {
        const preset = extraDesignsById.get(option.value);
        const type = preset
            ? (preset.layout ? 'layout' : 'color')
            : option.parentElement?.label === 'Plattformdesigns' ? 'platform' : 'base';
        const family = preset?.category || (type === 'platform' ? 'Plattformstile' : 'HüttenPortal');
        const groupKey = `${type}:${family}`;
        counts[type] += 1;

        let group = groups.get(groupKey);
        if (!group) {
            const section = document.createElement('details');
            section.className = 'design-picker-group';
            section.dataset.designGroup = type;
            const header = document.createElement('summary');
            header.className = 'design-picker-group-header';
            const heading = document.createElement('h3');
            heading.textContent = preset?.category || (type === 'platform' ? 'Plattformstile' : 'Klassische Designs');
            const typeLabel = document.createElement('span');
            typeLabel.className = 'design-picker-group-type';
            typeLabel.textContent = typeLabels[type];
            const count = document.createElement('span');
            count.className = 'design-picker-group-count';
            section.open = option.value === designSelect.value;
            const choices = document.createElement('div');
            choices.className = 'design-picker-group-choices';
            header.append(heading, typeLabel, count);
            section.append(header, choices);
            designPickerGrid.append(section);
            group = { section, choices, count };
            groups.set(groupKey, group);
        }
        if (option.value === designSelect.value) group.section.open = true;

        const choice = document.createElement('button');
        choice.type = 'button';
        choice.className = 'design-picker-choice';
        choice.dataset.designChoice = option.value;
        choice.dataset.searchText = `${option.textContent} ${family} ${typeLabels[type]}`.toLocaleLowerCase('de');
        choice.setAttribute('aria-pressed', String(option.value === designSelect.value));
        const palette = document.createElement('span');
        palette.className = 'design-picker-choice-palette';
        palette.setAttribute('aria-hidden', 'true');
        updateDesignPickerPreview(palette, option.value);
        const previewSurface = document.createElement('span');
        previewSurface.className = 'design-picker-preview-surface';
        const previewCopy = document.createElement('span');
        previewCopy.className = 'design-picker-preview-copy';
        previewCopy.innerHTML = '<i></i><i></i>';
        const previewAction = document.createElement('i');
        previewAction.className = 'design-picker-preview-action';
        previewSurface.append(previewCopy, previewAction);
        const previewAccent = document.createElement('i');
        previewAccent.className = 'design-picker-preview-accent';
        palette.append(previewSurface, previewAccent);
        const title = document.createElement('strong');
        title.textContent = option.textContent;
        const category = document.createElement('span');
        category.className = 'design-picker-choice-category';
        category.textContent = typeLabels[type];
        choice.append(palette, title, category);
        group.choices.append(choice);
    });

    const filterOptions = [
        { id: 'all', label: 'Alle', count: options.length },
        { id: 'base', label: 'Grunddesigns', count: counts.base },
        { id: 'color', label: 'Farbwelten', count: counts.color },
        { id: 'layout', label: 'Layouts', count: counts.layout },
        { id: 'platform', label: 'Plattformen', count: counts.platform }
    ];
    filterOptions.forEach(({ id, label, count }) => {
        const filter = document.createElement('button');
        filter.type = 'button';
        filter.className = 'design-picker-filter';
        filter.dataset.designFilter = id;
        filter.setAttribute('aria-pressed', String(id === 'all'));
        const filterLabel = document.createElement('span');
        filterLabel.textContent = label;
        const filterCount = document.createElement('span');
        filterCount.className = 'design-picker-filter-count';
        filterCount.textContent = String(count);
        filter.append(filterLabel, filterCount);
        designPickerFilters.append(filter);
    });

    designPickerTrigger.addEventListener('click', () => {
        refreshDesignPickerPreviews();
        designPickerSearch.value = '';
        designPickerActiveFilter = 'all';
        designPickerFilters.querySelectorAll('[data-design-filter]').forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.designFilter === 'all'));
        });
        updateDesignPickerResults();
        designPickerDialog.showModal();
        designPickerSearch.focus();
    });
    designPickerSearch.addEventListener('input', updateDesignPickerResults);
    designPickerFilters.addEventListener('click', event => {
        const filter = event.target.closest('[data-design-filter]');
        if (!filter) return;
        designPickerActiveFilter = filter.dataset.designFilter;
        designPickerFilters.querySelectorAll('[data-design-filter]').forEach(button => {
            button.setAttribute('aria-pressed', String(button === filter));
        });
        updateDesignPickerResults();
    });
    designPickerGrid.addEventListener('click', event => {
        const choice = event.target.closest('[data-design-choice]');
        if (!choice || designSelect.disabled) return;
        designSelect.value = choice.dataset.designChoice;
        updateDesignPicker();
        designPickerDialog.close();
        designSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    designPickerDialog.querySelectorAll('[data-design-picker-close]').forEach(button => {
        button.addEventListener('click', () => designPickerDialog.close());
    });
    designPickerDialog.addEventListener('click', event => {
        if (event.target === designPickerDialog) designPickerDialog.close();
    });
    designPickerDialog.addEventListener('close', () => designPickerTrigger.focus());
    updateDesignPickerResults();
    updateDesignPicker();
}

function renderBrandDesignOptions(selectedDesign = DEFAULT_BRAND_DESIGN, selectedAchievementId = '') {
    if (!brandDesignOptions) return;
    brandDesignOptions.replaceChildren();
    const selected = normalizeBrandDesign(selectedDesign);

    BRAND_DESIGNS.forEach(design => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'brand-design-choice';
        button.dataset.logoDesign = design.id;
        button.setAttribute('aria-pressed', String(!selectedAchievementId && design.id === selected));
        button.setAttribute('aria-label', `${design.name}: ${design.description}`);

        const image = document.createElement('img');
        image.src = design.src;
        image.alt = '';
        image.setAttribute('aria-hidden', 'true');

        const title = document.createElement('strong');
        title.textContent = design.name;
        const description = document.createElement('span');
        description.textContent = design.description;
        button.append(image, title, description);
        brandDesignOptions.append(button);
    });

    getEarnedAchievementArtwork('appIcon').forEach(({ id, asset }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'brand-design-choice brand-design-achievement-choice';
        button.dataset.logoAchievementId = id;
        button.setAttribute('aria-pressed', String(id === selectedAchievementId));
        button.setAttribute('aria-label', `${asset.title}: freigeschaltetes Hüttenzeichen`);

        const image = document.createElement('img');
        image.src = achievementArtDataUri(asset);
        image.alt = '';
        image.setAttribute('aria-hidden', 'true');

        const title = document.createElement('strong');
        title.textContent = asset.title;
        const description = document.createElement('span');
        description.textContent = 'Freigeschaltetes Hüttenzeichen';
        button.append(image, title, description);
        brandDesignOptions.append(button);
    });
}

function applyBrandDesign(logoDesign, achievementId = '') {
    const selected = normalizeBrandDesign(logoDesign);
    const rewardAsset = getAchievementRewardAsset(achievementId, 'appIcon');
    const selectedAchievementId = rewardAsset ? achievementId : '';
    const design = rewardAsset
        ? { id: `achievement-${achievementId}`, src: achievementArtDataUri(rewardAsset) }
        : BRAND_DESIGNS.find(option => option.id === selected);
    document.documentElement.dataset.logoDesign = selected;
    document.documentElement.dataset.logoAchievement = selectedAchievementId;
    document.querySelectorAll('.loading-brand, .loading-landscape-brand, .app-menu-brand, #app-brand-mark').forEach(image => {
        image.src = design.src;
    });
    setBrandFavicon(document, design);
    brandDesignOptions?.querySelectorAll('[data-logo-design], [data-logo-achievement-id]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.logoAchievementId
            ? button.dataset.logoAchievementId === selectedAchievementId
            : !selectedAchievementId && button.dataset.logoDesign === selected));
    });
    return selected;
}

async function saveBrandDesignPreference(logoDesign, achievementId = '') {
    const selected = applyBrandDesign(logoDesign, achievementId);
    const selectedAchievementId = getAchievementRewardAsset(achievementId, 'appIcon') ? achievementId : '';
    if (!auth.currentUser || !currentUserData) {
        applyBrandDesign(currentUserData?.logoDesign || DEFAULT_BRAND_DESIGN, currentUserData?.logoAchievementId || '');
        if (brandDesignStatus) brandDesignStatus.textContent = 'Bitte erneut anmelden, um das Hüttenmotiv zu speichern.';
        return;
    }

    const choices = brandDesignOptions?.querySelectorAll('button[data-logo-design], button[data-logo-achievement-id]') || [];
    choices.forEach(button => { button.disabled = true; });
    try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), {
            logoDesign: selected,
            logoAchievementId: selectedAchievementId || null
        });
        currentUserData.logoDesign = selected;
        currentUserData.logoAchievementId = selectedAchievementId || null;
        updateState({ profile: currentUserData });
        if (brandDesignStatus) brandDesignStatus.textContent = selectedAchievementId
            ? 'Freigeschaltetes Hüttenzeichen gespeichert.'
            : 'Hüttenmotiv gespeichert.';
        if (!selectedAchievementId) {
            try {
                const appIconUpdated = await syncNativeAppIcon(selected);
                if (appIconUpdated && brandDesignStatus) brandDesignStatus.textContent = 'Hüttenmotiv und App-Symbol aktualisiert.';
            } catch (error) {
                if (brandDesignStatus) brandDesignStatus.textContent = 'Hüttenmotiv gespeichert; das App-Symbol konnte nicht geändert werden.';
                console.error('Android-App-Symbol konnte nicht aktualisiert werden:', error);
            }
        }
    } catch (error) {
        applyBrandDesign(currentUserData.logoDesign || DEFAULT_BRAND_DESIGN, currentUserData.logoAchievementId || '');
        if (brandDesignStatus) brandDesignStatus.textContent = 'Speichern fehlgeschlagen. Bitte erneut versuchen.';
        console.error('Hüttenmotiv konnte nicht gespeichert werden:', error);
    } finally {
        choices.forEach(button => { button.disabled = false; });
    }
}

function updateAchievementArtOptions() {
    const avatarSelect = document.getElementById(profileAvatarFieldIds.achievementPartId);
    if (avatarSelect) {
        const selectedAvatarPart = profileAvatarEditorDirty
            ? avatarSelect.value
            : currentUserData?.avatarConfig?.achievementPartId || avatarSelect.value;
        const avatarOptions = getEarnedAchievementArtwork('avatarPart');
        avatarSelect.replaceChildren(
            new Option('Keins', ''),
            ...avatarOptions.map(({ id, asset }) => new Option(asset.title, id))
        );
        avatarSelect.value = avatarOptions.some(({ id }) => id === selectedAvatarPart) ? selectedAvatarPart : '';
    }

    renderProfileAvatarRewardGallery();
    const selectedDesign = currentUserData?.logoDesign || DEFAULT_BRAND_DESIGN;
    const selectedAchievementId = currentUserData?.logoAchievementId || '';
    renderBrandDesignOptions(selectedDesign, selectedAchievementId);
    applyBrandDesign(selectedDesign, selectedAchievementId);
    renderProfileAvatarEditorPreview();
}

function renderProfileAvatarRewardGallery() {
    const gallery = document.getElementById('profile-avatar-reward-gallery');
    if (!gallery) return;
    const userId = auth.currentUser?.uid;
    const earnedIds = new Set(userAchievementAwardsList
        .filter(award => award.userId === userId)
        .map(award => award.achievementId));
    const rewards = achievementDefinitionsList.filter(achievement =>
        isValidAchievementRewardAsset(achievement.rewardAsset) &&
        achievement.rewardAsset.type === 'avatarPart' &&
        (earnedIds.has(achievement.id) || achievement.active !== false));
    if (!rewards.length) {
        gallery.innerHTML = '<p class="profile-avatar-reward-empty">Noch keine Avatar-Teile aus Auszeichnungen verfügbar.</p>';
        return;
    }

    const avatarSelect = document.getElementById(profileAvatarFieldIds.achievementPartId);
    const selectedId = avatarSelect?.value || '';
    const clearChoice = document.createElement('button');
    clearChoice.type = 'button';
    clearChoice.className = 'avatar-reward-clear-choice';
    clearChoice.dataset.avatarRewardClear = 'true';
    clearChoice.setAttribute('aria-pressed', String(!selectedId));
    clearChoice.textContent = 'Keins tragen';
    gallery.replaceChildren(clearChoice);

    AVATAR_ART_CATEGORIES.forEach(category => {
        const categoryRewards = rewards.filter(achievement =>
            (achievement.rewardAsset.category || 'accessory') === category.id
        );
        if (!categoryRewards.length) return;

        const section = document.createElement('section');
        section.className = 'avatar-reward-category';
        const heading = document.createElement('h5');
        heading.textContent = category.label;
        const grid = document.createElement('div');
        grid.className = 'avatar-reward-grid';

        categoryRewards.forEach(achievement => {
            const asset = achievement.rewardAsset;
            const earned = earnedIds.has(achievement.id);
            const tile = document.createElement('article');
            tile.className = `avatar-reward-tile${earned ? '' : ' is-locked'}`;

            const choice = document.createElement('button');
            choice.type = 'button';
            choice.className = 'avatar-reward-choice';
            choice.dataset.avatarRewardId = achievement.id;
            choice.dataset.avatarRewardLocked = String(!earned);
            choice.setAttribute('aria-label', `${earned ? 'Freigeschaltet' : 'Gesperrt'}: ${asset.title}${earned ? ', als Avatar-Element auswählen' : ', Freischaltbedingung anzeigen'}`);
            if (earned) choice.setAttribute('aria-pressed', String(achievement.id === selectedId));
            else choice.setAttribute('aria-expanded', 'false');

            const preview = document.createElement('span');
            preview.className = 'avatar-reward-preview';
            const image = document.createElement('img');
            image.src = achievementArtDataUri(asset);
            image.alt = '';
            image.setAttribute('aria-hidden', 'true');
            image.draggable = false;
            preview.append(image);

            const copy = document.createElement('span');
            copy.className = 'avatar-reward-copy';
            const title = document.createElement('strong');
            title.textContent = asset.title;
            const achievementName = document.createElement('small');
            achievementName.textContent = achievement.name || 'Auszeichnung';
            const status = document.createElement('small');
            status.className = 'avatar-reward-status';
            status.textContent = earned ? 'Freigeschaltet' : 'Gesperrt · Details ansehen';
            copy.append(title, achievementName, status);
            choice.append(preview, copy);
            tile.append(choice);

            if (!earned) {
                const details = document.createElement('div');
                details.className = 'avatar-reward-unlock-details';
                details.hidden = true;
                const detailsTitle = document.createElement('strong');
                detailsTitle.textContent = 'So schaltest du es frei';
                const requirement = document.createElement('p');
                requirement.textContent = getAchievementUnlockInstruction(achievement);
                details.append(detailsTitle, requirement);
                if (achievement.description) {
                    const description = document.createElement('small');
                    description.textContent = achievement.description;
                    details.append(description);
                }
                const count = getAchievementProgressCount(userId, achievement);
                if (count !== null) {
                    const target = Number(achievement.targetCount) || 1;
                    const progress = document.createElement('progress');
                    progress.max = target;
                    progress.value = Math.min(count, target);
                    progress.setAttribute('aria-label', `Fortschritt für ${asset.title}`);
                    const progressLabel = document.createElement('small');
                    progressLabel.textContent = `${Math.min(count, target)} von ${target} erreicht`;
                    details.append(progress, progressLabel);
                } else {
                    const progressLabel = document.createElement('small');
                    progressLabel.textContent = 'Dein Fortschritt wird geladen.';
                    details.append(progressLabel);
                }
                tile.append(details);
            }
            grid.append(tile);
        });

        section.append(heading, grid);
        gallery.append(section);
    });
}

function syncProfileAvatarRewardGallerySelection() {
    const selectedId = document.getElementById(profileAvatarFieldIds.achievementPartId)?.value || '';
    const gallery = document.getElementById('profile-avatar-reward-gallery');
    gallery?.querySelectorAll('[data-avatar-reward-id]').forEach(button => {
        if (button.dataset.avatarRewardLocked === 'false') {
            button.setAttribute('aria-pressed', String(button.dataset.avatarRewardId === selectedId));
        }
    });
    gallery?.querySelector('[data-avatar-reward-clear]')?.setAttribute('aria-pressed', String(!selectedId));
}

function populateExtraDesignOptions() {
    if (!designSelect || designSelect.querySelector('[data-extra-design-options]')) return;
    const groups = new Map();
    EXTRA_DESIGNS.forEach(design => {
        if (!groups.has(design.category)) {
            const group = document.createElement('optgroup');
            group.label = design.category;
            group.dataset.extraDesignOptions = 'true';
            groups.set(design.category, group);
            designSelect.appendChild(group);
        }
        const option = document.createElement('option');
        option.value = design.id;
        option.textContent = design.name;
        groups.get(design.category).appendChild(option);
    });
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
    updateDesignPicker();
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
        updateDesignPicker();
    }
}

function renderAssistantChatContextPreference() {
    if (assistantChatContextCheckbox) {
        assistantChatContextCheckbox.checked = currentUserData?.assistantChatContextEnabled === true;
    }
    if (assistantPortalContextCheckbox) {
        assistantPortalContextCheckbox.checked = currentUserData?.assistantPortalContextEnabled === true;
    }
}

async function saveAssistantChatContextPreference() {
    if (!assistantChatContextCheckbox || !auth.currentUser || !currentUserData) {
        if (assistantChatContextStatus) assistantChatContextStatus.innerText = 'Bitte erneut anmelden, um die Einstellung zu speichern.';
        return;
    }

    const enabled = assistantChatContextCheckbox.checked;
    assistantChatContextCheckbox.disabled = true;
    try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), { assistantChatContextEnabled: enabled });
        currentUserData.assistantChatContextEnabled = enabled;
        if (assistantChatContextStatus) {
            assistantChatContextStatus.innerText = enabled
                ? 'Einwilligung gespeichert. Der aktuelle Chatraum und deine zugänglichen Einladungen werden einbezogen.'
                : 'Einwilligung widerrufen. Chat- und Einladungsdaten werden nicht an Gemini gesendet.';
        }
    } catch (error) {
        assistantChatContextCheckbox.checked = currentUserData.assistantChatContextEnabled === true;
        if (assistantChatContextStatus) assistantChatContextStatus.innerText = `Speichern fehlgeschlagen: ${error.message}`;
        console.error('Einwilligung zur Chat-Kontextnutzung konnte nicht gespeichert werden:', error);
    } finally {
        assistantChatContextCheckbox.disabled = false;
    }
}

assistantChatContextCheckbox?.addEventListener('change', saveAssistantChatContextPreference);

async function saveAssistantPortalContextPreference() {
    if (!assistantPortalContextCheckbox || !auth.currentUser || !currentUserData) {
        if (assistantPortalContextStatus) assistantPortalContextStatus.innerText = 'Bitte erneut anmelden, um die Einstellung zu speichern.';
        return;
    }

    const enabled = assistantPortalContextCheckbox.checked;
    assistantPortalContextCheckbox.disabled = true;
    try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), { assistantPortalContextEnabled: enabled });
        currentUserData.assistantPortalContextEnabled = enabled;
        if (assistantPortalContextStatus) {
            assistantPortalContextStatus.innerText = enabled
                ? 'Freigabe gespeichert. Der Assistent durchsucht passende Einträge aus Bereichen, die dein Konto lesen darf.'
                : 'Freigabe widerrufen. Portal-Datenbanktreffer werden nicht mehr an Gemini gesendet.';
        }
    } catch (error) {
        assistantPortalContextCheckbox.checked = currentUserData.assistantPortalContextEnabled === true;
        if (assistantPortalContextStatus) assistantPortalContextStatus.innerText = `Speichern fehlgeschlagen: ${error.message}`;
        console.error('Einwilligung zur Portal-Datenbanknutzung konnte nicht gespeichert werden:', error);
    } finally {
        assistantPortalContextCheckbox.disabled = false;
    }
}

assistantPortalContextCheckbox?.addEventListener('change', saveAssistantPortalContextPreference);

const assistantModal = document.getElementById('ai-assistant-modal');
const assistantMessagesElement = document.getElementById('ai-assistant-messages');
const assistantForm = document.getElementById('ai-assistant-form');
const assistantInput = document.getElementById('ai-assistant-input');
const assistantStatus = document.getElementById('ai-assistant-status');
const assistantActionPanel = document.getElementById('ai-assistant-action');
const assistantActionModal = document.getElementById('ai-assistant-confirmation-modal');
const assistantActionDescription = document.getElementById('ai-assistant-action-description');
const assistantConfirmButton = document.getElementById('ai-assistant-confirm');
const assistantThreadList = document.getElementById('ai-assistant-thread-list');
const assistantSuggestions = document.getElementById('ai-assistant-suggestions');
const assistantSendButton = document.getElementById('ai-assistant-send');
const assistantStopButton = document.getElementById('ai-assistant-stop');
const assistantAdminPrompts = document.querySelectorAll('[data-assistant-admin-prompt]');
const ASSISTANT_MAX_THREADS = 12;
const ASSISTANT_MAX_MESSAGES = 60;

function assistantStorageKey(uid = auth.currentUser?.uid) {
    return uid ? `huettenportal-ai-chats-${uid}` : '';
}

function getActiveAssistantThread() {
    return assistantThreads.find(thread => thread.id === assistantActiveThreadId) || null;
}

function createAssistantThread() {
    const thread = {
        id: crypto.randomUUID(),
        title: 'Neue Unterhaltung',
        updatedAt: new Date().toISOString(),
        messages: []
    };
    assistantThreads.unshift(thread);
    assistantThreads = assistantThreads.slice(0, ASSISTANT_MAX_THREADS);
    assistantActiveThreadId = thread.id;
    persistAssistantThreads();
    renderAssistant();
    return thread;
}

function loadAssistantThreads(uid) {
    assistantThreads = [];
    assistantActiveThreadId = '';
    try {
        const serialized = localStorage.getItem(assistantStorageKey(uid));
        const stored = serialized ? JSON.parse(serialized) : [];
        if (Array.isArray(stored)) {
            assistantThreads = stored
                .filter(thread => thread && typeof thread.id === 'string' && Array.isArray(thread.messages))
                .slice(0, ASSISTANT_MAX_THREADS)
                .map(thread => ({
                    id: thread.id.slice(0, 100),
                    title: typeof thread.title === 'string' ? thread.title.slice(0, 80) : 'Unterhaltung',
                    updatedAt: typeof thread.updatedAt === 'string' ? thread.updatedAt : new Date().toISOString(),
                    messages: thread.messages
                        .filter(message => message &&
                            ['user', 'assistant'].includes(message.role) &&
                            typeof message.text === 'string')
                        .slice(-ASSISTANT_MAX_MESSAGES)
                        .map(message => ({
                            id: typeof message.id === 'string' ? message.id : crypto.randomUUID(),
                            role: message.role,
                            text: message.text.slice(0, 4000),
                            createdAt: typeof message.createdAt === 'string' ? message.createdAt : new Date().toISOString(),
                            ...(message.failed === true ? { failed: true } : {})
                        }))
                }));
        }
    } catch (error) {
        console.error('Gesprächsverlauf des Assistenten konnte nicht geladen werden:', error);
        setAssistantStatus('Der lokale Gesprächsverlauf konnte nicht geladen werden.');
    }
    if (!assistantThreads.length) createAssistantThread();
    else {
        assistantActiveThreadId = assistantThreads[0].id;
        renderAssistant();
    }
}

function persistAssistantThreads() {
    const key = assistantStorageKey();
    if (!key) return;
    try {
        const data = assistantThreads.slice(0, ASSISTANT_MAX_THREADS).map(thread => ({
            id: thread.id,
            title: thread.title.slice(0, 80),
            updatedAt: thread.updatedAt,
            messages: thread.messages.slice(-ASSISTANT_MAX_MESSAGES).map(message => ({
                id: message.id,
                role: message.role,
                text: message.text.slice(0, 4000),
                createdAt: message.createdAt,
                ...(message.failed ? { failed: true } : {})
            }))
        }));
        localStorage.setItem(key, JSON.stringify(data));
    } catch (error) {
        console.error('Gesprächsverlauf des Assistenten konnte nicht gespeichert werden:', error);
        setAssistantStatus('Der Gesprächsverlauf konnte nicht lokal gespeichert werden. Prüfe den freien Browser-Speicher.');
    }
}

function formatAssistantTimestamp(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('de-DE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function renderAssistantThreadList() {
    if (!assistantThreadList) return;
    assistantThreadList.replaceChildren();
    assistantThreads.forEach(thread => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `ai-assistant-thread${thread.id === assistantActiveThreadId ? ' active' : ''}`;
        button.dataset.assistantThread = thread.id;
        const title = document.createElement('span');
        title.textContent = thread.title;
        const time = document.createElement('small');
        time.textContent = formatAssistantTimestamp(thread.updatedAt);
        button.append(title, time);
        assistantThreadList.appendChild(button);
    });
}

function renderAssistantMessages() {
    if (!assistantMessagesElement) return;
    const thread = getActiveAssistantThread();
    assistantMessagesElement.replaceChildren();
    const messages = thread?.messages || [];
    if (!messages.length) {
        const welcome = document.createElement('section');
        welcome.className = 'ai-assistant-welcome';
        const icon = document.createElement('span');
        icon.className = 'ai-assistant-welcome-icon';
        icon.textContent = '✦';
        const heading = document.createElement('h3');
        heading.textContent = 'Dein Assistent für die Hütte';
        const description = document.createElement('p');
        description.textContent = 'Ich helfe dir mit Fragen zur App. Admins können Aktionen vorbereiten – ausgeführt wird erst nach deiner Bestätigung.';
        welcome.append(icon, heading, description);
        assistantMessagesElement.appendChild(welcome);
    }
    messages.forEach((message, index) => {
        const row = document.createElement('article');
        row.className = `ai-assistant-message-row ${message.role}`;
        const bubble = document.createElement('div');
        bubble.className = `ai-assistant-message ${message.role}`;
        const meta = document.createElement('div');
        meta.className = 'ai-assistant-message-meta';
        const speaker = document.createElement('strong');
        speaker.textContent = message.role === 'user' ? 'Du' : 'HüttenPortal-Assistent';
        const timestamp = document.createElement('time');
        timestamp.dateTime = message.createdAt;
        timestamp.textContent = formatAssistantTimestamp(message.createdAt);
        meta.append(speaker, timestamp);
        const content = document.createElement('div');
        content.className = 'ai-assistant-message-content';
        if (message.role === 'assistant') content.innerHTML = renderMarkdownToHtml(message.text);
        else content.textContent = message.text;
        bubble.append(meta, content);
        if (message.failed) {
            const failed = document.createElement('span');
            failed.className = 'ai-assistant-message-error';
            failed.textContent = 'Nicht gesendet';
            bubble.appendChild(failed);
        }
        row.appendChild(bubble);
        if (message.role === 'assistant') {
            const toolbar = document.createElement('div');
            toolbar.className = 'ai-assistant-message-toolbar';
            const copyButton = document.createElement('button');
            copyButton.type = 'button';
            copyButton.className = 'ai-assistant-message-tool';
            copyButton.dataset.assistantCopy = message.id;
            copyButton.textContent = 'Kopieren';
            toolbar.appendChild(copyButton);
            if (index === messages.length - 1) {
                const regenerateButton = document.createElement('button');
                regenerateButton.type = 'button';
                regenerateButton.className = 'ai-assistant-message-tool';
                regenerateButton.dataset.assistantRegenerate = 'true';
                regenerateButton.textContent = 'Neu generieren';
                toolbar.appendChild(regenerateButton);
            }
            row.appendChild(toolbar);
        } else if (message.failed) {
            const toolbar = document.createElement('div');
            toolbar.className = 'ai-assistant-message-toolbar';
            const retryButton = document.createElement('button');
            retryButton.type = 'button';
            retryButton.className = 'ai-assistant-message-tool';
            retryButton.dataset.assistantRetry = message.id;
            retryButton.textContent = 'Erneut versuchen';
            toolbar.appendChild(retryButton);
            row.appendChild(toolbar);
        }
        assistantMessagesElement.appendChild(row);
    });
    assistantMessagesElement.scrollTop = assistantMessagesElement.scrollHeight;
    if (assistantSuggestions) assistantSuggestions.classList.toggle('hidden', messages.length > 0);
    assistantAdminPrompts.forEach(prompt => {
        prompt.classList.toggle('hidden', currentUserData?.role !== 'admin');
    });
}

function renderAssistant() {
    renderAssistantThreadList();
    renderAssistantMessages();
    hideAssistantAction();
}

function setAssistantStatus(message) {
    if (assistantStatus) assistantStatus.textContent = message;
}

function hideAssistantAction() {
    assistantPendingAction = null;
    assistantActionModal?.classList.add('hidden');
    if (assistantActionDescription) assistantActionDescription.textContent = '';
}

function summarizeAssistantAction(action) {
    switch (action?.type) {
        case 'set_setting':
            if (action.setting === 'avatarConfig') return 'Deinen persönlichen Avatar mit der vorgeschlagenen Gestaltung speichern.';
            return `Einstellung „${action.setting}“ auf ${JSON.stringify(action.value)} setzen.`;
        case 'create_task':
            return `Aufgabe: ${action.title}\nZugewiesen an: ${action.assignedTo.join(', ')}${action.dueDate ? `\nFällig: ${action.dueDate}` : ''}${action.description ? `\n\n${action.description}` : ''}`;
        case 'record_drink_purchase':
            return `${action.quantity} × ${action.drinkName} für ${action.memberName} beim Fest „${action.eventName}“ buchen.`;
        case 'set_inventory_count':
            return `Inventur für ${action.drinkName}: ${action.stockQuantity} ${action.stockUnit}.`;
        case 'set_ingredient_inventory':
            return `Lagerbestand für ${action.ingredientName} auf ${action.bottleCount} Flaschen setzen.`;
        case 'create_invitation':
            return `Einladung „${action.subject}“ am ${action.datetime} an ${action.recipientNames.join(', ')} senden${action.locationName ? ` · Ort: ${action.locationName}` : ''}${action.details ? `\n\n${action.details}` : ''}.`;
        default:
            return '';
    }
}

function showAssistantAction(action) {
    const description = summarizeAssistantAction(action);
    if (!description || !assistantActionPanel || !assistantActionDescription) {
        hideAssistantAction();
        return;
    }
    assistantPendingAction = action;
    assistantActionDescription.textContent = description;
    assistantActionModal?.classList.remove('hidden');
    assistantConfirmButton?.focus();
}

function getAssistantChatContext() {
    if (currentUserData?.assistantChatContextEnabled !== true) return [];
    return activeChatMessages
        .filter(message => !message.hasPendingWrites && typeof message.data?.text === 'string')
        .slice(-12)
        .map(message => ({
            sender: String(message.data.senderName || 'Nutzer').slice(0, 80),
            text: message.data.text.slice(0, 300)
        }));
}

function getAssistantSettingsContext() {
    const navigationPreferences = getNavigationPreferences();
    return {
        design: currentUserData?.design || DEFAULT_DESIGN,
        avatarConfig: normalizeProfileAvatarConfig(currentUserData?.avatarConfig),
        theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
        bottomNavigation: Boolean(currentUserData?.bottomNavigation ?? DEFAULT_BOTTOM_NAVIGATION),
        bottomNavigationItems: navigationPreferences.bottomNavigationItems,
        sidebarNavigationItems: navigationPreferences.sidebarNavigationItems,
        bottomNavigationCapacity: navigationPreferences.bottomNavigationCapacity,
        emailNotifications: currentUserData?.notificationPreferences?.emailEnabled !== false,
        pushNotifications: currentUserData?.pushPreferences?.pushEnabled === true,
        availableDesigns: AVAILABLE_DESIGNS
    };
}

function getAssistantStatisticsContext() {
    const userId = auth.currentUser?.uid;
    if (!userId) return null;
    const personal = getUserCashStatistics(userId);
    const personalAwards = userAchievementAwardsList.filter(award => award.userId === userId).length;
    const activeEntries = drinkEntriesList.filter(entry => !entry.voidedAt);
    const eventStats = Array.from(personal.events.values())
        .sort((first, second) => second.drinkCount - first.drinkCount)
        .slice(0, 12)
        .map(event => ({
            name: String(event.name || 'Hüttenfest').slice(0, 120),
            drinkCount: Math.max(0, Math.round(event.drinkCount)),
            spentCents: Math.max(0, Math.round(event.spentCents)),
            discountCents: Math.max(0, Math.round(event.discountCents))
        }));
    const portalSpentCents = activeEntries.reduce((total, entry) =>
        total + Math.max(0, (Number(entry.chargedCents) || 0) - (Number(entry.checkoutDiscountCents) || 0)), 0);
    const statistics = {
        personal: {
            spentCents: Math.max(0, Math.round(personal.spentCents)),
            discountCents: Math.max(0, Math.round(personal.discountCents)),
            drinkCount: personal.drinkCount,
            singleCount: personal.singleCount,
            flatRateDrinkCount: personal.flatRateDrinkCount,
            giftCount: personal.giftCount,
            flatRatePurchaseCount: personal.flatRatePurchaseCount,
            nonAlcoholicDrinkCount: personal.nonAlcoholicDrinkCount,
            achievementsEarned: personalAwards,
            achievementsAvailable: achievementDefinitionsList.filter(achievement => achievement.active !== false).length
        },
        portal: {
            memberCount: usersList.length,
            drinkCount: activeEntries.filter(entry => entry.recordType === 'drinkIssue').length,
            spentCents: portalSpentCents,
            eventCount: leaderboardEventsList.length
        },
        events: eventStats
    };
    if (currentUserData?.role === 'admin') {
        statistics.topMembers = usersList.map(user => {
            const stats = getUserCashStatistics(user.id);
            return {
                name: String(user.name || user.displayName || 'Mitglied').slice(0, 120),
                drinkCount: stats.drinkCount,
                spentCents: Math.max(0, Math.round(stats.spentCents))
            };
        }).filter(user => user.drinkCount > 0 || user.spentCents > 0)
            .sort((first, second) => second.drinkCount - first.drinkCount || second.spentCents - first.spentCents)
            .slice(0, 5);
    }
    return statistics;
}

function assistantRequestsStatistics(message) {
    return /statistik|kennzahlen|ausgaben|rangliste|topliste|wie viele|wie viel|anzahl|fortschritt|auszeichnungen/iu.test(message);
}

async function getAssistantInventoryContext() {
    if (currentUserData?.role !== 'admin' || currentUserData?.assistantPortalContextEnabled !== true) return null;
    setAssistantStatus('Aktuelle Lager- und Buchungsdaten werden geladen …');
    const [drinksSnapshot, ingredientsSnapshot, bookingsSnapshot] = await Promise.all([
        getDocs(collection(db, 'drinks')),
        getDocs(collection(db, 'drinkIngredients')),
        getDocs(query(collection(db, 'drinkEntries'), orderBy('createdAt', 'desc'), limit(20)))
    ]);
    if (drinksSnapshot.size > 60 || ingredientsSnapshot.size > 60) {
        throw new Error('Der Lagerbestand ist für eine vollständige KI-Abfrage zu groß. Bitte frage gezielt nach einzelnen Produkten.');
    }
    return {
        inventory: {
            drinks: drinksSnapshot.docs.map(snapshot => {
                const drink = snapshot.data();
                return {
                    name: String(drink.name || '').slice(0, 100),
                    active: drink.active !== false,
                    ...(Number.isInteger(drink.stockQuantity) ? { stockQuantity: drink.stockQuantity } : {}),
                    ...(typeof drink.stockUnit === 'string' ? { stockUnit: drink.stockUnit.slice(0, 32) } : {}),
                    ...(drink.stockCountedAt?.toDate
                        ? { stockCountedAt: drink.stockCountedAt.toDate().toISOString() }
                        : {})
                };
            }),
            ingredients: ingredientsSnapshot.docs.map(snapshot => {
                const ingredient = snapshot.data();
                return {
                    name: String(ingredient.name || '').slice(0, 100),
                    ...(Number.isFinite(ingredient.remainingMl) ? { remainingMl: ingredient.remainingMl } : {}),
                    ...(Number.isFinite(ingredient.bottleVolumeMl) ? { bottleVolumeMl: ingredient.bottleVolumeMl } : {}),
                    ...(typeof ingredient.stockMode === 'string' ? { stockMode: ingredient.stockMode } : {})
                };
            })
        },
        bookings: bookingsSnapshot.docs.map(snapshot => {
            const booking = snapshot.data();
            return {
                recordType: booking.recordType,
                memberName: String(booking.userName || 'Unbekannt').slice(0, 120),
                eventName: String(booking.eventName || 'Unbekannt').slice(0, 200),
                itemName: String(booking.drinkName || booking.flatRateName || 'Unbekannt').slice(0, 120),
                quantity: 1,
                chargedCents: Number.isInteger(booking.chargedCents) ? booking.chargedCents : 0,
                bookedAt: booking.createdAt?.toDate ? booking.createdAt.toDate().toISOString() : ''
            };
        }).filter(booking => ['drinkIssue', 'flatRatePurchase'].includes(booking.recordType))
    };
}

async function getAssistantInvitationContext() {
    if (currentUserData?.assistantChatContextEnabled !== true || !auth.currentUser) return [];
    const invitationQueries = currentUserData.role === 'admin'
        ? [query(collection(db, 'invitations'), orderBy('createdAt', 'desc'), limit(8))]
        : [
            query(collection(db, 'invitations'), where('recipientIds', 'array-contains', auth.currentUser.uid)),
            query(collection(db, 'invitations'), where('recipients', 'array-contains', auth.currentUser.uid)),
            ...(auth.currentUser.email
                ? [query(collection(db, 'invitations'), where('recipients', 'array-contains', auth.currentUser.email))]
                : []),
            query(collection(db, 'invitations'), where('recipients', 'array-contains', 'all'))
        ];
    const snapshots = await Promise.all(invitationQueries.map(getDocs));
    const invitationDocs = new Map(snapshots.flatMap(snapshot =>
        snapshot.docs.map(invitationDoc => [invitationDoc.id, invitationDoc])
    ));
    return Array.from(invitationDocs.values()).map(invitationDoc => {
        const invitation = invitationDoc.data();
        return {
            subject: String(invitation.subject || '').slice(0, 200),
            datetime: String(invitation.datetime || '').slice(0, 100),
            details: String(invitation.details || '').slice(0, 500),
            createdAt: invitation.createdAt?.toDate ? invitation.createdAt.toDate().toISOString() : ''
        };
    }).sort((first, second) => Date.parse(second.createdAt || '') - Date.parse(first.createdAt || '')).slice(0, 8);
}

async function askAssistant(message, currentMessageId) {
    const requestController = new AbortController();
    assistantActiveRequestController = requestController;
    const requestTimeout = setTimeout(() => requestController.abort('timeout'), 35000);
    try {
        const contextEnabled = currentUserData?.assistantChatContextEnabled === true;
        const databaseContextEnabled = currentUserData?.assistantPortalContextEnabled === true;
        const conversation = (getActiveAssistantThread()?.messages || [])
            .filter(item => item.id !== currentMessageId && !item.failed)
            .slice(-4)
            .map(item => ({ role: item.role === 'assistant' ? 'model' : 'user', text: item.text.slice(0, 1000) }));
        const chatContext = contextEnabled ? getAssistantChatContext() : [];
        const [adminContext, invitationContext] = await Promise.all([
            databaseContextEnabled ? getAssistantInventoryContext() : Promise.resolve(null),
            contextEnabled ? getAssistantInvitationContext() : Promise.resolve([])
        ]);
        const statisticsContext = databaseContextEnabled && assistantRequestsStatistics(message)
            ? getAssistantStatisticsContext()
            : null;
        if (requestController.signal.aborted) {
            throw new Error(requestController.signal.reason === 'user-stop' ? 'Antwort gestoppt.' : 'Anfrage abgebrochen.');
        }
        setAssistantStatus('Gemini formuliert eine Antwort …');
        const body = {
            message,
            conversation,
            settings: getAssistantSettingsContext(),
            ...(statisticsContext ? { statistics: statisticsContext } : {}),
            ...(adminContext ? { inventory: adminContext.inventory, bookings: adminContext.bookings } : {}),
            ...(contextEnabled ? { chatRoomId: currentChatRoom, chatContext, invitationContext } : {})
        };
        const token = await auth.currentUser.getIdToken();
        const response = await fetch(AI_ASSISTANT_WORKER_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body),
            signal: requestController.signal
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) {
            throw new Error(result?.error || `Der Assistent ist nicht erreichbar (HTTP ${response.status}).`);
        }
        if (typeof result?.reply !== 'string' || !result.reply.trim()) {
            throw new Error('Der Assistent hat keine gültige Antwort zurückgegeben.');
        }
        return result;
    } catch (error) {
        if (requestController.signal.aborted) {
            throw new Error(requestController.signal.reason === 'user-stop'
                ? 'Antwort gestoppt.'
                : 'Der Assistent hat nach 35 Sekunden nicht geantwortet. Bitte versuche es erneut.');
        }
        throw error;
    } finally {
        clearTimeout(requestTimeout);
        if (assistantActiveRequestController === requestController) {
            assistantActiveRequestController = null;
        }
    }
}

function findUniqueNamedRecord(records, requestedName, fields, label) {
    if (typeof requestedName !== 'string' || !requestedName.trim()) {
        throw new Error(`Bitte gib einen Namen für ${label} an.`);
    }
    const normalizedName = requestedName.trim().toLocaleLowerCase('de');
    const matches = records.filter(record =>
        fields.some(field =>
            typeof record[field] === 'string' &&
            record[field].trim().toLocaleLowerCase('de') === normalizedName
        )
    );
    if (matches.length !== 1) {
        throw new Error(matches.length
            ? `„${requestedName}“ ist nicht eindeutig. Bitte verwende einen vollständigen Namen.`
            : `„${requestedName}“ wurde nicht gefunden. Bitte prüfe die Bezeichnung.`);
    }
    return matches[0];
}

function requireAssistantAdmin() {
    if (currentUserData?.role !== 'admin' || !auth.currentUser) {
        throw new Error('Diese Aktion ist nur für angemeldete Admins verfügbar.');
    }
}

async function executeAssistantSetting(action) {
    if (!auth.currentUser || !currentUserData) throw new Error('Bitte melde dich erneut an.');
    const userRef = doc(db, 'users', auth.currentUser.uid);
    const value = action.value;
    switch (action.setting) {
        case 'avatarConfig': {
            if (!isValidProfileAvatarConfig(value)) throw new Error('Das vorgeschlagene Avatarprofil ist ungültig.');
            const avatarConfig = normalizeProfileAvatarConfig(value);
            await updateDoc(userRef, { avatarConfig, photoURL: null });
            currentUserData.avatarConfig = avatarConfig;
            currentUserData.photoURL = null;
            profileAvatarEditorDirty = false;
            syncProfileAvatarControls(avatarConfig, true);
            usersList = usersList.map(profile => profile.id === auth.currentUser.uid
                ? { ...profile, avatarConfig, photoURL: null }
                : profile);
            updateUIForCurrentUser();
            updateChatRoomsList();
            return 'Dein Avatar wurde gespeichert und als Profilbild aktiviert.';
        }
        case 'design':
            if (typeof value !== 'string' || !AVAILABLE_DESIGNS.includes(value)) {
                throw new Error('Dieses Design ist nicht verfügbar.');
            }
            await updateDoc(userRef, { design: value });
            currentUserData.design = value;
            applyDesign(value);
            return `Das Design wurde auf „${value}“ geändert.`;
        case 'theme':
            if (!['light', 'dark'].includes(value)) throw new Error('Dieses Farbschema ist ungültig.');
            applyTheme(value);
            return `Das Farbschema wurde auf „${value === 'dark' ? 'Dunkel' : 'Hell'}“ geändert.`;
        case 'bottomNavigation':
            if (typeof value !== 'boolean') throw new Error('Die Navigations-Einstellung ist ungültig.');
            await updateDoc(userRef, { bottomNavigation: value });
            currentUserData.bottomNavigation = value;
            updateState({ profile: currentUserData });
            applyNavigationMode(value);
            return `Die untere Navigationsleiste wurde ${value ? 'aktiviert' : 'deaktiviert'}.`;
        case 'bottomNavigationItems': {
            if (!Array.isArray(value) || !value.length ||
                value.some(item => typeof item !== 'string' || !BOTTOM_NAV_ITEMS.some(option => option.id === item))) {
                throw new Error('Die Auswahl der Navigationsbereiche ist ungültig.');
            }
            const selectedItems = [...new Set(value)];
            if (selectedItems.length !== value.length ||
                (currentUserData.role !== 'admin' && selectedItems.some(item =>
                    BOTTOM_NAV_ITEMS.find(option => option.id === item)?.adminOnly))) {
                throw new Error('Die Navigationsauswahl enthält ungültige oder nicht verfügbare Bereiche.');
            }
            await updateDoc(userRef, { bottomNavigationItems: selectedItems });
            currentUserData.bottomNavigationItems = selectedItems;
            updateState({ profile: currentUserData });
            applyBottomNavigationItems();
            return 'Die Bereiche der unteren Navigation wurden aktualisiert.';
        }
        case 'emailNotifications':
            if (typeof value !== 'boolean') throw new Error('Die E-Mail-Einstellung ist ungültig.');
            {
                const notificationPreferences = {
                ...DEFAULT_NOTIFICATION_PREFERENCES,
                ...(currentUserData.notificationPreferences || {}),
                emailEnabled: value
                };
                await updateDoc(userRef, { notificationPreferences });
                currentUserData.notificationPreferences = notificationPreferences;
            }
            renderNotificationSettings();
            return `E-Mail-Benachrichtigungen wurden ${value ? 'aktiviert' : 'deaktiviert'}.`;
        case 'pushNotifications':
            if (typeof value !== 'boolean') throw new Error('Die Push-Einstellung ist ungültig.');
            {
                const pushPreferences = {
                ...DEFAULT_PUSH_PREFERENCES,
                ...(currentUserData.pushPreferences || {}),
                pushEnabled: value
                };
                await updateDoc(userRef, { pushPreferences });
                currentUserData.pushPreferences = pushPreferences;
            }
            renderNotificationSettings();
            return `Push-Benachrichtigungen wurden ${value ? 'aktiviert' : 'deaktiviert'}.`;
        default:
            throw new Error('Diese Einstellung darf der Assistent nicht ändern.');
    }
}

async function executeAssistantTask(action) {
    requireAssistantAdmin();
    if (typeof action.title !== 'string' || !action.title.trim() || action.title.length > 200 ||
        typeof action.description !== 'string' || action.description.length > 2000 ||
        typeof action.dueDate !== 'string' ||
        (action.dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(action.dueDate) ||
            new Date(`${action.dueDate}T00:00:00Z`).toISOString().slice(0, 10) !== action.dueDate)) ||
        !Array.isArray(action.assignedTo) || !action.assignedTo.length || action.assignedTo.length > 100) {
        throw new Error('Die Aufgabendaten sind unvollständig oder ungültig.');
    }
    const userSnapshot = await getDocs(collection(db, 'users'));
    const users = userSnapshot.docs.map(userDoc => ({ id: userDoc.id, ...userDoc.data() }));
    const assignedUsers = action.assignedTo.map(name =>
        findUniqueNamedRecord(users, name, ['name', 'email'], 'die Zuweisung')
    );
    const assignedUserIds = [...new Set(assignedUsers.map(user => user.id))];
    if (assignedUserIds.length !== assignedUsers.length) {
        throw new Error('Eine Person wurde mehrfach zugewiesen.');
    }
    await addDoc(collection(db, 'hutTasks'), {
        title: action.title.trim(),
        description: action.description.trim(),
        dueDate: action.dueDate,
        assignedUserIds,
        createdBy: auth.currentUser.uid,
        createdByName: currentUserData.name || auth.currentUser.email || 'Admin',
        createdAt: serverTimestamp()
    });

    try {
        const result = await dispatchNotifications(
            auth.currentUser,
            'taskAssignments',
            assignedUserIds,
            'Du wurdest einer Hütten-Aufgabe zugewiesen',
            `Aufgabe: ${action.title.trim()}${action.dueDate ? ` · Fällig am ${new Date(`${action.dueDate}T00:00:00`).toLocaleDateString('de-DE')}` : ''}`,
            { url: new URL('admin.html?view=tasks', document.baseURI).href }
        );
        const deliveryErrors = [...(result?.emailErrors || []), ...(result?.pushErrors || [])];
        if (deliveryErrors.length) {
            const firstError = deliveryErrors[0];
            const message = typeof firstError === 'string'
                ? firstError
                : firstError.message || firstError.code || 'Unbekannter Fehler';
            return `Die Aufgabe wurde erstellt, aber eine Benachrichtigung ist fehlgeschlagen: ${message}`;
        }
    } catch (error) {
        console.error('Aufgabe wurde erstellt, Benachrichtigung konnte aber nicht versendet werden:', error);
        return `Die Aufgabe wurde erstellt, aber Benachrichtigungen konnten nicht versendet werden: ${error.message}`;
    }
    return `Die Aufgabe „${action.title.trim()}“ wurde erstellt.`;
}

async function executeAssistantDrinkBooking(action) {
    requireAssistantAdmin();
    if (!Number.isInteger(action.quantity) || action.quantity < 1 || action.quantity > 20) {
        throw new Error('Die Buchungsmenge muss zwischen 1 und 20 liegen.');
    }
    const [usersSnapshot, drinksSnapshot, invitationsSnapshot] = await Promise.all([
        getDocs(collection(db, 'users')),
        getDocs(collection(db, 'drinks')),
        getDocs(collection(db, 'invitations'))
    ]);
    const users = usersSnapshot.docs.map(userDoc => ({ id: userDoc.id, ...userDoc.data() }));
    const drinks = drinksSnapshot.docs.map(drinkDoc => ({ id: drinkDoc.id, ...drinkDoc.data() }));
    const invitations = invitationsSnapshot.docs.map(invitationDoc => ({ id: invitationDoc.id, ...invitationDoc.data() }));
    const targetUser = findUniqueNamedRecord(users, action.memberName, ['name', 'email'], 'das Mitglied');
    const drink = findUniqueNamedRecord(drinks, action.drinkName, ['name'], 'das Getränk');
    const invitation = findUniqueNamedRecord(invitations, action.eventName, ['subject', 'title', 'eventName', 'name'], 'das Hüttenfest');
    if (invitation.endedAt) throw new Error('Dieses Hüttenfest wurde bereits beendet.');
    if (drink.active === false) throw new Error('Dieses Getränk ist nicht mehr aktiv.');

    const entryRefs = Array.from({ length: action.quantity }, () => doc(collection(db, 'drinkEntries')));
    await runTransaction(db, async transaction => {
        const drinkRef = doc(db, 'drinks', drink.id);
        const userRef = doc(db, 'users', targetUser.id);
        const invitationRef = doc(db, 'invitations', invitation.id);
        const [drinkSnapshot, userDoc, invitationDoc] = await Promise.all([
            transaction.get(drinkRef),
            transaction.get(userRef),
            transaction.get(invitationRef)
        ]);
        if (!drinkSnapshot.exists() || !userDoc.exists() || !invitationDoc.exists()) {
            throw new Error('Getränk, Mitglied oder Hüttenfest ist nicht mehr vorhanden.');
        }
        const currentDrink = drinkSnapshot.data();
        const currentInvitation = invitationDoc.data();
        if (currentDrink.active === false || !Number.isInteger(currentDrink.priceCents) || currentDrink.priceCents <= 0) {
            throw new Error('Das Getränk ist nicht mehr buchbar oder hat keinen gültigen Preis.');
        }
        if (currentInvitation.endedAt) throw new Error('Dieses Hüttenfest wurde bereits beendet.');

        const recipe = Array.isArray(currentDrink.ingredientRecipe) ? currentDrink.ingredientRecipe : [];
        if (recipe.length > 20 || recipe.some(component =>
            typeof component.ingredientId !== 'string' || !Number.isInteger(component.amountMl) || component.amountMl < 1)) {
            throw new Error('Das Getränkerezept ist ungültig und kann nicht sicher gebucht werden.');
        }
        const ingredientIds = [...new Set(recipe.map(component => component.ingredientId))];
        const ingredientSnapshots = await Promise.all(ingredientIds.map(ingredientId =>
            transaction.get(doc(db, 'drinkIngredients', ingredientId))
        ));
        const ingredientsById = new Map(ingredientSnapshots.map(snapshot =>
            [snapshot.id, snapshot.exists() ? snapshot.data() : null]
        ));
        const ingredientConsumption = recipe.map(component => {
            const ingredient = ingredientsById.get(component.ingredientId);
            if (!ingredient || !['auto', 'manual'].includes(ingredient.stockMode)) {
                throw new Error('Ein Rezeptbestandteil fehlt oder ist ungültig.');
            }
            return {
                ingredientId: component.ingredientId,
                amountMl: component.amountMl,
                stockMode: ingredient.stockMode
            };
        });
        const automaticUsage = new Map();
        ingredientConsumption.forEach(component => {
            if (component.stockMode === 'auto') {
                automaticUsage.set(component.ingredientId,
                    (automaticUsage.get(component.ingredientId) || 0) + component.amountMl * action.quantity);
            }
        });
        automaticUsage.forEach((amountMl, ingredientId) => {
            const ingredient = ingredientsById.get(ingredientId);
            const remainingMl = Number(ingredient.remainingMl) - amountMl;
            if (!Number.isInteger(remainingMl) || remainingMl < -1000000000) {
                throw new Error(`Der Bestand von „${ingredient.name}“ würde den zulässigen Lagerbereich unterschreiten.`);
            }
            transaction.update(doc(db, 'drinkIngredients', ingredientId), {
                remainingMl,
                updatedAt: serverTimestamp()
            });
        });

        const eventName = currentInvitation.subject || currentInvitation.title ||
            currentInvitation.eventName || currentInvitation.name;
        const recordedByName = currentUserData.name || auth.currentUser.email || 'Admin';
        entryRefs.forEach(entryRef => {
            transaction.set(entryRef, {
                recordType: 'drinkIssue',
                invitationId: invitation.id,
                eventName,
                userId: targetUser.id,
                userName: userDoc.data().name,
                drinkId: drink.id,
                drinkName: currentDrink.name,
                drinkPriceCents: currentDrink.priceCents,
                drinkAlcoholFree: currentDrink.alcoholFree === true,
                ...(Number.isInteger(currentDrink.costMilliEuros)
                    ? { drinkCostMilliEuros: currentDrink.costMilliEuros }
                    : Number.isInteger(currentDrink.costCents)
                        ? { drinkCostCents: currentDrink.costCents }
                        : {}),
                ...(ingredientConsumption.length ? { ingredientConsumption } : {}),
                issueType: 'single',
                flatRatePurchaseId: null,
                chargedCents: currentDrink.priceCents,
                checkoutDiscountCents: 0,
                createdAt: serverTimestamp(),
                recordedBy: auth.currentUser.uid,
                recordedByName
            });
        });
    });
    return `${action.quantity} × ${drink.name} wurde für ${targetUser.name || targetUser.email} gebucht.`;
}

async function executeAssistantInventoryCount(action) {
    requireAssistantAdmin();
    if (!Number.isInteger(action.stockQuantity) || action.stockQuantity < 0 ||
        action.stockQuantity > 1000000 || typeof action.stockUnit !== 'string' ||
        !action.stockUnit.trim() || action.stockUnit.trim().length > 32) {
        throw new Error('Der gezählte Bestand oder die Einheit ist ungültig.');
    }
    const drinksSnapshot = await getDocs(collection(db, 'drinks'));
    const drinks = drinksSnapshot.docs.map(drinkDoc => ({ id: drinkDoc.id, ...drinkDoc.data() }));
    const drink = findUniqueNamedRecord(drinks, action.drinkName, ['name'], 'das Getränk');
    const stockUnit = action.stockUnit.trim();
    const batch = writeBatch(db);
    batch.update(doc(db, 'drinks', drink.id), {
        stockQuantity: action.stockQuantity,
        stockUnit,
        stockCountedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    });
    batch.set(doc(collection(db, 'beverageAuditLogs')), {
        type: 'drink',
        itemId: drink.id,
        action: 'updated',
        before: {
            stockQuantity: Number.isInteger(drink.stockQuantity) ? drink.stockQuantity : null,
            stockUnit: drink.stockUnit || 'Stück'
        },
        after: { stockQuantity: action.stockQuantity, stockUnit },
        recordedBy: auth.currentUser.uid,
        recordedByName: currentUserData.name || auth.currentUser.email || 'Admin',
        createdAt: serverTimestamp()
    });
    await batch.commit();
    return `Der Bestand von ${drink.name} wurde auf ${action.stockQuantity} ${stockUnit} gesetzt.`;
}

async function executeAssistantIngredientInventory(action) {
    requireAssistantAdmin();
    if (typeof action.bottleCount !== 'number' || !Number.isFinite(action.bottleCount) ||
        action.bottleCount < 0 || action.bottleCount > 1000000) {
        throw new Error('Die Flaschenanzahl ist ungültig.');
    }
    const ingredientsSnapshot = await getDocs(collection(db, 'drinkIngredients'));
    const ingredients = ingredientsSnapshot.docs.map(ingredientDoc => ({
        id: ingredientDoc.id,
        ...ingredientDoc.data()
    }));
    const ingredient = findUniqueNamedRecord(ingredients, action.ingredientName, ['name'], 'den Lagerbestand');
    const remainingMl = Math.round(action.bottleCount * ingredient.bottleVolumeMl);
    if (!Number.isSafeInteger(remainingMl) || remainingMl > 1000000000) {
        throw new Error('Die berechnete Lagermenge liegt außerhalb des zulässigen Bereichs.');
    }
    const before = {
        name: ingredient.name,
        bottlePriceMilliEuros: ingredient.bottlePriceMilliEuros,
        bottleVolumeMl: ingredient.bottleVolumeMl,
        remainingMl: ingredient.remainingMl,
        stockMode: ingredient.stockMode
    };
    const after = { ...before, remainingMl };
    const batch = writeBatch(db);
    batch.update(doc(db, 'drinkIngredients', ingredient.id), {
        remainingMl,
        updatedAt: serverTimestamp()
    });
    batch.set(doc(collection(db, 'beverageAuditLogs')), {
        type: 'ingredient',
        itemId: ingredient.id,
        action: 'updated',
        before,
        after,
        recordedBy: auth.currentUser.uid,
        recordedByName: currentUserData.name || auth.currentUser.email || 'Admin',
        createdAt: serverTimestamp()
    });
    await batch.commit();
    return `Der Bestand von ${ingredient.name} wurde auf ${action.bottleCount} Flaschen gesetzt.`;
}

async function executeAssistantInvitation(action) {
    requireAssistantAdmin();
    if (!Array.isArray(action.recipientNames) || !action.recipientNames.length ||
        action.recipientNames.length > 100 || typeof action.datetime !== 'string' ||
        !parseInvitationDate(action.datetime) || typeof action.subject !== 'string' ||
        !action.subject.trim() || action.subject.length > 200 ||
        typeof action.details !== 'string' || action.details.length > 2000 ||
        typeof action.locationName !== 'string' || action.locationName.length > 100) {
        throw new Error('Die Einladungsdaten sind unvollständig oder ungültig.');
    }

    const usersSnapshot = await getDocs(collection(db, 'users'));
    const users = usersSnapshot.docs
        .map(userDoc => ({ id: userDoc.id, ...userDoc.data() }))
        .filter(user => typeof user.email === 'string' && user.email.trim());
    const recipients = action.recipientNames.map(name =>
        findUniqueNamedRecord(users, name, ['name', 'email'], 'den Empfänger')
    );
    const recipientIds = [...new Set(recipients.map(user => user.id))];
    if (recipientIds.length !== recipients.length) {
        throw new Error('Ein Empfänger wurde mehrfach angegeben.');
    }

    let center = map?.getCenter() || { lat: 47.5750, lng: 8.2860 };
    if (action.locationName.trim()) {
        const locationsSnapshot = await getDocs(collection(db, 'locations'));
        const locations = locationsSnapshot.docs.map(locationDoc => ({ id: locationDoc.id, ...locationDoc.data() }));
        const location = findUniqueNamedRecord(locations, action.locationName, ['name'], 'den gespeicherten Ort');
        center = { lat: Number(location.lat), lng: Number(location.lng) };
    }
    if (!Number.isFinite(center.lat) || center.lat < -90 || center.lat > 90 ||
        !Number.isFinite(center.lng) || center.lng < -180 || center.lng > 180) {
        throw new Error('Der ausgewählte Einladungsort hat ungültige Koordinaten.');
    }

    const datetime = action.datetime.trim();
    const subject = action.subject.trim();
    const details = action.details.trim();
    const mapsUrl = `https://www.google.com/maps?q=${center.lat},${center.lng}`;
    let invitationRef;
    try {
        invitationRef = await addDoc(collection(db, 'invitations'), {
            createdBy: auth.currentUser.email,
            recipientIds,
            datetime,
            subject,
            details,
            mapsUrl,
            createdAt: serverTimestamp()
        });

        let calendarSyncError = '';
        let calendarSyncQueued = false;
        let calendarSyncBackgroundQueued = false;
        try {
            const calendarResult = await syncInvitationWithGoogleCalendar({
                id: invitationRef.id,
                datetime,
                subject,
                details,
                mapsUrl
            });
            calendarSyncQueued = Boolean(calendarResult?.queued);
            calendarSyncBackgroundQueued = Boolean(calendarResult?.backgroundQueued);
        } catch (error) {
            console.error('Einladung wurde gespeichert, Google Kalender konnte aber nicht synchronisiert werden:', error);
            calendarSyncError = error.message || 'Unbekannter Fehler';
        }

        const portalUrl = 'https://huette-dangstetten.vercel.app/';
        const result = await dispatchNotifications(
            auth.currentUser,
            'invitations',
            recipientIds,
            subject || 'Neue Einladung',
            details || datetime,
            {
                invitationId: invitationRef.id,
                datetime,
                maps_url: mapsUrl,
                portal_url: portalUrl,
                rsvp_yes_url: `${portalUrl}?rsvp_inv=${invitationRef.id}&rsvp_status=yes`,
                rsvp_no_url: `${portalUrl}?rsvp_inv=${invitationRef.id}&rsvp_status=no`
            }
        );
        const calendarStatus = calendarSyncError
            ? ` Der Termin konnte nicht in den Google Kalender eingetragen werden: ${calendarSyncError}`
            : calendarSyncQueued
                ? ` Der Google-Kalendertermin ist vorgemerkt${calendarSyncBackgroundQueued ? ' und wird im Android-Hintergrund synchronisiert.' : ' und wird beim nächsten Online-Start synchronisiert.'}`
            : ' Der Termin wurde in den gemeinsamen Google Kalender eingetragen.';
        if (result?.emailEnabled === false) {
            return `Einladung „${subject}“ gespeichert. Der E-Mail-Versand ist pausiert; sie ist für ${recipients.length} ausgewählte Personen im Portal verfügbar.${calendarStatus}`;
        }
        if (result?.emailErrors?.length || result?.pushErrors?.length) {
            return `Einladung „${subject}“ gespeichert, aber eine Benachrichtigung konnte nicht versendet werden.${calendarStatus}`;
        }
        return `Einladung „${subject}“ gespeichert und für ${recipients.length} ausgewählte Personen zum Versand vorgemerkt.${calendarStatus}`;
    } catch (error) {
        if (invitationRef) {
            console.error('Einladung wurde gespeichert, Benachrichtigung konnte aber nicht versendet werden:', error);
            return `Einladung „${subject}“ gespeichert, aber Benachrichtigungen konnten nicht versendet werden: ${error.message}`;
        }
        throw error;
    }
}

async function executeAssistantAction(action) {
    if (!action || typeof action !== 'object') throw new Error('Die vorgeschlagene Aktion ist ungültig.');
    switch (action.type) {
        case 'set_setting':
            return executeAssistantSetting(action);
        case 'create_task':
            return executeAssistantTask(action);
        case 'record_drink_purchase':
            return executeAssistantDrinkBooking(action);
        case 'set_inventory_count':
            return executeAssistantInventoryCount(action);
        case 'set_ingredient_inventory':
            return executeAssistantIngredientInventory(action);
        case 'create_invitation':
            return executeAssistantInvitation(action);
        default:
            throw new Error('Diese Aktion wird nicht unterstützt.');
    }
}

async function sendAssistantMessage(text, messageId = '') {
    if (!auth.currentUser || !currentUserData || assistantActiveRequestController) return;
    const thread = getActiveAssistantThread() || createAssistantThread();
    let userMessage = messageId
        ? thread.messages.find(message => message.id === messageId && message.role === 'user')
        : null;
    if (!userMessage) {
        userMessage = {
            id: crypto.randomUUID(),
            role: 'user',
            text,
            createdAt: new Date().toISOString()
        };
        thread.messages.push(userMessage);
    } else {
        userMessage.failed = false;
    }
    if (thread.messages.filter(message => message.role === 'user').length === 1) {
        thread.title = text.trim().replace(/\s+/g, ' ').slice(0, 48) || 'Neue Unterhaltung';
    }
    thread.messages = thread.messages.slice(-ASSISTANT_MAX_MESSAGES);
    thread.updatedAt = new Date().toISOString();
    persistAssistantThreads();
    hideAssistantAction();
    renderAssistant();
    if (assistantSendButton) assistantSendButton.disabled = true;
    assistantStopButton?.classList.remove('hidden');
    setAssistantStatus('Gemini formuliert eine Antwort …');
    const typing = document.createElement('div');
    typing.className = 'ai-assistant-typing';
    typing.setAttribute('role', 'status');
    typing.setAttribute('aria-label', 'Assistent schreibt');
    typing.innerHTML = '<span></span><span></span><span></span>';
    assistantMessagesElement?.appendChild(typing);
    assistantMessagesElement.scrollTop = assistantMessagesElement.scrollHeight;
    try {
        const result = await askAssistant(text, userMessage.id);
        const assistantMessage = {
            id: crypto.randomUUID(),
            role: 'assistant',
            text: result.reply,
            createdAt: new Date().toISOString()
        };
        thread.messages.push(assistantMessage);
        thread.updatedAt = assistantMessage.createdAt;
        assistantPendingAction = thread.id === assistantActiveThreadId ? result.action || null : null;
        persistAssistantThreads();
        renderAssistant();
        if (result.action && thread.id === assistantActiveThreadId) showAssistantAction(result.action);
        if (thread.id === assistantActiveThreadId) {
            const usedContexts = [
                result.chatContextUsed ? 'Chatnachrichten' : '',
                result.invitationContextUsed ? 'Einladungen' : '',
                result.adminContextUsed ? 'Lager- und Buchungsdaten' : '',
                result.portalContextUsed ? 'Portal-Datenbank' : ''
            ].filter(Boolean);
            setAssistantStatus(result.actionWarning || (usedContexts.length
                ? `Berücksichtigt: ${usedContexts.join(', ')}.`
                : ''));
        }
    } catch (error) {
        userMessage.failed = true;
        persistAssistantThreads();
        renderAssistant();
        console.error('KI-Assistent konnte nicht antworten:', error);
        setAssistantStatus(error.message === 'Antwort gestoppt.'
            ? 'Antwort gestoppt. Du kannst es erneut versuchen.'
            : `Anfrage fehlgeschlagen: ${error.message}`);
    } finally {
        typing.remove();
        assistantActiveRequestController = null;
        if (assistantSendButton) assistantSendButton.disabled = false;
        assistantStopButton?.classList.add('hidden');
        assistantInput?.focus();
    }
}

document.getElementById('ai-assistant-open')?.addEventListener('click', () => {
    if (!getActiveAssistantThread()) createAssistantThread();
    assistantModal?.classList.remove('hidden');
    assistantInput?.focus();
    renderAssistant();
});
document.getElementById('ai-assistant-new-chat')?.addEventListener('click', () => {
    hideAssistantAction();
    createAssistantThread();
    assistantModal?.classList.remove('history-open');
    assistantInput?.focus();
});
document.getElementById('ai-assistant-history-toggle')?.addEventListener('click', () => {
    assistantModal?.classList.toggle('history-open');
});
document.getElementById('ai-assistant-history-back')?.addEventListener('click', () => {
    assistantModal?.classList.remove('history-open');
});
assistantThreadList?.addEventListener('click', event => {
    const button = event.target.closest('[data-assistant-thread]');
    if (!button) return;
    assistantActiveThreadId = button.dataset.assistantThread;
    assistantModal?.classList.remove('history-open');
    renderAssistant();
});
document.getElementById('ai-assistant-clear-chat')?.addEventListener('click', () => {
    const thread = getActiveAssistantThread();
    if (!thread) return;
    if (!window.confirm(`Unterhaltung „${thread.title}“ löschen?`)) return;
    assistantThreads = assistantThreads.filter(item => item.id !== thread.id);
    assistantActiveThreadId = assistantThreads[0]?.id || '';
    if (!assistantActiveThreadId) createAssistantThread();
    else {
        persistAssistantThreads();
        renderAssistant();
    }
    setAssistantStatus('Unterhaltung gelöscht.');
});
assistantStopButton?.addEventListener('click', () => assistantActiveRequestController?.abort('user-stop'));
document.getElementById('ai-assistant-suggestions')?.addEventListener('click', event => {
    const button = event.target.closest('[data-assistant-prompt]');
    if (!button || assistantActiveRequestController) return;
    assistantInput.value = button.dataset.assistantPrompt;
    assistantForm?.requestSubmit();
});
assistantMessagesElement?.addEventListener('click', async event => {
    const copyButton = event.target.closest('[data-assistant-copy]');
    if (copyButton) {
        const message = getActiveAssistantThread()?.messages.find(item => item.id === copyButton.dataset.assistantCopy);
        if (!message) return;
        try {
            await writeTextToClipboard(message.text);
            setAssistantStatus('Antwort in die Zwischenablage kopiert.');
        } catch (error) {
            console.error('Antwort konnte nicht kopiert werden:', error);
            setAssistantStatus('Kopieren ist in diesem Browser nicht verfügbar.');
        }
        return;
    }
    if (event.target.closest('[data-assistant-regenerate]')) {
        const thread = getActiveAssistantThread();
        if (!thread || assistantActiveRequestController) return;
        const latestAssistantIndex = thread.messages.findLastIndex(message => message.role === 'assistant');
        const lastUser = thread.messages[latestAssistantIndex - 1];
        if (latestAssistantIndex < 0 || lastUser?.role !== 'user') return;
        thread.messages = thread.messages.slice(0, latestAssistantIndex);
        persistAssistantThreads();
        renderAssistant();
        await sendAssistantMessage(lastUser.text, lastUser.id);
        return;
    }
    const retryButton = event.target.closest('[data-assistant-retry]');
    if (retryButton) {
        const thread = getActiveAssistantThread();
        const message = thread?.messages.find(item => item.id === retryButton.dataset.assistantRetry);
        if (message && !assistantActiveRequestController) await sendAssistantMessage(message.text, message.id);
    }
});
assistantInput?.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        assistantForm?.requestSubmit();
    }
});
assistantInput?.addEventListener('input', () => {
    assistantInput.style.height = 'auto';
    assistantInput.style.height = `${Math.min(assistantInput.scrollHeight, 160)}px`;
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && assistantActionModal && !assistantActionModal.classList.contains('hidden')) {
        event.preventDefault();
        hideAssistantAction();
        return;
    }
    if (event.key === 'Escape' && assistantModal && !assistantModal.classList.contains('hidden')) {
        assistantModal.classList.add('hidden');
        assistantModal.classList.remove('history-open');
        hideAssistantAction();
    }
});
document.getElementById('ai-assistant-close')?.addEventListener('click', () => {
    assistantModal?.classList.add('hidden');
    assistantModal?.classList.remove('history-open');
    hideAssistantAction();
});
assistantModal?.addEventListener('click', event => {
    if (event.target === assistantModal) {
        assistantModal.classList.add('hidden');
        assistantModal.classList.remove('history-open');
        hideAssistantAction();
    }
});
document.getElementById('ai-assistant-cancel-action')?.addEventListener('click', hideAssistantAction);
document.getElementById('ai-assistant-cancel-action-secondary')?.addEventListener('click', hideAssistantAction);
assistantActionModal?.addEventListener('click', event => {
    if (event.target === assistantActionModal) hideAssistantAction();
});
assistantForm?.addEventListener('submit', event => {
    event.preventDefault();
    const message = assistantInput?.value.trim() || '';
    if (!message || message.length > 1600 || !auth.currentUser || !currentUserData) {
        setAssistantStatus(!auth.currentUser
            ? 'Bitte melde dich an, um den Assistenten zu verwenden.'
            : 'Gib eine Nachricht mit höchstens 1.600 Zeichen ein.');
        return;
    }
    if (assistantActiveRequestController) return;
    assistantInput.value = '';
    assistantInput.style.height = 'auto';
    void sendAssistantMessage(message);
});
assistantConfirmButton?.addEventListener('click', async () => {
    const action = assistantPendingAction;
    if (!action) return;
    hideAssistantAction();
    assistantConfirmButton.disabled = true;
    setAssistantStatus('Aktion wird ausgeführt …');
    try {
        const confirmation = await executeAssistantAction(action);
        const thread = getActiveAssistantThread();
        if (thread) {
            thread.messages.push({
                id: crypto.randomUUID(),
                role: 'assistant',
                text: confirmation,
                createdAt: new Date().toISOString()
            });
            thread.updatedAt = new Date().toISOString();
            persistAssistantThreads();
            renderAssistant();
        }
        setAssistantStatus('Bestätigte Aktion erfolgreich ausgeführt.');
    } catch (error) {
        console.error('Bestätigte KI-Aktion konnte nicht ausgeführt werden:', error);
        const thread = getActiveAssistantThread();
        if (thread) {
            thread.messages.push({
                id: crypto.randomUUID(),
                role: 'assistant',
                text: `Die Aktion konnte nicht ausgeführt werden: ${error.message}`,
                createdAt: new Date().toISOString()
            });
            persistAssistantThreads();
            renderAssistant();
        }
        setAssistantStatus('Es wurden keine weiteren Aktionen ausgeführt.');
    } finally {
        assistantConfirmButton.disabled = false;
    }
});

populateExtraDesignOptions();
initializeDesignPicker();
renderBrandDesignOptions();
applyTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
applyDesign(DEFAULT_DESIGN);
applyBrandDesign(DEFAULT_BRAND_DESIGN);
themeToggleBtn?.addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});
designSelect?.addEventListener('change', saveDesignPreference);
brandDesignOptions?.addEventListener('click', event => {
    const choice = event.target.closest('button[data-logo-design], button[data-logo-achievement-id]');
    if (!choice || choice.disabled) return;
    const fallbackDesign = currentUserData?.logoDesign || DEFAULT_BRAND_DESIGN;
    if (choice.dataset.logoAchievementId) {
        void saveBrandDesignPreference(fallbackDesign, choice.dataset.logoAchievementId);
    } else if (choice.dataset.logoDesign) {
        void saveBrandDesignPreference(choice.dataset.logoDesign);
    }
});
bottomNavigationCheckbox?.addEventListener('change', saveNavigationPreference);
navigationPlacementCheckboxes.forEach(checkbox => {
    checkbox.addEventListener('change', () => handleNavigationPlacementChange(checkbox));
});
bottomNavigationCapacityInput?.addEventListener('input', updateBottomNavigationCapacityValue);
bottomNavigationCapacityInput?.addEventListener('change', saveBottomNavigationItems);

function setAppMenuOpen(isOpen) {
    appMenu?.classList.toggle('open', isOpen);
    menuScrim?.classList.toggle('hidden', !isOpen);
    document.body.classList.toggle('app-menu-open', isOpen);
    openAppMenuBtn?.setAttribute('aria-expanded', String(isOpen));
}

function openAppMenuWithHistory() {
    if (appSection && !appSection.classList.contains('hidden')) {
        const state = history.state;
        if (state?.huettenPortal && state.overlay !== 'menu') {
            history.pushState({ ...state, overlay: 'menu' }, '', location.href);
        }
    }
    setAppMenuOpen(true);
}

function closeAppMenuWithHistory() {
    const shouldGoBack = history.state?.huettenPortal && history.state.overlay === 'menu';
    setAppMenuOpen(false);
    if (shouldGoBack) history.back();
}

function setMobileChatOpen(isOpen) {
    document.getElementById('chat-container')?.classList.toggle('mobile-chat-open', Boolean(isOpen));
}

function initializeAppHistoryNavigation() {
    if (!appBackNavigationInitialized) {
        window.addEventListener('popstate', event => {
            if (!appSection || appSection.classList.contains('hidden')) return;
            const imageViewer = document.getElementById('chat-image-viewer');
            if (imageViewer?.open && event.state?.overlay !== 'chat-image') imageViewer.close();
            const state = event.state;
            if (!state?.huettenPortal) {
                setAppMenuOpen(false);
                setMobileChatOpen(false);
                return;
            }
            const tabName = APP_HISTORY_TABS.includes(state.tab)
                ? state.tab
                : 'home';
            void openTab(tabName, { markCurrentChatAsRead: false, historyMode: 'restore' });
            setAppMenuOpen(state.overlay === 'menu');
            setMobileChatOpen(tabName === 'chat' && state.overlay === 'chat-room');
        });
        window.addEventListener('huettenportal:android-back', event => {
            const appVisible = Boolean(appSection && !appSection.classList.contains('hidden'));
            if (appVisible && currentAppTab === 'profile' && profileAvatarSubmenu && !profileAvatarSubmenu.classList.contains('hidden')) {
                event.preventDefault();
                setProfileAvatarSubmenuOpen(false);
                return;
            }
            if (appVisible && currentAppTab === 'profile' && adminSettingsDetail && !adminSettingsDetail.classList.contains('hidden')) {
                event.preventDefault();
                closeAdminSettingsDetail(true);
                return;
            }
            if (appVisible && currentAppTab === 'profile' && settingsDetail && !settingsDetail.classList.contains('hidden')) {
                event.preventDefault();
                closeSettingsDetail(true);
                return;
            }
            const dialogOpen = Boolean(
                document.querySelector('dialog[open], .modal-overlay:not(.hidden)') ||
                (assistantModal && !assistantModal.classList.contains('hidden')) ||
                (assistantActionModal && !assistantActionModal.classList.contains('hidden'))
            );
            const action = getAppBackAction({
                appVisible,
                historyState: history.state,
                menuOpen: appMenu?.classList.contains('open'),
                dialogOpen,
                currentTab: currentAppTab,
                mobileChatOpen: document.getElementById('chat-container')?.classList.contains('mobile-chat-open')
            });
            if (action === 'history') {
                event.preventDefault();
                history.back();
                return;
            }
            if (action === 'close-menu') {
                event.preventDefault();
                setAppMenuOpen(false);
                return;
            }
            if (action === 'close-dialog') {
                event.preventDefault();
                if (assistantActionModal && !assistantActionModal.classList.contains('hidden')) {
                    hideAssistantAction();
                    return;
                }
                if (assistantModal && !assistantModal.classList.contains('hidden')) {
                    assistantModal.classList.add('hidden');
                    assistantModal.classList.remove('history-open');
                    hideAssistantAction();
                    return;
                }
                const openDialog = [...document.querySelectorAll('dialog[open], .modal-overlay:not(.hidden)')].at(-1);
                if (openDialog instanceof HTMLDialogElement) openDialog.close();
                else openDialog?.classList.add('hidden');
                return;
            }
            if (action === 'close-chat') {
                event.preventDefault();
                setMobileChatOpen(false);
                return;
            }
        });
        appBackNavigationInitialized = true;
    }
    const savedState = history.state;
    currentAppTab = savedState?.huettenPortal && APP_HISTORY_TABS.includes(savedState.tab)
        ? savedState.tab
        : 'home';
    history.replaceState({ ...(history.state || {}), huettenPortal: true, tab: currentAppTab, overlay: null }, '', location.href);
}

const chatImageViewer = document.getElementById('chat-image-viewer');
const chatImageViewerImage = document.getElementById('chat-image-viewer-image');

document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const image = event.target.closest('img.chat-image, img.chat-poll-image');
    const source = image?.currentSrc || image?.src;
    if (!image || !source || !chatImageViewer || !chatImageViewerImage || chatImageViewer.open) return;

    event.preventDefault();
    event.stopPropagation();
    chatImageViewerImage.src = source;
    chatImageViewerImage.alt = image.alt || 'Chatbild';
    history.pushState({
        ...(history.state || {}),
        huettenPortal: true,
        tab: APP_HISTORY_TABS.includes(currentAppTab) ? currentAppTab : 'chat',
        overlay: 'chat-image'
    }, '', location.href);
    chatImageViewer.showModal();
}, true);

document.getElementById('chat-image-viewer-close')?.addEventListener('click', () => {
    if (history.state?.huettenPortal && history.state.overlay === 'chat-image') history.back();
    else chatImageViewer?.close();
});

chatImageViewer?.addEventListener('close', () => {
    chatImageViewerImage?.removeAttribute('src');
    if (history.state?.huettenPortal && history.state.overlay === 'chat-image') history.back();
});

function isChatRoomVisible() {
    const chatMain = document.getElementById('chat-main');
    return Boolean(
        document.visibilityState === 'visible' &&
        tabChatContent &&
        !tabChatContent.classList.contains('hidden') &&
        chatMain &&
        getComputedStyle(chatMain).display !== 'none'
    );
}

function selectAppMenuTab(tabName, markCurrentChatAsRead = true, historyMode = 'push') {
    const tabMap = {
        home: [navHomeBtn, tabHomeContent, 'Startseite'],
        invite: [navInviteBtn, tabInviteContent, 'Einladungen'],
        blog: [navBlogBtn, tabBlogContent, 'Blog'],
        gallery: [document.querySelector('#app-menu [data-menu-tab="gallery"]'), tabGalleryContent, 'Fotoalbum'],
        leaderboard: [document.querySelector('#app-menu [data-menu-tab="leaderboard"]'), tabLeaderboardContent, 'Rangliste'],
        members: [document.querySelector('#app-menu [data-menu-tab="members"]'), tabMembersContent, 'Nutzer'],
        chat: [navChatBtn, tabChatContent, 'Chat'],
        profile: [navProfileBtn, tabProfileContent, 'Einstellungen'],
        'event-requests': [menuEventRequestsBtn, tabEventRequestsContent, 'Event-Anfragen'],
        help: [menuHelpBtn, tabHelpContent, 'Hilfe & Support']
    };
    const target = tabMap[tabName];
    if (!target) return;

    if (historyMode === 'push') {
        const previousState = history.state;
        const nextState = { ...(previousState || {}), huettenPortal: true, tab: tabName, overlay: null };
        if (previousState?.huettenPortal && previousState.overlay === 'menu') {
            history.replaceState(nextState, '', location.href);
        } else if (previousState?.huettenPortal && previousState.overlay === 'chat-room' && tabName === 'chat') {
            history.replaceState(nextState, '', location.href);
        } else if (!previousState?.huettenPortal || previousState.tab !== tabName || previousState.overlay) {
            history.pushState(nextState, '', location.href);
        }
    }
    currentAppTab = tabName;
    switchTab(target[0], target[1]);
    if (tabName === 'home') renderHomeOverview();
    if (['invite', 'chat', 'members', 'leaderboard'].includes(tabName)) {
        loadUsers();
    }
    if (['invite', 'chat', 'members', 'profile'].includes(tabName)) {
        loadTags();
    }
    if (tabName === 'invite') {
        if (currentUserData?.role === 'admin') {
            loadTemplates();
            loadLocations();
        }
    }
    if (tabName === 'blog' || tabName === 'home') loadBlogs();
    if (tabName === 'gallery') loadGalleryPhotos();
    if (tabName === 'profile') renderProfileTags();
    if (tabName === 'leaderboard' || tabName === 'members') {
        loadDrinkLeaderboardData();
        renderDrinkLeaderboard();
    }
    if (tabName === 'members') renderUserDirectory();
    if (tabName === 'event-requests') loadAdminEventRequests();
    if (tabName === 'chat') {
        if (usersDataLoaded && tagsDataLoaded) refreshHomeChatSubscriptions();
        if (window.innerWidth < 768 && markCurrentChatAsRead) {
            setMobileChatOpen(false);
        }
        const rooms = getAccessibleChatRooms();
        const room = rooms.find(item => item.id === currentChatRoom) || rooms[0];
        if (room && !activeChatUnsubscribe && window.innerWidth >= 768) {
            const isGlobal = room.id === 'global';
            window.switchChatRoom(
                room.id,
                room.title,
                isGlobal ? 'Öffentlicher Raum für alle' : 'Chat',
                isGlobal ? '<svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>' : ''
            );
        } else if (markCurrentChatAsRead && isChatRoomVisible()) {
            markVisibleChatRoomRead();
            markActiveMessagesAsRead(currentChatRoom);
        }
    }
    if (tabName === 'help') {
        loadGitHubReadme('github-readme-container', activeSupportDocument, activeWikiPage);
        void refreshSupportTickets();
    }
    if (appBarTitle) appBarTitle.innerText = target[2];
    document.querySelectorAll('[data-menu-tab]').forEach(item => {
        item.classList.toggle('active', item.dataset.menuTab === tabName);
    });
    updateBottomNavMoreActiveState();
    setBottomNavMoreMenuOpen(false);
    setAppMenuOpen(false);
}

registerLegacyTabRenderer((tabName, context = {}) => selectAppMenuTab(
    tabName,
    context.markCurrentChatAsRead ?? true,
    context.historyMode || 'push'
));

openAppMenuBtn?.addEventListener('click', openAppMenuWithHistory);
closeAppMenuBtn?.addEventListener('click', closeAppMenuWithHistory);
menuScrim?.addEventListener('click', closeAppMenuWithHistory);
settingsRecoveryBtn?.addEventListener('click', async () => {
    await openTab('profile');
    const displaySettingsItem = document.querySelector('[data-settings-open="display"]');
    if (displaySettingsItem) openSettingsDetail(displaySettingsItem);
});
document.querySelectorAll('[data-menu-tab]').forEach(item => {
    item.addEventListener('click', () => { void openTab(item.dataset.menuTab); });
});
document.querySelectorAll('[data-navigation-href]').forEach(item => {
    item.addEventListener('click', () => {
        const state = history.state;
        if (state?.huettenPortal && state.overlay === 'menu') {
            history.replaceState({ ...state, overlay: null }, '', location.href);
        }
        window.location.href = item.dataset.navigationHref;
    });
});

function markVisibleChatRoomRead() {
    if (!isChatRoomVisible() || !latestChatMessageTimestamp) return;
    markChatRoomRead(currentChatRoom, latestChatMessageTimestamp);
}

function handleChatVisibilityOrFocus() {
    if (isChatRoomVisible()) {
        markVisibleChatRoomRead();
        markActiveMessagesAsRead(currentChatRoom);
    }
}

document.addEventListener('visibilitychange', handleChatVisibilityOrFocus);
window.addEventListener('focus', handleChatVisibilityOrFocus);

// Hilfeseite-Modal auf dem Login-Bildschirm steuern
document.getElementById('open-help-modal-btn')?.addEventListener('click', () => {
    document.getElementById('help-modal')?.classList.remove('hidden');
    loadGitHubReadme('modal-github-readme-container');
});

document.getElementById('close-help-modal-btn')?.addEventListener('click', () => {
    document.getElementById('help-modal')?.classList.add('hidden');
});

const landingpageUrl = 'https://hutte-dangstetten-2.jimdosite.com/';
async function openLandingpage() {
    try {
        if (Capacitor.isNativePlatform()) {
            const { Browser } = await import('@capacitor/browser');
            await Browser.open({ url: landingpageUrl, presentationStyle: 'fullscreen' });
        } else {
            window.open(landingpageUrl, '_blank', 'noopener,noreferrer');
        }
    } catch (error) {
        console.warn('Landingpage konnte nicht im App-Browser geöffnet werden:', error);
        if (Capacitor.isNativePlatform()) window.location.assign(landingpageUrl);
    }
}

document.querySelectorAll('[data-open-landingpage]').forEach(button => {
    button.addEventListener('click', () => {
        if (appMenu?.classList.contains('open')) closeAppMenuWithHistory();
        void openLandingpage();
    });
});

document.getElementById('mobile-back-btn')?.addEventListener('click', () => {
    setMobileChatOpen(false);
});


const SUPPORT_DOCUMENTS = {
    help: {
        path: 'DOCUMENTATION/HELP.md',
        label: 'Benutzerhilfe'
    },
    readme: {
        path: 'README.md',
        label: 'Projekt-README'
    },
    wiki: {
        label: 'GitHub-Wiki',
        wiki: true
    }
};

const WIKI_PAGES = {
    Home: { label: 'Startseite', file: 'Home.md' },
    'Anmeldung-und-Sicherheit': { label: 'Anmeldung und Sicherheit', file: 'Anmeldung-und-Sicherheit.md' },
    'App-und-Mitglieder': { label: 'App und Mitglieder', file: 'App-und-Mitglieder.md' },
    'Kasse-Finanzen-und-Lager': { label: 'Kasse, Finanzen und Lager', file: 'Kasse-Finanzen-und-Lager.md' },
    'Getraenke-und-Auszeichnungen': { label: 'Getränke und Auszeichnungen', file: 'Getraenke-und-Auszeichnungen.md' },
    'Administration-und-Aufgaben': { label: 'Administration und Aufgaben', file: 'Administration-und-Aufgaben.md' },
    'Technik-Datenschutz-und-Support': { label: 'Technik, Datenschutz und Support', file: 'Technik-Datenschutz-und-Support.md' }
};

const supportDocumentRequests = new Map();
let supportDocumentRequestSequence = 0;

async function loadGitHubReadme(containerId = 'github-readme-container', documentKey = 'help', wikiPage = 'Home') {
    const container = document.getElementById(containerId);
    if (!container) return;
    const requestId = ++supportDocumentRequestSequence;
    supportDocumentRequests.set(containerId, requestId);
    const documentInfo = SUPPORT_DOCUMENTS[documentKey] || SUPPORT_DOCUMENTS.help;
    const wikiPageInfo = WIKI_PAGES[wikiPage] || WIKI_PAGES.Home;
    const rawUrl = documentInfo.wiki
        ? `https://raw.githubusercontent.com/wiki/MasterX185/Huette-Dangstetten/${wikiPageInfo.file}`
        : `https://raw.githubusercontent.com/MasterX185/Huette-Dangstetten/main/${documentInfo.path}`;
    const githubUrl = documentInfo.wiki
        ? `https://github.com/MasterX185/Huette-Dangstetten/wiki/${wikiPage}`
        : `https://github.com/MasterX185/Huette-Dangstetten/blob/main/${documentInfo.path}`;

    const documentLabel = documentInfo.wiki ? wikiPageInfo.label : documentInfo.label;
    container.innerHTML = `<span style="color: var(--text-muted); font-style: italic;">${escapeHtml(documentLabel)} wird geladen...</span>`;

    try {
        let response = null;
        try {
            response = await fetch(rawUrl);
        } catch (error) {
            if (!documentInfo.wiki) throw error;
        }
        if ((!response || !response.ok) && documentInfo.wiki) {
            response = await fetch(
                `https://raw.githubusercontent.com/MasterX185/Huette-Dangstetten/main/DOCUMENTATION/WIKI/${wikiPageInfo.file}`
            );
        }
        if (!response.ok) throw new Error(`${documentLabel} konnte nicht geladen werden.`);
        const markdownText = await response.text();
        if (supportDocumentRequests.get(containerId) !== requestId) return;
        container.innerHTML = renderMarkdownToHtml(markdownText);
    } catch (err) {
        if (supportDocumentRequests.get(containerId) !== requestId) return;
        container.innerHTML = `
            <p style="color: var(--danger);">Fehler beim Laden von ${escapeHtml(documentLabel)}: ${escapeHtml(err.message)}</p>
            <p><a href="${githubUrl}" target="_blank" rel="noopener" style="color: var(--primary); font-weight: 600;">Direkt auf GitHub lesen</a></p>
        `;
    }
}

function selectSupportDocument(documentKey, wikiPage = activeWikiPage) {
    activeSupportDocument = SUPPORT_DOCUMENTS[documentKey] ? documentKey : 'help';
    activeWikiPage = WIKI_PAGES[wikiPage] ? wikiPage : 'Home';
    document.querySelectorAll('[data-support-document]').forEach(button => {
        const isSelected = button.dataset.supportDocument === activeSupportDocument;
        button.classList.toggle('active', isSelected);
        button.setAttribute('aria-pressed', String(isSelected));
    });
    const pagePicker = document.getElementById('help-wiki-page-picker');
    pagePicker?.classList.toggle('hidden', activeSupportDocument !== 'wiki');
    const pageSelect = document.getElementById('help-wiki-page-select');
    if (pageSelect) pageSelect.value = activeWikiPage;
    loadGitHubReadme('github-readme-container', activeSupportDocument, activeWikiPage);
}

document.querySelectorAll('[data-support-document]').forEach(button => {
    button.addEventListener('click', () => {
        selectSupportDocument(button.dataset.supportDocument);
    });
});

document.getElementById('help-wiki-page-select')?.addEventListener('change', event => {
    if (activeSupportDocument === 'wiki') {
        selectSupportDocument('wiki', event.target.value);
    }
});

const PORTAL_TOUR_STEPS = [
    {
        target: '#home-unread-count',
        tab: 'home',
        eyebrow: 'STARTSEITE',
        title: 'Willkommen im HüttenPortal',
        description: 'Diese Zahl zeigt neue Nachrichten. Die weiteren Karten auf der Startseite geben dir einen Überblick über Einladungen, Termine und Gutscheine.'
    },
    {
        target: '#tab-invite-content > header',
        tab: 'invite',
        eyebrow: 'HÜTTENFESTE',
        title: 'Einladungen',
        description: 'Im Bereich „Einladungen“ findest du Termine und kannst deine Teilnahme rückmelden. Du erreichst ihn über die Hauptnavigation.'
    },
    {
        target: '#invitations-list',
        tab: 'invite',
        eyebrow: 'DEINE EINLADUNGEN',
        title: 'Zu- oder absagen',
        description: 'Hier erscheinen deine aktiven Einladungen. Öffne eine Einladung, um Details und Standort zu sehen und zu- oder abzusagen.'
    },
    {
        target: '#chat-sidebar .chat-sidebar-header',
        tab: 'chat',
        eyebrow: 'AUSTAUSCH',
        title: 'Chat',
        description: 'Hier wählst du den Hüttenchat, Gruppenkanäle oder Direktnachrichten aus. Den Chat öffnest du über die Hauptnavigation.'
    },
    {
        target: '#tab-profile-content > .card > h3',
        tab: 'profile',
        eyebrow: 'PERSÖNLICHES',
        title: 'Einstellungen und Profil',
        description: 'Unter „Einstellungen“ passt du dein Profil, das Design, die Navigation und deine Benachrichtigungen an.'
    },
    {
        target: '#menu-help-btn',
        tab: 'help',
        menu: true,
        eyebrow: 'HILFE',
        title: 'Hilfe und Anleitungen',
        description: 'Die Hilfe erreichst du im Seitenmenü. Dort findest du die Benutzerhilfe und das ausführliche Wiki.'
    },
    {
        target: '#show-project-wiki-button',
        tab: 'help',
        eyebrow: 'WISSEN',
        title: 'Das Wiki öffnen',
        description: 'Wechsle hier zum GitHub-Wiki, wenn du ausführliche Anleitungen zu den Portalbereichen brauchst.'
    },
    {
        target: '#help-wiki-page-select',
        tab: 'help',
        document: 'wiki',
        eyebrow: 'WIKI',
        title: 'Zwischen Wiki-Seiten wechseln',
        description: 'Mit dieser Auswahl wechselst du gezielt zwischen den Themen – zum Beispiel Finanzen, Getränken, Auszeichnungen und Administration.'
    }
];

function maybeStartPortalTour() {
    if (portalTourStarted || currentUserData?.onboardingCompleted !== false) return;
    const newsletterDialog = document.getElementById('registration-newsletter-dialog');
    const registrationDialog = document.getElementById('registration-voucher-dialog');
    if (newsletterDialog?.open || registrationDialog?.open) return;
    portalTourStarted = true;
    portalTourIndex = 0;
    document.body.classList.add('portal-tour-active');
    document.getElementById('portal-tour-backdrop')?.classList.remove('hidden');
    document.getElementById('portal-tour-pointer')?.classList.remove('hidden');
    document.getElementById('portal-tour')?.classList.remove('hidden');
    void renderPortalTourStep();
    document.getElementById('portal-tour-next')?.focus();
}

function nextPortalTourFrame() {
    return new Promise(resolve => requestAnimationFrame(resolve));
}

function updatePortalTourPosition() {
    const target = portalTourHighlightedElement;
    const tour = document.getElementById('portal-tour');
    if (!target || !tour || tour.classList.contains('hidden')) return;

    const rect = target.getBoundingClientRect();
    const backdrop = document.getElementById('portal-tour-backdrop');
    const pointer = document.getElementById('portal-tour-pointer');
    if (!backdrop || !pointer) return;

    backdrop.style.setProperty('--tour-x', `${rect.left + rect.width / 2}px`);
    backdrop.style.setProperty('--tour-y', `${rect.top + rect.height / 2}px`);
    backdrop.style.setProperty(
        '--tour-radius',
        `${Math.min(190, Math.max(52, Math.max(rect.width, rect.height) * 0.62 + 20))}px`
    );
    tour.dataset.placement = rect.top + rect.height / 2 > window.innerHeight / 2
        ? 'top'
        : 'bottom';
    pointer.style.left = `${Math.max(24, Math.min(window.innerWidth - 24, rect.left + rect.width / 2))}px`;
    pointer.style.top = `${Math.max(8, rect.top - 36)}px`;
}

async function renderPortalTourStep() {
    const renderSequence = ++portalTourRenderSequence;
    const step = PORTAL_TOUR_STEPS[portalTourIndex];
    const tour = document.getElementById('portal-tour');
    if (!step || !tour) return;
    tour.style.left = '';
    tour.style.top = '';
    portalTourHighlightedElement?.classList.remove('portal-tour-highlight');
    portalTourHighlightedElement = null;
    if (step.tab) void openTab(step.tab, { markCurrentChatAsRead: false, historyMode: 'restore' });
    if (step.document) selectSupportDocument(step.document);
    setAppMenuOpen(step.menu === true);
    document.getElementById('portal-tour-progress').textContent =
        `${String(portalTourIndex + 1).padStart(2, '0')} / ${String(PORTAL_TOUR_STEPS.length).padStart(2, '0')}`;
    document.getElementById('portal-tour-eyebrow').textContent = step.eyebrow;
    document.getElementById('portal-tour-title').textContent = step.title;
    document.getElementById('portal-tour-description').textContent = step.description;
    document.getElementById('portal-tour-error').textContent = '';
    document.getElementById('portal-tour-back').disabled = portalTourIndex === 0;
    document.getElementById('portal-tour-next').textContent =
        portalTourIndex === PORTAL_TOUR_STEPS.length - 1 ? 'Einführung beenden' : 'Weiter';
    document.getElementById('portal-tour-progress-fill').style.width =
        `${((portalTourIndex + 1) / PORTAL_TOUR_STEPS.length) * 100}%`;
    const progressTrack = document.querySelector('.portal-tour-progress-track');
    progressTrack.setAttribute('aria-valuemax', String(PORTAL_TOUR_STEPS.length));
    progressTrack.setAttribute('aria-valuenow', String(portalTourIndex + 1));
    tour.setAttribute('aria-label', `Einführung: ${step.title}, Schritt ${portalTourIndex + 1} von ${PORTAL_TOUR_STEPS.length}`);

    await nextPortalTourFrame();
    if (renderSequence !== portalTourRenderSequence) return;
    const target = document.querySelector(step.target);
    if (!target || target.getClientRects().length === 0) {
        document.getElementById('portal-tour-error').textContent =
            'Dieser Bereich ist in deiner aktuellen Ansicht nicht eingeblendet. Du kannst trotzdem mit der Einführung fortfahren.';
        document.getElementById('portal-tour-pointer')?.classList.add('hidden');
        const backdrop = document.getElementById('portal-tour-backdrop');
        backdrop?.style.setProperty('--tour-x', '50vw');
        backdrop?.style.setProperty('--tour-y', '50vh');
        backdrop?.style.setProperty('--tour-radius', '0px');
        return;
    }

    target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    portalTourHighlightedElement = target;
    target.classList.add('portal-tour-highlight');
    await nextPortalTourFrame();
    if (renderSequence !== portalTourRenderSequence) return;
    updatePortalTourPosition();
    document.getElementById('portal-tour-pointer')?.classList.remove('hidden');
}

async function finishPortalTour() {
    if (!auth.currentUser || !currentUserData) return;
    const nextButton = document.getElementById('portal-tour-next');
    const skipButton = document.getElementById('portal-tour-skip');
    nextButton.disabled = true;
    skipButton.disabled = true;
    try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), { onboardingCompleted: true });
        currentUserData.onboardingCompleted = true;
        document.getElementById('portal-tour')?.classList.add('hidden');
        document.getElementById('portal-tour-backdrop')?.classList.add('hidden');
        document.getElementById('portal-tour-pointer')?.classList.add('hidden');
        document.body.classList.remove('portal-tour-active');
        portalTourHighlightedElement?.classList.remove('portal-tour-highlight');
        portalTourHighlightedElement = null;
        setAppMenuOpen(false);
        if (history.state?.huettenPortal) {
            history.replaceState(
                { ...history.state, tab: currentAppTab, overlay: null },
                '',
                location.href
            );
        }
    } catch (error) {
        console.error('Einführung konnte nicht gespeichert werden:', error);
        document.getElementById('portal-tour-error').textContent =
            `Dein Fortschritt konnte nicht gespeichert werden: ${error.message}`;
        nextButton.disabled = false;
        skipButton.disabled = false;
    }
}

document.getElementById('portal-tour-next')?.addEventListener('click', () => {
    if (portalTourIndex === PORTAL_TOUR_STEPS.length - 1) {
        void finishPortalTour();
        return;
    }
    portalTourIndex += 1;
    void renderPortalTourStep();
});
document.getElementById('portal-tour-back')?.addEventListener('click', () => {
    if (portalTourIndex === 0) return;
    portalTourIndex -= 1;
    void renderPortalTourStep();
});
document.getElementById('portal-tour-skip')?.addEventListener('click', () => {
    void finishPortalTour();
});
document.getElementById('registration-voucher-dialog')?.addEventListener('close', maybeStartPortalTour);
window.addEventListener('resize', updatePortalTourPosition);
window.addEventListener('scroll', updatePortalTourPosition, { passive: true });
document.addEventListener('keydown', event => {
    const tour = document.getElementById('portal-tour');
    if (!portalTourStarted || !tour || tour.classList.contains('hidden')) return;
    if (event.key === 'Escape') {
        event.preventDefault();
        void finishPortalTour();
        return;
    }
    if (event.key === 'Tab') {
        const focusable = [...tour.querySelectorAll('button:not(:disabled)')];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
        }
    }
});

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

async function verifyRegistrationRecaptcha() {
    const recaptcha = await loadRegistrationRecaptcha();
    const captchaToken = await new Promise((resolve, reject) => {
        recaptcha.ready(async () => {
            try {
                resolve(await recaptcha.execute(RECAPTCHA_SITE_KEY, { action: 'register' }));
            } catch {
                reject(new Error('Die CAPTCHA-Sicherheitsprüfung konnte nicht gestartet werden. Bitte versuche es erneut.'));
            }
        });
    });
    const response = await fetch(RECAPTCHA_VERIFY_WORKER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: captchaToken })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success !== true) {
        throw new Error(result.error || 'Die Sicherheitsprüfung war nicht erfolgreich. Bitte versuche es erneut.');
    }
}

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

    authSubmitBtn.disabled = true;
    try {
        if (isRegistering) {
            if (!name) { 
                authMessage.innerText = 'Bitte Namen eingeben.'; 
                return; 
            }
            authMessage.style.color = 'var(--text-muted)';
            authMessage.innerText = 'Sicherheitsprüfung läuft …';
            await verifyRegistrationRecaptcha();
            authMessage.style.color = 'var(--danger)';
            authMessage.innerText = '';
            const cred = await createUserWithEmailAndPassword(auth, email, password);
            await ensureUserDocument(cred.user, { name });
            await sendEmailVerification(cred.user);
            authMessage.style.color = 'var(--success)';
            authMessage.innerText = 'Account erstellt und du bist jetzt angemeldet. Bitte bestätige zusätzlich deine E-Mail-Adresse über den Link in deinem Posteingang.';
        } else {
            await signInWithEmailAndPassword(auth, email, password);
            await consumePendingGithubCredential(auth.currentUser);
        }
    } catch (error) {
        if (handleMfaSignInRequired(error)) return;
        authMessage.style.color = 'var(--danger)';
        const authErrors = {
            'auth/too-many-requests': 'Zu viele Anfragen in kurzer Zeit. Bitte warte einige Minuten.',
            'auth/email-already-in-use': 'Diese E-Mail-Adresse wird bereits verwendet. Melde dich bitte an oder setze dein Passwort zurück.',
            'auth/invalid-email': 'Bitte gib eine gültige E-Mail-Adresse ein.',
            'auth/weak-password': 'Das Passwort ist zu schwach. Verwende mindestens 6 Zeichen.',
            'auth/operation-not-allowed': 'Die Registrierung mit E-Mail und Passwort ist derzeit nicht aktiviert. Bitte wende dich an den Support.',
            'auth/network-request-failed': 'Verbindung fehlgeschlagen. Prüfe deine Internetverbindung und versuche es erneut.',
            'auth/user-not-found': 'Für diese E-Mail-Adresse wurde kein Konto gefunden. Registriere dich zuerst.',
            'auth/wrong-password': 'E-Mail-Adresse oder Passwort ist nicht korrekt.',
            'auth/invalid-credential': 'E-Mail-Adresse oder Passwort ist nicht korrekt.'
        };
        authMessage.innerText = authErrors[error.code] || 'Fehler: ' + error.message;
    } finally {
        authSubmitBtn.disabled = false;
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

let pendingGithubCredential = null;
let pendingTotpSecret = null;
let pendingMfaResolver = null;
let pendingMfaHints = [];
let pendingMfaActionCompletion = null;

function setAuthStatusText(message, isSuccess = false) {
    if (authMessage) {
        authMessage.style.color = isSuccess ? 'var(--success)' : 'var(--danger)';
        authMessage.innerText = message;
    }
    if (message && auth.currentUser) {
        showRsvpToast(message, isSuccess ? 'success' : 'error');
    }
}

function setMfaStatus(message, isSuccess = false) {
    const status = document.getElementById('mfa-settings-status');
    if (!status) return;
    status.textContent = message;
    status.style.color = isSuccess ? 'var(--success)' : 'var(--text-muted)';
}

function showMfaChallenge(resolver, reauthentication = false) {
    pendingMfaResolver = resolver;
    pendingMfaHints = resolver.hints.filter(hint =>
        hint.factorId === TotpMultiFactorGenerator.FACTOR_ID);
    if (!pendingMfaHints.length) {
        pendingMfaResolver = null;
        pendingMfaHints = [];
        return false;
    }

    const factorSelect = document.getElementById('mfa-signin-factor');
    const factorField = document.getElementById('mfa-signin-factor-field');
    const modal = document.getElementById('mfa-signin-modal');
    const submitButton = document.querySelector('#mfa-signin-form button[type="submit"]');
    document.getElementById('mfa-signin-title').textContent = reauthentication
        ? 'Erneute Anmeldung bestätigen'
        : 'Zwei-Faktor-Code eingeben';
    submitButton.textContent = reauthentication ? 'Bestätigen und fortfahren' : 'Anmeldung bestätigen';
    factorSelect.innerHTML = pendingMfaHints.map((hint, index) =>
        `<option value="${index}">${escapeHtml(hint.displayName || `Authenticator ${index + 1}`)}</option>`
    ).join('');
    factorField.classList.toggle('hidden', pendingMfaHints.length < 2);
    document.getElementById('mfa-signin-status').textContent = reauthentication
        ? 'Gib den aktuellen Code ein, um die Kontoänderung zu bestätigen.'
        : '';
    document.getElementById('mfa-signin-code').value = '';
    modal.classList.remove('hidden');
    document.getElementById('mfa-signin-code').focus();
    return true;
}

function handleMfaSignInRequired(error) {
    if (error.code !== 'auth/multi-factor-auth-required') return false;
    try {
        const resolver = getMultiFactorResolver(auth, error);
        if (!showMfaChallenge(resolver)) {
            setAuthStatusText('Für dieses Konto ist ein nicht unterstützter zweiter Faktor eingerichtet. Bitte wende dich an den Support.');
        }
        return true;
    } catch (resolverError) {
        console.error('Zwei-Faktor-Anmeldung konnte nicht gestartet werden:', resolverError);
        setAuthStatusText(`Zwei-Faktor-Anmeldung konnte nicht gestartet werden: ${resolverError.message}`);
        return true;
    }
}

function mfaProviderLabel(providerId) {
    return ({
        password: 'Passwort',
        'google.com': 'Google',
        'github.com': 'GitHub'
    })[providerId] || '';
}

function renderMfaSettings(user = auth.currentUser) {
    const providerSelect = document.getElementById('mfa-reauth-provider');
    const passwordField = document.getElementById('mfa-reauth-password-field');
    const enrollButton = document.getElementById('mfa-enroll-button');
    const factorList = document.getElementById('mfa-factor-list');
    if (!user || !providerSelect || !factorList) return;

    const previousProvider = providerSelect.value;
    const providers = [...new Set(user.providerData.map(provider => provider.providerId))]
        .filter(providerId => mfaProviderLabel(providerId));
    providerSelect.innerHTML = providers.map(providerId =>
        `<option value="${providerId}">${mfaProviderLabel(providerId)}</option>`
    ).join('');
    providerSelect.value = providers.includes(previousProvider) ? previousProvider : providers[0] || '';
    passwordField.classList.toggle('hidden', providerSelect.value !== 'password');
    providerSelect.disabled = providers.length < 2;
    enrollButton.disabled = !user.emailVerified || !providers.length;

    const factors = multiFactor(user).enrolledFactors;
    factorList.innerHTML = factors.length
        ? `<p class="settings-hint">Aktive Faktoren</p>${factors.map(factor => `
            <div class="mfa-factor">
                <span>${escapeHtml(factor.displayName || 'Authenticator-App')}</span>
                <button type="button" class="small-btn btn-secondary" data-mfa-unenroll="${escapeHtml(factor.uid)}">Entfernen</button>
            </div>
        `).join('')}`
        : '<p class="settings-hint">Noch kein Authenticator eingerichtet.</p>';
    if (!user.emailVerified) {
        setMfaStatus('Bestätige zuerst deine E-Mail-Adresse, bevor du Zwei-Faktor-Authentifizierung einrichtest.');
    } else if (!providers.length) {
        setMfaStatus('Für diese Anmeldeart ist die erneute Bestätigung hier nicht verfügbar.');
    } else if (factors.length) {
        setMfaStatus('Zwei-Faktor-Authentifizierung ist für dieses Konto aktiv.', true);
    } else {
        setMfaStatus('Du kannst jetzt eine Authenticator-App als zweiten Faktor hinzufügen.');
    }
}

async function reauthenticateForMfa(user) {
    const reauthenticate = async () => {
        const providerId = document.getElementById('mfa-reauth-provider').value;
        let credential;
        if (providerId === 'password') {
            const password = document.getElementById('mfa-reauth-password').value;
            if (!password) throw new Error('Gib dein aktuelles Passwort ein.');
            credential = await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
        } else if (providerId === 'google.com') {
            const provider = new GoogleAuthProvider();
            provider.setCustomParameters({ prompt: 'select_account' });
            credential = await reauthenticateWithPopup(user, provider);
        } else if (providerId === 'github.com') {
            const provider = new GithubAuthProvider();
            provider.addScope('user:email');
            credential = await reauthenticateWithPopup(user, provider);
        } else {
            throw new Error('Die gewählte Anmeldeart wird für die Bestätigung nicht unterstützt.');
        }
        return credential.user;
    };

    return reauthenticateWithMfaChallenge(reauthenticate, error => new Promise((resolve, reject) => {
        let resolver;
        try {
            resolver = getMultiFactorResolver(auth, error);
        } catch (resolverError) {
            reject(resolverError);
            return;
        }
        pendingMfaActionCompletion = { resolve, reject };
        if (!showMfaChallenge(resolver, true)) {
            pendingMfaActionCompletion = null;
            reject(new Error('Für dieses Konto ist kein unterstützter Authenticator als zweiter Faktor eingerichtet.'));
        }
    }));
}

async function beginMfaEnrollment() {
    const user = auth.currentUser;
    if (!user) throw new Error('Melde dich zuerst an.');
    if (!user.emailVerified) throw new Error('Bestätige zuerst deine E-Mail-Adresse.');
    const reauthenticatedUser = await reauthenticateForMfa(user);
    const session = await multiFactor(reauthenticatedUser).getSession();
    pendingTotpSecret = await TotpMultiFactorGenerator.generateSecret(session);
    document.getElementById('mfa-secret-key').textContent = pendingTotpSecret.secretKey;
    document.getElementById('mfa-otpauth-uri').value =
        pendingTotpSecret.generateQrCodeUrl(reauthenticatedUser.email || 'Nutzer', 'HüttenPortal Dangstetten');
    document.getElementById('mfa-enrollment-code').value = '';
    document.getElementById('mfa-enrollment-panel').classList.remove('hidden');
    document.getElementById('mfa-enrollment-code').focus();
    setMfaStatus('Scanne oder übertrage den Schlüssel in deine Authenticator-App und bestätige anschließend einen aktuellen Code.');
}

async function confirmMfaEnrollment() {
    const code = document.getElementById('mfa-enrollment-code').value.trim();
    if (!pendingTotpSecret) throw new Error('Starte zuerst die Einrichtung des Authenticators.');
    if (!/^\d{6}$/.test(code)) throw new Error('Gib einen sechsstelligen Code ein.');
    const assertion = TotpMultiFactorGenerator.assertionForEnrollment(pendingTotpSecret, code);
    await multiFactor(auth.currentUser).enroll(assertion, 'Authenticator-App');
    pendingTotpSecret = null;
    document.getElementById('mfa-enrollment-panel').classList.add('hidden');
    document.getElementById('mfa-secret-key').textContent = '';
    document.getElementById('mfa-otpauth-uri').value = '';
    document.getElementById('mfa-reauth-password').value = '';
    renderMfaSettings();
    setMfaStatus('Authenticator wurde aktiviert. Ab der nächsten Anmeldung benötigst du den aktuellen Code.', true);
}

async function removeMfaFactor(factorUid) {
    const user = auth.currentUser;
    const factor = user && multiFactor(user).enrolledFactors.find(item => item.uid === factorUid);
    if (!factor) return;
    if (!window.confirm(`Den zweiten Faktor „${factor.displayName || 'Authenticator-App'}“ wirklich entfernen?`)) return;
    const reauthenticatedUser = await reauthenticateForMfa(user);
    const currentFactor = multiFactor(reauthenticatedUser).enrolledFactors.find(item => item.uid === factorUid);
    if (!currentFactor) throw new Error('Der zweite Faktor wurde nicht mehr gefunden. Lade die Kontoeinstellungen neu.');
    await multiFactor(reauthenticatedUser).unenroll(currentFactor);
    document.getElementById('mfa-reauth-password').value = '';
    renderMfaSettings();
    setMfaStatus('Zweiter Faktor wurde entfernt.', true);
}

document.getElementById('mfa-reauth-provider')?.addEventListener('change', event => {
    document.getElementById('mfa-reauth-password-field')?.classList.toggle('hidden', event.target.value !== 'password');
});

document.getElementById('mfa-enroll-button')?.addEventListener('click', async () => {
    try {
        await beginMfaEnrollment();
    } catch (error) {
        console.error('Authenticator-Einrichtung fehlgeschlagen:', error);
        setMfaStatus(`Authenticator-Einrichtung fehlgeschlagen: ${error.message}`);
    }
});

document.getElementById('mfa-confirm-enrollment-button')?.addEventListener('click', async () => {
    try {
        await confirmMfaEnrollment();
    } catch (error) {
        console.error('Authenticator konnte nicht aktiviert werden:', error);
        setMfaStatus(`Authenticator konnte nicht aktiviert werden: ${error.message}`);
    }
});

document.getElementById('mfa-factor-list')?.addEventListener('click', async event => {
    const button = event.target.closest('[data-mfa-unenroll]');
    if (!button) return;
    try {
        await removeMfaFactor(button.dataset.mfaUnenroll);
    } catch (error) {
        console.error('Zweiter Faktor konnte nicht entfernt werden:', error);
        setMfaStatus(`Zweiter Faktor konnte nicht entfernt werden: ${error.message}`);
    }
});

document.getElementById('mfa-signin-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    if (!pendingMfaResolver) return;
    const code = document.getElementById('mfa-signin-code').value.trim();
    if (!/^\d{6}$/.test(code)) {
        document.getElementById('mfa-signin-status').textContent = 'Gib einen sechsstelligen Code ein.';
        return;
    }
    const hint = pendingMfaHints[Number(document.getElementById('mfa-signin-factor').value) || 0];
    if (!hint) {
        document.getElementById('mfa-signin-status').textContent = 'Der gewählte Authenticator wurde nicht gefunden.';
        return;
    }
    try {
        const assertion = TotpMultiFactorGenerator.assertionForSignIn(hint.uid, code);
        const userCredential = await pendingMfaResolver.resolveSignIn(assertion);
        const completion = pendingMfaActionCompletion;
        pendingMfaActionCompletion = null;
        pendingMfaResolver = null;
        pendingMfaHints = [];
        document.getElementById('mfa-signin-modal').classList.add('hidden');
        document.getElementById('mfa-signin-title').textContent = 'Zwei-Faktor-Code eingeben';
        document.querySelector('#mfa-signin-form button[type="submit"]').textContent = 'Anmeldung bestätigen';
        completion?.resolve(userCredential.user);
    } catch (error) {
        console.error('Zwei-Faktor-Anmeldung fehlgeschlagen:', error);
        document.getElementById('mfa-signin-status').textContent =
            error.code === 'auth/invalid-verification-code'
                ? 'Der Code ist ungültig oder abgelaufen. Bitte versuche es mit dem aktuellen Code erneut.'
                : `Anmeldung fehlgeschlagen: ${error.message}`;
    }
});

document.getElementById('mfa-signin-cancel')?.addEventListener('click', () => {
    const completion = pendingMfaActionCompletion;
    pendingMfaActionCompletion = null;
    pendingMfaResolver = null;
    pendingMfaHints = [];
    document.getElementById('mfa-signin-modal').classList.add('hidden');
    document.getElementById('mfa-signin-title').textContent = 'Zwei-Faktor-Code eingeben';
    document.querySelector('#mfa-signin-form button[type="submit"]').textContent = 'Anmeldung bestätigen';
    completion?.reject(new Error('Erneute Anmeldung wurde abgebrochen.'));
});

async function consumePendingGithubCredential(user = auth.currentUser) {
    if (!user || !pendingGithubCredential) return false;

    const credentialToLink = pendingGithubCredential;
    try {
        await linkWithCredential(user, credentialToLink);
        pendingGithubCredential = null;
        await ensureUserDocument(user);
        setAuthStatusText('GitHub-Konto wurde erfolgreich mit deinem bestehenden Konto verknüpft.', true);
        return true;
    } catch (error) {
        if (error.code === 'auth/credential-already-in-use') {
            pendingGithubCredential = null;
            setAuthStatusText('Dieses GitHub-Konto ist bereits mit einem anderen Nutzerkonto verknüpft.');
        } else if (error.code === 'auth/provider-already-linked') {
            pendingGithubCredential = null;
            setAuthStatusText('GitHub ist bereits mit diesem Konto verknüpft.', true);
        } else {
            setAuthStatusText(`GitHub-Verknüpfung fehlgeschlagen: ${error.message}`);
        }
        return false;
    }
}

async function linkGithubToCurrentUser() {
    if (authMessage) authMessage.innerText = '';

    if (!auth.currentUser) {
        setAuthStatusText('Bitte melde dich zuerst mit deinem bestehenden Konto (z. B. Google oder E-Mail) an, um GitHub zu verknüpfen.');
        return;
    }

    if (pendingGithubCredential) {
        await consumePendingGithubCredential(auth.currentUser);
        return;
    }

    try {
        const provider = new GithubAuthProvider();
        provider.addScope('user:email');
        const result = await linkWithPopup(auth.currentUser, provider);
        await ensureUserDocument(result.user);
        setAuthStatusText('GitHub-Konto erfolgreich verknüpft.', true);
    } catch (error) {
        if (error.code === 'auth/credential-already-in-use') {
            setAuthStatusText('Dieses GitHub-Konto ist bereits mit einem anderen Nutzerkonto verknüpft.');
        } else {
            setAuthStatusText(`GitHub-Verknüpfung fehlgeschlagen: ${error.message}`);
        }
    }
}

async function signInWithProvider(provider, providerName) {
    if (authMessage) authMessage.innerText = '';
    try {
        await verifyRegistrationRecaptcha();
    } catch (error) {
        setAuthStatusText(error.message);
        return;
    }
    try {
        const result = await signInWithPopup(auth, provider);
        await ensureUserDocument(result.user);
        await consumePendingGithubCredential(result.user);
    } catch (error) {
        if (handleMfaSignInRequired(error)) return;
        if (error.code === 'auth/account-exists-with-different-credential') {
            const email = error.customData?.email;
            pendingGithubCredential = provider instanceof GithubAuthProvider
            ? GithubAuthProvider.credentialFromError(error)
            : null;
            const methods = email ? await fetchSignInMethodsForEmail(auth, email) : [];
            const hint = methods.length ? ` (${methods.join(', ')})` : '';
            setAuthStatusText(
                `Für ${email || 'diese E-Mail'} existiert bereits ein Konto${hint}. Melde dich jetzt damit an – GitHub wird danach automatisch verknüpft.`
            );
            return;
        }
        if (error.code === 'auth/popup-blocked' || error.code === 'auth/popup-closed-by-user') {
            setAuthStatusText('Anmeldefenster wurde blockiert oder geschlossen. Bitte Popups und Werbeblocker (z. B. AdGuard) für diese Seite erlauben.');
            try {
                await signInWithRedirect(auth, provider);
            } catch (redirectErr) {
                setAuthStatusText(`${providerName}-Anmeldung fehlgeschlagen: ${redirectErr.message}`);
            }
        } else {
            setAuthStatusText(`${providerName}-Anmeldung fehlgeschlagen: ${error.message}`);
        }
    }
}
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
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <input
                    id="admin-request-message-input"
                    type="text"
                    placeholder="Nachricht an ${escapeHtml(request.name)} schreiben..."
                    style="flex:1; min-width:180px;"
                >
                <button id="admin-request-message-btn" class="small-btn" type="button">
                    Senden
                </button>
            </div>
                
            <div style="display:flex; justify-content:flex-end; margin-top:12px;">
                <button
                    id="admin-request-delete-btn"
                    class="small-btn btn-danger"
                    type="button">
                    Anfrage löschen
                </button>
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



    document.getElementById('admin-request-delete-btn').onclick = async () => {
    const deleteBtn = document.getElementById('admin-request-delete-btn');

    if (!confirm('Diese Event-Anfrage wirklich endgültig löschen?')) {
        return;
    }

    deleteBtn.disabled = true;
    deleteBtn.textContent = 'Wird gelöscht...';

    try {
        await eventRequestApi({
            action: 'admin-delete',
            requestId
        }, true);

        activeAdminEventRequest = null;

        document.getElementById('admin-event-request-detail').innerHTML =
            '<em>Die Event-Anfrage wurde gelöscht.</em>';

        await loadAdminEventRequests();

    } catch (error) {
        alert('Löschen fehlgeschlagen: ' + error.message);

        deleteBtn.disabled = false;
        deleteBtn.textContent = 'Anfrage löschen';
    }
};

messages.scrollTop = messages.scrollHeight;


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

function resumeOfflinePortalSync() {
    if (!auth.currentUser || navigator.onLine === false) return;
    void syncPendingWrites(db)
        .then(() => refreshCachedReads(db))
        .catch(error => console.warn('Offline-Daten konnten beim Fortsetzen nicht synchronisiert werden:', error));
}

window.addEventListener('pageshow', resumeOfflinePortalSync);
window.addEventListener('online', resumeOfflinePortalSync);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') resumeOfflinePortalSync();
});

onAuthStateChanged(auth, async (user) => {
    try {
        if (user) {
            updateState({ user });
            observedAuthenticatedUid = user.uid;
            guestRequestSection.classList.add('hidden');
            const cachedProfile = await getDocFromCache(doc(db, 'users', user.uid));
            if (auth.currentUser?.uid !== user.uid) return;
            if (cachedProfile?.exists()) {
                currentUserData = cachedProfile.data();
                currentUserProfileUid = user.uid;
                updateState({ profile: currentUserData });
                void ensureUserDocument(user).then(profile => {
                    if (auth.currentUser?.uid !== user.uid) return;
                    currentUserData = profile;
                    currentUserProfileUid = user.uid;
                    updateState({ profile });
                    updateUIForCurrentUser();
                }).catch(error => console.warn('Gespeichertes Portalprofil wird offline verwendet:', error.message));
            } else {
                try {
                    currentUserData = await ensureUserDocument(user);
                    if (auth.currentUser?.uid !== user.uid) return;
                    currentUserProfileUid = user.uid;
                } catch (error) {
                    console.error('Nutzerprofil konnte nach der Anmeldung nicht geladen werden:', error);
                    try {
                        const cachedProfile = await getDoc(doc(db, 'users', user.uid));
                        if (auth.currentUser?.uid !== user.uid) return;
                        if (!cachedProfile.exists() || !cachedProfile.metadata.fromCache) throw error;
                        currentUserData = cachedProfile.data();
                        currentUserProfileUid = user.uid;
                    } catch {
                        authMessage.style.color = 'var(--danger)';
                        authMessage.innerText = 'Du bist angemeldet, aber dein gespeichertes Portalprofil ist auf diesem Gerät nicht verfügbar. Öffne das Portal einmal mit Internetverbindung, damit der Offlinezugriff eingerichtet wird.';
                        authSection.classList.remove('hidden');
                        appSection.classList.add('hidden');
                        return;
                    }
                }
            }
            if (auth.currentUser?.uid !== user.uid) return;
            updateState({ profile: currentUserData });
            void getPendingMutationCount(user.uid).then(count => {
                window.dispatchEvent(new CustomEvent('portal:pending-write-count', { detail: { uid: user.uid, count } }));
            });
            await consumePendingGithubCredential(user);
            renderMfaSettings(user);
            startPresenceTracking(user);
            applyDesign(currentUserData.design || DEFAULT_DESIGN);
            applyBrandDesign(currentUserData.logoDesign || DEFAULT_BRAND_DESIGN);
            void syncNativeAppIcon(currentUserData.logoDesign || DEFAULT_BRAND_DESIGN).catch(error => {
                console.error('Android-App-Symbol konnte nicht synchronisiert werden:', error);
            });
            authSection.classList.add('hidden');
            appSection.classList.remove('hidden');
            updateUIForCurrentUser();
            initApp();
            void syncPendingWrites(db).then(() => refreshCachedReads(db));
            await handleRSVPFromURL();
            maybeStartPortalTour();
        } else {
            clearState();
            if (observedAuthenticatedUid) await clearOfflineUserCache(observedAuthenticatedUid);
            observedAuthenticatedUid = null;
            currentUserProfileUid = null;
            nativePushRegistrationUid = null;
            nativePushSigningOutUid = null;
            if (guestRequestSession) return;
            currentUserData = null;
            applyBrandDesign(DEFAULT_BRAND_DESIGN);
            profileAvatarEditorDirty = false;
            profileAvatarEditorUserId = null;
            profileAvatarEditorSyncedConfig = null;
            calendarFeedUrl = '';
            if (calendarFeedUrlInput) calendarFeedUrlInput.value = '';
            calendarFeedOpenLink?.removeAttribute('href');
            calendarFeedModal?.classList.add('hidden');
            invitationsCache = {};
            calendarEventsCache = {};
            invitationSnapshotSources = new Map();
            closeCalendarEventForm();
            closeCalendarEventDetails();
            renderHomeCalendar();
            assistantActiveRequestController?.abort('user-logout');
            assistantActiveRequestController = null;
            assistantThreads = [];
            assistantActiveThreadId = '';
            assistantPendingAction = null;
            document.getElementById('ai-assistant-modal')?.classList.add('hidden');
            assistantMessagesElement?.replaceChildren();
            assistantThreadList?.replaceChildren();
            portalTourStarted = false;
            portalTourHighlightedElement?.classList.remove('portal-tour-highlight');
            portalTourHighlightedElement = null;
            document.getElementById('portal-tour')?.classList.add('hidden');
            document.getElementById('portal-tour-backdrop')?.classList.add('hidden');
            document.getElementById('portal-tour-pointer')?.classList.add('hidden');
            document.body.classList.remove('portal-tour-active');
            pendingTotpSecret = null;
            homePendingInvitations = [];
            homeUpcomingEvents = [];
            homeInvitedEvents = [];
            if (homeFestivalCountdownTimer) clearInterval(homeFestivalCountdownTimer);
            homeFestivalCountdownTimer = null;
            homeFestivalCountdownKey = '';
            document.getElementById('home-festival-countdown')?.classList.add('hidden');
            homeInvitationError = '';
            activeHomeAnnouncement = null;
            renderHomeAnnouncement();
            homeAttendedFestivalCount = null;
            homeInvitationRequestId++;
            applyNavigationMode(false);
            leaderboardEventsList = [];
            drinkCatalog = [];
            flatRatesList = [];
            drinkEntriesList = [];
            achievementDefinitionsList = [];
            userAchievementAwardsList = [];
            ownAchievementVouchers = [];
            ownRegistrationVoucher = null;
            beverageAuditLogs = [];
            appInitialized = false;
            stopAllListeners();
            authSection.classList.remove('hidden');
            appSection.classList.add('hidden');
        }
    } catch (error) {
        console.error('Portal konnte nicht vollständig geladen werden:', error);
        if (user && currentUserData) {
            authSection.classList.add('hidden');
            appSection.classList.remove('hidden');
            showRsvpToast(`Einige Inhalte konnten nicht geladen werden: ${error.message || 'Verbindung fehlt'}`, 'info');
        } else {
            authMessage.style.color = 'var(--danger)';
            authMessage.innerText = `Portalstart fehlgeschlagen: ${error.message || 'Unbekannter Fehler'}. Bitte lade die Seite neu.`;
            authSection.classList.remove('hidden');
            appSection.classList.add('hidden');
        }
    } finally {
        hideLoadingScreen();
    }
});

function updateUIForCurrentUser() {
    if (!currentUserData) return;

    const homeGreetingName = document.getElementById('home-greeting-name');
    if (homeGreetingName) homeGreetingName.textContent = currentUserData.name || 'Nutzer';

    const nameEl = document.getElementById('user-display-name');
    const badgeEl = document.getElementById('header-user-badge');
    const roleBadge = document.getElementById('user-role-badge');

    if (nameEl) nameEl.innerText = currentUserData.name || 'Nutzer';
    if (badgeEl) badgeEl.innerText = currentUserData.name || 'Nutzer';

    const profileName = document.getElementById('profile-name-display');
    const profileAvatar = document.getElementById('user-profile-avatar');
    if (profileName) profileName.innerText = currentUserData.name || 'Profilbild';
    if (profileAvatar) profileAvatar.innerHTML = getAvatarMarkup(currentUserData);
    syncProfileAvatarControls(currentUserData.avatarConfig);

    const isAdmin = currentUserData.role === 'admin';
    menuEventRequestsBtn?.classList.toggle('hidden', !isAdmin);
    settingsAdminMenuItem?.classList.toggle('hidden', !isAdmin);
    if (!isAdmin) {
        if (settingsPanels.some(panel => panel.dataset.settingsPanel === 'admin' && !panel.classList.contains('hidden'))) closeSettingsDetail(false);
        closeAdminSettingsDetail(false);
    }
    const menuAdminPanelBtn = document.getElementById('menu-Admin-Panel-btn');
    menuAdminPanelBtn?.classList.toggle('hidden', !isAdmin);
    if (roleBadge) {
        roleBadge.innerText = isAdmin ? 'Admin' : 'User';
        roleBadge.className = isAdmin ? 'badge-admin' : 'badge-user';
    }

    const adminElements = [
        document.getElementById('admin-section'),
        document.getElementById('admin-invite-creator-card'),
        document.getElementById('home-calendar-create-event')
    ];

    adminElements.forEach(el => {
        if (el) {
            if (isAdmin) el.classList.remove('hidden');
            else el.classList.add('hidden');
        }
    });
    document.getElementById('blog-editor-nav-button')?.classList.toggle('hidden', !isAdmin);
    if (!isAdmin) setBlogView('list');

    renderProfileTags();
    renderNotificationSettings();
    renderAssistantChatContextPreference();
    applyNavigationMode(Boolean(currentUserData.bottomNavigation ?? DEFAULT_BOTTOM_NAVIGATION));
    const adminEmailControl = document.getElementById('admin-email-control');
    adminEmailControl?.classList.toggle('hidden', !isAdmin);
    document.getElementById('admin-push-control')?.classList.toggle('hidden', !isAdmin);
    document.getElementById('leaderboard-admin-controls')?.classList.toggle('hidden', !isAdmin);
    if (isAdmin) loadAdminEmailSetting();
    loadPushConfig();
    updateVerificationStatusUI();
}

const notificationPreferenceFields = {
    emailEnabled: 'notify-email-enabled',
    newsletter: 'notify-newsletter',
    calendarEvents: 'notify-calendar-events',
    blog: 'notify-blog',
    chat: 'notify-chat',
    invitations: 'notify-invitations',
    taskAssignments: 'notify-task-assignments',
    eventSummary: 'notify-event-summary',
    achievementAwards: 'notify-achievement-awards',
    eventRequests: 'notify-event-requests'
};

const pushPreferenceFields = {
    pushEnabled: 'notify-push-enabled',
    calendarEvents: 'notify-push-calendar-events',
    blog: 'notify-push-blog',
    chat: 'notify-push-chat',
    invitations: 'notify-push-invitations',
    taskAssignments: 'notify-push-task-assignments',
    eventSummary: 'notify-push-event-summary',
    achievementAwards: 'notify-push-achievement-awards',
    eventRequests: 'notify-push-event-requests'
};

function updatePushPermissionUI() {
    const statusEl = document.getElementById('push-permission-status');
    const enableBtn = document.getElementById('enable-push-btn');
    if (!statusEl) return;
    if (Capacitor.isNativePlatform()) {
        statusEl.style.color = 'var(--text-muted)';
        statusEl.innerText = currentUserData?.pushPreferences?.pushEnabled
            ? 'Native Android-Push ist aktiviert.'
            : 'Push kann in der Android-App über die Systemberechtigung aktiviert werden.';
        if (enableBtn) enableBtn.disabled = false;
        return;
    }
    if (!('Notification' in window)) {
        statusEl.innerText = 'Dieser Browser unterstützt keine Push-Benachrichtigungen.';
        if (enableBtn) enableBtn.disabled = true;
        return;
    }
    if (Notification.permission === 'granted') {
        statusEl.style.color = 'var(--success)';
        statusEl.innerText = 'Browser-Berechtigung erteilt ✓';
    } else if (Notification.permission === 'denied') {
        statusEl.style.color = 'var(--danger)';
        statusEl.innerText = 'In Browser-Einstellungen blockiert';
    } else {
        statusEl.style.color = 'var(--text-muted)';
        statusEl.innerText = 'Noch nicht aktiviert';
    }
}

function renderNotificationSettings() {
    const preferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(currentUserData?.notificationPreferences || {}) };
    Object.entries(notificationPreferenceFields).forEach(([key, id]) => {
        const checkbox = document.getElementById(id);
        if (checkbox) checkbox.checked = Boolean(preferences[key]);
    });
    setEmailNotificationOptionsEnabled(preferences.emailEnabled);

    const pushPrefs = { ...DEFAULT_PUSH_PREFERENCES, ...(currentUserData?.pushPreferences || {}) };
    Object.entries(pushPreferenceFields).forEach(([key, id]) => {
        const checkbox = document.getElementById(id);
        if (checkbox) checkbox.checked = Boolean(pushPrefs[key]);
    });
    setPushNotificationOptionsEnabled(pushPrefs.pushEnabled);
    updatePushPermissionUI();
}

function setEmailNotificationOptionsEnabled(enabled) {
    const options = document.getElementById('email-notification-options');
    if (options) {
        options.classList.toggle('notification-options-disabled', !enabled);
        options.setAttribute('aria-disabled', String(!enabled));
    }
    ['notify-newsletter', 'notify-calendar-events', 'notify-blog', 'notify-chat', 'notify-invitations', 'notify-task-assignments', 'notify-event-summary', 'notify-achievement-awards', 'notify-event-requests'].forEach(id => {
        const checkbox = document.getElementById(id);
        if (checkbox) checkbox.disabled = !enabled;
    });
}

function setPushNotificationOptionsEnabled(enabled) {
    const options = document.getElementById('push-notification-options');
    if (options) {
        options.classList.toggle('notification-options-disabled', !enabled);
        options.setAttribute('aria-disabled', String(!enabled));
    }
    ['notify-push-calendar-events', 'notify-push-blog', 'notify-push-chat', 'notify-push-invitations', 'notify-push-task-assignments', 'notify-push-event-summary', 'notify-push-achievement-awards', 'notify-push-event-requests'].forEach(id => {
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
    const status = document.getElementById('notification-status');
    try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), { notificationPreferences });
        currentUserData.notificationPreferences = notificationPreferences;
        if (status) status.innerText = 'E-Mail-Einstellungen gespeichert.';
    } catch (error) {
        if (status) status.innerText = `Einstellungen konnten nicht gespeichert werden: ${error.message}`;
        console.error('E-Mail-Benachrichtigungen konnten nicht gespeichert werden:', error);
    }
}

async function savePushPreferences({ showSuccess = true } = {}) {
    if (!auth.currentUser) return;
    const pushPreferences = {};
    Object.entries(pushPreferenceFields).forEach(([key, id]) => {
        pushPreferences[key] = Boolean(document.getElementById(id)?.checked);
    });
    const status = document.getElementById('push-notification-status');
    try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), { pushPreferences });
        currentUserData.pushPreferences = pushPreferences;
        if (status && showSuccess) status.innerText = 'Push-Einstellungen gespeichert.';
    } catch (error) {
        if (status) status.innerText = `Push-Einstellungen konnten nicht gespeichert werden: ${error.message}`;
        console.error('Push-Benachrichtigungen konnten nicht gespeichert werden:', error);
    }
}

async function registerPushServiceWorker() {
    if (!('serviceWorker' in navigator)) {
        throw new Error('Dieser Browser unterstützt keine Service Worker.');
    }
    if (pushServiceWorkerRegistration) return pushServiceWorkerRegistration;
    const serviceWorkerUrl = new URL('firebase-messaging-sw.js', document.baseURI);
    pushServiceWorkerRegistration = await navigator.serviceWorker.register(serviceWorkerUrl.href);
    return pushServiceWorkerRegistration;
}

async function showLocalWebNotification(title, body, data = {}) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
        const registration = await registerPushServiceWorker();
        if (registration && typeof registration.showNotification === 'function') {
            await registration.showNotification(title, {
                body,
                icon: '/favicon_io/android-chrome-192x192.png',
                badge: '/favicon_io/favicon-32x32.png',
                tag: data.tag || 'huettenportal-notification',
                data
            });
            return;
        }
        new Notification(title, {
            body,
            icon: '/favicon_io/android-chrome-192x192.png'
        });
    } catch (error) {
        console.warn('Lokale Browser-Benachrichtigung fehlgeschlagen:', error);
    }
}

async function initForegroundPushListener() {
    if (Capacitor.isNativePlatform()) return;
    if (foregroundPushInitialized) return;
    try {
        if (!(await isMessagingSupported())) return;
        const messaging = getPortalMessaging();
        foregroundPushInitialized = true;
        onMessage(messaging, (payload) => {
            const title = payload?.notification?.title || payload?.data?.title || 'HüttenPortal';
            const body = payload?.notification?.body || payload?.data?.body || 'Neue Benachrichtigung';
            showRsvpToast(`${title}: ${body}`, 'info');
            if (document.visibilityState !== 'visible' || !document.hasFocus()) {
                showLocalWebNotification(title, body, payload?.data || {});
            }
        });
    } catch (error) {
        console.warn('Foreground-Push-Listener nicht aktiv:', error);
    }
}

async function enableWebPushNotifications() {
    const status = document.getElementById('push-notification-status');
    if (!('Notification' in window)) {
        if (status) status.innerText = 'Dieser Browser unterstützt keine Push-Benachrichtigungen.';
        return false;
    }
    try {
        const permission = await Notification.requestPermission();
        updatePushPermissionUI();
        if (permission !== 'granted') {
            if (status) status.innerText = 'Push-Berechtigung wurde nicht erteilt.';
            const masterCheckbox = document.getElementById('notify-push-enabled');
            if (masterCheckbox) {
                masterCheckbox.checked = false;
                setPushNotificationOptionsEnabled(false);
            }
            return false;
        }

        const registration = await registerPushServiceWorker();
        if (!(await loadPushConfig())) return false;
        const vapidKey = getEffectiveVapidKey();
        if (!vapidKey) {
            if (status) status.innerText = 'Push nicht aktiviert: Ein Admin muss zuerst den öffentlichen VAPID-Schlüssel speichern.';
            return false;
        }
        if (!(await isMessagingSupported())) {
            if (status) status.innerText = 'Dieser Browser unterstützt kein Firebase Cloud Messaging.';
            return false;
        }

        const messaging = getPortalMessaging();
        const fcmToken = await getToken(messaging, {
            vapidKey,
            serviceWorkerRegistration: registration
        });
        if (!fcmToken || !auth.currentUser) {
            throw new Error('Firebase hat keinen Geräte-Token zurückgegeben.');
        }
        const existingTokens = Array.isArray(currentUserData?.pushTokens) ? currentUserData.pushTokens : [];
        const nextTokens = Array.from(new Set([fcmToken, ...existingTokens])).slice(0, 10);
        await updateDoc(doc(db, 'users', auth.currentUser.uid), { pushTokens: nextTokens });
        currentUserData.pushTokens = nextTokens;
        await initForegroundPushListener();

        const masterCheckbox = document.getElementById('notify-push-enabled');
        if (masterCheckbox) masterCheckbox.checked = true;
        setPushNotificationOptionsEnabled(true);
        await savePushPreferences();

        if (status) {
            status.innerText = 'Push aktiviert. Geräte-Token wurde gespeichert.';
        }
        return true;
    } catch (error) {
        console.error('Push-Aktivierung fehlgeschlagen:', error);
        if (status) status.innerText = `Push-Aktivierung fehlgeschlagen: ${error.message}`;
        return false;
    }
}

async function saveNativePushToken(token) {
    if (typeof token?.value === 'string' && token.value) nativeFcmToken = token.value;
    const uid = auth.currentUser?.uid;
    if (!nativeFcmToken || !uid || currentUserProfileUid !== uid || nativePushSigningOutUid === uid) return;
    const nextTokens = mergePushTokenForUser(uid, currentUserProfileUid, currentUserData?.pushTokens, nativeFcmToken);
    if (!nextTokens) return;
    try {
        await updateDoc(doc(db, 'users', uid), { pushTokens: nextTokens });
        if (auth.currentUser?.uid === uid && currentUserProfileUid === uid && currentUserData) currentUserData.pushTokens = nextTokens;
        const status = document.getElementById('push-notification-status');
        if (status) status.innerText = 'Native Push ist auf diesem Gerät registriert.';
    } catch (error) {
        console.error('Native Push-Token konnte nicht gespeichert werden:', error);
        const status = document.getElementById('push-notification-status');
        if (status) status.innerText = `Push-Token konnte nicht gespeichert werden: ${error.message}`;
    }
}

async function enableNativePushNotifications({ requestPermission = true } = {}) {
    const status = document.getElementById('push-notification-status');
    if (!Capacitor.isNativePlatform()) return false;
    if (isNativePushDisabledForBuild(import.meta.env)) {
        if (status) status.innerText = 'Native Push ist in dieser Debug-Version nicht verfügbar.';
        return false;
    }
    const userUid = auth.currentUser?.uid;
    if (!userUid) return false;
    try {
        const { PushNotifications } = await import('@capacitor/push-notifications');
        const installingListeners = !nativePushRegistrationPromise;
        if (!nativePushRegistrationPromise) {
            nativePushRegistrationPromise = registerNativePushNotifications(PushNotifications, {
                registration: token => {
                    if (token?.value) nativeFcmToken = token.value;
                    return saveNativePushToken(token);
                },
                registrationError: error => {
                    console.error('Native FCM-Registrierung fehlgeschlagen:', error);
                    if (status) status.innerText = `Native Push-Registrierung fehlgeschlagen: ${error?.error || 'Unbekannter Fehler'}`;
                },
                pushNotificationReceived: notification => {
                    const title = notification?.title || 'HüttenPortal';
                    const body = notification?.body || 'Neue Benachrichtigung';
                    showRsvpToast(`${title}: ${body}`, 'info');
                },
                pushNotificationActionPerformed: action => {
                    const data = action?.notification?.data || {};
                    const targetUrl = getSafeNotificationUrl(data.url || data.portal_url || '/', window.location.href);
                    if (targetUrl) window.location.assign(targetUrl);
                }
            }, { requestPermission }).catch(error => {
                nativePushRegistrationPromise = null;
                throw error;
            });
        }
        await nativePushRegistrationPromise;
        if (auth.currentUser?.uid !== userUid || currentUserProfileUid !== userUid) return false;
        if (!installingListeners && shouldRegisterNativePushForUser(nativePushRegistrationUid, userUid)) {
            await ensureNativePushPermission(PushNotifications, requestPermission);
            await PushNotifications.register();
        }
        nativePushRegistrationUid = userUid;
        if (nativeFcmToken) await saveNativePushToken({ value: nativeFcmToken });
        if (requestPermission) {
            const masterCheckbox = document.getElementById('notify-push-enabled');
            if (masterCheckbox) masterCheckbox.checked = true;
            setPushNotificationOptionsEnabled(true);
            await savePushPreferences({ showSuccess: false });
        }
        if (status) status.innerText = 'Push aktiviert. Gerät wird bei Firebase registriert …';
        return true;
    } catch (error) {
        console.error('Native Push-Aktivierung fehlgeschlagen:', error);
        if (status) status.innerText = `Native Push-Aktivierung fehlgeschlagen: ${error.message}`;
        return false;
    }
}

async function removeNativePushTokenForUser(uid) {
    if (!uid || currentUserProfileUid !== uid || !nativeFcmToken || !Array.isArray(currentUserData?.pushTokens)) return;
    const nextTokens = removePushToken(currentUserData.pushTokens, nativeFcmToken);
    if (nextTokens.length === currentUserData.pushTokens.length) return;
    await updateDoc(doc(db, 'users', uid), { pushTokens: nextTokens });
    if (auth.currentUser?.uid === uid && currentUserProfileUid === uid) currentUserData.pushTokens = nextTokens;
}

async function enablePushNotifications() {
    return Capacitor.isNativePlatform()
        ? enableNativePushNotifications({ requestPermission: true })
        : enableWebPushNotifications();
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

async function loadPushConfig() {
    if (!auth.currentUser) return false;
    if (Capacitor.isNativePlatform()) {
        if (currentUserData?.pushPreferences?.pushEnabled) {
            await enableNativePushNotifications({ requestPermission: false });
        }
        return true;
    }
    try {
        const snap = await getDoc(doc(db, 'appConfig', 'push'));
        loadedPushVapidKey = snap.exists() ? (snap.data()?.vapidKey || '').trim() : '';
        const input = document.getElementById('admin-vapid-key-input');
        if (input && currentUserData?.role === 'admin' && !input.value) {
            input.value = loadedPushVapidKey;
        }
        if (currentUserData?.pushPreferences?.pushEnabled && 'Notification' in window && Notification.permission === 'granted' && getEffectiveVapidKey()) {
            const registration = await registerPushServiceWorker();
            if (await isMessagingSupported()) {
                const fcmToken = await getToken(getPortalMessaging(), {
                    vapidKey: getEffectiveVapidKey(),
                    serviceWorkerRegistration: registration
                });
                if (fcmToken && auth.currentUser && !(currentUserData?.pushTokens || []).includes(fcmToken)) {
                    const nextTokens = Array.from(new Set([fcmToken, ...(currentUserData?.pushTokens || [])])).slice(0, 10);
                    await updateDoc(doc(db, 'users', auth.currentUser.uid), { pushTokens: nextTokens });
                    currentUserData.pushTokens = nextTokens;
                }
            }
        }
        return true;
    } catch (error) {
        console.warn('Push-Konfiguration konnte nicht geladen werden:', error?.message || error);
        const status = document.getElementById('push-notification-status');
        if (status) status.innerText = `Push-Konfiguration konnte nicht geladen werden: ${error.message}`;
        return false;
    }
}

document.getElementById('admin-save-vapid-btn')?.addEventListener('click', async () => {
    if (currentUserData?.role !== 'admin') return;
    const input = document.getElementById('admin-vapid-key-input');
    const status = document.getElementById('admin-vapid-status');
    const vapidKey = (input?.value || '').trim();
    try {
        await setDoc(doc(db, 'appConfig', 'push'), { vapidKey, updatedAt: serverTimestamp() }, { merge: true });
        loadedPushVapidKey = vapidKey;
        if (status) status.innerText = vapidKey ? 'VAPID-Schlüssel gespeichert.' : 'VAPID-Schlüssel entfernt.';
        if (vapidKey && currentUserData?.pushPreferences?.pushEnabled && 'Notification' in window && Notification.permission === 'granted') {
            await enableWebPushNotifications();
        }
    } catch (error) {
        if (status) status.innerText = `Fehler beim Speichern: ${error.message}`;
    }
});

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

['notify-newsletter', 'notify-blog', 'notify-chat', 'notify-invitations', 'notify-event-requests'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', saveNotificationPreferences);
});
document.getElementById('notify-email-enabled')?.addEventListener('change', (event) => {
    setEmailNotificationOptionsEnabled(event.target.checked);
    saveNotificationPreferences();
});

['notify-push-blog', 'notify-push-chat', 'notify-push-invitations', 'notify-push-event-requests'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', savePushPreferences);
});
document.getElementById('notify-push-enabled')?.addEventListener('change', async (event) => {
    const enabled = event.target.checked;
    setPushNotificationOptionsEnabled(enabled);
    if (enabled) {
        const activated = await enablePushNotifications();
        if (!activated) {
            event.target.checked = false;
            setPushNotificationOptionsEnabled(false);
            await savePushPreferences({ showSuccess: false });
        }
        return;
    }
    await savePushPreferences();
});
document.getElementById('enable-push-btn')?.addEventListener('click', enablePushNotifications);
document.getElementById('test-push-btn')?.addEventListener('click', async () => {
    const status = document.getElementById('push-notification-status');
    if (!auth.currentUser) return;
    if (!(await enablePushNotifications())) return;
    if (status) status.innerText = 'FCM-Test wird gesendet …';
    try {
        const result = await dispatchNotifications(
            auth.currentUser,
            'test',
            [auth.currentUser.uid],
            'HüttenPortal Test-Push',
            'Der Push-Versand über Firebase Cloud Messaging funktioniert.',
            { url: '/' }
        );
        if (result?.push > 0) {
            if (status) status.innerText = `FCM hat den Test an ${result.push} Gerät(e) übergeben.`;
        } else if (result?.pushErrors?.length) {
            const firstError = result.pushErrors[0];
            if (status) status.innerText = `FCM-Fehler (${firstError.code}): ${firstError.message}`;
        } else if (!result?.pushEnabledRecipients) {
            if (status) status.innerText = 'Der Worker sieht Push beim Nutzerkonto als deaktiviert. Bitte Push-Einstellungen speichern und erneut testen.';
        } else if (!result?.pushTargets) {
            if (status) status.innerText = 'Der Worker findet keinen Geräte-Token im Nutzerprofil. Bitte Push erneut aktivieren.';
        } else {
            if (status) status.innerText = 'FCM hat den Test nicht angenommen. Bitte Worker-Konfiguration prüfen.';
        }
    } catch (error) {
        console.error('FCM-Test fehlgeschlagen:', error);
        if (status) status.innerText = `FCM-Test fehlgeschlagen: ${error.message}`;
    }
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

document.getElementById('logout-btn')?.addEventListener('click', async () => {
    const uid = auth.currentUser?.uid;
    nativePushSigningOutUid = uid;
    try {
        await nativePushRegistrationPromise?.catch(() => {});
        if (uid) {
            try {
                await removeNativePushTokenForUser(uid);
            } catch (error) {
                console.warn('Native FCM-Token konnte vor dem Abmelden nicht entfernt werden:', error);
            }
        }
        await clearPresenceAndTypingBeforeSignOut();
        nativePushRegistrationUid = null;
        await signOut(auth);
    } finally {
        if (auth.currentUser?.uid === uid) nativePushSigningOutUid = null;
    }
});

document.getElementById('upload-profile-image-btn')?.addEventListener('click', async () => {
    const fileInput = document.getElementById('profile-image-file-input');
    const file = fileInput?.files?.[0];
    if (!file || !auth.currentUser) {
        alert('Bitte ein Bild oder unterstütztes Video auswählen.');
        return;
    }
    if (isSupportedImageFile(file) && file.size > 10 * 1024 * 1024) {
        alert('Profilbilder dürfen höchstens 10 MB groß sein.');
        return;
    }
    if (isSupportedVideoFile(file) && file.size > 50 * 1024 * 1024) {
        alert('Profilvideos dürfen höchstens 50 MB groß sein.');
        return;
    }
    if (!isSupportedImageFile(file) && !isSupportedVideoFile(file)) {
        alert('Erlaubt sind JPEG, PNG, WebP, GIF, AVIF sowie MP4, WebM, MOV und M4V.');
        return;
    }

    try {
        const result = isSupportedImageFile(file)
            ? await uploadImageToWorker(file, 'profile')
            : await uploadPrivateMedia(file, 'profile');
        const user = auth.currentUser;
        await updateDoc(doc(db, 'users', user.uid), { photoURL: result.url, avatarConfig: null });
        currentUserData.photoURL = result.url;
        currentUserData.avatarConfig = null;
        profileAvatarEditorDirty = false;
        usersList = usersList.map(profile => profile.id === user.uid ? { ...profile, photoURL: result.url, avatarConfig: null } : profile);
        updateUIForCurrentUser();
        updateChatRoomsList();
        renderUserDirectory();
        fileInput.value = '';
        alert('Profilbild erfolgreich gespeichert.');
    } catch (err) {
        alert('Fehler beim Speichern des Profilbilds: ' + err.message);
    }
});

function initApp() {
    if (appInitialized) return;
    appInitialized = true;
    initializeAppHistoryNavigation();
    initializePrivateImageLoader(() => {
        if (!auth.currentUser) throw new Error('Du musst angemeldet sein, um private Bilder zu laden.');
        return auth.currentUser.getIdToken();
    });
    loadInvitations();
    loadCalendarEvents();
    loadHomeAnnouncement();
    if (!Capacitor.isNativePlatform()) {
        void registerPushServiceWorker().catch(error => console.warn('Offline-Service-Worker konnte nicht registriert werden:', error));
    }
    if (currentUserData?.pushPreferences?.pushEnabled && 'Notification' in window && Notification.permission === 'granted') {
        registerPushServiceWorker().then(() => initForegroundPushListener());
    }
    void openTab(currentAppTab, { markCurrentChatAsRead: false, historyMode: 'restore' });
    warmOfflinePortalData();
}

function warmOfflinePortalData() {
    loadUsers();
    loadTags();
    loadBlogs();
    loadGalleryPhotos();
    loadDrinkLeaderboardData();
    if (currentUserData?.role === 'admin') {
        loadTemplates();
        loadLocations();
        warmOfflineAdminData();
    }
}

function warmOfflineAdminData() {
    const uid = auth.currentUser?.uid;
    if (!uid || currentUserData?.role !== 'admin') return;
    void warmAdminOfflineCache({
        uid,
        isCurrentUser: expectedUid => auth.currentUser?.uid === expectedUid,
        loadCollection: name => getDocs(collection(db, name)),
        loadDocument: (name, id) => getDoc(doc(db, name, id)),
        loadTaskCompletions: taskId => getDocs(collection(db, 'hutTasks', taskId, 'completions')),
        onError: (name, error) => console.warn(`Admin-Daten ${name} konnten nicht offline vorgeladen werden:`, error)
    });
}

function loadLeafletModule() {
    if (!leafletModulePromise) {
        leafletModulePromise = Promise.all([
            import('leaflet'),
            import('leaflet/dist/leaflet.css')
        ]).then(([leafletModule]) => leafletModule.default || leafletModule).catch(error => {
            leafletModulePromise = null;
            throw error;
        });
    }
    return leafletModulePromise;
}

function loadFlatpickrModule() {
    if (!flatpickrModulePromise) {
        flatpickrModulePromise = Promise.all([
            import('flatpickr'),
            import('flatpickr/dist/l10n/de.js'),
            import('flatpickr/dist/flatpickr.min.css')
        ]).then(([flatpickrModule, localeModule]) => ({
            flatpickr: flatpickrModule.default || flatpickrModule,
            germanLocale: localeModule.German
        })).catch(error => {
            flatpickrModulePromise = null;
            throw error;
        });
    }
    return flatpickrModulePromise;
}

async function initMap() {
    if (map || currentUserData?.role !== 'admin') return;
    const mapContainer = document.getElementById('map');
    if (!mapContainer) return;

    try {
        const L = await loadLeafletModule();
        const editorDisclosure = document.querySelector('.invite-editor-disclosure');
        if (map || !mapContainer.isConnected || !editorDisclosure?.open || currentUserData?.role !== 'admin') return;
        map = L.map('map').setView([47.5750, 8.2860], 14);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(map);
        setTimeout(() => map?.invalidateSize(), 200);
    } catch (error) {
        console.error('Kartenmodul konnte nicht geladen werden:', error);
    }
}

async function initFlatpickr() {
    const pickerEl = document.getElementById('datetime-picker');
    if (!pickerEl || pickerEl._flatpickr || currentUserData?.role !== 'admin') return;

    try {
        const { flatpickr, germanLocale } = await loadFlatpickrModule();
        if (pickerEl.isConnected && !pickerEl._flatpickr && currentUserData?.role === 'admin') {
            flatpickr(pickerEl, {
                enableTime: true,
                dateFormat: 'd.m.Y H:i',
                time_24hr: true,
                locale: germanLocale,
                defaultDate: new Date()
            });
        }
    } catch (error) {
        console.error('Datumsauswahl konnte nicht geladen werden:', error);
    }
}

document.querySelector('.invite-editor-disclosure')?.addEventListener('toggle', event => {
    if (!event.currentTarget.open || currentUserData?.role !== 'admin') return;
    void initMap();
    void initFlatpickr();
    setTimeout(() => map?.invalidateSize(), 200);
});

let loadingScreenHidden = false;

function setLoadingStatus(text) {
    const el = document.getElementById('loading-status-text');
    if (el && text) el.innerText = text;
}

function hideLoadingScreen() {
    if (loadingScreenHidden) return;
    loadingScreenHidden = true;

    const screen = document.getElementById('loading-screen');
    if (!screen) return;

    screen.classList.add('fade-out');
    setTimeout(() => {
        screen.classList.add('hidden');
    }, 280);
}

// Sicherheitsnetz, falls Netzwerk oder Auth ungewöhnlich lange dauert
setTimeout(() => {
    if (loadingScreenHidden) return;
    if (authMessage && !authMessage.innerText.trim()) {
        authMessage.style.color = 'var(--danger)';
        authMessage.innerText = 'Das Laden dauert ungewöhnlich lange. Prüfe deine Internetverbindung und lade die Seite neu.';
    }
    authSection?.classList.remove('hidden');
    appSection?.classList.add('hidden');
    hideLoadingScreen();
}, 8000);

function loadUsers() {
    if (usersListenerStarted) return;
    usersListenerStarted = true;
    const unsub = onSnapshot(collection(db, "users"), (snapshot) => {
        usersList = [];
        snapshot.forEach(docSnap => {
            const data = docSnap.data();
            if (auth.currentUser && docSnap.id === auth.currentUser.uid) {
                const previousRole = currentUserData?.role;
                currentUserData = data;
                updateState({ profile: data });
                updateUIForCurrentUser();
                if (previousRole !== currentUserData.role) loadCalendarEvents();
            }
            usersList.push({ id: docSnap.id, ...data });
        });
        if (auth.currentUser) updateState({ members: usersList });
        usersDataLoaded = true;
        renderDrinkLeaderboard();
        renderUserDirectory();
        if (currentUserData && currentUserData.role === 'admin') {
            renderUserChips();
            renderAdminUsers();
            renderCalendarEventAudienceOptions();
        }
        renderProfileTags();
        updateChatRoomsList();
        renderChatPresence();
        preloadOfflineChatMessages();
        if (currentAppTab === 'chat' && tagsDataLoaded) refreshHomeChatSubscriptions();
        renderHomeOverview();
    });
    activeUnsubscribes.push(unsub);
}

function loadTags() {
    if (tagsListenerStarted) return;
    tagsListenerStarted = true;
    const unsub = onSnapshot(collection(db, "tags"), (snapshot) => {
        tagsList = [];
        snapshot.forEach(docSnap => tagsList.push({ id: docSnap.id, ...docSnap.data() }));
        tagsDataLoaded = true;
        if (currentUserData && currentUserData.role === 'admin') {
            renderAdminTags();
            renderAdminUsers();
        }
        if (currentAppTab === 'profile') renderProfileTags();
        updateChatRoomsList();
        preloadOfflineChatMessages();
        if (currentAppTab === 'chat' && usersDataLoaded) refreshHomeChatSubscriptions();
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
    if (templatesListenerStarted) return;
    templatesListenerStarted = true;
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
    const privateImageMarkup = [];
    const privateMediaMarkup = [];
    const withImagePlaceholders = String(value || '').replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/gi, (match, alt, url) => {
        const placeholder = `%%HUETTEPRIVIMG${privateImageMarkup.length}TOKEN%%`;
        privateImageMarkup.push(`<img ${imageSourceAttribute(url)} alt="${escapeHtml(alt)}" loading="lazy">`);
        return placeholder;
    });
    const withMediaPlaceholders = withImagePlaceholders.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, (match, label, url) => {
        if (!isPrivateMediaUrl(url)) return match;
        const placeholder = `%%HUETTEPRIVMEDIA${privateMediaMarkup.length}TOKEN%%`;
        privateMediaMarkup.push(`<a data-private-media-link="${escapeHtml(url)}" href="#" aria-disabled="true" rel="noopener">${escapeHtml(label)}</a>`);
        return placeholder;
    });
    return escapeHtml(withMediaPlaceholders)
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, '<a href="$2" target="_blank" rel="noopener">$1</a>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/__(.+?)__/g, '<strong>$1</strong>')
        .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
        .replace(/_([^_\n]+)_/g, '<em>$1</em>')
        .replace(/~~(.+?)~~/g, '<del>$1</del>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\n/g, '<br>')
        .replace(/%%HUETTEPRIVIMG(\d+)TOKEN%%/g, (match, index) => privateImageMarkup[Number(index)] || '')
        .replace(/%%HUETTEPRIVMEDIA(\d+)TOKEN%%/g, (match, index) => privateMediaMarkup[Number(index)] || '');
}

function renderMarkdownToHtml(markdownText) {
    return renderMarkdownBlocks(markdownText, {
        formatInline: formatBlogInline,
        replaceTokens: replaceBlogTokens,
        escapeHtml
    });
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

function renderBlogInteractions(blogId) {
    const article = Array.from(document.querySelectorAll('#blog-list [data-blog-id]'))
        .find(item => item.dataset.blogId === blogId);
    const container = article?.querySelector('[data-blog-interactions]');
    if (!container) return;

    const draft = container.querySelector('textarea')?.value || '';
    const reactions = blogReactionStates.get(blogId) || [];
    const ownReaction = reactions.find(reaction => reaction.userId === auth.currentUser?.uid);
    const comments = blogCommentStates.get(blogId);
    const reactionButtons = blogReactionOptions.map(option => {
        const count = reactions.filter(reaction => reaction.reaction === option.id).length;
        const selected = ownReaction?.reaction === option.id;
        return `<button type="button" class="blog-reaction-button ${selected ? 'selected' : ''}" data-blog-reaction="${option.id}" aria-pressed="${selected}" aria-label="${option.label}: ${count}"><span aria-hidden="true">${option.emoji}</span><span>${count}</span></button>`;
    }).join('');
    const commentMarkup = comments === undefined
        ? '<p class="blog-comments-empty" role="status">Kommentare werden geladen …</p>'
        : comments.length
            ? comments.map(comment => {
                const author = usersList.find(user => user.id === comment.userId);
                const name = author?.name || author?.displayName || 'Mitglied';
                const date = activityDate(comment.createdAt);
                const canDelete = comment.userId === auth.currentUser?.uid || currentUserData?.role === 'admin';
                return `<article class="blog-comment">
                    <div class="blog-comment-heading"><strong>${escapeHtml(name)}</strong><time>${escapeHtml(date?.toLocaleString('de-DE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) || 'gerade eben')}</time>
                        ${canDelete ? `<button type="button" class="blog-comment-delete" data-blog-comment-delete="${escapeHtml(comment.id)}" aria-label="Kommentar von ${escapeHtml(name)} löschen">Löschen</button>` : ''}
                    </div>
                    <p>${escapeHtml(comment.text || '')}</p>
                </article>`;
            }).join('')
            : '<p class="blog-comments-empty" role="status">Noch keine Kommentare. Starte die Unterhaltung.</p>';

    container.innerHTML = `
        <div class="blog-reactions" aria-label="Reaktionen">${reactionButtons}</div>
        <div class="blog-comments">
            <h5>Kommentare${comments ? ` <span>(${comments.length})</span>` : ''}</h5>
            <div class="blog-comment-list">${commentMarkup}</div>
            <form class="blog-comment-form" data-blog-comment-form="${escapeHtml(blogId)}">
                <label class="sr-only" for="blog-comment-input-${escapeHtml(blogId)}">Kommentar</label>
                <textarea id="blog-comment-input-${escapeHtml(blogId)}" maxlength="1000" rows="2" placeholder="Schreibe einen Kommentar …" required>${escapeHtml(draft)}</textarea>
                <div class="blog-comment-form-footer"><small>Maximal 1.000 Zeichen</small><button type="submit" class="small-btn btn-secondary">Kommentieren</button></div>
                <span class="blog-comment-status" data-blog-comment-status role="status" aria-live="polite"></span>
            </form>
        </div>`;
}

function syncBlogInteractionSubscriptions(blogIds) {
    const visibleIds = new Set(blogIds);
    blogInteractionUnsubscribes.forEach((unsubscribes, blogId) => {
        if (visibleIds.has(blogId)) return;
        unsubscribes.forEach(unsubscribe => unsubscribe());
        blogInteractionUnsubscribes.delete(blogId);
        blogReactionStates.delete(blogId);
        blogCommentStates.delete(blogId);
    });
    visibleIds.forEach(blogId => {
        if (blogInteractionUnsubscribes.has(blogId)) return;
        const reactionsUnsubscribe = onSnapshot(
            collection(db, 'blogs', blogId, 'reactions'),
            snapshot => {
                blogReactionStates.set(blogId, snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() })));
                renderBlogInteractions(blogId);
            },
            error => console.error(`Blog-Reaktionen für ${blogId} konnten nicht geladen werden:`, error)
        );
        const commentsUnsubscribe = onSnapshot(
            query(collection(db, 'blogs', blogId, 'comments'), orderBy('createdAt', 'desc'), limit(25)),
            snapshot => {
                blogCommentStates.set(blogId, snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() })));
                renderBlogInteractions(blogId);
            },
            error => {
                console.error(`Blog-Kommentare für ${blogId} konnten nicht geladen werden:`, error);
                const status = document.querySelector(`#blog-list [data-blog-id="${CSS.escape(blogId)}"] [data-blog-comment-status]`);
                if (status) status.textContent = 'Kommentare konnten nicht geladen werden. Prüfe die aktualisierten Firestore-Regeln.';
            }
        );
        blogInteractionUnsubscribes.set(blogId, [reactionsUnsubscribe, commentsUnsubscribe]);
    });
}

function renderBlogList(snapshot) {
    latestBlogSnapshot = snapshot;
    renderHomeBlogActivity();
    const container = document.getElementById('blog-list');
    const status = document.getElementById('blog-list-status');
    if (!container || currentAppTab !== 'blog') return;
    if (status) status.innerText = '';
    container.replaceChildren();
    if (snapshot.empty) {
        container.innerHTML = '<p class="blog-empty-state" role="status">Es wurden noch keine Blogbeiträge veröffentlicht.</p>';
        syncBlogInteractionSubscriptions([]);
        return;
    }

    snapshot.forEach(docSnap => {
        const blog = docSnap.data();
        const createdAtDate = blog.createdAt?.toDate?.();
        const hasValidCreatedAt = createdAtDate instanceof Date && !Number.isNaN(createdAtDate.getTime());
        const createdAtText = hasValidCreatedAt
            ? createdAtDate.toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' })
            : 'Datum unbekannt';
        const article = document.createElement('article');
        article.className = 'card blog-article';
        article.dataset.blogId = docSnap.id;
        article.innerHTML = `
            <header class="blog-article-header">
                <div class="blog-article-heading">
                    <h3 class="blog-article-title">${escapeHtml(blog.title || 'Ohne Titel')}</h3>
                    <p class="blog-article-meta">Von ${escapeHtml(blog.author || 'Unbekannt')} <span aria-hidden="true">·</span> <time${hasValidCreatedAt ? ` datetime="${createdAtDate.toISOString()}"` : ''}>${escapeHtml(createdAtText)}</time></p>
                </div>
                ${currentUserData && currentUserData.role === 'admin' ? `
                    <div class="blog-admin-actions" role="group" aria-label="Beitragsverwaltung">
                        <button type="button" class="small-btn btn-secondary" onclick="window.editBlog('${docSnap.id}')">Bearbeiten</button>
                        <button type="button" class="small-btn delete-btn" onclick="window.deleteBlog('${docSnap.id}')">Löschen</button>
                    </div>
                ` : ''}
            </header>
            <div class="blog-preview blog-article-preview">
                <div class="blog-content">${renderBlogContent(blog.content)}</div>
            </div>
            <section class="blog-interactions" data-blog-interactions aria-label="Reaktionen und Kommentare"></section>
        `;
        container.appendChild(article);
    });
    syncBlogInteractionSubscriptions(snapshot.docs.map(docSnap => docSnap.id));
}

document.getElementById('blog-list')?.addEventListener('click', async event => {
    const reactionButton = event.target.closest('[data-blog-reaction]');
    const deleteButton = event.target.closest('[data-blog-comment-delete]');
    const article = event.target.closest('[data-blog-id]');
    if (!article || !auth.currentUser) return;

    if (reactionButton) {
        const reaction = reactionButton.dataset.blogReaction;
        if (!blogReactionOptions.some(option => option.id === reaction)) return;
        const reactionRef = doc(db, 'blogs', article.dataset.blogId, 'reactions', auth.currentUser.uid);
        const ownReaction = (blogReactionStates.get(article.dataset.blogId) || [])
            .find(item => item.userId === auth.currentUser.uid);
        try {
            if (ownReaction?.reaction === reaction) {
                await deleteDoc(reactionRef);
            } else {
                await setDoc(reactionRef, {
                    userId: auth.currentUser.uid,
                    reaction,
                    updatedAt: serverTimestamp()
                });
            }
        } catch (error) {
            const status = article.querySelector('[data-blog-comment-status]');
            if (status) status.textContent = `Reaktion konnte nicht gespeichert werden: ${error.message}`;
        }
        return;
    }

    if (deleteButton) {
        const comment = (blogCommentStates.get(article.dataset.blogId) || [])
            .find(item => item.id === deleteButton.dataset.blogCommentDelete);
        if (!comment || (comment.userId !== auth.currentUser.uid && currentUserData?.role !== 'admin')) return;
        try {
            await deleteDoc(doc(db, 'blogs', article.dataset.blogId, 'comments', comment.id));
        } catch (error) {
            const status = article.querySelector('[data-blog-comment-status]');
            if (status) status.textContent = `Kommentar konnte nicht gelöscht werden: ${error.message}`;
        }
    }
});

document.getElementById('blog-list')?.addEventListener('submit', async event => {
    const form = event.target.closest('[data-blog-comment-form]');
    if (!form) return;
    event.preventDefault();
    const blogId = form.dataset.blogCommentForm;
    const textarea = form.querySelector('textarea');
    const text = textarea?.value.trim() || '';
    const status = form.querySelector('[data-blog-comment-status]');
    const submitButton = form.querySelector('button[type="submit"]');
    if (!auth.currentUser || !currentUserData) {
        if (status) status.textContent = 'Bitte melde dich erneut an, um zu kommentieren.';
        return;
    }
    if (!text || text.length > 1000) {
        if (status) status.textContent = 'Kommentare müssen zwischen 1 und 1.000 Zeichen enthalten.';
        return;
    }
    if (submitButton) submitButton.disabled = true;
    if (status) status.textContent = 'Kommentar wird gespeichert …';
    try {
        await addDoc(collection(db, 'blogs', blogId, 'comments'), {
            userId: auth.currentUser.uid,
            text,
            createdAt: serverTimestamp()
        });
        const currentForm = Array.from(document.querySelectorAll('[data-blog-comment-form]'))
            .find(item => item.dataset.blogCommentForm === blogId);
        if (currentForm) {
            currentForm.querySelector('textarea').value = '';
            currentForm.querySelector('[data-blog-comment-status]').textContent = 'Kommentar veröffentlicht.';
        }
    } catch (error) {
        if (status) status.textContent = `Kommentar konnte nicht gespeichert werden: ${error.message}`;
    } finally {
        const currentForm = Array.from(document.querySelectorAll('[data-blog-comment-form]'))
            .find(item => item.dataset.blogCommentForm === blogId);
        if (currentForm) currentForm.querySelector('button[type="submit"]').disabled = false;
    }
});

async function refreshBlogList() {
    const blogQuery = query(collection(db, 'blogs'), orderBy('createdAt', 'desc'));
    renderBlogList(await getDocs(blogQuery));
}

async function refreshSavedBlogList() {
    try {
        await refreshBlogList();
    } catch (error) {
        const status = document.getElementById('blog-list-status');
        if (status) status.innerText = `Beitrag gespeichert, die Liste konnte aber nicht aktualisiert werden: ${error.message}`;
        console.error('Blogliste konnte nach dem Speichern nicht aktualisiert werden:', error);
    }
}

function loadBlogs() {
    if (blogsListenerStarted) {
        if (currentAppTab === 'blog' && latestBlogSnapshot) renderBlogList(latestBlogSnapshot);
        return;
    }
    blogsListenerStarted = true;
    const blogQuery = query(collection(db, "blogs"), orderBy("createdAt", "desc"));
    const unsub = onSnapshot(blogQuery, renderBlogList, error => {
        const status = document.getElementById('blog-list-status');
        if (status) status.innerText = `Blogbeiträge konnten nicht geladen werden: ${error.message}`;
        const homeList = document.getElementById('home-blog-list');
        if (homeList) homeList.innerHTML = '<span class="home-overview-empty" role="alert">Blogbeiträge konnten nicht geladen werden.</span>';
        console.error('Blogbeiträge konnten nicht geladen werden:', error);
    });
    activeUnsubscribes.push(unsub);
}

function setGalleryStatus(message, type = 'info') {
    const status = document.getElementById('gallery-upload-status');
    if (!status) return;
    status.textContent = message;
    status.dataset.type = type;
}

function renderGalleryPhotos() {
    const container = document.getElementById('gallery-photo-list');
    if (!container) return;
    const visiblePhotos = galleryPhotos.filter(photo => photo.uploadStatus === 'ready');
    const loadMoreButton = hasMoreGalleryPhotos || isLoadingOlderGalleryPhotos
        ? `<button type="button" class="btn-secondary gallery-load-more-button" data-gallery-load-more ${isLoadingOlderGalleryPhotos ? 'disabled' : ''}>${isLoadingOlderGalleryPhotos ? 'Ältere Medien werden geladen …' : 'Ältere Medien laden'}</button>`
        : '';
    if (!visiblePhotos.length) {
        container.innerHTML = `<p class="gallery-empty-state" role="status">Noch keine Medien. Teile das erste Fest-Highlight!</p>${loadMoreButton}`;
        container.querySelector('[data-gallery-load-more]')?.addEventListener('click', loadOlderGalleryPhotos);
        return;
    }

    container.innerHTML = `${visiblePhotos.map(photo => {
        const uploadedAt = photo.createdAt?.toDate?.();
        const canDelete = currentUserData?.role === 'admin' || photo.uploadedBy === auth.currentUser?.uid;
        const imageMarkup = isPrivateImageUrl(photo.imageUrl)
            ? `<img class="gallery-photo-image" ${imageSourceAttribute(photo.imageUrl)} alt="${escapeHtml(photo.caption || 'Foto aus dem HüttenPortal')}" loading="lazy">`
            : '';
        const mediaMarkup = renderPrivateMediaAttachment(
            photo.mediaUrl,
            photo.mediaName,
            photo.mediaType,
            String(photo.mediaType || '').startsWith('video/') ? 'gallery-photo-video' : 'gallery-file-link'
        );
        const contentMarkup = imageMarkup || mediaMarkup || '<p class="gallery-file-link">Medium nicht verfügbar.</p>';
        return `
            <article class="gallery-photo-card">
                ${contentMarkup}
                <div class="gallery-photo-details">
                    <strong>${escapeHtml(photo.caption || 'Ohne Bildunterschrift')}</strong>
                    <small>${escapeHtml(photo.eventName || 'Highlight')} · ${escapeHtml(photo.uploadedByName || 'Mitglied')}${uploadedAt ? ` · ${uploadedAt.toLocaleDateString('de-DE')}` : ''}</small>
                    ${canDelete ? `<button type="button" class="btn-secondary gallery-delete-button" data-gallery-delete="${escapeHtml(photo.id)}">Medium löschen</button>` : ''}
                </div>
            </article>
        `;
    }).join('')}${loadMoreButton}`;
    container.querySelector('[data-gallery-load-more]')?.addEventListener('click', loadOlderGalleryPhotos);
}

function loadGalleryPhotos() {
    if (galleryListenerStarted) return;
    galleryListenerStarted = true;
    galleryPhotos = [];
    galleryOlderPhotos = [];
    galleryPageCursor = null;
    hasMoreGalleryPhotos = false;
    galleryHasLoadedOlderPages = false;
    const photosQuery = query(
        collection(db, 'galleryPhotos'),
        orderBy('createdAt', 'desc'),
        limit(30)
    );
    const unsubscribe = onSnapshot(photosQuery, snapshot => {
        const latestPhotos = snapshot.docs
            .map(photoDoc => ({ id: photoDoc.id, ...photoDoc.data() }))
            .filter(photo => photo.uploadStatus === 'ready');
        const uniquePhotos = new Map([...galleryOlderPhotos, ...latestPhotos].map(photo => [photo.id, photo]));
        galleryPhotos = [...uniquePhotos.values()]
            .sort((first, second) =>
                (second.createdAt?.toDate?.().getTime() || 0) - (first.createdAt?.toDate?.().getTime() || 0)
            );
        if (!galleryHasLoadedOlderPages) {
            galleryPageCursor = snapshot.docs.at(-1) || null;
            hasMoreGalleryPhotos = snapshot.size === 30;
        }
        renderGalleryPhotos();
    }, error => {
        const container = document.getElementById('gallery-photo-list');
        if (container) {
            const errorState = document.createElement('p');
            errorState.className = 'gallery-empty-state';
            errorState.setAttribute('role', 'alert');
            errorState.textContent = `Fotoalbum konnte nicht geladen werden: ${error.message}`;
            container.replaceChildren(errorState);
        }
        setGalleryStatus(`Fotoalbum konnte nicht geladen werden: ${error.message}`, 'error');
        console.error('Fotoalbum konnte nicht geladen werden:', error);
    });
    activeUnsubscribes.push(unsubscribe);
}

async function loadOlderGalleryPhotos() {
    if (!galleryPageCursor || !hasMoreGalleryPhotos || isLoadingOlderGalleryPhotos) return;
    isLoadingOlderGalleryPhotos = true;
    renderGalleryPhotos();
    try {
        const olderPhotosQuery = query(
            collection(db, 'galleryPhotos'),
            orderBy('createdAt', 'desc'),
            startAfter(galleryPageCursor),
            limit(30)
        );
        const snapshot = await getDocs(olderPhotosQuery);
        const existingIds = new Set(galleryOlderPhotos.map(photo => photo.id));
        const loadedPhotos = snapshot.docs
            .map(photoDoc => ({ id: photoDoc.id, ...photoDoc.data() }))
            .filter(photo => photo.uploadStatus === 'ready' && !existingIds.has(photo.id));
        galleryOlderPhotos = [...galleryOlderPhotos, ...loadedPhotos];
        galleryPageCursor = snapshot.docs.at(-1) || galleryPageCursor;
        hasMoreGalleryPhotos = snapshot.size === 30;
        galleryHasLoadedOlderPages = true;
    } catch (error) {
        setGalleryStatus(`Ältere Medien konnten nicht geladen werden: ${error.message}`, 'error');
        console.error('Ältere Medien konnten nicht geladen werden:', error);
    } finally {
        isLoadingOlderGalleryPhotos = false;
        const uniquePhotos = new Map([...galleryOlderPhotos, ...galleryPhotos].map(photo => [photo.id, photo]));
        galleryPhotos = [...uniquePhotos.values()]
            .sort((first, second) =>
                (second.createdAt?.toDate?.().getTime() || 0) - (first.createdAt?.toDate?.().getTime() || 0)
            );
        renderGalleryPhotos();
    }
}

async function uploadGalleryPhoto(event) {
    event.preventDefault();
    const fileInput = document.getElementById('gallery-image-input');
    const uploadButton = document.getElementById('gallery-upload-button');
    const file = fileInput?.files?.[0];
    if (!file || !auth.currentUser) {
        setGalleryStatus('Melde dich an und wähle ein Bild, Video oder eine Datei aus.', 'error');
        return;
    }
    const maxSize = isSupportedImageFile(file) ? 10 : isSupportedVideoFile(file) ? 50 : 25;
    if (file.size > maxSize * 1024 * 1024) {
        setGalleryStatus(`Dieses Medium darf höchstens ${maxSize} MB groß sein.`, 'error');
        return;
    }

    const photoId = crypto.randomUUID();
    const photoRef = doc(db, 'galleryPhotos', photoId);
    const eventName = document.getElementById('gallery-event-input').value.trim().slice(0, 120);
    const caption = document.getElementById('gallery-caption-input').value.trim().slice(0, 300);
    const uploadedByName = currentUserData?.name || auth.currentUser.displayName || auth.currentUser.email || 'Mitglied';
    let pendingCreated = false;
    let uploadedMediaUrl = '';
    uploadButton.disabled = true;
    setGalleryStatus('Medium wird privat hochgeladen …');
    try {
        await setDoc(photoRef, {
            caption,
            eventName,
            uploadedBy: auth.currentUser.uid,
            uploadedByName,
            uploadStatus: 'pending',
            createdAt: serverTimestamp()
        });
        pendingCreated = true;
        const result = isSupportedImageFile(file)
            ? await uploadImageToWorker(file, 'album', photoId)
            : await uploadPrivateMedia(file, 'album', photoId);
        uploadedMediaUrl = result.url;
        if (isSupportedImageFile(file)) {
            await updateDoc(photoRef, { imageUrl: result.url, uploadStatus: 'ready' });
        } else {
            await updateDoc(photoRef, {
                mediaUrl: result.url,
                mediaName: result.name,
                mediaType: result.mediaType,
                uploadStatus: 'ready'
            });
        }
        document.getElementById('gallery-upload-form').reset();
        setGalleryStatus('Medium wurde für alle angemeldeten Mitglieder veröffentlicht.', 'success');
    } catch (error) {
        console.error('Medium konnte nicht hochgeladen werden:', error);
        if (uploadedMediaUrl) {
            try {
                await deletePrivateMediaAsset(uploadedMediaUrl);
            } catch (cleanupError) {
                console.error('Unvollständiger Medienupload konnte nicht bereinigt werden:', cleanupError);
                setGalleryStatus(`Albumeintrag konnte nicht abgeschlossen werden. Die private Datei muss noch bereinigt werden: ${cleanupError.message}`, 'error');
                return;
            }
        }
        if (pendingCreated) {
            try {
                await deleteDoc(photoRef);
            } catch (cleanupError) {
                console.error('Unvollständiger Albumeintrag konnte nicht entfernt werden:', cleanupError);
            }
        }
        setGalleryStatus(`Upload fehlgeschlagen: ${error.message}`, 'error');
    } finally {
        uploadButton.disabled = false;
    }
}

async function deletePrivateMediaAsset(mediaUrl) {
    if ((!isPrivateImageUrl(mediaUrl) && !isPrivateMediaUrl(mediaUrl)) || !auth.currentUser) {
        throw new Error('Das private Medium oder die Anmeldung ist ungültig.');
    }
    const token = await auth.currentUser.getIdToken();
    const mediaPath = new URL(mediaUrl).pathname;
    const response = await fetch(`${IMAGE_WORKER_BASE_URL}${mediaPath}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
    });
    const result = await response.json();
    if (!response.ok || result?.deleted !== true) {
        throw new Error(result?.error || 'Private Datei konnte nicht gelöscht werden.');
    }
}

async function deleteGalleryPhoto(photoId) {
    const photo = galleryPhotos.find(item => item.id === photoId);
    if (!photo || (!isPrivateImageUrl(photo.imageUrl) && !isPrivateMediaUrl(photo.mediaUrl))) return;
    if (!window.confirm(`„${photo.caption || photo.eventName || photo.mediaName || 'Highlight'}“ wirklich löschen?`)) return;
    try {
        await deletePrivateMediaAsset(photo.imageUrl || photo.mediaUrl);
        await deleteDoc(doc(db, 'galleryPhotos', photo.id));
        galleryPhotos = galleryPhotos.filter(item => item.id !== photo.id);
        galleryOlderPhotos = galleryOlderPhotos.filter(item => item.id !== photo.id);
        renderGalleryPhotos();
    } catch (error) {
        setGalleryStatus(`Medium konnte nicht gelöscht werden: ${error.message}`, 'error');
        console.error('Albummedien konnten nicht gelöscht werden:', error);
    }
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
        setBlogView('editor');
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
    setBlogView('list');
}

function setBlogView(view) {
    const activeView = view === 'editor' && currentUserData?.role === 'admin' ? 'editor' : 'list';
    document.getElementById('blog-admin-create')?.classList.toggle('hidden', activeView !== 'editor');
    document.getElementById('blog-articles-panel')?.classList.toggle('hidden', activeView !== 'list');
    document.querySelectorAll('[data-blog-view]').forEach(button => {
        const isActive = button.dataset.blogView === activeView;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
    });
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
    if (!file || !contentInput) return alert('Bitte ein Bild, Video oder eine Datei auswählen.');
    try {
        const result = isSupportedImageFile(file)
            ? await uploadImageToWorker(file, 'blog')
            : await uploadPrivateMedia(file, 'blog');
        const markdown = isSupportedImageFile(file)
            ? `\n![Bild](${result.url})\n`
            : `\n[${result.name}](${result.url})\n`;
        contentInput.setRangeText(markdown, contentInput.selectionStart, contentInput.selectionEnd, 'end');
        contentInput.focus();
        fileInput.value = '';
        updateBlogPreview();
    } catch (err) {
        alert('Fehler beim Upload: ' + err.message);
    }
};

async function uploadImageToWorker(file, purpose, assetId = '') {
    if (IMAGE_UPLOAD_WORKER_URL.includes('YOUR_ACCOUNT')) {
        throw new Error('IMAGE_UPLOAD_WORKER_URL wurde in app.js noch nicht konfiguriert.');
    }
    if (!auth.currentUser) throw new Error('Du musst angemeldet sein.');

    const formData = new FormData();
    formData.append('image', file);
    formData.append('purpose', purpose);
    if (assetId) formData.append('assetId', assetId);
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

async function uploadPrivateMedia(file, purpose, assetId = '') {
    if (!auth.currentUser) throw new Error('Du musst angemeldet sein.');
    const token = await auth.currentUser.getIdToken();
    let response;
    try {
        response = await fetch(`${IMAGE_WORKER_BASE_URL}/media-upload`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': file.type || 'application/octet-stream',
                'X-Media-Purpose': purpose,
                'X-Media-Name': encodeURIComponent(file.name || 'datei'),
                'X-Media-Length': String(file.size),
                ...(assetId ? { 'X-Media-Id': assetId } : {})
            },
            body: file
        });
    } catch (error) {
        if (error instanceof TypeError) {
            throw new Error('Der Medien-Upload wurde vom Worker nicht erreicht. Bitte prüfe die Verbindung und ob der aktualisierte Worker bereitgestellt wurde.');
        }
        throw error;
    }
    const result = await response.json();
    if (!response.ok || !isPrivateMediaUrl(result?.url)) {
        throw new Error(result?.error || 'Datei-Upload fehlgeschlagen.');
    }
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
document.getElementById('gallery-upload-form')?.addEventListener('submit', uploadGalleryPhoto);
document.getElementById('gallery-photo-list')?.addEventListener('click', event => {
    const button = event.target.closest('[data-gallery-delete]');
    if (button) deleteGalleryPhoto(button.dataset.galleryDelete);
});

document.getElementById('blog-content-input')?.addEventListener('input', updateBlogPreview);
document.getElementById('cancel-blog-edit-btn')?.addEventListener('click', resetBlogForm);
document.querySelectorAll('[data-blog-view]').forEach(button => {
    button.addEventListener('click', () => {
        if (button.dataset.blogView === 'editor' && currentUserData?.role !== 'admin') return;
        setBlogView(button.dataset.blogView);
        if (button.dataset.blogView === 'editor') document.getElementById('blog-title-input')?.focus();
    });
});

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
    const emailBody = content
        .replace(/<[^>]*>/g, ' ')
        .replace(/[#*_`>]/g, '')
        .replace(/\s+/g, ' ')
        .slice(0, 400) || title;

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
            await refreshSavedBlogList();
            const result = await dispatchNotifications(auth.currentUser, 'blog', usersList.map(user => user.id), `Blogbeitrag aktualisiert: ${title}`, emailBody, { blogId });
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
            await refreshSavedBlogList();
            const result = await dispatchNotifications(auth.currentUser, 'blog', usersList.map(user => user.id), `Neuer Blogbeitrag: ${title}`, emailBody, { blogId: blogRef.id });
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

function legacyGetFestivalLabel(festival) {
    const date = festival.date
        ? ` · ${new Date(`${festival.date}T00:00:00`).toLocaleDateString('de-DE')}`
        : '';
    return `${festival.name || 'Hüttenfest'}${date}`;
}

function legacyPopulateLeaderboardSelect(selectId, options, placeholder, selectFirst = false) {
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

function legacyUpdateLeaderboardControls() {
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

function legacyUpdateFlatRatePurchaseOptions() {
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

function legacyRenderLeaderboardCatalogs() {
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

function legacyCalculateLeaderboard(entries) {
    const totals = new Map();
    entries.filter(entry => !entry.voidedAt).forEach(entry => {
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

function legacyRenderLeaderboardTable(stats, metric) {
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

function legacyRenderLeaderboardScope(containerId, entries) {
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

function legacyRenderDrinkLeaderboard() {
    updateLeaderboardControls();
    renderLeaderboardScope('leaderboard-overall', drinkEntriesList);

    const festivalId = document.getElementById('leaderboard-festival-select')?.value;
    const festivalEntries = festivalId
        ? drinkEntriesList.filter(entry => entry.festivalId === festivalId)
        : [];
    renderLeaderboardScope('leaderboard-festival', festivalEntries);
}

function legacyRenderLeaderboardError(error) {
    const status = document.getElementById('leaderboard-status');
    if (status) status.innerText = `Rangliste konnte nicht geladen werden: ${error.message}`;
    console.error('Rangliste konnte nicht geladen werden:', error);
}

function legacyLoadDrinkLeaderboardData() {
    const sources = [
        ['festivals', data => { festivalsList = data; }],
        ['drinks', data => { drinkCatalog = data; }],
        ['flatRates', data => { flatRatesList = data; }],
        ['drinkEntries', data => { drinkEntriesList = data; }]
    ];
    sources.forEach(([collectionName, assign]) => {
        const unsubscribe = onSnapshot(collection(db, collectionName), snapshot => {
            assign(snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() })));
            updateAchievementArtOptions();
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
    const alreadyPurchased = drinkEntriesList.some(entry =>
        entry.type === 'flatRate' &&
        entry.userId === user.id &&
        entry.festivalId === festival.id &&
        entry.flatRateId === flatRate.id
    );
    if (alreadyPurchased) return alert('Dieser Account hat diese Flatrate für das Hüttenfest bereits gekauft.');
    try {
        await setDoc(doc(db, 'drinkEntries', `${festival.id}_${user.id}_${flatRate.id}`), {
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

function getFestivalLabel(event) {
    const date = event.datetime ? ` · ${event.datetime}` : '';
    return `${event.subject || 'Hüttenfest'}${date}`;
}

function getActiveCatalogItems(items) {
    return items.filter(item => item.active !== false);
}

function getSelectedEvent(selectId) {
    return leaderboardEventsList.find(event => event.id === document.getElementById(selectId)?.value);
}

function getCatalogSnapshot(type, item) {
    const snapshot = {
        name: item.name,
        priceCents: item.priceCents,
        active: item.active !== false
    };
    if (type === 'flatRate') snapshot.drinkIds = item.drinkIds || [];
    return snapshot;
}

async function commitCatalogChange({ type, itemId, action, before, after, apply }) {
    if (currentUserData?.role !== 'admin' || !auth.currentUser) {
        throw new Error('Nur Administratoren dürfen Produkte verwalten.');
    }
    const batch = writeBatch(db);
    const auditRef = doc(collection(db, 'beverageAuditLogs'));
    apply(batch);
    batch.set(auditRef, {
        type,
        itemId,
        action,
        before: before ? getCatalogSnapshot(type, before) : null,
        after: after ? getCatalogSnapshot(type, after) : null,
        recordedBy: auth.currentUser.uid,
        recordedByName: currentUserData.name || auth.currentUser.email || 'Administrator',
        createdAt: serverTimestamp()
    });
    await batch.commit();
}

function resetDrinkEditor() {
    editingDrinkId = null;
    document.getElementById('leaderboard-drink-name').value = '';
    document.getElementById('leaderboard-drink-price').value = '';
    document.getElementById('leaderboard-save-drink').innerText = 'Getränk speichern';
    document.getElementById('leaderboard-cancel-drink-edit').classList.add('hidden');
}

function resetFlatRateEditor() {
    editingFlatRateId = null;
    selectedFlatRateDrinkIds.clear();
    document.getElementById('leaderboard-flatrate-name').value = '';
    document.getElementById('leaderboard-flatrate-price').value = '';
    document.getElementById('leaderboard-flatrate-drink-search').value = '';
    document.getElementById('leaderboard-save-flatrate').innerText = 'Flatrate speichern';
    document.getElementById('leaderboard-cancel-flatrate-edit').classList.add('hidden');
    renderFlatRateDrinkChips();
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
    const events = leaderboardEventsList
        .slice()
        .sort((a, b) => (parseInvitationDate(a.datetime)?.getTime() ?? 0) - (parseInvitationDate(b.datetime)?.getTime() ?? 0))
        .map(event => ({ value: event.id, label: getFestivalLabel(event) }));
    const eventPlaceholder = events.length ? '-- Hüttenfest auswählen --' : 'Noch keine Einladungen vorhanden';
    ['leaderboard-event-select', 'leaderboard-drink-event', 'leaderboard-flat-purchase-event'].forEach(id =>
        populateLeaderboardSelect(id, events, eventPlaceholder, id !== 'leaderboard-event-select')
    );

    const users = usersList
        .slice()
        .sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || ''))
        .map(user => ({ value: user.id, label: user.name || user.email || 'Nutzer' }));
    const userPlaceholder = users.length ? '-- Account auswählen --' : 'Keine Nutzer verfügbar';
    ['leaderboard-drink-user', 'leaderboard-flat-purchase-user'].forEach(id =>
        populateLeaderboardSelect(id, users, userPlaceholder, false)
    );

    const activeDrinks = getActiveCatalogItems(drinkCatalog)
        .slice()
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
        .map(drink => ({ value: drink.id, label: `${drink.name || 'Getränk'} · ${formatEuro(drink.priceCents)}` }));
    populateLeaderboardSelect(
        'leaderboard-drink-choice',
        activeDrinks,
        activeDrinks.length ? '-- Getränk auswählen --' : 'Noch kein aktives Getränk vorhanden'
    );

    renderFlatRateDrinkChips();
    updateFlatRatePurchaseOptions();
    updateFlatRateEntitlementOptions();
    updateDrinkChargePreview();
    renderLeaderboardCatalogs();
}

function updateFlatRatePurchaseOptions() {
    const rates = getActiveCatalogItems(flatRatesList)
        .slice()
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
        .map(rate => ({ value: rate.id, label: `${rate.name || 'Flatrate'} · ${formatEuro(rate.priceCents)}` }));
    populateLeaderboardSelect(
        'leaderboard-flat-purchase-choice',
        rates,
        rates.length ? '-- Flatrate auswählen --' : 'Keine aktive Flatrate vorhanden'
    );
}

function updateFlatRateEntitlementOptions() {
    const eventId = document.getElementById('leaderboard-drink-event')?.value;
    const userId = document.getElementById('leaderboard-drink-user')?.value;
    const drinkId = document.getElementById('leaderboard-drink-choice')?.value;
    const entitlements = drinkEntriesList
        .filter(entry =>
            entry.recordType === 'flatRatePurchase' &&
            !entry.voidedAt &&
            entry.invitationId === eventId &&
            entry.userId === userId &&
            (entry.coveredDrinkIds || []).includes(drinkId)
        )
        .sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0))
        .map(entry => ({
            value: entry.id,
            label: `${entry.flatRateName} · gekauft ${entry.createdAt?.toDate?.().toLocaleDateString('de-DE') || ''}`
        }));
    populateLeaderboardSelect(
        'leaderboard-flat-rate-entitlement',
        entitlements,
        entitlements.length ? '-- Gekaufte Flatrate auswählen --' : 'Keine passende Flatrate gekauft'
    );
    document.getElementById('leaderboard-flat-rate-entitlement-group')
        ?.classList.toggle('hidden', document.getElementById('leaderboard-drink-type')?.value !== 'flatRate');
}

function updateDrinkChargePreview() {
    const drink = drinkCatalog.find(item => item.id === document.getElementById('leaderboard-drink-choice')?.value);
    const type = document.getElementById('leaderboard-drink-type')?.value;
    const status = document.getElementById('leaderboard-drink-charge');
    if (!status) return;
    if (!drink) {
        status.innerText = 'Wähle ein Getränk und eine Ausgabeart.';
    } else if (type === 'single') {
        status.innerText = `Einzelkauf: ${formatEuro(drink.priceCents)} werden berechnet.`;
    } else if (type === 'flatRate') {
        status.innerText = 'Flatrate: 0,00 €; eine passende, vorher gekaufte Flatrate muss gewählt sein.';
    } else {
        status.innerText = 'Geschenk: 0,00 €; wird nicht als bezahlter Konsum gezählt.';
    }
}

function renderFlatRateDrinkChips() {
    const container = document.getElementById('leaderboard-flatrate-drink-chips');
    const count = document.getElementById('leaderboard-flatrate-drink-selection-count');
    if (!container) return;
    const activeIds = new Set(getActiveCatalogItems(drinkCatalog).map(drink => drink.id));
    selectedFlatRateDrinkIds = new Set(Array.from(selectedFlatRateDrinkIds).filter(id => activeIds.has(id)));
    const searchTerm = document.getElementById('leaderboard-flatrate-drink-search')?.value.trim().toLocaleLowerCase('de-DE') || '';
    const drinks = getActiveCatalogItems(drinkCatalog)
        .slice()
        .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de-DE'))
        .filter(drink => `${drink.name || ''} ${formatEuro(drink.priceCents)}`.toLocaleLowerCase('de-DE').includes(searchTerm));
    container.innerHTML = '';
    drinks.forEach(drink => {
        const selected = selectedFlatRateDrinkIds.has(drink.id);
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `leaderboard-drink-chip${selected ? ' selected' : ''}`;
        chip.setAttribute('aria-pressed', String(selected));
        chip.innerHTML = `<span class="user-chip-icon">${selected ? '✓' : '+'}</span><span>${escapeHtml(drink.name)} · ${formatEuro(drink.priceCents)}</span>`;
        chip.onclick = () => {
            if (selectedFlatRateDrinkIds.has(drink.id)) selectedFlatRateDrinkIds.delete(drink.id);
            else selectedFlatRateDrinkIds.add(drink.id);
            renderFlatRateDrinkChips();
        };
        container.appendChild(chip);
    });
    if (!drinks.length) {
        container.innerHTML = `<span class="home-overview-empty">${searchTerm ? 'Keine passenden Getränke gefunden.' : 'Noch keine aktiven Getränke vorhanden.'}</span>`;
    }
    if (count) count.innerText = `${selectedFlatRateDrinkIds.size} Getränk${selectedFlatRateDrinkIds.size === 1 ? '' : 'e'} ausgewählt`;
}

function renderCatalogList(containerId, items, type) {
    const container = document.getElementById(containerId);
    if (!container) return;
    if (!items.length) {
        container.innerHTML = '<span class="home-overview-empty">Noch keine Einträge.</span>';
        return;
    }
    container.innerHTML = '';
    items.forEach(item => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;justify-content:space-between;align-items:flex-start;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);';
        const details = document.createElement('div');
        const label = document.createElement('strong');
        label.innerText = `${item.name} · ${formatEuro(item.priceCents)}${item.active === false ? ' (archiviert)' : ''}`;
        details.appendChild(label);
        if (type === 'flatRate') {
            const names = (item.drinkIds || []).map(id => drinkCatalog.find(drink => drink.id === id)?.name || 'Archiviertes Getränk');
            const included = document.createElement('div');
            included.className = 'home-overview-empty';
            included.innerText = `Enthalten: ${names.join(', ') || 'Keine Getränke'}`;
            details.appendChild(included);
        }
        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;';
        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'small-btn btn-secondary';
        editButton.innerText = 'Bearbeiten';
        editButton.onclick = () => type === 'drink' ? beginDrinkEdit(item) : beginFlatRateEdit(item);
        actions.appendChild(editButton);
        const archiveButton = document.createElement('button');
        archiveButton.type = 'button';
        archiveButton.className = 'small-btn delete-btn';
        archiveButton.innerText = item.active === false ? 'Reaktivieren' : 'Archivieren';
        archiveButton.onclick = () => archiveCatalogItem(type, item);
        actions.appendChild(archiveButton);
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'small-btn delete-btn';
        deleteButton.innerText = 'Löschen';
        deleteButton.onclick = () => deleteCatalogItem(type, item);
        actions.appendChild(deleteButton);
        row.append(details, actions);
        container.appendChild(row);
    });
}

function renderLeaderboardCatalogs() {
    renderCatalogList('leaderboard-drink-list', drinkCatalog, 'drink');
    renderCatalogList('leaderboard-flatrate-list', flatRatesList, 'flatRate');
}

function beginDrinkEdit(drink) {
    editingDrinkId = drink.id;
    document.getElementById('leaderboard-drink-name').value = drink.name || '';
    document.getElementById('leaderboard-drink-price').value = (Number(drink.priceCents) / 100).toFixed(2);
    document.getElementById('leaderboard-save-drink').innerText = 'Änderungen speichern';
    document.getElementById('leaderboard-cancel-drink-edit').classList.remove('hidden');
}

function beginFlatRateEdit(rate) {
    editingFlatRateId = rate.id;
    selectedFlatRateDrinkIds = new Set(
        (rate.drinkIds || []).filter(id => getActiveCatalogItems(drinkCatalog).some(drink => drink.id === id))
    );
    document.getElementById('leaderboard-flatrate-name').value = rate.name || '';
    document.getElementById('leaderboard-flatrate-price').value = (Number(rate.priceCents) / 100).toFixed(2);
    document.getElementById('leaderboard-flatrate-drink-search').value = '';
    document.getElementById('leaderboard-save-flatrate').innerText = 'Änderungen speichern';
    document.getElementById('leaderboard-cancel-flatrate-edit').classList.remove('hidden');
    renderFlatRateDrinkChips();
}

async function archiveCatalogItem(type, item) {
    if (currentUserData?.role !== 'admin') return;
    if (type === 'drink' && item.active !== false && flatRatesList.some(rate =>
        rate.active !== false && (rate.drinkIds || []).includes(item.id)
    )) {
        return alert('Dieses Getränk ist in einer aktiven Flatrate enthalten. Entferne es zuerst aus allen Flatrates.');
    }
    if (type === 'flatRate' && item.active === false && (item.drinkIds || []).some(id =>
        !getActiveCatalogItems(drinkCatalog).some(drink => drink.id === id)
    )) {
        return alert('Diese Flatrate enthält archivierte oder gelöschte Getränke. Bearbeite sie zuerst und wähle aktive Getränke aus.');
    }
    const collectionName = type === 'drink' ? 'drinks' : 'flatRates';
    const next = { ...item, active: item.active === false };
    try {
        await commitCatalogChange({
            type,
            itemId: item.id,
            action: next.active ? 'reactivated' : 'archived',
            before: item,
            after: next,
            apply: batch => batch.update(doc(db, collectionName, item.id), {
                active: next.active,
                updatedAt: serverTimestamp()
            })
        });
    } catch (error) {
        alert(`Produktstatus konnte nicht geändert werden: ${error.message}`);
    }
}

async function deleteCatalogItem(type, item) {
    if (currentUserData?.role !== 'admin') return;
    if (type === 'drink' && flatRatesList.some(rate =>
        rate.active !== false && (rate.drinkIds || []).includes(item.id)
    )) {
        return alert('Dieses Getränk ist in einer aktiven Flatrate enthalten. Entferne es zuerst aus allen Flatrates.');
    }
    if (!confirm(`"${item.name}" wirklich endgültig aus dem Katalog löschen? Die Löschung wird protokolliert.`)) return;
    const collectionName = type === 'drink' ? 'drinks' : 'flatRates';
    try {
        await commitCatalogChange({
            type,
            itemId: item.id,
            action: 'deleted',
            before: item,
            after: null,
            apply: batch => batch.delete(doc(db, collectionName, item.id))
        });
        if (type === 'drink' && selectedFlatRateDrinkIds.has(item.id)) {
            selectedFlatRateDrinkIds.delete(item.id);
            renderFlatRateDrinkChips();
        }
    } catch (error) {
        alert(`Produkt konnte nicht gelöscht werden: ${error.message}`);
    }
}

function getUserCashStatistics(userId) {
    const stats = {
        spentCents: 0,
        discountCents: 0,
        drinkCount: 0,
        singleCount: 0,
        flatRateDrinkCount: 0,
        giftCount: 0,
        flatRatePurchaseCount: 0,
        nonAlcoholicDrinkCount: 0,
        events: new Map()
    };
    const entries = drinkEntriesList.filter(entry => entry.userId === userId && !entry.voidedAt);

    entries.forEach(entry => {
        const chargedCents = Number(entry.chargedCents) || 0;
        const discountCents = Number(entry.checkoutDiscountCents) || 0;
        stats.spentCents += chargedCents - discountCents;
        stats.discountCents += discountCents;

        const eventKey = entry.invitationId || entry.eventName || 'unknown';
        const event = stats.events.get(eventKey) || {
            name: entry.eventName || 'Hüttenfest',
            spentCents: 0,
            discountCents: 0,
            drinkCount: 0,
            singleCount: 0,
            flatRateDrinkCount: 0,
            giftCount: 0,
            flatRatePurchaseCount: 0
        };
        event.spentCents += chargedCents - discountCents;
        event.discountCents += discountCents;

        if (entry.recordType === 'drinkIssue') {
            stats.drinkCount += 1;
            event.drinkCount += 1;
            if (entry.issueType === 'single') {
                stats.singleCount += 1;
                event.singleCount += 1;
            } else if (entry.issueType === 'flatRate') {
                stats.flatRateDrinkCount += 1;
                event.flatRateDrinkCount += 1;
            } else if (entry.issueType === 'gift') {
                stats.giftCount += 1;
                event.giftCount += 1;
            }
            if (entry.drinkAlcoholFree === true) stats.nonAlcoholicDrinkCount += 1;
        } else if (entry.recordType === 'flatRatePurchase') {
            stats.flatRatePurchaseCount += 1;
            event.flatRatePurchaseCount += 1;
        }
        stats.events.set(eventKey, event);
    });

    return stats;
}

function activityDate(value) {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (typeof value?.toDate === 'function') {
        const date = value.toDate();
        return Number.isNaN(date.getTime()) ? null : date;
    }
    if (typeof value?.seconds === 'number') {
        const date = new Date(value.seconds * 1000);
        return Number.isNaN(date.getTime()) ? null : date;
    }
    return null;
}

function getMemberActivityItems(userId = '') {
    const purchases = drinkEntriesList
        .filter(entry => !entry.voidedAt && (!userId || entry.userId === userId))
        .map(entry => {
            const user = usersList.find(item => item.id === entry.userId);
            const name = user?.name || user?.displayName || 'Mitglied';
            const isFlatrate = entry.recordType === 'flatRatePurchase';
            const issueLabel = entry.issueType === 'flatRate'
                ? 'Getränk über Flatrate'
                : entry.issueType === 'gift'
                    ? 'Geschenk erhalten'
                    : 'Einzelkauf';
            const itemName = isFlatrate
                ? entry.flatRateName || 'Flatrate'
                : entry.drinkName || 'Getränk';
            const cost = Math.max(0, (Number(entry.chargedCents) || 0) - (Number(entry.checkoutDiscountCents) || 0));
            return {
                date: activityDate(entry.createdAt),
                icon: isFlatrate ? '🎟️' : entry.issueType === 'gift' ? '🎁' : '🥤',
                title: `${name} · ${isFlatrate ? 'Flatrate gekauft' : issueLabel}`,
                detail: `${itemName}${entry.eventName ? ` · ${entry.eventName}` : ''}${cost ? ` · ${formatEuro(cost)}` : ''}`
            };
        });
    const awards = userAchievementAwardsList
        .filter(award => !userId || award.userId === userId)
        .map(award => {
            const user = usersList.find(item => item.id === award.userId);
            const name = user?.name || user?.displayName || 'Mitglied';
            return {
                date: activityDate(award.earnedAt),
                icon: '🏅',
                title: `${name} · Auszeichnung erhalten`,
                detail: award.achievementName || 'Auszeichnung'
            };
        });
    return [...purchases, ...awards]
        .sort((first, second) => (second.date?.getTime() || 0) - (first.date?.getTime() || 0));
}

function renderMemberActivity(container, items, emptyMessage, limitCount = 8) {
    if (!container) return;
    const visibleItems = items.slice(0, limitCount);
    container.innerHTML = visibleItems.length
        ? visibleItems.map(item => `
            <article class="member-activity-item">
                <span class="member-activity-icon" aria-hidden="true">${item.icon}</span>
                <div><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></div>
                <time>${escapeHtml(item.date?.toLocaleString('de-DE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) || 'Datum unbekannt')}</time>
            </article>
        `).join('')
        : `<p class="home-overview-empty">${escapeHtml(emptyMessage)}</p>`;
}

function renderMembersOverview() {
    const statsContainer = document.getElementById('members-overview-statistics');
    if (!statsContainer) return;
    const activeEntries = drinkEntriesList.filter(entry => !entry.voidedAt);
    const paidCents = activeEntries.reduce((total, entry) =>
        total + Math.max(0, (Number(entry.chargedCents) || 0) - (Number(entry.checkoutDiscountCents) || 0)), 0);
    const earnedAchievements = userAchievementAwardsList.length;
    const summaries = [
        ['👥', usersList.length, 'Mitglieder'],
        ['🥤', activeEntries.filter(entry => entry.recordType === 'drinkIssue').length, 'Getränke ausgegeben'],
        ['🏅', earnedAchievements, 'Auszeichnungen erhalten'],
        ['💶', formatEuro(paidCents), 'Erfasste Ausgaben']
    ];
    statsContainer.innerHTML = summaries.map(([icon, value, label]) => `
        <div class="user-statistic-card members-overview-statistic"><span aria-hidden="true">${icon}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(label)}</small></div>
    `).join('');
    renderMemberActivity(
        document.getElementById('members-activity-feed'),
        getMemberActivityItems(),
        'Noch keine Aktivitäten erfasst.'
    );
}

function getAchievementProgressCount(userId, achievement) {
    if (achievement.goalType === 'festivalAttendance') {
        return userId === auth.currentUser?.uid ? homeAttendedFestivalCount : null;
    }
    const allowedIssueTypes = new Set(achievement.countIssueTypes || []);
    const drinkIds = new Set(achievement.drinkIds || (achievement.drinkId ? [achievement.drinkId] : []));
    return drinkEntriesList.filter(entry => {
        if (entry.userId !== userId || entry.recordType !== 'drinkIssue' || entry.voidedAt ||
            entry.rewardVoucherId || !drinkIds.has(entry.drinkId) ||
            !allowedIssueTypes.has(entry.issueType)) {
            return false;
        }
        return true;
    }).length;
}

function registrationPromoDate(value) {
    if (!value) return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (typeof value.toDate === 'function') {
        const date = value.toDate();
        return Number.isNaN(date.getTime()) ? null : date;
    }
    if (typeof value.seconds === 'number') {
        const date = new Date(value.seconds * 1000);
        return Number.isNaN(date.getTime()) ? null : date;
    }
    return parseInvitationDate(String(value));
}

function getRegistrationPromoEvent() {
    const events = leaderboardEventsList
        .map(event => ({
            event,
            start: registrationPromoDate(event.datetime || event.date || event.eventDate)
        }))
        .filter(item => item.start)
        .sort((first, second) => first.start.getTime() - second.start.getTime());
    const now = Date.now();
    const started = events.filter(item => !item.event.endedAt && item.start.getTime() <= now);
    if (started.length) return started.at(-1);
    const upcoming = events.find(item => !item.event.endedAt && item.start.getTime() > now);
    return upcoming || events.at(-1) || null;
}

function getRegistrationPromoProgress(userId, event, start) {
    const eventEntries = drinkEntriesList.filter(entry =>
        entry.userId === userId && entry.invitationId === event.id && !entry.voidedAt
    );
    const hasFlatRate = eventEntries.some(entry => entry.recordType === 'flatRatePurchase');
    const count = eventEntries.filter(entry => {
        if (entry.recordType !== 'drinkIssue' ||
            entry.issueType !== 'single' ||
            entry.drinkAlcoholFree !== true ||
            entry.rewardVoucherId ||
            entry.registrationVoucherId ||
            (Number(entry.chargedCents) || 0) <= (Number(entry.checkoutDiscountCents) || 0)) {
            return false;
        }
        const createdAt = registrationPromoDate(entry.createdAt);
        return createdAt && createdAt.getTime() >= start.getTime();
    }).length;
    return { count, hasFlatRate };
}

function getRegistrationPromoStatusText(userId) {
    const selection = getRegistrationPromoEvent();
    let status = 'Der Gutschein kann beim nächsten Hüttenfest eingesetzt werden.';
    if (ownRegistrationVoucher.status === 'redeemed') {
        status = 'Dein einmaliger Registrierungsgutschein wurde bereits eingelöst.';
    } else if (selection) {
        const { event, start } = selection;
        const eventName = event.subject || event.eventName || 'Hüttenfest';
        const progress = getRegistrationPromoProgress(userId, event, start);
        if (event.endedAt) {
            status = `Der Fortschritt für ${eventName} ist am Festende verfallen (${Math.min(progress.count, 10)}/10).`;
        } else if (start.getTime() > Date.now()) {
            status = `Der Zähler für ${eventName} startet am ${start.toLocaleString('de-DE')}.`;
        } else if (progress.hasFlatRate) {
            status = `Für ${eventName} wurde eine Flatrate gekauft. Dieses Fest zählt deshalb nicht für den Gutschein.`;
        } else if (progress.count >= 10) {
            status = `10/10 erreicht! Dein Gratisgetränk kannst du bei ${eventName} jetzt einmalig an der Kasse einlösen.`;
        } else {
            status = `${eventName}: ${progress.count}/10 bezahlte Einzelkäufe alkoholfreier Getränke. Der Fortschritt verfällt am Festende.`;
        }
    }
    return status;
}

function registrationPromoCardMarkup(userId) {
    if (userId !== auth.currentUser?.uid ||
        ownRegistrationVoucher?.status !== 'available') return '';
    return `
        <article class="registration-voucher-card">
            <img src="registration-voucher.jpeg" alt="Registrierungsgutschein: 10 alkoholfreie Getränke kaufen, ein Gratisgetränk erhalten" loading="lazy">
            <div>
                <strong>Dein Registrierungsgutschein</strong>
                <p>${escapeHtml(getRegistrationPromoStatusText(userId))}</p>
            </div>
        </article>
    `;
}

function renderRegistrationPromoCard(userId) {
    const container = document.getElementById('user-profile-registration-promo');
    if (!container) return;
    const markup = registrationPromoCardMarkup(userId);
    container.classList.toggle('hidden', !markup);
    container.innerHTML = markup;
}

function achievementVoucherCardMarkup(voucher) {
    const drink = drinkCatalog.find(item => item.id === voucher.drinkId);
    const reward = voucher.rewardType === 'freeDrink'
        ? `Gratisgetränk: ${drink?.name || 'Getränk'}`
        : voucher.discountType === 'percent'
            ? `${voucher.discountValue}% Rabatt auf ${drink?.name || 'alkoholfreies Getränk'}`
            : `${formatEuro(voucher.discountValueCents)} Rabatt auf ${drink?.name || 'alkoholfreies Getränk'}`;
    return `<article class="user-achievement-card"><span class="user-achievement-icon" aria-hidden="true">🎁</span><div><strong>${escapeHtml(voucher.achievementName || 'Auszeichnungs-Gutschein')}</strong><small>${escapeHtml(reward)}</small><small>Einmalig an der Kasse einlösbar</small></div></article>`;
}

function renderHomeVouchers() {
    const container = document.getElementById('home-vouchers-list');
    if (!container) return;
    const availableVouchers = ownAchievementVouchers.filter(voucher => voucher.status === 'available');
    const cards = [
        registrationPromoCardMarkup(auth.currentUser?.uid || ''),
        ...availableVouchers.slice(0, 3).map(achievementVoucherCardMarkup),
        ...(availableVouchers.length > 3 ? [`<button class="home-overview-item" type="button" data-home-tab="profile">
            <span>Alle Gutscheine ansehen<small>${availableVouchers.length - 3} weitere im Profil</small></span>
            <span aria-hidden="true">›</span>
        </button>`] : [])
    ].filter(Boolean);
    container.innerHTML = cards.length
        ? cards.join('')
        : '<span class="home-overview-empty">Keine aktiven Gutscheine.</span>';
}

function renderHomeBlogActivity() {
    const container = document.getElementById('home-blog-list');
    if (!container) return;
    if (!latestBlogSnapshot) {
        container.innerHTML = '<span class="home-overview-empty">Beiträge werden geladen …</span>';
        return;
    }
    if (latestBlogSnapshot.empty) {
        container.innerHTML = '<span class="home-overview-empty">Noch keine Blogbeiträge veröffentlicht.</span>';
        return;
    }
    container.innerHTML = latestBlogSnapshot.docs.slice(0, 2).map(blogDoc => {
        const blog = blogDoc.data();
        const createdAt = blog.createdAt?.toDate?.();
        const dateLabel = createdAt instanceof Date && !Number.isNaN(createdAt.getTime())
            ? createdAt.toLocaleDateString('de-DE', { day: '2-digit', month: 'short' })
            : '';
        const meta = [blog.author || 'Mitglied', dateLabel].filter(Boolean).join(' · ');
        return `<button class="home-overview-item" type="button" data-home-tab="blog">
            <span>${escapeHtml(blog.title || 'Blogbeitrag')}<small>${escapeHtml(meta)}</small></span>
            <span aria-hidden="true">›</span>
        </button>`;
    }).join('');
}

function userAvatarMarkup(user, allowVideoPreview = false) {
    const name = user.name || user.displayName || 'Nutzer';
    const initial = escapeHtml(name.slice(0, 1).toLocaleUpperCase('de-DE'));
    if (isValidProfileAvatarConfig(user.avatarConfig)) {
        return `<span class="user-directory-avatar">${renderProfileAvatar(
            user.avatarConfig,
            getAchievementRewardAsset(user.avatarConfig.achievementPartId, 'avatarPart', user.id || auth.currentUser?.uid)
        )}</span>`;
    }
    const photoUrl = typeof user.photoURL === 'string' && /^https:\/\//i.test(user.photoURL)
        ? user.photoURL
        : '';
    const avatarMedia = isPrivateMediaUrl(photoUrl)
        ? allowVideoPreview
            ? `<video class="private-media-avatar" ${mediaSourceAttribute(photoUrl)} muted playsinline controls preload="none" aria-label="Profilvideo"></video>`
            : '<span class="private-media-avatar-placeholder" aria-label="Profilvideo">▶</span>'
        : '';
    return `<span class="user-directory-avatar">${photoUrl
        ? avatarMedia || `<img ${imageSourceAttribute(photoUrl)} alt="" loading="lazy" referrerpolicy="no-referrer">`
        : initial}</span>`;
}

function formatUserProfileChartValue(metric, value) {
    return metric === 'spentCents' || metric === 'discountCents'
        ? formatEuro(value)
        : Math.round(value).toLocaleString('de-DE');
}

function renderUserProfileEventChart(events) {
    const container = document.getElementById('user-profile-statistics-chart');
    const metricSelect = document.getElementById('user-profile-chart-metric');
    const typeSelect = document.getElementById('user-profile-chart-type');
    if (!container || !metricSelect || !typeSelect) return;

    const metrics = {
        spentCents: 'Ausgaben nach Rabatten',
        discountCents: 'Rabatte',
        drinkCount: 'Getränke insgesamt',
        singleCount: 'Einzelkäufe',
        flatRateDrinkCount: 'Getränke über Flatrate',
        giftCount: 'Geschenke',
        flatRatePurchaseCount: 'Flatrates gekauft'
    };
    const metric = metrics[metricSelect.value] ? metricSelect.value : 'spentCents';
    const metricLabel = metrics[metric];
    const values = events.map(event => ({
        name: event.name || 'Hüttenfest',
        value: Number(event[metric]) || 0
    }));

    if (!values.length) {
        container.innerHTML = '<p class="user-statistics-chart-empty">Für diesen Nutzer gibt es noch keine Feststatistiken.</p>';
        return;
    }

    const maxValue = Math.max(...values.map(item => item.value));
    const chartType = typeSelect.value;
    const palette = ['#1976d2', '#e87928', '#31936b', '#a653b7', '#d04f59', '#739323', '#397d91', '#b98919'];
    const ariaLabel = `${metricLabel} je Hüttenfest`;
    const chartTitle = `<title>${escapeHtml(ariaLabel)}</title>`;

    if (chartType === 'pie') {
        const total = values.reduce((sum, item) => sum + item.value, 0);
        if (total <= 0) {
            container.innerHTML = `<p class="user-statistics-chart-empty">Für „${escapeHtml(metricLabel)}“ gibt es keine positiven Werte für ein Kuchendiagramm.</p>`;
            return;
        }

        const height = Math.max(260, 34 * values.length + 32);
        const centerX = 128;
        const centerY = height / 2;
        const radius = Math.min(104, (height - 24) / 2);
        let currentAngle = -Math.PI / 2;
        const slices = values.map((item, index) => {
            if (item.value <= 0) return '';
            const sliceAngle = item.value / total * Math.PI * 2;
            const startX = centerX + radius * Math.cos(currentAngle);
            const startY = centerY + radius * Math.sin(currentAngle);
            const endAngle = currentAngle + sliceAngle;
            const endX = centerX + radius * Math.cos(endAngle);
            const endY = centerY + radius * Math.sin(endAngle);
            currentAngle = endAngle;
            if (item.value === total) {
                return `<circle cx="${centerX}" cy="${centerY}" r="${radius}" fill="${palette[index % palette.length]}"><title>${escapeHtml(item.name)}: ${formatUserProfileChartValue(metric, item.value)}</title></circle>`;
            }
            const largeArc = sliceAngle > Math.PI ? 1 : 0;
            const path = `M ${centerX} ${centerY} L ${startX} ${startY} A ${radius} ${radius} 0 ${largeArc} 1 ${endX} ${endY} Z`;
            return `<path d="${path}" fill="${palette[index % palette.length]}"><title>${escapeHtml(item.name)}: ${formatUserProfileChartValue(metric, item.value)}</title></path>`;
        }).join('');
        const legend = values.map((item, index) => {
            const y = 24 + index * 34;
            const percent = item.value / total * 100;
            const legendName = item.name.length > 38 ? `${item.name.slice(0, 37)}…` : item.name;
            return `<g>
                <rect x="270" y="${y - 12}" width="14" height="14" rx="3" fill="${palette[index % palette.length]}"></rect>
                <text x="294" y="${y}" class="user-chart-legend-label">
                    <title>${escapeHtml(item.name)}: ${formatUserProfileChartValue(metric, item.value)} (${percent.toFixed(1)}%)</title>
                    ${escapeHtml(legendName)} — ${formatUserProfileChartValue(metric, item.value)} (${percent.toFixed(1)}%)
                </text>
            </g>`;
        }).join('');
        container.innerHTML = `<svg width="760" height="${height}" viewBox="0 0 760 ${height}" role="img" aria-label="${escapeHtml(ariaLabel)}">${chartTitle}${slices}${legend}</svg>`;
        return;
    }

    if (maxValue <= 0) {
        container.innerHTML = `<p class="user-statistics-chart-empty">Für „${escapeHtml(metricLabel)}“ gibt es noch keine Werte.</p>`;
        return;
    }

    if (chartType === 'column') {
        const top = 24;
        const baseline = 238;
        const chartHeight = baseline - top;
        const spacing = 96;
        const width = Math.max(560, values.length * spacing + 48);
        const columns = values.map((item, index) => {
            const x = 24 + index * spacing + 18;
            const barHeight = item.value / maxValue * (chartHeight - 28);
            const y = baseline - barHeight;
            const label = item.name.length > 12 ? `${item.name.slice(0, 11)}…` : item.name;
            return `<g>
                <rect class="user-chart-bar" x="${x}" y="${y}" width="54" height="${barHeight}" rx="5">
                    <title>${escapeHtml(item.name)}: ${formatUserProfileChartValue(metric, item.value)}</title>
                </rect>
                <text x="${x + 27}" y="${Math.max(14, y - 7)}" text-anchor="middle" class="user-chart-value">${formatUserProfileChartValue(metric, item.value)}</text>
                <text x="${x + 27}" y="${baseline + 22}" text-anchor="middle" class="user-chart-label">
                    <title>${escapeHtml(item.name)}</title>${escapeHtml(label)}
                </text>
            </g>`;
        }).join('');
        container.innerHTML = `<svg width="${width}" height="280" viewBox="0 0 ${width} 280" role="img" aria-label="${escapeHtml(ariaLabel)}">${chartTitle}<line x1="14" y1="${baseline}" x2="${width - 10}" y2="${baseline}" stroke="currentColor" opacity=".25"></line>${columns}</svg>`;
        return;
    }

    const width = 800;
    const labelWidth = 210;
    const barWidth = 470;
    const rowHeight = 44;
    const rows = values.map((item, index) => {
        const y = 22 + index * rowHeight;
        const renderedWidth = Math.max(0, item.value / maxValue * barWidth);
        return `<g>
            <text x="4" y="${y + 16}" class="user-chart-label">
                <title>${escapeHtml(item.name)}</title>${escapeHtml(item.name.length > 28 ? `${item.name.slice(0, 27)}…` : item.name)}
            </text>
            <rect class="user-chart-bar" x="${labelWidth}" y="${y}" width="${renderedWidth}" height="22" rx="5"></rect>
            <text x="${labelWidth + barWidth + 12}" y="${y + 16}" class="user-chart-value">${formatUserProfileChartValue(metric, item.value)}</text>
        </g>`;
    }).join('');
    const height = values.length * rowHeight + 20;
    container.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(ariaLabel)}">${chartTitle}${rows}</svg>`;
}

function renderUserDirectory() {
    renderHomeVouchers();
    renderMembersOverview();
    const directory = document.getElementById('user-directory-list');
    const detail = document.getElementById('user-profile-panel');
    const directoryPanel = document.getElementById('user-directory-panel');
    if (!directory || !detail || !directoryPanel) return;

    const selectedUser = usersList.find(user => user.id === selectedUserProfileId);
    if (selectedUser) {
        directoryPanel.classList.add('hidden');
        detail.classList.remove('hidden');
        renderUserProfile(selectedUser);
        return;
    }

    selectedUserProfileId = '';
    detail.classList.add('hidden');
    directoryPanel.classList.remove('hidden');
    const searchTerm = document.getElementById('user-directory-search')?.value.trim().toLocaleLowerCase('de-DE') || '';
    const matchingUsers = usersList
        .filter(user => {
            const tagNames = (user.tags || []).map(tagId =>
                tagsList.find(tag => tag.id === tagId)?.name || tagId
            ).join(' ');
            const searchable = `${user.name || user.displayName || 'Nutzer'} ${tagNames}`.toLocaleLowerCase('de-DE');
            return searchable.includes(searchTerm);
        })
        .slice()
        .sort((first, second) =>
            (first.name || first.displayName || '').localeCompare(second.name || second.displayName || '', 'de-DE')
        );
    directory.innerHTML = matchingUsers.length
        ? matchingUsers.map(user => {
            const earnedCount = userAchievementAwardsList.filter(award => award.userId === user.id).length;
            const drinkCount = getUserCashStatistics(user.id).drinkCount;
            const tags = (user.tags || []).map(tagId => tagsList.find(tag => tag.id === tagId)?.name || tagId);
            return `
                <button type="button" class="user-directory-card" data-user-profile="${escapeHtml(user.id)}">
                    ${userAvatarMarkup(user)}
                    <span><strong>${escapeHtml(user.name || user.displayName || 'Nutzer')}</strong><small>${drinkCount} Getränke · ${earnedCount} Auszeichnungen${tags.length ? ` · ${escapeHtml(tags.join(', '))}` : ''}</small></span>
                    <span class="user-directory-chevron" aria-hidden="true">›</span>
                </button>
            `;
        }).join('')
        : '<p class="home-overview-empty" role="status">Keine Nutzer gefunden.</p>';
}

function renderUserProfile(user) {
    const stats = getUserCashStatistics(user.id);
    const header = document.getElementById('user-profile-header');
    header.innerHTML = `${userAvatarMarkup(user, true)}<div><h3>${escapeHtml(user.name || user.displayName || 'Nutzer')}</h3><span>${user.role === 'admin' ? 'Administrator' : 'Mitglied'}</span></div>`;

    const values = [
        ['Ausgaben nach Rabatten', formatEuro(stats.spentCents)],
        ['Rabatte erhalten', formatEuro(stats.discountCents)],
        ['Getränke insgesamt', stats.drinkCount],
        ['Einzelkäufe', stats.singleCount],
        ['Getränke über Flatrate', stats.flatRateDrinkCount],
        ['Geschenke', stats.giftCount],
        ['Flatrates gekauft', stats.flatRatePurchaseCount],
        ['Alkoholfreie Getränke', stats.nonAlcoholicDrinkCount]
    ];
    document.getElementById('user-profile-statistics').innerHTML = values.map(([label, value]) => `
        <div class="user-statistic-card"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>
    `).join('');

    const awards = userAchievementAwardsList.filter(award => award.userId === user.id);
    const achievements = achievementDefinitionsList.filter(achievement => achievement.active !== false);
    const achievementRows = achievements.map(achievement => {
        const award = awards.find(item => item.achievementId === achievement.id);
        const count = getAchievementProgressCount(user.id, achievement);
        const target = Number(achievement.targetCount) || 1;
        const progress = count === null ? null : Math.min(count, target);
        const fallbackDescription = achievement.goalType === 'festivalAttendance'
            ? 'Vergangene Hüttenfeste mit Zusage'
            : (achievement.drinkIds || [achievement.drinkId])
                .map(id => drinkCatalog.find(drink => drink.id === id)?.name)
                .filter(Boolean)
                .join(', ') || achievement.drinkName || 'Getränkeziel';
        const thumbnailUrl = award?.thumbnailUrl || achievement.thumbnailUrl;
        const progressMarkup = progress === null
            ? '<small>Fortschritt nur im eigenen Profil verfügbar</small>'
            : `<progress class="achievement-progress-bar" max="${target}" value="${progress}" aria-label="Fortschritt für ${escapeHtml(achievement.name || 'Auszeichnung')}">${progress} von ${target}</progress><small>${progress} von ${target}${award ? ' erreicht' : ''}</small>`;
        return `
            <article class="user-achievement-card ${award ? 'earned' : ''}">
                ${thumbnailUrl
                    ? `<img class="user-achievement-thumbnail" ${imageSourceAttribute(thumbnailUrl)} alt="" loading="lazy" referrerpolicy="no-referrer">`
                    : `<span class="user-achievement-icon" aria-hidden="true">${award ? '🏅' : '○'}</span>`}
                <div><strong>${escapeHtml(achievement.name || 'Auszeichnung')}</strong>
                    <small>${escapeHtml(achievement.description || fallbackDescription)}</small>
                    ${progressMarkup}
                    ${award ? `<small>Erhalten am ${escapeHtml(award.earnedAt?.toDate?.().toLocaleDateString('de-DE') || 'Datum unbekannt')}</small>` : ''}
                </div>
            </article>
        `;
    });
    const historicalAwards = awards
        .filter(award => !achievements.some(achievement => achievement.id === award.achievementId))
        .map(award => `
            <article class="user-achievement-card earned">
                ${award.thumbnailUrl
                    ? `<img class="user-achievement-thumbnail" ${imageSourceAttribute(award.thumbnailUrl)} alt="" loading="lazy" referrerpolicy="no-referrer">`
                    : '<span class="user-achievement-icon" aria-hidden="true">🏅</span>'}
                <div><strong>${escapeHtml(award.achievementName || 'Auszeichnung')}</strong>
                    <small>${escapeHtml(award.description || '')}</small>
                    <small>Erhalten am ${escapeHtml(award.earnedAt?.toDate?.().toLocaleDateString('de-DE') || 'Datum unbekannt')}</small>
                </div>
            </article>
        `);
    document.getElementById('user-profile-achievements').innerHTML = [...achievementRows, ...historicalAwards].join('') ||
        '<p class="home-overview-empty" role="status">Noch keine Auszeichnungen eingerichtet.</p>';

    const voucherSection = document.getElementById('user-profile-vouchers');
    if (user.id === auth.currentUser?.uid) {
        voucherSection.classList.remove('hidden');
        renderRegistrationPromoCard(user.id);
        const availableVouchers = ownAchievementVouchers.filter(voucher => voucher.status === 'available');
        document.getElementById('user-profile-voucher-list').innerHTML = availableVouchers.length
            ? availableVouchers.map(achievementVoucherCardMarkup).join('')
            : '<p class="home-overview-empty" role="status">Keine offenen Gutscheine.</p>';
    } else {
        voucherSection.classList.add('hidden');
        renderRegistrationPromoCard('');
    }

    const events = Array.from(stats.events.values()).sort((first, second) =>
        first.name.localeCompare(second.name, 'de-DE')
    );
    renderUserProfileEventChart(events);
    document.getElementById('user-profile-events').innerHTML = events.length
        ? events.map(event => `
            <article class="user-profile-event-card">
                <h4>${escapeHtml(event.name)}</h4>
                <div class="user-profile-event-metrics">
                    <span>Ausgaben: <strong>${formatEuro(event.spentCents)}</strong></span>
                    <span>Rabatte: <strong>${formatEuro(event.discountCents)}</strong></span>
                    <span>Getränke: <strong>${event.drinkCount}</strong></span>
                    <span>Einzelkäufe: <strong>${event.singleCount}</strong></span>
                    <span>Flatrate-Getränke: <strong>${event.flatRateDrinkCount}</strong></span>
                    <span>Geschenke: <strong>${event.giftCount}</strong></span>
                    <span>Flatrates gekauft: <strong>${event.flatRatePurchaseCount}</strong></span>
                </div>
            </article>
        `).join('')
        : '<p class="home-overview-empty" role="status">Für diesen Nutzer gibt es noch keine Buchungen.</p>';
    renderMemberActivity(
        document.getElementById('user-profile-activity'),
        getMemberActivityItems(user.id),
        'Für dieses Mitglied gibt es noch keine erfassten Aktivitäten.',
        20
    );
}

document.getElementById('user-directory-search')?.addEventListener('input', renderUserDirectory);
document.getElementById('user-directory-list')?.addEventListener('click', event => {
    const button = event.target.closest('[data-user-profile]');
    if (!button) return;
    selectedUserProfileId = button.dataset.userProfile;
    renderUserDirectory();
});
document.getElementById('user-profile-back')?.addEventListener('click', () => {
    selectedUserProfileId = '';
    renderUserDirectory();
});
['user-profile-chart-metric', 'user-profile-chart-type'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => {
        const user = usersList.find(item => item.id === selectedUserProfileId);
        if (user) renderUserProfileEventChart(Array.from(getUserCashStatistics(user.id).events.values()));
    });
});

function calculateLeaderboard(entries) {
    const totals = new Map(usersList.map(user => [user.id, {
        userId: user.id,
        name: user.name || user.email || 'Nutzer',
        spentCents: 0,
        drinkCount: 0,
        singleCount: 0,
        flatRateDrinkCount: 0,
        giftCount: 0,
        flatRatePurchaseCount: 0
    }]));
    entries.forEach(entry => {
        if (!entry.userId || entry.voidedAt) return;
        const total = totals.get(entry.userId) || {
            userId: entry.userId,
            name: entry.userName || 'Unbekannt',
            spentCents: 0,
            drinkCount: 0,
            singleCount: 0,
            flatRateDrinkCount: 0,
            giftCount: 0,
            flatRatePurchaseCount: 0
        };
        total.name = entry.userName || total.name;
        total.spentCents += Math.max(
            0,
            (Number(entry.chargedCents) || 0) - (Number(entry.checkoutDiscountCents) || 0)
        );
        if (entry.recordType === 'drinkIssue') {
            total.drinkCount++;
            if (entry.issueType === 'single') total.singleCount++;
            if (entry.issueType === 'flatRate') total.flatRateDrinkCount++;
            if (entry.issueType === 'gift') total.giftCount++;
        } else if (entry.recordType === 'flatRatePurchase') {
            total.flatRatePurchaseCount++;
        }
        totals.set(entry.userId, total);
    });
    return Array.from(totals.values());
}

function renderLeaderboardTable(stats, metric) {
    const sorters = {
        spending: (a, b) => b.spentCents - a.spentCents,
        drinks: (a, b) => b.drinkCount - a.drinkCount,
        single: (a, b) => b.singleCount - a.singleCount,
        flatRates: (a, b) => b.flatRatePurchaseCount - a.flatRatePurchaseCount
    };
    const sorted = stats.slice().sort((a, b) =>
        (sorters[metric] || sorters.spending)(a, b) ||
        b.spentCents - a.spentCents ||
        b.drinkCount - a.drinkCount ||
        a.name.localeCompare(b.name)
    );
    if (!sorted.length) return '<p class="leaderboard-empty-state" role="status">Noch keine Accounts vorhanden.</p>';
    const metricLabels = {
        spending: 'Ausgaben',
        drinks: 'Getränke',
        single: 'Einzelkäufe',
        flatRates: 'gekaufte Flatrates'
    };
    return `<div class="leaderboard-table-wrap"><table class="leaderboard-table" aria-label="Rangliste, sortiert nach ${metricLabels[metric] || metricLabels.spending}">
        <thead><tr>
            <th scope="col">Platz</th><th scope="col">Mitglied</th>
            <th scope="col" class="is-numeric">Ausgaben</th><th scope="col" class="is-numeric">Getränke</th>
            <th scope="col" class="is-numeric">Einzelkäufe</th><th scope="col" class="is-numeric">Flatrate-Getränke</th>
            <th scope="col" class="is-numeric">Geschenke</th><th scope="col" class="is-numeric">Flatrates gekauft</th>
        </tr></thead><tbody>${sorted.map((entry, index) => `<tr>
            <td class="leaderboard-rank">${index + 1}.</td><th scope="row">${escapeHtml(entry.name)}</th>
            <td class="is-numeric">${formatEuro(entry.spentCents)}</td><td class="is-numeric">${entry.drinkCount}</td>
            <td class="is-numeric">${entry.singleCount}</td><td class="is-numeric">${entry.flatRateDrinkCount}</td>
            <td class="is-numeric">${entry.giftCount}</td><td class="is-numeric">${entry.flatRatePurchaseCount}</td>
        </tr>`).join('')}</tbody></table></div>`;
}

function renderLeaderboardScope(containerId, entries) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const metric = document.getElementById('leaderboard-sort')?.value || 'spending';
    container.innerHTML = renderLeaderboardTable(calculateLeaderboard(entries), metric);
}

function renderRecentDrinkEntries() {
    const container = document.getElementById('leaderboard-recent-entries');
    if (!container) return;
    const entries = drinkEntriesList
        .filter(entry => !entry.voidedAt)
        .slice()
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    container.innerHTML = entries.length ? entries.map(entry => {
        const timestamp = entry.createdAt?.toDate?.().toLocaleString('de-DE') || 'Zeit unbekannt';
        const description = entry.recordType === 'flatRatePurchase'
            ? `Flatrate-Kauf: ${entry.flatRateName}`
            : `${entry.drinkName} (${entry.issueType === 'single' ? 'Einzelkauf' : entry.issueType === 'flatRate' ? 'Flatrate' : 'Geschenk'})`;
        return `<article class="leaderboard-recent-entry">
            <div class="leaderboard-recent-entry-content">
                <strong>${escapeHtml(entry.userName || 'Unbekannt')}</strong>
                <span>${escapeHtml(description)} · ${formatEuro(Math.max(0, (Number(entry.chargedCents) || 0) - (Number(entry.checkoutDiscountCents) || 0)))}</span>
                <small>${escapeHtml(entry.eventName || 'Hüttenfest')} · ${escapeHtml(timestamp)}</small>
            </div>
            <button class="small-btn delete-btn" type="button" data-ledger-delete="${escapeHtml(entry.id)}" aria-label="Buchung von ${escapeHtml(entry.userName || 'Unbekannt')} löschen">Löschen</button>
        </article>`;
    }).join('') : '<p class="leaderboard-empty-state" role="status">Noch keine Buchungen.</p>';
    container.querySelectorAll('[data-ledger-delete]').forEach(button => {
        button.addEventListener('click', () => {
            const entry = entries.find(item => item.id === button.dataset.ledgerDelete);
            if (entry) voidLedgerEntry(entry);
        });
    });
}

function renderBeverageAuditLogs() {
    const container = document.getElementById('leaderboard-audit-log');
    if (!container || currentUserData?.role !== 'admin') return;
    const logs = beverageAuditLogs
        .slice()
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
        .slice(0, 30);
    container.innerHTML = logs.length ? logs.map(log => {
        const snapshot = log.after || log.before || {};
        const action = log.action === 'created' ? 'erstellt'
            : log.action === 'updated' ? 'bearbeitet'
                : log.action === 'archived' ? 'archiviert'
                    : log.action === 'reactivated' ? 'reaktiviert'
                        : log.action === 'voided' ? 'gelöscht'
                            : 'endgültig gelöscht';
        return `<article class="leaderboard-audit-item">
            <p><strong>${escapeHtml(snapshot.name || snapshot.flatRateName || snapshot.drinkName || 'Produkt')}</strong> ${action} · ${escapeHtml(log.recordedByName || 'Admin')}</p>
            <small>${escapeHtml(log.createdAt?.toDate?.().toLocaleString('de-DE') || 'Zeit unbekannt')}</small>
        </article>`;
    }).join('') : '<p class="leaderboard-empty-state" role="status">Noch keine Produktänderungen.</p>';
}

function getLedgerAuditSnapshot(entry) {
    return {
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
        rewardVoucherId: entry.rewardVoucherId || null
    };
}

async function voidLedgerEntry(entry) {
    if (currentUserData?.role !== 'admin' || !auth.currentUser || entry.voidedAt) return;
    if (entry.recordType === 'flatRatePurchase' && drinkEntriesList.some(item =>
        item.recordType === 'drinkIssue' &&
        item.issueType === 'flatRate' &&
        item.flatRatePurchaseId === entry.id &&
        !item.voidedAt
    )) {
        return alert('Diese Flatrate hat noch erfasste Getränke. Lösche zuerst die zugehörigen Getränkeausgaben.');
    }
    const label = entry.recordType === 'flatRatePurchase' ? entry.flatRateName : entry.drinkName;
    if (!confirm(`Die Buchung "${label}" wirklich löschen? Sie wird aus den Ranglisten entfernt und im Auditprotokoll festgehalten.`)) return;
    const batch = writeBatch(db);
    const auditRef = doc(collection(db, 'beverageAuditLogs'));
    batch.update(doc(db, 'drinkEntries', entry.id), {
        voidedAt: serverTimestamp(),
        voidedBy: auth.currentUser.uid,
        voidedByName: currentUserData.name || auth.currentUser.email || 'Administrator'
    });
    batch.set(auditRef, {
        type: 'ledger',
        itemId: entry.id,
        action: 'voided',
        before: getLedgerAuditSnapshot(entry),
        after: { voided: true },
        recordedBy: auth.currentUser.uid,
        recordedByName: currentUserData.name || auth.currentUser.email || 'Administrator',
        createdAt: serverTimestamp()
    });
    try {
        await batch.commit();
    } catch (error) {
        alert(`Buchung konnte nicht gelöscht werden: ${error.message}`);
    }
}

function renderDrinkLeaderboard() {
    updateLeaderboardControls();
    renderLeaderboardScope('leaderboard-overall', drinkEntriesList);
    const eventId = document.getElementById('leaderboard-event-select')?.value;
    renderLeaderboardScope(
        'leaderboard-event',
        eventId ? drinkEntriesList.filter(entry => entry.invitationId === eventId) : []
    );
    renderRecentDrinkEntries();
    renderBeverageAuditLogs();
}

function renderLeaderboardError(error) {
    const status = document.getElementById('leaderboard-status');
    if (status) status.innerText = `Rangliste konnte nicht geladen werden: ${error.message}`;
    console.error('Rangliste konnte nicht geladen werden:', error);
}

function loadDrinkLeaderboardData() {
    if (leaderboardListenersStarted) return;
    leaderboardListenersStarted = true;
    leaderboardEventsList = Object.entries(invitationsCache).map(([id, invitation]) => ({ id, ...invitation }));
    const sources = [
        ['drinks', data => { drinkCatalog = data; }],
        ['flatRates', data => { flatRatesList = data; }],
        ['drinkEntries', data => { drinkEntriesList = data; }],
        ['achievements', data => { achievementDefinitionsList = data; }],
        ['userAchievements', data => { userAchievementAwardsList = data; }]
    ];
    sources.forEach(([collectionName, assign]) => {
        const unsubscribe = onSnapshot(collection(db, collectionName), snapshot => {
            assign(snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() })));
            updateAchievementArtOptions();
            updateLeaderboardControls();
            renderDrinkLeaderboard();
            renderUserDirectory();
        }, renderLeaderboardError);
        activeUnsubscribes.push(unsubscribe);
    });
    const rewardsUnsubscribe = onSnapshot(
        query(collection(db, 'achievementVouchers'), where('userId', '==', auth.currentUser.uid)),
        snapshot => {
            ownAchievementVouchers = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
            renderUserDirectory();
        },
        error => {
            console.error('Eigene Auszeichnungsgutscheine konnten nicht geladen werden:', error);
            const status = document.getElementById('members-status');
            if (status) status.innerText = 'Eigene Gutscheine konnten nicht geladen werden.';
        }
    );
    activeUnsubscribes.push(rewardsUnsubscribe);
    const registrationVoucherUnsubscribe = onSnapshot(
        doc(db, 'registrationVouchers', auth.currentUser.uid),
        snapshot => {
            ownRegistrationVoucher = snapshot.exists()
                ? { id: snapshot.id, ...snapshot.data() }
                : null;
            renderUserDirectory();
        },
        error => {
            console.error('Registrierungsgutschein konnte nicht geladen werden:', error);
            const status = document.getElementById('members-status');
            if (status) status.innerText = 'Registrierungsgutschein konnte nicht geladen werden.';
        }
    );
    activeUnsubscribes.push(registrationVoucherUnsubscribe);
    if (currentUserData?.role === 'admin') {
        const unsubscribe = onSnapshot(query(
            collection(db, 'beverageAuditLogs'),
            orderBy('createdAt', 'desc'),
            limit(100)
        ), snapshot => {
            beverageAuditLogs = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
            renderBeverageAuditLogs();
        }, renderLeaderboardError);
        activeUnsubscribes.push(unsubscribe);
    }
}

document.getElementById('leaderboard-event-select')?.addEventListener('change', renderDrinkLeaderboard);
document.getElementById('leaderboard-sort')?.addEventListener('change', renderDrinkLeaderboard);
['leaderboard-drink-event', 'leaderboard-drink-user', 'leaderboard-drink-choice', 'leaderboard-drink-type']
    .forEach(id => document.getElementById(id)?.addEventListener('change', () => {
        updateFlatRateEntitlementOptions();
        updateDrinkChargePreview();
    }));

document.getElementById('leaderboard-save-drink')?.addEventListener('click', async () => {
    if (currentUserData?.role !== 'admin') return;
    const name = document.getElementById('leaderboard-drink-name').value.trim();
    const priceCents = getEuroCents('leaderboard-drink-price');
    if (!name || priceCents === null) return alert('Bitte gib einen Getränkenamen und einen gültigen Preis ein.');
    const before = drinkCatalog.find(item => item.id === editingDrinkId);
    const after = { name, priceCents, active: true };
    try {
        if (before) {
            await commitCatalogChange({
                type: 'drink', itemId: before.id, action: 'updated', before, after,
                apply: batch => batch.update(doc(db, 'drinks', before.id), { ...after, updatedAt: serverTimestamp() })
            });
        } else {
            const itemRef = doc(collection(db, 'drinks'));
            await commitCatalogChange({
                type: 'drink', itemId: itemRef.id, action: 'created', before: null, after,
                apply: batch => batch.set(itemRef, { ...after, createdAt: serverTimestamp() })
            });
        }
        resetDrinkEditor();
    } catch (error) {
        alert(`Getränk konnte nicht gespeichert werden: ${error.message}`);
    }
});

document.getElementById('leaderboard-cancel-drink-edit')?.addEventListener('click', resetDrinkEditor);

document.getElementById('leaderboard-save-flatrate')?.addEventListener('click', async () => {
    if (currentUserData?.role !== 'admin') return;
    const name = document.getElementById('leaderboard-flatrate-name').value.trim();
    const priceCents = getEuroCents('leaderboard-flatrate-price');
    const drinkIds = Array.from(selectedFlatRateDrinkIds)
        .filter(id => getActiveCatalogItems(drinkCatalog).some(drink => drink.id === id));
    if (!name || priceCents === null || !drinkIds.length) {
        return alert('Bitte gib einen Namen und Preis ein und wähle mindestens ein aktives Getränk aus.');
    }
    const before = flatRatesList.find(rate => rate.id === editingFlatRateId);
    const after = { name, priceCents, drinkIds, active: true };
    try {
        if (before) {
            await commitCatalogChange({
                type: 'flatRate', itemId: before.id, action: 'updated', before, after,
                apply: batch => batch.update(doc(db, 'flatRates', before.id), { ...after, updatedAt: serverTimestamp() })
            });
        } else {
            const itemRef = doc(collection(db, 'flatRates'));
            await commitCatalogChange({
                type: 'flatRate', itemId: itemRef.id, action: 'created', before: null, after,
                apply: batch => batch.set(itemRef, { ...after, createdAt: serverTimestamp() })
            });
        }
        resetFlatRateEditor();
    } catch (error) {
        alert(`Flatrate konnte nicht gespeichert werden: ${error.message}`);
    }
});

document.getElementById('leaderboard-cancel-flatrate-edit')?.addEventListener('click', resetFlatRateEditor);
document.getElementById('leaderboard-flatrate-drink-search')?.addEventListener('input', renderFlatRateDrinkChips);
document.getElementById('leaderboard-select-all-drinks')?.addEventListener('click', () => {
    const searchTerm = document.getElementById('leaderboard-flatrate-drink-search')?.value.trim().toLocaleLowerCase('de-DE') || '';
    getActiveCatalogItems(drinkCatalog)
        .filter(drink => `${drink.name || ''} ${formatEuro(drink.priceCents)}`.toLocaleLowerCase('de-DE').includes(searchTerm))
        .forEach(drink => selectedFlatRateDrinkIds.add(drink.id));
    renderFlatRateDrinkChips();
});
document.getElementById('leaderboard-clear-drinks')?.addEventListener('click', () => {
    selectedFlatRateDrinkIds.clear();
    renderFlatRateDrinkChips();
});

document.getElementById('leaderboard-record-drink-issue')?.addEventListener('click', async () => {
    if (currentUserData?.role !== 'admin' || !auth.currentUser) return;
    const event = getSelectedEvent('leaderboard-drink-event');
    const user = getSelectedUser('leaderboard-drink-user');
    const drink = drinkCatalog.find(item => item.id === document.getElementById('leaderboard-drink-choice').value && item.active !== false);
    const issueType = document.getElementById('leaderboard-drink-type').value;
    const purchase = drinkEntriesList.find(entry =>
        entry.id === document.getElementById('leaderboard-flat-rate-entitlement')?.value &&
        entry.recordType === 'flatRatePurchase' &&
        entry.userId === user?.id &&
        entry.invitationId === event?.id &&
        (entry.coveredDrinkIds || []).includes(drink?.id)
    );
    if (!event || !user || !drink) return alert('Bitte wähle Hüttenfest, Account und Getränk aus.');
    if (!['single', 'flatRate', 'gift'].includes(issueType)) return alert('Bitte wähle eine gültige Ausgabeart aus.');
    if (issueType === 'flatRate' && !purchase) return alert('Für dieses Getränk wurde für dieses Mitglied bei diesem Hüttenfest keine passende Flatrate gekauft.');
    const chargedCents = issueType === 'single' ? Number(drink.priceCents) : 0;
    try {
        await addDoc(collection(db, 'drinkEntries'), {
            recordType: 'drinkIssue',
            invitationId: event.id,
            eventName: event.subject || 'Hüttenfest',
            userId: user.id,
            userName: user.name || user.email || 'Nutzer',
            drinkId: drink.id,
            drinkName: drink.name,
            drinkPriceCents: Number(drink.priceCents),
            drinkAlcoholFree: drink.alcoholFree === true,
            ...(Number.isInteger(drink.costCents) ? { drinkCostCents: drink.costCents } : {}),
            issueType,
            flatRatePurchaseId: issueType === 'flatRate' ? purchase.id : null,
            chargedCents,
            createdAt: serverTimestamp(),
            recordedBy: auth.currentUser.uid,
            recordedByName: currentUserData.name || auth.currentUser.email || 'Administrator'
        });
        alert(`${drink.name} wurde als ${issueType === 'single' ? 'Einzelkauf' : issueType === 'flatRate' ? 'Flatrate-Getränk' : 'Geschenk'} erfasst (${formatEuro(chargedCents)}).`);
    } catch (error) {
        alert(`Getränkeausgabe konnte nicht erfasst werden: ${error.message}`);
    }
});

document.getElementById('leaderboard-record-flat-purchase-new')?.addEventListener('click', async () => {
    if (currentUserData?.role !== 'admin' || !auth.currentUser) return;
    const event = getSelectedEvent('leaderboard-flat-purchase-event');
    const user = getSelectedUser('leaderboard-flat-purchase-user');
    const rate = getActiveCatalogItems(flatRatesList).find(item => item.id === document.getElementById('leaderboard-flat-purchase-choice').value);
    if (!event || !user || !rate) return alert('Bitte wähle Hüttenfest, Account und Flatrate aus.');
    try {
        await addDoc(collection(db, 'drinkEntries'), {
            recordType: 'flatRatePurchase',
            invitationId: event.id,
            eventName: event.subject || 'Hüttenfest',
            userId: user.id,
            userName: user.name || user.email || 'Nutzer',
            flatRateId: rate.id,
            flatRateName: rate.name,
            flatRatePriceCents: Number(rate.priceCents),
            coveredDrinkIds: rate.drinkIds || [],
            chargedCents: Number(rate.priceCents),
            createdAt: serverTimestamp(),
            recordedBy: auth.currentUser.uid,
            recordedByName: currentUserData.name || auth.currentUser.email || 'Administrator'
        });
        alert(`${rate.name} wurde für ${user.name || user.email} beim Hüttenfest erfasst.`);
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
    if (locationsListenerStarted) return;
    locationsListenerStarted = true;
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
    const endTime = document.getElementById('invitation-end-time-picker').value;
    const location = document.getElementById('invitation-location-input').value.trim();
    const subjectTemplate = document.getElementById('email-subject-input').value;
    const messageTemplate = document.getElementById('email-message-input').value;
    const center = map ? map.getCenter() : { lat: 47.5750, lng: 8.2860 };
    const mapsUrl = `https://www.google.com/maps?q=${center.lat},${center.lng}`;

    if (!parseInvitationDate(datetime) || (endTime && !isInvitationEndTimeValid(datetime, endTime))) {
        alert('Bitte gib eine gültige Startzeit ein; die Endzeit muss später am selben Tag liegen.');
        return;
    }

    const recipientIds = selectedUsers.map(user => user.id);

    let invitationSaved = false;
    try {
        const invitationRef = await addDoc(collection(db, "invitations"), {
            createdBy: auth.currentUser.email,
            recipientIds,
            datetime,
            ...(endTime ? { endTime } : {}),
            subject: subjectTemplate,
            details: messageTemplate,
            ...(location ? { location } : {}),
            mapsUrl,
            createdAt: serverTimestamp()
        });
        invitationSaved = true;

        let calendarSyncError = '';
        let calendarSyncQueued = false;
        let calendarSyncBackgroundQueued = false;
        try {
            const calendarResult = await syncInvitationWithGoogleCalendar({
                id: invitationRef.id,
                datetime,
                endTime,
                subject: subjectTemplate,
                details: messageTemplate,
                location,
                mapsUrl
            });
            calendarSyncQueued = Boolean(calendarResult?.queued);
            calendarSyncBackgroundQueued = Boolean(calendarResult?.backgroundQueued);
        } catch (error) {
            console.error('Einladung wurde gespeichert, Google Kalender konnte aber nicht synchronisiert werden:', error);
            calendarSyncError = error.message || 'Unbekannter Fehler';
        }

        const portalUrl = "https://huette-dangstetten.vercel.app/"; // Deine Domain

const result = await dispatchNotifications(
    auth.currentUser,
    'invitations',
    selectedUsers.map(user => user.id),
    subjectTemplate || 'Neue Einladung',
    messageTemplate || datetime,
    {
        invitationId: invitationRef.id,
        datetime,
        maps_url: mapsUrl,
        portal_url: portalUrl,
        rsvp_yes_url: `${portalUrl}?rsvp_inv=${invitationRef.id}&rsvp_status=yes`,
        rsvp_no_url: `${portalUrl}?rsvp_inv=${invitationRef.id}&rsvp_status=no`
    }
);

        const calendarStatus = calendarSyncError
            ? `Google Kalender konnte nicht synchronisiert werden: ${calendarSyncError}`
            : calendarSyncQueued
                ? `Google-Kalendertermin ist vorgemerkt${calendarSyncBackgroundQueued ? ' und wird im Android-Hintergrund synchronisiert.' : ' und wird beim nächsten Online-Start synchronisiert.'}`
            : 'Termin wurde im gemeinsamen Google Kalender eingetragen.';
        alert(result?.emailEnabled === false
            ? `Einladung im Portal gespeichert. Der E-Mail-Versand ist pausiert; nur die ausgewählten Personen können sie im Portal öffnen. ${calendarStatus}`
            : result?.email
                ? `Einladung gespeichert und für ${result.email} ausgewählte Personen zum E-Mail-Versand vorgemerkt. ${calendarStatus}`
                : `Einladung gespeichert, aber es wurden keine gültigen E-Mail-Adressen gefunden. Die Portal-Zugriffsrechte bleiben bestehen. ${calendarStatus}`);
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
    const endTime = document.getElementById('invitation-end-time-picker').value;
    const location = document.getElementById('invitation-location-input').value.trim();
    const subjectTemplate = document.getElementById('email-subject-input').value;
    const messageTemplate = document.getElementById('email-message-input').value;
    const center = map ? map.getCenter() : { lat: 47.5750, lng: 8.2860 };
    const mapsUrl = `https://www.google.com/maps?q=${center.lat},${center.lng}`;
    const recipientIds = selectedUsers.map(user => user.id);

    if (!parseInvitationDate(datetime) || (endTime && !isInvitationEndTimeValid(datetime, endTime))) {
        alert('Bitte gib eine gültige Startzeit ein; die Endzeit muss später am selben Tag liegen.');
        return;
    }

    let invitationSaved = false;
    try {
        await updateDoc(doc(db, "invitations", invId), {
            recipientIds,
            recipients: deleteField(),
            datetime,
            endTime: endTime || deleteField(),
            subject: subjectTemplate,
            details: messageTemplate,
            location: location || deleteField(),
            mapsUrl,
            updatedAt: serverTimestamp()
        });
        invitationSaved = true;

        let calendarSyncError = '';
        let calendarSyncQueued = false;
        let calendarSyncBackgroundQueued = false;
        try {
            const calendarResult = await syncInvitationWithGoogleCalendar({
                id: invId,
                datetime,
                endTime,
                subject: subjectTemplate,
                details: messageTemplate,
                location,
                mapsUrl
            });
            calendarSyncQueued = Boolean(calendarResult?.queued);
            calendarSyncBackgroundQueued = Boolean(calendarResult?.backgroundQueued);
        } catch (error) {
            console.error('Einladung wurde aktualisiert, Google Kalender konnte aber nicht synchronisiert werden:', error);
            calendarSyncError = error.message || 'Unbekannter Fehler';
        }

        const portalUrl = "https://huette-dangstetten.vercel.app/";
        const result = await dispatchNotifications(
            auth.currentUser,
            'invitations',
            selectedUsers.map(user => user.id),
            subjectTemplate || 'Einladung aktualisiert',
            messageTemplate || datetime,
            {
                invitationId: invId,
                datetime,
                maps_url: mapsUrl,
                portal_url: portalUrl,
                rsvp_yes_url: `${portalUrl}?rsvp_inv=${invId}&rsvp_status=yes`,
                rsvp_no_url: `${portalUrl}?rsvp_inv=${invId}&rsvp_status=no`
            }
        );

        resetSendButtonToCreate();
        const calendarStatus = calendarSyncError
            ? `Google Kalender konnte nicht synchronisiert werden: ${calendarSyncError}`
            : calendarSyncQueued
                ? `Google-Kalendertermin ist vorgemerkt${calendarSyncBackgroundQueued ? ' und wird im Android-Hintergrund synchronisiert.' : ' und wird beim nächsten Online-Start synchronisiert.'}`
            : 'Termin wurde im gemeinsamen Google Kalender aktualisiert.';
        alert(result?.emailEnabled === false
            ? `Einladung im Portal aktualisiert. Der E-Mail-Versand ist pausiert; nur die ausgewählten Personen können sie im Portal öffnen. ${calendarStatus}`
            : result?.email
                ? `Einladung aktualisiert und für ${result.email} ausgewählte Personen zum E-Mail-Versand vorgemerkt. ${calendarStatus}`
                : `Einladung aktualisiert, aber es wurden keine gültigen E-Mail-Adressen gefunden. Die Portal-Zugriffsrechte bleiben bestehen. ${calendarStatus}`);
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

function isInvitationEndTimeValid(datetime, endTime) {
    const startMatch = String(datetime || '').trim().match(/(?:^|\s)(\d{1,2}):(\d{2})$/);
    const endMatch = String(endTime || '').trim().match(/^(\d{2}):(\d{2})$/);
    if (!parseInvitationDate(datetime) || !startMatch || !endMatch) return false;
    const startMinutes = Number(startMatch[1]) * 60 + Number(startMatch[2]);
    const endMinutes = Number(endMatch[1]) * 60 + Number(endMatch[2]);
    return startMinutes < 24 * 60 && Number(startMatch[2]) < 60 &&
        endMinutes < 24 * 60 && Number(endMatch[2]) < 60 && endMinutes > startMinutes;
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

function renderHomeCalendar() {
    const grid = document.getElementById('home-calendar-grid');
    const monthLabel = document.getElementById('home-calendar-month');
    if (!grid || !monthLabel) return;

    const year = homeCalendarMonth.getFullYear();
    const month = homeCalendarMonth.getMonth();
    const today = new Date();
    monthLabel.textContent = homeCalendarMonth.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    const eventsByDay = new Map();
    Object.entries(invitationsCache).forEach(([invitationId, invitation]) => {
        if (!canUserRespondToInvitation(invitation)) return;
        const date = parseInvitationDate(invitation.datetime);
        if (!date || date.getFullYear() !== year || date.getMonth() !== month) return;
        const day = date.getDate();
        const events = eventsByDay.get(day) || [];
        events.push({ invitationId, invitation, date, isCalendarEvent: false });
        eventsByDay.set(day, events);
    });
    Object.entries(calendarEventsCache).forEach(([calendarEventId, calendarEvent]) => {
        const date = parseInvitationDate(calendarEvent.datetime);
        if (!date || date.getFullYear() !== year || date.getMonth() !== month) return;
        const day = date.getDate();
        const events = eventsByDay.get(day) || [];
        events.push({ calendarEventId, invitation: calendarEvent, date, isCalendarEvent: true });
        eventsByDay.set(day, events);
    });

    const weekdays = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
    const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cellCount = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
    const weekdayMarkup = weekdays.map(day => `<div class="home-calendar-weekday" role="columnheader">${day}</div>`).join('');
    const dayMarkup = Array.from({ length: cellCount }, (_, index) => {
        const day = index - firstWeekday + 1;
        if (day < 1 || day > daysInMonth) return '<div class="home-calendar-day is-empty" role="gridcell" aria-hidden="true"></div>';
        const isToday = year === today.getFullYear() && month === today.getMonth() && day === today.getDate();
        const todayAttribute = isToday ? 'aria-current="date"' : '';
        const dayLabel = `${isToday ? 'Heute, ' : ''}${day}. ${monthLabel.textContent}`;
        const events = (eventsByDay.get(day) || []).sort((first, second) => first.date - second.date);
        const eventMarkup = events.slice(0, 3).map(({ invitationId, calendarEventId, invitation, date, isCalendarEvent }) => {
            const hasTime = /\d{1,2}:\d{2}/.test(String(invitation.datetime || ''));
            const time = hasTime
                ? `${date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}${invitation.endTime ? `–${invitation.endTime}` : ''}`
                : 'Ganztägig';
            const title = `${invitation.subject || 'Termin'} · ${time}`;
            const eventAttribute = isCalendarEvent
                ? `data-home-calendar-event="${escapeHtml(calendarEventId)}"`
                : `data-home-invitation="${escapeHtml(invitationId)}"`;
            return `<button type="button" class="home-calendar-event${isCalendarEvent ? ' is-standalone' : ''}" ${eventAttribute} title="${escapeHtml(title)}">${escapeHtml(title)}</button>`;
        }).join('');
        const moreMarkup = events.length > 3
            ? `<span class="home-calendar-more">+${events.length - 3} weitere</span>`
            : '';
        return `<div class="home-calendar-day${events.length ? ' has-events' : ''}${isToday ? ' is-today' : ''}" role="gridcell" ${todayAttribute} aria-label="${escapeHtml(dayLabel)}">
            <span class="home-calendar-day-number">${day}</span>${eventMarkup}${moreMarkup}
        </div>`;
    }).join('');
    grid.innerHTML = `${weekdayMarkup}${dayMarkup}`;
}

document.getElementById('home-calendar-prev')?.addEventListener('click', () => {
    homeCalendarMonth = new Date(homeCalendarMonth.getFullYear(), homeCalendarMonth.getMonth() - 1, 1);
    renderHomeCalendar();
});
document.getElementById('home-calendar-next')?.addEventListener('click', () => {
    homeCalendarMonth = new Date(homeCalendarMonth.getFullYear(), homeCalendarMonth.getMonth() + 1, 1);
    renderHomeCalendar();
});
document.getElementById('home-calendar-today')?.addEventListener('click', () => {
    const today = new Date();
    homeCalendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    renderHomeCalendar();
});
document.getElementById('home-calendar-grid')?.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const invitationButton = event.target.closest('[data-home-invitation]');
    if (invitationButton) window.openInvitationModal(invitationButton.dataset.homeInvitation);
    const calendarEventButton = event.target.closest('[data-home-calendar-event]');
    if (calendarEventButton) openCalendarEventDetails(calendarEventButton.dataset.homeCalendarEvent);
});

const calendarEventFormModal = document.getElementById('calendar-event-form-modal');
const calendarEventForm = document.getElementById('calendar-event-form');
const calendarEventFormStatus = document.getElementById('calendar-event-form-status');
const calendarEventAudienceOptions = document.getElementById('calendar-event-audience-options');
const calendarEventSelectedMembers = document.getElementById('calendar-event-selected-members');
const calendarEventDetailsModal = document.getElementById('calendar-event-details-modal');
let activeCalendarEventDetailsId = '';

function getSelectedCalendarEventAudienceUserIds() {
    return Array.from(calendarEventAudienceOptions?.querySelectorAll('[data-calendar-event-recipient]:checked') || [])
        .map(input => input.value);
}

function renderCalendarEventAudienceOptions() {
    if (!calendarEventAudienceOptions) return;
    const selectedUserIds = new Set(getSelectedCalendarEventAudienceUserIds());
    calendarEventAudienceOptions.innerHTML = usersList.length
        ? usersList.map(user => `
            <label class="task-assignee-option ${selectedUserIds.has(user.id) ? 'selected' : ''}">
                <input type="checkbox" data-calendar-event-recipient value="${escapeHtml(user.id)}" ${selectedUserIds.has(user.id) ? 'checked' : ''}>
                <span>${escapeHtml(user.name || user.email || 'Nutzer')}<small>${escapeHtml(user.email || '')}</small></span>
            </label>
        `).join('')
        : '<p class="admin-empty-state">Nutzerliste wird geladen …</p>';
}

function updateCalendarEventAudienceForm() {
    const selected = calendarEventForm?.querySelector('[name="calendar-event-audience"]:checked')?.value === 'selected';
    calendarEventSelectedMembers?.classList.toggle('hidden', !selected);
}

function setCalendarEventAudienceSelection(checked) {
    calendarEventAudienceOptions?.querySelectorAll('[data-calendar-event-recipient]').forEach(input => {
        input.checked = checked;
        input.closest('label')?.classList.toggle('selected', checked);
    });
}

function closeCalendarEventForm() {
    calendarEventFormModal?.classList.add('hidden');
}

function openCalendarEventForm() {
    if (currentUserData?.role !== 'admin' || !calendarEventFormModal) return;
    calendarEventForm?.reset();
    renderCalendarEventAudienceOptions();
    updateCalendarEventAudienceForm();
    calendarEventFormStatus.textContent = '';
    calendarEventFormModal.classList.remove('hidden');
    document.getElementById('calendar-event-subject')?.focus();
}

function closeCalendarEventDetails() {
    calendarEventDetailsModal?.classList.add('hidden');
    activeCalendarEventDetailsId = '';
}

function openCalendarEventDetails(eventId) {
    const calendarEvent = calendarEventsCache[eventId];
    if (!calendarEvent || !calendarEventDetailsModal) return;
    activeCalendarEventDetailsId = eventId;
    const date = parseInvitationDate(calendarEvent.datetime);
    const hasTime = /\d{1,2}:\d{2}/.test(String(calendarEvent.datetime || ''));
    document.getElementById('calendar-event-details-title').textContent = calendarEvent.subject || 'Termin';
    let dateLabel = date?.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) || '';
    if (date && hasTime) {
        dateLabel += ` · ${date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
        if (calendarEvent.endTime) dateLabel += `–${calendarEvent.endTime}`;
    } else if (date) {
        dateLabel += ' · Ganztägig';
    }
    document.getElementById('calendar-event-details-datetime').textContent = dateLabel || calendarEvent.datetime || '';
    const description = [calendarEvent.details, calendarEvent.location ? `Ort: ${calendarEvent.location}` : ''].filter(Boolean).join('\n\n');
    document.getElementById('calendar-event-details-description').textContent = description || 'Keine weiteren Details.';
    document.getElementById('calendar-event-details-status').textContent = '';
    document.getElementById('calendar-event-delete')?.classList.toggle('hidden', currentUserData?.role !== 'admin');
    calendarEventDetailsModal.classList.remove('hidden');
}

document.getElementById('home-calendar-create-event')?.addEventListener('click', openCalendarEventForm);
document.getElementById('calendar-event-form-close')?.addEventListener('click', closeCalendarEventForm);
document.getElementById('calendar-event-form-cancel')?.addEventListener('click', closeCalendarEventForm);
calendarEventFormModal?.addEventListener('click', event => {
    if (event.target === calendarEventFormModal) closeCalendarEventForm();
});
document.getElementById('calendar-event-details-close')?.addEventListener('click', closeCalendarEventDetails);
document.getElementById('calendar-event-details-dismiss')?.addEventListener('click', closeCalendarEventDetails);
calendarEventDetailsModal?.addEventListener('click', event => {
    if (event.target === calendarEventDetailsModal) closeCalendarEventDetails();
});
calendarEventForm?.querySelectorAll('[name="calendar-event-audience"]').forEach(input => {
    input.addEventListener('change', updateCalendarEventAudienceForm);
});
calendarEventAudienceOptions?.addEventListener('change', event => {
    const checkbox = event.target.closest('[data-calendar-event-recipient]');
    if (checkbox) checkbox.closest('label')?.classList.toggle('selected', checkbox.checked);
});
document.getElementById('calendar-event-select-all')?.addEventListener('click', () => setCalendarEventAudienceSelection(true));
document.getElementById('calendar-event-clear-selection')?.addEventListener('click', () => setCalendarEventAudienceSelection(false));

calendarEventForm?.addEventListener('submit', async event => {
    event.preventDefault();
    if (currentUserData?.role !== 'admin' || !auth.currentUser) {
        calendarEventFormStatus.textContent = 'Nur Admins dürfen allgemeine Termine erstellen.';
        return;
    }
    const subject = document.getElementById('calendar-event-subject').value.trim();
    const date = document.getElementById('calendar-event-date').value;
    const time = document.getElementById('calendar-event-time').value;
    const endTime = document.getElementById('calendar-event-end-time').value;
    const location = document.getElementById('calendar-event-location').value.trim();
    const details = document.getElementById('calendar-event-details').value.trim();
    const selectedAudience = calendarEventForm.querySelector('[name="calendar-event-audience"]:checked')?.value === 'selected';
    const audienceUserIds = selectedAudience ? getSelectedCalendarEventAudienceUserIds() : [];
    if (!subject || !date) return;
    if (endTime && (!time || endTime <= time)) {
        calendarEventFormStatus.textContent = 'Die Endzeit muss nach einer angegebenen Startzeit liegen.';
        return;
    }
    if (selectedAudience && !audienceUserIds.length) {
        calendarEventFormStatus.textContent = 'Wähle mindestens eine Person aus oder stelle die Sichtbarkeit auf alle Mitglieder.';
        return;
    }
    const [year, month, day] = date.split('-');
    const datetime = `${day}.${month}.${year}${time ? ` ${time}` : ''}`;
    const submitButton = calendarEventForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    calendarEventFormStatus.textContent = 'Termin wird gespeichert …';

    try {
        const eventCollection = selectedAudience ? 'targetedCalendarEvents' : 'calendarEvents';
        const eventData = {
            subject,
            datetime,
            details,
            createdByUid: auth.currentUser.uid,
            createdAt: serverTimestamp()
        };
        if (endTime) eventData.endTime = endTime;
        if (location) eventData.location = location;
        if (selectedAudience) eventData.audienceUserIds = audienceUserIds;
        const eventRef = await addDoc(collection(db, eventCollection), eventData);
        let calendarStatus = '';
        if (selectedAudience) {
            calendarStatus = 'Der Termin erscheint nicht im gemeinsamen Google Kalender.';
        } else {
            try {
                const calendarResult = await syncCalendarEventWithGoogleCalendar({
                    id: eventRef.id, subject, datetime, endTime, details, location
                });
                calendarStatus = calendarResult?.queued
                    ? `Er ist für Google Kalender vorgemerkt${calendarResult.backgroundQueued ? ' und wird im Android-Hintergrund synchronisiert.' : ' und wird beim nächsten Online-Start synchronisiert.'}`
                    : 'Er wurde außerdem im gemeinsamen Google Kalender gespeichert.';
            } catch (error) {
                console.error('Allgemeiner Termin konnte nicht nach Google Kalender synchronisiert werden:', error);
                calendarStatus = `Google Kalender konnte nicht synchronisiert werden: ${error.message}`;
            }
        }
        let notificationStatus = '';
        try {
            const recipientUids = selectedAudience ? audienceUserIds : usersList.map(user => user.id);
            const notificationResults = [];
            for (let index = 0; index < recipientUids.length; index += 100) {
                notificationResults.push(await dispatchNotifications(
                    auth.currentUser,
                    'calendarEvents',
                    recipientUids.slice(index, index + 100),
                    `Neuer Termin: ${subject}`,
                    `${datetime}${details ? `\n\n${details}` : ''}`,
                    {
                        calendarEventId: eventRef.id,
                        eventTitle: subject,
                        datetime,
                        portal_url: 'https://huette-dangstetten.vercel.app/'
                    }
                ));
            }
            const notificationEmailCount = notificationResults.reduce((count, result) => count + (result?.email || 0), 0);
            const notificationEmailErrors = notificationResults.flatMap(result => result?.emailErrors || []);
            if (notificationEmailErrors.length) {
                notificationStatus = `E-Mail-Auftrag konnte nicht vollständig verarbeitet werden: ${notificationEmailErrors[0]}`;
            } else if (notificationResults.some(result => result?.emailEnabled === false)) {
                notificationStatus = 'Der globale E-Mail-Versand ist pausiert.';
            } else if (notificationEmailCount) {
                notificationStatus = `E-Mail-Auftrag für ${notificationEmailCount} Person(en) wurde vorgemerkt.`;
            } else {
                notificationStatus = 'Keine E-Mail wurde vorgemerkt; Empfänger können ihre Benachrichtigungseinstellungen prüfen.';
            }
        } catch (error) {
            console.error('Allgemeiner Termin wurde gespeichert, Benachrichtigung konnte aber nicht versendet werden:', error);
            notificationStatus = `Benachrichtigung konnte nicht versendet werden: ${error.message}`;
        }
        const audienceStatus = selectedAudience
            ? `Termin wurde für ${audienceUserIds.length} ausgewählte Personen gespeichert.`
            : 'Termin wurde für alle Mitglieder gespeichert.';
        calendarEventFormStatus.textContent = [audienceStatus, calendarStatus, notificationStatus].filter(Boolean).join(' ');
        calendarEventForm.reset();
        updateCalendarEventAudienceForm();
    } catch (error) {
        console.error('Allgemeiner Termin konnte nicht gespeichert werden:', error);
        calendarEventFormStatus.textContent = error.message || 'Der Termin konnte nicht gespeichert werden.';
    } finally {
        submitButton.disabled = false;
    }
});

document.getElementById('calendar-event-delete')?.addEventListener('click', async event => {
    const eventId = activeCalendarEventDetailsId;
    const calendarEvent = calendarEventsCache[eventId];
    if (currentUserData?.role !== 'admin' || !eventId || !calendarEvent) return;
    if (!confirm('Diesen allgemeinen Termin wirklich löschen?')) return;
    const button = event.currentTarget;
    const status = document.getElementById('calendar-event-details-status');
    button.disabled = true;
    status.textContent = 'Termin wird gelöscht …';
    try {
        let calendarResult = null;
        if (calendarEvent.eventCollection !== 'targetedCalendarEvents') {
            calendarResult = await deleteCalendarEventFromGoogleCalendar(calendarEvent.id || eventId);
        }
        await deleteDoc(doc(db, calendarEvent.eventCollection || 'calendarEvents', calendarEvent.id || eventId));
        closeCalendarEventDetails();
        if (calendarResult?.queued) {
            showRsvpToast('Löschung ist vorgemerkt und wird bei Netzwerkverbindung an Google Kalender gesendet.', 'info');
        }
    } catch (error) {
        console.error('Allgemeiner Termin konnte nicht gelöscht werden:', error);
        status.textContent = error.message || 'Der Termin konnte nicht gelöscht werden.';
    } finally {
        button.disabled = false;
    }
});

let calendarFeedUrl = '';
const calendarFeedModal = document.getElementById('calendar-feed-modal');
const calendarFeedUrlInput = document.getElementById('calendar-feed-url');
const calendarFeedStatus = document.getElementById('calendar-feed-status');
const calendarFeedGenerateButton = document.getElementById('calendar-feed-generate');
const calendarFeedCopyButton = document.getElementById('calendar-feed-copy');
const calendarFeedOpenLink = document.getElementById('calendar-feed-open');

function renderCalendarFeedLink() {
    if (!calendarFeedUrlInput || !calendarFeedOpenLink) return;
    calendarFeedUrlInput.value = calendarFeedUrl;
    calendarFeedCopyButton?.classList.toggle('hidden', !calendarFeedUrl);
    calendarFeedOpenLink.classList.toggle('hidden', !calendarFeedUrl);
    if (calendarFeedUrl) {
        const webcalUrl = new URL(calendarFeedUrl);
        webcalUrl.protocol = 'webcal:';
        calendarFeedOpenLink.href = webcalUrl.toString();
    } else {
        calendarFeedOpenLink.removeAttribute('href');
    }
}

function updateCalendarFeedLinkFromInput() {
    if (!calendarFeedUrlInput) return;
    const value = calendarFeedUrlInput.value.trim();
    try {
        const url = new URL(value);
        const workerOrigin = new URL(IMAGE_WORKER_BASE_URL).origin;
        if (url.origin !== workerOrigin || url.pathname !== '/calendar-feed' ||
            !url.searchParams.get('uid') || !/^[A-Za-z0-9_-]{43}$/.test(url.searchParams.get('token') || '')) {
            throw new Error('Ungültiger Kalender-Link.');
        }
        calendarFeedUrl = url.toString();
    } catch {
        calendarFeedUrl = '';
    }
    calendarFeedCopyButton?.classList.toggle('hidden', !calendarFeedUrl);
    calendarFeedOpenLink?.classList.toggle('hidden', !calendarFeedUrl);
    if (calendarFeedUrl && calendarFeedOpenLink) {
        const webcalUrl = new URL(calendarFeedUrl);
        webcalUrl.protocol = 'webcal:';
        calendarFeedOpenLink.href = webcalUrl.toString();
    } else {
        calendarFeedOpenLink?.removeAttribute('href');
    }
}

calendarFeedUrlInput?.addEventListener('focus', () => calendarFeedUrlInput.select());
calendarFeedUrlInput?.addEventListener('input', updateCalendarFeedLinkFromInput);

function openCalendarFeedModal() {
    if (!calendarFeedModal) return;
    calendarFeedStatus.textContent = '';
    renderCalendarFeedLink();
    calendarFeedModal.classList.remove('hidden');
    calendarFeedGenerateButton?.focus();
}

function closeCalendarFeedModal() {
    calendarFeedModal?.classList.add('hidden');
}

document.getElementById('home-calendar-subscribe')?.addEventListener('click', openCalendarFeedModal);
document.getElementById('calendar-feed-close')?.addEventListener('click', closeCalendarFeedModal);
calendarFeedModal?.addEventListener('click', event => {
    if (event.target === calendarFeedModal) closeCalendarFeedModal();
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !calendarFeedModal?.classList.contains('hidden')) closeCalendarFeedModal();
});

calendarFeedGenerateButton?.addEventListener('click', async () => {
    if (!auth.currentUser) {
        calendarFeedStatus.textContent = 'Bitte melde dich erneut an und versuche es noch einmal.';
        return;
    }
    if (calendarFeedUrl && !window.confirm('Der bisherige Abo-Link wird sofort ungültig. Möchtest du wirklich einen neuen erstellen?')) return;

    calendarFeedGenerateButton.disabled = true;
    calendarFeedStatus.textContent = 'Persönlicher Kalender-Link wird erstellt …';
    try {
        const response = await fetch(CALENDAR_FEED_LINK_WORKER_URL, {
            method: 'POST',
            headers: { Authorization: `Bearer ${await auth.currentUser.getIdToken()}` }
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || typeof result.url !== 'string') {
            throw new Error(result.error || 'Der Abo-Link konnte nicht erstellt werden.');
        }
        const feedUrl = new URL(result.url);
        if (feedUrl.origin !== new URL(IMAGE_WORKER_BASE_URL).origin || feedUrl.pathname !== '/calendar-feed') {
            throw new Error('Der Worker hat einen ungültigen Kalender-Link zurückgegeben.');
        }
        calendarFeedUrl = feedUrl.toString();
        renderCalendarFeedLink();
        calendarFeedStatus.textContent = 'Link erstellt. Tippe auf „Link kopieren“ und füge ihn in deinem Kalenderdienst ein.';
    } catch (error) {
        console.error('Persönlicher Kalender-Link konnte nicht erstellt werden:', error);
        calendarFeedStatus.textContent = error.message || 'Der Abo-Link konnte nicht erstellt werden.';
    } finally {
        calendarFeedGenerateButton.disabled = false;
    }
});

calendarFeedCopyButton?.addEventListener('click', async () => {
    if (!calendarFeedUrl || !calendarFeedUrlInput) return;
    try {
        await writeTextToClipboard(calendarFeedUrl);
        calendarFeedStatus.textContent = 'Kalender-Link in die Zwischenablage kopiert.';
    } catch {
        calendarFeedUrlInput.focus();
        calendarFeedUrlInput.select();
        const copied = document.execCommand('copy');
        calendarFeedStatus.textContent = copied
            ? 'Kalender-Link in die Zwischenablage kopiert.'
            : 'Markiere den Link im Feld und kopiere ihn manuell.';
    }
});

function loadHomeInvitationResponse(invitationId, uid) {
    const cacheKey = `${uid}:${invitationId}`;
    const cachedResponse = homeInvitationResponsesCache.get(cacheKey);
    if (cachedResponse?.expiresAt > Date.now()) return Promise.resolve(cachedResponse.response);

    const pendingRequest = homeInvitationResponseRequests.get(cacheKey);
    if (pendingRequest) return pendingRequest;

    const request = getDoc(doc(db, `invitations/${invitationId}/responses`, uid))
        .then(responseSnapshot => {
            const response = responseSnapshot.exists() ? responseSnapshot.data() : null;
            if (homeInvitationResponseRequests.get(cacheKey) === request) {
                homeInvitationResponsesCache.set(cacheKey, {
                    response,
                    expiresAt: Date.now() + HOME_INVITATION_RESPONSE_CACHE_MS
                });
            }
            return response;
        })
        .finally(() => {
            if (homeInvitationResponseRequests.get(cacheKey) === request) {
                homeInvitationResponseRequests.delete(cacheKey);
            }
        });
    homeInvitationResponseRequests.set(cacheKey, request);
    return request;
}

async function refreshHomeInvitationOverview() {
    const requestId = ++homeInvitationRequestId;
    const uid = auth.currentUser?.uid;
    const email = auth.currentUser?.email;
    if (!uid || !email) return;

    const invitations = Object.entries(invitationsCache)
        .filter(([, invitation]) => canUserRespondToInvitation(invitation));
    homeInvitationError = '';
    try {
        const responses = await Promise.all(invitations.map(async ([invitationId, invitation]) => {
            const response = await loadHomeInvitationResponse(invitationId, uid);
            return { invitationId, invitation, response, date: parseInvitationDate(invitation.datetime) };
        }));
        if (requestId !== homeInvitationRequestId) return;

        const now = new Date();
        homeAttendedFestivalCount = responses.filter(item =>
            item.response?.status === 'yes' &&
            (item.invitation.endedAt || (item.date && item.date.getTime() < now.getTime()))
        ).length;
        homePendingInvitations = responses
            .filter(item => !item.response?.status || !['yes', 'no'].includes(item.response.status))
            .sort((a, b) => (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity));
        homeInvitedEvents = responses
            .filter(item => item.response?.status !== 'no' && (
                isInvitationRecipient(item.invitation, auth.currentUser) ||
                Boolean(item.response?.status && item.response.status !== 'no')
            ))
            .sort((a, b) => (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity));
        homeUpcomingEvents = responses
            .filter(item => item.response?.status === 'yes' && item.date && item.date >= now)
            .sort((a, b) => a.date.getTime() - b.date.getTime());
        renderInvitationList();
        renderHomeOverview();
        if (selectedUserProfileId === uid) {
            const user = usersList.find(item => item.id === uid);
            if (user) renderUserProfile(user);
        }
    } catch (error) {
        if (requestId !== homeInvitationRequestId) return;
        console.error('Einladungsübersicht konnte nicht geladen werden:', error);
        homeInvitationError = 'Einladungen konnten nicht geladen werden.';
        renderInvitationList();
        renderHomeOverview();
    }
}

function renderInvitationList() {
    const container = document.getElementById('invitations-list');
    if (!container) return;
    container.replaceChildren();

    const invitationEntries = Object.entries(invitationsCache)
        .filter(([, invitation]) => canUserRespondToInvitation(invitation))
        .sort(([, first], [, second]) => (second.createdAt?.toMillis?.() || 0) - (first.createdAt?.toMillis?.() || 0));
    invitationEntries.forEach(([invitationId, invitation]) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'card invitation-card';
        card.addEventListener('click', () => window.openInvitationModal(invitationId));
        const isAdmin = currentUserData?.role === 'admin';
        const parsedDate = parseInvitationDate(invitation.datetime);
        const hasTime = /\d{1,2}:\d{2}/.test(String(invitation.datetime || ''));
        const dateLabel = parsedDate
            ? `${parsedDate.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}${hasTime ? ` · ${parsedDate.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}${invitation.endTime ? `–${invitation.endTime}` : ''}` : ' · Ganztägig'}`
            : invitation.datetime || 'Datum nicht angegeben';
        const responseCache = homeInvitationResponsesCache.get(`${auth.currentUser?.uid || ''}:${invitationId}`);
        const responseStatus = responseCache?.response?.status;
        const responseStatusText = responseCache
            ? responseStatus === 'yes'
                ? 'Zugesagt'
                : responseStatus === 'no'
                    ? 'Abgesagt'
                    : responseStatus
                        ? 'Rückmeldung prüfen'
                        : 'Rückmeldung offen'
            : homeInvitationError
                ? 'Rückmeldung nicht verfügbar'
                : 'Rückmeldung wird geladen';
        const responseStatusClass = responseStatus === 'yes'
            ? 'is-yes'
            : responseStatus === 'no'
                ? 'is-no'
                : 'is-pending';
        card.innerHTML = `
            <span class="invitation-card-heading">
                <strong class="invitation-card-title">${escapeHtml(invitation.subject || 'Einladung')}</strong>
                <span class="invitation-card-badges">
                    <span class="invitation-card-response ${responseStatusClass}">${responseStatusText}</span>
                    ${invitation.updatedAt ? '<span class="invitation-card-updated">Aktualisiert</span>' : ''}
                </span>
            </span>
            <span class="invitation-card-details">
                <span class="invitation-card-detail">
                    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
                    <time${parsedDate ? ` datetime="${parsedDate.toISOString()}"` : ''}>${escapeHtml(dateLabel)}</time>
                </span>
                ${invitation.location ? `<span class="invitation-card-detail">
                    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>
                    <span>${escapeHtml(invitation.location)}</span>
                </span>` : ''}
                <span class="invitation-card-meta">${isAdmin ? `Erstellt von ${escapeHtml(invitation.createdBy || 'Unbekannt')}` : 'Details und Rückmeldung öffnen'}</span>
            </span>
            <span class="invitation-card-chevron" aria-hidden="true">›</span>
        `;
        container.appendChild(card);
    });

    if (!invitationEntries.length) {
        container.innerHTML = '<p class="invitation-empty-state" role="status">Keine aktiven Einladungen für dich vorhanden.</p>';
    }
}

function rebuildInvitationsCache() {
    invitationsCache = Object.assign({}, ...invitationSnapshotSources.values());
    if (pendingNotificationInvitationId && invitationsCache[pendingNotificationInvitationId]) {
        const invitationId = pendingNotificationInvitationId;
        pendingNotificationInvitationId = '';
        void window.openInvitationModal(invitationId);
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('invitationId');
        history.replaceState(history.state, '', cleanUrl);
    }
    if (leaderboardListenersStarted) {
        leaderboardEventsList = Object.entries(invitationsCache).map(([id, invitation]) => ({ id, ...invitation }));
        renderDrinkLeaderboard();
    }
    renderInvitationList();
    renderHomeCalendar();
    refreshHomeInvitationOverview();
}

function loadInvitations() {
    invitationSnapshotSources = new Map();
    invitationsCache = {};
    const invitations = collection(db, 'invitations');
    const subscribe = (source, invitationsQuery) => {
        const unsubscribe = onSnapshot(invitationsQuery, snapshot => {
            const sourceData = {};
            snapshot.forEach(docSnap => {
                sourceData[docSnap.id] = docSnap.data();
            });
            invitationSnapshotSources.set(source, sourceData);
            rebuildInvitationsCache();
        }, error => {
            console.error('Einladungen konnten nicht geladen werden:', error);
            const container = document.getElementById('invitations-list');
            if (container && !Object.keys(invitationsCache).length) {
                container.innerHTML = '<p class="invitation-empty-state" role="status">Einladungen konnten nicht geladen werden. Bitte später erneut versuchen.</p>';
            }
        });
        activeUnsubscribes.push(unsubscribe);
    };

    if (currentUserData?.role === 'admin') {
        subscribe('admin-all', query(invitations, orderBy('createdAt', 'desc')));
        return;
    }

    subscribe('recipient-uid', query(invitations, where('recipientIds', 'array-contains', auth.currentUser.uid)));
    subscribe('legacy-recipient-uid', query(invitations, where('recipients', 'array-contains', auth.currentUser.uid)));
    subscribe('legacy-all', query(invitations, where('recipients', 'array-contains', 'all')));
    if (auth.currentUser.email) {
        subscribe('legacy-recipient-email', query(invitations, where('recipients', 'array-contains', auth.currentUser.email)));
    }
}

function loadCalendarEvents() {
    if (!auth.currentUser || !currentUserData) return;
    calendarEventsUnsubscribers.forEach(unsubscribe => unsubscribe());
    calendarEventsUnsubscribers = [];
    calendarEventsCache = {};
    let publicEvents = {};
    let targetedEvents = {};
    const renderEvents = () => {
        calendarEventsCache = { ...publicEvents, ...targetedEvents };
        renderHomeCalendar();
        if (pendingNotificationCalendarEventId) {
            const eventId = calendarEventsCache[pendingNotificationCalendarEventId]
                ? pendingNotificationCalendarEventId
                : `targeted_${pendingNotificationCalendarEventId}`;
            if (calendarEventsCache[eventId]) {
                pendingNotificationCalendarEventId = '';
                openCalendarEventDetails(eventId);
                const cleanUrl = new URL(window.location.href);
                cleanUrl.searchParams.delete('calendarEventId');
                history.replaceState(history.state, '', cleanUrl);
            }
        }
    };
    const publicUnsubscribe = onSnapshot(collection(db, 'calendarEvents'), snapshot => {
        publicEvents = Object.fromEntries(snapshot.docs.map(docSnap => [docSnap.id, {
            ...docSnap.data(),
            id: docSnap.id,
            eventCollection: 'calendarEvents'
        }]));
        renderEvents();
    }, error => {
        console.error('Allgemeine Kalendertermine konnten nicht geladen werden:', error);
    });
    const targetedEventsCollection = collection(db, 'targetedCalendarEvents');
    const targetedEventsQuery = currentUserData.role === 'admin'
        ? targetedEventsCollection
        : query(targetedEventsCollection, where('audienceUserIds', 'array-contains', auth.currentUser.uid));
    const targetedUnsubscribe = onSnapshot(targetedEventsQuery, snapshot => {
        targetedEvents = Object.fromEntries(snapshot.docs.map(docSnap => [`targeted_${docSnap.id}`, {
            ...docSnap.data(),
            id: docSnap.id,
            eventCollection: 'targetedCalendarEvents'
        }]));
        renderEvents();
    }, error => {
        console.error('Gezielte Kalendertermine konnten nicht geladen werden:', error);
    });
    calendarEventsUnsubscribers = [publicUnsubscribe, targetedUnsubscribe];
    activeUnsubscribes.push(...calendarEventsUnsubscribers);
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

let offlineChatMessagesWarmedUid = null;

function preloadOfflineChatMessages() {
    const uid = auth.currentUser?.uid;
    if (!uid || !currentUserData || !usersDataLoaded || !tagsDataLoaded || offlineChatMessagesWarmedUid === uid) return;
    offlineChatMessagesWarmedUid = uid;
    const rooms = [...new Map(getAccessibleChatRooms().map(room => [room.id, room])).values()];
    const warmBatch = async roomsToWarm => {
        await Promise.all(roomsToWarm.map(room => getDocs(query(
            collection(db, `chats/${room.id}/messages`),
            orderBy('createdAt', 'desc'),
            limit(50)
        )).catch(error => {
            if (auth.currentUser?.uid === uid) {
                console.warn(`Chatverlauf für ${room.id} konnte nicht offline vorgeladen werden:`, error);
            }
        })));
    };
    void (async () => {
        for (let index = 0; index < rooms.length; index += 5) {
            if (auth.currentUser?.uid !== uid) return;
            await warmBatch(rooms.slice(index, index + 5));
        }
    })();
}

function getTimestampParts(timestamp) {
    if (typeof timestamp?.seconds === 'number' && typeof timestamp?.nanoseconds === 'number') {
        return [timestamp.seconds, timestamp.nanoseconds];
    }
    const date = timestamp?.toDate ? timestamp.toDate() : timestamp instanceof Date ? timestamp : null;
    if (!date || Number.isNaN(date.getTime())) return null;
    const milliseconds = date.getTime();
    return [Math.floor(milliseconds / 1000), (milliseconds % 1000) * 1_000_000];
}

function compareTimestamps(value, reference) {
    const first = getTimestampParts(value);
    const second = getTimestampParts(reference);
    if (!first || !second) return null;
    if (first[0] !== second[0]) return first[0] > second[0] ? 1 : -1;
    if (first[1] !== second[1]) return first[1] > second[1] ? 1 : -1;
    return 0;
}

function isTimestampAfter(value, reference) {
    return compareTimestamps(value, reference) === 1;
}

function subscribeHomeUnreadRoom(room) {
    const lastRefreshAt = homeUnreadRefreshAt.get(room.id) || 0;
    if (homeUnreadLoading.has(room.id) || !auth.currentUser || !currentUserData ||
        Date.now() - lastRefreshAt < HOME_UNREAD_REFRESH_INTERVAL_MS) return;
    const uid = auth.currentUser.uid;
    homeUnreadRefreshAt.set(room.id, Date.now());
    homeUnreadLoading.add(room.id);
    const readUnreadCount = async () => {
        try {
            const readRef = doc(db, `users/${uid}/chatReads/${room.id}`);
            const hasCachedReadAt = homeUnreadReadAt.has(room.id) &&
                Date.now() - (homeUnreadReadAtFetchedAt.get(room.id) || 0) < HOME_UNREAD_READ_AT_CACHE_MS;
            const readSnapshot = hasCachedReadAt ? null : await getDoc(readRef);
            if (auth.currentUser?.uid !== uid) return;

            const savedReadAt = hasCachedReadAt
                ? homeUnreadReadAt.get(room.id)
                : readSnapshot.exists() ? readSnapshot.data().readAt : null;
            const pendingReadAt = homeUnreadReadAt.get(room.id);
            let readAt = savedReadAt || pendingReadAt || new Date();
            if (pendingReadAt && isTimestampAfter(pendingReadAt, readAt)) readAt = pendingReadAt;
            if (!getAccessibleChatRooms().some(item => item.id === room.id)) return;
            if (!savedReadAt || (pendingReadAt && isTimestampAfter(pendingReadAt, savedReadAt))) {
                await setDoc(readRef, { readAt });
            }
            if (auth.currentUser?.uid !== uid) return;

            homeUnreadReadAt.set(room.id, readAt);
            homeUnreadReadAtFetchedAt.set(room.id, Date.now());
            const messagesQuery = query(
                collection(db, `chats/${room.id}/messages`),
                where('createdAt', '>', readAt)
            );
            const countSnapshot = await getCountFromServer(messagesQuery);
            if (auth.currentUser?.uid !== uid) return;
            homeUnreadErrors.delete(room.id);
            homeUnreadCounts.set(room.id, countSnapshot.data().count);
            renderHomeOverview();
        } catch (error) {
            if (auth.currentUser?.uid !== uid) return;
            console.error(`Ungelesene Nachrichten in ${room.id} konnten nicht gezählt werden:`, error);
            homeUnreadErrors.set(room.id, 'Nachrichten konnten nicht gezählt werden.');
            renderHomeOverview();
        } finally {
            homeUnreadLoading.delete(room.id);
            if (auth.currentUser?.uid === uid && !homeUnreadLoading.size) {
                homeUnreadHasLoaded = true;
                renderHomeOverview();
            }
        }
    };
    readUnreadCount();
}

function refreshHomeChatSubscriptions() {
    if (!auth.currentUser || !currentUserData) return;
    const rooms = getAccessibleChatRooms();
    const roomIds = new Set(rooms.map(room => room.id));
    homeUnreadCounts.forEach((_, roomId) => {
        if (!roomIds.has(roomId)) {
            homeUnreadCounts.delete(roomId);
            homeUnreadReadAt.delete(roomId);
            homeUnreadReadAtFetchedAt.delete(roomId);
            homeUnreadRefreshAt.delete(roomId);
            homeUnreadErrors.delete(roomId);
        }
    });
    if (!rooms.length) {
        homeUnreadHasLoaded = true;
        renderHomeOverview();
        return;
    }
    const roomsToRefresh = rooms.filter(room =>
        !homeUnreadLoading.has(room.id) &&
        Date.now() - (homeUnreadRefreshAt.get(room.id) || 0) >= HOME_UNREAD_REFRESH_INTERVAL_MS
    );
    if (!roomsToRefresh.length) return;
    homeUnreadHasLoaded = false;
    roomsToRefresh.forEach(subscribeHomeUnreadRoom);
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
    renderHomeOverview();

    setDoc(doc(db, `users/${auth.currentUser.uid}/chatReads/${roomId}`), { readAt: storedReadAt })
        .then(() => homeUnreadReadAtFetchedAt.set(roomId, Date.now()))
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

function renderHomeAnnouncement() {
    const card = document.getElementById('home-announcement-card');
    if (!card) return;
    const announcement = activeHomeAnnouncement;
    card.classList.toggle('hidden', !announcement);
    card.classList.toggle('is-warning', announcement?.type === 'warning');
    card.classList.toggle('is-maintenance', announcement?.type === 'maintenance');
    card.classList.toggle('is-info', announcement?.type === 'info');
    if (!announcement) return;

    const labels = {
        info: 'Hinweis',
        warning: 'Warnung',
        maintenance: 'Wartungsarbeiten'
    };
    document.getElementById('home-announcement-label').textContent = labels[announcement.type] || labels.info;
    document.getElementById('home-announcement-title').textContent = announcement.title;
    document.getElementById('home-announcement-message').innerHTML = renderMarkdownToHtml(announcement.message);
}

function loadHomeAnnouncement() {
    const unsubscribe = onSnapshot(doc(db, 'announcements', 'current'), snapshot => {
        const announcement = snapshot.exists() ? snapshot.data() : null;
        activeHomeAnnouncement = announcement?.active === true ? announcement : null;
        renderHomeAnnouncement();
    }, error => {
        console.error('Startseiten-Hinweis konnte nicht geladen werden:', error);
        activeHomeAnnouncement = null;
        renderHomeAnnouncement();
    });
    activeUnsubscribes.push(unsubscribe);
}

function renderHomeFestivalCountdown() {
    const countdown = document.getElementById('home-festival-countdown');
    const value = document.getElementById('home-festival-countdown-value');
    if (!countdown || !value) return;

    const user = auth.currentUser;
    const event = findNextInvitedFestival(homeInvitedEvents, user);
    if (!event) {
        if (homeFestivalCountdownTimer) clearInterval(homeFestivalCountdownTimer);
        homeFestivalCountdownTimer = null;
        homeFestivalCountdownKey = '';
        countdown.classList.add('hidden');
        countdown.removeAttribute('data-home-invitation');
        return;
    }

    const eventKey = `${event.invitationId}:${event.date.getTime()}`;
    const eventTitle = event.invitation.subject || event.invitation.title || 'Hüttenfest';
    const isTimed = /\d{1,2}:\d{2}/.test(String(event.invitation.datetime || ''));
    countdown.dataset.homeInvitation = event.invitationId;
    countdown.classList.remove('hidden');
    value.textContent = formatFestivalCountdown(event);
    countdown.setAttribute('aria-label', `${eventTitle}. ${value.textContent}. Einladung öffnen.`);

    if (homeFestivalCountdownKey !== eventKey) {
        if (homeFestivalCountdownTimer) clearInterval(homeFestivalCountdownTimer);
        homeFestivalCountdownKey = eventKey;
        homeFestivalCountdownTimer = setInterval(renderHomeFestivalCountdown, isTimed ? 1000 : 60000);
    }
}

function renderHomeOverview() {
    renderHomeAnnouncement();
    renderHomeCalendar();
    renderHomeFestivalCountdown();
    renderHomeVouchers();
    renderHomeBlogActivity();
    const unreadTotal = Array.from(homeUnreadCounts.values()).reduce((sum, count) => sum + count, 0);
    const unreadCount = document.getElementById('home-unread-count');
    const pendingCount = document.getElementById('home-pending-count');
    const upcomingCount = document.getElementById('home-upcoming-count');
    if (unreadCount) unreadCount.textContent = homeUnreadHasLoaded ? String(unreadTotal) : '–';
    if (pendingCount) pendingCount.textContent = String(homePendingInvitations.length);
    if (upcomingCount) upcomingCount.textContent = String(homeUpcomingEvents.length);
    const unreadStatus = document.getElementById('home-unread-status');
    if (unreadStatus) unreadStatus.textContent = homeUnreadErrors.size
        ? 'Nachrichten oder Lesestatus konnten nicht vollständig synchronisiert werden.'
        : '';
    setOverviewBadge('bottom-chat-badge', unreadTotal);
    setOverviewBadge('bottom-invitation-badge', homePendingInvitations.length);
    updateChatRoomsUnreadBadges();

    const unreadList = document.getElementById('home-unread-list');
    if (unreadList) {
        const roomsById = new Map(getAccessibleChatRooms().map(room => [room.id, room]));
        const unreadRooms = Array.from(homeUnreadCounts.entries())
            .filter(([, count]) => count > 0)
            .sort((a, b) => b[1] - a[1]);
        unreadList.innerHTML = !homeUnreadHasLoaded
            ? '<span class="home-overview-empty">Öffne den Chat, um ungelesene Nachrichten zu aktualisieren.</span>'
            : unreadRooms.length
            ? unreadRooms.slice(0, 3).map(([roomId, count]) => {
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
            ? homePendingInvitations.slice(0, 3).map(({ invitationId, invitation, date }) => `
                <button class="home-overview-item" type="button" data-home-invitation="${escapeHtml(invitationId)}">
                    <span>${escapeHtml(invitation.subject || 'Einladung')}<small>${date ? escapeHtml(formatOverviewDate(date)) : 'Termin ohne Datum'}</small></span>
                    <span aria-hidden="true">›</span>
                </button>`).join('')
            : `<span class="home-overview-empty">${homeInvitationError || 'Keine unbeantworteten Einladungen.'}</span>`;
    }

    const upcomingList = document.getElementById('home-upcoming-list');
    if (upcomingList) {
        upcomingList.innerHTML = homeUpcomingEvents.length
            ? homeUpcomingEvents.slice(0, 1).map(({ invitationId, invitation, date, response }) => {
                const hasTime = /\d{1,2}:\d{2}/.test(String(invitation.datetime || ''));
                const endTime = hasTime && invitation.endTime ? `–${invitation.endTime}` : '';
                const eventDateLabel = hasTime
                    ? `${formatOverviewDate(date)}${endTime}`
                    : `${date.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: 'long', year: 'numeric' })} · Ganztägig`;
                const responseStatus = response?.status;
                const responseLabel = responseStatus === 'yes' ? 'Zugesagt' : 'Rückmeldung prüfen';
                return `<button class="home-overview-item home-next-event-item" type="button" data-home-invitation="${escapeHtml(invitationId)}">
                    <span><strong>${escapeHtml(invitation.subject || 'Hütten-Termin')}</strong>
                        <small>${escapeHtml(eventDateLabel)}</small>
                        ${invitation.location ? `<small>Ort: ${escapeHtml(invitation.location)}</small>` : ''}
                        <small class="home-event-response">${responseLabel}</small>
                    </span>
                    <span aria-hidden="true">Details ›</span>
                </button>`;
            }).join('')
            : '<span class="home-overview-empty">Keine bestätigten Termine in nächster Zeit.</span>';
    }
}

document.getElementById('tab-home-content')?.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const homeTabButton = event.target.closest('[data-home-tab]');
    if (homeTabButton) {
        void openTab(homeTabButton.dataset.homeTab);
        return;
    }
    const homeScrollButton = event.target.closest('[data-home-scroll-to]');
    if (homeScrollButton) {
        const target = document.getElementById(homeScrollButton.dataset.homeScrollTo);
        if (!target) return;
        const disclosure = target.closest('details');
        if (disclosure) disclosure.open = true;
        target.scrollIntoView({
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
            block: 'start'
        });
        target.focus({ preventScroll: true });
        return;
    }
    const invitationButton = event.target.closest('[data-home-invitation]');
    if (invitationButton) {
        window.openInvitationModal(invitationButton.dataset.homeInvitation);
        return;
    }
    const chatButton = event.target.closest('[data-home-chat-room]');
    if (chatButton) {
        const room = getAccessibleChatRooms().find(item => item.id === chatButton.dataset.homeChatRoom);
        if (!room) return;
        void openTab('chat', { markCurrentChatAsRead: false }).then(opened => {
            if (opened) window.switchChatRoom(room.id, room.title, 'Chat', '');
        });
    }
});

function getDMId(email1, email2) { return [email1, email2].sort().join("_"); }

function getUnreadBadgeHtml(roomId) {
    const count = homeUnreadCounts.get(roomId) || 0;
    return `<span class="chat-room-unread${count > 0 ? '' : ' hidden'}" data-room-unread="${escapeHtml(roomId)}">${count > 99 ? '99+' : count}</span>`;
}

function updateChatRoomsUnreadBadges() {
    document.querySelectorAll('[data-room-unread]').forEach(badge => {
        const roomId = badge.dataset.roomUnread;
        const count = homeUnreadCounts.get(roomId) || 0;
        badge.textContent = count > 99 ? '99+' : String(count);
        badge.classList.toggle('hidden', count === 0);
        const roomItem = badge.closest('.chat-room-item');
        if (roomItem) updateChatRoomAccessibleLabel(roomItem);
    });
}

function updateChatRoomsPresenceUI() {
    const sidebarList = document.getElementById('chat-rooms-list');
    if (!sidebarList) return;
    const dmItems = sidebarList.querySelectorAll('[data-presence-uid]');
    if (!dmItems.length) return;
    dmItems.forEach(item => {
        const userId = item.dataset.presenceUid;
        const isOnline = Boolean(presenceByUid.get(userId)?.isOnline);
        const dot = item.querySelector('.presence-dot');
        if (dot) {
            dot.classList.toggle('online', isOnline);
            dot.classList.toggle('offline', !isOnline);
        }
        const sub = item.querySelector('.room-sub');
        if (sub) sub.textContent = getPresenceLabel(userId);
        updateChatRoomAccessibleLabel(item);
    });
}

function updateChatRoomsList() {
    const sidebarList = document.getElementById('chat-rooms-list');
    if (!sidebarList || !auth.currentUser) return;
    sidebarList.innerHTML = '';

    const globalItem = document.createElement('div');
    globalItem.className = `chat-room-item ${currentChatRoom === 'global' ? 'active' : ''}`;
    globalItem.dataset.roomId = 'global';
    setChatRoomItemAccessibleState(globalItem, 'Hütten-Hauptchat, öffentlicher Raum für alle');
    globalItem.innerHTML = `
    <div class="room-avatar-wrap">
        <div class="room-avatar" style="background:var(--primary-dark); color:var(--on-primary, #ffffff);">
            <svg class="icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
        </div>
    </div>
    <div class="room-meta">
        <div class="room-name-row">
            <div class="room-name">Hütten-Hauptchat</div>
            ${getUnreadBadgeHtml('global')}
        </div>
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
            setChatRoomItemAccessibleState(tagItem, `Gruppen-Kanal ${tag.name}`);
            tagItem.innerHTML = `
            <div class="room-avatar-wrap">
                <div class="room-avatar" style="background:var(--primary); color:var(--on-primary, #ffffff);">
                    <svg class="icon" viewBox="0 0 24 24"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
                </div>
            </div>
            <div class="room-meta">
                <div class="room-name-row">
                    <div class="room-name"># ${escapeHtml(tag.name)}</div>
                    ${getUnreadBadgeHtml(roomId)}
                </div>
                <div class="room-sub">Gruppen-Kanal</div>
            </div>
            `;
            tagItem.onclick = () => window.switchChatRoom(roomId, `# ${tag.name}`, `Exklusiver Gruppen-Kanal`, '<svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>');
            sidebarList.appendChild(tagItem);
        }
    });

    usersList.forEach(u => {
        if (u.id !== auth.currentUser.uid && u.email) {
            const dmId = "dm_" + getDMId(auth.currentUser.email, u.email);
            const isOnline = Boolean(presenceByUid.get(u.id)?.isOnline);
            const dmItem = document.createElement('div');
            dmItem.className = `chat-room-item ${currentChatRoom === dmId ? 'active' : ''}`;
            dmItem.dataset.roomId = dmId;
            dmItem.dataset.presenceUid = u.id;
            setChatRoomItemAccessibleState(dmItem, `Privater Chat mit ${u.name || u.email}. ${getPresenceLabel(u.id)}`);
            dmItem.innerHTML = `
                <div class="room-avatar-wrap">
                    <div class="room-avatar">${getAvatarMarkup(u)}</div>
                    <span class="presence-dot ${isOnline ? 'online' : 'offline'}" aria-hidden="true"></span>
                </div>
                <div class="room-meta">
                    <div class="room-name-row">
                        <div class="room-name">${escapeHtml(u.name || u.email)}</div>
                        ${getUnreadBadgeHtml(dmId)}
                    </div>
                    <div class="room-sub">${escapeHtml(getPresenceLabel(u.id))}</div>
                </div>
            `;
            dmItem.onclick = () => window.switchChatRoom(dmId, u.name || u.email, `Privater Chat`, getAvatarMarkup(u));
            sidebarList.appendChild(dmItem);
        }
    });
}

function setChatRoomItemAccessibleState(item, label) {
    item.setAttribute('role', 'button');
    item.tabIndex = 0;
    item.dataset.accessibleLabel = label;
    updateChatRoomAccessibleLabel(item);
    if (item.classList.contains('active')) item.setAttribute('aria-current', 'page');
}

function updateChatRoomAccessibleLabel(item) {
    const parts = [item.dataset.accessibleLabel || 'Chat'];
    if (item.dataset.presenceUid) parts.push(getPresenceLabel(item.dataset.presenceUid));
    const unreadCount = homeUnreadCounts.get(item.dataset.roomId) || 0;
    if (unreadCount > 0) {
        parts.push(`${unreadCount} ungelesene Nachricht${unreadCount === 1 ? '' : 'en'}`);
    }
    item.setAttribute('aria-label', parts.join('. '));
}

document.getElementById('chat-rooms-list')?.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (!(event.target instanceof Element)) return;
    const roomItem = event.target.closest('.chat-room-item[role="button"]');
    if (!roomItem) return;
    event.preventDefault();
    roomItem.click();
});

function clearMessageReadByListeners() {
    activeMessageReadByUnsubscribes.forEach(unsubscribe => unsubscribe());
    activeMessageReadByUnsubscribes.clear();
    messageReadByReaders.clear();
}

function isMyChatMessage(msg) {
    if (!auth.currentUser || !msg) return false;
    const myUid = auth.currentUser.uid;
    const myEmail = (auth.currentUser.email || '').toLowerCase();
    return Boolean(
        (msg.senderUid && msg.senderUid === myUid) ||
        (msg.senderEmail && msg.senderEmail.toLowerCase() === myEmail)
    );
}

function syncPerMessageReadByListeners(roomId) {
    if (currentChatRoom !== roomId || !auth.currentUser) return;
    const mySentMessages = activeChatMessages
        .filter(message => !message.hasPendingWrites && isMyChatMessage(message.data))
        .slice(-30);
    const targetIds = new Set(mySentMessages.map(message => message.id));

    activeMessageReadByUnsubscribes.forEach((unsubscribe, messageId) => {
        if (!targetIds.has(messageId)) {
            unsubscribe();
            activeMessageReadByUnsubscribes.delete(messageId);
            messageReadByReaders.delete(messageId);
        }
    });

    mySentMessages.forEach(message => {
        if (activeMessageReadByUnsubscribes.has(message.id)) return;
        const unsubscribe = onSnapshot(
            collection(db, `chats/${roomId}/messages/${message.id}/readBy`),
            snapshot => {
                if (currentChatRoom !== roomId) return;
                const readers = new Map();
                snapshot.forEach(docSnap => {
                    readers.set(docSnap.id, docSnap.data());
                });
                messageReadByReaders.set(message.id, readers);
                renderActiveChatTimeline();
            },
            error => {
                console.error(`Lesebestätigung für Nachricht ${message.id} konnte nicht geladen werden:`, error);
            }
        );
        activeMessageReadByUnsubscribes.set(message.id, unsubscribe);
    });
}

function subscribeToChatReadReceipts(roomId) {
    activeReadReceiptsUnsubscribe?.();
    activeReadReceiptsUnsubscribe = null;
    clearMessageReadByListeners();
    roomReadReceiptsByUid = new Map();

    if (readReceiptsPermissionDenied) {
        syncPerMessageReadByListeners(roomId);
        return;
    }

    try {
        activeReadReceiptsUnsubscribe = onSnapshot(
            collection(db, `chats/${roomId}/readReceipts`),
            snapshot => {
                if (currentChatRoom !== roomId) return;
                readReceiptsPermissionDenied = false;
                const receipts = new Map();
                snapshot.forEach(receiptDoc => {
                    receipts.set(receiptDoc.id, receiptDoc.data());
                });
                roomReadReceiptsByUid = receipts;
                renderActiveChatTimeline();
            },
            error => {
                if (currentChatRoom !== roomId) return;
                console.error('Lesebestätigungen konnten nicht geladen werden:', error);
                if (error?.code === 'permission-denied') {
                    readReceiptsPermissionDenied = true;
                    activeReadReceiptsUnsubscribe?.();
                    activeReadReceiptsUnsubscribe = null;
                    syncPerMessageReadByListeners(roomId);
                    markActiveMessagesAsRead(roomId);
                }
            }
        );
    } catch (error) {
        console.error('Lesebestätigungen-Listener konnte nicht gestartet werden:', error);
        syncPerMessageReadByListeners(roomId);
    }
}

function getChatMessageDate(message) {
    const timestamp = message.createdAt ?? message.timestamp;
    if (timestamp?.toDate) return timestamp.toDate();
    if (timestamp instanceof Date) return timestamp;
    if (typeof timestamp?.seconds === 'number') return new Date(timestamp.seconds * 1000);
    if (timestamp === undefined || timestamp === null || timestamp === '') return null;
    const date = new Date(timestamp);
    return Number.isNaN(date.getTime()) ? null : date;
}

function getSortableItemTime(data, hasPendingWrites = false) {
    const date = getChatMessageDate(data);
    if (date) return date.getTime();
    return hasPendingWrites ? Date.now() : 0;
}

function markMessagesViaLegacyReadBy(roomId) {
    const uid = auth.currentUser?.uid;
    if (!uid || currentChatRoom !== roomId || !isChatRoomVisible()) return;

    const otherMessages = activeChatMessages
        .filter(message => !message.hasPendingWrites && !isMyChatMessage(message.data))
        .slice(-25);

    otherMessages.forEach(message => {
        const key = `${roomId}/${message.id}/${uid}`;
        if (acknowledgedLegacyReadByKeys.has(key) || pendingLegacyReadByKeys.has(key)) return;
        if (messageReadByReaders.get(message.id)?.has(uid)) {
            acknowledgedLegacyReadByKeys.add(key);
            return;
        }
        pendingLegacyReadByKeys.add(key);
        setDoc(doc(db, `chats/${roomId}/messages/${message.id}/readBy`, uid), {
            roomId,
            readAt: serverTimestamp()
        }, { merge: true }).then(() => {
            pendingLegacyReadByKeys.delete(key);
            acknowledgedLegacyReadByKeys.add(key);
        }).catch(error => {
            pendingLegacyReadByKeys.delete(key);
            console.error('Nachricht konnte nicht als gelesen markiert werden:', error);
        });
    });
}

function markActiveMessagesAsRead(roomId) {
    const uid = auth.currentUser?.uid;
    if (!uid || currentChatRoom !== roomId || !isChatRoomVisible()) return;
    if (!activeChatMessages.length) return;

    let latestOtherMessage = null;
    for (let i = activeChatMessages.length - 1; i >= 0; i -= 1) {
        const candidate = activeChatMessages[i];
        if (!candidate.hasPendingWrites && !isMyChatMessage(candidate.data)) {
            latestOtherMessage = candidate;
            break;
        }
    }
    if (!latestOtherMessage) return;

    if (readReceiptsPermissionDenied) {
        markMessagesViaLegacyReadBy(roomId);
        return;
    }

    const existingReceipt = roomReadReceiptsByUid.get(uid);
    const ackKey = `${roomId}:${latestOtherMessage.id}`;
    if (existingReceipt?.lastReadMessageId === latestOtherMessage.id || lastAcknowledgedReadKeyByRoom.get(roomId) === ackKey) {
        return;
    }
    const latestTs = latestOtherMessage.data?.createdAt ?? latestOtherMessage.data?.timestamp ?? null;
    if (existingReceipt?.readAt && latestTs && compareTimestamps(existingReceipt.readAt, latestTs) >= 0) {
        return;
    }

    lastAcknowledgedReadKeyByRoom.set(roomId, ackKey);
    setDoc(doc(db, `chats/${roomId}/readReceipts`, uid), {
        roomId,
        readAt: serverTimestamp(),
        lastReadMessageId: latestOtherMessage.id,
        readerName: currentUserData?.name || auth.currentUser.email || 'Nutzer'
    }, { merge: true }).catch(error => {
        if (lastAcknowledgedReadKeyByRoom.get(roomId) === ackKey) {
            lastAcknowledgedReadKeyByRoom.delete(roomId);
        }
        if (error?.code === 'permission-denied') {
            readReceiptsPermissionDenied = true;
            syncPerMessageReadByListeners(roomId);
            markMessagesViaLegacyReadBy(roomId);
            return;
        }
        console.error('Nachricht konnte nicht als gelesen markiert werden:', error);
    });
}

function getMessageReadStateHtml(message, msg, messageIndex, messageIndexById) {
    if (message.hasPendingWrites && !msg.createdAt && !msg.timestamp) {
        return '<span class="msg-read-state">Wird gesendet …</span>';
    }
    const myUid = auth.currentUser?.uid;
    const msgTimestamp = msg.createdAt ?? msg.timestamp ?? null;
    const readersByUid = new Map();

    const addReader = (readerUid, readAt = null, fallbackName = '') => {
        if (!readerUid || readerUid === myUid || readerUid === msg.senderUid) return;
        const user = usersList.find(u => u.id === readerUid);
        const name = user?.name || fallbackName || user?.email || 'Nutzer';
        const existing = readersByUid.get(readerUid);
        if (!existing || (readAt && (!existing.readAt || compareTimestamps(readAt, existing.readAt) > 0))) {
            readersByUid.set(readerUid, { name, readAt });
        }
    };

    roomReadReceiptsByUid.forEach((receipt, readerUid) => {
        if (!readerUid || readerUid === myUid || readerUid === msg.senderUid) return;
        const isLastRead = receipt.lastReadMessageId === message.id;
        const readMsgIdx = receipt.lastReadMessageId ? (messageIndexById.get(receipt.lastReadMessageId) ?? -1) : -1;
        const cmp = msgTimestamp && receipt.readAt ? compareTimestamps(receipt.readAt, msgTimestamp) : null;
        if (isLastRead || (readMsgIdx !== -1 && messageIndex <= readMsgIdx) || (cmp !== null && cmp >= 0)) {
            addReader(readerUid, receipt.readAt, receipt.readerName);
        }
    });

    for (let i = messageIndex; i < activeChatMessages.length; i += 1) {
        const laterMsg = activeChatMessages[i];
        const perMsgReaders = messageReadByReaders.get(laterMsg.id);
        if (!perMsgReaders) continue;
        perMsgReaders.forEach((receipt, readerUid) => {
            addReader(readerUid, receipt?.readAt || null, '');
        });
    }

    const readers = Array.from(readersByUid.values());
    if (!readers.length) {
        return '<span class="msg-read-state" title="Gesendet">✓ Gesendet</span>';
    }

    if (currentChatRoom.startsWith('dm_')) {
        const readDate = readers[0]?.readAt ? getChatMessageDate({ createdAt: readers[0].readAt }) : null;
        const readTimeStr = readDate ? ` · ${readDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
        return `<span class="msg-read-state read" title="Gelesen${readTimeStr}">✓✓ Gelesen${readTimeStr}</span>`;
    }
    const fullList = readers.map(reader => escapeHtml(reader.name)).join(', ');
    const summary = readers.length <= 2
        ? fullList
        : `${readers.slice(0, 2).map(reader => escapeHtml(reader.name)).join(', ')} +${readers.length - 2}`;
    return `<span class="msg-read-state read" title="Gelesen von ${fullList}">✓✓ Gelesen von ${summary}</span>`;
}

function getVoteOptionIndices(poll, voteData) {
    const maxLen = poll?.options?.length || 0;
    if (!voteData) return [];
    if (Array.isArray(voteData.optionIndices)) {
        return Array.from(new Set(
            voteData.optionIndices.filter(idx => Number.isInteger(idx) && idx >= 0 && idx < maxLen)
        ));
    }
    if (Number.isInteger(voteData.optionIndex) && voteData.optionIndex >= 0 && voteData.optionIndex < maxLen) {
        return [voteData.optionIndex];
    }
    return [];
}

function buildPollCardElement(poll) {
    const votes = pollVotesById.get(poll.id) || new Map();
    const ownVoteData = votes.get(auth.currentUser?.uid);
    const ownIndices = getVoteOptionIndices(poll, ownVoteData);
    const isAnonymous = Boolean(poll.anonymous);
    const allowMultiple = Boolean(poll.allowMultiple);
    const imageUrl = /^https:\/\//i.test(poll.imageUrl || '') ? poll.imageUrl : '';
    const pollDocumentPath = `chats/${currentChatRoom}/polls/${poll.id}`;
    const mediaMarkup = renderPrivateMediaAttachment(
        poll.mediaUrl,
        poll.mediaName,
        poll.mediaType,
        String(poll.mediaType || '').startsWith('video/') ? 'chat-poll-video' : 'chat-file-link',
        pollDocumentPath
    );
    const totalParticipants = votes.size;
    let totalSelections = 0;
    votes.forEach(voteData => {
        totalSelections += getVoteOptionIndices(poll, voteData).length;
    });

    const pollDate = getChatMessageDate(poll);
    const timeStr = pollDate
        ? pollDate.toLocaleString('de-DE', {
            day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
        })
        : '';

    const badges = [];
    if (isAnonymous) badges.push('<span class="chat-poll-badge">Anonym</span>');
    if (allowMultiple) badges.push('<span class="chat-poll-badge">Mehrfachauswahl</span>');

    const card = document.createElement('section');
    card.className = 'chat-poll-card';
    const optionsHtml = (poll.options || []).map((option, index) => {
        const optionVoterEntries = Array.from(votes.values()).filter(vote => getVoteOptionIndices(poll, vote).includes(index));
        const count = optionVoterEntries.length;
        const percent = totalParticipants ? Math.round(count / totalParticipants * 100) : 0;
        const isSelected = ownIndices.includes(index);
        const voterNames = isAnonymous ? [] : optionVoterEntries.map(v => v.voterName).filter(Boolean);
        return `<button class="chat-poll-option${isSelected ? ' selected' : ''}" type="button" data-option-index="${index}" aria-pressed="${isSelected}">
            <span style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
                <span>${isSelected ? '✓ ' : ''}${escapeHtml(option)}</span>
                <strong>${count} (${percent}%)</strong>
            </span>
            <span class="chat-poll-bar-track"><span class="chat-poll-bar-fill" style="width:${percent}%;"></span></span>
            ${voterNames.length ? `<div class="chat-poll-voters">${voterNames.map(escapeHtml).join(', ')}</div>` : ''}
        </button>`;
    }).join('');

    const countSummary = allowMultiple
        ? `${totalParticipants} ${totalParticipants === 1 ? 'Person' : 'Personen'} · ${totalSelections} ${totalSelections === 1 ? 'Stimme' : 'Stimmen'}`
        : `${totalParticipants} ${totalParticipants === 1 ? 'Stimme' : 'Stimmen'}`;

    const hintText = ownIndices.length
        ? (allowMultiple ? 'Klicke zum Hinzufügen oder Entfernen' : 'Klicke erneut auf deine Wahl zum Zurückziehen')
        : 'Klicke auf eine Option zum Abstimmen';

    card.innerHTML = `
        <div class="chat-poll-header">
            <span>Umfrage von <strong>${escapeHtml(poll.createdByName || 'Nutzer')}</strong></span>
            <div class="chat-poll-header-actions">${timeStr ? `<time class="msg-time" datetime="${pollDate.toISOString()}">${timeStr}</time>` : ''}</div>
        </div>
        ${badges.length ? `<div class="chat-poll-badges">${badges.join('')}</div>` : ''}
        <strong class="chat-poll-question">${escapeHtml(poll.question)}</strong>
        ${imageUrl ? `<a ${isPrivateImageUrl(imageUrl) ? 'data-private-image-link' : `href="${escapeHtml(imageUrl)}" target="_blank" rel="noopener noreferrer"`}><img class="chat-poll-image" ${imageSourceAttribute(imageUrl, pollDocumentPath)} alt="Bild zur Umfrage" loading="lazy"></a>` : ''}
        ${mediaMarkup}
        ${optionsHtml}
        <div class="chat-poll-footer">
            <span>${countSummary} · ${hintText}</span>
            ${ownIndices.length ? '<button class="small-btn btn-secondary chat-poll-withdraw-btn" type="button">Stimme zurückziehen</button>' : ''}
        </div>
    `;
    if (currentUserData?.role === 'admin' && !poll.hasPendingWrites) {
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'chat-poll-delete-btn';
        deleteButton.title = 'Abstimmung löschen (Admin)';
        deleteButton.setAttribute('aria-label', 'Abstimmung löschen');
        deleteButton.innerHTML = '<svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
        deleteButton.addEventListener('click', event => {
            event.stopPropagation();
            deleteChatPoll(poll.id);
        });
        card.querySelector('.chat-poll-header-actions')?.appendChild(deleteButton);
    }
    card.querySelectorAll('[data-option-index]').forEach(button => {
        button.addEventListener('click', () => voteInChatPoll(poll, Number(button.dataset.optionIndex)));
    });
    card.querySelector('.chat-poll-withdraw-btn')?.addEventListener('click', () => withdrawChatPollVote(poll));
    return card;
}

async function deleteChatPoll(pollId) {
    if (!auth.currentUser || currentUserData?.role !== 'admin' || !pollId) return;
    if (!confirm('Möchtest du diese Abstimmung und alle Stimmen wirklich löschen?')) return;

    const roomId = currentChatRoom;
    try {
        const votesSnapshot = await getDocs(collection(db, `chats/${roomId}/polls/${pollId}/pollVotes`));
        for (let offset = 0; offset < votesSnapshot.docs.length; offset += 450) {
            const batch = writeBatch(db);
            votesSnapshot.docs.slice(offset, offset + 450).forEach(vote => batch.delete(vote.ref));
            await batch.commit();
        }
        await deleteDoc(doc(db, `chats/${roomId}/polls`, pollId));
        setChatInputStatus('');
    } catch (error) {
        if (error?.code === 'permission-denied') {
            setChatInputStatus('Abstimmung konnte nicht gelöscht werden: Bitte deploye zuerst die aktualisierten Firestore-Regeln.');
            return;
        }
        console.error('Abstimmung konnte nicht gelöscht werden:', error);
        setChatInputStatus(`Abstimmung konnte nicht gelöscht werden: ${error.message}`);
    }
}

const QUICK_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '🎉', '👏'];

function clearMessageReactionsListeners() {
    activeMessageReactionsUnsubscribes.forEach(unsubscribe => unsubscribe());
    activeMessageReactionsUnsubscribes.clear();
    messageReactionsByMessageId.clear();
    openReactionPickerMessageId = null;
}

function syncMessageReactionsListeners(roomId) {
    if (currentChatRoom !== roomId || !auth.currentUser) return;
    const watchedMessages = activeChatMessages
        .filter(message => !message.hasPendingWrites)
        .slice(-20);
    const targetIds = new Set(watchedMessages.map(message => message.id));

    activeMessageReactionsUnsubscribes.forEach((unsubscribe, messageId) => {
        if (!targetIds.has(messageId)) {
            unsubscribe();
            activeMessageReactionsUnsubscribes.delete(messageId);
            messageReactionsByMessageId.delete(messageId);
        }
    });

    watchedMessages.forEach(message => {
        if (activeMessageReactionsUnsubscribes.has(message.id)) return;
        const unsubscribe = onSnapshot(
            collection(db, `chats/${roomId}/messages/${message.id}/reactions`),
            snapshot => {
                if (currentChatRoom !== roomId) return;
                const byUser = new Map();
                snapshot.forEach(docSnap => {
                    byUser.set(docSnap.id, docSnap.data());
                });
                messageReactionsByMessageId.set(message.id, byUser);
                renderActiveChatTimeline();
            },
            error => {
                console.error(`Reaktionen für Nachricht ${message.id} konnten nicht geladen werden:`, error);
            }
        );
        activeMessageReactionsUnsubscribes.set(message.id, unsubscribe);
    });
}

async function toggleMessageReaction(messageId, emoji) {
    if (!auth.currentUser || !messageId || !emoji) return;
    const uid = auth.currentUser.uid;
    const roomId = currentChatRoom;
    const byUser = messageReactionsByMessageId.get(messageId) || new Map();
    const existing = byUser.get(uid)?.emojis;
    const currentEmojis = Array.isArray(existing) ? existing.slice() : [];
    const nextEmojis = currentEmojis.includes(emoji)
        ? currentEmojis.filter(item => item !== emoji)
        : [...currentEmojis, emoji].slice(0, 10);

    openReactionPickerMessageId = null;
    const reactionRef = doc(db, `chats/${roomId}/messages/${messageId}/reactions`, uid);
    try {
        if (!nextEmojis.length) {
            await deleteDoc(reactionRef);
        } else {
            await setDoc(reactionRef, {
                roomId,
                emojis: nextEmojis,
                userName: currentUserData?.name || auth.currentUser.email || 'Nutzer',
                updatedAt: serverTimestamp()
            });
        }
    } catch (error) {
        if (error?.code === 'permission-denied') {
            setChatInputStatus('Reaktion konnte nicht gespeichert werden: Bitte stelle sicher, dass die aktualisierten Firestore-Regeln deployed sind.');
            return;
        }
        console.error('Reaktion konnte nicht gespeichert werden:', error);
        setChatInputStatus(`Reaktion konnte nicht gespeichert werden: ${error.message}`);
    }
}

async function deleteChatMessage(messageId) {
    if (!auth.currentUser || currentUserData?.role !== 'admin' || !messageId) return;
    if (!confirm('Möchtest du diese Nachricht wirklich löschen?')) return;
    const roomId = currentChatRoom;
    try {
        const deletion = await deleteDoc(doc(db, `chats/${roomId}/messages`, messageId));
        if (currentChatRoom === roomId) {
            activeChatMessages = activeChatMessages.filter(message => message.id !== messageId);
            activeChatLatestMessageIds.delete(messageId);
            renderActiveChatTimeline();
        }
        activeMessageReactionsUnsubscribes.get(messageId)?.();
        activeMessageReactionsUnsubscribes.delete(messageId);
        messageReactionsByMessageId.delete(messageId);
        activeMessageReadByUnsubscribes.get(messageId)?.();
        activeMessageReadByUnsubscribes.delete(messageId);
        messageReadByReaders.delete(messageId);
        if (deletion?.queued) setChatInputStatus('Nachricht wurde lokal entfernt und wird bei der nächsten Verbindung synchronisiert.');
    } catch (error) {
        if (error?.code === 'firestore/permission-denied' || error?.status === 403) {
            setChatInputStatus('Nachricht konnte nicht gelöscht werden: Deine Neon-Berechtigung erlaubt diese Aktion nicht.');
            return;
        }
        console.error('Nachricht konnte nicht gelöscht werden:', error);
        setChatInputStatus(`Nachricht konnte nicht gelöscht werden: ${error.message}`);
    }
}

document.addEventListener('click', (event) => {
    if (!openReactionPickerMessageId) return;
    if (event.target instanceof Element && (event.target.closest('.msg-reaction-picker') || event.target.closest('.msg-react-btn'))) {
        return;
    }
    openReactionPickerMessageId = null;
    renderActiveChatTimeline();
});

function renderActiveChatTimeline() {
    const container = document.getElementById('chat-messages');
    if (!container) return;
    const previousScrollTop = container.scrollTop;
    const wasNearBottom = (container.scrollHeight - container.scrollTop - container.clientHeight) < 80;

    if (!hasLoadedActiveChatMessages && !activeChatPolls.length) {
        container.innerHTML = '<p class="chat-timeline-state" role="status">Nachrichten werden geladen …</p>';
        updateChatScrollButton();
        return;
    }

    const messageIndexById = new Map();
    activeChatMessages.forEach((message, index) => messageIndexById.set(message.id, index));

    const timeline = [
        ...activeChatMessages.map((message, messageIndex) => ({
            kind: 'message',
            time: getSortableItemTime(message.data, message.hasPendingWrites),
            message,
            messageIndex
        })),
        ...activeChatPolls.map(poll => ({
            kind: 'poll',
            time: getSortableItemTime(poll, poll.hasPendingWrites),
            poll
        }))
    ].sort((a, b) => a.time - b.time);

    container.innerHTML = timeline.length ? '' : '<p class="chat-timeline-state" role="status">Noch keine Nachrichten in diesem Kanal.</p>';

    timeline.forEach(entry => {
        if (entry.kind === 'poll') {
            container.appendChild(buildPollCardElement(entry.poll));
            return;
        }
        const message = entry.message;
        const msg = message.data;
        const isMe = Boolean(
            auth.currentUser && (
                (msg.senderUid && msg.senderUid === auth.currentUser.uid) ||
                (msg.senderEmail && msg.senderEmail === auth.currentUser.email)
            )
        );
        const sender = isMe
            ? currentUserData
            : usersList.find(user => (msg.senderUid && user.id === msg.senderUid) || user.email === msg.senderEmail)
                || { name: msg.senderName || msg.senderEmail, email: msg.senderEmail };
        const row = document.createElement('div');
        row.className = `message-row ${isMe ? 'mine' : ''}`;
        row.dataset.messageId = message.id;
        const msgDiv = document.createElement('div');
        msgDiv.className = `message-bubble ${isMe ? 'my-message' : 'other-message'}`;
        const messageDate = getChatMessageDate(msg);
        const timeStr = messageDate
            ? messageDate.toLocaleString('de-DE', {
                day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
            })
            : '';
        const imageUrl = /^https:\/\//i.test(msg.imageUrl || '') ? msg.imageUrl : '';
        const messageDocumentPath = `chats/${currentChatRoom}/messages/${message.id}`;
        const mediaMarkup = renderPrivateMediaAttachment(
            msg.mediaUrl,
            msg.mediaName,
            msg.mediaType,
            String(msg.mediaType || '').startsWith('video/') ? 'chat-video' : 'chat-file-link',
            messageDocumentPath
        );
        const senderTags = sender?.tags && sender.tags.length > 0 ? renderTagsHtml(sender.tags, 3) : '';
        const readStateHtml = isMe ? getMessageReadStateHtml(message, msg, entry.messageIndex, messageIndexById) : '';

        msgDiv.innerHTML = `
            ${!isMe ? `
                <div class="msg-sender" style="display:flex; flex-direction:column; gap:2px; margin-bottom:4px;">
                    <strong>${escapeHtml(sender?.name || msg.senderName || 'Unbenannt')}</strong>
                    ${sender?.email || msg.senderEmail ? `<span style="font-size:.72rem; color:var(--text-muted); font-weight:normal;">${escapeHtml(sender?.email || msg.senderEmail)}</span>` : ''}
                    ${senderTags}
                </div>
            ` : ''}
            ${msg.replyToMessageId ? `
                <button type="button" class="message-reply-quote" data-chat-reply-target="${escapeHtml(msg.replyToMessageId)}">
                    <strong>${escapeHtml(msg.replyToSenderName || 'Nachricht')}</strong>
                    <span>${escapeHtml(msg.replyToText || 'Nachricht')}</span>
                </button>
            ` : ''}
            ${msg.text ? `<div class="message-text">${escapeHtml(msg.text)}</div>` : ''}
            ${imageUrl ? `<a ${isPrivateImageUrl(imageUrl) ? 'data-private-image-link' : `href="${escapeHtml(imageUrl)}" target="_blank" rel="noopener noreferrer"`}><img class="chat-image" ${imageSourceAttribute(imageUrl, messageDocumentPath)} alt="Geteiltes Bild" loading="lazy"></a>` : ''}
            ${mediaMarkup}
            <div class="msg-footer">
                ${timeStr ? `<time class="msg-time" datetime="${messageDate.toISOString()}">${timeStr}</time>` : ''}
                ${message.hasPendingWrites
                    ? '<span class="msg-pending-status" title="Wartet auf Synchronisierung" aria-label="Wartet auf Synchronisierung">◷</span>'
                    : readStateHtml}
            </div>
        `;
        msgDiv.querySelector('.message-reply-quote')?.addEventListener('click', () => {
            scrollToChatMessage(msg.replyToMessageId);
        });
        const avatar = document.createElement('div');
        avatar.className = 'message-avatar';
        avatar.innerHTML = getAvatarMarkup(sender);

        const contentCol = document.createElement('div');
        contentCol.className = 'message-content-col';
        const bubbleWrap = document.createElement('div');
        bubbleWrap.className = 'message-bubble-wrap';
        bubbleWrap.appendChild(msgDiv);

        if (!message.hasPendingWrites) {
            const replyBtn = document.createElement('button');
            replyBtn.type = 'button';
            replyBtn.className = 'msg-reply-btn';
            replyBtn.title = 'Auf Nachricht antworten';
            replyBtn.setAttribute('aria-label', 'Auf Nachricht antworten');
            replyBtn.innerHTML = '<svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>';
            replyBtn.addEventListener('click', event => {
                event.stopPropagation();
                setChatReplyTarget(message);
            });
            bubbleWrap.appendChild(replyBtn);

            const reactBtn = document.createElement('button');
            reactBtn.type = 'button';
            reactBtn.className = `msg-react-btn${openReactionPickerMessageId === message.id ? ' active' : ''}`;
            reactBtn.title = 'Auf Nachricht reagieren';
            reactBtn.setAttribute('aria-label', 'Auf Nachricht reagieren');
            reactBtn.textContent = '☺';
            reactBtn.addEventListener('click', (event) => {
                event.stopPropagation();
                openReactionPickerMessageId = openReactionPickerMessageId === message.id ? null : message.id;
                renderActiveChatTimeline();
            });
            bubbleWrap.appendChild(reactBtn);

            if (currentUserData?.role === 'admin') {
                const deleteBtn = document.createElement('button');
                deleteBtn.type = 'button';
                deleteBtn.className = 'msg-delete-btn';
                deleteBtn.title = 'Nachricht löschen (Admin)';
                deleteBtn.setAttribute('aria-label', 'Nachricht löschen');
                deleteBtn.innerHTML = '<svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
                deleteBtn.addEventListener('click', (event) => {
                    event.stopPropagation();
                    deleteChatMessage(message.id);
                });
                bubbleWrap.appendChild(deleteBtn);
            }
        }
        contentCol.appendChild(bubbleWrap);

        const reactionsForMsg = messageReactionsByMessageId.get(message.id);
        const myEmojis = new Set(reactionsForMsg?.get(auth.currentUser?.uid)?.emojis || []);
        if (reactionsForMsg && reactionsForMsg.size > 0) {
            const counts = new Map();
            reactionsForMsg.forEach((reactionData, reactorUid) => {
                const user = usersList.find(u => u.id === reactorUid);
                const reactorName = user?.name || reactionData?.userName || user?.email || 'Nutzer';
                (reactionData?.emojis || []).forEach(emoji => {
                    if (!counts.has(emoji)) counts.set(emoji, []);
                    counts.get(emoji).push(reactorName);
                });
            });
            if (counts.size > 0) {
                const reactionsBar = document.createElement('div');
                reactionsBar.className = 'msg-reactions';
                counts.forEach((names, emoji) => {
                    const pill = document.createElement('button');
                    pill.type = 'button';
                    pill.className = `msg-reaction-pill${myEmojis.has(emoji) ? ' reacted' : ''}`;
                    pill.title = names.join(', ');
                    pill.innerHTML = `<span>${escapeHtml(emoji)}</span><span>${names.length}</span>`;
                    pill.addEventListener('click', () => toggleMessageReaction(message.id, emoji));
                    reactionsBar.appendChild(pill);
                });
                contentCol.appendChild(reactionsBar);
            }
        }

        if (openReactionPickerMessageId === message.id) {
            const picker = document.createElement('div');
            picker.className = 'msg-reaction-picker';
            QUICK_REACTION_EMOJIS.forEach(emoji => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `msg-reaction-emoji-btn${myEmojis.has(emoji) ? ' reacted' : ''}`;
                btn.textContent = emoji;
                btn.addEventListener('click', (event) => {
                    event.stopPropagation();
                    toggleMessageReaction(message.id, emoji);
                });
                picker.appendChild(btn);
            });
            contentCol.appendChild(picker);
        }

        if (isMe) {
            row.appendChild(contentCol);
            row.appendChild(avatar);
        } else {
            row.appendChild(avatar);
            row.appendChild(contentCol);
        }
        container.appendChild(row);
    });

    const latestMessage = activeChatMessages[activeChatMessages.length - 1]?.data;
    if (latestMessage) {
        latestChatMessageTimestamp = latestMessage.createdAt || latestMessage.timestamp || null;
        markVisibleChatRoomRead();
    }
    markActiveMessagesAsRead(currentChatRoom);
    if (hasOlderChatMessages || isLoadingOlderChatMessages) {
        const olderButton = document.createElement('button');
        olderButton.type = 'button';
        olderButton.className = 'btn-secondary chat-load-older-button';
        olderButton.textContent = isLoadingOlderChatMessages ? 'Ältere Nachrichten werden geladen …' : 'Ältere Nachrichten laden';
        olderButton.disabled = isLoadingOlderChatMessages;
        olderButton.addEventListener('click', loadOlderChatMessages);
        container.prepend(olderButton);
    }
    if (wasNearBottom || timeline.length <= 20) {
        container.scrollTop = container.scrollHeight;
    } else {
        container.scrollTop = previousScrollTop;
    }
    updateChatScrollButton();
}

function updateChatScrollButton() {
    const container = document.getElementById('chat-messages');
    const button = document.getElementById('chat-scroll-to-bottom');
    if (!container || !button) return;
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    button.classList.toggle('hidden', distanceFromBottom < 120 || container.scrollHeight <= container.clientHeight);
}

async function loadOlderChatMessages() {
    if (!auth.currentUser || !hasOlderChatMessages || !activeChatOldestCursor || isLoadingOlderChatMessages) return;
    const roomId = currentChatRoom;
    isLoadingOlderChatMessages = true;
    renderActiveChatTimeline();
    try {
        const olderMessagesQuery = query(
            collection(db, `chats/${roomId}/messages`),
            orderBy('createdAt', 'desc'),
            startAfter(activeChatOldestCursor),
            limit(50)
        );
        const snapshot = await getDocs(olderMessagesQuery);
        if (currentChatRoom !== roomId) return;
        const existingIds = new Set(activeChatMessages.map(message => message.id));
        const olderMessages = snapshot.docs
            .map(docSnap => ({
                id: docSnap.id,
                data: docSnap.data(),
                hasPendingWrites: docSnap.metadata.hasPendingWrites
            }))
            .filter(message => !existingIds.has(message.id));
        activeChatMessages = [...activeChatMessages, ...olderMessages]
            .sort((a, b) => getSortableItemTime(a.data, a.hasPendingWrites) - getSortableItemTime(b.data, b.hasPendingWrites));
        activeChatOldestCursor = snapshot.docs.at(-1) || activeChatOldestCursor;
        hasOlderChatMessages = snapshot.size === 50;
        if (readReceiptsPermissionDenied) syncPerMessageReadByListeners(roomId);
        syncMessageReactionsListeners(roomId);
    } catch (error) {
        console.error(`Ältere Nachrichten aus ${roomId} konnten nicht geladen werden:`, error);
        setChatInputStatus(`Ältere Nachrichten konnten nicht geladen werden: ${error.message}`);
    } finally {
        if (currentChatRoom === roomId) {
            isLoadingOlderChatMessages = false;
            renderActiveChatTimeline();
        }
    }
}

function renderActiveChatMessages() {
    renderActiveChatTimeline();
}

function renderChatPolls() {
    renderActiveChatTimeline();
}

function subscribeToChatPolls(roomId) {
    activeChatPollUnsubscribe?.();
    activeChatPollUnsubscribe = null;
    activePollVoteUnsubscribes.forEach(unsubscribe => unsubscribe());
    activePollVoteUnsubscribes.clear();
    pollVotesById = new Map();
    activeChatPolls = [];
    try {
        activeChatPollUnsubscribe = onSnapshot(
            query(
                collection(db, `chats/${roomId}/polls`),
                orderBy('createdAt', 'desc'),
                limit(20)
            ),
            snapshot => {
                if (currentChatRoom !== roomId) return;
                activeChatPolls = snapshot.docs.map(docSnap => ({
                    id: docSnap.id,
                    hasPendingWrites: docSnap.metadata.hasPendingWrites,
                    ...docSnap.data()
                }));
                const currentPollIds = new Set(activeChatPolls.map(poll => poll.id));
                activePollVoteUnsubscribes.forEach((unsubscribe, pollId) => {
                    if (!currentPollIds.has(pollId)) {
                        unsubscribe();
                        activePollVoteUnsubscribes.delete(pollId);
                        pollVotesById.delete(pollId);
                    }
                });
                activeChatPolls.forEach(poll => {
                    if (activePollVoteUnsubscribes.has(poll.id)) return;
                    const unsubscribe = onSnapshot(
                        collection(db, `chats/${roomId}/polls/${poll.id}/pollVotes`),
                        voteSnapshot => {
                            if (currentChatRoom !== roomId) return;
                            pollVotesById.set(poll.id, new Map(voteSnapshot.docs.map(vote => [vote.id, vote.data()])));
                            renderActiveChatTimeline();
                        },
                        error => console.error('Abstimmungsstimmen konnten nicht geladen werden:', error)
                    );
                    activePollVoteUnsubscribes.set(poll.id, unsubscribe);
                });
                renderActiveChatTimeline();
            },
            error => {
                console.error('Umfragen konnten nicht geladen werden:', error);
                setChatInputStatus(`Umfragen konnten nicht geladen werden: ${error.message}`);
            }
        );
    } catch (error) {
        console.error('Umfragen-Listener konnte nicht gestartet werden:', error);
    }
}

async function withdrawChatPollVote(poll) {
    if (!auth.currentUser) return;
    try {
        await deleteDoc(doc(db, `chats/${currentChatRoom}/polls/${poll.id}/pollVotes`, auth.currentUser.uid));
    } catch (error) {
        if (error?.code === 'permission-denied') {
            alert('Stimme konnte nicht zurückgezogen werden: Bitte stelle sicher, dass die aktualisierten Firestore-Regeln deployed sind.');
            return;
        }
        alert(`Stimme konnte nicht zurückgezogen werden: ${error.message}`);
    }
}

async function voteInChatPoll(poll, optionIndex) {
    if (!auth.currentUser || optionIndex < 0 || optionIndex >= (poll.options?.length || 0)) return;
    const uid = auth.currentUser.uid;
    const votes = pollVotesById.get(poll.id) || new Map();
    const currentIndices = getVoteOptionIndices(poll, votes.get(uid));
    const voteDocRef = doc(db, `chats/${currentChatRoom}/polls/${poll.id}/pollVotes`, uid);
    const voterName = poll.anonymous ? '' : (currentUserData?.name || auth.currentUser.email || 'Nutzer');

    try {
        if (poll.allowMultiple) {
            const nextIndices = currentIndices.includes(optionIndex)
                ? currentIndices.filter(idx => idx !== optionIndex)
                : [...currentIndices, optionIndex].sort((a, b) => a - b);
            if (!nextIndices.length) {
                await deleteDoc(voteDocRef);
            } else {
                await setDoc(voteDocRef, {
                    roomId: currentChatRoom,
                    optionIndices: nextIndices,
                    voterName,
                    votedAt: serverTimestamp()
                });
            }
            return;
        }

        if (currentIndices.includes(optionIndex)) {
            await deleteDoc(voteDocRef);
            return;
        }

        await setDoc(voteDocRef, {
            roomId: currentChatRoom,
            optionIndex,
            voterName,
            votedAt: serverTimestamp()
        });
    } catch (error) {
        if (error?.code === 'permission-denied') {
            alert('Stimme konnte nicht gespeichert oder geändert werden: Bitte stelle sicher, dass die aktualisierten Firestore-Regeln deployed sind.');
            return;
        }
        alert(`Stimme konnte nicht gespeichert werden: ${error.message}`);
    }
}

async function applyChatMessageSnapshot(roomId, snapshot) {
    if (currentChatRoom !== roomId) return;
    const snapshotSequence = ++activeChatSnapshotSequence;
    const latestMessages = snapshot.docs
        .map(docSnap => ({
            id: docSnap.id,
            data: docSnap.data(),
            hasPendingWrites: docSnap.metadata.hasPendingWrites
        }))
        .sort((a, b) => getSortableItemTime(a.data, a.hasPendingWrites) - getSortableItemTime(b.data, b.hasPendingWrites));
    const nextLatestIds = new Set(latestMessages.map(message => message.id));
    const missingIds = [...activeChatLatestMessageIds].filter(id => !nextLatestIds.has(id));
    const confirmedDeletedIds = new Set();
    if (missingIds.length) {
        const checks = await Promise.all(missingIds.map(id =>
            getDoc(doc(db, `chats/${roomId}/messages`, id)).catch(() => null)
        ));
        if (currentChatRoom !== roomId || snapshotSequence !== activeChatSnapshotSequence) return;
        checks.forEach((check, index) => {
            if (check && !check.exists()) confirmedDeletedIds.add(missingIds[index]);
        });
    }
    if (currentChatRoom !== roomId || snapshotSequence !== activeChatSnapshotSequence) return;

    hasLoadedActiveChatMessages = true;
    const activeMessagesById = new Map(
        activeChatMessages
            .filter(message => !confirmedDeletedIds.has(message.id))
            .map(message => [message.id, message])
    );
    latestMessages.forEach(message => activeMessagesById.set(message.id, message));
    activeChatMessages = [...activeMessagesById.values()]
        .sort((a, b) => getSortableItemTime(a.data, a.hasPendingWrites) - getSortableItemTime(b.data, b.hasPendingWrites));
    activeChatLatestMessageIds = nextLatestIds;
    if (!activeChatOldestCursor) activeChatOldestCursor = snapshot.docs.at(-1) || null;
    hasOlderChatMessages = hasOlderChatMessages || snapshot.size === 50;
    setChatInputStatus('');
    if (readReceiptsPermissionDenied) syncPerMessageReadByListeners(roomId);
    syncMessageReactionsListeners(roomId);
    renderActiveChatTimeline();
}

window.switchChatRoom = (roomId, title, subtitle, avatarHTML) => {
    const chatContainer = document.getElementById('chat-container');
    if (window.innerWidth < 768 && currentAppTab === 'chat' && !chatContainer?.classList.contains('mobile-chat-open')) {
        const state = history.state;
        if (state?.huettenPortal && state.tab === 'chat' && state.overlay !== 'chat-room') {
            history.pushState({ ...state, overlay: 'chat-room' }, '', location.href);
        }
    }
    currentChatRoom = roomId;
    latestChatMessageTimestamp = null;
    activeChatMessages = [];
    activeChatLatestMessageIds = new Set();
    activeChatSnapshotSequence += 1;
    activeChatPolls = [];
    activeChatOldestCursor = null;
    hasOlderChatMessages = false;
    isLoadingOlderChatMessages = false;
    replyingToChatMessage = null;
    renderChatReplyPreview();
    roomReadReceiptsByUid = new Map();
    clearMessageReactionsListeners();
    hasLoadedActiveChatMessages = false;
    const messagesContainer = document.getElementById('chat-messages');
    if (messagesContainer) {
        messagesContainer.innerHTML = '<p class="chat-timeline-state" role="status">Nachrichten werden geladen …</p>';
        messagesContainer.scrollTop = 0;
    }
    updateChatScrollButton();
    setChatInputStatus('');
    document.getElementById('active-chat-title').innerText = title;
    document.getElementById('active-chat-sub').innerText = subtitle;
    document.getElementById('active-chat-avatar').innerHTML = avatarHTML || '<svg class="icon icon-lg" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

    setMobileChatOpen(true);

    document.querySelectorAll('.chat-room-item').forEach(el => {
        const isActive = el.dataset.roomId === roomId;
        el.classList.toggle('active', isActive);
        if (isActive) el.setAttribute('aria-current', 'page');
        else el.removeAttribute('aria-current');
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

    if (activeChatUnsubscribe) {
        activeChatUnsubscribe();
        activeChatUnsubscribe = null;
    }

    subscribeToChatTyping(roomId);
    subscribeToChatReadReceipts(roomId);
    subscribeToChatPolls(roomId);
    renderChatPresence();

    activeChatUnsubscribe = onSnapshot(
        query(
            collection(db, `chats/${roomId}/messages`),
            orderBy('createdAt', 'desc'),
            limit(50)
        ),
        snapshot => { void applyChatMessageSnapshot(roomId, snapshot); },
        error => {
            if (currentChatRoom !== roomId) return;
            console.error(`Nachrichten aus ${roomId} konnten nicht geladen werden:`, error);
            hasLoadedActiveChatMessages = true;
            if (!activeChatMessages.length && messagesContainer) {
                const errorState = document.createElement('p');
                errorState.className = 'chat-timeline-state';
                errorState.setAttribute('role', 'status');
                errorState.textContent = `Nachrichten konnten nicht geladen werden: ${error.message}`;
                messagesContainer.replaceChildren(errorState);
            }
            setChatInputStatus(`Nachrichten konnten nicht geladen werden: ${error.message}`);
        }
    );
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
document.getElementById('chat-messages')?.addEventListener('scroll', updateChatScrollButton, { passive: true });
document.getElementById('chat-scroll-to-bottom')?.addEventListener('click', () => {
    const container = document.getElementById('chat-messages');
    container?.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
});
document.getElementById('chat-input').addEventListener('keypress', (e) => { if (e.key === 'Enter') sendChatMessage(); });
document.getElementById('chat-input').addEventListener('input', updateTypingState);
document.getElementById('chat-reply-cancel-btn')?.addEventListener('click', () => {
    replyingToChatMessage = null;
    renderChatReplyPreview();
    document.getElementById('chat-input')?.focus();
});

function setChatInputStatus(message = '') {
    const status = document.getElementById('chat-input-status');
    if (status) status.innerText = message;
}

function renderChatReplyPreview() {
    const container = document.getElementById('chat-reply-preview');
    const sender = document.getElementById('chat-reply-preview-sender');
    const text = document.getElementById('chat-reply-preview-text');
    if (!container || !sender || !text) return;
    container.classList.toggle('hidden', !replyingToChatMessage);
    sender.textContent = replyingToChatMessage ? `Antwort an ${replyingToChatMessage.senderName}` : '';
    text.textContent = replyingToChatMessage?.preview || '';
}

function setChatReplyTarget(message) {
    const data = message?.data;
    if (!message?.id || !data || message.hasPendingWrites) return;
    const fullText = String(data.text || '').trim();
    const preview = fullText
        ? `${fullText.slice(0, 160)}${fullText.length > 160 ? '…' : ''}`
        : data.mediaName || (data.imageUrl ? 'Bild' : 'Nachricht');
    const sender = usersList.find(user =>
        (data.senderUid && user.id === data.senderUid) ||
        (data.senderEmail && user.email === data.senderEmail)
    );
    replyingToChatMessage = {
        messageId: message.id,
        senderName: sender?.name || data.senderName || data.senderEmail || 'Nutzer',
        preview
    };
    renderChatReplyPreview();
    document.getElementById('chat-input')?.focus();
}

function scrollToChatMessage(messageId) {
    const row = Array.from(document.querySelectorAll('#chat-messages .message-row'))
        .find(messageRow => messageRow.dataset.messageId === messageId);
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.classList.add('message-highlight');
    window.setTimeout(() => row.classList.remove('message-highlight'), 1400);
}

document.getElementById('chat-image-btn')?.addEventListener('click', () => {
    document.getElementById('chat-image-file-input')?.click();
});

const chatInputTools = document.querySelector('.chat-input-tools');
chatInputTools?.querySelector('.chat-input-tools-menu')?.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('button')) chatInputTools.open = false;
});
document.addEventListener('click', event => {
    if (chatInputTools?.open && !chatInputTools.contains(event.target)) chatInputTools.open = false;
});
document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !chatInputTools?.open) return;
    chatInputTools.open = false;
    chatInputTools.querySelector('summary')?.focus();
});

document.getElementById('chat-image-file-input')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file || !auth.currentUser) return;
    const uploadButton = document.getElementById('chat-image-btn');
    uploadButton.disabled = true;
    const maxSize = isSupportedImageFile(file) ? 10 : isSupportedVideoFile(file) ? 50 : 25;
    if (file.size > maxSize * 1024 * 1024) {
        setChatInputStatus(`Dieses Medium darf höchstens ${maxSize} MB groß sein.`);
        event.target.value = '';
        uploadButton.disabled = false;
        return;
    }
    setChatInputStatus('Medium wird hochgeladen …');
    try {
        if (isSupportedImageFile(file)) {
            const result = await uploadImageToWorker(file, 'chat');
            if (!await sendChatMessage({ imageUrl: result.url })) return;
        } else {
            const result = await uploadPrivateMedia(file, 'chat');
            if (!await sendChatMessage({
                mediaUrl: result.url,
                mediaName: result.name,
                mediaType: result.mediaType
            })) return;
        }
        setChatInputStatus('Medium gesendet.');
    } catch (error) {
        console.error('Chat-Medienupload fehlgeschlagen:', error);
        setChatInputStatus(`Medium konnte nicht hochgeladen werden: ${error.message}`);
    } finally {
        event.target.value = '';
        uploadButton.disabled = false;
    }
});

document.getElementById('chat-speech-btn')?.addEventListener('click', () => {
    const button = document.getElementById('chat-speech-btn');
    const input = document.getElementById('chat-input');
    if (Capacitor.isNativePlatform()) {
        button.classList.add('recording');
        setChatInputStatus('Spracheingabe wird gestartet …');
        import('@capgo/capacitor-speech-recognition').then(({ SpeechRecognition }) =>
            getNativeSpeechTranscript(SpeechRecognition)
        ).then(transcript => {
            if (!transcript) {
                setChatInputStatus('Es wurde kein Text erkannt.');
                return;
            }
            input.value = transcript;
            updateTypingState();
            setChatInputStatus('Text übernommen – du kannst ihn vor dem Senden bearbeiten.');
        }).catch(error => {
            console.error('Native Spracheingabe fehlgeschlagen:', error);
            setChatInputStatus(error.message || 'Spracheingabe fehlgeschlagen.');
        }).finally(() => button.classList.remove('recording'));
        return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        setChatInputStatus('Spracheingabe wird von diesem Browser nicht unterstützt.');
        return;
    }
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
        updateTypingState();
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

function addChatPollOption(value = '') {
    const container = document.getElementById('chat-poll-options');
    if (!container || container.children.length >= 6) return;
    const row = document.createElement('div');
    row.className = 'settings-row';
    row.style.marginBottom = '8px';
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 100;
    input.placeholder = `Antwort ${container.children.length + 1}`;
    input.value = value;
    input.className = 'chat-poll-option-input';
    input.setAttribute('aria-label', input.placeholder);
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'small-btn btn-secondary';
    removeButton.textContent = 'Entfernen';
    removeButton.addEventListener('click', () => {
        row.remove();
        Array.from(container.querySelectorAll('input')).forEach((option, index) => {
            option.placeholder = `Antwort ${index + 1}`;
            option.setAttribute('aria-label', option.placeholder);
        });
        updateChatPollOptionButton();
    });
    row.append(input, removeButton);
    container.appendChild(row);
    updateChatPollOptionButton();
}

function updateChatPollOptionButton() {
    const button = document.getElementById('chat-poll-add-option-btn');
    const count = document.getElementById('chat-poll-options')?.children.length || 0;
    if (button) button.disabled = count >= 6;
}

function resetChatPollOptions() {
    const container = document.getElementById('chat-poll-options');
    if (!container) return;
    container.innerHTML = '';
    addChatPollOption();
    addChatPollOption();
}

let selectedPollImageFile = null;
let selectedPollImagePreviewUrl = '';

function clearChatPollImageSelection() {
    selectedPollImageFile = null;
    if (selectedPollImagePreviewUrl) {
        URL.revokeObjectURL(selectedPollImagePreviewUrl);
        selectedPollImagePreviewUrl = '';
    }
    const fileInput = document.getElementById('chat-poll-image-input');
    const previewWrap = document.getElementById('chat-poll-image-preview-wrap');
    const previewImg = document.getElementById('chat-poll-image-preview');
    const previewVideo = document.getElementById('chat-poll-video-preview');
    const previewFile = document.getElementById('chat-poll-file-preview');
    if (fileInput) fileInput.value = '';
    if (previewImg) previewImg.removeAttribute('src');
    previewImg?.classList.remove('hidden');
    if (previewVideo) {
        previewVideo.pause();
        previewVideo.removeAttribute('src');
        previewVideo.load();
        previewVideo.classList.add('hidden');
    }
    if (previewFile) {
        previewFile.textContent = '';
        previewFile.classList.add('hidden');
    }
    previewWrap?.classList.add('hidden');
}

function closeChatPollModal() {
    chatPollModal?.classList.add('hidden');
    clearChatPollImageSelection();
}

const chatPollModal = document.getElementById('chat-poll-modal');
resetChatPollOptions();
document.getElementById('chat-create-poll-btn')?.addEventListener('click', () => {
    document.getElementById('chat-poll-question').value = '';
    document.getElementById('chat-poll-status').innerText = '';
    const anonymousCheckbox = document.getElementById('chat-poll-anonymous');
    const multipleCheckbox = document.getElementById('chat-poll-multiple');
    if (anonymousCheckbox) anonymousCheckbox.checked = false;
    if (multipleCheckbox) multipleCheckbox.checked = false;
    clearChatPollImageSelection();
    resetChatPollOptions();
    chatPollModal?.classList.remove('hidden');
    document.getElementById('chat-poll-question')?.focus();
});
document.getElementById('chat-poll-image-btn')?.addEventListener('click', () => {
    document.getElementById('chat-poll-image-input')?.click();
});
document.getElementById('chat-poll-image-input')?.addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const maxSize = isSupportedImageFile(file) ? 10 : isSupportedVideoFile(file) ? 50 : 25;
    if (file.size > maxSize * 1024 * 1024) {
        document.getElementById('chat-poll-status').innerText = `Das Medium darf höchstens ${maxSize} MB groß sein.`;
        event.target.value = '';
        return;
    }
    if (selectedPollImagePreviewUrl) URL.revokeObjectURL(selectedPollImagePreviewUrl);
    selectedPollImageFile = file;
    selectedPollImagePreviewUrl = URL.createObjectURL(file);
    const previewImg = document.getElementById('chat-poll-image-preview');
    const previewVideo = document.getElementById('chat-poll-video-preview');
    const previewFile = document.getElementById('chat-poll-file-preview');
    if (isSupportedImageFile(file)) {
        if (previewImg) previewImg.src = selectedPollImagePreviewUrl;
        previewImg?.classList.remove('hidden');
        previewVideo?.classList.add('hidden');
        previewFile?.classList.add('hidden');
    } else if (isSupportedVideoFile(file)) {
        if (previewVideo) {
            previewVideo.src = selectedPollImagePreviewUrl;
            previewVideo.classList.remove('hidden');
        }
        previewImg?.classList.add('hidden');
        previewFile?.classList.add('hidden');
    } else {
        if (previewFile) {
            previewFile.textContent = file.name;
            previewFile.classList.remove('hidden');
        }
        previewImg?.classList.add('hidden');
        previewVideo?.classList.add('hidden');
    }
    document.getElementById('chat-poll-image-preview-wrap')?.classList.remove('hidden');
    document.getElementById('chat-poll-status').innerText = '';
});
document.getElementById('chat-poll-image-remove-btn')?.addEventListener('click', clearChatPollImageSelection);
document.getElementById('close-chat-poll-modal-btn')?.addEventListener('click', closeChatPollModal);
chatPollModal?.addEventListener('click', (event) => {
    if (event.target === chatPollModal) closeChatPollModal();
});
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && chatPollModal && !chatPollModal.classList.contains('hidden')) {
        closeChatPollModal();
    }
});
document.getElementById('chat-poll-add-option-btn')?.addEventListener('click', () => addChatPollOption());
document.getElementById('chat-poll-submit-btn')?.addEventListener('click', async () => {
    if (!auth.currentUser) return;
    const question = document.getElementById('chat-poll-question').value.trim();
    const options = Array.from(document.querySelectorAll('#chat-poll-options input'))
        .map(input => input.value.trim())
        .filter(Boolean);
    const anonymous = Boolean(document.getElementById('chat-poll-anonymous')?.checked);
    const allowMultiple = Boolean(document.getElementById('chat-poll-multiple')?.checked);
    const status = document.getElementById('chat-poll-status');
    if (!question || options.length < 2 || options.length > 6) {
        status.innerText = 'Bitte gib eine Frage und mindestens zwei, höchstens sechs Antworten ein.';
        return;
    }
    if (new Set(options.map(option => option.toLocaleLowerCase())).size !== options.length) {
        status.innerText = 'Antwortmöglichkeiten müssen unterschiedlich sein.';
        return;
    }

    const roomId = currentChatRoom;
    const submitButton = document.getElementById('chat-poll-submit-btn');
    submitButton.disabled = true;
    try {
        let imageUrl = '';
        let media = null;
        if (selectedPollImageFile) {
            status.innerText = 'Medium wird hochgeladen …';
            const uploadResult = isSupportedImageFile(selectedPollImageFile)
                ? await uploadImageToWorker(selectedPollImageFile, 'chat')
                : await uploadPrivateMedia(selectedPollImageFile, 'chat');
            if (isSupportedImageFile(selectedPollImageFile)) {
                imageUrl = uploadResult.url;
            } else {
                media = uploadResult;
            }
        }
        status.innerText = 'Umfrage wird erstellt …';
        const pollPayload = {
            question,
            options,
            createdBy: auth.currentUser.uid,
            createdByName: currentUserData?.name || auth.currentUser.email || 'Nutzer',
            createdAt: serverTimestamp()
        };
        if (anonymous) pollPayload.anonymous = true;
        if (allowMultiple) pollPayload.allowMultiple = true;
        if (imageUrl) pollPayload.imageUrl = imageUrl;
        if (media) {
            pollPayload.mediaUrl = media.url;
            pollPayload.mediaName = media.name;
            pollPayload.mediaType = media.mediaType;
        }

        await addDoc(collection(db, `chats/${roomId}/polls`), pollPayload);
        closeChatPollModal();
        const recipients = getChatNotificationRecipients(roomId);
        try {
            await dispatchNotifications(auth.currentUser, 'chat', recipients, 'Neue Chat-Abstimmung', question, { roomId, poll: true });
        } catch (error) {
            console.error('E-Mail-Auftrag für Chat-Abstimmung fehlgeschlagen:', error);
            setChatInputStatus(`Abstimmung erstellt, E-Mail-Auftrag fehlgeschlagen: ${error.message}`);
        }
    } catch (error) {
        if (error?.code === 'permission-denied') {
            status.innerText = 'Umfrage konnte nicht erstellt werden: Bitte deploye zuerst die aktualisierten Firestore-Regeln.';
        } else {
            status.innerText = `Abstimmung konnte nicht erstellt werden: ${error.message}`;
        }
    } finally {
        submitButton.disabled = false;
    }
});

function getChatNotificationRecipients(roomId) {
    return usersList
        .filter(user => user.id !== auth.currentUser?.uid && (
            roomId === 'global' ||
            (roomId.startsWith('tag_') && (user.tags || []).includes(roomId.slice(4))) ||
            (roomId.startsWith('dm_') && roomId.includes(user.email))
        ))
        .map(user => user.id);
}

async function sendChatMessage({ imageUrl = '', mediaUrl = '', mediaName = '', mediaType = '' } = {}) {
    const input = document.getElementById('chat-input');
    const text = input.value.trim();
    if ((!text && !imageUrl && !mediaUrl) || !auth.currentUser) return;
    const roomId = currentChatRoom;
    const reply = replyingToChatMessage;
    try {
        const messageRef = await addDoc(collection(db, `chats/${roomId}/messages`), {
            text,
            imageUrl,
            ...(mediaUrl ? { mediaUrl, mediaName, mediaType } : {}),
            senderUid: auth.currentUser.uid,
            senderEmail: auth.currentUser.email,
            senderName: currentUserData ? currentUserData.name : auth.currentUser.email,
            ...(reply ? {
                replyToMessageId: reply.messageId,
                replyToSenderName: reply.senderName,
                replyToText: reply.preview
            } : {}),
            createdAt: serverTimestamp()
        });
        input.value = '';
        if (replyingToChatMessage === reply) {
            replyingToChatMessage = null;
            renderChatReplyPreview();
        }
        updateTypingState();
        if (messageRef.pendingOffline) {
            setChatInputStatus('Nachricht lokal vorgemerkt. Sie wird bei der nächsten Verbindung synchronisiert; Push wird dabei nicht nachgesendet.');
            return true;
        }
    } catch (error) {
        console.error('Chatnachricht konnte nicht gespeichert werden:', error);
        setChatInputStatus(`Nachricht konnte nicht gespeichert werden: ${error.message}`);
        return false;
    }

    const recipientUids = getChatNotificationRecipients(roomId);
    const preview = text || (mediaUrl
        ? `hat ${mediaType.startsWith('video/') ? 'ein Video' : 'eine Datei'} geteilt.`
        : 'hat ein Bild geteilt.');
    try {
        const result = await dispatchNotifications(auth.currentUser, 'chat', recipientUids, 'Neue Chatnachricht', `${currentUserData?.name || auth.currentUser.email}: ${preview}`, { roomId });
        if (result?.pushErrors?.length) {
            const firstError = result.pushErrors[0];
            setChatInputStatus(`Nachricht gesendet, FCM-Push fehlgeschlagen (${firstError.code}): ${firstError.message}`);
        } else if (result?.pushEnabledRecipients && !result?.pushTargets) {
            setChatInputStatus('Nachricht gesendet; bei Push-aktivierten Empfängern ist kein Geräte-Token registriert.');
        } else if (recipientUids.length && !result?.pushEnabledRecipients) {
            setChatInputStatus('Nachricht gesendet; Push ist bei den Empfängern deaktiviert.');
        } else if (result?.emailEnabled === false) {
            setChatInputStatus('Nachricht gesendet. Der globale E-Mail-Versand ist pausiert.');
        }
    } catch (error) {
        console.error('Benachrichtigung für Chatnachricht fehlgeschlagen:', error);
        setChatInputStatus(`Nachricht gesendet, Benachrichtigung fehlgeschlagen: ${error.message}`);
    }
    return true;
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
