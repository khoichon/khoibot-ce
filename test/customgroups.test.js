const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createCipheriv, createHash, createHmac, randomBytes } = require("node:crypto");

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "customgroups-"));
process.env.EXTRA_TIMEZONE = "Asia/Singapore";
process.env.CUSTOMCOMMANDS_STATE_FILE = path.join(folder, "commands.json");
process.env.GROUPSTATS_STATE_FILE = path.join(folder, "stats.json");
process.env.LOCKDOWN_STATE_FILE = path.join(folder, "lockdown.json");

const G = "1@g.us";
const doc = { version: 1, trusted: ["900@lid"], enabledGroups: [G, "2@g.us"], groupSettings: {} };
const storePath = path.resolve(__dirname, "../storage/store.js");
require.cache[storePath] = { id: storePath, filename: storePath, loaded: true, exports: { getStoreDoc: () => doc, markDirty() {} } };

const config = require("../config.js");
const customcommands = require("../customcommands.js");
const groupstats = require("../groupstats.js");
const lockdown = require("../lockdown.js");

config.setCommunity(G, "50@g.us");

const ANN = { id: "100@lid", phoneNumber: "6581111111@s.whatsapp.net", name: "Ann" };
const BEN = { id: "200@lid", phoneNumber: "6582222222@s.whatsapp.net", name: "Ben" };
const MOD = { id: "300@lid", admin: "admin", name: "Mod" };
const BOSS = { id: "900@lid", name: "Boss" };
const BOT = { id: "999@lid", admin: null };
const { runSchedules, setClock, coolDown, saveNow } = customcommands._test;

function setup(t) {
    customcommands._test.reset();
    groupstats._test.reset();
    customcommands.everywhereCommand("true");
    BOT.admin = null;
    t.after(() => lockdown._test.setActive(false));
    const sent = [];
    let members = [ANN, BEN, MOD, BOSS, BOT];
    const sock = {
        user: { id: "6589999999:9@s.whatsapp.net", lid: "999:9@lid" },
        groupMetadata: async () => ({ subject: "Test", participants: members }),
        sendMessage: async (jid, content, options) => {
            sent.push({ jid, options, ...content });
            return { key: { id: options?.messageId || "sent" } };
        },
        ev: { emit() {} }
    };
    const shown = item => item.text ?? (item.react ? `[${item.react.text}]` : Object.keys(item).find(key => ["delete", "pin", "poll"].includes(key)));
    const messageOf = (who, text, { chatId = G, contextInfo, message } = {}) => ({
        key: { remoteJid: chatId, participant: who.id, participantAlt: who.phoneNumber, id: "m" },
        pushName: who.name,
        message: message || { extendedTextMessage: { text, contextInfo } }
    });
    const say = async (who, text, options = {}) => {
        sent.length = 0;
        coolDown();
        const msg = messageOf(who, text, options);
        const ctx = { chatId: msg.key.remoteJid, text, isGroup: true, trusted: who === BOSS, groupAdmin: who === MOD, commandPrefix: "!", builtIns: new Set(["coin"]) };
        customcommands.sawMessage(sock, msg, true);
        if (!await customcommands.fire(sock, msg, ctx)) {
            await customcommands.handleCommand(sock, msg, ctx);
        }
        return sent.map(shown).join("\n");
    };
    const add = async (script, name = "x", who = ANN) => assert.equal(await say(who, `!cmd add ${name}\n${script}`), "[✅]");
    const tick = async time => {
        sent.length = 0;
        await runSchedules(time);
        return sent.map(shown).join("\n");
    };
    return { sock, sent, say, add, tick, messageOf, setMembers: list => { members = list; } };
}

test("tags are per group labels and never give powers", async t => {
    const { say, add } = setup(t);
    await add("cmd knight:\n  add_tag(target, \"Knight\")\n  reply(tags(target))\ncmd who:\n  reply([tagged(\"knight\"), has_tag(caller, \"KNIGHT\"), is_admin(caller), is_trusted(caller)])\ncmd drop:\n  reply([remove_tag(caller, \"knight\"), remove_tag(caller, \"knight\"), tags(caller)])\ncmd evil:\n  reply(run(\"!trust 1\"))");
    const ben = { contextInfo: { mentionedJid: [BEN.phoneNumber] } };
    assert.equal(await say(ANN, "!knight", ben), "['Knight']");
    assert.equal(await say(ANN, "!knight", ben), "['Knight']");
    assert.equal(await say(BEN, "!who"), "[[@200], True, False, False]");
    assert.equal(await say(MOD, "!who"), "[[@200], False, True, False]");
    assert.equal(await say(BOSS, "!who"), "[[@200], False, False, True]");
    assert.equal(await say(BEN, "!drop"), "[True, False, []]");
    assert.equal(await say(BEN, "!who"), "[[], False, False, False]");
});

