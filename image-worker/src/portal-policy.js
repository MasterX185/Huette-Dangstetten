import { isValidAchievementRewardAsset } from "./achievement-art.js";
import { isSafeCustomWebsiteHostname, SOCIAL_PLATFORMS } from "../../social-platforms.mjs";

const USER_UPDATE_FIELDS = new Set([
    "name", "email", "notificationPreferences", "pushPreferences", "pushTokens", "pushDevices",
    "photoURL", "avatarConfig", "design", "logoDesign", "logoAchievementId", "bottomNavigation", "bottomNavigationItems",
    "assistantChatContextEnabled", "assistantPortalContextEnabled", "onboardingCompleted", "socialLinks"
]);
const SOCIAL_LINK_HOSTS = Object.freeze(Object.fromEntries(SOCIAL_PLATFORMS.map(({ key, hosts }) => [
    key,
    hosts ? new Set(hosts) : null
])));

const NAVIGATION_ITEMS = new Set([
    "home", "invite", "chat", "blog", "leaderboard", "members", "profile",
    "hut-tasks", "event-requests", "admin-panel", "help"
]);

const DESIGNS = new Set([
    "forest", "slate", "terracotta", "dashboard", "pixel", "nordic", "terminal",
    "newspaper", "blueprint", "botanical", "sunset", "monochrome", "postcard",
    "copper", "minimal", "glass", "liquid", "frosted", "material3", "brutalist", "bauhaus",
    "aurora", "zen", "retro", "highcontrast", "compact", "cyberpunk", "clay",
    "swiss", "sketchbook", "gallery", "nothingos", "oneui", "ios", "liquidglass"
]);
const BRAND_DESIGNS = new Set([
    "cabin", "outline", "mountain", "alpine", "lantern", "pine", "sunrise", "badge", "trail", "campfire",
    "lake", "starlight", "wildflower", "ridge", "hearth", "compass", "fern", "summit", "stream", "moon",
    "acorn", "waypoint", "sprout"
]);
const ACHIEVEMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SUPPORT_NOTIFICATION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PROFILE_AVATAR_CONFIG_OPTIONS = Object.freeze({
    skinTone: new Set(["fair", "warm", "olive", "deep", "dark"]),
    hairColor: new Set(["black", "brown", "blonde", "auburn", "silver"]),
    eyebrowColor: new Set(["brown"]),
    eyeColor: new Set(["brown"]),
    facialHairColor: new Set(["brown"]),
    hairstyle: new Set(["short", "long", "curly", "bun", "wavy", "ponytail", "braids", "mohawk", "bob", "afro", "sidepart", "buzzcut", "spiky", "twin-buns", "undercut", "locs", "fringe", "shoulder", "pixie", "braided-bun"]),
    outfitColor: new Set(["forest", "blue", "red", "purple", "yellow"]),
    accessoryColor: new Set(["gold"]),
    backgroundColor: new Set(["sky", "pink", "mint", "sunset", "lavender"]),
    noseColor: new Set(["natural"]),
    mouthColor: new Set(["rose"]),
    accessory: new Set([
        "none", "glasses", "round-glasses", "sunglasses", "cap", "beanie", "headphones", "flower", "earrings",
        "scarf", "bowtie", "bandana", "crown", "headband", "monocle", "mask", "helmet", "leaf-crown", "bow",
        "star-clip", "earmuffs", "flower-crown", "necklace", "piercing", "badge"
    ]),
    eyeStyle: new Set(["normal", "round", "happy", "wink", "sleepy", "sparkle", "wide", "lashes", "closed", "star"]),
    facialHair: new Set(["none", "stubble", "moustache", "beard", "goatee", "handlebar", "chinstrap", "soulpatch", "long-beard"]),
    clothingStyle: new Set(["shirt", "hoodie", "jacket", "sweater", "overalls", "outdoor", "uniform", "tuxedo", "dress", "tanktop", "polo", "raincoat", "vest", "kimono"]),
    faceShape: new Set(["oval", "round", "square", "heart", "long"]),
    eyebrowStyle: new Set(["natural", "soft", "arched", "bold", "thin"]),
    noseStyle: new Set(["soft", "button", "long", "wide", "none"]),
    mouthStyle: new Set(["smile", "grin", "neutral", "frown", "open", "laugh", "pout"])
});

const PROFILE_AVATAR_CONFIG_FIELDS = Object.keys(PROFILE_AVATAR_CONFIG_OPTIONS);
const PROFILE_AVATAR_OPTIONAL_FIELDS = new Set(["achievementPartId"]);
const PROFILE_AVATAR_REQUIRED_FIELDS = new Set([
    "skinTone", "hairColor", "hairstyle", "outfitColor", "backgroundColor", "accessory"
]);
const PROFILE_AVATAR_COLOR_FIELDS = new Set([
    "skinTone", "hairColor", "eyebrowColor", "eyeColor", "facialHairColor", "outfitColor", "accessoryColor",
    "backgroundColor", "noseColor", "mouthColor"
]);

export const PROFILE_AVATAR_OPTION_VALUES = Object.freeze(Object.fromEntries(
    Object.entries(PROFILE_AVATAR_CONFIG_OPTIONS)
        .filter(([field]) => !PROFILE_AVATAR_COLOR_FIELDS.has(field))
        .map(([field, values]) => [field, Object.freeze([...values])])
));
export const PROFILE_AVATAR_COLOR_FIELD_NAMES = Object.freeze([...PROFILE_AVATAR_COLOR_FIELDS]);

function deny() {
    throw Object.assign(new Error("Keine Berechtigung für diesen Datenbankzugriff."), { statusCode: 403 });
}

function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyKeys(data, keys) {
    return isObject(data) && Object.keys(data).every(key => keys.has(key));
}

function isTimestamp(value) {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

function timestampParts(value) {
    if (!isTimestamp(value)) return null;
    const fraction = value.match(/T\d{2}:\d{2}:\d{2}\.(\d+)(?:Z|[+-]\d{2}:?\d{2})$/)?.[1];
    const millis = Date.parse(value);
    const nanoseconds = fraction ? Number(fraction.padEnd(9, "0").slice(0, 9)) : new Date(millis).getUTCMilliseconds() * 1_000_000;
    return [Math.floor(millis / 1000), nanoseconds];
}

function sameTimestamp(left, right) {
    const leftParts = timestampParts(left);
    const rightParts = timestampParts(right);
    return Boolean(leftParts && rightParts && leftParts[0] === rightParts[0] && leftParts[1] === rightParts[1]);
}

function changedKeys(before, after) {
    const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
    return [...keys].filter(key => JSON.stringify(before?.[key]) !== JSON.stringify(after?.[key]));
}

function hasRequiredKeys(data, keys) {
    return isObject(data) && keys.every(key => Object.hasOwn(data, key));
}

function validString(value, minLength = 0, maxLength = 10000) {
    return typeof value === "string" && value.length >= minLength && value.length <= maxLength;
}

function decodeChatRoomPathSegment(value) {
    try {
        return decodeURIComponent(value);
    } catch {
        return null;
    }
}

function validSocialLinks(links) {
    if (!isObject(links) || Object.keys(links).some(key => !Object.hasOwn(SOCIAL_LINK_HOSTS, key))) return false;
    return Object.entries(links).every(([platform, value]) => {
        if (!validString(value, 0, 300)) return false;
        if (!value) return true;
        try {
            const url = new URL(value);
            if (url.protocol !== "https:" || !url.hostname || url.username || url.password || url.port) return false;
            const hostname = url.hostname.toLowerCase();
            if (SOCIAL_LINK_HOSTS[platform]) return SOCIAL_LINK_HOSTS[platform].has(hostname);
            return isSafeCustomWebsiteHostname(hostname);
        } catch {
            return false;
        }
    });
}

function validPushDevices(devices) {
    if (!isObject(devices) || Object.keys(devices).length > 20) return false;
    return Object.entries(devices).every(([installationId, device]) => {
        const allowed = new Set([
            "installationId", "platform", "token", "permissionState", "enabled", "registered",
            "createdAt", "lastRegisteredAt", "lastSeenAt", "appVersion"
        ]);
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(installationId) ||
            !hasOnlyKeys(device, allowed) || device.installationId !== installationId ||
            !["android", "ios", "web", "unknown"].includes(device.platform) ||
            !validString(device.token, 0, 4096) ||
            !["granted", "denied", "prompt", "unsupported", "unknown"].includes(device.permissionState) ||
            typeof device.enabled !== "boolean" || typeof device.registered !== "boolean" ||
            !isTimestamp(device.createdAt) || !isTimestamp(device.lastSeenAt) ||
            (device.lastRegisteredAt !== null && !isTimestamp(device.lastRegisteredAt)) ||
            (Object.hasOwn(device, "appVersion") && !validString(device.appVersion, 1, 32))) return false;
        return !device.registered || (device.token.length > 0 && device.permissionState === "granted");
    });
}

