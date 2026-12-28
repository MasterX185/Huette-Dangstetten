import { enqueuePendingMutation } from "./offline-data-cache.mjs";
import { enqueueNativeBackgroundRequest } from "./native-app-features.mjs";

export const CALENDAR_EVENTS_WORKER_URL = "https://huettenportal-image-worker.j-s-schulze.workers.dev/calendar-events";

function isRetryableCalendarFailure(error) {
    return globalThis.navigator?.onLine === false || error instanceof TypeError ||
        error?.code === "auth/network-request-failed" || error?.status === 408 ||
        error?.status === 429 || error?.status >= 500;
}

async function postCalendarEventRequest(user, payload) {
    if (!user || typeof user.getIdToken !== "function") throw new Error("Du musst angemeldet sein.");
    if (globalThis.navigator?.onLine === false) throw new TypeError("Offline");
    const response = await fetch(CALENDAR_EVENTS_WORKER_URL, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${await user.getIdToken()}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw Object.assign(new Error(result?.error || "Google-Kalendertermin konnte nicht synchronisiert werden."), {
            status: response.status
        });
    }
    const successField = payload.action === "delete" ? "deleted" : "synced";
    if (result?.[successField] !== true || result.operationId !== payload.requestId || result.status !== "committed" ||
        !Number.isFinite(Date.parse(result.committedAt))) {
        throw Object.assign(new Error(result?.error || "Google Kalender hat die Terminänderung nicht bestätigt."), {
            status: 502
        });
    }
    return result;
}

async function queueCalendarEventRequest(user, payload, error) {
    const queuedPayload = { ...payload, queueType: "calendar" };
    await enqueuePendingMutation(user.uid, queuedPayload);

    let backgroundQueued = false;
    try {
        backgroundQueued = await enqueueNativeBackgroundRequest({
            user,
            auth: user.auth,
            endpoint: CALENDAR_EVENTS_WORKER_URL,
            body: payload
        });
    } catch (nativeError) {
        console.warn("Google-Kalendertermin konnte nicht für die Android-Hintergrundzustellung vorgemerkt werden:", nativeError);
    }

    return {
        queued: true,
        backgroundQueued,
        requestId: payload.requestId,
        reason: error?.message || "Netzwerk nicht verfügbar"
    };
}

export async function syncCalendarEventRequest(user, payload) {
    if (!user?.uid) throw new Error("Du musst angemeldet sein.");
    const request = { ...payload, requestId: payload?.requestId || globalThis.crypto.randomUUID() };
    try {
        return await postCalendarEventRequest(user, request);
    } catch (error) {
        if (isRetryableCalendarFailure(error)) {
            return queueCalendarEventRequest(user, request, error);
        }
        throw error;
    }
}

export async function syncQueuedCalendarEventRequest(user, queuedPayload) {
    if (queuedPayload?.queueType !== "calendar" || !queuedPayload.requestId) {
        throw new TypeError("Der vorgemerkte Kalenderauftrag ist ungültig.");
    }
    const { queueType: _queueType, ...payload } = queuedPayload;
    return postCalendarEventRequest(user, payload);
}