export function createLegacyTab(tabName) {
    return {
        async render(container, context = {}) {
            if (!container) {
                throw new Error(`${tabName} container not found`);
            }
            if (typeof context.renderLegacyTab !== "function") {
                throw new Error("Legacy tab renderer is unavailable");
            }
            return context.renderLegacyTab(tabName, context);
        }
    };
}