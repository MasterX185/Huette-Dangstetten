export async function signInWithPlatformProvider({
    auth,
    provider,
    providerId,
    isNativePlatform,
    signInWithPopup,
    signInWithRedirect,
    signInWithCredential,
    signInNativeProvider,
    createCredential
}) {
    if (!isNativePlatform()) {
        if (providerId === 'github.com' && typeof signInWithRedirect === 'function') {
            await signInWithRedirect(auth, provider);
            return { redirected: true };
        }
        return signInWithPopup(auth, provider);
    }

    const nativeResult = await signInNativeProvider(providerId);
    const credential = createCredential(providerId, nativeResult?.credential);
    return signInWithCredential(auth, credential);
}

export function getNativeProviderConfigurationMessage(error, providerName) {
    const message = String(error?.message || error || "");
    if (/plugin.{0,80}not implemented on android/i.test(message)) {
        return `${providerName}-Anmeldung ist in dieser Android-APK nicht verfügbar. Synchronisiere das Android-Projekt mit Capacitor und installiere eine neu gebaute APK (npm run android:debug).`;
    }
    if (/default firebaseapp.*not initialized|firebaseapp.*not initialized|no firebase app.*default/i.test(message)) {
        return `${providerName}-Anmeldung ist für diese Android-App-Variante nicht konfiguriert. Prüfe in Firebase die passende Paket-ID (Release: de.huette.dangstetten.portal, Debug: de.huette.dangstetten.portal.debug) und verwende die dazugehörige google-services.json.`;
    }
    if (/\[?16\]?\s*account reauth failed|package certificate hash|invalid_cert_hash/i.test(message)) {
        return `Firebase kann das Signaturzertifikat der installierten Android-App nicht bestätigen. Prüfe, dass SHA-1 und SHA-256 des tatsächlichen Signierschlüssels (GitHub-Actions-Keystore bzw. Play App Signing für Release, Debug-Keystore für Debug) für die passende Paket-ID in Firebase eingetragen sind; lade danach die aktualisierte google-services.json herunter und baue die App neu.`;
    }
    if (/apiException:\s*10|developer_error|status code:?\s*10/i.test(message)) {
        return `${providerName}-Anmeldung wurde von Google abgelehnt. Prüfe SHA-1 und SHA-256 des tatsächlichen Signierschlüssels (Release-/Play-Signierung oder Debug) für die passende Paket-ID in Firebase und erstelle danach die zugehörige google-services.json.`;
    }
    return null;
}