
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
        edgeHighlight: compact ? 0.15 : 0.12,
        specular: compact ? 0.16 : 0.12,
        fresnel: 0.78,
        distortion: 0.008,

        cornerRadius: radius,
        zRadius: Math.min(24, radius * 0.55),

        opacity: compact ? 0.48 : 0.44,
        saturation: 0.16,
        tintStrength: 0.025,
        brightness: 0.015,

        shadowOpacity: compact ? 0.18 : 0.14,
        shadowSpread: compact ? 10 : 12,
        shadowOffsetY: compact ? 2 : 3,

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
        const scene = document.createElement('canvas');
        scene.className = 'liquid-glass-scene';
        scene.setAttribute('aria-hidden', 'true');
        scene.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:-1;';
        root.prepend(scene);
        paintScene(root, scene);
    }

    elements.forEach(element => {
        element.dataset.lgActive = 'true';
        configureGlass(element);
    });
}

function paintScene(root, canvas) {
    const rect = root.getBoundingClientRect();
    const pixelRatio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * pixelRatio));
    const height = Math.max(1, Math.round(rect.height * pixelRatio));

    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
    }

    const context = canvas.getContext('2d');
    if (!context) {
        throw new Error('LiquidGlass: Der Canvas-Hintergrund konnte nicht erstellt werden.');
    }

    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const isDark = html.dataset.theme === 'dark';
    const base = context.createLinearGradient(0, 0, rect.width, rect.height);
    if (isDark) {
        base.addColorStop(0, '#151b2d');
        base.addColorStop(0.55, '#211b30');
        base.addColorStop(1, '#12282b');
    } else {
        base.addColorStop(0, '#e8edf5');
        base.addColorStop(0.55, '#eee9f0');
        base.addColorStop(1, '#e1ecea');
    }

    context.clearRect(0, 0, rect.width, rect.height);
    context.fillStyle = base;
    context.fillRect(0, 0, rect.width, rect.height);

    const accents = isDark
        ? [
            [0.12, 0.12, 0.46, 'rgba(80, 125, 245, 0.34)'],
            [0.82, 0.18, 0.40, 'rgba(214, 75, 156, 0.23)'],
            [0.72, 0.84, 0.43, 'rgba(24, 164, 147, 0.25)'],
            [0.18, 0.88, 0.34, 'rgba(225, 138, 62, 0.17)']
        ]
        : [
            [0.12, 0.12, 0.46, 'rgba(104, 151, 247, 0.22)'],
            [0.82, 0.18, 0.40, 'rgba(216, 112, 177, 0.15)'],
            [0.72, 0.84, 0.43, 'rgba(74, 174, 155, 0.16)'],
            [0.18, 0.88, 0.34, 'rgba(214, 147, 77, 0.12)']
        ];

    for (const [xRatio, yRatio, radiusRatio, color] of accents) {
        const x = rect.width * xRatio;
        const y = rect.height * yRatio;
        const radius = Math.max(rect.width, rect.height) * radiusRatio;
        const glow = context.createRadialGradient(x, y, 0, x, y, radius);
        glow.addColorStop(0, color);
        glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        context.fillStyle = glow;
        context.fillRect(0, 0, rect.width, rect.height);
    }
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
                edgeHighlight: 0.14,
                specular: 0.14,
                fresnel: 0.78,
                shadowOpacity: 0.16,
                opacity: 0.46,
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
    for (const [root, elements] of activeElements) {
        const scene = root.querySelector(':scope > .liquid-glass-scene');
        if (!scene) continue;

        paintScene(root, scene);
        instances.get(root)?.markChanged(scene);
    }
    scheduleSync();
});

designObserver.observe(html, {
    attributes: true,
    attributeFilter: ['data-design', 'data-theme']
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
const resizeObserver = new ResizeObserver(entries => {
    for (const entry of entries) {
        const root = entry.target;
        const scene = root.querySelector(':scope > .liquid-glass-scene');
        if (!scene) continue;

        paintScene(root, scene);
        instances.get(root)?.markChanged(scene);
    }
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
