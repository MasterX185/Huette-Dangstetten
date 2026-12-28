export const SOCIAL_PLATFORMS = Object.freeze([
    { key: "instagram", label: "Instagram", example: "https://www.instagram.com/huette/", hosts: ["instagram.com", "www.instagram.com"], group: "community" },
    { key: "tiktok", label: "TikTok", example: "https://www.tiktok.com/@huette", hosts: ["tiktok.com", "www.tiktok.com"], group: "community" },
    { key: "x", label: "X", example: "https://x.com/huette", hosts: ["x.com", "www.x.com", "twitter.com", "www.twitter.com"], group: "community" },
    { key: "facebook", label: "Facebook", example: "https://www.facebook.com/huette", hosts: ["facebook.com", "www.facebook.com", "m.facebook.com", "fb.com"], group: "community" },
    { key: "discord", label: "Discord", example: "https://discord.gg/huette", hosts: ["discord.com", "www.discord.com", "discord.gg", "discordapp.com"], group: "community" },
    { key: "reddit", label: "Reddit", example: "https://www.reddit.com/user/huette", hosts: ["reddit.com", "www.reddit.com", "old.reddit.com", "redd.it"], group: "community" },
    { key: "twitch", label: "Twitch", example: "https://www.twitch.tv/huette", hosts: ["twitch.tv", "www.twitch.tv", "clips.twitch.tv"], group: "media" },
    { key: "steam", label: "Steam", example: "https://steamcommunity.com/id/huette", hosts: ["steamcommunity.com", "store.steampowered.com"], group: "gaming" },
    { key: "youtube", label: "YouTube", example: "https://www.youtube.com/@huette", hosts: ["youtube.com", "www.youtube.com", "youtu.be", "www.youtu.be"], group: "media" },
    { key: "snapchat", label: "Snapchat", example: "https://www.snapchat.com/add/huette", hosts: ["snapchat.com", "www.snapchat.com"], group: "media" },
    { key: "telegram", label: "Telegram", example: "https://t.me/huette", hosts: ["t.me", "telegram.me"], group: "community" },
    { key: "linkedin", label: "LinkedIn", example: "https://www.linkedin.com/in/huette", hosts: ["linkedin.com", "www.linkedin.com"], group: "professional" },
    { key: "spotify", label: "Spotify", example: "https://open.spotify.com/user/huette", hosts: ["open.spotify.com", "spotify.com", "www.spotify.com"], group: "media" },
    { key: "threads", label: "Threads", example: "https://www.threads.net/@huette", hosts: ["threads.net", "www.threads.net"], group: "community" },
    { key: "github", label: "GitHub", example: "https://github.com/huette", hosts: ["github.com", "www.github.com"], group: "professional" },
    { key: "website", label: "Eigene Webseite", example: "https://www.beispiel.de", hosts: null, group: "website" }
]);

export const SOCIAL_LINK_GROUPS = Object.freeze([
    { key: "community", label: "Community & soziale Netzwerke" },
    { key: "media", label: "Video, Livestream & Musik" },
    { key: "gaming", label: "Gaming" },
    { key: "professional", label: "Beruf & Entwicklung" },
    { key: "website", label: "Eigene Webseite" }
]);

const RESERVED_WEBSITE_SUFFIXES = Object.freeze([
    "localhost", "local", "localdomain", "internal", "test", "example", "invalid", "onion"
]);

export function isSafeCustomWebsiteHostname(hostname) {
    if (typeof hostname !== "string") return false;
    const normalized = hostname.toLowerCase();
    if (!normalized.includes(".") || normalized.endsWith(".") || normalized.includes(":") ||
        /^[0-9.]+$/.test(normalized)) return false;
    const labels = normalized.split(".");
    if (labels.some(label => !label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) return false;
    const suffix = labels.at(-1);
    return /^[a-z]/.test(suffix) && !RESERVED_WEBSITE_SUFFIXES.includes(suffix);
}