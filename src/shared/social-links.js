export const SOCIAL_PLATFORMS = Object.freeze([
    { key: "instagram", label: "Instagram", example: "https://www.instagram.com/huette/", hosts: ["instagram.com", "www.instagram.com"] },
    { key: "facebook", label: "Facebook", example: "https://www.facebook.com/huette", hosts: ["facebook.com", "www.facebook.com", "m.facebook.com", "fb.com"] },
    { key: "youtube", label: "YouTube", example: "https://www.youtube.com/@huette", hosts: ["youtube.com", "www.youtube.com", "youtu.be", "www.youtu.be"] },
    { key: "tiktok", label: "TikTok", example: "https://www.tiktok.com/@huette", hosts: ["tiktok.com", "www.tiktok.com"] },
    { key: "x", label: "X", example: "https://x.com/huette", hosts: ["x.com", "www.x.com", "twitter.com", "www.twitter.com"] },
    { key: "website", label: "Webseite", example: "https://www.beispiel.de", hosts: null }
]);

const platformByKey = new Map(SOCIAL_PLATFORMS.map(platform => [platform.key, platform]));

export function isValidSocialLink(platformKey, value) {
    if (value === "") return true;
    if (typeof value !== "string" || value.length > 300) return false;
    const platform = platformByKey.get(platformKey);
    if (!platform) return false;

    try {
        const url = new URL(value);
        if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return false;
        const hostname = url.hostname.toLowerCase();
        if (platform.hosts) return platform.hosts.includes(hostname);
        return hostname.includes(".") && !hostname.endsWith(".") &&
            hostname !== "localhost" && !hostname.endsWith(".localhost") && !hostname.endsWith(".local");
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

export function renderSocialLinksMarkup(value, className = "member-social-links") {
    let links;
    try {
        links = normalizeSocialLinks(value);
    } catch {
        return "";
    }
    const entries = SOCIAL_PLATFORMS
        .filter(({ key }) => links[key])
        .map(({ key, label }) => `<a href="${escapeHtml(links[key])}" data-social-link="${key}" target="_blank" rel="noopener noreferrer">${label}</a>`);
    return entries.length ? `<span class="${escapeHtml(className)}">${entries.join("")}</span>` : "";
}