import { auth } from "./firebase.js";

let authInitialized = false;
let authPromise = null;

export function getCurrentUser() {
    return auth.currentUser;
}

export function initializeAuth() {
    if (!authPromise) {
        authPromise = auth.authStateReady().then(() => {
            authInitialized = true;
            return auth.currentUser;
        });
    }

    return authPromise;
}

export function isAuthInitialized() {
    return authInitialized;
}