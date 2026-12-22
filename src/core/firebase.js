import { getApps, initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getDatabase } from "firebase/database";
import { getMessaging } from "firebase/messaging";
import { getFirestore } from "../../neon-firestore.mjs";

const firebaseConfig = {
    apiKey: "AIzaSyCLhOlcwKeqtdNNF_HrFA0xavgOgZjHMPw",
    authDomain: "huette-dangstetten-3a737.firebaseapp.com",
    databaseURL: "https://huette-dangstetten-3a737-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "huette-dangstetten-3a737",
    storageBucket: "huette-dangstetten-3a737.firebasestorage.app",
    messagingSenderId: "700971650309",
    appId: "1:700971650309:web:0793b2667578bc8eea7b6c"
};

export const firebaseApp = getApps().length
    ? getApps()[0]
    : initializeApp(firebaseConfig);

export const auth = getAuth(firebaseApp);
export const db = getFirestore(firebaseApp, auth);
export const realtimeDb = getDatabase(firebaseApp);

let messaging;

export function getPortalMessaging() {
    if (!messaging) messaging = getMessaging(firebaseApp);
    return messaging;
}