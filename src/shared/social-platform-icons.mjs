import {
    siDiscord,
    siFacebook,
    siGithub,
    siInstagram,
    siReddit,
    siSnapchat,
    siSpotify,
    siSteam,
    siTelegram,
    siThreads,
    siTiktok,
    siTwitch,
    siX,
    siYoutube
} from "simple-icons";

const LINKEDIN_PATH = "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.35V9h3.414v1.561h.049c.476-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286ZM5.337 7.433a2.062 2.062 0 1 1 0-4.124 2.062 2.062 0 0 1 0 4.124ZM7.119 20.452H3.555V9h3.564v11.452ZM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003Z";

export const SOCIAL_PLATFORM_ICONS = Object.freeze({
    instagram: siInstagram,
    tiktok: siTiktok,
    x: siX,
    facebook: siFacebook,
    discord: siDiscord,
    reddit: siReddit,
    twitch: siTwitch,
    steam: siSteam,
    youtube: siYoutube,
    snapchat: siSnapchat,
    telegram: siTelegram,
    linkedin: Object.freeze({ title: "LinkedIn", path: LINKEDIN_PATH, viewBox: "0 0 24 24" }),
    spotify: siSpotify,
    threads: siThreads,
    github: siGithub,
    website: Object.freeze({
        title: "Website",
        viewBox: "0 0 24 24",
        stroke: true,
        body: '<circle cx="12" cy="12" r="10"></circle><path d="M2 12h20"></path><path d="M12 2a15 15 0 0 1 0 20"></path><path d="M12 2a15 15 0 0 0 0 20"></path>'
    })
});

export function renderSocialPlatformIconMarkup(platformKey) {
    const key = Object.hasOwn(SOCIAL_PLATFORM_ICONS, platformKey) ? platformKey : "website";
    const icon = SOCIAL_PLATFORM_ICONS[key];
    const viewBox = icon.viewBox || "0 0 24 24";
    const paths = icon.path ? `<path d="${icon.path}"></path>` : icon.body;
    const colorAttributes = icon.stroke
        ? 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"'
        : 'fill="currentColor"';
    return `<svg class="social-link-icon-svg" data-platform-icon="${key}" viewBox="${viewBox}" ${colorAttributes} aria-hidden="true" focusable="false">${paths}</svg>`;
}