const KEEP_MS = 60 * 60 * 1000;
const LOOKUP_MS = 2 * 60 * 1000;
const MAX_KEPT = 20000;

function makeDeviceCache() {
    const kept = new Map();
    let lookups = [];

    function read(user) {
        const entry = kept.get(user);
        if (entry && Date.now() - entry.time >= KEEP_MS) {
            kept.delete(user);
            return undefined;
        }
        return entry?.devices;
    }

    function set(user, devices) {
        if (kept.size >= MAX_KEPT) {
            kept.clear();
        }
        kept.set(user, { devices, time: Date.now() });
        return true;
    }

    function del(user) {
        kept.delete(user);
        for (const { missing } of lookups) {
            missing.delete(user);
        }
    }

    function get(user) {
        const devices = read(user);
        if (devices?.length) {
            return devices;
        }
        del(user);
        return undefined;
    }

    function mget(users) {
        const found = {};
        const missing = new Set();
        for (const user of users) {
            const devices = read(user);
            if (devices) {
                found[user] = devices;
            } else {
                missing.add(user);
            }
        }
        if (missing.size) {
            lookups.push({ missing, time: Date.now() });
        }
        return found;
    }

    function mset(entries) {
        lookups = lookups.filter(({ time }) => Date.now() - time < LOOKUP_MS);
        const matching = entries.length ? lookups.filter(({ missing }) => entries.every(({ key }) => missing.has(key))) : [];
        for (const { key, value } of entries) {
            set(key, value);
        }
        if (matching.length === 1) {
            const [lookup] = matching;
            lookups = lookups.filter(item => item !== lookup);
            for (const user of lookup.missing) {
                if (!read(user)) {
                    set(user, []);
                }
            }
        }
        return true;
    }

    function flushAll() {
        kept.clear();
        lookups = [];
    }

    return { get, set, del, mget, mset, flushAll };
}

module.exports = { makeDeviceCache };
