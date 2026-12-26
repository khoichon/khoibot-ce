// ============================================================
// Config access layer
// ============================================================
// Reads and mutates the in-memory document owned by the
// write-behind store (storage/store.js), which handles
// persistence to whichever backend is configured. All exported
// functions stay synchronous — exactly as before.

const store = require("./storage/store");

const {
    defaultGroupSettings,
    normalizeGroupSettings,
    isValidBadwordlog,
    normalizeTrustId
} = require("./storage/normalize");


function getConfig() {
    return store.getStoreDoc();
}


// ============================================================
// Save after command execution
// ============================================================

function commandExecuted() {
    // Persistence is handled by the storage store's write-behind
    // flusher; nothing to do per message anymore. Kept for
    // compatibility with existing callers.
}


// ============================================================
// Trusted users
// ============================================================

function isTrusted(identifier) {

    if (!identifier) {
        return false;
    }

    return getConfig().trusted.includes(
        identifier
    );
}


function addTrusted(identifier) {

    if (!identifier) {
        return false;
    }

    const config = getConfig();

    if (
        config.trusted.includes(
            identifier
        )
    ) {
        return false;
    }


    config.trusted.push(
        identifier
    );

    store.markDirty({ immediate: true });

    return true;
}


function removeTrusted(identifier) {

    if (!identifier) {
        return false;
    }

    const config = getConfig();

    const oldLength =
        config.trusted.length;

    config.trusted =
        config.trusted.filter(
            id => id !== identifier
        );

    const changed =
        config.trusted.length !== oldLength;

    if (changed) {
        store.markDirty({ immediate: true });
    }

    return changed;
}


function getTrusted() {

    return [
        ...getConfig().trusted
    ];
}


// ============================================================
// Enabled groups
// ============================================================

function isGroupEnabled(groupId) {

    if (!groupId) {
        return false;
    }

    return getConfig().enabledGroups.includes(
        groupId
    );
}


function enableGroup(groupId) {

    if (!groupId) {
        return false;
    }

    const config = getConfig();

    if (
        config.enabledGroups.includes(
            groupId
        )
    ) {
        return false;
    }


    config.enabledGroups.push(
        groupId
    );

    store.markDirty({ immediate: true });

    return true;
}


function disableGroup(groupId) {

    if (!groupId) {
        return false;
    }

    const config = getConfig();

    const oldLength =
        config.enabledGroups.length;

    config.enabledGroups =
        config.enabledGroups.filter(
            id => id !== groupId
        );

    const changed =
        config.enabledGroups.length !== oldLength;

    if (changed) {
        store.markDirty({ immediate: true });
    }

    return changed;
}


function getEnabledGroups() {

    return [
        ...getConfig().enabledGroups
    ];
}


function getConfigSnapshot() {

    return structuredClone(
        getConfig()
    );
}


// ============================================================
// Group settings
// ============================================================

function getGroupSettings(groupId) {

    if (!groupId) {
        return {};
    }

    const config = getConfig();

    // Normalize the stored settings (backfilling defaults and
    // repairing old data) and only flag a write when something
    // actually changed — steady-state reads write nothing.
    //
    // Note: returns the live object, as it always has; use
    // getConfigSnapshot() for a deep copy.
    const { settings, changed } =
        normalizeGroupSettings(
            config.groupSettings[groupId]
        );

    config.groupSettings[groupId] = settings;

    if (changed) {
        store.markDirty();
    }

    return settings;
}


const LOCAL_ONLY = new Set([
    "community",
    "communitywide",
    "localsettings",
    "trustedonly",
    "groupcooldown",
    "slowmode",
    "tags",
    "helpmenutries",
    "helpmenuused",
    "eggcounts",
    "raidmode",
    "raidsaved"
]);

function communityOf(groupId) {

    if (!groupId || !groupId.endsWith("@g.us")) {
        return null;
    }

    const own = getGroupSettings(groupId);

    return own.communitywide && own.community ? own.community : null;
}

function scopeOf(groupId) {

    return communityOf(groupId) || groupId;
}

