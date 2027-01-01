const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("node:events");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "adminlog-"));
process.env.ADMINLOG_STATE_FILE = path.join(folder, "adminlog-state.json");
process.env.NO_COLOR = "1";
test.after(() => fs.rmSync(folder, { recursive: true, force: true }));

const doc = { version: 1, trusted: [], enabledGroups: [], groupSettings: {} };
const storePath = path.resolve(__dirname, "../storage/store.js");
require.cache[storePath] = {
    id: storePath,
    filename: storePath,
    loaded: true,
    exports: { getStoreDoc: () => doc, markDirty() {} }
};

const config = require("../config.js");
const logging = require("../logging.js");
const adminlog = require("../adminlog.js");

const ALEX = { id: "11@lid", phoneNumber: "6591110001@s.whatsapp.net" };
const SAM = { id: "22@lid", phoneNumber: "6591110002@s.whatsapp.net" };
const KIM = { id: "33@lid", phoneNumber: "6591110003@s.whatsapp.net" };
const GHOST = { id: "987654321098765@lid" };

logging.rememberName({ key: { participant: ALEX.id }, pushName: "Alex" });
logging.rememberName({ key: { participant: SAM.id }, pushName: "Sam" });

let count = 0;

function setup() {
    count++;
    const [group, news, parent] = ["1", "2", "3"].map(start => `${start}00${count}@g.us`);
    const groups = {
        [group]: { subject: "Some Group", linkedParent: parent, participants: [ALEX, SAM, KIM] },
        [news]: { subject: "Some Community", linkedParent: parent, isCommunityAnnounce: true, participants: [ALEX, SAM, KIM] },
        [parent]: { subject: "Some Community", isCommunity: true, participants: [ALEX] }
    };
    const sock = {
        ev: new EventEmitter(),
        ws: new EventEmitter(),
        sent: 0,
        sendMessage: async () => { sock.sent++; },
        groupMetadata: async id => {
            if (!groups[id]) {
                throw new Error("nope");
            }
            return groups[id];
        }
    };
    logging.watchAdmins(sock, adminlog.record);

    const change = (id, action, participants, author = ALEX) => sock.ev.emit("group-participants.update", {
        id, action, participants, author: author?.id, authorPn: author?.phoneNumber
    });
    const linked = (action, participants, attrs = { jid: parent }) => sock.ws.emit(`CB:notification,,linked_group_${action}`, {
        tag: "notification",
        attrs: { from: news, type: "w:gp2", participant: ALEX.id, participant_pn: ALEX.phoneNumber },
        content: [{
            tag: `linked_group_${action}`,
            attrs,
            content: participants.map(person => ({ tag: "participant", attrs: { jid: person.id, ...(person.phoneNumber ? { phone_number: person.phoneNumber } : {}) } }))
        }]
    });
    return { sock, group, news, parent, change, linked };
}

async function linesFrom(work, env = {}) {
    const old = { ...process.env };
    Object.assign(process.env, { ENABLE_BETTER_LOGGING: "1" }, env);
    const lines = [];
    const original = console.log;
    console.log = line => lines.push(line);
    try {
        await work();
        await new Promise(resolve => setTimeout(resolve, 20));
    } finally {
        console.log = original;
        process.env = old;
    }
    return lines.map(line => {
        assert.match(line, /^\[\d\d\/\d\d\/\d\d \d\d:\d\d:\d\d\] \[admin\] /);
        assert.doesNotMatch(line, /lid|987654321098765|undefined|null/);
        return line.slice(20 + "[admin] ".length);
    });
}

test("group admin changes get a line each, in order", async () => {
    const { sock, group, change } = setup();
    const lines = await linesFrom(() => {
        change(group, "promote", [SAM]);
        change(group, "demote", [SAM]);
        change(group, "promote", [SAM]);
        change(group, "add", [KIM]);
    });
    assert.deepEqual(lines, [
        "<GRP: Some Group> Alex made Sam admin",
        "<GRP: Some Group> Alex removed Sam as admin",
        "<GRP: Some Group> Alex made Sam admin"
    ]);
    assert.equal(sock.sent, 0);
});

test("several people in one change all show up", async () => {
    const { group, change } = setup();
    assert.deepEqual(await linesFrom(() => change(group, "promote", [SAM, KIM, GHOST])), [
        "<GRP: Some Group> Alex made Sam admin",
        "<GRP: Some Group> Alex made +6591110003 admin",
        "<GRP: Some Group> Alex made someone admin"
    ]);
});

test("a community change is logged once however many ways it arrives", async () => {
    const { news, parent, change, linked } = setup();
    assert.deepEqual(await linesFrom(() => {
        linked("promote", [SAM]);
        change(parent, "promote", [SAM]);
        change(news, "promote", [SAM]);
        linked("promote", [SAM]);
        linked("demote", [SAM]);
        change(parent, "demote", [SAM]);
    }), [
        "<COMMUNITY: Some Community> Alex made Sam community admin",
        "<COMMUNITY: Some Community> Alex removed Sam as community admin"
    ]);
});

test("a linked change without the community id still finds it", async () => {
    const { linked } = setup();
    assert.deepEqual(await linesFrom(() => linked("promote", [SAM], {})), ["<COMMUNITY: Some Community> Alex made Sam community admin"]);
});

test("the same person made admin in a group and in its community gets both lines", async () => {
    const { group, change, linked } = setup();
    const lines = await linesFrom(() => {
        linked("promote", [SAM]);
        change(group, "promote", [SAM]);
    });
    assert.equal(lines.length, 2);
});

