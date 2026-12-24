import { createLegacyTab } from "../legacy-tab.js";
import { mountProfileSocialLinks } from "./social-links.js";

const legacyProfile = createLegacyTab("profile");
let socialLinksCleanup = null;

export async function render(container, context = {}) {
    await legacyProfile.render(container, context);
    socialLinksCleanup?.();
    const cleanup = mountProfileSocialLinks();
    socialLinksCleanup = cleanup;
    context.registerCleanup?.(() => {
        cleanup?.();
        if (socialLinksCleanup === cleanup) socialLinksCleanup = null;
    });
}

export function destroy() {
    socialLinksCleanup?.();
    socialLinksCleanup = null;
}