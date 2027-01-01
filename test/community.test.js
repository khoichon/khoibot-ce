const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const doc = { version: 1, trusted: [], enabledGroups: [], groupSettings: {} };
const storePath = path.resolve(__dirname, "../storage/store.js");
require.cache[storePath] = {
    id: storePath,
    filename: storePath,
    loaded: true,
    exports: { getStoreDoc: () => doc, markDirty() {} }
};

const config = require("../config.js");

const COMMUNITY = "900@g.us";
const FIRST = "100@g.us";
const SECOND = "200@g.us";
const LONE = "300@g.us";

test("a group outside a community keeps its own settings", () => {
    config.setGroupSetting(LONE, "gamesenabled", false);
    assert.equal(config.scopeOf(LONE), LONE);
    assert.equal(config.getGroupSetting(LONE, "gamesenabled"), false);
});

test("the first group in a community seeds the shared settings", () => {
    config.setGroupSetting(FIRST, "antibadword", true);
    config.setCommunity(FIRST, COMMUNITY);
    assert.equal(config.scopeOf(FIRST), COMMUNITY);
    assert.equal(config.getGroupSetting(FIRST, "antibadword"), true);
    config.setGroupSetting(FIRST, "warnlimit", 5);
    assert.equal(config.getGroupSettings(COMMUNITY).warnlimit, 5);
});

test("a later group keeps the settings it already had different", () => {
    config.setGroupSetting(SECOND, "antibadword", false);
    config.setCommunity(SECOND, COMMUNITY);
    assert.equal(config.getGroupSetting(SECOND, "antibadword"), false);
    assert.equal(config.getGroupSetting(SECOND, "warnlimit"), 3);
    assert.ok(config.getGroupSettings(SECOND).localsettings.includes("antibadword"));
    config.setLocalSetting(SECOND, ["warnlimit"], false);
    config.setLocalSetting(SECOND, ["antibadword"], false);
    assert.equal(config.getGroupSetting(SECOND, "antibadword"), true);
    assert.equal(config.getGroupSetting(SECOND, "warnlimit"), 5);
});

test("a setting marked local stops following the community", () => {
    config.setLocalSetting(SECOND, ["gamesenabled"], true);
    config.setGroupSetting(SECOND, "gamesenabled", false);
    assert.equal(config.getGroupSetting(SECOND, "gamesenabled"), false);
    assert.equal(config.getGroupSetting(FIRST, "gamesenabled"), true);
});

test("per group settings never get shared", () => {
    config.setGroupSetting(FIRST, "trustedonly", true);
    assert.equal(config.getGroupSetting(SECOND, "trustedonly"), false);
    assert.equal(config.isLocalOnly("trustedonly"), true);
});

test("turning communitywide off goes back to the group's own values", () => {
    config.setGroupSetting(FIRST, "communitywide", false);
    assert.equal(config.scopeOf(FIRST), FIRST);
    config.setGroupSetting(FIRST, "communitywide", true);
    assert.equal(config.scopeOf(FIRST), COMMUNITY);
});

test("leaving the community goes back to the group's own values", () => {
    config.setCommunity(SECOND, null);
    assert.equal(config.scopeOf(SECOND), SECOND);
});

test("the quiet and loud delete settings load the way they were saved", () => {
    const { normalizeGroupSettings } = require("../storage/normalize.js");
    for (const [loud, quiet] of [["antibadword", "antibadwordnosay"], ["disablelinking", "disablelinkingnosay"]]) {
        for (const [a, b] of [[true, false], [false, true], [true, true], [false, false]]) {
            const { settings } = normalizeGroupSettings({ [loud]: a, [quiet]: b });
            assert.equal(settings[loud], a);
            assert.equal(settings[quiet], b);
        }
    }
});

test("the help lists the renamed !mod settings", () => {
    const { modSettings } = require("../help.js");
    const names = modSettings(true).map(line => line.split(" ")[0]);
    for (const name of ["antibadword", "antibadwordsay", "disablelinking", "disablelinkingsay"]) {
        assert.ok(names.includes(name));
    }
    assert.ok(!names.some(name => name.endsWith("nosay")));
});
