const DAY_IN_MS = 24 * 60 * 60 * 1000;

export function isInvitationRecipient(invitation, user) {
    if (!invitation || !user?.uid) return false;
    const uid = String(user.uid).trim().toLowerCase();
    const email = String(user.email || '').trim().toLowerCase();
    const recipientIds = Array.isArray(invitation.recipientIds) ? invitation.recipientIds : [];
    if (recipientIds.some(id => String(id).trim().toLowerCase() === uid)) return true;

    const recipients = Array.isArray(invitation.recipients) ? invitation.recipients : [];
    return recipients.some(recipient => {
        const normalized = String(recipient || '').trim().toLowerCase();
        return normalized === 'all' || normalized === uid || (email && normalized === email);
    });
}

function getInvitationDate(value) {
    if (value instanceof Date) return value;
    if (value?.toDate) return value.toDate();
    const parsedDate = new Date(value);
    return Number.isNaN(parsedDate.getTime()) ? null : parsedDate;
}

function isUpcomingInvitationDate(invitation, date, now) {
    const hasTime = /\d{1,2}:\d{2}/.test(String(invitation.datetime || ''));
    if (hasTime) return date.getTime() >= now.getTime();

    const eventDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return eventDay.getTime() >= today.getTime();
}

export function findNextInvitedFestival(entries, user, now = new Date()) {
    if (!user?.uid || !Array.isArray(entries)) return null;

    return entries
        .filter(entry => {
            const invitation = entry?.invitation;
            if (!invitation || invitation.endedAt || entry.response?.status === 'no') return false;
            const title = [invitation.subject, invitation.title, invitation.eventName, invitation.name]
                .find(value => typeof value === 'string' && value.trim());
            if (!/hüttenfest/i.test(title || '')) return false;
            return isInvitationRecipient(invitation, user) || Boolean(entry.response?.status && entry.response.status !== 'no');
        })
        .map(entry => ({ ...entry, date: getInvitationDate(entry.date ?? entry.invitation.datetime) }))
        .filter(entry => entry.date && !Number.isNaN(entry.date.getTime()) && isUpcomingInvitationDate(entry.invitation, entry.date, now))
        .sort((first, second) => first.date.getTime() - second.date.getTime())[0] || null;
}

export function formatFestivalCountdown(event, now = new Date()) {
    if (!event?.date) return '';
    const hasTime = /\d{1,2}:\d{2}/.test(String(event.invitation?.datetime || ''));

    if (!hasTime) {
        const eventDay = new Date(event.date.getFullYear(), event.date.getMonth(), event.date.getDate());
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const days = Math.max(0, Math.round((eventDay.getTime() - today.getTime()) / DAY_IN_MS));
        if (days === 0) return 'Heute · ganztägig';
        return `Noch ${days} ${days === 1 ? 'Tag' : 'Tage'} · ganztägig`;
    }

    const remainingSeconds = Math.max(0, Math.floor((event.date.getTime() - now.getTime()) / 1000));
    if (remainingSeconds === 0) return 'Das Hüttenfest beginnt jetzt';
    const days = Math.floor(remainingSeconds / 86400);
    const hours = Math.floor((remainingSeconds % 86400) / 3600);
    const minutes = Math.floor((remainingSeconds % 3600) / 60);
    const seconds = remainingSeconds % 60;
    const dayLabel = days ? `${days} ${days === 1 ? 'Tag' : 'Tage'} · ` : '';
    return `Noch ${dayLabel}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}