
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";

import {
    getAuth,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

import {
    getFirestore,
    doc,
    getDoc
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

document.documentElement.classList.add("admin-checking");

function showAccessDenied(message) {
    document.body.innerHTML = `
        <main class="access-denied">
            <h1>Zugriff verweigert</h1>
            <p>${message}</p>
            <a href="index.html">Zurück zur Startseite</a>
        </main>
    `;

    document.documentElement.classList.remove("admin-checking");
}

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("index.html");
        return;
    }

    try {
        const userRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userRef);

        if (!userSnap.exists() || userSnap.data().role !== "admin") {
            showAccessDenied(
                "Du besitzt keine Berechtigung für das Admin-Panel."
            );
            return;
        }

        // Admin erfolgreich authentifiziert
        applyAdminDesign(userSnap.data().design);
        applyAdminTheme();
            
        document.documentElement.classList.remove("admin-checking");
        document.body.classList.add("admin-authorized");
            
        console.log("Admin-Zugriff erfolgreich:", user.uid);;

        // Hier später die eigentlichen Admin-Funktionen initialisieren.

    } catch (error) {
        console.error("Admin-Prüfung fehlgeschlagen:", error);

        showAccessDenied(
            "Deine Berechtigung konnte nicht überprüft werden. Bitte versuche es später erneut."
        );
    }
});



const AVAILABLE_DESIGNS = [
    'forest', 'slate', 'terracotta', 'dashboard', 'pixel',
    'nordic', 'terminal', 'newspaper', 'blueprint', 'botanical',
    'sunset', 'monochrome', 'postcard', 'copper', 'minimal',
    'liquid', 'frosted', 'material3', 'brutalist', 'bauhaus',
    'aurora', 'zen', 'retro', 'highcontrast', 'compact',
    'cyberpunk', 'clay', 'swiss', 'sketchbook', 'gallery'
];

function applyAdminDesign(design) {
    const selectedDesign = AVAILABLE_DESIGNS.includes(design)
        ? design
        : 'forest';

    document.documentElement.dataset.design = selectedDesign;
}

function applyAdminTheme() {
    const savedTheme = localStorage.getItem('huettenportal-theme');

    const isDark = savedTheme === 'dark' ||
        (!savedTheme && window.matchMedia(
            '(prefers-color-scheme: dark)'
        ).matches);

    document.documentElement.dataset.theme = isDark
        ? 'dark'
        : 'light';
}