function settingScope(groupId, setting) {

    if (LOCAL_ONLY.has(setting)) {
        return groupId;
    }

    const community = communityOf(groupId);

    if (!community) {
        return groupId;
    }

    return getGroupSettings(groupId).localsettings.includes(setting) ? groupId : community;
}

function isLocalOnly(setting) {

    return LOCAL_ONLY.has(setting);
}

function seedCommunity(groupId, communityJid) {

    const config = getConfig();
    const own = getGroupSettings(groupId);

    if (!config.groupSettings[communityJid]) {
        const copy = JSON.parse(JSON.stringify(own));
        for (const key of LOCAL_ONLY) {
            delete copy[key];
        }
        config.groupSettings[communityJid] = copy;
        return;
    }

    const shared = getGroupSettings(communityJid);
    const keep = new Set(own.localsettings);

    for (const key of Object.keys(own)) {
        if (LOCAL_ONLY.has(key)) {
            continue;
        }
        if (JSON.stringify(own[key]) !== JSON.stringify(shared[key])) {
            keep.add(key);
        }
    }

    own.localsettings = [...keep];
}

function setCommunity(groupId, communityJid) {

    if (!groupId || !groupId.endsWith("@g.us")) {
        return false;
    }

    const current = getGroupSettings(groupId).community;
    const next =
        typeof communityJid === "string" &&
        communityJid.endsWith("@g.us") &&
        communityJid !== groupId
            ? communityJid
            : null;

    if (current === next) {
        return false;
    }

    if (next) {
        seedCommunity(groupId, next);
    }

    getGroupSettings(groupId).community = next;
    store.markDirty({ immediate: true });

    return true;
}

function setLocalSetting(groupId, keys, local) {

    const values = {};

    for (const key of keys) {
        values[key] = JSON.parse(JSON.stringify(getGroupSetting(groupId, key) ?? null));
    }

    const own = getGroupSettings(groupId);
    const list = new Set(own.localsettings);

    for (const key of keys) {
        if (local) {
            if (!list.has(key)) {
                own[key] = values[key];
                list.add(key);
            }
        } else {
            list.delete(key);
        }
    }

    own.localsettings = [...list];
    store.markDirty({ immediate: true });
}

function getEffectiveSettings(groupId) {

    const own = getGroupSettings(groupId);
    const result = {};

    for (const key of Object.keys(own)) {
        result[key] = getGroupSetting(groupId, key);
    }

    return result;
}

function getGroupSetting(
    groupId,
    setting
) {

    const settings =
        getGroupSettings(settingScope(groupId, setting));

    return settings[setting];
}


function setGroupSetting(
    groupId,
    setting,
    value
) {

    if (!groupId) {
        return false;
    }

    groupId = settingScope(groupId, setting);

    const config = getConfig();

    if (
        !config.groupSettings[groupId]
    ) {
        config.groupSettings[groupId] =
            defaultGroupSettings();
    }

    if (
        setting === "badwordlog" &&
        !isValidBadwordlog(value)
    ) {
        config.groupSettings[groupId].badwordlog = "info";
        store.markDirty({ immediate: true });
        return false;
    }

    config.groupSettings[groupId][setting] =
        value;

    store.markDirty({ immediate: true });

    return true;
}


function replaceEverywhere(setting, from, to) {

    for (const settings of Object.values(getConfig().groupSettings)) {
        if (settings?.[setting] === from) {
            settings[setting] = to;
        }
    }

    store.markDirty({ immediate: true });
}


// ============================================================
// Exports
// ============================================================

module.exports = {

    // Trusted users
    isTrusted,
    addTrusted,
    removeTrusted,
    getTrusted,
    normalizeTrustId,

    // Groups
    isGroupEnabled,
    enableGroup,
    disableGroup,
    getEnabledGroups,
    getConfigSnapshot,

    // Group settings
    getGroupSettings,
    getGroupSetting,
    setGroupSetting,
    getEffectiveSettings,
    communityOf,
    scopeOf,
    setCommunity,
    setLocalSetting,
    replaceEverywhere,
    isLocalOnly,

    // Persistence
    commandExecuted
};
