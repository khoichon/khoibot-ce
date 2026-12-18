process.env.ENABLE_ANTIBAN = "1";
process.env.MESSAGE_DELAY_DEFAULT_MIN = "1";
process.env.MESSAGE_DELAY_DEFAULT_MAX = "1";
process.env.MESSAGE_SWITCH_GAP_DEFAULT_MIN = "3";
process.env.MESSAGE_SWITCH_GAP_DEFAULT_MAX = "3";
process.env.ANTIBAN_MAX_PER_MINUTE = "4";
process.env.ANTIBAN_MAX_PER_HOUR = "100";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const store = require("../storage/store.js");
const lockdown = require("../lockdown.js");

const BOSS = "6511112222@s.whatsapp.net";
store.getStoreDoc = () => ({ version: 1, trusted: [BOSS], enabledGroups: [], groupSettings: {} });

const antiban = require("../antiban.js");

let time = 0;

function setup(t, plus, { fail = () => null } = {}) {
    t.mock.method(fs, "writeFileSync", () => {});
    t.mock.method(fs, "renameSync", () => {});
    process.env.ENABLE_ANTIBAN_PLUS = plus ? "1" : "0";
    antiban._test.reset();
    time = 100000;
    antiban._test.setClock({
        now: () => time,
        sleep: ms => new Promise(resolve => setImmediate(() => { time += ms; resolve(); }))
    });
    const sock = { log: [], typing: 0 };
    sock.sendMessage = async (jid, content) => {
        const error = fail(content, sock);
        if (error) throw error;
        sock.log.push({ jid, text: content.text, at: time });
        return { key: { id: "x" } };
    };
    sock.sendPresenceUpdate = async () => { sock.typing++; };
    antiban.init(sock);
    return sock;
}

function command(text, who = BOSS, extra = {}) {
    return { quoted: { key: { remoteJid: "t@g.us", participant: who, id: "1" }, message: { conversation: text }, ...extra } };
}

function order(sock) {
    return sock.log.map(entry => entry.text);
}

async function race(sock, options) {
    await Promise.all([
        sock.sendMessage("a@g.us", { text: "a" }),
        sock.sendMessage("b@g.us", { text: "b" }),
        sock.sendMessage("t@g.us", { text: "mine" }, options)
    ]);
    return order(sock);
}

for (const plus of [false, true]) {
    const mode = plus ? "plus mode" : "normal mode";

    test(`${mode}: a reply to a trusted command goes out right away`, async t => {
        const sock = setup(t, plus);
        assert.deepEqual(await race(sock, command("!ping")), ["mine", "a", "b"]);
        assert.equal(sock.log[0].at, 100000);
    });

    test(`${mode}: captions and the other sender ids count too`, async t => {
        const sock = setup(t, plus);
        const quoted = { key: { remoteJid: "t@g.us", participant: "9@lid", participantAlt: BOSS }, message: { imageMessage: { caption: "!sticker" } } };
        assert.deepEqual(await race(sock, { quoted }), ["mine", "a", "b"]);
    });

    test(`${mode}: everyone else, normal chat and ai commands still queue`, async t => {
        for (const options of [command("!ping", "6599998888@s.whatsapp.net"), command("hello"), command("!joke", BOSS, { fromAi: true }), { ...command("!ping"), priority: "low" }, undefined]) {
            assert.deepEqual(await race(setup(t, plus), options), ["a", "b", "mine"]);
        }
    });

    test(`${mode}: trusted replies still respect the limit per minute`, async t => {
        const sock = setup(t, plus);
        await Promise.all([1, 2, 3, 4, 5].map(n => sock.sendMessage("t@g.us", { text: String(n) }, command("!ping"))));
        assert.equal(sock.log.filter(entry => entry.at === 100000).length, 4);
        assert.ok(sock.log[4].at >= 160000);
    });

    test(`${mode}: the next queued message keeps its gap after a trusted reply`, async t => {
        const sock = setup(t, plus);
        await sock.sendMessage("t@g.us", { text: "mine" }, command("!ping"));
        await sock.sendMessage("a@g.us", { text: "a" });
        assert.equal(sock.log[1].at - sock.log[0].at, 4000);
    });

    test(`${mode}: nothing goes out while the bot is off`, async t => {
        const sock = setup(t, plus);
        await antiban.handleCommand(sock, command("!bot off").quoted, { text: "!bot off", trusted: true, commandPrefix: "!" });
        const before = sock.log.length;
        assert.equal(await sock.sendMessage("t@g.us", { text: "mine" }, command("!ping")), undefined);
        assert.equal(sock.log.length, before);
    });

    test(`${mode}: a lockdown puts trusted replies back in line`, async t => {
        const sock = setup(t, plus);
        t.mock.method(lockdown, "active", () => true);
        await sock.sendMessage("t@g.us", { text: "mine" }, command("!ping"));
        assert.equal(sock.log[0].at, 102000);
        assert.ok(sock.typing > 0);
    });
}

test("plus mode: raised risk and a 403 pause still hold trusted replies", async t => {
    const sock = setup(t, true);
    for (let i = 0; i < 3; i++) antiban.connectionClosed(428, "test");
    await sock.sendMessage("t@g.us", { text: "slow" }, command("!ping"));
    assert.equal(sock.log[0].at, 102000);

    const paused = setup(t, true);
    antiban.connectionClosed(403, "test");
    assert.equal(await paused.sendMessage("t@g.us", { text: "held" }, command("!ping")), undefined);
    assert.equal(paused.log.length, 0);
});

test("plus mode: a 403 also stops trusted replies that were waiting for the limit", async t => {
    const sock = setup(t, true);
    const sends = [1, 2, 3, 4, 5, 6].map(n => sock.sendMessage("t@g.us", { text: String(n) }, command("!ping")));
    antiban.connectionClosed(403, "test");
    await Promise.all(sends);
    assert.ok(!order(sock).includes("5") && !order(sock).includes("6"));
});

test("plus mode: a trusted reply that fails is retried", async t => {
    let tries = 0;
    const sock = setup(t, true, { fail: () => (++tries === 1 ? new Error("nope") : null) });
    assert.ok(await sock.sendMessage("t@g.us", { text: "mine" }, command("!ping")));
    assert.equal(tries, 2);
    assert.deepEqual(order(sock), ["mine"]);
});
