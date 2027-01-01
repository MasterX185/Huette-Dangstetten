function nativeFirebaseOptions(auth) {
    const options = auth?.app?.options || {};
    const firebaseOptions = {
        apiKey: options.apiKey,
        appId: options.appId,
        projectId: options.projectId,
        messagingSenderId: options.messagingSenderId,
        storageBucket: options.storageBucket
    };
    return firebaseOptions.apiKey && firebaseOptions.appId && firebaseOptions.projectId
        ? { firebaseOptions }
        : {};
}

export async function completeNativeGithubAuth({
    plugin,
    auth,
    expectedUid,
    requestTotpCode,
    exchangeIdToken,
    signInWithCustomToken,
    signOut,
    reauthentication = false
}) {
    const nativeOptions = nativeFirebaseOptions(auth);
    const startAuthentication = reauthentication
        ? () => plugin?.reauthenticate?.({ expectedUid, ...nativeOptions })
        : () => plugin?.signIn?.(nativeOptions);
    if (typeof (reauthentication ? plugin?.reauthenticate : plugin?.signIn) !== "function" || typeof exchangeIdToken !== "function" ||
        typeof signInWithCustomToken !== "function") {
        throw new TypeError(reauthentication
            ? "Die native GitHub-Bestätigung ist nicht verfügbar."
            : "Die sichere native GitHub-Anmeldung ist nicht verfügbar.");
    }

    let result = await startAuthentication();
    if (result?.mfaRequired === true) {
        if (reauthentication && result.reauthentication !== true) {
            await plugin.cancelMfaChallenge?.();
            throw new Error("Firebase hat keine GitHub-Bestätigung für die bestehende Sitzung zurückgegeben.");
        }
        const hints = Array.isArray(result.hints)
            ? result.hints.filter(hint => hint?.factorId === "totp" && typeof hint.uid === "string")
            : [];
        if (!hints.length || typeof requestTotpCode !== "function") {
            await plugin.cancelMfaChallenge?.();
            throw new Error("Für dieses Konto ist kein unterstützter TOTP-Authenticator verfügbar.");
        }
        try {
            result = await requestTotpCode(hints, plugin);
        } catch (error) {
            try {
                await plugin.cancelMfaChallenge?.();
            } catch {
                // Preserve the original cancellation or challenge error.
            }
            throw error;
        }
    }

    if (typeof result?.uid !== "string" || !result.uid || typeof result.idToken !== "string" || !result.idToken) {
        throw new Error("Firebase hat keine abgeschlossene GitHub-Anmeldung zurückgegeben.");
    }
    if (expectedUid && result.uid !== expectedUid) {
        if (!reauthentication) await plugin.signOut?.().catch?.(() => {});
        throw new Error("Das GitHub-Konto stimmt nicht mit dem angemeldeten Portal-Konto überein.");
    }
    if (reauthentication && result.reauthenticated !== true) {
        throw new Error("Die GitHub-Anmeldung hat die bestehende Sitzung nicht erneut bestätigt.");
    }

    let credential;
    try {
        const customToken = await exchangeIdToken(result.idToken);
        if (typeof customToken !== "string" || !customToken) {
            throw new Error("Die sichere Firebase-Sitzungsübergabe wurde nicht bestätigt.");
        }
        credential = await signInWithCustomToken(auth, customToken);
    } catch (error) {
        if (!reauthentication) {
            try {
                await plugin.signOut?.();
            } catch {
                // Preserve the session-exchange error if native cleanup fails.
            }
        }
        throw error;
    }
    if (credential?.user?.uid !== result.uid) {
        await signOut?.(auth).catch?.(() => {});
        await plugin.signOut?.().catch?.(() => {});
        throw new Error("Die native und die Web-Firebase-Sitzung stimmen nicht überein.");
    }
    return { ...credential, nativeIsNewUser: result.isNewUser === true };
}

export function completeNativeGithubReauthentication(options) {
    return completeNativeGithubAuth({ ...options, reauthentication: true });
}