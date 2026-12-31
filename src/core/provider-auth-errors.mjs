export function getProviderAuthErrorMessage(error, providerName) {
    switch (error?.code) {
        case "auth/operation-not-allowed":
            return `${providerName}-Anmeldung ist in Firebase Authentication nicht aktiviert. Aktiviere den Anbieter unter Authentication > Anmeldemethode und hinterlege bei GitHub die Firebase-Callback-URL https://huette-dangstetten-3a737.firebaseapp.com/__/auth/handler.`;
        case "auth/unauthorized-domain":
            return `Diese Website-Domain ist für die ${providerName}-Anmeldung nicht freigegeben. Ergänze die aktuelle Domain in Firebase unter Authentication > Einstellungen > Autorisierte Domains.`;
        case "auth/popup-blocked":
        case "auth/popup-closed-by-user":
            return `Das Anmeldefenster für ${providerName} wurde blockiert oder geschlossen. Erlaube Popups und Werbeblocker für diese Seite und versuche es erneut.`;
        case "auth/network-request-failed":
            return `Die ${providerName}-Anmeldung benötigt eine Internetverbindung. Prüfe die Verbindung und versuche es erneut.`;
        default:
            return `${providerName}-Anmeldung fehlgeschlagen: ${error?.message || "Unbekannter Fehler"}`;
    }
}