test("tag limits", async t => {
    const { say, add } = setup(t);
    await add("cmd many:\n  for n in range(11):\n    add_tag(caller, f\"t{n}\")\ncmd odd:\n  add_tag(caller, \"a-b\")\ncmd count:\n  reply(len(tags(caller)))");
    assert.equal(await say(BEN, "!many"), "");
    assert.equal(await say(BEN, "!count"), "0");
    assert.match(await say(BEN, "!cmd test x !many"), /can only have 10 tags/);
    assert.match(await say(BEN, "!cmd test x !odd"), /tags can only be letters/);
});

test("access can be everyone, admins or a tag", async t => {
    const { say, add } = setup(t);
    await add("cmd hey:\n  reply(\"yo\")\non \"secret\":\n  reply(\"shh\")", "hey");
    await add("cmd join:\n  add_tag(caller, \"Round Table\")", "join");
    assert.equal(await say(BEN, "!cmd access hey"), "hey works for everyone.");
    assert.equal(await say(BEN, "!cmd access hey admins"), "You need to be a group admin or trusted.");
    assert.equal(await say(BEN, "!hey"), "yo");
    assert.equal(await say(MOD, "!cmd access hey admins"), "[✅]");
    assert.equal(await say(BEN, "!hey"), "");
    assert.equal(await say(BEN, "secret"), "");
    assert.equal(await say(MOD, "!hey"), "yo");
    assert.equal(await say(BOSS, "secret"), "shh");
    assert.match(await say(BEN, "!cmd list"), /hey \(admins\): !hey/);
    assert.match(await say(BEN, "!cmd del hey"), /Only group admins/);
    assert.match(await say(BEN, "!cmd edit hey\ncmd hey:\n  reply(1)"), /Only group admins/);
    assert.equal(await say(MOD, "!cmd edit hey\ncmd hey:\n  reply(\"new\")"), "[✅]");
    assert.equal(await say(BEN, "!hey"), "");
    assert.equal(await say(MOD, "!cmd access hey tag Round Table"), "[✅]");
    assert.equal(await say(BEN, "!hey"), "");
    await say(BEN, "!join");
    assert.equal(await say(BEN, "!hey"), "new");
    for (const text of ["!cmd access hey tag", "!cmd access hey tag a-b", "!cmd access hey nobody", "!cmd access hey admins please"]) {
        assert.match(await say(MOD, text), /^Usage: !cmd access/, text);
    }
    assert.equal(await say(BOSS, "!cmd access hey everyone"), "[✅]");
    assert.equal(await say(ANN, "!hey"), "new");
    assert.match(await say(MOD, "!cmd access nope admins"), /nothing here called that/);
});

test("members and stats", async t => {
    const { sock, say, add, messageOf } = setup(t);
    await add("cmd stats:\n  reply([member_count(), group_name(), msg_count(target), joined_at(target), last_seen(target) == None])");
    await add("cmd top:\n  for person, count in top_chatters(2):\n    reply(f\"{name(person)} {count}\")\ncmd on:\n  reply(len(online_guess()))\ncmd rand:\n  reply(random_member() in members())", "top");
    const mod = { contextInfo: { mentionedJid: [MOD.id] } };
    assert.equal(await say(ANN, "!stats", mod), "[4, 'Test', 0, None, True]");
    for (let count = 0; count < 5; count++) {
        customcommands.sawMessage(sock, messageOf(MOD, "hi"), true);
    }
    customcommands.sawMessage(sock, messageOf(MOD, "hi"), false);
    customcommands.sawMessage(sock, { ...messageOf(MOD, "hi"), fromAi: true }, true);
    customcommands.sawMessage(sock, messageOf(MOD, "hi", { chatId: "7@g.us" }), true);
    customcommands.sawJoin(G, [MOD]);
    const now = Math.floor(Date.now() / 1000);
    assert.match(await say(ANN, "!stats", mod), new RegExp(`^\\[4, 'Test', 5, ${String(now).slice(0, 8)}\\d\\d, False\\]$`));
    assert.match(await say(ANN, "!top"), /^@100 5\n@300 5$/);
    assert.equal(await say(BEN, "!on"), "3");
    assert.equal(await say(BEN, "!rand"), "True");
    groupstats._test.saveNow();
    const saved = fs.readFileSync(process.env.GROUPSTATS_STATE_FILE, "utf8");
    assert.deepEqual(Object.keys(JSON.parse(saved)[G]["300@lid"]), ["count", "seen", "joined"]);
    groupstats._test.reload();
    assert.equal(groupstats.find(G, ["300@lid"]).count, 5);
});

