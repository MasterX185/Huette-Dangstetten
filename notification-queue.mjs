import { enqueuePendingMutation } from "./offline-data-cache.mjs";
import {
    enqueueNativeBackgroundRequest
} from "./native-app-features.mjs";

const NOTIFICATION_WORKER_URL = "https://huettenportal-image-worker.j-s-schulze.workers.dev/notify";

function isRetryableNotificationFailure(error) {
    return globalThis.navigator?.onLine === false || error instanceof TypeError ||
        error?.code === "auth/network-request-failed" || error?.status === 408 ||
        error?.status === 429 || error?.status >= 500;
}

async function postNotification(user, payload) {
    if (globalThis.navigator?.onLine === false) throw new TypeError("Offline");
    const token = await user.getIdToken();
    const response = await fetch(NOTIFICATION_WORKER_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw Object.assign(new Error(result?.error || "Benachrichtigung konnte nicht verschickt werden."), {
            status: response.status
        });
    }
    if (result?.committed !== true || result.operationId !== payload.requestId ||
        !["committed", "duplicate"].includes(result.status) || !Number.isFinite(Date.parse(result.committedAt))) {
        throw Object.assign(new Error("Der Server hat die Benachrichtigungszustellung nicht bestätigt."), { status: 502 });
    }
    return result;
}

async function queueNotification(user, payload, error, { dependsOnRequestId = null } = {}) {
    const queuedPayload = {
        action: "notify",
        requestId: payload.requestId,
        notification: payload,
        ...(dependsOnRequestId ? { dependsOnRequestId } : {})
    };
    await enqueuePendingMutation(user.uid, { requestId: payload.requestId, ...queuedPayload });

    if (!dependsOnRequestId) {
        try {
            await enqueueNativeBackgroundRequest({
                user,
                auth: user.auth,
                endpoint: NOTIFICATION_WORKER_URL,
                body: payload
            });
        } catch (nativeError) {
            console.warn("Native Benachrichtigung konnte nicht für die Hintergrundzustellung vorgemerkt werden:", nativeError);
        }
    }

    return { queued: true, requestId: payload.requestId, offline: true, reason: error?.message || "Netzwerk nicht verfügbar" };
}

export async function dispatchNotifications(user, type, recipientUids, title, body, data = {}, requestId = null, options = {}) {
    if (!user || (!recipientUids?.length && type !== "supportTickets")) return null;
    const payload = {
        type,
        recipientUids,
        title,
        body,
        data,
        requestId: requestId || globalThis.crypto.randomUUID()
    };

    try {
        return await postNotification(user, payload);
    } catch (error) {
        if (type !== "test" && type !== "calls" && isRetryableNotificationFailure(error)) {
            return queueNotification(user, payload, error, options);
        }
        throw error;
    }
}

export async function syncQueuedNotification(user, queuedMutation) {
    if (!queuedMutation?.notification || !queuedMutation.requestId) {
        throw new TypeError("Der vorgemerkte Benachrichtigungsauftrag ist ungültig.");
    }
    return postNotification(user, {
        ...queuedMutation.notification,
        requestId: queuedMutation.requestId
    });
}