const NOTIFICATION_WORKER_URL = "https://huettenportal-image-worker.j-s-schulze.workers.dev/notify";

export async function dispatchNotifications(user, type, recipientUids, title, body, data = {}) {
    if (!user || !recipientUids?.length) return null;
    const token = await user.getIdToken();
    const response = await fetch(NOTIFICATION_WORKER_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, recipientUids, title, body, data })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result?.error || 'Benachrichtigung konnte nicht verschickt werden.');
    return result;
}
