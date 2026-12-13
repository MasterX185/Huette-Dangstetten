function aiText(value, maxLength) {
    return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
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