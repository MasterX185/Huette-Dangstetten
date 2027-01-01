const EMAIL_PATTERN = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;
const MEMBER_EMAIL_REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateNewsletterPayload(payload) {
    const title = typeof payload?.title === "string" ? payload.title.trim().replace(/[\r\n]+/g, " ") : "";
    const body = typeof payload?.body === "string" ? payload.body.trim() : "";
    if (!title || title.length > 120) throw new Error("Der Betreff muss zwischen 1 und 120 Zeichen lang sein.");
    if (!body || body.length > 4500) throw new Error("Der Newsletter-Text muss zwischen 1 und 4500 Zeichen lang sein.");
    return { title, body };
}

export function validateNewsletterRecipientUids(recipientUids) {
    if (!Array.isArray(recipientUids) || recipientUids.length === 0 || recipientUids.length > 5000 ||
        recipientUids.some(uid => typeof uid !== "string" || !uid.trim() || uid.length > 128 || uid.includes("/"))) {
        throw Object.assign(new Error("Wähle mindestens eine gültige Newsletter-Empfängerin oder einen Empfänger aus."), { statusCode: 400 });
    }
    return [...new Set(recipientUids.map(uid => uid.trim()))];
}

export function validateMemberEmailPayload(payload) {
    const recipientUid = typeof payload?.recipientUid === "string" ? payload.recipientUid.trim() : "";
    const title = typeof payload?.title === "string" ? payload.title.trim().replace(/[\r\n]+/g, " ") : "";
    const body = typeof payload?.body === "string" ? payload.body.trim() : "";
    const requestId = typeof payload?.requestId === "string" ? payload.requestId.trim() : "";

    if (!/^[A-Za-z0-9_-]{1,128}$/.test(recipientUid)) {
        throw Object.assign(new Error("Wähle ein gültiges Mitglied aus."), { statusCode: 400 });
    }
    if (!title || title.length > 120) {
        throw Object.assign(new Error("Der Betreff muss zwischen 1 und 120 Zeichen lang sein."), { statusCode: 400 });
    }
    if (!body || body.length > 4500) {
        throw Object.assign(new Error("Der E-Mail-Text muss zwischen 1 und 4500 Zeichen lang sein."), { statusCode: 400 });
    }
    if (!MEMBER_EMAIL_REQUEST_ID_PATTERN.test(requestId)) {
        throw Object.assign(new Error("Die Versand-ID ist ungültig."), { statusCode: 400 });
    }
    return { recipientUid, title, body, requestId };
}

export function selectNewsletterRecipients(users, selectedRecipientUids = null) {
    const selected = selectedRecipientUids ? new Set(selectedRecipientUids) : null;
    const recipientsByEmail = new Map();
    for (const user of users) {
        if (selected && !selected.has(user?.id)) continue;
        const preferences = user?.notificationPreferences || {};
        const email = typeof user?.email === "string" ? user.email.trim() : "";
        if (preferences.newsletter !== true || preferences.emailEnabled === false || !EMAIL_PATTERN.test(email)) continue;
        const key = email.toLowerCase();
        if (!recipientsByEmail.has(key)) {
            recipientsByEmail.set(key, {
                email,
                name: typeof user.name === "string" ? user.name.trim().slice(0, 120) : ""
            });
        }
    }
    return [...recipientsByEmail.values()];
}