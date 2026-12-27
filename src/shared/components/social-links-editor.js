import { isValidSocialLink, normalizeSocialLinks, SOCIAL_PLATFORMS } from "../social-links.js";
import { SOCIAL_LINK_GROUPS } from "../../../social-platforms.mjs";
import { getSocialFaviconCandidates, initializeSocialLinkIcons } from "../social-profile-images.mjs";

export function mountSocialLinksEditor(container, {
    title,
    description,
    links = {},
    saveLabel = "Social-Links speichern",
    getIdToken,
    onSave
} = {}) {
    if (!container) return { destroy() {} };

    let initialLinks;
    try { initialLinks = normalizeSocialLinks(links); } catch { initialLinks = {}; }

    const section = document.createElement("section");
    section.className = "settings-section social-links-section";
    if (title) {
        const heading = document.createElement("h3");
        heading.className = "settings-title";
        heading.textContent = title;
        section.append(heading);
    }
    if (description) {
        const help = document.createElement("p");
        help.className = "settings-hint";
        help.textContent = description;
        section.append(help);
    }

    const form = document.createElement("form");
    form.className = "social-links-form";
    const inputs = new Map();
    for (const group of SOCIAL_LINK_GROUPS) {
        const platforms = SOCIAL_PLATFORMS.filter(platform => platform.group === group.key);
        if (!platforms.length) continue;

        const disclosure = document.createElement("details");
        disclosure.className = "social-links-group";
        disclosure.open = group.key === "community" || platforms.some(platform => initialLinks[platform.key]);
        const summary = document.createElement("summary");
        summary.textContent = group.label;
        const fields = document.createElement("div");
        fields.className = "social-links-group-fields";

        for (const platform of platforms) {
            const label = document.createElement("label");
            label.className = "admin-field social-link-field";
            const labelText = document.createElement("span");
            const icon = document.createElement("span");
            icon.className = "social-link-icon";
            icon.setAttribute("aria-hidden", "true");
            const iconCandidates = getSocialFaviconCandidates(platform, initialLinks[platform.key] || (platform.key === "website" ? "" : platform.example));
            if (iconCandidates.length) {
                const image = document.createElement("img");
                image.className = "social-link-icon-image";
                if (platform.key !== "website") image.src = iconCandidates[0];
                image.dataset.socialIcon = platform.key;
                image.dataset.faviconCandidates = JSON.stringify(iconCandidates);
                image.alt = "";
                image.loading = "lazy";
                image.decoding = "async";
                image.referrerPolicy = "no-referrer";
                icon.append(image);
            }
            const fallback = document.createElement("span");
            fallback.className = "social-link-mark";
            fallback.textContent = platform.icon;
            icon.append(fallback);
            const name = document.createElement("span");
            name.textContent = platform.label;
            labelText.append(icon, name);
            const input = document.createElement("input");
            input.type = "url";
            input.inputMode = "url";
            input.autocomplete = "url";
            input.maxLength = 300;
            input.placeholder = platform.example;
            input.value = initialLinks[platform.key] || "";
            input.setAttribute("data-social-platform", platform.key);
            label.append(labelText, input);
            initializeSocialLinkIcons(label, { getIdToken });
            fields.append(label);
            inputs.set(platform.key, input);
        }

        disclosure.append(summary, fields);
        form.append(disclosure);
    }

    const actions = document.createElement("div");
    actions.className = "admin-form-actions";
    const saveButton = document.createElement("button");
    saveButton.className = "small-btn";
    saveButton.type = "submit";
    saveButton.textContent = saveLabel;
    actions.append(saveButton);

    const status = document.createElement("p");
    status.className = "settings-hint";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    form.append(actions, status);
    section.append(form);
    container.replaceChildren(section);

    for (const input of inputs.values()) {
        input.addEventListener("input", () => input.setCustomValidity(""));
    }
    form.addEventListener("submit", async event => {
        event.preventDefault();
        const values = Object.fromEntries([...inputs].map(([key, input]) => [key, input.value.trim()]));
        const invalid = SOCIAL_PLATFORMS.find(({ key }) => !isValidSocialLink(key, values[key]));
        if (invalid) {
            const input = inputs.get(invalid.key);
            input.setCustomValidity(`Bitte gib eine gültige HTTPS-Adresse für ${invalid.label} ein.`);
            input.reportValidity();
            status.textContent = `Die Adresse für ${invalid.label} ist ungültig. Erlaubt sind sichere HTTPS-Links.`;
            return;
        }

        saveButton.disabled = true;
        status.textContent = "Wird gespeichert …";
        try {
            const savedLinks = normalizeSocialLinks(values);
            await onSave?.(savedLinks);
            status.textContent = "Social-Links wurden gespeichert.";
        } catch (error) {
            status.textContent = `Speichern fehlgeschlagen: ${error?.message || "Unbekannter Fehler"}`;
        } finally {
            saveButton.disabled = false;
        }
    });

    return {
        destroy() {
            section.remove();
        }
    };
}