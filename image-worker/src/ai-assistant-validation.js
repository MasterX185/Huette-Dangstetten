import {
    isValidProfileAvatarConfig,
    PROFILE_AVATAR_COLOR_FIELD_NAMES,
    PROFILE_AVATAR_OPTION_VALUES
} from "./portal-policy.js";

function aiText(value, maxLength) {
    return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

export const AI_ALLOWED_DESIGNS = [
    "forest", "slate", "terracotta", "dashboard", "pixel", "nordic",
    "terminal", "newspaper", "blueprint", "botanical", "sunset",
    "monochrome", "postcard", "copper", "minimal", "glass", "frosted",
    "material3", "brutalist", "bauhaus", "aurora", "zen", "retro",
    "highcontrast", "compact", "cyberpunk", "clay", "swiss", "sketchbook",
    "gallery"
];
export const AI_AVATAR_OPTION_VALUES = PROFILE_AVATAR_OPTION_VALUES;
export const AI_AVATAR_COLOR_FIELDS = PROFILE_AVATAR_COLOR_FIELD_NAMES;

const AI_DESIGN_ALIASES = {
    forest: ["wald"],
    slate: ["schiefer"],
    nordic: ["nordisch"],
    newspaper: ["zeitung"],
    blueprint: ["bauplan"],
    botanical: ["botanisch"],
    monochrome: ["monochrom"],
    postcard: ["postkarte"],
    copper: ["kupfer"],
    minimal: ["minimalistisch"],
    glass: ["glas"],
    brutalist: ["brutalistisch"],
    highcontrast: ["high contrast", "kontrastreich"],
    compact: ["kompakt"],
    clay: ["lehm"],
    swiss: ["schweizer"],
    sketchbook: ["skizzenbuch"],
    gallery: ["galerie"]
};

function normalizeAiText(value) {
    return value.toLocaleLowerCase("de")
        .replace(/ä/g, "ae")
        .replace(/ö/g, "oe")
        .replace(/ü/g, "ue")
        .replace(/ß/g, "ss");
}

export function canUseAiAdminContext(profile) {
    return profile?.role === "admin" && profile?.assistantPortalContextEnabled === true;
}

export function validateAiSettingAction(setting, value, isAdmin = false) {
    if (setting === "design" && typeof value === "string" && AI_ALLOWED_DESIGNS.includes(value)) {
        return { setting, value };
    }
    if (setting === "theme" && ["light", "dark"].includes(value)) {
        return { setting, value };
    }
    if (["bottomNavigation", "emailNotifications", "pushNotifications"].includes(setting) && typeof value === "boolean") {
        return { setting, value };
    }
    if (setting === "bottomNavigationItems" &&
        Array.isArray(value) &&
        value.length > 0 &&
        value.length <= 11 &&
        value.every(item => typeof item === "string" && [
            "home", "invite", "chat", "blog", "gallery", "leaderboard",
            "members", "profile", "hut-tasks", "event-requests",
            "admin-panel", "help"
        ].includes(item)) &&
        new Set(value).size === value.length &&
        (isAdmin || !value.some(item => ["event-requests", "admin-panel"].includes(item)))) {
        return { setting, value };
    }
    if (setting === "avatarConfig" && isValidProfileAvatarConfig(value)) {
        return { setting, value: Object.fromEntries(Object.entries(value)) };
    }
    return null;
}

const PERSONAL_STATISTIC_FIELDS = [
    'spentCents', 'discountCents', 'drinkCount', 'singleCount',
    'flatRateDrinkCount', 'giftCount', 'flatRatePurchaseCount',
    'nonAlcoholicDrinkCount', 'achievementsEarned', 'achievementsAvailable'
];
const PORTAL_STATISTIC_FIELDS = ['memberCount', 'drinkCount', 'spentCents', 'eventCount'];

function validStatisticNumber(value) {
    return Number.isSafeInteger(value) && value >= 0 && value <= 1000000000000;
}

function validStatisticGroup(value, fields) {
    return value && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).every(field => fields.includes(field)) &&
        fields.every(field => validStatisticNumber(value[field]));
}

