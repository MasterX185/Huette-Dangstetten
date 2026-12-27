export async function registerEmailAuthAccount({
    auth,
    email,
    password,
    displayName = "",
    createUser,
    sendVerification,
    submitRequest,
    signOut
}) {
    const credential = await createUser(auth, email, password);
    let verificationSent = false;
    let verificationError = null;
    let signOutError = null;
    let requestSubmitted = false;
    let requestError = null;

    try {
        await sendVerification(credential.user);
        verificationSent = true;
    } catch (error) {
        verificationError = error;
    }

    if (typeof submitRequest === "function") {
        try {
            await submitRequest(credential.user, displayName);
            requestSubmitted = true;
        } catch (error) {
            requestError = error;
        }
    }

    try {
        await signOut(auth);
    } catch (error) {
        signOutError = error;
    }

    return { credential, verificationSent, verificationError, requestSubmitted, requestError, signOutError };
}