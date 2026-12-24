import assert from "node:assert/strict";
import test from "node:test";
import { initializeOfflineStatus } from "../offline-status.mjs";

test("shows a Worker rate-limit 503 as a service failure, not device offline status", () => {
    const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const originalAddEventListener = globalThis.addEventListener;
    const handlers = new Map();
    const banner = { hidden: true, textContent: "", dataset: {} };

    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: { getElementById: id => id === "offline-status-banner" ? banner : null }
    });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
    globalThis.addEventListener = (name, callback) => handlers.set(name, callback);

    try {
        initializeOfflineStatus();
        handlers.get("portal:server-unavailable")({ detail: { status: 503, code: "RATE_LIMIT_UNAVAILABLE" } });

        assert.equal(banner.hidden, false);
        assert.match(banner.textContent, /Portal-Dienst gestört \(HTTP 503\)/);
        assert.equal(banner.dataset.state, "service-error");
        assert.doesNotMatch(banner.textContent, /Gerät offline/);
    } finally {
        if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
        else delete globalThis.document;
        if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
        else delete globalThis.navigator;
        if (originalAddEventListener) globalThis.addEventListener = originalAddEventListener;
        else delete globalThis.addEventListener;
    }
});

test("does not trust an initially offline navigator state without a failed portal request", () => {
    const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const originalAddEventListener = globalThis.addEventListener;
    const handlers = new Map();
    const banner = { hidden: true, textContent: "", dataset: {} };

    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: { getElementById: id => id === "offline-status-banner" ? banner : null }
    });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: false } });
    globalThis.addEventListener = (name, callback) => handlers.set(name, callback);

    try {
        initializeOfflineStatus();
        assert.equal(banner.hidden, true);

        handlers.get("portal:server-unavailable")({ detail: { status: 503, code: "RATE_LIMIT_UNAVAILABLE" } });
        assert.equal(banner.hidden, false);
        assert.match(banner.textContent, /Portal-Dienst gestört/);
        assert.doesNotMatch(banner.textContent, /Gerät offline/);
    } finally {
        if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
        else delete globalThis.document;
        if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
        else delete globalThis.navigator;
        if (originalAddEventListener) globalThis.addEventListener = originalAddEventListener;
        else delete globalThis.addEventListener;
    }
});

test("does not trust a browser offline hint until a portal request actually fails", () => {
    const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const originalAddEventListener = globalThis.addEventListener;
    const handlers = new Map();
    const banner = { hidden: true, textContent: "", dataset: {} };

    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: { getElementById: id => id === "offline-status-banner" ? banner : null }
    });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
    globalThis.addEventListener = (name, callback) => handlers.set(name, callback);

    try {
        initializeOfflineStatus();
        assert.equal(banner.hidden, true);
        Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: false } });
        handlers.get("offline")();
        assert.equal(banner.hidden, true);

        handlers.get("portal:server-unavailable")({ detail: { networkError: true } });
        assert.equal(banner.hidden, false);
        assert.match(banner.textContent, /^Gerät offline/);
        assert.equal(banner.dataset.state, "offline");
        handlers.get("online")();
        assert.equal(banner.hidden, true);
    } finally {
        if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
        else delete globalThis.document;
        if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
        else delete globalThis.navigator;
        if (originalAddEventListener) globalThis.addEventListener = originalAddEventListener;
        else delete globalThis.addEventListener;
    }
});

test("cached portal data and an offline browser hint alone do not claim the device is offline", () => {
    const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const originalAddEventListener = globalThis.addEventListener;
    const handlers = new Map();
    const banner = { hidden: true, textContent: "", dataset: {} };

    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: { getElementById: id => id === "offline-status-banner" ? banner : null }
    });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: false } });
    globalThis.addEventListener = (name, callback) => handlers.set(name, callback);

    try {
        initializeOfflineStatus();
        handlers.get("portal:offline-data")();

        assert.equal(banner.hidden, false);
        assert.equal(banner.dataset.state, "service-error");
        assert.doesNotMatch(banner.textContent, /Gerät offline/);
    } finally {
        if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
        else delete globalThis.document;
        if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
        else delete globalThis.navigator;
        if (originalAddEventListener) globalThis.addEventListener = originalAddEventListener;
        else delete globalThis.addEventListener;
    }
});

test("HTTP 404 remains a portal response even when Firefox reports the browser offline", () => {
    const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const originalAddEventListener = globalThis.addEventListener;
    const handlers = new Map();
    const banner = { hidden: true, textContent: "", dataset: {} };

    Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: { getElementById: id => id === "offline-status-banner" ? banner : null }
    });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: false } });
    globalThis.addEventListener = (name, callback) => handlers.set(name, callback);

    try {
        initializeOfflineStatus();
        handlers.get("portal:server-unavailable")({ detail: { status: 404 } });

        assert.equal(banner.dataset.state, "service-error");
        assert.match(banner.textContent, /HTTP 404/);
        assert.doesNotMatch(banner.textContent, /Gerät offline/);
    } finally {
        if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
        else delete globalThis.document;
        if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
        else delete globalThis.navigator;
        if (originalAddEventListener) globalThis.addEventListener = originalAddEventListener;
        else delete globalThis.addEventListener;
    }
});