function validHutSocialLinks(data) {
    return hasOnlyKeys(data, new Set(["links"])) && hasRequiredKeys(data, ["links"]) && validSocialLinks(data.links);
}

function validSupportTicket(data) {
    return hasOnlyKeys(data, new Set([
        "ownerUid", "ownerName", "subject", "category", "initialMessage", "status", "createdAt", "updatedAt", "notificationRequestId"
    ])) && validString(data.ownerUid, 1, 128) && validString(data.ownerName, 1, 120) &&
        validString(data.subject, 3, 120) && ["bug", "question", "idea", "other"].includes(data.category) &&
        validString(data.initialMessage, 1, 3000) && ["open", "answered", "closed"].includes(data.status) &&
        isTimestamp(data.createdAt) && isTimestamp(data.updatedAt) &&
        (!Object.hasOwn(data, "notificationRequestId") || SUPPORT_NOTIFICATION_ID_PATTERN.test(data.notificationRequestId));
}

function validSupportMessage(data) {
    return hasOnlyKeys(data, new Set(["ownerUid", "authorUid", "authorName", "text", "createdAt", "notificationRequestId"])) &&
        validString(data.ownerUid, 1, 128) && validString(data.authorUid, 1, 128) &&
        validString(data.authorName, 1, 120) && validString(data.text, 1, 3000) && isTimestamp(data.createdAt) &&
        (!Object.hasOwn(data, "notificationRequestId") || SUPPORT_NOTIFICATION_ID_PATTERN.test(data.notificationRequestId));
}

function hasSupportReply(writes, ticketId, userId, commitTime) {
    return writes.some(write => write.path.startsWith(`supportTickets/${ticketId}/messages/`) &&
        write.type !== "delete" && write.data?.authorUid === userId && write.data?.createdAt === commitTime);
}

