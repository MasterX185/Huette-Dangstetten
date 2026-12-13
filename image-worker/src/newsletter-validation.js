const EMAIL_PATTERN = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;

export function validateNewsletterPayload(payload) {
    const title = typeof payload?.title === "string" ? payload.title.trim().replace(/[\r\n]+/g, " ") : "";
    const body = typeof payload?.body === "string" ? payload.body.trim() : "";
    if (!title || title.length > 120) throw new Error("Der Betreff muss zwischen 1 und 120 Zeichen lang sein.");
    if (!body || body.length > 4500) throw new Error("Der Newsletter-Text muss zwischen 1 und 4500 Zeichen lang sein.");
    return { title, body };
}

export function selectNewsletterRecipients(users) {
    const recipientsByEmail = new Map();
    for (const user of users) {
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