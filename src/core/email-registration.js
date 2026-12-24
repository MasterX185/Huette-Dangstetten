export async function registerEmailAuthAccount({
    auth,
    email,
    password,
    createUser,
    sendVerification,
    signOut
}) {
    const credential = await createUser(auth, email, password);
    let verificationSent = false;
    let verificationError = null;
    let signOutError = null;

    try {
        await sendVerification(credential.user);
        verificationSent = true;
    } catch (error) {
        verificationError = error;
    }

    try {
        await signOut(auth);
    } catch (error) {
        signOutError = error;
    }

    return { credential, verificationSent, verificationError, signOutError };
}