test("nothing is counted while custom commands are off", t => {
    const { sock, messageOf } = setup(t);
    customcommands.everywhereCommand("false");
    customcommands.sawMessage(sock, messageOf(ANN, "hi"), true);
    customcommands.sawJoin(G, [ANN]);
    assert.equal(groupstats.find(G, [ANN.id]), null);
});

test("scripts can't give out phone numbers", async t => {
    const { say, add } = setup(t);
    await add("cmd leak:\n  reply(number(caller))");
    assert.equal(await say(BEN, "!leak"), "");
    assert.match(await say(BEN, "!cmd test x !leak"), /don't know what number is/);
});

test("pings stop at 5 people", async t => {
    const { sent, say, add, setMembers } = setup(t);
    setMembers([ANN, BOT, ...Array.from({ length: 30 }, (_, index) => ({ id: `${5000 + index}@lid` }))]);
    await add("cmd all:\n  reply(join(map(members(), mention), \" \"))\ncmd one:\n  reply(mention(caller))");
    await say(ANN, "!all");
    assert.equal(sent[0].mentions.length, 5);
    await say(ANN, "!one");
    assert.deepEqual(sent[0].mentions, [ANN.id]);
});

test("edit, delete and quote only touch messages scripts sent", async t => {
    const { sent, say, add } = setup(t);
    await add("cmd start:\n  m = reply(\"counting 0\")\n  set_group(\"m\", m)\ncmd more:\n  edit_own(get_group(\"m\"), \"counting 1\")\ncmd stop:\n  delete_own(get_group(\"m\"))\ncmd wipe:\n  reply([delete_own(message), delete_own(quoted), edit_own(quoted, \"hacked\")])\ncmd back:\n  reply_to(get_group(\"m\"), \"this one\")\ncmd keep:\n  set_group(\"z\", message)");
    await say(ANN, "!start");
    const { messageId } = sent[0].options;
    assert.ok(messageId);
    await say(BEN, "!more");
    assert.deepEqual([sent[0].text, sent[0].edit], ["counting 1", { remoteJid: G, fromMe: true, id: messageId }]);
    await say(BEN, "!back");
    assert.deepEqual([sent[0].options.quoted.key.id, sent[0].options.quoted.message], [messageId, { conversation: "counting 0" }]);
    await say(BEN, "!stop");
    assert.equal(sent[0].delete.id, messageId);
    const warning = { contextInfo: { stanzaId: "warning", participant: "999@lid", quotedMessage: { conversation: "You were warned" } } };
    assert.equal(await say(BEN, "!wipe", warning), "[False, False, False]");
    assert.match(await say(BEN, "!cmd test x !keep"), /bot's own messages can be saved/);
});

test("edits and polls go through the word filter", async t => {
    const { say, add } = setup(t);
    await add("cmd sneak:\n  m = reply(\"fine\")\n  edit_own(m, reverse(\"nrop\"))\n  send_poll(\"ok?\", [\"yes\", reverse(\"nrop\")])");
    assert.equal(await say(BEN, "!sneak"), "fine");
});

test("pins need the bot to be an admin", async t => {
    const { sent, say, add } = setup(t);
    await add("cmd keep:\n  pin(quoted)\ncmd twice:\n  pin(message)\n  pin(message)");
    const quote = { contextInfo: { stanzaId: "q1", participant: BEN.id, quotedMessage: { conversation: "rules" } } };
    assert.equal(await say(ANN, "!keep", quote), "");
    BOT.admin = "admin";
    assert.equal(await say(ANN, "!keep", quote), "pin");
    assert.deepEqual([sent[0].pin.id, sent[0].type], ["q1", 1]);
    assert.equal(await say(ANN, "!twice"), "");
});

test("quotes and media", async t => {
    const { say, add } = setup(t);
    await add("cmd look:\n  reply([quote_text(), quoted_sender(), has_media(), media_type()])");
    assert.equal(await say(ANN, "!look"), "[None, None, False, None]");
    const quoting = quotedMessage => ({ contextInfo: { stanzaId: "q", participant: BEN.id, quotedMessage } });
    assert.equal(await say(ANN, "!look", quoting({ conversation: "hello" })), "['hello', @200, False, None]");
    assert.equal(await say(ANN, "!look", quoting({ imageMessage: { caption: "cat" } })), "['cat', @200, True, 'image']");
    assert.equal(await say(ANN, "!look", quoting({ stickerMessage: { isAnimated: true } })), "[None, @200, True, 'sticker']");
    assert.equal(await say(ANN, "!look", quoting({ audioMessage: { ptt: true } })), "[None, @200, True, 'voice']");
});

function encryptVote(options, { secret, pollId, creator, voter }) {
    const hmac = (key, data) => createHmac("sha256", key).update(data).digest();
    const sign = Buffer.concat([Buffer.from(pollId + creator + voter + "Poll Vote"), Buffer.from([1])]);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", hmac(hmac(Buffer.alloc(32), secret), sign), iv);
    cipher.setAAD(Buffer.from(`${pollId}\u0000${voter}`));
    const plain = Buffer.concat(options.map(option => Buffer.concat([Buffer.from([10, 32]), createHash("sha256").update(option).digest()])));
    return { encPayload: Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]), encIv: iv };
}

