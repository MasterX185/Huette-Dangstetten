
import { LiquidGlass } from 'https://cdn.jsdelivr.net/npm/@ybouane/liquidglass@1.0.3/dist/index.js';

const html = document.documentElement;

const GLASS_SELECTOR = [
    '.app-bar',
    '.app-menu',
    '#bottom-nav',
    '.admin-topbar',
    '.admin-panel-tabs',
    '.home-overview-card',
    '.card',
    '.chat-container',
    '.modal-box',
    '.blog-preview',
    '.admin-card',
    '.admin-form-card',
    '.portal-tour'
].join(',');

const instances = new Map();
const pending = new Map();
const activeElements = new Map();

function isVisible(element) {
    if (!element || !element.isConnected) return false;

    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();

    return style.display !== 'none'
        && style.visibility !== 'hidden'
        && rect.width > 0
        && rect.height > 0;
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
        blurAmount: compact ? 0.12 : 0.16,
        refraction: compact ? 0.98 : 0.82,
        chromAberration: 0.018,
        edgeHighlight: compact ? 0.20 : 0.15,
        specular: compact ? 0.24 : 0.18,
        fresnel: 1,
        distortion: 0.008,

        cornerRadius: radius,
        zRadius: Math.min(24, radius * 0.55),

        opacity: compact ? 0.70 : 0.66,
        saturation: 0.16,
        tintStrength: 0.025,
        brightness: 0.015,

        shadowOpacity: compact ? 0.22 : 0.18,
        shadowSpread: compact ? 12 : 14,
        shadowOffsetY: compact ? 3 : 4,

        floating: false,
        button: false
    });
}

function isNearViewport(element) {
    const rect = element.getBoundingClientRect();
    const margin = 160;

    return rect.width > 0
        && rect.height > 0
        && rect.bottom >= -margin
        && rect.top <= window.innerHeight + margin
        && rect.right >= -margin
        && rect.left <= window.innerWidth + margin;
}

function discoverGlassRoots() {
    const groupedElements = new Map();

    for (const element of document.querySelectorAll(GLASS_SELECTOR)) {
        const root = element.parentElement;
        if (!root || !isVisible(root) || !isNearViewport(root)) continue;

        if (element.parentElement.closest(GLASS_SELECTOR)) continue;

        if (!groupedElements.has(root)) {
            groupedElements.set(root, []);
        }
        groupedElements.get(root).push(element);
    }

    return groupedElements;
}

function sameElements(first, second) {
    return first.length === second.length
        && first.every((element, index) => element === second[index]);
}

function prepareRoot(root, elements) {
    root.dataset.lgRoot = 'true';
    activeElements.set(root, elements);

    if (!root.querySelector(':scope > .liquid-glass-scene')) {
        const scene = document.createElement('div');
        scene.className = 'liquid-glass-scene';
        scene.setAttribute('aria-hidden', 'true');
        root.prepend(scene);
    }

    elements.forEach(element => {
        element.dataset.lgActive = 'true';
        configureGlass(element);
    });
}

function cleanupRoot(root) {
    activeElements.get(root)?.forEach(element => {
        delete element.dataset.lgActive;
    });
    activeElements.delete(root);
    root.querySelector(':scope > .liquid-glass-scene')?.remove();
    delete root.dataset.lgRoot;
}

async function startGlass(root, elements) {
    if (instances.has(root) || pending.has(root)) return;

    prepareRoot(root, elements);

    let task;
    try {
        task = LiquidGlass.init({
            root,
            glassElements: elements,
            defaults: {
                blurAmount: 0.14,
                refraction: 0.9,
                chromAberration: 0.018,
                edgeHighlight: 0.18,
                specular: 0.20,
                fresnel: 1,
                shadowOpacity: 0.18,
                opacity: 0.68,
                tintStrength: 0.025
            }
        });
    } catch (error) {
        cleanupRoot(root);
        console.error('[LiquidGlass] Initialisierung fehlgeschlagen:', error);
        return;
    }

    pending.set(root, task);

    try {
        const instance = await task;
        pending.delete(root);

        // Wurde während des Ladens das Design gewechselt?
        if (
            html.dataset.design !== 'liquid'
            || !root.isConnected
            || !isVisible(root)
            || !isNearViewport(root)
            || elements.some(element => element.parentElement !== root)
        ) {
            instance.destroy();
            cleanupRoot(root);
            return;
        }

        prepareRoot(root, elements);
        instances.set(root, instance);

        console.info(
            '[LiquidGlass] Aktiviert:',
            root
        );

    } catch (error) {
        pending.delete(root);
        cleanupRoot(root);

        console.error(
            '[LiquidGlass] Initialisierung fehlgeschlagen:',
            error
        );
    }
}

function stopGlass() {
    for (const root of new Set([
        ...instances.keys(),
        ...activeElements.keys()
    ])) {
        stopRoot(root);
    }
}

function stopRoot(root) {
    const instance = instances.get(root);

    if (instance) {
        instance.destroy();
        instances.delete(root);
    }

    cleanupRoot(root);
}

function syncLiquidGlass() {
    if (html.dataset.design !== 'liquid') {
        stopGlass();
        return;
    }

    const glassRoots = discoverGlassRoots();

    for (const [root, elements] of glassRoots) {
        const currentElements = activeElements.get(root);
        if (instances.has(root) && currentElements && !sameElements(currentElements, elements)) {
            stopRoot(root);
        }
        startGlass(root, elements);
    }

    for (const root of instances.keys()) {
        if (!glassRoots.has(root)) {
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
    for (const element of document.querySelectorAll(GLASS_SELECTOR)) {
        const root = element.parentElement;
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

    window.addEventListener('scroll', scheduleSync, { passive: true });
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
