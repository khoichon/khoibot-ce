const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.ENABLE_EXTRA_COMMANDS = "1";
process.env.EXTRAS_STATE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "linkaction-")), "state.json");
process.env.LOCKDOWN_STATE_FILE = path.join(os.tmpdir(), `khoibot-lockdown-link-${process.pid}.json`);

const doc = { version: 1, trusted: [], enabledGroups: [], groupSettings: {} };
const storePath = path.resolve(__dirname, "../storage/store.js");
require.cache[storePath] = {
    id: storePath,
    filename: storePath,
    loaded: true,
    exports: { getStoreDoc: () => doc, markDirty() {} }
};

const config = require("../config.js");
const lockdown = require("../lockdown.js");
const extras = require("../extras.js");
const { normalizeGroupSettings } = require("../storage/normalize.js");

const BOT = { id: "6500000000@s.whatsapp.net", admin: "admin" };
const ANN = { id: "111111111@lid", phoneNumber: "6581111111@s.whatsapp.net" };
const MOD = { id: "333333333@lid", admin: "admin" };

let chats = 0;

function setup(t, settings = {}) {
    t.mock.method(fs, "writeFileSync", () => {});
    t.mock.method(fs, "renameSync", () => {});
    lockdown._test.setActive(false);
    t.after(() => lockdown._test.setActive(false));
    const chatId = `${7000 + ++chats}@g.us`;
    for (const [name, value] of Object.entries(settings)) {
        config.setGroupSetting(chatId, name, value);
    }
    const sent = [];
    const removed = [];
    const sock = {
        user: { id: BOT.id },
        kickStatus: "200",
        groupMetadata: async () => ({ participants: [BOT, ANN, MOD] }),
        groupParticipantsUpdate: async (jid, people, action) => {
            removed.push([jid, action, ...people]);
            return people.map(() => ({ status: sock.kickStatus }));
        },
        sendMessage: async (jid, content) => sent.push(content)
    };
    const post = async (person = ANN, { quiet = false, isStaff = false } = {}) => {
        sent.length = 0;
        const handled = await extras.linkPosted(sock, chatId, person.id, { isStaff, quiet });
        return [handled, sent.map(content => content.text).join("\n")];
    };
    const banned = () => extras.isBanned(chatId, [ANN.phoneNumber]);
    const shushed = () => extras.isUserMuted(chatId, [ANN.phoneNumber]);
    return { chatId, sock, sent, removed, post, banned, shushed };
}

const REASON = "@111111111's message was deleted because links aren't allowed here";

test("linkaction does nothing extra until it's set", async t => {
    const { post, removed, banned, shushed } = setup(t);
    assert.deepEqual(await post(), [false, ""]);
    assert.equal(banned() || shushed(), false);
    assert.equal(removed.length, 0);
});

test("notify says why even when link blocking is quiet", async t => {
    const { post, sent, banned, shushed } = setup(t, { linkaction: "notify" });
    assert.deepEqual(await post(), [true, `${REASON}.`]);
    assert.deepEqual(sent[0].mentions, [ANN.id]);
    assert.deepEqual(await post(ANN, { quiet: true }), [true, `${REASON}.`]);
    assert.equal(banned() || shushed(), false);
});

test("shush, ban and kick only speak when link blocking does", async t => {
    const hour = 60 * 60 * 1000;
    for (const [settings, said] of [
        [{ linkaction: "shush" }, " and shushed."],
        [{ linkaction: "shush", linkduration: 2 * hour }, " and shushed for 2h."],
        [{ linkaction: "ban" }, " and banned from using the bot."],
        [{ linkaction: "ban", linkduration: hour }, " and banned from using the bot for 1h."],
        [{ linkaction: "kick" }, " and were removed from the group."]
    ]) {
        for (const quiet of [false, true]) {
            const { chatId, post, removed, banned, shushed } = setup(t, settings);
            assert.deepEqual(await post(ANN, { quiet }), [true, quiet ? "" : REASON + said]);
            assert.equal(shushed(), settings.linkaction === "shush");
            assert.equal(banned(), settings.linkaction === "ban");
            assert.deepEqual(removed, settings.linkaction === "kick" ? [[chatId, "remove", ANN.id]] : []);
        }
    }
});

test("a shush and a ban run out", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    const shush = setup(t, { linkaction: "shush", linkduration: 60000 });
    const ban = setup(t, { linkaction: "ban", linkduration: 60000 });
    await shush.post();
    await ban.post();
    t.mock.timers.tick(59999);
    assert.equal(shush.shushed() && ban.banned(), true);
    t.mock.timers.tick(1);
    assert.equal(shush.shushed() || ban.banned(), false);
});

test("admins and trusted people only ever get the message", async t => {
    for (const linkaction of ["shush", "ban", "kick"]) {
        const { post, removed, banned, shushed } = setup(t, { linkaction });
        assert.deepEqual(await post(ANN, { isStaff: true }), [false, ""]);
        assert.deepEqual(await post(MOD), [false, ""]);
        assert.equal(banned() || shushed() || removed.length > 0, false);
    }
    const { post } = setup(t, { linkaction: "notify" });
    assert.match((await post(MOD, { isStaff: true }))[1], /^@333333333's message was deleted/);
});

test("someone who is already banned isn't banned again", async t => {
    const { post } = setup(t, { linkaction: "ban" });
    assert.equal((await post())[0], true);
    assert.deepEqual(await post(), [false, ""]);
});

test("a kick that fails and a lockdown leave it at the delete", async t => {
    const kick = setup(t, { linkaction: "kick" });
    kick.sock.kickStatus = "403";
    assert.deepEqual(await kick.post(), [false, ""]);
    const { post, shushed } = setup(t, { linkaction: "shush" });
    lockdown._test.setActive(true);
    assert.deepEqual(await post(), [false, ""]);
    lockdown._test.setActive(false);
    assert.equal(shushed(), false);
});

test("linkaction loads the way it was saved", () => {
    const load = raw => {
        const { linkaction, linkduration } = normalizeGroupSettings(raw).settings;
        return [linkaction, linkduration];
    };
    assert.deepEqual(load({}), ["delete", 0]);
    assert.deepEqual(load({ linkaction: "ban", linkduration: 60000 }), ["ban", 60000]);
    assert.deepEqual(load({ linkaction: "explode", linkduration: -1 }), ["delete", 0]);
});
