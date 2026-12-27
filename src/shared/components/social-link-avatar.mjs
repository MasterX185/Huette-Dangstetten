import { fetchGitHubProfileAvatar, getGitHubUsername } from "../social-profile-images.mjs";

const FALLBACK_LOGO_URL = new URL("../../../favicon_io/huettenportal-mark.svg", import.meta.url).href;

function escapeAttribute(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

export function renderSocialLinkAvatarMarkup(platformKey) {
    const key = /^[a-z][a-z0-9-]{0,30}$/.test(String(platformKey)) ? String(platformKey) : "unknown";
    const fallback = escapeAttribute(FALLBACK_LOGO_URL);
    return `<span class="social-link-profile-avatar" data-social-avatar="${key}" aria-hidden="true"><img src="${fallback}" data-social-avatar-image data-fallback-src="${fallback}" alt="" loading="lazy" decoding="async"></span>`;
}

export function initializeSocialLinkAvatars(root, { fetchAvatar = fetchGitHubProfileAvatar } = {}) {
    if (!root?.querySelectorAll) return;
    root.querySelectorAll("[data-social-avatar]").forEach(wrapper => {
        if (wrapper.dataset.avatarHandlersReady === "true") return;
        wrapper.dataset.avatarHandlersReady = "true";
        const image = wrapper.querySelector("[data-social-avatar-image]");
        const fallbackUrl = image?.dataset.fallbackSrc;
        if (!image || !fallbackUrl) return;
        image.addEventListener("error", () => {
            if (image.dataset.usingFallback === "true") return;
            image.dataset.usingFallback = "true";
            image.src = fallbackUrl;
        });
        image.addEventListener("load", () => {
            wrapper.classList.toggle("social-link-profile-avatar-photo", image.dataset.usingFallback === "false");
        });

        if (wrapper.dataset.socialAvatar !== "github") return;
        const link = wrapper.closest('a[data-social-link="github"]');
        const username = getGitHubUsername(link?.href || "");
        if (!username) return;
        void fetchAvatar(username).then(avatarUrl => {
            if (!avatarUrl || (root.contains && !root.contains(wrapper))) return;
            let parsedAvatarUrl;
            try {
                parsedAvatarUrl = new URL(avatarUrl);
            } catch {
                return;
            }
            if (parsedAvatarUrl.protocol !== "https:" || parsedAvatarUrl.hostname !== "avatars.githubusercontent.com" ||
                parsedAvatarUrl.username || parsedAvatarUrl.password || parsedAvatarUrl.port) return;
            image.dataset.usingFallback = "false";
            image.src = parsedAvatarUrl.href;
        }).catch(() => {
            image.dataset.usingFallback = "true";
            wrapper.classList.remove("social-link-profile-avatar-photo");
            image.src = fallbackUrl;
        });
    });
}