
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
const activeElements = new WeakMap();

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
    const compact = element.classList.contains('app-bar')
        || element.classList.contains('app-menu')
        || element.id === 'bottom-nav'
        || element.classList.contains('admin-topbar')
        || element.classList.contains('admin-panel-tabs');

    element.dataset.config = JSON.stringify({
        blurAmount: compact ? 0.14 : 0.20,
        refraction: compact ? 0.72 : 0.58,
        chromAberration: compact ? 0.028 : 0.018,
        edgeHighlight: compact ? 0.22 : 0.14,
        specular: compact ? 0.28 : 0.18,
        fresnel: 0.92,
        distortion: 0.012,

        cornerRadius: radius,
        zRadius: Math.min(24, radius),

        opacity: 0.96,
        saturation: 0.12,
        tintStrength: 0.04,
        brightness: 0.02,

        shadowOpacity: compact ? 0.22 : 0.16,
        shadowSpread: compact ? 12 : 16,
        shadowOffsetY: compact ? 3 : 4,

        floating: false,
        button: false
    });
}

function discoverDynamicRoots() {
    const configs = [];

    for (const config of ROOT_CONFIGS) {
        configs.push(config);
    }

    const rootSelectors = [
        '#auth-section',
        '#guest-request-section',
        '.modal-overlay',
        '.container'
    ];

    for (const rootSelector of rootSelectors) {
        for (const root of document.querySelectorAll(rootSelector)) {
            const glassSelectors = [
                ':scope > .card',
                ':scope > .chat-container',
                ':scope > .modal-box'
            ];

            configs.push({
                getRoot: () => root,
                selectors: glassSelectors,
                dynamic: true
            });
        }
    }

    return configs;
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
            || !isVisible(root)
        ) {
            instance.destroy();
            return;
        }

        instances.set(root, instance);
        activeElements.set(root, elements);
        elements.forEach(element => {
            element.dataset.lgActive = 'true';
        });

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

    for (const elements of [...document.querySelectorAll('[data-lg-active="true"]')]) {
        delete elements.dataset.lgActive;
    }

    instances.clear();
}

function stopRoot(root) {
    const instance = instances.get(root);

    if (instance) {
        instance.destroy();
        instances.delete(root);
    }

    const elements = activeElements.get(root);
    if (elements) {
        elements.forEach(element => {
            delete element.dataset.lgActive;
        });
        activeElements.delete(root);
    }
}

function syncLiquidGlass() {
    if (html.dataset.design !== 'liquid') {
        stopGlass();
        return;
    }

    const configs = discoverDynamicRoots();
    const activeRoots = new Set();

    for (const config of configs) {
        const root = config.getRoot();

        if (!isVisible(root)) continue;

        const elements = getGlassElements(
            root,
            config.selectors
        );

        if (elements.length === 0) continue;

        activeRoots.add(root);
        startGlass(root, elements);
    }

    for (const root of instances.keys()) {
        if (!activeRoots.has(root)) {
            stopRoot(root);
        }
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
