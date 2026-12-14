export const NOTIFICATION_TYPES = Object.freeze([
    "blog",
    "chat",
    "invitations",
    "calendarEvents",
    "taskAssignments",
    "eventSummary",
    "achievementAwards",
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
    chat: "Benachrichtigung",
    test: "Test"
});

export function shouldSendEmailNotification(user, type) {
    if (type === "invitations") return true;
    if (type === "test") return false;
    const preferences = user?.notificationPreferences || {};
    return preferences[type] !== false && preferences.emailEnabled !== false;
}

export function notificationEmailCategory(type) {
    return EMAIL_CATEGORY_BY_TYPE[type] || "Benachrichtigung";
}