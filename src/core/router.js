const tabModules = {
    home: () => import("../tabs/home/index.js"),
    invite: () => import("../tabs/events/index.js"),
    chat: () => import("../tabs/chat/index.js"),
    blog: () => import("../tabs/blog/index.js"),
    gallery: () => import("../tabs/gallery/index.js"),
    leaderboard: () => import("../tabs/leaderboard/index.js"),
    members: () => import("../tabs/members/index.js"),
    profile: () => import("../tabs/profile/index.js"),
    "event-requests": () => import("../tabs/event-requests/index.js"),
    help: () => import("../tabs/help/index.js")
};

const tabContainers = {
    home: "tab-home-content",
    invite: "tab-invite-content",
    chat: "tab-chat-content",
    blog: "tab-blog-content",
    gallery: "tab-gallery-content",
    leaderboard: "tab-leaderboard-content",
    members: "tab-members-content",
    profile: "tab-profile-content",
    "event-requests": "tab-event-requests-content",
    help: "tab-help-content"
};

let activeTab = null;
let activeModule = null;
let navigationRequest = 0;
let legacyTabRenderer = null;
const busyRequests = new WeakMap();

export function registerLegacyTabRenderer(renderer) {
    if (typeof renderer !== "function") {
        throw new TypeError("Legacy tab renderer must be a function");
    }
    legacyTabRenderer = renderer;
}

export async function openTab(name, options = {}) {
    const loader = tabModules[name];
    if (!loader) {
        console.error(`Unknown tab: ${name}`);
        return false;
    }
    const container = document.getElementById(tabContainers[name]);
    if (!container) {
        throw new Error(`Tab container not found: ${tabContainers[name]}`);
    }

    const requestId = ++navigationRequest;
    busyRequests.set(container, requestId);
    container.setAttribute("aria-busy", "true");

    try {
        const module = await loader();
        if (requestId !== navigationRequest) return false;

        if (activeModule?.destroy) await activeModule.destroy();
        if (requestId !== navigationRequest) return false;

        await module.render(container, {
            ...options,
            renderLegacyTab: (tabName, context) => {
                if (!legacyTabRenderer) {
                    throw new Error("Legacy tab renderer has not been registered");
                }
                return legacyTabRenderer(tabName, context);
            }
        });
        if (requestId !== navigationRequest) return false;

        activeTab = name;
        activeModule = module;
        return true;
    } catch (error) {
        if (requestId === navigationRequest) {
            console.error(`Failed to load tab ${name}:`, error);
        }
        return false;
    } finally {
        if (busyRequests.get(container) === requestId) {
            busyRequests.delete(container);
            container.removeAttribute("aria-busy");
        }
    }
}