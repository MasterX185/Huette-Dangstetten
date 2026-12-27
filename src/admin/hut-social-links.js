import { auth, db } from "../core/firebase.js";
import { mountSocialLinksEditor } from "../shared/components/social-links-editor.js";
import { createSocialLinksRepository } from "../shared/repositories/social-links-repository.js";
import { renderSocialLinksMarkup } from "../shared/social-links.js";
import { initializeSocialLinkIcons } from "../shared/social-profile-images.mjs";
import { doc, getDoc, setDoc, updateDoc } from "../../neon-firestore.mjs";

const repository = createSocialLinksRepository({
    db,
    firestore: { doc, getDoc, setDoc, updateDoc }
});

export function mountAdminHutSocials({ container } = {}) {
    const status = container?.querySelector("#hut-socials-status");
    const editorContainer = container?.querySelector("#hut-socials-editor");
    const preview = container?.querySelector("#hut-socials-preview");
    let active = true;
    let editor = null;

    repository.getHutLinks().then(links => {
        if (!active) return;
        if (status) status.textContent = "Hüttensocials geladen.";
        if (preview) {
            preview.innerHTML = renderSocialLinksMarkup(links, "profile-social-links");
            initializeSocialLinkIcons(preview, { getIdToken: () => auth.currentUser?.getIdToken() });
            if (!preview.firstElementChild) preview.textContent = "Noch keine Hüttensocials hinterlegt.";
        }
        editor = mountSocialLinksEditor(editorContainer, {
            title: "Hüttenprofile pflegen",
            description: "Nur Administratoren können diese Links ändern. Verwende ausschließlich sichere HTTPS-Adressen.",
            links,
            getIdToken: () => auth.currentUser?.getIdToken(),
            onSave: async nextLinks => {
                const saved = await repository.saveHutLinks(nextLinks);
                if (!active) return;
                if (preview) {
                    preview.innerHTML = renderSocialLinksMarkup(saved, "profile-social-links");
                    initializeSocialLinkIcons(preview, { getIdToken: () => auth.currentUser?.getIdToken() });
                    if (!preview.firstElementChild) preview.textContent = "Noch keine Hüttensocials hinterlegt.";
                }
                if (status) status.textContent = "Hüttensocials wurden für Mitglieder aktualisiert.";
            }
        });
    }).catch(error => {
        if (!active) return;
        if (status) status.textContent = `Hüttensocials konnten nicht geladen werden: ${error?.message || "Unbekannter Fehler"}`;
    });

    return {
        destroy() {
            active = false;
            editor?.destroy();
            editor = null;
        }
    };
}