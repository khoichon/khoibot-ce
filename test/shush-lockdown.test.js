const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.ENABLE_EXTRA_COMMANDS = "1";
process.env.EXTRAS_STATE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "extras-")), "state.json");
process.env.LOCKDOWN_STATE_FILE = path.join(os.tmpdir(), `khoibot-lockdown-test-${process.pid}.json`);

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

const BOT = { id: "6500000000@s.whatsapp.net", admin: "admin" };
const ANN = { id: "111111111@lid", phoneNumber: "6581111111@s.whatsapp.net" };
const BEN = { id: "222222222@lid", phoneNumber: "6582222222@s.whatsapp.net" };

let chats = 0;

function setup(t, settings = {}) {
    t.mock.method(fs, "writeFileSync", () => {});
    t.mock.method(fs, "renameSync", () => {});
    lockdown._test.setActive(false);
    t.after(() => lockdown._test.setActive(false));

    const chatId = `${5000 + ++chats}@g.us`;
    for (const [name, value] of Object.entries(settings)) {
        config.setGroupSetting(chatId, name, value);
    }
    const sent = [];
    const group = { participants: [BOT, ANN, BEN], onLookup: null, lookups: 0 };
    const sock = {
        user: { id: BOT.id },
        groupMetadata: async () => {
            group.lookups += 1;
            group.onLookup?.(group.lookups);
            return { participants: group.participants };
        },
        sendMessage: async (jid, content) => {
            sent.push(content);
            return { key: { id: "sent" } };
        }
    };
    const run = async (text, contextInfo) => {
        const msg = { key: { remoteJid: chatId, participant: "999999999@lid", id: "m" }, pushName: "Mod", message: { extendedTextMessage: { text, contextInfo } } };
        sent.length = 0;
        group.lookups = 0;
        await extras.handleCommand(sock, msg, { chatId, text, isGroup: true, trusted: true, groupAdmin: true, senderJid: "999999999@lid", commandPrefix: "!" });
        return sent.map(content => content.text).join("\n");
    };
    const flood = async () => {
        sent.length = 0;
        for (let i = 0; i < 4; i++) {
            await extras.spamCheck(sock, { key: { remoteJid: chatId, participant: ANN.id, id: `f${i}` }, message: { conversation: "hi" } }, { chatId, senderJid: ANN.id, trusted: false, groupAdmin: false });
        }
        return sent;
    };
    const muted = person => extras.isUserMuted(chatId, [person.id]);
    return { chatId, sock, sent, group, run, flood, muted };
}

