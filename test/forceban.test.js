const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.EXTRAS_STATE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "extras-")), "state.json");

const config = require("../config.js");
const store = require("../storage/store.js");

store.getStoreDoc = () => ({ version: 1, trusted: ["6511112222@s.whatsapp.net"], enabledGroups: [], groupSettings: {} });
process.env.FORCE_BANNED = "";

const extras = require("../extras.js");

function run(text) {
    return extras.forceBanCommand(text.trim().split(/\s+/).slice(2));
}

function quietSaves(t) {
    t.mock.method(fs, "writeFileSync", () => {});
    t.mock.method(fs, "renameSync", () => {});
}

for (const [name, typed] of [
    ["plain digits", "6580420448"],
    ["the invisible mark from a pasted number", "\u202a6580420448"],
    ["marks on both sides", "\u202a+65 8042 0448\u202c"],
    ["isolate marks and a zero width space", "\u2068+65\u200b80420448\u2069"],
    ["no-break spaces and hyphens", "+65\u00a08042\u20110448"]
]) {
    test(`forceban takes a number with ${name}`, t => {
        quietSaves(t);
        assert.match(run(`!special forceban add ${typed}`), /^Force banned 6580420448\./);
        assert.equal(extras.isForceBanned(["6580420448@s.whatsapp.net"]), true);
        assert.equal(run(`!special forceban remove ${typed}`), "Removed 6580420448 from the force banned list.");
        assert.equal(extras.isForceBanned(["6580420448@s.whatsapp.net"]), false);
    });
}

test("forceban still refuses things that are not a phone number", t => {
    quietSaves(t);
    for (const typed of ["", "123456", "1234567890123456", "65804abc20448", "\u202a\u202c", "@6580420448"]) {
        assert.match(run(`!special forceban add ${typed}`), /^Usage:/);
    }
});

test("a hidden mark does not get around the trusted check", t => {
    quietSaves(t);
    assert.equal(config.isTrusted("6511112222@s.whatsapp.net"), true);
    assert.equal(run("!special forceban add \u202a6511112222"), "Trusted users can't be force banned.");
});

test("blacklist takes a pasted number too", t => {
    quietSaves(t);
    assert.match(extras.blacklistCommand("1@g.us", ["add", "\u202a6580420448"]), /^Blacklisted 6580420448 /);
    assert.match(extras.blacklistCommand("1@g.us", ["remove", "6580420448"]), /^Took 6580420448 off/);
});
