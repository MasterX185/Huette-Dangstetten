export async function reauthenticateWithMfaChallenge(reauthenticate, resolveChallenge) {
    try {
        return await reauthenticate();
    } catch (error) {
        if (error?.code !== 'auth/multi-factor-auth-required') throw error;
        return resolveChallenge(error);
    }
}