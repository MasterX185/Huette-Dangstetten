export async function sendRegistrationRequest({
    user,
    workerBaseUrl,
    method = "POST",
    payload,
    fetchImpl = globalThis.fetch
}) {
    if (!user || typeof user.getIdToken !== "function") throw new Error("Bitte melde dich erneut an, um die Registrierungsanfrage zu senden.");
    if (typeof workerBaseUrl !== "string" || !/^https:\/\//.test(workerBaseUrl)) throw new Error("Registrierungsdienst ist nicht verfügbar.");
    const token = await user.getIdToken();
    const response = await fetchImpl(`${workerBaseUrl.replace(/\/$/, "")}/registration-requests`, {
        method,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(payload ? { "Content-Type": "application/json" } : {})
        },
        ...(payload ? { body: JSON.stringify(payload) } : {})
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw Object.assign(new Error(result.error || "Registrierungsanfrage konnte nicht verarbeitet werden."), {
            status: response.status,
            code: "registration-request/failed"
        });
    }
    return result;
}