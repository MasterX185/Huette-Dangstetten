export async function completeNativeGithubAuth({
    plugin,
    auth,
    expectedUid,
    requestTotpCode,
    exchangeIdToken,
    signInWithCustomToken,
    signOut
}) {
    if (typeof plugin?.signIn !== "function" || typeof exchangeIdToken !== "function" ||
        typeof signInWithCustomToken !== "function") {
        throw new TypeError("Die sichere native GitHub-Anmeldung ist nicht verfügbar.");
    }

    let result = await plugin.signIn();
    if (result?.mfaRequired === true) {
        const hints = Array.isArray(result.hints)
            ? result.hints.filter(hint => hint?.factorId === "totp" && typeof hint.uid === "string")
            : [];
        if (!hints.length || typeof requestTotpCode !== "function") {
            await plugin.cancelMfaChallenge?.();
            throw new Error("Für dieses Konto ist kein unterstützter TOTP-Authenticator verfügbar.");
        }
        result = await requestTotpCode(hints, plugin);
    }

    if (typeof result?.uid !== "string" || !result.uid || typeof result.idToken !== "string" || !result.idToken) {
        throw new Error("Firebase hat keine abgeschlossene GitHub-Anmeldung zurückgegeben.");
    }
    if (expectedUid && result.uid !== expectedUid) {
        await plugin.signOut?.().catch?.(() => {});
        throw new Error("Das GitHub-Konto stimmt nicht mit dem angemeldeten Portal-Konto überein.");
    }

    const customToken = await exchangeIdToken(result.idToken);
    if (typeof customToken !== "string" || !customToken) {
        throw new Error("Die sichere Firebase-Sitzungsübergabe wurde nicht bestätigt.");
    }
    const credential = await signInWithCustomToken(auth, customToken);
    if (credential?.user?.uid !== result.uid) {
        await signOut?.(auth).catch?.(() => {});
        await plugin.signOut?.().catch?.(() => {});
        throw new Error("Die native und die Web-Firebase-Sitzung stimmen nicht überein.");
    }
    return { ...credential, nativeIsNewUser: result.isNewUser === true };
}