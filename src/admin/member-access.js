const FIREBASE_UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createMemberAccessService({ db, firestore, getProfile }) {
    async function approveMember({ uid, name, email }) {
        if (getProfile()?.role !== 'admin') throw new Error('Nur Administratoren können Portalzugänge freischalten.');

        const memberUid = String(uid || '').trim();
        const memberName = String(name || '').trim();
        const memberEmail = String(email || '').trim().toLowerCase();
        if (!FIREBASE_UID_PATTERN.test(memberUid)) throw new Error('Bitte gib eine gültige Firebase-UID ein.');
        if (memberName.length < 1 || memberName.length > 120) throw new Error('Der Name muss zwischen 1 und 120 Zeichen lang sein.');
        if (memberEmail.length > 254 || !EMAIL_PATTERN.test(memberEmail)) throw new Error('Bitte gib eine gültige E-Mail-Adresse ein.');

        const memberRef = firestore.doc(db, 'users', memberUid);
        await firestore.runTransaction(db, async transaction => {
            const existing = await transaction.get(memberRef);
            if (existing.exists()) throw new Error('Für diese UID existiert bereits ein Portalprofil.');
            transaction.set(memberRef, {
                name: memberName,
                email: memberEmail,
                role: 'user',
                tags: []
            });
        });
        return { uid: memberUid, name: memberName, email: memberEmail, role: 'user' };
    }

    return { approveMember };
}