test("a number missing from the change comes from the member list", async () => {
    const { group, change } = setup();
    assert.deepEqual(await linesFrom(() => change(group, "promote", [{ id: KIM.id }], null)), ["<GRP: Some Group> someone made +6591110003 admin"]);
});

test("the show settings are followed and a lid never gets out", async () => {
    const run = env => {
        const { group, change } = setup();
        return linesFrom(() => change(group, "promote", [SAM]), env);
    };
    assert.deepEqual(await run({ ENABLE_SHOW_NAME: "0" }), ["<GRP: Some Group> +6591110001 made +6591110002 admin"]);
    assert.deepEqual(await run({ ENABLE_SHOW_NAME: "0", ENABLE_SHOW_PH: "0" }), ["<GRP: Some Group> someone made someone admin"]);
    assert.deepEqual(await run({ ENABLE_SHOW_GRP: "0" }), ["<GRP> Alex made Sam admin"]);
    const { linked } = setup();
    assert.deepEqual(await linesFrom(() => linked("promote", [SAM]), { ENABLE_SHOW_GRP: "0" }), ["<COMMUNITY> Alex made Sam community admin"]);
});

test("an odd or failing change never breaks the next one", async () => {
    const { group, change, sock } = setup();
    assert.deepEqual(await linesFrom(() => {
        sock.ws.emit("CB:notification,,linked_group_promote", { attrs: { from: "5@g.us" }, content: [{ tag: "linked_group_promote", attrs: {} }] });
        change("404@g.us", "promote", [SAM]);
        change(group, "promote", [SAM]);
    }), ["<GRP: 404@g.us> Alex made Sam admin", "<GRP: Some Group> Alex made Sam admin"]);
});

async function ask(chatId, text = "!adminlog", more = {}) {
    const sent = [];
    const sock = { sendMessage: async (jid, content) => { sent.push(content); } };
    const msg = { key: { remoteJid: chatId, id: "x" } };
    const handled = await adminlog.handleCommand(sock, msg, { chatId, text, isGroup: true, trusted: false, groupAdmin: true, commandPrefix: "!", ...more });
    assert.ok(sent.length <= 1);
    assert.ok(!sent[0]?.mentions);
    return handled ? sent[0].text : null;
}

test("!adminlog shows this group's changes and its community's, newest last", async () => {
    const { group, change, linked, parent } = setup();
    const other = setup();
    config.getGroupSettings(group).community = parent;
    await linesFrom(async () => {
        change(group, "promote", [SAM]);
        await new Promise(resolve => setTimeout(resolve, 5));
        linked("promote", [GHOST]);
        await new Promise(resolve => setTimeout(resolve, 5));
        change(group, "demote", [SAM]);
        other.change(other.group, "promote", [KIM]);
    });
    const stamp = String.raw`\[\d\d/\d\d/\d\d \d\d:\d\d:\d\d\]`;
    assert.match(await ask(group), new RegExp(`^Last 3 admin changes:\n\n${stamp} Alex made Sam admin\n${stamp} Alex made someone community admin\n${stamp} Alex removed Sam as admin$`));
    assert.match(await ask(group, "!adminlog 1"), new RegExp(`^Last 1 admin change:\n\n${stamp} Alex removed Sam as admin$`));
    assert.match(await ask(other.group), /^Last 1 admin change:/);
});

test("!adminlog is for admins and trusted people in groups", async () => {
    const { group } = setup();
    assert.equal(await ask(group), "I haven't seen any admin changes here yet.");
    assert.equal(await ask(group, "!adminlog", { groupAdmin: false }), "You need to be a group admin or trusted.");
    assert.equal(await ask(group, "!adminlog", { groupAdmin: false, trusted: true }), "I haven't seen any admin changes here yet.");
    assert.equal(await ask(group, "!adminlog", { isGroup: false }), "!adminlog only works in groups.");
    assert.equal(await ask(group, "!adminlog 26"), "Usage: !adminlog [1-25]");
    assert.equal(await ask(group, "!deletelog"), null);
});

test("the last 50 changes per group survive a restart", async () => {
    const { group } = setup();
    for (let i = 0; i < 60; i++) {
        adminlog.record(group, { author: "Alex", person: `Person ${i}`, action: "promote", community: false, date: new Date(1e12 + i * 1000) });
    }
    await new Promise(resolve => setTimeout(resolve, 1800));
    const saved = JSON.parse(fs.readFileSync(process.env.ADMINLOG_STATE_FILE, "utf8"));
    assert.equal(saved[group].length, 50);
    const script = `
        const sock = { sendMessage: async (jid, content) => console.log(content.text) };
        require("./adminlog.js").handleCommand(sock, { key: {} }, { chatId: ${JSON.stringify(group)}, text: "!adminlog 2", isGroup: true, trusted: true, commandPrefix: "!" });
    `;
    const stub = `const s = require.resolve("./storage/store.js"); require.cache[s] = { id: s, filename: s, loaded: true, exports: { getStoreDoc: () => ({ version: 1, trusted: [], enabledGroups: [], groupSettings: {} }), markDirty() {} } };`;
    const shown = execFileSync(process.execPath, ["-e", stub + script], { cwd: path.resolve(__dirname, ".."), encoding: "utf8" });
    assert.match(shown, /^Last 2 admin changes:\n\n.* Alex made Person 58 admin\n.* Alex made Person 59 admin\n$/);
});