export function isValidProfileAvatarConfig(config) {
    if (!isObject(config)) return false;
    const fields = Object.keys(config);
    if (fields.length < PROFILE_AVATAR_REQUIRED_FIELDS.size || fields.length > PROFILE_AVATAR_CONFIG_FIELDS.length + PROFILE_AVATAR_OPTIONAL_FIELDS.size ||
        [...PROFILE_AVATAR_REQUIRED_FIELDS].some(field => !Object.hasOwn(config, field)) ||
        fields.some(field => !PROFILE_AVATAR_CONFIG_FIELDS.includes(field) && !PROFILE_AVATAR_OPTIONAL_FIELDS.has(field))) return false;
    return fields.every(field => field === "achievementPartId"
        ? config[field] === "" || (typeof config[field] === "string" && ACHIEVEMENT_ID_PATTERN.test(config[field]))
        : PROFILE_AVATAR_COLOR_FIELDS.has(field)
            ? (PROFILE_AVATAR_CONFIG_OPTIONS[field].has(config[field]) ||
                (typeof config[field] === "string" && /^#[0-9a-f]{6}$/i.test(config[field])))
            : PROFILE_AVATAR_CONFIG_OPTIONS[field].has(config[field]));
}

function isCashGuestId(value) {
    return typeof value === "string" && (/^guest_[a-f0-9-]{36}$/.test(value) || /^[A-Za-z0-9_-]{20}$/.test(value));
}

function validBottomNavigationItems(items) {
    return Array.isArray(items) && items.length > 0 && items.length <= 11 &&
        items.every(item => NAVIGATION_ITEMS.has(item));
}

function validProfileCreate(data) {
    return hasOnlyKeys(data, new Set(["name", "email", "role", "tags"])) &&
        validString(data.name, 1, 120) && validString(data.email, 1, 254) &&
        data.role === "user" && Array.isArray(data.tags) && data.tags.length === 0;
}

function validRegistrationVoucher(data, userId) {
    return hasOnlyKeys(data, new Set(["userId", "promoType", "status", "createdAt", "redeemedAt", "redeemedBy", "redeemedEventId", "redeemedEntryId"])) &&
        data.userId === userId && data.promoType === "signupBuyTenGetOne" && isTimestamp(data.createdAt) &&
        (data.status === "available"
            ? !["redeemedAt", "redeemedBy", "redeemedEventId", "redeemedEntryId"].some(key => Object.hasOwn(data, key))
            : data.status === "redeemed" && isTimestamp(data.redeemedAt) && validString(data.redeemedBy, 1, 128) &&
                validString(data.redeemedEventId, 1, 150) && validString(data.redeemedEntryId, 1, 150));
}

function validCashGuest(data) {
    return hasOnlyKeys(data, new Set(["name", "createdAt", "createdBy", "createdByName", "linkingTo", "linkingAt", "linkingBy"])) &&
        validString(data.name, 1, 120) && isTimestamp(data.createdAt) && validString(data.createdBy, 1, 128) &&
        typeof data.createdByName === "string" && (Object.hasOwn(data, "linkingTo")
            ? Object.hasOwn(data, "linkingAt") && Object.hasOwn(data, "linkingBy") && validString(data.linkingTo, 1, 128) &&
                isTimestamp(data.linkingAt) && validString(data.linkingBy, 1, 128)
            : !Object.hasOwn(data, "linkingAt") && !Object.hasOwn(data, "linkingBy"));
}

function validProfileImageUrl(value) {
    return value === null || (typeof value === "string" && value.length <= 240 && (
        /^https:\/\/huettenportal-image-worker\.j-s-schulze\.workers\.dev\/photo\/profile\/[0-9a-f-]{36}\.(jpg|png|webp|gif|avif)$/i.test(value) ||
        isWorkerMediaUrl(value, "profile")
    ));
}

function validIngredientEntry(entry, forIssue) {
    const allowed = forIssue ? ["ingredientId", "amountMl", "stockMode"] : ["ingredientId", "amountMl"];
    return hasOnlyKeys(entry, new Set(allowed)) && hasRequiredKeys(entry, allowed) &&
        validString(entry.ingredientId, 1, 150) && Number.isInteger(entry.amountMl) && entry.amountMl >= 1 && entry.amountMl <= 1_000_000 &&
        (!forIssue || ["auto", "manual"].includes(entry.stockMode));
}

function validIngredientItems(items, forIssue) {
    return Array.isArray(items) && items.length <= 20 && items.every(item => validIngredientEntry(item, forIssue));
}

function validIngredientDocument(data) {
    const fields = ["name", "bottlePriceMilliEuros", "bottleVolumeMl", "remainingMl", "stockMode", "createdAt", "updatedAt"];
    return hasOnlyKeys(data, new Set(fields)) && hasRequiredKeys(data, fields.slice(0, 5)) &&
        validString(data.name, 1, 100) && Number.isInteger(data.bottlePriceMilliEuros) && data.bottlePriceMilliEuros >= 0 && data.bottlePriceMilliEuros <= 1_000_000_000 &&
        Number.isInteger(data.bottleVolumeMl) && data.bottleVolumeMl >= 1 && data.bottleVolumeMl <= 1_000_000 &&
        Number.isInteger(data.remainingMl) && data.remainingMl >= -1_000_000_000 && data.remainingMl <= 1_000_000_000 &&
        ["auto", "manual"].includes(data.stockMode) &&
        (!Object.hasOwn(data, "createdAt") || isTimestamp(data.createdAt)) && (!Object.hasOwn(data, "updatedAt") || isTimestamp(data.updatedAt));
}

function validCatalogItem(data, isFlatRate) {
    const allowed = new Set([
        "name", "priceCents", "costCents", "costMilliEuros", "alcoholFree", "stockQuantity", "stockUnit",
        "stockCountedAt", "active", "drinkIds", "ingredientRecipe", "createdAt", "updatedAt"
    ]);
    if (!hasOnlyKeys(data, allowed) || !validString(data.name, 1, 100) || !Number.isInteger(data.priceCents) || data.priceCents <= 0 || typeof data.active !== "boolean") return false;
    if (Object.hasOwn(data, "ingredientRecipe") && (isFlatRate || !validIngredientItems(data.ingredientRecipe, false))) return false;
    if (isFlatRate) {
        if (!Array.isArray(data.drinkIds) || data.drinkIds.length === 0 ||
            ["costCents", "costMilliEuros", "alcoholFree", "stockQuantity", "stockUnit", "stockCountedAt"].some(key => Object.hasOwn(data, key))) return false;
    } else {
        if (Object.hasOwn(data, "drinkIds") || (Object.hasOwn(data, "costCents") && Object.hasOwn(data, "costMilliEuros"))) return false;
        if (Object.hasOwn(data, "costCents") && (!Number.isInteger(data.costCents) || data.costCents < 0)) return false;
        if (Object.hasOwn(data, "costMilliEuros") && (!Number.isInteger(data.costMilliEuros) || data.costMilliEuros < 0)) return false;
        if (Object.hasOwn(data, "alcoholFree") && typeof data.alcoholFree !== "boolean") return false;
        if (Object.hasOwn(data, "stockQuantity") && (!Number.isInteger(data.stockQuantity) || data.stockQuantity < 0 || data.stockQuantity > 1_000_000 ||
            !Object.hasOwn(data, "stockUnit") || !Object.hasOwn(data, "stockCountedAt") || !validString(data.stockUnit, 1, 32) || !isTimestamp(data.stockCountedAt))) return false;
        if (Object.hasOwn(data, "stockUnit") && (!validString(data.stockUnit, 1, 32) || !Object.hasOwn(data, "stockQuantity"))) return false;
        if (Object.hasOwn(data, "stockCountedAt") && (!isTimestamp(data.stockCountedAt) || !Object.hasOwn(data, "stockQuantity"))) return false;
    }
    return (!Object.hasOwn(data, "createdAt") || isTimestamp(data.createdAt)) && (!Object.hasOwn(data, "updatedAt") || isTimestamp(data.updatedAt));
}

function validOptionalAchievementThumbnail(data) {
    return !Object.hasOwn(data, "thumbnailUrl") || (typeof data.thumbnailUrl === "string" && data.thumbnailUrl.length <= 200 &&
        /^https:\/\/huettenportal-image-worker\.j-s-schulze\.workers\.dev\/photo\/achievement\/[0-9a-f-]{36}\.(jpg|png|webp|gif|avif)$/i.test(data.thumbnailUrl));
}

function validAchievement(data) {
    const allowed = new Set([
        "name", "description", "drinkId", "drinkName", "goalType", "drinkIds", "targetCount", "countIssueTypes",
        "rewardType", "voucherType", "rewardDrinkId", "rewardDrinkName", "discountType", "discountValue",
        "discountValueCents", "active", "createdAt", "updatedAt", "thumbnailUrl", "rewardAsset"
    ]);
    if (!hasOnlyKeys(data, allowed) || !validOptionalAchievementThumbnail(data) ||
        (Object.hasOwn(data, "rewardAsset") && !isValidAchievementRewardAsset(data.rewardAsset)) || !validString(data.name, 1, 100) ||
        !validString(data.description, 0, 240) || !Number.isInteger(data.targetCount) || data.targetCount < 1 || data.targetCount > 100_000 ||
        !Array.isArray(data.countIssueTypes) || !["message", "voucher"].includes(data.rewardType) || typeof data.active !== "boolean") return false;

    const allowedIssueTypes = new Set(["single", "gift", "flatRate"]);
    const legacyShape = Object.hasOwn(data, "drinkId") && Object.hasOwn(data, "drinkName") && !Object.hasOwn(data, "goalType") && !Object.hasOwn(data, "drinkIds") &&
        validString(data.drinkId) && typeof data.drinkName === "string" && data.countIssueTypes.length > 0 && data.countIssueTypes.length <= 3 &&
        data.countIssueTypes.every(type => allowedIssueTypes.has(type)) &&
        (!Object.hasOwn(data, "createdAt") || isTimestamp(data.createdAt)) && (!Object.hasOwn(data, "updatedAt") || isTimestamp(data.updatedAt));
    const newShape = Object.hasOwn(data, "goalType") && Array.isArray(data.drinkIds) && Object.hasOwn(data, "createdAt") && Object.hasOwn(data, "updatedAt") &&
        !Object.hasOwn(data, "drinkId") && !Object.hasOwn(data, "drinkName") && ["drinks", "festivalAttendance"].includes(data.goalType) &&
        data.drinkIds.length <= 100 && isTimestamp(data.createdAt) && isTimestamp(data.updatedAt) &&
        (data.goalType === "drinks"
            ? data.drinkIds.length > 0 && data.countIssueTypes.length > 0 && data.countIssueTypes.length <= 3 && data.countIssueTypes.every(type => allowedIssueTypes.has(type))
            : data.drinkIds.length === 0 && data.countIssueTypes.length === 0);
    const rewardValid = data.rewardType === "message"
        ? !["voucherType", "rewardDrinkId", "rewardDrinkName", "discountType", "discountValue", "discountValueCents"].some(key => Object.hasOwn(data, key))
        : Object.hasOwn(data, "voucherType") && Object.hasOwn(data, "rewardDrinkId") && Object.hasOwn(data, "rewardDrinkName") &&
            ["freeDrink", "discount"].includes(data.voucherType) && typeof data.rewardDrinkId === "string" && typeof data.rewardDrinkName === "string" &&
            (data.voucherType === "freeDrink"
                ? !["discountType", "discountValue", "discountValueCents"].some(key => Object.hasOwn(data, key))
                : Object.hasOwn(data, "discountType") && ["percent", "amount"].includes(data.discountType) &&
                    (data.discountType === "percent"
                        ? typeof data.discountValue === "number" && data.discountValue > 0 && data.discountValue <= 100 && !Object.hasOwn(data, "discountValueCents")
                        : Number.isInteger(data.discountValueCents) && data.discountValueCents > 0 && !Object.hasOwn(data, "discountValue")));
    return (legacyShape || newShape) && rewardValid;
}

function validUserAchievement(data) {
    return hasOnlyKeys(data, new Set(["userId", "achievementId", "achievementName", "description", "earnedAt", "rewardType", "thumbnailUrl"])) &&
        validOptionalAchievementThumbnail(data) && validString(data.userId) && validString(data.achievementId) && typeof data.achievementName === "string" &&
        typeof data.description === "string" && isTimestamp(data.earnedAt) && ["message", "voucher"].includes(data.rewardType);
}

function validAchievementVoucher(data) {
    const fields = new Set(["userId", "achievementId", "achievementName", "rewardType", "drinkId", "drinkName", "discountType", "discountValue", "discountValueCents", "status", "createdAt", "redeemedAt", "redeemedBy", "redeemedEntryId"]);
    if (!hasOnlyKeys(data, fields) || !validString(data.userId) || !validString(data.achievementId) || !validString(data.achievementName) ||
        !["freeDrink", "discount"].includes(data.rewardType) || !validString(data.drinkId) || !validString(data.drinkName) ||
        !["available", "redeemed"].includes(data.status) || !isTimestamp(data.createdAt)) return false;
    const discountValid = data.rewardType === "freeDrink"
        ? !["discountType", "discountValue", "discountValueCents"].some(key => Object.hasOwn(data, key))
        : ["percent", "amount"].includes(data.discountType) &&
            (data.discountType === "percent"
                ? typeof data.discountValue === "number" && data.discountValue > 0 && data.discountValue <= 100 && !Object.hasOwn(data, "discountValueCents")
                : Number.isInteger(data.discountValueCents) && data.discountValueCents > 0 && !Object.hasOwn(data, "discountValue"));
    const statusValid = data.status === "available"
        ? !["redeemedAt", "redeemedBy", "redeemedEntryId"].some(key => Object.hasOwn(data, key))
        : isTimestamp(data.redeemedAt) && validString(data.redeemedBy, 1, 128) && validString(data.redeemedEntryId, 1, 150);
    return discountValid && statusValid;
}

function validBeverageAudit(data, userId) {
    return hasOnlyKeys(data, new Set(["type", "itemId", "action", "before", "after", "recordedBy", "recordedByName", "createdAt"])) &&
        ["drink", "flatRate", "ledger", "ingredient"].includes(data.type) && typeof data.itemId === "string" &&
        ["created", "updated", "archived", "reactivated", "deleted", "voided", "guestLinked"].includes(data.action) &&
        data.recordedBy === userId && typeof data.recordedByName === "string" && isTimestamp(data.createdAt) &&
        (data.before === null || isObject(data.before)) && (data.after === null || isObject(data.after));
}

function validHutTask(data) {
    return hasOnlyKeys(data, new Set(["title", "description", "dueDate", "assignedUserIds", "createdBy", "createdByName", "createdAt", "updatedAt"])) &&
        validString(data.title, 1, 200) && validString(data.description, 0, 2000) && typeof data.dueDate === "string" &&
        Array.isArray(data.assignedUserIds) && data.assignedUserIds.length > 0 && data.assignedUserIds.length <= 100 &&
        typeof data.createdBy === "string" && typeof data.createdByName === "string" && isTimestamp(data.createdAt) &&
        (!Object.hasOwn(data, "updatedAt") || isTimestamp(data.updatedAt));
}

function validShoppingItem(data) {
    return hasOnlyKeys(data, new Set(["name", "url", "priceCents", "purchased", "createdAt", "createdBy", "updatedAt", "updatedBy", "asin"])) &&
        typeof data.purchased === "boolean" && isTimestamp(data.createdAt) && typeof data.createdBy === "string" &&
        (!Object.hasOwn(data, "name") || validString(data.name, 1, 200)) &&
        (!Object.hasOwn(data, "url") || (typeof data.url === "string" && data.url.startsWith("https://"))) &&
        (!Object.hasOwn(data, "priceCents") || (Number.isInteger(data.priceCents) && data.priceCents >= 0)) &&
        (!Object.hasOwn(data, "asin") || (typeof data.asin === "string" && /^[A-Z0-9]{10}$/.test(data.asin))) &&
        (Object.hasOwn(data, "asin") || (validString(data.name, 1, 200) && Number.isInteger(data.priceCents) && data.priceCents >= 0)) &&
        (!Object.hasOwn(data, "updatedAt") || isTimestamp(data.updatedAt)) && (!Object.hasOwn(data, "updatedBy") || typeof data.updatedBy === "string");
}

function validAnnouncement(data) {
    const fields = ["title", "message", "type", "active", "createdAt", "updatedAt"];
    return hasOnlyKeys(data, new Set(fields)) && hasRequiredKeys(data, fields) && validString(data.title, 1, 120) &&
        validString(data.message, 1, 2000) && ["info", "warning", "maintenance"].includes(data.type) && typeof data.active === "boolean" &&
        isTimestamp(data.createdAt) && isTimestamp(data.updatedAt);
}

function validShoppingBudget(data, userId) {
    return hasOnlyKeys(data, new Set(["budgetCents", "updatedAt", "updatedBy"])) && Number.isInteger(data.budgetCents) &&
        data.budgetCents >= 0 && isTimestamp(data.updatedAt) && data.updatedBy === userId;
}

function validCalendarEvent(data, userId, targeted = false) {
    const fields = ["subject", "datetime", "details", "createdByUid", "createdAt", ...(targeted ? ["audienceUserIds"] : [])];
    const valid = hasOnlyKeys(data, new Set(fields)) && hasRequiredKeys(data, fields) && validString(data.subject, 1, 200) &&
        validString(data.datetime, 1, 32) && validString(data.details, 0, 2000) && validString(data.createdByUid, 1, 128) &&
        data.createdByUid === userId && isTimestamp(data.createdAt);
    if (!valid || !targeted) return valid;
    return Array.isArray(data.audienceUserIds) && data.audienceUserIds.length > 0 && data.audienceUserIds.length <= 500 &&
        new Set(data.audienceUserIds).size === data.audienceUserIds.length;
}

function validInvitationResponse(data, userId) {
    const fields = ["userId", "userEmail", "userName", "status", "respondedAt", "updatedAt"];
    return hasOnlyKeys(data, new Set(fields)) && hasRequiredKeys(data, fields) && data.userId === userId &&
        validString(data.userEmail, 0, 320) && validString(data.userName, 1, 120) && ["yes", "no", "maybe"].includes(data.status) &&
        isTimestamp(data.respondedAt) && isTimestamp(data.updatedAt);
}

function validChatPoll(data, userId) {
    const fields = new Set(["question", "options", "createdBy", "createdByName", "createdAt", "anonymous", "allowMultiple", "imageUrl", "mediaUrl", "mediaName", "mediaType"]);
    return hasOnlyKeys(data, fields) && validString(data.question, 1, 1000) && Array.isArray(data.options) &&
        data.options.length >= 2 && data.options.length <= 6 && data.createdBy === userId && typeof data.createdByName === "string" &&
        isTimestamp(data.createdAt) && (!Object.hasOwn(data, "anonymous") || typeof data.anonymous === "boolean") &&
        (!Object.hasOwn(data, "allowMultiple") || typeof data.allowMultiple === "boolean") &&
        (!Object.hasOwn(data, "imageUrl") || typeof data.imageUrl === "string") && validMediaFields(data, "chat");
}

function validPollVote(data, roomId, voterId, poll) {
    const fields = new Set(["roomId", "optionIndex", "optionIndices", "voterName", "votedAt"]);
    if (!hasOnlyKeys(data, fields) || data.roomId !== roomId || typeof data.voterName !== "string" || !isTimestamp(data.votedAt) || !Array.isArray(poll?.options)) return false;
    const optionCount = poll.options.length;
    if (Object.hasOwn(data, "optionIndex")) {
        return Number.isInteger(data.optionIndex) && data.optionIndex >= 0 && data.optionIndex < optionCount;
    }
    return Array.isArray(data.optionIndices) && data.optionIndices.length > 0 && data.optionIndices.length <= optionCount &&
        true;
}

async function getAfter(store, path, writes) {
    const write = writes.find(item => item.path === path);
    if (write) return write.type === "delete" ? null : { path, data: write.data };
    return store.get(path);
}

async function validLedgerCommon(store, data, user) {
    if (!validString(data.invitationId, 1, 150) || !validString(data.eventName) || !validString(data.userId, 1, 150) ||
        typeof data.userName !== "string" || !Number.isInteger(data.chargedCents) || data.chargedCents < 0 || !isTimestamp(data.createdAt) ||
        data.recordedBy !== user.uid || typeof data.recordedByName !== "string") return false;
    const invitation = await store.get(`invitations/${data.invitationId}`);
    if (!invitation || Object.hasOwn(invitation.data, "endedAt")) return false;
    const profile = await store.get(`users/${data.userId}`);
    if (profile) return true;
    if (!isCashGuestId(data.userId)) return false;
    const guest = await store.get(`cashGuests/${data.userId}`);
    return Boolean(guest && !Object.hasOwn(guest.data, "linkingTo"));
}

async function validFlatRatePurchase(store, data, user, writes) {
    const allowed = new Set(["recordType", "invitationId", "eventName", "userId", "userName", "flatRateId", "flatRateName", "flatRatePriceCents", "coveredDrinkIds", "chargedCents", "checkoutDiscountCents", "createdAt", "recordedBy", "recordedByName"]);
    if (!hasOnlyKeys(data, allowed) || !await validLedgerCommon(store, data, user) || data.recordType !== "flatRatePurchase" || !validString(data.flatRateId)) return false;
    const flatRate = await store.get(`flatRates/${data.flatRateId}`);
    return Boolean(flatRate && flatRate.data.active === true && flatRate.data.name === data.flatRateName &&
        flatRate.data.priceCents === data.flatRatePriceCents && JSON.stringify(flatRate.data.drinkIds) === JSON.stringify(data.coveredDrinkIds) &&
        Number.isInteger(data.flatRatePriceCents) && data.chargedCents === data.flatRatePriceCents &&
        (!Object.hasOwn(data, "checkoutDiscountCents") || (Number.isInteger(data.checkoutDiscountCents) && data.checkoutDiscountCents >= 0 && data.checkoutDiscountCents <= data.chargedCents)) &&
        Array.isArray(data.coveredDrinkIds) && data.coveredDrinkIds.length > 0);
}

async function validDrinkIssue(store, data, entryId, user, writes) {
    const allowed = new Set(["recordType", "invitationId", "eventName", "userId", "userName", "drinkId", "drinkName", "drinkPriceCents", "issueType", "drinkCostCents", "drinkCostMilliEuros", "drinkAlcoholFree", "flatRatePurchaseId", "chargedCents", "checkoutDiscountCents", "rewardVoucherId", "registrationVoucherId", "ingredientConsumption", "createdAt", "recordedBy", "recordedByName"]);
    if (!hasOnlyKeys(data, allowed) || !await validLedgerCommon(store, data, user) || data.recordType !== "drinkIssue" || !validString(data.drinkId)) return false;
    const drinkDocument = await store.get(`drinks/${data.drinkId}`);
    if (!drinkDocument) return false;
    const drink = drinkDocument.data;
    if (drink.active !== true || drink.name !== data.drinkName || drink.priceCents !== data.drinkPriceCents || !Number.isInteger(data.drinkPriceCents)) return false;
    if (Object.hasOwn(data, "drinkAlcoholFree") && (typeof data.drinkAlcoholFree !== "boolean" || data.drinkAlcoholFree !== (drink.alcoholFree === true))) return false;
    if (Object.hasOwn(data, "checkoutDiscountCents") && (!Number.isInteger(data.checkoutDiscountCents) || data.checkoutDiscountCents < 0 || data.checkoutDiscountCents > data.chargedCents)) return false;
    if (Object.hasOwn(data, "ingredientConsumption") && !validIngredientItems(data.ingredientConsumption, true)) return false;
    if (Object.hasOwn(data, "rewardVoucherId") && (data.issueType !== "single" || !await validVoucherRedemption(store, data, entryId, user, writes))) return false;
    if (Object.hasOwn(data, "registrationVoucherId") && (data.issueType !== "single" || !await validRegistrationVoucherRedemption(store, data, entryId, user, writes))) return false;
    if (Object.hasOwn(data, "rewardVoucherId") && Object.hasOwn(data, "registrationVoucherId")) return false;
    if (Object.hasOwn(data, "drinkCostCents") && Object.hasOwn(data, "drinkCostMilliEuros")) return false;
    if (Object.hasOwn(drink, "costCents") && Object.hasOwn(drink, "costMilliEuros")) return false;
    const costValid = Object.hasOwn(drink, "costCents")
        ? Object.hasOwn(data, "drinkCostCents") && Number.isInteger(data.drinkCostCents) && data.drinkCostCents >= 0 && data.drinkCostCents === drink.costCents
        : Object.hasOwn(drink, "costMilliEuros")
            ? Object.hasOwn(data, "drinkCostMilliEuros") && Number.isInteger(data.drinkCostMilliEuros) && data.drinkCostMilliEuros >= 0 && data.drinkCostMilliEuros === drink.costMilliEuros
            : !Object.hasOwn(data, "drinkCostCents") && !Object.hasOwn(data, "drinkCostMilliEuros");
    if (!costValid || !["single", "flatRate", "gift"].includes(data.issueType)) return false;
    if (data.issueType === "single") return data.chargedCents === data.drinkPriceCents && data.flatRatePurchaseId == null;
    if (data.chargedCents !== 0) return false;
    if (data.issueType === "gift") return data.flatRatePurchaseId == null;
    if (!validString(data.flatRatePurchaseId)) return false;
    const purchase = await store.get(`drinkEntries/${data.flatRatePurchaseId}`);
    return Boolean(purchase && purchase.data.recordType === "flatRatePurchase" && !Object.hasOwn(purchase.data, "voidedAt") &&
        purchase.data.invitationId === data.invitationId && purchase.data.userId === data.userId &&
        Array.isArray(purchase.data.coveredDrinkIds) && purchase.data.coveredDrinkIds.includes(data.drinkId));
}

async function validVoucherRedemption(store, data, entryId, user, writes) {
    const voucher = await getAfter(store, `achievementVouchers/${data.rewardVoucherId}`, writes);
    return Boolean(voucher && voucher.data.userId === data.userId && voucher.data.status === "redeemed" &&
        voucher.data.redeemedBy === user.uid && voucher.data.drinkId === data.drinkId && voucher.data.redeemedEntryId === entryId &&
        Number.isInteger(data.checkoutDiscountCents) && data.checkoutDiscountCents > 0);
}

async function validRegistrationVoucherRedemption(store, data, entryId, user, writes) {
    const voucher = await getAfter(store, `registrationVouchers/${data.registrationVoucherId}`, writes);
    return Boolean(voucher && voucher.data.userId === data.userId && voucher.data.status === "redeemed" &&
        voucher.data.redeemedBy === user.uid && voucher.data.redeemedEventId === data.invitationId && voucher.data.redeemedEntryId === entryId &&
        data.recordType === "drinkIssue" && data.issueType === "single" && data.drinkAlcoholFree === true &&
        data.chargedCents === data.drinkPriceCents && data.checkoutDiscountCents === data.drinkPriceCents);
}

async function validVoucherRedemptionUpdate(store, write, before, user, writes, voucherId) {
    const after = write.data;
    const changed = changedKeys(before.data, after);
    const entry = await getAfter(store, `drinkEntries/${after.redeemedEntryId}`, writes);
    return before.data.status === "available" && after.status === "redeemed" &&
        changed.length === 4 && changed.every(key => ["status", "redeemedAt", "redeemedBy", "redeemedEntryId"].includes(key)) &&
        validAchievementVoucher(after) && after.redeemedBy === user.uid && Boolean(entry) &&
        entry.data.rewardVoucherId === voucherId && entry.data.userId === before.data.userId;
}

async function validRegistrationVoucherRedemptionUpdate(store, write, before, user, writes, voucherId) {
    const after = write.data;
    const changed = changedKeys(before.data, after);
    const entry = await getAfter(store, `drinkEntries/${after.redeemedEntryId}`, writes);
    return before.data.status === "available" && after.status === "redeemed" &&
        changed.length === 5 && changed.every(key => ["status", "redeemedAt", "redeemedBy", "redeemedEventId", "redeemedEntryId"].includes(key)) &&
        validRegistrationVoucher(after, voucherId) && after.redeemedBy === user.uid && Boolean(entry) &&
        entry.data.registrationVoucherId === voucherId && entry.data.userId === before.data.userId &&
        entry.data.invitationId === after.redeemedEventId && entry.data.recordType === "drinkIssue" && entry.data.issueType === "single" &&
        entry.data.drinkAlcoholFree === true && entry.data.chargedCents === entry.data.drinkPriceCents && entry.data.checkoutDiscountCents === entry.data.drinkPriceCents;
}

async function validLedgerTransfer(store, before, after, user) {
    const changed = changedKeys(before, after);
    if (!isCashGuestId(before.userId) || changed.some(key => !["userId", "userName"].includes(key)) || !changed.includes("userId")) return false;
    const guest = await store.get(`cashGuests/${before.userId}`);
    const target = await store.get(`users/${after.userId}`);
    return Boolean(guest && guest.data.linkingTo === after.userId && target && typeof target.data.name === "string" && after.userName === target.data.name);
}

function isWorkerMediaUrl(value, purpose) {
    return typeof value === "string" && value.length <= 160 &&
        new RegExp(`^https://huettenportal-image-worker\\.j-s-schulze\\.workers\\.dev/media/${purpose}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`, "i").test(value);
}

function validMediaFields(data, purpose) {
    const hasAny = ["mediaUrl", "mediaName", "mediaType"].some(key => key in data);
    if (!hasAny) return true;
    return isWorkerMediaUrl(data.mediaUrl, purpose) &&
        typeof data.mediaName === "string" && data.mediaName.length > 0 && data.mediaName.length <= 160 &&
        typeof data.mediaType === "string" && data.mediaType.length > 0 && data.mediaType.length <= 120 &&
        /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/.test(data.mediaType);
}

function validChatMessageMedia(data) {
    if (!validMediaFields(data, "chat")) return false;
    if (data.messageType === "voice") {
        return !data.imageUrl && typeof data.voiceDurationSeconds === "number" && Number.isInteger(data.voiceDurationSeconds) &&
            data.voiceDurationSeconds >= 1 && data.voiceDurationSeconds <= 120 &&
            ["audio/webm", "audio/ogg", "audio/mp4"].includes(data.mediaType);
    }
    return !Object.hasOwn(data, "voiceDurationSeconds");
}

function recipientOfInvitation(data, user) {
    const recipients = Array.isArray(data?.recipients) ? data.recipients : [];
    const recipientIds = Array.isArray(data?.recipientIds) ? data.recipientIds : [];
    return recipientIds.includes(user.uid) || recipients.includes(user.uid) ||
        recipients.includes(user.payload?.email || "") || recipients.includes("all");
}

async function adminStatus(store, user, cache) {
    if (cache.has(user.uid)) return cache.get(user.uid).isAdmin;
    const profile = await store.get(`users/${user.uid}`);
    cache.set(user.uid, {
        isAdmin: profile?.data?.role === "admin",
        path: `users/${user.uid}`,
        revision: profile?.revision ?? null
    });
    return profile?.data?.role === "admin";
}

async function cachedDocument(store, path, documents) {
    if (!documents.has(path)) documents.set(path, await store.get(path));
    return documents.get(path);
}

async function invitationReader(store, invitationId, user, admins, documents) {
    if (await adminStatus(store, user, admins)) return true;
    const invitation = await cachedDocument(store, `invitations/${invitationId}`, documents);
    return Boolean(invitation && recipientOfInvitation(invitation.data, user));
}

async function canAccessChatRoom(store, roomId, user, admins = new Map(), documents = new Map()) {
    if (roomId === "global") return true;
    if (roomId.startsWith("tag_")) {
        if (await adminStatus(store, user, admins)) return true;
        const profile = await cachedDocument(store, `users/${user.uid}`, documents);
        return Array.isArray(profile?.data?.tags) && profile.data.tags.includes(roomId.slice(4));
    }
    if (!roomId.startsWith("dm_")) return false;
    if (roomId.startsWith(`dm_${user.uid}_`) || roomId.endsWith(`_${user.uid}`)) return true;
    const email = String(user.payload?.email || "").toLowerCase();
    const normalizedRoomId = roomId.toLowerCase();
    return Boolean(email && (normalizedRoomId.startsWith(`dm_${email}_`) || normalizedRoomId.endsWith(`_${email}`)));
}

export async function canUserAccessChatRoom(store, roomId, user) {
    if (typeof roomId !== "string" || roomId.length > 512 || /[\u0000-\u001f]/.test(roomId) || !user?.uid) return false;
    return canAccessChatRoom(store, roomId, user, new Map(), new Map());
}

export async function canReadPortalDocument(store, path, document, user, admins = new Map(), documents = new Map()) {
    if (!user?.uid) return false;
    const parts = path.split("/");
    const root = parts[0];
    const admin = await adminStatus(store, user, admins);
    if (parts.length === 2) {
        switch (root) {
            case "users":
            case "blogs":
            case "locations":
            case "drinks":
            case "achievements":
            case "userAchievements":
            case "flatRates":
            case "drinkEntries":
            case "calendarEvents":
            case "tags":
            case "templates":
            case "appConfig":
            case "chat_groups":
                return true;
            case "announcements":
                return parts[1] === "current";
            case "supportTickets":
                return admin || document?.data?.ownerUid === user.uid;
            case "cashGuests":
            case "drinkIngredients":
            case "beverageAuditLogs":
            case "amazonShoppingItems":
            case "adminPanelConfig":
                return admin;
            case "invitations":
                return admin || recipientOfInvitation(document?.data, user);
            case "targetedCalendarEvents":
                return admin || (Array.isArray(document?.data?.audienceUserIds) && document.data.audienceUserIds.includes(user.uid));
            case "achievementVouchers":
                return admin || document?.data?.userId === user.uid;
            case "registrationVouchers":
                return admin || parts[1] === user.uid;
            case "hutTasks":
                return admin || (Array.isArray(document?.data?.assignedUserIds) && document.data.assignedUserIds.includes(user.uid));
            case "galleryPhotos":
                return document?.data?.uploadStatus === "ready" || document?.data?.uploadedBy === user.uid || admin;
            default:
                return false;
        }
    }

    if (root === "users" && parts.length === 4 && parts[2] === "chatReads") {
        return parts[1] === user.uid;
    }
    if (root === "supportTickets" && parts.length === 4 && parts[2] === "messages") {
        const ticket = await cachedDocument(store, `supportTickets/${parts[1]}`, documents);
        return Boolean(ticket && (admin || ticket.data?.ownerUid === user.uid));
    }
    if (root === "blogs" && parts.length === 4 && ["comments", "reactions"].includes(parts[2])) {
        return Boolean(await cachedDocument(store, `blogs/${parts[1]}`, documents));
    }
    if (root === "invitations" && parts.length === 4 && parts[2] === "responses") {
        return invitationReader(store, parts[1], user, admins, documents);
    }
    if (root === "hutTasks" && parts.length === 4 && parts[2] === "completions") {
        if (admin) return true;
        if (parts[3] !== user.uid) return false;
        const task = await cachedDocument(store, `hutTasks/${parts[1]}`, documents);
        return Array.isArray(task?.data?.assignedUserIds) && task.data.assignedUserIds.includes(user.uid);
    }
    if (root === "chats" && parts.length >= 4) {
        const roomId = decodeChatRoomPathSegment(parts[1]);
        if (roomId === null || !await canAccessChatRoom(store, roomId, user, admins, documents)) return false;
        const subcollection = parts[2];
        if (subcollection === "messages" && parts.length === 4) return true;
        if (subcollection === "messages" && parts.length === 6 && ["readBy", "reactions"].includes(parts[4])) return true;
        if (subcollection === "readReceipts" && parts.length === 4) return true;
        if (subcollection === "polls" && parts.length === 4) return true;
        if (subcollection === "polls" && parts.length === 6 && parts[4] === "pollVotes") return true;
    }
    return false;
}

function validProfileUpdate(userId, before, after, user, admin) {
    const changed = changedKeys(before, after);
    if (admin) return !changed.includes("onboardingCompleted");
    if (userId !== user.uid || changed.some(key => !USER_UPDATE_FIELDS.has(key))) return false;
    if (changed.includes("name") && (!validString(after.name, 1, 120) || !after.name.trim())) return false;
    if (changed.includes("onboardingCompleted") && !(before?.onboardingCompleted === false && after.onboardingCompleted === true)) return false;
    if (changed.includes("assistantChatContextEnabled") && typeof after.assistantChatContextEnabled !== "boolean") return false;
    if (changed.includes("assistantPortalContextEnabled") && typeof after.assistantPortalContextEnabled !== "boolean") return false;
    if (changed.includes("bottomNavigation") && typeof after.bottomNavigation !== "boolean") return false;
    if (changed.includes("bottomNavigationItems") && (!validBottomNavigationItems(after.bottomNavigationItems) || after.bottomNavigationItems.some(item => ["event-requests", "admin-panel"].includes(item)))) return false;
    if (changed.includes("design") && !DESIGNS.has(after.design)) return false;
    if (changed.includes("logoDesign") && !BRAND_DESIGNS.has(after.logoDesign)) return false;
    if (changed.includes("logoAchievementId") && after.logoAchievementId !== null &&
        (typeof after.logoAchievementId !== "string" || !ACHIEVEMENT_ID_PATTERN.test(after.logoAchievementId))) return false;
    if (changed.includes("photoURL") && !validProfileImageUrl(after.photoURL)) return false;
    if (changed.includes("avatarConfig") && after.avatarConfig !== null && !isValidProfileAvatarConfig(after.avatarConfig)) return false;
    if (changed.includes("socialLinks") && !validSocialLinks(after.socialLinks)) return false;
    if (changed.includes("pushDevices") && !validPushDevices(after.pushDevices)) return false;
    return true;
}

async function userHasAchievementAsset(store, userId, achievementId, type) {
    if (typeof achievementId !== "string" || !ACHIEVEMENT_ID_PATTERN.test(achievementId)) return false;
    const awards = await store.query("userAchievements", {
        filters: [
            { field: "userId", op: "==", value: userId },
            { field: "achievementId", op: "==", value: achievementId }
        ],
        limit: 1
    });
    if (!awards.documents.length) return false;
    const achievement = await store.get(`achievements/${achievementId}`);
    return Boolean(isValidAchievementRewardAsset(achievement?.data?.rewardAsset) && achievement.data.rewardAsset.type === type);
}

export async function authorizePortalWrite(store, user, write, before, writes = [], admins = new Map()) {
    if (!user?.uid || !write?.path) return deny();
    const parts = write.path.split("/");
    const root = parts[0];
    const data = write.type === "delete" ? null : write.data;
    const isDelete = write.type === "delete";
    const isCreate = !before && !isDelete;
    const admin = await adminStatus(store, user, admins);

    if (parts.length === 2 && root === "users") {
        if (isDelete) return admin || deny();
        if (isCreate) return admin && validProfileCreate(data) || deny();
        if (!validProfileUpdate(parts[1], before.data, data, user, admin)) return deny();
        if (!admin) {
            const avatarPartId = data.avatarConfig?.achievementPartId;
            if (avatarPartId && !(await userHasAchievementAsset(store, user.uid, avatarPartId, "avatarPart"))) return deny();
            if (data.logoAchievementId && !(await userHasAchievementAsset(store, user.uid, data.logoAchievementId, "appIcon"))) return deny();
        }
        return true;
    }

    if (root === "users" && parts.length === 4 && parts[2] === "chatReads") {
        return !isDelete && parts[1] === user.uid && hasOnlyKeys(data, new Set(["readAt"])) && isTimestamp(data.readAt) || deny();
    }
    if (root === "supportTickets" && parts.length === 2) {
        if (isDelete) return admin && before?.data?.status === "closed" || deny();
        if (!validSupportTicket(data) || data.ownerUid !== (before?.data?.ownerUid || user.uid) ||
            data.updatedAt !== write.commitTime) return deny();
        if (isCreate) {
            return data.ownerUid === user.uid && data.status === "open" &&
                data.createdAt === write.commitTime || deny();
        }
        if (!before?.data || !sameTimestamp(data.createdAt, before.data.createdAt) ||
            changedKeys(before.data, data).some(key => !["status", "updatedAt"].includes(key))) return deny();
        if (admin) {
            if (data.status === "closed") return true;
            return data.status === "answered" && hasSupportReply(writes, parts[1], user.uid, write.commitTime) || deny();
        }
        return before.data.ownerUid === user.uid && before.data.status !== "closed" && data.status === "open" &&
            hasSupportReply(writes, parts[1], user.uid, write.commitTime) || deny();
    }
    if (root === "supportTickets" && parts.length === 4 && parts[2] === "messages") {
        const ticket = await store.get(`supportTickets/${parts[1]}`);
        if (isDelete) return admin && ticket?.data?.status === "closed" && Boolean(before?.data) || deny();
        const ownsTicket = ticket?.data?.ownerUid === user.uid;
        return isCreate && ticket && ticket.data.status !== "closed" &&
            (admin || ownsTicket) && data.ownerUid === ticket.data.ownerUid && data.authorUid === user.uid &&
            validSupportMessage(data) && data.createdAt === write.commitTime || deny();
    }
    if (parts.length === 2 && root === "cashGuests") {
        if (!admin) return deny();
        if (isDelete) return true;
        if (isCreate) return /^guest_[a-f0-9-]{36}$/.test(parts[1]) && validCashGuest(data) && !Object.hasOwn(data, "linkingTo") && data.createdBy === user.uid || deny();
        const changed = changedKeys(before.data, data);
        if (isCashGuestId(parts[1]) && !Object.hasOwn(before.data, "linkingTo") &&
            changed.length === 1 && changed[0] === "name" && validCashGuest(data)) return true;
        if (!isCashGuestId(parts[1]) || Object.hasOwn(before.data, "linkingTo") ||
            !changed.length || changed.some(key => !["linkingTo", "linkingAt", "linkingBy"].includes(key)) ||
            !data.linkingTo || data.linkingBy !== user.uid || !isTimestamp(data.linkingAt) || !validCashGuest(data)) return deny();
        const target = await store.get(`users/${data.linkingTo}`);
        return Boolean(target) || deny();
    }

    if (root === "blogs" && parts.length === 2) return admin || deny();
    if (root === "blogs" && parts.length === 4 && parts[2] === "comments") {
        const parent = await store.get(`blogs/${parts[1]}`);
        if (!parent) return deny();
        if (isDelete) return admin || before?.data?.userId === user.uid || deny();
        if (isCreate) return data?.userId === user.uid && validString(data.text, 1, 1000) && isTimestamp(data.createdAt) &&
            data.createdAt === write.commitTime && (!Object.hasOwn(data, "updatedAt") || isTimestamp(data.updatedAt)) &&
            hasOnlyKeys(data, new Set(["userId", "text", "createdAt", "updatedAt"])) || deny();
        return before?.data?.userId === user.uid && data?.userId === user.uid && sameTimestamp(data?.createdAt, before.data.createdAt) &&
            data?.updatedAt === write.commitTime && isTimestamp(data?.updatedAt) && validString(data.text, 1, 1000) &&
            changedKeys(before.data, data).every(key => ["text", "updatedAt"].includes(key)) || deny();
    }
    if (root === "blogs" && parts.length === 4 && parts[2] === "reactions") {
        if (isDelete) return parts[3] === user.uid && before?.data?.userId === user.uid || deny();
        const allowed = new Set(["userId", "reaction", "updatedAt"]);
        const valid = parts[3] === user.uid && data?.userId === user.uid && ["like", "love", "laugh", "wow"].includes(data?.reaction) &&
            isTimestamp(data?.updatedAt) && data.updatedAt === write.commitTime && hasOnlyKeys(data, allowed);
        if (isCreate) return Boolean(await store.get(`blogs/${parts[1]}`)) && valid || deny();
        return before?.data?.userId === user.uid && changedKeys(before.data, data).every(key => ["reaction", "updatedAt"].includes(key)) && valid || deny();
    }

    if (parts.length === 2 && root === "locations") return admin || deny();
    if (parts.length === 2 && root === "drinks") return admin && (isDelete || validCatalogItem(data, false)) || deny();
    if (parts.length === 2 && root === "drinkIngredients") return admin && (isDelete || validIngredientDocument(data)) || deny();
    if (parts.length === 2 && root === "achievements") return admin && (isDelete || validAchievement(data)) || deny();
    if (parts.length === 2 && root === "flatRates") return admin && (isDelete || validCatalogItem(data, true)) || deny();
    if (parts.length === 2 && root === "beverageAuditLogs") return admin && isCreate && validBeverageAudit(data, user.uid) || deny();
    if (parts.length === 2 && root === "amazonShoppingItems") return admin && (isDelete || validShoppingItem(data)) || deny();
    if (parts.length === 2 && root === "adminPanelConfig") return admin && !isDelete && parts[1] === "shoppingBudget" && validShoppingBudget(data, user.uid) || deny();
    if (parts.length === 2 && root === "invitations") return admin || deny();
    if (parts.length === 2 && root === "calendarEvents") {
        if (!admin) return deny();
        if (isDelete) return true;
        if (isCreate) return validCalendarEvent(data, user.uid) && data.createdAt === write.commitTime || deny();
        return validCalendarEvent(data, before.data.createdByUid) && data.createdByUid === before.data.createdByUid &&
            sameTimestamp(data.createdAt, before.data.createdAt) || deny();
    }
    if (parts.length === 2 && root === "targetedCalendarEvents") {
        if (!admin) return deny();
        if (isDelete) return true;
        if (isCreate) return validCalendarEvent(data, user.uid, true) && data.createdAt === write.commitTime || deny();
        return validCalendarEvent(data, before.data.createdByUid, true) && data.createdByUid === before.data.createdByUid &&
            sameTimestamp(data.createdAt, before.data.createdAt) || deny();
    }
    if (parts.length === 2 && root === "appConfig" && parts[1] === "hutSocialLinks") {
        if (isDelete) return admin || deny();
        return admin && validHutSocialLinks(data) || deny();
    }
    if (parts.length === 2 && ["tags", "templates", "appConfig", "chat_groups"].includes(root)) return admin || deny();
    if (parts.length === 2 && root === "hutTasks") {
        if (!admin) return deny();
        if (isDelete) return true;
        if (!validHutTask(data)) return deny();
        if (isCreate) return data.createdBy === user.uid || deny();
        const changed = changedKeys(before.data, data);
        return data.createdBy === before.data.createdBy && sameTimestamp(data.createdAt, before.data.createdAt) &&
            changed.every(key => ["title", "description", "dueDate", "assignedUserIds", "updatedAt"].includes(key)) || deny();
    }
    if (parts.length === 2 && root === "userAchievements") return admin && isCreate && validUserAchievement(data) || deny();
    if (parts.length === 2 && root === "achievementVouchers") {
        if (!admin || isDelete) return deny();
        if (isCreate) return validAchievementVoucher(data) && data.status === "available" || deny();
        return await validVoucherRedemptionUpdate(store, write, before, user, writes, parts[1]) || deny();
    }
    if (parts.length === 2 && root === "registrationVouchers") {
        if (isDelete) return deny();
        if (isCreate && parts[1] === user.uid && validRegistrationVoucher(data, user.uid) && data.status === "available") {
            const profileWrite = writes.find(item => item.path === `users/${user.uid}` && item.type !== "delete");
            const profileExists = await store.get(`users/${user.uid}`);
            return !profileExists && profileWrite?.data?.role === "user" || deny();
        }
        return admin && await validRegistrationVoucherRedemptionUpdate(store, write, before, user, writes, parts[1]) || deny();
    }
    if (parts.length === 2 && root === "drinkEntries") {
        if (!admin || isDelete) return deny();
        if (isCreate) return data.recordType === "flatRatePurchase"
            ? await validFlatRatePurchase(store, data, user, writes) || deny()
            : await validDrinkIssue(store, data, parts[1], user, writes) || deny();
        const changed = changedKeys(before?.data, data);
        if (!before?.data?.voidedAt && changed.length === 3 && changed.every(key => ["voidedAt", "voidedBy", "voidedByName"].includes(key))) {
            return isTimestamp(data.voidedAt) && data.voidedBy === user.uid && typeof data.voidedByName === "string" || deny();
        }
        return await validLedgerTransfer(store, before.data, data, user) || deny();
    }
    if (root === "announcements" && parts.length === 2) {
        if (!admin || parts[1] !== "current") return deny();
        if (isDelete) return true;
        if (!validAnnouncement(data)) return deny();
        return isCreate
            ? data.createdAt === write.commitTime && data.updatedAt === write.commitTime || deny()
            : sameTimestamp(data.createdAt, before.data.createdAt) && data.updatedAt === write.commitTime || deny();
    }
    if (root === "hutTasks" && parts.length === 4 && parts[2] === "completions") {
        const canComplete = parts[3] === user.uid && await (async () => {
            const task = await store.get(`hutTasks/${parts[1]}`);
            return Array.isArray(task?.data?.assignedUserIds) && task.data.assignedUserIds.includes(user.uid);
        })();
        if (isDelete) return admin || canComplete || deny();
        return (admin || canComplete) && data?.userId === parts[3] && isTimestamp(data?.completedAt) && hasOnlyKeys(data, new Set(["userId", "completedAt"])) || deny();
    }
    if (root === "invitations" && parts.length === 4 && parts[2] === "responses") {
        if (isDelete) return admin || (parts[3] === user.uid && await invitationReader(store, parts[1], user, admins)) || deny();
        const canRespond = parts[3] === user.uid && await invitationReader(store, parts[1], user, admins);
        return canRespond && validInvitationResponse(data, parts[3]) || deny();
    }
    if (root === "chats" && parts.length >= 4) {
        const storedRoomId = parts[1];
        const roomId = decodeChatRoomPathSegment(storedRoomId);
        if (roomId === null) return deny();
        if (parts[2] === "messages" && parts.length === 4) {
            if (isDelete) return admin || deny();
            return isCreate && await canAccessChatRoom(store, roomId, user, admins) && validChatMessageMedia(data) || deny();
        }
        if (parts[2] === "messages" && parts.length === 6 && parts[4] === "readBy") {
            return !isDelete && await canAccessChatRoom(store, roomId, user, admins) && parts[5] === user.uid &&
                data?.roomId === roomId && isTimestamp(data?.readAt) && hasOnlyKeys(data, new Set(["roomId", "readAt"])) || deny();
        }
        if (parts[2] === "messages" && parts.length === 6 && parts[4] === "reactions") {
            if (isDelete) return await canAccessChatRoom(store, roomId, user, admins) && parts[5] === user.uid || deny();
            return await canAccessChatRoom(store, roomId, user, admins) && parts[5] === user.uid && data?.roomId === roomId &&
                Array.isArray(data.emojis) && data.emojis.length > 0 && data.emojis.length <= 10 && typeof data.userName === "string" &&
                isTimestamp(data.updatedAt) && hasOnlyKeys(data, new Set(["roomId", "emojis", "userName", "updatedAt"])) || deny();
        }
        if (parts[2] === "readReceipts" && parts.length === 4) {
            return !isDelete && await canAccessChatRoom(store, roomId, user, admins) && parts[3] === user.uid && data?.roomId === roomId &&
                isTimestamp(data?.readAt) && (!Object.hasOwn(data, "lastReadMessageId") || typeof data.lastReadMessageId === "string") &&
                (!Object.hasOwn(data, "readerName") || typeof data.readerName === "string") &&
                hasOnlyKeys(data, new Set(["roomId", "readAt", "lastReadMessageId", "readerName"])) || deny();
        }
        if (parts[2] === "polls" && parts.length === 4) {
            if (isDelete) return admin || deny();
            return isCreate && await canAccessChatRoom(store, roomId, user, admins) && validChatPoll(data, user.uid) || deny();
        }
        if (parts[2] === "polls" && parts.length === 6 && parts[4] === "pollVotes") {
            if (isDelete) return admin || (parts[5] === user.uid && await canAccessChatRoom(store, roomId, user, admins)) || deny();
            const poll = await store.get(`chats/${storedRoomId}/polls/${parts[3]}`);
            return parts[5] === user.uid && await canAccessChatRoom(store, roomId, user, admins) &&
                validPollVote(data, roomId, parts[5], poll?.data) || deny();
        }
    }
    if (parts.length === 2 && root === "galleryPhotos") {
        if (isDelete) return admin || before?.data?.uploadedBy === user.uid || deny();
        if (isCreate) {
            const fields = new Set(["caption", "eventName", "uploadedBy", "uploadedByName", "uploadStatus", "createdAt"]);
            return /^[0-9a-f-]{36}$/.test(parts[1]) && hasOnlyKeys(data, fields) && data?.uploadedBy === user.uid &&
                typeof data.uploadedByName === "string" && data.uploadedByName.length <= 120 && typeof data.caption === "string" && data.caption.length <= 300 &&
                typeof data.eventName === "string" && data.eventName.length <= 120 && data.uploadStatus === "pending" && isTimestamp(data.createdAt) || deny();
        }
        const beforeData = before?.data || {};
        const changed = changedKeys(beforeData, data);
        const imageReady = data?.uploadStatus === "ready" && typeof data.imageUrl === "string" &&
            new RegExp(`^https://huettenportal-image-worker\\.j-s-schulze\\.workers\\.dev/photo/album/${parts[1]}\\.(jpg|png|webp|gif|avif)$`, "i").test(data.imageUrl) &&
            changed.every(key => ["imageUrl", "uploadStatus"].includes(key));
        const mediaReady = data?.uploadStatus === "ready" && isWorkerMediaUrl(data.mediaUrl, "album") &&
            data.mediaUrl.endsWith(`/media/album/${parts[1]}`) && changed.every(key => ["mediaUrl", "mediaName", "mediaType", "uploadStatus"].includes(key)) &&
            ["mediaUrl", "mediaName", "mediaType", "uploadStatus"].every(key => changed.includes(key)) &&
            validMediaFields(data, "album");
        return beforeData.uploadedBy === user.uid && beforeData.uploadStatus === "pending" && (imageReady || mediaReady) || deny();
    }
    return deny();
}