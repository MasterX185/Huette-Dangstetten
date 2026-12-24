import { normalizeSocialLinks } from "../social-links.js";

export function createSocialLinksRepository({ db, firestore }) {
    const { doc, getDoc, setDoc, updateDoc } = firestore || {};
    if (!db || ![doc, getDoc, setDoc, updateDoc].every(method => typeof method === "function")) {
        throw new TypeError("Social-Links benötigen den Portal-Datenbankprovider.");
    }

    return {
        async getHutLinks() {
            const snapshot = await getDoc(doc(db, "appConfig", "hutSocialLinks"));
            return snapshot.exists() ? normalizeSocialLinks(snapshot.data()?.links || {}) : {};
        },
        async saveHutLinks(links) {
            const validatedLinks = normalizeSocialLinks(links);
            await setDoc(doc(db, "appConfig", "hutSocialLinks"), { links: validatedLinks }, { merge: true });
            return validatedLinks;
        },
        async saveMemberLinks(uid, links) {
            if (typeof uid !== "string" || !uid || uid.includes("/")) throw new TypeError("Ungültige Mitglieder-ID.");
            const validatedLinks = normalizeSocialLinks(links);
            await updateDoc(doc(db, "users", uid), { socialLinks: validatedLinks });
            return validatedLinks;
        }
    };
}