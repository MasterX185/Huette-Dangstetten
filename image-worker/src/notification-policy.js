export const NOTIFICATION_TYPES = Object.freeze([
    "blog",
    "chat",
    "calls",
    "invitations",
    "calendarEvents",
    "taskAssignments",
    "eventSummary",
    "achievementAwards",
    "supportTickets",
    "test"
]);

export const ADMIN_NOTIFICATION_TYPES = Object.freeze([
    "blog",
    "invitations",
    "calendarEvents",
    "taskAssignments",
    "eventSummary",
    "achievementAwards"
]);

const EMAIL_CATEGORY_BY_TYPE = Object.freeze({
    blog: "Blogpost",
    invitations: "Einladung",
    calendarEvents: "Benachrichtigung",
    taskAssignments: "Benachrichtigung",
    eventSummary: "Benachrichtigung",
    achievementAwards: "Auszeichnung",
    eventRequests: "Event-Anfrage",
    supportTickets: "Support-Anfrage",
    chat: "Benachrichtigung",
    test: "Test"
});

export function shouldSendEmailNotification(user, type) {
    if (type === "test" || type === "calls") return false;
    const preferences = user?.notificationPreferences || {};
    return preferences[type] !== false && preferences.emailEnabled !== false;
}

export function getPushTokensForDelivery(user) {
    const devices = user?.pushDevices && typeof user.pushDevices === "object" && !Array.isArray(user.pushDevices)
        ? Object.values(user.pushDevices)
        : [];
    const managedTokens = new Set(devices
        .map(device => device?.token)
        .filter(token => typeof token === "string" && token));
    const registeredDeviceTokens = devices
        .filter(device => device?.enabled === true && device?.permissionState === "granted" && device?.registered === true)
        .map(device => device.token)
        .filter(token => typeof token === "string" && token);
    const legacyTokens = Array.isArray(user?.pushTokens)
        ? user.pushTokens.filter(token => typeof token === "string" && token && !managedTokens.has(token))
        : [];
    return [...new Set([...registeredDeviceTokens, ...legacyTokens])];
}

export function notificationEmailCategory(type) {
    return EMAIL_CATEGORY_BY_TYPE[type] || "Benachrichtigung";
}