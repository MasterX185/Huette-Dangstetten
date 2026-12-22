import { canReadPortalDocument } from "./portal-policy.js";

const AI_CONTEXT_COLLECTIONS = Object.freeze([
    "users", "blogs", "locations", "drinks", "achievements", "userAchievements", "flatRates",
    "drinkEntries", "calendarEvents", "tags", "templates", "appConfig", "chat_groups",
    "announcements", "cashGuests", "drinkIngredients", "beverageAuditLogs", "amazonShoppingItems",
    "adminPanelConfig", "targetedCalendarEvents", "achievementVouchers", "registrationVouchers",
    "hutTasks", "galleryPhotos"
]);
const ADMIN_ONLY_COLLECTIONS = new Set([
    "cashGuests", "drinkIngredients", "beverageAuditLogs", "amazonShoppingItems", "adminPanelConfig"
]);
const PUBLIC_USER_FIELDS = new Set(["name", "displayName", "role", "tags"]);
const PRIVATE_FIELD_PATTERN = /(?:email|phone|password|token|secret|hash|api.?key|access.?key|credential|authorization|cookie|session|oauth|totp|mfa|calendarfeed|recipient|audienceuserids|assigneduserids|userid|\buid\b|\burl\b|media|photo|image|createdby|updatedby|uploadedby|redeemedby|linkingto)/i;
const SEARCH_STOP_WORDS = new Set([
    "aber", "also", "am", "an", "auch", "auf", "aus", "bei", "bin", "bis", "das", "dass", "dem", "den",
    "der", "des", "die", "doch", "du", "ein", "eine", "einem", "einen", "einer", "eines", "er", "es", "euer",
    "für", "hat", "hier", "ich", "im", "in", "ist", "ja", "kann", "mit", "nach", "nicht", "oder", "seid",
    "sein", "sind", "sie", "soll", "und", "uns", "unter", "von", "vor", "war", "was", "wie", "wir", "wo", "zu",
    "zum", "zur"
]);
const MAX_COLLECTION_DOCUMENTS = 5000;
const MAX_CONTEXT_DOCUMENTS = 40;
const MAX_CONTEXT_CHARS = 28000;

function normalizedText(value) {
    return String(value || "").toLocaleLowerCase("de")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/ß/g, "ss");
}

function queryTokens(message) {
    return [...new Set(normalizedText(message).match(/[a-z0-9]{3,}/g) || [])]
        .filter(token => !SEARCH_STOP_WORDS.has(token))
        .slice(0, 20);
}

function sanitizeString(value) {
    return value.slice(0, 1600)
        .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[E-Mail ausgeblendet]")
        .replace(/(?<![A-Z0-9])(?:\+49|0049|0)\s*(?:\(?\d{2,5}\)?[\s./-]*)\d{3,8}(?![A-Z0-9])/gi, "[Telefonnummer ausgeblendet]")
        .replace(/https?:\/\/\S+/gi, "[Link ausgeblendet]");
}

function sanitizeValue(value, key = "", depth = 0) {
    if (PRIVATE_FIELD_PATTERN.test(key) || depth > 5) return undefined;
    if (typeof value === "string") return sanitizeString(value);
    if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
    if (Array.isArray(value)) {
        return value.slice(0, 30)
            .map(item => sanitizeValue(item, key, depth + 1))
            .filter(item => item !== undefined);
    }
    if (!value || typeof value !== "object") return undefined;
    return Object.fromEntries(Object.entries(value)
        .filter(([field]) => !PRIVATE_FIELD_PATTERN.test(field))
        .map(([field, item]) => [field, sanitizeValue(item, field, depth + 1)])
        .filter(([, item]) => item !== undefined));
}

function sanitizeDocument(document) {
    const pathParts = document.collectionPath.split("/");
    const collection = pathParts.length === 1 ? document.collectionPath : `${pathParts[0]}/…/${pathParts.at(-1)}`;
    if (document.collectionPath === "users") {
        const publicData = Object.fromEntries(Object.entries(document.data || {})
            .filter(([field]) => PUBLIC_USER_FIELDS.has(field))
            .map(([field, value]) => [field, sanitizeValue(value, field)])
            .filter(([, value]) => value !== undefined));
        return { collection, data: publicData };
    }
    const data = sanitizeValue(document.data);
    return data && Object.keys(data).length ? { collection, data } : null;
}

function relevanceScore(document, tokens) {
    const content = normalizedText(JSON.stringify(document.data));
    return tokens.reduce((score, token) => score + (content.includes(token) ? Math.min(4, content.split(token).length - 1) : 0), 0);
}

export async function collectAiDatabaseContext({
    store,
    user,
    profile,
    message,
    includeInvitations = false
}) {
    if (!store || !user?.uid) return [];
    const tokens = queryTokens(message);
    if (!tokens.length) return [];

    const collectionNames = [
        ...AI_CONTEXT_COLLECTIONS.filter(collection =>
            (!ADMIN_ONLY_COLLECTIONS.has(collection) || profile?.role === "admin")
        ),
        ...(includeInvitations ? ["invitations"] : [])
    ];
    const documentsByCollection = await Promise.all(collectionNames.map(async collectionPath => ({
        documents: await store.list(collectionPath, MAX_COLLECTION_DOCUMENTS)
    })));
    const nestedCollectionPaths = [
        ["blogs", "comments"],
        ["blogs", "reactions"],
        ["hutTasks", "completions"],
        ...(includeInvitations ? [["invitations", "responses"]] : [])
    ];
    const nestedDocuments = typeof store.listSubcollectionDocuments === "function"
        ? (await Promise.all(nestedCollectionPaths.map(([root, child]) =>
            store.listSubcollectionDocuments(root, child, MAX_COLLECTION_DOCUMENTS)
        ))).flat()
        : [];
    const adminCache = new Map([[user.uid, { isAdmin: profile?.role === "admin" }]]);
    const candidates = [];
    const rootDocuments = documentsByCollection.flatMap(collection => collection.documents);
    const documents = [...rootDocuments, ...nestedDocuments];
    const documentCache = new Map(rootDocuments.map(document => [document.path, document]));
    for (const document of documents) {
        if (!await canReadPortalDocument(store, document.path, document, user, adminCache, documentCache)) continue;
        const sanitized = sanitizeDocument(document);
        if (!sanitized) continue;
        const score = relevanceScore(sanitized, tokens);
        if (score > 0) candidates.push({ score, document: sanitized });
    }

    candidates.sort((first, second) => second.score - first.score || first.document.collection.localeCompare(second.document.collection));
    const context = [];
    let contextLength = 2;
    for (const candidate of candidates.slice(0, MAX_CONTEXT_DOCUMENTS)) {
        const serialized = JSON.stringify(candidate.document);
        if (contextLength + serialized.length + 1 > MAX_CONTEXT_CHARS) continue;
        context.push(candidate.document);
        contextLength += serialized.length + 1;
    }
    return context;
}