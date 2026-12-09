/*
 * Liquid Glass – Refraktions-Engine für das HüttenPortal
 *
 * Erzeugt pro Element eine physikalisch berechnete Displacement-Map
 * (Snell'sches Brechungsgesetz, konvexer Squircle-Bezel, n = 1.5) und hängt
 * sie als SVG-Filter per `backdrop-filter: url(#…)` an das Element.
 * Prinzip nach https://kube.io (Liquid Glass in the Browser).
 *
 * - Läuft nur in Chromium (nur dort sind SVG-Filter als backdrop-filter erlaubt)
 * - Nur aktiv bei data-design="liquid"
 * - Alle anderen Browser bekommen das reine CSS-Glas aus liquid-glass.css
 */
(() => {
    'use strict';

    const root = document.documentElement;
    const SVG_NS = 'http://www.w3.org/2000/svg';

    /* ── Konfiguration ─────────────────────────────────────────── */
    const REFRACTIVE_INDEX = 1.5;      // Glas
    const SAMPLES = 128;               // Strahlen pro Radius (8-bit Map)
    const MAX_MAP_SIDE = 384;          // Map-Auflösung (wird per feImage hochskaliert)
    const MAX_AREA = 760 * 920;        // größere Flächen: nur CSS-Glas (Performance)
    const CACHE_LIMIT = 160;

    const GROUPS = [
        {   // Große Flächen
            selector: '.app-bar, .app-menu, #bottom-nav, .modal-box, .chat-container, .portal-tour',
            bezel: 24, strength: 0.85, coarse: true
        },
        {   // Karten – auf Touch-Geräten nur CSS-Glas (spart GPU)
            selector: '.card, .blog-preview, .admin-card, .admin-form-card',
            bezel: 22, strength: 0.8, coarse: false
        },
        {   // Kleine Controls: stärkere Linse
            selector: '.app-bar-link, .small-btn, .chat-tool-btn, .btn-secondary, .admin-secondary-button, .bottom-nav-item.active',
            bezel: 11, strength: 1, coarse: true
        }
    ];

    /* ── Feature-Erkennung ─────────────────────────────────────── */
    function isChromium() {
        const ua = navigator.userAgent;
        if (/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)) return false; // iOS = immer WebKit
        const brands = navigator.userAgentData && navigator.userAgentData.brands;
        if (brands) return brands.some(b => /Chromium/i.test(b.brand));
        return /Chrome\//.test(ua);
    }

    if (!isChromium() || typeof ResizeObserver === 'undefined' || typeof IntersectionObserver === 'undefined') {
        return; // CSS-Fallback übernimmt
    }

    const coarsePointer = matchMedia('(pointer: coarse)');
    const reduceTransparency = matchMedia('(prefers-reduced-transparency: reduce)');

    /* ── Physik: Höhenprofil → Verschiebung ────────────────────── */

    // Konvexer Squircle (Apples Form): 0 = äußerer Rand, 1 = Ende des Bezels
    const surface = x => Math.pow(1 - Math.pow(1 - Math.min(Math.max(x, 0), 1), 4), 1 / 4);

    const profileCache = new Map();

    /** Liefert normalisierte Verschiebungsbeträge (0..1) + maximale Verschiebung in px. */
    function getProfile(bezel, strength) {
        const key = bezel + ':' + strength;
        if (profileCache.has(key)) return profileCache.get(key);

        const bezelHeight = bezel;          // Höhe der Wölbung
        const thickness = bezel * 0.6;      // Restdicke unter dem Bezel
        const delta = 0.001;
        const raw = new Float32Array(SAMPLES);

        for (let i = 0; i < SAMPLES; i++) {
            const x = i / (SAMPLES - 1);
            const y1 = surface(x - delta);
            const y2 = surface(x + delta);
            const slope = ((y2 - y1) / (2 * delta)) * (bezelHeight / bezel);
            const theta1 = Math.atan(Math.abs(slope));             // Einfallswinkel (Strahl senkrecht)
            const theta2 = Math.asin(Math.sin(theta1) / REFRACTIVE_INDEX); // Snell
            const travel = surface(x) * bezelHeight + thickness;   // Weg durchs Glas
            raw[i] = Math.tan(theta1 - theta2) * travel * strength;
        }

        let max = 0;
        for (let i = 0; i < SAMPLES; i++) if (raw[i] > max) max = raw[i];
        const lut = new Float32Array(SAMPLES);
        for (let i = 0; i < SAMPLES; i++) lut[i] = max > 0 ? raw[i] / max : 0;

        const profile = { lut, max };
        profileCache.set(key, profile);
        return profile;
    }

    /* ── Displacement-Map (Rounded-Rect, beliebige Größe) ──────── */

    function buildMap(w, h, radius, bezel, profile) {
        const s = Math.min(1, MAX_MAP_SIDE / Math.max(w, h));
        const mw = Math.max(2, Math.round(w * s));
        const mh = Math.max(2, Math.round(h * s));
        const canvas = document.createElement('canvas');
        canvas.width = mw;
        canvas.height = mh;
        const ctx = canvas.getContext('2d');
        const img = ctx.createImageData(mw, mh);
        const px = img.data;

        const hx = w / 2, hy = h / 2;
        const ix = hx - radius, iy = hy - radius;
        const { lut } = profile;

        for (let y = 0; y < mh; y++) {
            for (let x = 0; x < mw; x++) {
                const X = (x + 0.5) / s - hx;
                const Y = (y + 0.5) / s - hy;
                const qx = Math.abs(X) - ix;
                const qy = Math.abs(Y) - iy;

                // Signed distance zum Rounded-Rect + Gradient
                let sdf, gx, gy;
                if (qx > 0 && qy > 0) {
                    const l = Math.hypot(qx, qy) || 1;
                    sdf = l - radius;
                    gx = (qx / l) * Math.sign(X);
                    gy = (qy / l) * Math.sign(Y);
                } else if (qx > qy) {
                    sdf = qx - radius; gx = Math.sign(X); gy = 0;
                } else {
                    sdf = qy - radius; gx = 0; gy = Math.sign(Y);
                }

                const depth = -sdf; // Abstand zum Rand, nach innen
                let r = 128, g = 128;
                if (depth >= 0 && depth < bezel) {
                    const f = (depth / bezel) * (SAMPLES - 1);
                    const i0 = Math.floor(f);
                    const i1 = Math.min(SAMPLES - 1, i0 + 1);
                    const m = lut[i0] + (lut[i1] - lut[i0]) * (f - i0);
                    // Konvex → Strahlen werden zur Mitte hin gebrochen
                    r = 128 - gx * m * 127;
                    g = 128 - gy * m * 127;
                }
                const o = (y * mw + x) * 4;
                px[o] = r; px[o + 1] = g; px[o + 2] = 128; px[o + 3] = 255;
            }
        }
        ctx.putImageData(img, 0, 0);
        return canvas.toDataURL('image/png');
    }

    /* ── SVG-Filter-Verwaltung ─────────────────────────────────── */

    let defs = null;
    let filterCounter = 0;
    const filters = new Map(); // key -> { id, node, refs }

    function ensureDefs() {
        if (defs && defs.isConnected) return defs;
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('width', '0');
        svg.setAttribute('height', '0');
        svg.style.cssText = 'position:absolute!important;width:0;height:0;overflow:hidden;pointer-events:none;';
        defs = document.createElementNS(SVG_NS, 'defs');
        svg.appendChild(defs);
        document.body.appendChild(svg);
        return defs;
    }

    function acquireFilter(w, h, radius, bezel, strength) {
        const key = [w, h, Math.round(radius), Math.round(bezel), strength].join('x');
        let entry = filters.get(key);
        if (!entry) {
            const profile = getProfile(bezel, strength);
            const id = 'lg-refract-' + (++filterCounter);
            const node = document.createElementNS(SVG_NS, 'filter');
            node.setAttribute('id', id);
            node.setAttribute('filterUnits', 'userSpaceOnUse');
            node.setAttribute('primitiveUnits', 'userSpaceOnUse');
            node.setAttribute('x', '0');
            node.setAttribute('y', '0');
            node.setAttribute('width', String(w));
            node.setAttribute('height', String(h));
            node.setAttribute('color-interpolation-filters', 'sRGB');

            const feImage = document.createElementNS(SVG_NS, 'feImage');
            feImage.setAttribute('href', buildMap(w, h, radius, bezel, profile));
            feImage.setAttribute('x', '0');
            feImage.setAttribute('y', '0');
            feImage.setAttribute('width', String(w));
            feImage.setAttribute('height', String(h));
            feImage.setAttribute('preserveAspectRatio', 'none');
            feImage.setAttribute('result', 'map');

            // 8 Bit: 255 → +0.5·scale, daher scale = 2 · maxVerschiebung
            const disp = document.createElementNS(SVG_NS, 'feDisplacementMap');
            disp.setAttribute('in', 'SourceGraphic');
            disp.setAttribute('in2', 'map');
            disp.setAttribute('scale', String(Math.round(profile.max * 2 * 10) / 10));
            disp.setAttribute('xChannelSelector', 'R');
            disp.setAttribute('yChannelSelector', 'G');

            node.append(feImage, disp);
            ensureDefs().appendChild(node);
            entry = { id, node, refs: 0 };
            filters.set(key, entry);
        }
        entry.refs++;
        return { key, entry };
    }

    function releaseFilter(key) {
        const entry = filters.get(key);
        if (entry) entry.refs = Math.max(0, entry.refs - 1);
        if (filters.size > CACHE_LIMIT) {
            for (const [k, e] of filters) {
                if (e.refs === 0) {
                    e.node.remove();
                    filters.delete(k);
                    if (filters.size <= CACHE_LIMIT * 0.75) break;
                }
            }
        }
    }

    /* ── Element-Tracking ──────────────────────────────────────── */

    const tracked = new Map(); // el -> { group, visible, key }
    let enabled = false;
    const dirty = new Set();
    let rafId = 0;
    let timerId = 0;

    function parseRadius(el, w, h) {
        const raw = getComputedStyle(el).borderTopLeftRadius || '0px';
        const first = raw.split(' ')[0];
        let r = parseFloat(first) || 0;
        if (first.endsWith('%')) r = (r / 100) * Math.min(w, h);
        return Math.min(r, Math.min(w, h) / 2);
    }

    function clear(el, state) {
        if (state.key) { releaseFilter(state.key); state.key = null; }
        el.style.removeProperty('--lg-refract');
    }

    function update(el) {
        const state = tracked.get(el);
        if (!state) return;

        if (!enabled || !state.visible) { clear(el, state); return; }

        const w = el.offsetWidth;
        const h = el.offsetHeight;
        const group = state.group;

        if (w < 28 || h < 28 || w * h > MAX_AREA || (!group.coarse && coarsePointer.matches)) {
            clear(el, state);
            return;
        }

        const radius = parseRadius(el, w, h);
        const bezel = Math.max(4, Math.min(group.bezel, Math.min(w, h) / 2 - 1));
        const next = acquireFilter(w, h, radius, bezel, group.strength);

        if (state.key) releaseFilter(state.key);
        state.key = next.key;
        el.style.setProperty('--lg-refract', 'url(#' + next.entry.id + ')');
    }

    function flush() {
        rafId = 0;
        dirty.forEach(update);
        dirty.clear();
    }

    function schedule(el, delay) {
        dirty.add(el);
        if (delay) {
            clearTimeout(timerId);
            timerId = setTimeout(() => { if (!rafId) rafId = requestAnimationFrame(flush); }, delay);
        } else if (!rafId) {
            rafId = requestAnimationFrame(flush);
        }
    }

    const resizeObserver = new ResizeObserver(entries => {
        entries.forEach(e => schedule(e.target, 90));
    });

    const intersectionObserver = new IntersectionObserver(entries => {
        entries.forEach(e => {
            const state = tracked.get(e.target);
            if (!state) return;
            state.visible = e.isIntersecting;
            schedule(e.target);
        });
    }, { rootMargin: '240px' });

    function track(el, group) {
        if (tracked.has(el)) return;
        tracked.set(el, { group, visible: false, key: null });
        resizeObserver.observe(el);
        intersectionObserver.observe(el);
    }

    function untrack(el) {
        const state = tracked.get(el);
        if (!state) return;
        clear(el, state);
        resizeObserver.unobserve(el);
        intersectionObserver.unobserve(el);
        tracked.delete(el);
    }

    function scan(scope) {
        GROUPS.forEach(group => {
            if (scope.nodeType === 1 && scope.matches(group.selector)) track(scope, group);
            scope.querySelectorAll(group.selector).forEach(el => track(el, group));
        });
    }

    const mutationObserver = new MutationObserver(mutations => {
        if (!enabled) return;
        for (const m of mutations) {
            m.addedNodes.forEach(node => { if (node.nodeType === 1) scan(node); });
            m.removedNodes.forEach(node => {
                if (node.nodeType !== 1) return;
                [...tracked.keys()].forEach(el => { if (!el.isConnected) untrack(el); });
            });
        }
    });

    /* ── Ein-/Ausschalten ──────────────────────────────────────── */

    function shouldRun() {
        return root.dataset.design === 'liquid' && !reduceTransparency.matches;
    }

    function enable() {
        if (enabled) return;
        enabled = true;
        root.setAttribute('data-lg-refraction', '');
        ensureDefs();
        scan(document.body);
        mutationObserver.observe(document.body, { childList: true, subtree: true });
    }

    function disable() {
        if (!enabled) return;
        enabled = false;
        mutationObserver.disconnect();
        [...tracked.keys()].forEach(untrack);
        root.removeAttribute('data-lg-refraction');
    }

    function sync() { shouldRun() ? enable() : disable(); }

    function init() {
        sync();
        new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-design'] });
        reduceTransparency.addEventListener?.('change', sync);
        coarsePointer.addEventListener?.('change', () => tracked.forEach((_, el) => schedule(el)));
    }

    if (document.body) init();
    else document.addEventListener('DOMContentLoaded', init, { once: true });
})();