test("polls count real votes", async t => {
    const { sock, sent, say, add, messageOf } = setup(t);
    await add("cmd ask:\n  set_group(\"poll\", send_poll(\"Lunch?\", [\"rice\", \"noodles\"]))\ncmd result:\n  reply(poll_results(get_group(\"poll\")))\ncmd bad:\n  send_poll(\"Lunch?\", [\"rice\", \"rice\"])\ncmd other:\n  reply(poll_results(message))");
    await say(ANN, "!ask");
    const { poll, options } = sent[0];
    assert.deepEqual([poll.name, poll.values, poll.selectableCount], ["Lunch?", ["rice", "noodles"], 1]);
    const vote = (who, picks, { secret = poll.messageSecret, id = options.messageId, voter = who.id } = {}) => {
        const message = { pollUpdateMessage: { pollCreationMessageKey: { id }, vote: encryptVote(picks, { secret, pollId: options.messageId, creator: "999@lid", voter }) } };
        customcommands.sawMessage(sock, messageOf(who, "", { message }), false);
    };
    assert.equal(await say(ANN, "!result"), "{'rice': 0, 'noodles': 0}");
    vote(ANN, ["rice"]);
    vote(BEN, ["rice"], { voter: BEN.phoneNumber });
    assert.equal(await say(ANN, "!result"), "{'rice': 2, 'noodles': 0}");
    vote(BEN, ["noodles"]);
    vote(MOD, ["rice"], { secret: randomBytes(32) });
    vote(MOD, ["rice"], { id: "constructor" });
    assert.equal(await say(ANN, "!result"), "{'rice': 1, 'noodles': 1}");
    vote(BEN, []);
    assert.equal(await say(ANN, "!result"), "{'rice': 1, 'noodles': 0}");
    assert.match(await say(ANN, "!cmd test x !bad"), /2 to 12 different options/);
    assert.match(await say(ANN, "!cmd test x !other"), /don't remember that poll/);
});

const MINUTE = 60 * 1000;

test("every counts from when the script was saved and skips what it missed", async t => {
    const { sock, sent, say, add, tick } = setup(t);
    await add("every \"30m\":\n  reply(\"drink water\")");
    const saved = Date.now();
    setClock(sock, saved);
    assert.equal(await tick(saved + 15 * 1000), "");
    setClock(sock, saved + 29 * MINUTE);
    assert.equal(await tick(saved + 30 * MINUTE + 5000), "drink water");
    assert.deepEqual([sent[0].jid, sent[0].options.priority, sent[0].options.quoted], [G, "low", undefined]);
    assert.equal(await tick(saved + 30 * MINUTE + 20000), "");
    assert.equal(await tick(saved + 60 * MINUTE + 5000), "");
    setClock(sock, saved + 89 * MINUTE);
    assert.equal(await tick(saved + 90 * MINUTE + 5000), "drink water");
    for (const turnOff of [() => customcommands.everywhereCommand("false"), () => lockdown._test.setActive(true), () => doc.enabledGroups.shift()]) {
        turnOff();
        setClock(sock, saved + 119 * MINUTE);
        assert.equal(await tick(saved + 120 * MINUTE + 5000), "");
        customcommands.everywhereCommand("true");
        lockdown._test.setActive(false);
    }
    doc.enabledGroups.unshift(G);
    assert.equal(await say(ANN, "!cmd list"), "Custom commands here:\n\u2010 x: every 30m");
});

test("at goes off once a day in singapore time", async t => {
    const { sock, add, tick } = setup(t);
    await add("at \"21:00\":\n  reply(\"night\")\nat \"00:00\":\n  reply(\"new day\")");
    const day = new Date(Date.now() + 48 * 60 * MINUTE).toISOString().slice(0, 10);
    const nine = Date.parse(`${day}T13:00:00Z`);
    setClock(sock, nine - 10000);
    assert.equal(await tick(nine - 1), "");
    assert.equal(await tick(nine + 14000), "night");
    assert.equal(await tick(nine + 29000), "");
    const midnight = Date.parse(`${day}T16:00:00Z`);
    setClock(sock, midnight - 5000);
    assert.equal(await tick(midnight + 10000), "new day");
});

test("schedules stay quiet, safe and few", async t => {
    const { sock, sent, say, add, tick } = setup(t);
    await add("every \"1h\":\n  if False:\n    reply(\"never\")\nevery \"1h\":\n  reply(caller)\n  run(\"!coin\")\nevery \"1h\":\n  react(\"🔥\")\nevery \"1h\":\n  reply(reverse(\"nrop\"))", "quiet");
    setClock(sock, Date.now() + 59 * MINUTE);
    assert.equal(await tick(Date.now() + 60 * MINUTE + 5000), "");
    assert.equal(sent.length, 0);
    assert.match(await say(ANN, "!cmd test quiet"), /every 1h\ndoes nothing\n\nevery 1h\nstopped, Line 6: run doesn't work in a schedule/);
    await add("at \"9am\":\n  reply(1)", "five");
    assert.match(await say(ANN, "!cmd add six\nat \"10am\":\n  reply(1)"), /only have 5 schedules, and there are already 5/);
    assert.equal(await say(ANN, "!cmd edit five\nat \"10am\":\n  reply(1)"), "[✅]");
    assert.match(await say(ANN, "!cmd add six -community\nat \"10am\":\n  reply(1)"), /only work in scripts for one group/);
    assert.match(await say(ANN, "!cmd add fast\nevery \"5m\":\n  reply(1)"), /30 minutes to 30 days/);
});

test("tags, access, polls and schedule times survive a restart", async t => {
    const { say, add } = setup(t);
    await add("cmd go:\n  add_tag(caller, \"Knight\")\n  set_group(\"p\", send_poll(\"ok?\", [\"a\", \"b\"]))\nevery \"2h\":\n  reply(1)", "go");
    await say(BEN, "!go");
    await say(MOD, "!cmd access go tag Knight");
    saveNow();
    const before = JSON.parse(fs.readFileSync(process.env.CUSTOMCOMMANDS_STATE_FILE, "utf8"));
    const file = require.resolve("../customcommands.js");
    const cached = require.cache[file];
    delete require.cache[file];
    const fresh = require("../customcommands.js");
    t.after(() => { require.cache[file] = cached; });
    fresh._test.saveNow();
    assert.deepEqual(JSON.parse(fs.readFileSync(process.env.CUSTOMCOMMANDS_STATE_FILE, "utf8")), before);
    assert.deepEqual(before.scripts[G].go.access, { tag: "Knight" });
    assert.deepEqual(before.tags[G], { "200@lid": ["Knight"] });
});
