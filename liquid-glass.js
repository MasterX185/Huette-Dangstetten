
import { LiquidGlass } from 'https://cdn.jsdelivr.net/npm/@ybouane/liquidglass@1.0.3/dist/index.js';

const html = document.documentElement;

const ROOT_CONFIGS = [
    {
        getRoot: () => document.querySelector('#app-section'),
        selectors: [
            '.app-bar',
            '.app-menu',
            '#bottom-nav'
        ]
    },
    {
        getRoot: () => document.querySelector('.admin-app-shell'),
        selectors: [
            '.admin-topbar',
            '.admin-panel-tabs'
        ]
    }
];

const instances = new Map();
const pending = new Map();

function isVisible(element) {
    if (!element || !element.isConnected) return false;

    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();

    return style.display !== 'none'
        && style.visibility !== 'hidden'
        && rect.width > 0
        && rect.height > 0;
}

function getGlassElements(root, selectors) {
    return selectors
        .flatMap(selector => [...root.querySelectorAll(selector)])
        .filter(element => element.parentElement === root);
}

function configureGlass(element) {
    const radius = parseFloat(
        getComputedStyle(element).borderTopLeftRadius
    ) || 24;

    element.dataset.config = JSON.stringify({
        blurAmount: 0.18,
        refraction: 0.78,
        chromAberration: 0.035,
        edgeHighlight: 0.18,
        specular: 0.22,
        fresnel: 0.95,
        distortion: 0.015,

        cornerRadius: radius,
        zRadius: Math.min(24, radius),

        opacity: 0.96,
        saturation: 0.15,
        tintStrength: 0.05,
        brightness: 0.02,

        shadowOpacity: 0.20,
        shadowSpread: 12,
        shadowOffsetY: 3,

        floating: false,
        button: false
    });
}

async function startGlass(root, elements) {
    if (instances.has(root) || pending.has(root)) return;

    elements.forEach(configureGlass);

    const task = LiquidGlass.init({
        root,
        glassElements: elements,
        defaults: {
            blurAmount: 0.18,
            refraction: 0.78,
            chromAberration: 0.035,
            edgeHighlight: 0.18,
            specular: 0.22,
            fresnel: 0.95,
            shadowOpacity: 0.20
        }
    });

    pending.set(root, task);

    try {
        const instance = await task;
        pending.delete(root);

        // Wurde während des Ladens das Design gewechselt?
        if (
            html.dataset.design !== 'liquid'
            || !root.isConnected
        ) {
            instance.destroy();
            return;
        }

        instances.set(root, instance);

        console.info(
            '[LiquidGlass] Aktiviert:',
            root
        );

    } catch (error) {
        pending.delete(root);

        console.error(
            '[LiquidGlass] Initialisierung fehlgeschlagen:',
            error
        );
    }
}

function stopGlass() {
    for (const instance of instances.values()) {
        instance.destroy();
    }

    instances.clear();
}

function syncLiquidGlass() {
    if (html.dataset.design !== 'liquid') {
        stopGlass();
        return;
    }

    for (const config of ROOT_CONFIGS) {
        const root = config.getRoot();

        if (!isVisible(root)) continue;

        const elements = getGlassElements(
            root,
            config.selectors
        );

        if (elements.length === 0) continue;

        startGlass(root, elements);
    }
}

function scheduleSync() {
    requestAnimationFrame(syncLiquidGlass);
}

// Auf Änderungen am Design reagieren
const designObserver = new MutationObserver(() => {
    scheduleSync();
});

designObserver.observe(html, {
    attributes: true,
    attributeFilter: ['data-design']
});

// Auf das Einblenden der App und des Admin-Panels reagieren
const visibilityObserver = new MutationObserver(() => {
    scheduleSync();
});

visibilityObserver.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
        'class',
        'style',
        'hidden'
    ]
});

// Auch Größenänderungen berücksichtigen
const resizeObserver = new ResizeObserver(() => {
    scheduleSync();
});

function observeRoots() {
    for (const config of ROOT_CONFIGS) {
        const root = config.getRoot();

        if (root && !root.dataset.lgObserved) {
            root.dataset.lgObserved = 'true';
            resizeObserver.observe(root);
        }
    }
}

function initialize() {
    observeRoots();
    syncLiquidGlass();

    // Falls die App erst nach der Anmeldung sichtbar wird
    setTimeout(() => {
        observeRoots();
        syncLiquidGlass();
    }, 500);
}

if (document.readyState === 'loading') {
    document.addEventListener(
        'DOMContentLoaded',
        initialize,
        { once: true }
    );
} else {
    initialize();
}
