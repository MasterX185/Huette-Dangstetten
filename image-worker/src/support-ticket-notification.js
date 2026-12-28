function invalidTicketNotification(message, statusCode) {
    return Object.assign(new Error(message), { statusCode });
}

export async function resolveSupportTicketNotificationRecipients({ store, actorUid, actorIsAdmin, data, requestId }) {
    const ticketId = data?.ticketId;
    const eventType = data?.eventType;
    if (typeof ticketId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(ticketId) ||
        !["opened", "reply"].includes(eventType) || typeof requestId !== "string" || !requestId) {
        throw invalidTicketNotification("Ungültige Support-Ticket-Benachrichtigung.", 400);
    }

    const ticket = await store.get(`supportTickets/${ticketId}`);
    if (!ticket) throw invalidTicketNotification("Support-Ticket wird noch gespeichert; Zustellung wird wiederholt.", 503);
    const ownerUid = ticket.data?.ownerUid;
    if (typeof ownerUid !== "string" || !ownerUid) {
        throw invalidTicketNotification("Support-Ticket hat keinen gültigen Besitzer.", 409);
    }

    if (eventType === "opened") {
        if (actorUid !== ownerUid || ticket.data?.notificationRequestId !== requestId) {
            throw invalidTicketNotification("Du darfst dieses Support-Ticket nicht melden.", 403);
        }
        return adminRecipients(store, actorUid);
    }

    const messageId = data?.messageId;
    if (typeof messageId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(messageId)) {
        throw invalidTicketNotification("Ungültige Support-Nachrichtenreferenz.", 400);
    }
    const message = await store.get(`supportTickets/${ticketId}/messages/${messageId}`);
    if (!message) throw invalidTicketNotification("Support-Nachricht wird noch gespeichert; Zustellung wird wiederholt.", 503);
    if (message.data?.authorUid !== actorUid || message.data?.notificationRequestId !== requestId) {
        throw invalidTicketNotification("Du darfst diese Support-Nachricht nicht melden.", 403);
    }

    if (actorIsAdmin) return [ownerUid];
    if (actorUid !== ownerUid) throw invalidTicketNotification("Du darfst dieses Support-Ticket nicht melden.", 403);
    return adminRecipients(store, actorUid);
}

async function adminRecipients(store, actorUid) {
    const result = await store.query("users", {
        filters: [{ field: "role", op: "==", value: "admin" }],
        limit: 100
    });
    return result.documents.map(document => document.id).filter(uid => uid && uid !== actorUid);
}