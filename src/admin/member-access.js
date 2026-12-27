import { sendRegistrationRequest } from "../core/registration-requests.js";

export function createMemberAccessService({ getProfile, getCurrentUser, workerBaseUrl, fetchImpl }) {
    async function requestAdmin(payload, method = "POST") {
        if (getProfile()?.role !== "admin") throw new Error("Nur Administratoren dürfen Registrierungen verwalten.");
        return sendRegistrationRequest({
            user: getCurrentUser?.(),
            workerBaseUrl,
            method,
            payload,
            ...(fetchImpl ? { fetchImpl } : {})
        });
    }

    async function listRegistrationRequests() {
        const result = await requestAdmin(undefined, "GET");
        return Array.isArray(result.requests) ? result.requests : [];
    }

    async function decideRegistrationRequest(requestId, action) {
        if (!new Set(["approve", "reject", "retryEmail"]).has(action)) throw new Error("Ungültige Registrierungsaktion.");
        if (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(requestId)) throw new Error("Ungültige Anfrage-Referenz.");
        return requestAdmin({ action, requestId });
    }

    return { listRegistrationRequests, decideRegistrationRequest };
}