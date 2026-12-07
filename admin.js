import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
    getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword,
    signOut, onAuthStateChanged, updateEmail, GoogleAuthProvider, GithubAuthProvider,
    signInWithPopup, signInWithRedirect, getRedirectResult,
    linkWithPopup, linkWithCredential, fetchSignInMethodsForEmail,
    sendPasswordResetEmail, sendEmailVerification, verifyBeforeUpdateEmail
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
    getFirestore, doc, setDoc, getDoc, collection, onSnapshot, addDoc,
    query, orderBy, where, serverTimestamp, deleteDoc, updateDoc, getDocs, writeBatch
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import {
    getDatabase, ref, set, remove, onDisconnect, onValue, push,
    serverTimestamp as realtimeServerTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";

const firebaseConfig = {
    apiKey: "AIzaSyCLhOlcwKeqtdNNF_HrFA0xavgOgZjHMPw",
    authDomain: "huette-dangstetten-3a737.firebaseapp.com",
    databaseURL: "https://huette-dangstetten-3a737-default-rtdb.europe-west1.firebasedatabase.app",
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
const realtimeDb = getDatabase(app);

let isRegistering = false;
let currentUserData = null;
let usersList = [];
let tagsList = [];
let templatesList = [];
let leaderboardEventsList = [];
let drinkCatalog = [];
let flatRatesList = [];
let drinkEntriesList = [];
let beverageAuditLogs = [];
let editingDrinkId = null;
let editingFlatRateId = null;
let selectedFlatRateDrinkIds = new Set();
let selectedUserEmails = new Set();
let savedLocations = [];
let map = null;
let currentChatRoom = "global";
let latestChatMessageTimestamp = null;
let activeChatUnsubscribe = null;
let activeReadReceiptsUnsubscribe = null;
let activeChatPollUnsubscribe = null;
let activeTypingUnsubscribe = null;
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
let activeChatMessages = [];
let activeChatPolls = [];
let roomReadReceiptsByUid = new Map();
let messageReadByReaders = new Map();
let activeMessageReadByUnsubscribes = new Map();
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
const homeUnreadCounts = new Map();
const homeUnreadErrors = new Map();
const homeUnreadUnsubscribes = new Map();
const homeReadStateUnsubscribes = new Map();
const homeUnreadReadAt = new Map();
const homeUnreadLoading = new Set();