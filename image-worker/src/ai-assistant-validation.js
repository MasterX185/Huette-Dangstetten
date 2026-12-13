function aiText(value, maxLength) {
    return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

export const AI_ALLOWED_DESIGNS = [
    "forest", "slate", "terracotta", "dashboard", "pixel", "nordic",
    "terminal", "newspaper", "blueprint", "botanical", "sunset",
    "monochrome", "postcard", "copper", "minimal", "liquid", "frosted",
    "material3", "brutalist", "bauhaus", "aurora", "zen", "retro",
    "highcontrast", "compact", "cyberpunk", "clay", "swiss", "sketchbook",
    "gallery"
];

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
    liquid: ["liquid glass"],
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
    return profile?.role === "admin";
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
            const matches = [...normalizedMessage.matchAll(new RegExp(`\\b${design}\\b`, "g"))];
            return matches.length ? [{ design, index: matches.at(-1).index }] : [];
        }),
        ...Object.entries(AI_DESIGN_ALIASES).flatMap(([design, aliases]) =>
            aliases.map(alias => ({ design, index: normalizedMessage.lastIndexOf(alias) }))
                .filter(candidate => candidate.index >= 0)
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