const DELETED = Symbol("deleted");

function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function isTransform(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value) && typeof value.__neonFieldTransform === "string";
}

function resolveValue(value, previous, commitTime) {
    if (isTransform(value)) {
        switch (value.__neonFieldTransform) {
            case "serverTimestamp":
                return commitTime;
            case "deleteField":
                return DELETED;
            case "increment":
                if (!Number.isFinite(value.amount)) throw new TypeError("increment benötigt eine endliche Zahl");
                return (typeof previous === "number" ? previous : 0) + value.amount;
            case "arrayUnion": {
                if (!Array.isArray(value.values)) throw new TypeError("arrayUnion benötigt eine Werteliste");
                const result = Array.isArray(previous) ? clone(previous) : [];
                for (const item of value.values) {
                    if (!result.some(existing => JSON.stringify(existing) === JSON.stringify(item))) result.push(clone(item));
                }
                return result;
            }
            case "arrayRemove": {
                if (!Array.isArray(value.values)) throw new TypeError("arrayRemove benötigt eine Werteliste");
                return (Array.isArray(previous) ? previous : []).filter(existing => !value.values.some(item => JSON.stringify(existing) === JSON.stringify(item)));
            }
            default:
                throw new TypeError("Unbekannte Firestore-Feldoperation");
        }
    }
    if (Array.isArray(value)) return value.map(item => {
        const resolved = resolveValue(item, undefined, commitTime);
        if (resolved === DELETED) throw new TypeError("deleteField ist innerhalb eines Arrays nicht zulässig");
        return resolved;
    });
    if (value !== null && typeof value === "object") {
        const result = {};
        for (const [key, child] of Object.entries(value)) {
            const resolved = resolveValue(child, previous?.[key], commitTime);
            if (resolved !== DELETED) result[key] = resolved;
        }
        return result;
    }
    return value;
}

function mergeObjects(previous, patch, commitTime) {
    const result = isPlainObject(previous) ? clone(previous) : {};
    for (const [key, value] of Object.entries(patch)) {
        if (isTransform(value) && value.__neonFieldTransform === "deleteField") {
            delete result[key];
            continue;
        }
        if (isPlainObject(value) && isPlainObject(result[key])) {
            result[key] = mergeObjects(result[key], value, commitTime);
            continue;
        }
        const resolved = resolveValue(value, result[key], commitTime);
        if (resolved === DELETED) delete result[key];
        else result[key] = resolved;
    }
    return result;
}

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value) && !isTransform(value);
}

function setFieldAtPath(result, fieldPath, value, commitTime) {
    const segments = fieldPath.split(".");
    if (segments.some(segment => !segment)) throw new TypeError("Ungültiger Firestore-Feldpfad");
    let target = result;
    for (const segment of segments.slice(0, -1)) {
        if (!isPlainObject(target[segment])) target[segment] = {};
        target = target[segment];
    }
    const key = segments.at(-1);
    const resolved = resolveValue(value, target[key], commitTime);
    if (resolved === DELETED) delete target[key];
    else target[key] = resolved;
}

export function applyPortalWrite(write, existingData, commitTime = new Date().toISOString()) {
    if (write.type === "delete") return null;
    if (!write.data || typeof write.data !== "object" || Array.isArray(write.data)) {
        throw new TypeError("Dokumentdaten müssen ein Objekt sein");
    }
    if (write.type === "set") {
        return write.merge ? mergeObjects(existingData, write.data, commitTime) : resolveValue(write.data, undefined, commitTime);
    }
    if (write.type === "update") {
        if (!isPlainObject(existingData)) throw Object.assign(new Error("Das Dokument existiert nicht."), { statusCode: 404 });
        const result = clone(existingData);
        for (const [fieldPath, value] of Object.entries(write.data)) setFieldAtPath(result, fieldPath, value, commitTime);
        return result;
    }
    throw new TypeError("Ungültiger Firestore-Schreibtyp");
}