export function validateAiStatistics(value, isAdmin = false) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        !validStatisticGroup(value.personal, PERSONAL_STATISTIC_FIELDS) ||
        !validStatisticGroup(value.portal, PORTAL_STATISTIC_FIELDS) ||
        !Array.isArray(value.events) || value.events.length > 12 ||
        !value.events.every(event => event && typeof event === 'object' && !Array.isArray(event) &&
            Object.keys(event).every(field => ['name', 'drinkCount', 'spentCents', 'discountCents'].includes(field)) &&
            typeof event.name === 'string' && event.name.trim().length > 0 && event.name.length <= 120 &&
            validStatisticNumber(event.drinkCount) &&
            validStatisticNumber(event.spentCents) &&
            validStatisticNumber(event.discountCents))) {
        return null;
    }

    const result = {
        personal: Object.fromEntries(PERSONAL_STATISTIC_FIELDS.map(field => [field, value.personal[field]])),
        portal: Object.fromEntries(PORTAL_STATISTIC_FIELDS.map(field => [field, value.portal[field]])),
        events: value.events.map(event => ({
            name: event.name.trim(),
            drinkCount: event.drinkCount,
            spentCents: event.spentCents,
            discountCents: event.discountCents
        }))
    };
    if (isAdmin && value.topMembers !== undefined) {
        if (!Array.isArray(value.topMembers) || value.topMembers.length > 5 ||
            !value.topMembers.every(member => member && typeof member === 'object' && !Array.isArray(member) &&
                Object.keys(member).every(field => ['name', 'drinkCount', 'spentCents'].includes(field)) &&
                typeof member.name === 'string' && member.name.trim().length > 0 && member.name.length <= 120 &&
                validStatisticNumber(member.drinkCount) && validStatisticNumber(member.spentCents))) {
            return null;
        }
        result.topMembers = value.topMembers.map(member => ({
            name: member.name.trim(),
            drinkCount: member.drinkCount,
            spentCents: member.spentCents
        }));
    }
    return result;
}

export function inferAiSettingAction(message) {
    if (typeof message !== "string") return null;
    const normalizedMessage = normalizeAiText(message.trim());
    if (!normalizedMessage || /^(wie|warum|was|wo|ob)\b/.test(normalizedMessage) ||
        !/\b(?:aendere|aendern|wechsel(?:e|n)?|wechsle|stell(?:e)?|setz(?:e)?|mach(?:e)?|waehl(?:e|en)?|nimm|verwende)\b/.test(normalizedMessage) ||
        !/\b(?:design|oberflaeche|look)\b/.test(normalizedMessage)) {
        return null;
    }

    const designCandidates = [
        ...AI_ALLOWED_DESIGNS.flatMap(design => {
            const matches = [...normalizedMessage.matchAll(new RegExp(`\\b${design}\\b`, "g"))]
                .filter(match => design !== "glass" || !/\bliquid\s+$/.test(normalizedMessage.slice(0, match.index)));
            return matches.length ? [{ design, index: matches.at(-1).index }] : [];
        }),
        ...Object.entries(AI_DESIGN_ALIASES).flatMap(([design, aliases]) =>
            aliases.flatMap(alias => {
                const escapedAlias = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                const matches = [...normalizedMessage.matchAll(new RegExp(`\\b${escapedAlias}\\b`, "g"))]
                    .filter(match => design !== "glass" || !/\bliquid\s+$/.test(normalizedMessage.slice(0, match.index)));
                const match = matches.at(-1);
                return match ? [{ design, index: match.index }] : [];
            })
        )
    ];
    const requestedDesign = designCandidates.sort((first, second) => second.index - first.index)[0]?.design;

    return requestedDesign
        ? { type: "set_setting", setting: "design", value: requestedDesign }
        : null;
}

export function isValidAiInvitationDate(value) {
    const germanDate = value.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
    const isoDate = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/);
    const match = germanDate || isoDate;
    if (!match) return false;

    const year = Number(germanDate ? match[3] : match[1]);
    const month = Number(match[2]);
    const day = Number(germanDate ? match[1] : match[3]);
    const hour = Number(match[4] || 0);
    const minute = Number(match[5] || 0);
    const date = new Date(Date.UTC(year, month - 1, day));
    return year >= 1900 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day && hour <= 23 && minute <= 59;
}

export function validateAiInvitationAction(action, isAdmin) {
    if (!isAdmin ||
        !aiText(action.datetime, 80) || !isValidAiInvitationDate(action.datetime.trim()) ||
        !aiText(action.subject, 200) ||
        typeof action.details !== "string" || action.details.length > 2000 ||
        typeof action.locationName !== "string" || action.locationName.length > 100 ||
        !Array.isArray(action.recipientNames) ||
        action.recipientNames.length === 0 || action.recipientNames.length > 100 ||
        !action.recipientNames.every(name => aiText(name, 120))) {
        return null;
    }
    return {
        type: "create_invitation",
        datetime: action.datetime.trim(),
        subject: action.subject.trim(),
        details: action.details.trim(),
        locationName: action.locationName.trim(),
        recipientNames: action.recipientNames.map(name => name.trim())
    };
}