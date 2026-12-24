import { initializeHelpDocuments } from "./ui/help-documents.js";

export async function render(container, context = {}) {
    const supportContext = await context.renderLegacyTab("help", context);
    if (!supportContext || context.signal?.aborted) return;

    const helpDocuments = initializeHelpDocuments({
        signal: context.signal,
        mediaHelpers: supportContext.mediaHelpers
    });
    context.registerCleanup(helpDocuments.destroy);

    const { initializeSupportTickets } = await import("./support-tickets.mjs");
    if (context.signal?.aborted) return;

    const supportTickets = initializeSupportTickets({
        ...supportContext,
        signal: context.signal
    });
    context.registerCleanup(supportTickets.destroy);
    await supportTickets.refresh();
}