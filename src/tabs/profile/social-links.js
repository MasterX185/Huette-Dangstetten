import { auth, db } from "../../core/firebase.js";
import { getState, updateState } from "../../core/app-state.js";
import { mountSocialLinksEditor } from "../../shared/components/social-links-editor.js";
import { createSocialLinksRepository } from "../../shared/repositories/social-links-repository.js";
import { renderSocialLinksMarkup } from "../../shared/social-links.js";
import { doc, getDoc, setDoc, updateDoc } from "../../../neon-firestore.mjs";

const repository = createSocialLinksRepository({
    db,
    firestore: { doc, getDoc, setDoc, updateDoc }
});

function renderLinks(container, links, emptyText) {
    if (!container) return;
    container.innerHTML = renderSocialLinksMarkup(links, "profile-social-links");
    if (!container.firstElementChild) container.textContent = emptyText;
}

export function mountProfileSocialLinks() {
    const editorContainer = document.getElementById("profile-social-links-editor");
    const memberPreview = document.getElementById("profile-social-links-preview");
    const hutPreview = document.getElementById("hut-social-links-preview");
    const user = auth.currentUser;
    const profile = getState().profile || {};
    let active = true;
    let hutAdminEditor = null;

    renderLinks(memberPreview, profile.socialLinks, "Du hast noch keine Social-Links hinterlegt.");
    const editor = user && editorContainer
        ? mountSocialLinksEditor(editorContainer, {
            title: "Deine Social-Links",
            description: "Diese Links sind für alle freigeschalteten Mitglieder sichtbar.",
            links: profile.socialLinks,
            onSave: async links => {
                if (auth.currentUser?.uid !== user.uid) throw new Error("Deine Sitzung hat sich geändert. Bitte öffne die Einstellungen erneut.");
                const savedLinks = await repository.saveMemberLinks(user.uid, links);
                if (!active || auth.currentUser?.uid !== user.uid) return;
                updateState({ settings: { socialLinks: savedLinks } });
                renderLinks(memberPreview, savedLinks, "Du hast noch keine Social-Links hinterlegt.");
                window.dispatchEvent(new CustomEvent("portal:social-links-updated", {
                    detail: { uid: user.uid, links: savedLinks }
                }));
            }
        })
        : null;

    if (profile.role !== "admin") {
        repository.getHutLinks().then(links => {
            if (active) renderLinks(hutPreview, links, "Die Hütte hat noch keine Social-Links hinterlegt.");
        }).catch(() => {
            if (active && hutPreview) hutPreview.textContent = "Hüttensocials konnten gerade nicht geladen werden.";
        });
    }

    const adminEditorContainer = document.getElementById("profile-hut-socials-admin");
    if (profile.role === "admin" && adminEditorContainer) {
        hutPreview?.parentElement?.classList.add("hidden");
        adminEditorContainer.classList.remove("hidden");
        import("../../admin/hut-social-links.js").then(({ mountAdminHutSocials }) => {
            if (!active) return;
            hutAdminEditor = mountAdminHutSocials({ container: adminEditorContainer });
        }).catch(error => {
            const status = adminEditorContainer.querySelector("#hut-socials-status");
            if (active && status) status.textContent = `Hüttensocials konnten nicht geladen werden: ${error?.message || "Unbekannter Fehler"}`;
        });
    }

    return () => {
        active = false;
        editor?.destroy();
        hutAdminEditor?.destroy();
        hutAdminEditor = null;
    };
}