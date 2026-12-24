import { createFeatureLifecycle } from "./lifecycle.js";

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
let activeFeature = null;
let navigationRequest = 0;
let legacyTabRenderer = null;
const busyRequests = new WeakMap();

async function destroyFeature(feature) {
    if (!feature || feature.destroyed) return;
    feature.destroyed = true;

    try {
        await feature.lifecycle.destroy();
    } catch (error) {
        console.error(`Cleanup für Feature ${feature.name} fehlgeschlagen:`, error);
    }

    try {
        await feature.module?.destroy?.();
    } catch (error) {
        console.error(`Feature ${feature.name} konnte nicht beendet werden:`, error);
    }
}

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
    const feature = {
        name,
        module: null,
        lifecycle: createFeatureLifecycle(),
        destroyed: false
    };
    let activated = false;

    try {
        const module = await loader();
        feature.module = module;
        if (requestId !== navigationRequest) return false;

        const previousFeature = activeFeature;
        activeFeature = null;
        await destroyFeature(previousFeature);
        if (requestId !== navigationRequest) return false;

        activeFeature = feature;
        const context = {
            ...options,
            lifecycle: feature.lifecycle,
            signal: feature.lifecycle.signal,
            registerCleanup: feature.lifecycle.registerCleanup,
            renderLegacyTab: (tabName, context) => {
                if (!legacyTabRenderer) {
                    throw new Error("Legacy tab renderer has not been registered");
                }
                return legacyTabRenderer(tabName, context);
            }
        };

        await module.init?.(context);
        if (requestId !== navigationRequest) return false;

        await module.render(container, context);
        if (requestId !== navigationRequest) return false;

        activeTab = name;
        activated = true;
        return true;
    } catch (error) {
        if (requestId === navigationRequest) {
            console.error(`Failed to load tab ${name}:`, error);
        }
        return false;
    } finally {
        if (!activated) {
            if (activeFeature === feature) activeFeature = null;
            await destroyFeature(feature);
        }
        if (busyRequests.get(container) === requestId) {
            busyRequests.delete(container);
            container.removeAttribute("aria-busy");
        }
    }
}

export async function destroyActiveTab() {
    navigationRequest += 1;
    const feature = activeFeature;
    activeFeature = null;
    activeTab = null;
    await destroyFeature(feature);
}