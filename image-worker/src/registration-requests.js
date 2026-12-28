const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const EMAIL_PATTERN = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;

function error(status, message) {
    return { status, body: { error: message } };
}

async function commitWrites(store, expectedDocuments, collectionPaths, writes) {
    const expectedCollections = await Promise.all([...new Set(collectionPaths)].map(async path => ({
        path,
        revision: await store.getCollectionRevision(path)
    })));
    return store.applyWrites(expectedDocuments, expectedCollections, writes);
}

export async function handleRegistrationRequests(request, env, authenticatedUser, {
    getStore,
    sendDecisionEmail,
    verifyFirebaseAccount = async () => true
}) {
    const uid = authenticatedUser?.payload?.sub;
    if (!UID_PATTERN.test(uid || "")) return error(401, "Authentifizierung fehlgeschlagen.");
    const store = getStore(env);

    if (request.method === "GET") {
        const admin = await store.get(`users/${uid}`);
        if (admin?.data?.role !== "admin") return error(403, "Nur Administratoren dürfen Registrierungsanfragen sehen.");
        const [pending, failedEmail, pendingEmail] = await Promise.all([
            store.query("registrationRequests", {
                filters: [{ field: "status", op: "==", value: "pending" }],
                orderBy: [{ field: "submittedAt", direction: "desc" }],
                limit: 200
            }),
            store.query("registrationRequests", {
                filters: [{ field: "notificationEmailStatus", op: "==", value: "failed" }],
                orderBy: [{ field: "submittedAt", direction: "desc" }],
                limit: 200
            }),
            store.query("registrationRequests", {
                filters: [{ field: "notificationEmailStatus", op: "==", value: "pending" }],
                orderBy: [{ field: "submittedAt", direction: "desc" }],
                limit: 200
            })
        ]);
        const documents = [...pending.documents, ...failedEmail.documents, ...pendingEmail.documents]
            .filter((document, index, list) => list.findIndex(candidate => candidate.id === document.id) === index);
        return {
            status: 200,
            body: {
                requests: documents
                    .map(document => ({
                        id: document.id,
                        name: document.data.name,
                        email: document.data.email,
                        emailVerified: document.data.emailVerified === true,
                        status: document.data.status,
                        submittedAt: document.data.submittedAt,
                        decidedAt: document.data.decidedAt || null,
                        notificationEmailStatus: document.data.notificationEmailStatus || "not_sent",
                        notificationEmailError: document.data.notificationEmailError || ""
                    }))
                    .sort((left, right) => String(right.submittedAt || "").localeCompare(String(left.submittedAt || "")))
            }
        };
    }

    if (request.method !== "POST") return error(405, "Methode nicht erlaubt.");
    let payload;
    try { payload = await request.json(); } catch { return error(400, "Ungültige JSON-Anfrage."); }

    if (payload?.action === "submit") {
        const email = String(authenticatedUser.payload.email || "").trim().toLowerCase();
        const name = typeof payload.name === "string" ? payload.name.trim().replace(/\s+/g, " ") : "";
        if (!EMAIL_PATTERN.test(email) || name.length < 1 || name.length > 120 || /[\u0000-\u001f]/.test(name)) {
            return error(400, "Bitte gib einen gültigen Namen und ein gültiges Firebase-E-Mail-Konto an.");
        }
        const profile = await store.get(`users/${uid}`);
        if (profile) return { status: 200, body: { status: "approved" } };

        const ownerPath = `registrationRequestOwners/${uid}`;
        const owner = await store.get(ownerPath);
        if (owner?.data?.requestId) {
            const existing = await store.get(`registrationRequests/${owner.data.requestId}`);
            if (existing?.data?.status === "pending") return { status: 200, body: { status: "pending" } };
            if (existing?.data?.status === "approved") return { status: 200, body: { status: "approved" } };
            return { status: 409, body: { error: "Für dieses Konto wurde bereits eine Ablehnung erfasst. Bitte wende dich an das Hütten-Team." } };
        }

        const requestId = crypto.randomUUID();
        const path = `registrationRequests/${requestId}`;
        const now = new Date().toISOString();
        const data = {
            uid,
            name,
            email,
            emailVerified: authenticatedUser.payload.email_verified === true,
            status: "pending",
            submittedAt: now,
            notificationEmailStatus: "not_sent"
        };
        const committed = await commitWrites(store, [
            { path, revision: null },
            { path: ownerPath, revision: null }
        ], ["registrationRequests", "registrationRequestOwners"], [
            { type: "set", path, data },
            { type: "set", path: ownerPath, data: { requestId, createdAt: now } }
        ]);
        if (!committed) {
            const latestOwner = await store.get(ownerPath);
            const latest = latestOwner?.data?.requestId
                ? await store.get(`registrationRequests/${latestOwner.data.requestId}`)
                : null;
            return latest?.data?.status === "pending"
                ? { status: 200, body: { status: "pending" } }
                : error(409, "Die Registrierungsanfrage konnte nicht gespeichert werden. Bitte versuche es erneut.");
        }
        return { status: 201, body: { status: "pending" } };
    }

    const admin = await store.get(`users/${uid}`);
    if (admin?.data?.role !== "admin") return error(403, "Nur Administratoren dürfen Registrierungsanfragen entscheiden.");
    const requestId = typeof payload.requestId === "string" ? payload.requestId : "";
    const decision = payload.action;
    if (!UID_PATTERN.test(requestId) || !["approve", "reject", "retryEmail"].includes(decision)) {
        return error(400, "Ungültige Registrierungsentscheidung.");
    }

    const path = `registrationRequests/${requestId}`;
    const registration = await store.get(path);
    if (decision === "retryEmail") {
        if (!registration || !["approved", "rejected"].includes(registration.data?.status)) {
            return error(409, "Für diese Registrierungsanfrage gibt es keine E-Mail-Entscheidung zum Wiederholen.");
        }
        if (registration.data.notificationEmailStatus === "queued") {
            return { status: 200, body: { status: registration.data.status, emailQueued: true, duplicate: true } };
        }
        let emailQueued = false;
        let emailError = "";
        try {
            emailQueued = await sendDecisionEmail({
                email: registration.data.email,
                name: registration.data.name,
                decision: registration.data.status,
                requestId
            });
            if (!emailQueued) emailError = "Der E-Mail-Auftrag wurde nicht in die Versandwarteschlange eingereiht.";
        } catch (sendError) {
            emailError = String(sendError?.message || "E-Mail konnte nicht eingereiht werden.").slice(0, 300);
        }
        await store.put(path, {
            ...registration.data,
            notificationEmailStatus: emailQueued ? "queued" : "failed",
            notificationEmailError: emailQueued ? "" : emailError,
            notificationEmailRetriedAt: new Date().toISOString()
        });
        return { status: 200, body: { status: registration.data.status, emailQueued, ...(emailError ? { emailError } : {}) } };
    }
    if (!registration || registration.data?.status !== "pending") {
        return error(409, "Diese Registrierungsanfrage ist nicht mehr offen.");
    }
    const targetUid = registration.data.uid;
    if (!UID_PATTERN.test(targetUid || "") || !EMAIL_PATTERN.test(registration.data.email || "")) {
        return error(409, "Die gespeicherte Registrierungsanfrage ist ungültig.");
    }

    const now = new Date().toISOString();
    const status = decision === "approve" ? "approved" : "rejected";
    const profilePath = `users/${targetUid}`;
    const profile = decision === "approve" ? await store.get(profilePath) : null;
    if (profile) return error(409, "Für dieses Konto existiert bereits ein Portalprofil.");
    if (decision === "approve" && !(await verifyFirebaseAccount(targetUid, env))) {
        return error(409, "Das zugehörige Firebase-Konto ist nicht mehr aktiv. Es wurde kein Portalprofil angelegt.");
    }
    const updatedRequest = {
        ...registration.data,
        status,
        decidedAt: now,
        decidedBy: uid,
        notificationEmailStatus: "pending"
    };
    const expectedDocuments = [
        { path, revision: registration.revision },
        { path: `users/${uid}`, revision: admin.revision }
    ];
    const collectionPaths = ["registrationRequests"];
    const writes = [{ type: "update", path, data: updatedRequest }];
    if (decision === "approve") {
        expectedDocuments.push({ path: profilePath, revision: null });
        collectionPaths.push("users");
        writes.push({
            type: "set",
            path: profilePath,
            data: {
                name: registration.data.name,
                email: registration.data.email,
                role: "user",
                tags: []
            }
        });
    }
    if (!(await commitWrites(store, expectedDocuments, collectionPaths, writes))) {
        return error(409, "Die Registrierungsanfrage hat sich geändert. Bitte aktualisiere die Liste.");
    }

    let emailQueued = false;
    let emailError = "";
    try {
        emailQueued = await sendDecisionEmail({
            email: registration.data.email,
            name: registration.data.name,
            decision: status,
            requestId
        });
        if (!emailQueued) emailError = "Der E-Mail-Auftrag wurde nicht in die Versandwarteschlange eingereiht.";
    } catch (sendError) {
        emailError = String(sendError?.message || "E-Mail konnte nicht eingereiht werden.").slice(0, 300);
    }

    await store.put(path, {
        ...updatedRequest,
        notificationEmailStatus: emailQueued ? "queued" : "failed",
        notificationEmailError: emailQueued ? "" : emailError
    });
    return {
        status: 200,
        body: { status, emailQueued, ...(emailError ? { emailError } : {}) }
    };
}