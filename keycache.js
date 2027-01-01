const KEEP_MS = 60 * 60 * 1000;
const MAX_KEPT = 20000;

function copyOf(value) {
    if (Array.isArray(value)) {
        return value.map(copyOf);
    }
    if (!value || Object.getPrototypeOf(value) !== Object.prototype) {
        return value;
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyOf(item)]));
}

function makeKeyCache() {
    const kept = new Map();
    return {
        get(id) {
            const entry = kept.get(id);
            if (entry && Date.now() - entry.time >= KEEP_MS) {
                kept.delete(id);
                return undefined;
            }
            return copyOf(entry?.value);
        },
        set(id, value) {
            if (kept.size >= MAX_KEPT) {
                kept.clear();
            }
            kept.set(id, { value: copyOf(value), time: Date.now() });
            return true;
        },
        del: id => kept.delete(id),
        flushAll: () => kept.clear()
    };
}

module.exports = { makeKeyCache };