test("unshush says who it could not find", async t => {
    const { group, run, muted } = setup(t);
    await run("!shush 6581111111 loud");
    await run("!shush 6582222222 loud");
    group.participants = [BOT, ANN, { id: BEN.id }];
    const said = await run("!unshush 6581111111, 6583333333");
    assert.match(said, /^Unshushed, but I couldn't find a shush for @6583333333\./);
    assert.equal(muted(ANN), false);
    assert.equal(muted(BEN), true);
    assert.equal(await run("!unshush 6581111111,6583333333"), "None of them are shushed.");
});

test("unshush takes numbers stuck together with a comma", async t => {
    const { run, muted } = setup(t);
    await run("!shush 6581111111 loud");
    await run("!shush 6582222222 loud");
    assert.equal(await run("!unshush 6581111111,6582222222"), "Unshushed. Their messages won't be deleted anymore.");
    assert.equal(muted(ANN) || muted(BEN), false);
});

test("the same person picked twice is not reported as missing", async t => {
    const { run } = setup(t);
    await run("!shush 6581111111 loud");
    assert.equal(await run("!unshush @111111111 6581111111", { mentionedJid: [ANN.id] }), "Unshushed. Their messages won't be deleted anymore.");
});

test("unshush with nobody picked still shows the usage", async t => {
    const { run } = setup(t);
    assert.match(await run("!unshush"), /^Say who to unshush/);
});

test("the mod log finds an unshush and unban by phone after the person left", async t => {
    const { group, run } = setup(t);
    await run("!shush 6581111111 loud");
    await run("!ban 6581111111");
    group.participants = [BOT, BEN];
    await run("!unshush", { participant: ANN.id });
    await run("!unban", { participant: ANN.id });
    const said = await run("!modlog 6581111111");
    assert.match(said, /: unshushed by Mod/);
    assert.match(said, /: unbanned by Mod/);
});

test("a lockdown that starts during a warning stops the shush", async t => {
    const { group, run, muted } = setup(t, { warnlimit: 1, warnaction: ["shush"] });
    group.onLookup = count => count === 2 && lockdown._test.setActive(true);
    const said = await run("!warn 6581111111 rude");
    assert.equal(said, "@111111111 has reached 1/1 warnings. I didn't shush them because lockdown is on.\nReason: rude");
    group.onLookup = null;
    lockdown._test.setActive(false);
    assert.equal(muted(ANN), false);
});

test("a flood during lockdown does not use up the antispam cooldown", async t => {
    const { flood, muted } = setup(t, { antispam: true, spammessages: 3, spamseconds: 60, spamaction: "shush" });
    lockdown._test.setActive(true);
    assert.equal((await flood()).filter(content => content.delete).length, 4);
    lockdown._test.setActive(false);
    assert.equal(muted(ANN), false);
    assert.equal((await flood()).filter(content => content.delete).length, 4);
    assert.equal(muted(ANN), true);
});

test("a lockdown that starts during the antispam lookup gives the cooldown back", async t => {
    const { group, flood, muted } = setup(t, { antispam: true, spammessages: 3, spamseconds: 60, spamaction: "shush" });
    group.onLookup = count => count === 2 && lockdown._test.setActive(true);
    await flood();
    group.onLookup = null;
    lockdown._test.setActive(false);
    assert.equal(muted(ANN), false);
    await flood();
    assert.equal(muted(ANN), true);
});

test("shushed spammers get kicked once enough of their messages wait", async t => {
    const cases = [
        ["kicked at the limit", { limit: 3 }, true],
        ["off by default", { limit: 0 }, false],
        ["not enough waiting", { limit: 5 }, false],
        ["admins", { limit: 3, ann: { admin: "admin" } }, false],
        ["trusted people", { limit: 3, trusted: true }, false],
        ["the bot isn't admin", { limit: 3, bot: { admin: null } }, false],
        ["lockdown", { limit: 3, locked: true }, false],
        ["unshushed in the meantime", { limit: 3, unshushed: true }, false]
    ];
    for (const [name, { limit, ann, bot, trusted, locked, unshushed }, kicks] of cases) {
        const { chatId, sock, sent, group, run } = setup(t, { kickshushspammers: limit });
        await run("!shush 6581111111 loud");
        group.participants = [{ ...BOT, ...bot }, { ...ANN, ...ann }, BEN];
        doc.trusted = trusted ? [ANN.phoneNumber] : [];
        if (unshushed) {
            await run("!unshush 6581111111");
        }
        lockdown._test.setActive(Boolean(locked));
        const removed = [];
        const waiting = [];
        const say = sock.sendMessage;
        sock.groupParticipantsUpdate = async (jid, people, action) => {
            removed.push([jid, action, ...people]);
            return people.map(() => ({ status: "200" }));
        };
        sock.sendMessage = (jid, content) => new Promise(resolve => waiting.push(() => resolve(content)));
        sent.length = 0;
        const flood = Array.from({ length: 4 }, (_, i) => extras.deleteShushed(sock, { key: { remoteJid: chatId, participant: ANN.id, id: String(i) } }));
        await new Promise(resolve => setImmediate(resolve));
        waiting.forEach(done => done());
        await Promise.all(flood);
        sock.sendMessage = say;
        doc.trusted = [];
        lockdown._test.setActive(false);
        assert.deepEqual(removed, kicks ? [[chatId, "remove", ANN.id]] : [], name);
        assert.equal(sent.length, 0, name);
        if (kicks) {
            assert.match(await run("!modlog 6581111111"), /spamming while shushed/);
        }
    }
});

test("shushed messages that get deleted in time never add up", async t => {
    const { chatId, sock, run } = setup(t, { kickshushspammers: 2 });
    await run("!shush 6581111111 loud");
    sock.groupParticipantsUpdate = () => assert.fail("kicked");
    for (let i = 0; i < 5; i++) {
        await extras.deleteShushed(sock, { key: { remoteJid: chatId, participant: ANN.id, id: String(i) } });
    }
});

test("stopping deletions ends a !delete that's halfway", async t => {
    const antiban = require("../antiban.js");
    const { rememberKey } = require("../utils.js");
    const { chatId, sock, sent, run } = setup(t);
    for (let i = 0; i < 5; i++) {
        rememberKey(chatId, { remoteJid: chatId, participant: ANN.id, id: String(i) });
    }
    const say = sock.sendMessage;
    sock.sendMessage = async (jid, content) => {
        const result = await say(jid, content);
        if (content.delete && sent.length === 2) {
            antiban.stopDeletions();
        }
        return result;
    };
    await run("!delete 5");
    assert.equal(sent.filter(content => content.delete).length, 2);
});

test("kickshushspammers loads the way it was saved", () => {
    const { normalizeGroupSettings } = require("../storage/normalize.js");
    const load = value => normalizeGroupSettings({ kickshushspammers: value }).settings.kickshushspammers;
    assert.deepEqual([undefined, 0, 1, 2, 10, 100, 101, "10"].map(load), [0, 0, 0, 2, 10, 100, 0, 0]);
});
