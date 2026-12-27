import {
    addDoc,
    collection,
    deleteDoc,
    doc,
    getDocs,
    limit,
    orderBy,
    query,
    serverTimestamp,
    startAfter,
    updateDoc,
    where,
    writeBatch
} from "../../../neon-firestore.mjs";
import { dispatchNotifications } from "../../../notification-queue.mjs";

const STATUS_LABELS = Object.freeze({
    open: "Offen",
    answered: "Antwort vom Team",
    closed: "Geschlossen"
});

const CATEGORY_LABELS = Object.freeze({
    bug: "Fehler melden",
    question: "Frage",
    idea: "Idee"
});

function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function displayDate(value) {
    const date = value?.toDate?.() || new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function displayName(user, profile) {
    return String(profile?.name || user?.displayName || user?.email || "Mitglied").trim().slice(0, 120);
}

async function notifySupportTicket(user, data, requestId) {
    try {
        const result = await dispatchNotifications(
            user,
            "supportTickets",
            [],
            data.eventType === "opened" ? "Neue Support-Anfrage" : "Neue Support-Antwort",
            "Es gibt eine neue Aktivität zu einem Support-Ticket.",
            data,
            requestId
        );
        return result?.queued ? "Benachrichtigung wurde zur Zustellung vorgemerkt." : "";
    } catch (error) {
        console.warn("Support-Ticket wurde gespeichert, aber die Benachrichtigung konnte nicht bestätigt werden:", error);
        return "Benachrichtigung konnte nicht bestätigt werden.";
    }
}

export function initializeSupportTickets({ db, auth, getProfile, signal }) {
    const form = document.getElementById("support-ticket-form");
    const list = document.getElementById("support-ticket-list");
    const detail = document.getElementById("support-ticket-detail");
    const status = document.getElementById("support-ticket-status");
    if (!form || !list || !detail || !status) {
        return { refresh: async () => {}, destroy() {} };
    }

    let tickets = [];
    let selectedTicketId = "";
    let loadSequence = 0;
    let destroyed = false;
    const controller = new AbortController();

    function destroy() {
        if (destroyed) return;
        destroyed = true;
        loadSequence += 1;
        signal?.removeEventListener("abort", destroy);
        controller.abort();
    }

    if (signal?.aborted) destroy();
    else signal?.addEventListener("abort", destroy, { once: true });

    function setStatus(message, kind = "") {
        status.textContent = message;
        status.dataset.state = kind;
    }

    function renderEmptyDetail(message) {
        detail.replaceChildren(createElement("p", "support-ticket-empty", message));
    }

    function renderTicketList() {
        list.replaceChildren();
        if (!tickets.length) {
            list.append(createElement("p", "support-ticket-empty", "Noch keine Support-Tickets vorhanden."));
            return;
        }

        tickets.forEach(ticket => {
            const button = createElement("button", "support-ticket-list-item");
            button.type = "button";
            button.setAttribute("aria-current", String(ticket.id === selectedTicketId));
            const title = createElement("strong", "support-ticket-list-title", ticket.subject || "Support-Anfrage");
            const meta = createElement("span", "support-ticket-list-meta", `${STATUS_LABELS[ticket.status] || "Offen"} · ${displayDate(ticket.updatedAt)}`);
            if (getProfile()?.role === "admin") {
                meta.textContent = `${ticket.ownerName || "Mitglied"} · ${meta.textContent}`;
            }
            button.append(title, meta);
            button.addEventListener("click", () => {
                selectedTicketId = ticket.id;
                renderTicketList();
                void renderTicket(ticket);
            }, { signal: controller.signal });
            list.append(button);
        });
    }

    function renderConversationMessage({ authorName, text, createdAt }, isInitial = false) {
        const message = createElement("article", `support-ticket-message${isInitial ? " is-initial" : ""}`);
        const heading = createElement("div", "support-ticket-message-heading");
        heading.append(
            createElement("strong", "", authorName || "Mitglied"),
            createElement("time", "", displayDate(createdAt))
        );
        message.append(heading, createElement("p", "", text || ""));
        return message;
    }

    async function renderTicket(ticket) {
        detail.replaceChildren();
        const heading = createElement("div", "support-ticket-detail-heading");
        const titleGroup = createElement("div", "");
        titleGroup.append(
            createElement("h4", "", ticket.subject || "Support-Anfrage"),
            createElement("p", "support-ticket-detail-meta", `${CATEGORY_LABELS[ticket.category] || "Support"} · ${STATUS_LABELS[ticket.status] || "Offen"}`)
        );
        heading.append(titleGroup);
        if (getProfile()?.role === "admin") {
            const actions = createElement("div", "support-ticket-admin-actions");
            if (ticket.status !== "closed") {
                const closeButton = createElement("button", "small-btn btn-secondary", "Ticket schließen");
                closeButton.type = "button";
                closeButton.addEventListener("click", async () => {
                    closeButton.disabled = true;
                    try {
                        await updateDoc(doc(db, `supportTickets/${ticket.id}`), {
                            status: "closed",
                            updatedAt: serverTimestamp()
                        });
                        setStatus("Ticket geschlossen.", "success");
                        await loadTickets(ticket.id);
                    } catch (error) {
                        closeButton.disabled = false;
                        setStatus(error.message || "Ticket konnte nicht geschlossen werden.", "error");
                    }
                });
                actions.append(closeButton);
            }

            const deleteButton = createElement("button", "small-btn btn-secondary support-ticket-delete-button", "Ticket löschen");
            deleteButton.type = "button";
            deleteButton.addEventListener("click", async () => {
                if (!window.confirm(`Support-Ticket „${ticket.subject || "Support-Anfrage"}“ und alle Nachrichten wirklich löschen?`)) return;
                deleteButton.disabled = true;
                try {
                    if (ticket.status !== "closed") {
                        await updateDoc(doc(db, `supportTickets/${ticket.id}`), {
                            status: "closed",
                            updatedAt: serverTimestamp()
                        });
                        ticket.status = "closed";
                    }

                    const messages = collection(db, `supportTickets/${ticket.id}/messages`);
                    let cursor;
                    while (true) {
                        const constraints = [orderBy("createdAt", "asc"), limit(500)];
                        if (cursor) constraints.push(startAfter(cursor));
                        const page = await getDocs(query(messages, ...constraints));
                        if (!page.size) break;

                        const batch = writeBatch(db);
                        page.docs.forEach(message => batch.delete(message.ref));
                        await batch.commit();
                        cursor = page.docs.at(-1);
                        if (page.size < 500) break;
                    }

                    await deleteDoc(doc(db, `supportTickets/${ticket.id}`));
                    selectedTicketId = "";
                    setStatus("Support-Ticket und Nachrichten wurden gelöscht.", "success");
                    await loadTickets();
                } catch (error) {
                    deleteButton.disabled = false;
                    setStatus(error.message || "Ticket konnte nicht gelöscht werden.", "error");
                    await loadTickets(ticket.id);
                }
            });
            actions.append(deleteButton);
            heading.append(actions);
        }

        const conversation = createElement("div", "support-ticket-conversation");
        conversation.append(renderConversationMessage({
            authorName: ticket.ownerName,
            text: ticket.initialMessage,
            createdAt: ticket.createdAt
        }, true));
        detail.append(heading, conversation);

        try {
            const messages = await getDocs(query(
                collection(db, `supportTickets/${ticket.id}/messages`),
                orderBy("createdAt", "asc")
            ));
            if (selectedTicketId !== ticket.id) return;
            messages.docs.forEach(snapshot => conversation.append(renderConversationMessage(snapshot.data())));
        } catch (error) {
            setStatus(error.message || "Nachrichten konnten nicht geladen werden.", "error");
        }

        if (ticket.status === "closed") {
            detail.append(createElement("p", "support-ticket-closed", "Dieses Ticket ist geschlossen. Wenn du noch Hilfe brauchst, erstelle bitte eine neue Anfrage."));
            return;
        }

        const replyForm = document.createElement("form");
        replyForm.className = "support-ticket-reply-form";
        const replyLabel = createElement("label", "", "Nachricht an das Team");
        const replyInput = document.createElement("textarea");
        replyInput.name = "reply";
        replyInput.required = true;
        replyInput.maxLength = 3000;
        replyInput.rows = 3;
        replyInput.placeholder = "Schreibe eine Antwort …";
        replyLabel.append(replyInput);
        const sendButton = createElement("button", "small-btn", "Antwort senden");
        sendButton.type = "submit";
        replyForm.append(replyLabel, sendButton);
        replyForm.addEventListener("submit", async event => {
            event.preventDefault();
            const user = auth.currentUser;
            const profile = getProfile();
            const text = replyInput.value.trim();
            if (!user || !text) return;
            sendButton.disabled = true;
            const isAdmin = profile?.role === "admin";
            const notificationRequestId = globalThis.crypto.randomUUID();
            const batch = writeBatch(db);
            const messageRef = doc(collection(db, `supportTickets/${ticket.id}/messages`));
            batch.set(messageRef, {
                ownerUid: ticket.ownerUid,
                authorUid: user.uid,
                authorName: displayName(user, profile),
                text,
                notificationRequestId,
                createdAt: serverTimestamp()
            });
            batch.update(doc(db, `supportTickets/${ticket.id}`), {
                status: isAdmin ? "answered" : "open",
                updatedAt: serverTimestamp()
            });
            try {
                const commitResult = await batch.commit();
                const notificationStatus = await notifySupportTicket(user, {
                    eventType: "reply",
                    ticketId: ticket.id,
                    messageId: messageRef.id
                }, notificationRequestId);
                setStatus(commitResult?.queued
                    ? "Antwort wurde lokal gespeichert und wartet auf Synchronisierung. " + notificationStatus
                    : `Antwort wurde gespeichert.${notificationStatus ? ` ${notificationStatus}` : ""}`, "success");
                await loadTickets(ticket.id);
            } catch (error) {
                sendButton.disabled = false;
                setStatus(error.message || "Antwort konnte nicht gesendet werden.", "error");
            }
        }, { signal: controller.signal });
        detail.append(replyForm);
    }

    async function loadTickets(preferredTicketId = selectedTicketId) {
        if (destroyed) return;
        const requestId = ++loadSequence;
        const user = auth.currentUser;
        const profile = getProfile();
        if (!user) {
            tickets = [];
            selectedTicketId = "";
            renderTicketList();
            renderEmptyDetail("Bitte melde dich an, um Support-Tickets zu sehen.");
            return;
        }

        list.replaceChildren(createElement("p", "support-ticket-empty", "Tickets werden geladen …"));
        try {
            const constraints = profile?.role === "admin"
                ? [orderBy("updatedAt", "desc")]
                : [where("ownerUid", "==", user.uid), orderBy("updatedAt", "desc")];
            const snapshot = await getDocs(query(collection(db, "supportTickets"), ...constraints));
            if (requestId !== loadSequence || destroyed) return;
            tickets = snapshot.docs.map(document => ({ id: document.id, ...document.data() }));
            selectedTicketId = tickets.some(ticket => ticket.id === preferredTicketId)
                ? preferredTicketId
                : tickets[0]?.id || "";
            renderTicketList();
            const selectedTicket = tickets.find(ticket => ticket.id === selectedTicketId);
            if (selectedTicket) await renderTicket(selectedTicket);
            else renderEmptyDetail("Wähle ein Ticket aus oder erstelle eine neue Support-Anfrage.");
        } catch (error) {
            if (requestId !== loadSequence) return;
            tickets = [];
            renderTicketList();
            renderEmptyDetail("Die Ticketliste konnte nicht geladen werden.");
            setStatus(error.message || "Support-Tickets sind gerade nicht erreichbar.", "error");
        }
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();
        const user = auth.currentUser;
        const profile = getProfile();
        if (!user) {
            setStatus("Bitte melde dich an, bevor du ein Support-Ticket erstellst.", "error");
            return;
        }

        const submitButton = form.querySelector("[type=submit]");
        const formData = new FormData(form);
        const subject = String(formData.get("subject") || "").trim();
        const category = String(formData.get("category") || "other");
        const initialMessage = String(formData.get("message") || "").trim();
        if (subject.length < 3 || initialMessage.length < 1) return;
        submitButton.disabled = true;
        try {
            const notificationRequestId = globalThis.crypto.randomUUID();
            const ticket = await addDoc(collection(db, "supportTickets"), {
                ownerUid: user.uid,
                ownerName: displayName(user, profile),
                subject,
                category,
                initialMessage,
                status: "open",
                notificationRequestId,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });
            form.reset();
            const notificationStatus = await notifySupportTicket(user, {
                eventType: "opened",
                ticketId: ticket.id
            }, notificationRequestId);
            setStatus(ticket.pendingOffline
                ? `Support-Ticket wurde lokal gespeichert und wartet auf Synchronisierung. ${notificationStatus}`
                : `Support-Ticket wurde erstellt.${notificationStatus ? ` ${notificationStatus}` : ""}`, "success");
            await loadTickets(ticket.id);
        } catch (error) {
            setStatus(error.message || "Support-Ticket konnte nicht erstellt werden.", "error");
        } finally {
            submitButton.disabled = false;
        }
    }, { signal: controller.signal });

    return { refresh: loadTickets, destroy };
}