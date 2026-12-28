import { fetchGitHubProfileAvatar, getGitHubUsername } from "../social-profile-images.mjs";

export function renderSocialLinkAvatarMarkup(platformKey) {
    const key = /^[a-z][a-z0-9-]{0,30}$/.test(String(platformKey)) ? String(platformKey) : "unknown";
    return `<span class="social-link-profile-avatar" data-social-avatar="${key}" aria-hidden="true" hidden><img data-social-avatar-image alt="" loading="lazy" decoding="async" hidden></span>`;
}

export function initializeSocialLinkAvatars(root, { fetchAvatar = fetchGitHubProfileAvatar } = {}) {
    if (!root?.querySelectorAll) return;
    root.querySelectorAll("[data-social-avatar]").forEach(wrapper => {
        if (wrapper.dataset.avatarHandlersReady === "true") return;
        wrapper.dataset.avatarHandlersReady = "true";
        const image = wrapper.querySelector("[data-social-avatar-image]");
        if (!image) return;
        image.addEventListener("error", () => {
            image.hidden = true;
            wrapper.hidden = true;
            wrapper.classList.remove("social-link-profile-avatar-photo");
            image.removeAttribute("src");
        });
        image.addEventListener("load", () => {
            if (image.dataset.usingFallback !== "false") return;
            wrapper.classList.add("social-link-profile-avatar-photo");
            wrapper.hidden = false;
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
            image.hidden = false;
            wrapper.hidden = false;
            image.src = parsedAvatarUrl.href;
        }).catch(() => {
            image.dataset.usingFallback = "true";
            wrapper.classList.remove("social-link-profile-avatar-photo");
            wrapper.hidden = true;
            image.hidden = true;
            image.removeAttribute("src");
        });
    });
}