import { isSafeCustomWebsiteHostname, SOCIAL_PLATFORMS } from "../../social-platforms.mjs";
import { getSocialFaviconCandidates } from "./social-profile-images.mjs";
import { renderSocialLinkAvatarMarkup } from "./components/social-link-avatar.mjs";

export { SOCIAL_PLATFORMS };

const platformByKey = new Map(SOCIAL_PLATFORMS.map(platform => [platform.key, platform]));

export function isValidSocialLink(platformKey, value) {
    if (value === "") return true;
    if (typeof value !== "string" || value.length > 300) return false;
    const platform = platformByKey.get(platformKey);
    if (!platform) return false;

    try {
        const url = new URL(value);
        if (url.protocol !== "https:" || !url.hostname || url.username || url.password || url.port) return false;
        const hostname = url.hostname.toLowerCase();
        if (platform.hosts) return platform.hosts.includes(hostname);
        return isSafeCustomWebsiteHostname(hostname);
    } catch {
        return false;
    }
}

export function normalizeSocialLinks(value = {}) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TypeError("Social-Links müssen als Objekt angegeben werden.");
    }
    if (Object.keys(value).some(key => !platformByKey.has(key))) {
        throw new TypeError("Unbekannte Social-Plattform.");
    }

    const links = {};
    for (const { key } of SOCIAL_PLATFORMS) {
        const rawValue = value[key] ?? "";
        if (typeof rawValue !== "string") throw new TypeError("Social-Links müssen Textwerte sein.");
        const link = rawValue.trim();
        if (!isValidSocialLink(key, link)) {
            throw new TypeError(`Bitte gib eine sichere HTTPS-Adresse für ${platformByKey.get(key).label} ein.`);
        }
        if (link) links[key] = new URL(link).href;
    }
    return links;
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

export function renderSocialLinksMarkup(value, className = "member-social-links", { includeProfileAvatars = false } = {}) {
    let links;
    try {
        links = normalizeSocialLinks(value);
    } catch {
        return "";
    }
    const entries = SOCIAL_PLATFORMS
        .filter(({ key }) => links[key])
        .map(platform => {
            const { key, label, icon } = platform;
            const candidates = getSocialFaviconCandidates(platform, links[key]);
            const fallback = `<span class="social-link-mark" aria-hidden="true">${escapeHtml(icon)}</span>`;
            const avatar = includeProfileAvatars ? renderSocialLinkAvatarMarkup(key) : "";
            const imageSource = key === "website" ? "" : candidates[0];
            const image = candidates.length
                ? `<img class="social-link-icon-image"${imageSource ? ` src="${escapeHtml(imageSource)}"` : ""} data-social-icon="${escapeHtml(key)}" data-favicon-candidates="${escapeHtml(JSON.stringify(candidates))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
                : "";
            return `<a href="${escapeHtml(links[key])}" data-social-link="${escapeHtml(key)}" target="_blank" rel="noopener noreferrer">${avatar}<span class="social-link-icon">${image}${fallback}</span><span>${escapeHtml(label)}</span></a>`;
        });
    return entries.length ? `<span class="${escapeHtml(className)}">${entries.join("")}</span>` : "";
}