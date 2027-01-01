process.env.ENABLE_ANTIBAN = "1";
process.env.MESSAGE_DELAY_DEFAULT_MIN = "1";
process.env.MESSAGE_DELAY_DEFAULT_MAX = "1";
process.env.MESSAGE_SWITCH_GAP_DEFAULT_MIN = "3";
process.env.MESSAGE_SWITCH_GAP_DEFAULT_MAX = "3";
process.env.ANTIBAN_MOD_GAP_MIN = "2";
process.env.ANTIBAN_MOD_GAP_MAX = "2";
process.env.ANTIBAN_MAX_PER_MINUTE = "1000";
process.env.ANTIBAN_MAX_PER_HOUR = "10000";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const antiban = require("../antiban.js");

let time = 0;
function fakeClock() {
    time = 100000;
    antiban._test.setClock({ now: () => time, sleep: ms => { time += ms; return Promise.resolve(); } });
}

function makeSock({ failOn = () => false, hang = () => false } = {}) {
    const sock = { log: [], inFlight: 0, maxInFlight: 0 };
    sock.sendMessage = async (jid, content) => {
        sock.inFlight++;
        sock.maxInFlight = Math.max(sock.maxInFlight, sock.inFlight);
        await Promise.resolve();
        sock.inFlight--;
        if (hang(jid, content)) {
            return new Promise(() => {});
        }
        sock.log.push({ jid, content, at: time });
        if (failOn(jid, content)) {
            throw new Error("Connection Closed");
        }
        return { key: { id: "x" } };
    };
    sock.sendPresenceUpdate = async () => {};
    sock.groupParticipantsUpdate = async (jid, participants, action) => {
        sock.log.push({ jid, participants, action, at: time });
        if (participants.includes("bad@s.whatsapp.net")) {
            throw new Error("kick failed");
        }
        return participants.map(id => ({ status: "200", jid: id }));
    };
    return sock;
}

function setup(options, plus = false) {
    process.env.ENABLE_ANTIBAN = "1";
    process.env.ENABLE_ANTIBAN_PLUS = plus ? "1" : "0";
    antiban._test.reset();
    antiban._test.setSendTimeout(120000);
    fakeClock();
    const sock = makeSock(options);
    antiban.init(sock);
    return sock;
}

function steppedClock() {
    const waiting = [];
    time = 100000;
    antiban._test.setClock({ now: () => time, sleep: ms => new Promise(resolve => waiting.push({ at: time + ms, resolve })) });
    return async done => {
        let finished = false;
        done.then(() => { finished = true; }, () => { finished = true; });
        for (let i = 0; i < 500 && !finished; i++) {
            await new Promise(resolve => setImmediate(resolve));
            waiting.sort((a, b) => a.at - b.at);
            const next = waiting.shift();
            if (next) {
                time = Math.max(time, next.at);
                next.resolve();
            }
        }
        return done;
    };
}

function flakySock(t, failures) {
    t.mock.method(fs, "writeFileSync", () => {});
    t.mock.method(fs, "renameSync", () => {});
    setup({}, true);
    antiban._test.reset();
    const flaky = makeSock();
    flaky.tries = [];
    flaky.sendMessage = async (jid, content) => {
        flaky.tries.push({ jid, text: content.text, at: time });
        if (content.text.startsWith("flaky") && failures-- > 0) {
            throw new Error("nope");
        }
        return { key: { id: "x" } };
    };
    antiban.init(flaky);
    return flaky;
}

for (const plus of [false, true]) {
    const mode = plus ? "plus mode" : "normal mode";

    test(`${mode}: three chats at once go out one at a time with the switch gap between them`, async () => {
        const sock = setup({}, plus);
        const sent = await Promise.all([
            sock.sendMessage("a@g.us", { text: "1" }),
            sock.sendMessage("b@g.us", { text: "2" }),
            sock.sendMessage("c@g.us", { text: "3" })
        ]);
        assert.ok(sent.every(Boolean));
        assert.equal(sock.maxInFlight, 1);
        assert.deepEqual(sock.log.map(entry => entry.jid), ["a@g.us", "b@g.us", "c@g.us"]);
        assert.equal(sock.log[1].at - sock.log[0].at, 3000 + 1000);
        assert.equal(sock.log[2].at - sock.log[1].at, 3000 + 1000);
    });

    test(`${mode}: several replies in one chat only get the normal delay`, async () => {
        const sock = setup({}, plus);
        await Promise.all([1, 2, 3].map(n => sock.sendMessage("a@g.us", { text: String(n) })));
        assert.equal(sock.log.length, 3);
        assert.equal(sock.log[1].at - sock.log[0].at, 1000);
        assert.equal(sock.log[2].at - sock.log[1].at, 1000);
    });

    test(`${mode}: a failed send does not stop the queue`, async () => {
        const sock = setup({ failOn: (jid, content) => content.text === "boom" }, plus);
        const first = sock.sendMessage("a@g.us", { text: "ok1" });
        const second = sock.sendMessage("b@g.us", { text: "boom" }).catch(error => error);
        const third = sock.sendMessage("c@g.us", { text: "ok2" });
        assert.ok(await first);
        assert.ok((await second) instanceof Error);
        assert.ok(await third);
        assert.deepEqual(sock.log.map(entry => entry.content.text).filter(text => text !== "boom"), ["ok1", "ok2"]);
    });
}

for (const plus of [false, true]) {
    test(`${plus ? "plus mode" : "normal mode"}: time already gone by counts toward the switch gap`, async () => {
        const sock = setup({}, plus);
        await sock.sendMessage("a@g.us", { text: "1" });
        time += 2000;
        await sock.sendMessage("b@g.us", { text: "2" });
        time += 60000;
        await sock.sendMessage("c@g.us", { text: "3" });
        assert.equal(sock.log[1].at - sock.log[0].at, 3000 + 1000);
        assert.equal(sock.log[2].at - sock.log[1].at, 60000 + 1000);
    });
}

test("a send that hangs is given up on and the queue keeps going", async () => {
    const sock = setup({ hang: (jid, content) => content.text === "stuck" });
    antiban._test.setSendTimeout(30);
    const stuck = sock.sendMessage("a@g.us", { text: "stuck" }).catch(error => error);
    const after = sock.sendMessage("b@g.us", { text: "after" });
    assert.ok((await stuck) instanceof Error);
    assert.ok(await after);
    assert.equal(sock.log.at(-1).content.text, "after");
});

test("the stuck send lets go of the queue early but still counts if it lands late", async () => {
    setup();
    let land;
    antiban._test.reset();
    const slow = makeSock();
    slow.sendMessage = async (jid, content) => {
        if (content.text === "slow") {
            return new Promise(resolve => { land = () => resolve({ key: { id: "late" } }); });
        }
        slow.log.push({ jid, content, at: time });
        return { key: { id: "x" } };
    };
    antiban.init(slow);
    antiban._test.setSendTimeout(5000, 30);
    const late = slow.sendMessage("a@g.us", { text: "slow" });
    assert.ok(await slow.sendMessage("b@g.us", { text: "after" }));
    assert.equal(slow.log.length, 1);
    land();
    assert.equal((await late).key.id, "late");
});

test("plus mode: a retry waits outside the queue, so other chats go first", async t => {
    const sock = flakySock(t, 2);
    const run = steppedClock();
    await run(Promise.all([
        sock.sendMessage("a@g.us", { text: "flaky" }),
        sock.sendMessage("b@g.us", { text: "b" }),
        sock.sendMessage("c@g.us", { text: "c" })
    ]));
    const order = sock.tries.map(entry => entry.text);
    assert.deepEqual(order.slice(0, 2), ["flaky", "b"]);
    assert.equal(order.filter(text => text === "flaky").length, 3);
    for (let i = 1; i < sock.tries.length; i++) {
        const gap = sock.tries[i].jid === sock.tries[i - 1].jid ? 1000 : 4000;
        assert.ok(sock.tries[i].at - sock.tries[i - 1].at >= gap);
    }
});

test("plus mode: messages in the same chat stay behind the one being retried", async t => {
    const sock = flakySock(t, 2);
    const run = steppedClock();
    await run(Promise.all([
        sock.sendMessage("a@g.us", { text: "flaky" }),
        sock.sendMessage("a@g.us", { text: "second" }),
        sock.sendMessage("a@g.us", { text: "third" }, { priority: "high" })
    ]));
    assert.deepEqual(sock.tries.map(entry => entry.text), ["flaky", "flaky", "flaky", "third", "second"]);
});

test("plus mode: it gives up after two retries and keeps the same text", async t => {
    const sock = flakySock(t, Infinity);
    const run = steppedClock();
    await assert.rejects(run(sock.sendMessage("a@g.us", { text: "flaky hello." })), /nope/);
    assert.deepEqual(sock.tries.map(entry => entry.text), ["flaky hello.", "flaky hello.", "flaky hello."]);
    const waits = [sock.tries[1].at - sock.tries[0].at, sock.tries[2].at - sock.tries[1].at];
    assert.ok(waits[0] >= 2600 && waits[0] <= 3400);
    assert.ok(waits[1] >= 5800 && waits[1] <= 8200);
});

test("plus mode: a 403 while a retry waits holds the retry too", async t => {
    const sock = flakySock(t, 1);
    const run = steppedClock();
    const sent = sock.sendMessage("a@g.us", { text: "flaky" });
    const forbid = (async () => {
        while (!sock.tries.length) {
            await new Promise(resolve => setImmediate(resolve));
        }
        antiban.connectionClosed(403, "test");
    })();
    assert.equal(await run(Promise.all([sent, forbid]).then(([result]) => result)), undefined);
    assert.equal(sock.tries.length, 1);
});

test("a batch of kicks is spaced out and the first one goes right away", async () => {
    const sock = setup();
    const before = time;
    const results = await sock.groupParticipantsUpdate("g@g.us", ["a@s.whatsapp.net", "b@s.whatsapp.net", "c@s.whatsapp.net"], "remove");
    assert.equal(results.length, 3);
    assert.deepEqual(sock.log.map(entry => entry.participants[0]), ["a@s.whatsapp.net", "b@s.whatsapp.net", "c@s.whatsapp.net"]);
    assert.equal(sock.log[0].at, before);
    assert.equal(sock.log[1].at - sock.log[0].at, 2000);
    assert.equal(sock.log[2].at - sock.log[1].at, 2000);
});

test("deletes at the same time are spaced out too", async () => {
    const sock = setup();
    const keys = [1, 2, 3].map(n => ({ remoteJid: "g@g.us", id: String(n) }));
    await Promise.all(keys.map(key => sock.sendMessage("g@g.us", { delete: key })));
    assert.equal(sock.log.length, 3);
    assert.equal(sock.log[1].at - sock.log[0].at, 2000);
    assert.equal(sock.log[2].at - sock.log[1].at, 2000);
});

test("one bad kick in a batch does not stop the rest, and promote is left alone", async () => {
    const sock = setup();
    const results = await sock.groupParticipantsUpdate("g@g.us", ["a@s.whatsapp.net", "bad@s.whatsapp.net", "c@s.whatsapp.net"], "remove");
    assert.deepEqual(results.map(entry => entry.status), ["200", "500", "200"]);
    await assert.rejects(sock.groupParticipantsUpdate("g@g.us", ["bad@s.whatsapp.net"], "remove"));
    const before = time;
    await sock.groupParticipantsUpdate("g@g.us", ["a@s.whatsapp.net", "b@s.whatsapp.net"], "promote");
    assert.equal(time, before);
    assert.equal(sock.log.at(-1).participants.length, 2);
});

test("a message sent after a failed kick still goes out", async () => {
    const sock = setup();
    const kick = sock.groupParticipantsUpdate("g@g.us", ["bad@s.whatsapp.net"], "remove").catch(error => error);
    const text = sock.sendMessage("g@g.us", { text: "hi" });
    assert.ok((await kick) instanceof Error);
    assert.ok(await text);
});

test("with antiban off nothing is queued or delayed", async () => {
    process.env.ENABLE_ANTIBAN = "0";
    antiban._test.reset();
    fakeClock();
    const sock = makeSock();
    const sendMessage = sock.sendMessage;
    const update = sock.groupParticipantsUpdate;
    antiban.init(sock);
    assert.equal(sock.sendMessage, sendMessage);
    assert.equal(sock.groupParticipantsUpdate, update);
    const before = time;
    await Promise.all([
        sock.sendMessage("a@g.us", { text: "1" }),
        sock.sendMessage("b@g.us", { text: "2" }),
        sock.groupParticipantsUpdate("g@g.us", ["a@s.whatsapp.net", "b@s.whatsapp.net"], "remove")
    ]);
    assert.equal(time, before);
    assert.equal(sock.log.length, 3);
    process.env.ENABLE_ANTIBAN = "1";
});

test("an urgent kick goes before everything that's waiting", async () => {
    const sock = setup();
    const run = steppedClock();
    const remove = id => sock.sendMessage("a@g.us", { delete: { id } });
    await run(remove("first"));
    const waiting = [remove("1"), remove("2"), sock.sendMessage("b@g.us", { text: "hi" }), sock.groupParticipantsUpdate("a@g.us", ["slow@lid"], "remove")];
    await new Promise(resolve => setImmediate(resolve));
    const failed = sock.groupParticipantsUpdate("a@g.us", ["bad@s.whatsapp.net"], "remove", true).catch(error => error.message);
    const kick = sock.groupParticipantsUpdate("a@g.us", ["fast@lid"], "remove", true);
    await run(Promise.all([...waiting, failed, kick]));
    assert.equal(await failed, "kick failed");
    assert.equal((await kick)[0].status, "200");
    assert.deepEqual(sock.log.map(({ content, participants }) => participants?.[0] || content.text || content.delete.id), ["first", "1", "bad@s.whatsapp.net", "fast@lid", "2", "hi", "slow@lid"]);
    const mods = sock.log.filter(({ content }) => !content?.text).map(({ at }) => at);
    assert.ok(mods.slice(1).every((at, i) => at - mods[i] >= 2000));
    assert.ok(await run(sock.groupParticipantsUpdate("a@g.us", ["alone@lid"], "remove", true)));
});

test("stopping deletions drops the waiting ones and nothing else", async () => {
    const sock = setup();
    const run = steppedClock();
    const remove = id => sock.sendMessage("a@g.us", { delete: { id } });
    assert.ok(await run(remove("first")));
    const waiting = [remove("1"), remove("2"), remove("3")];
    const text = sock.sendMessage("b@g.us", { text: "hi" });
    const kick = sock.groupParticipantsUpdate("a@g.us", ["1@lid"], "remove");
    await new Promise(resolve => setImmediate(resolve));
    const stops = antiban.deletionStops();
    assert.equal(antiban.stopDeletions(), 3);
    assert.equal(antiban.deletionStops(), stops + 1);
    assert.deepEqual(await Promise.all(waiting), [null, null, null]);
    assert.ok(await run(text));
    assert.ok(await run(kick));
    assert.ok(await run(remove("later")));
    assert.deepEqual(sock.log.map(({ content, action }) => action || content.text || content.delete.id), ["first", "hi", "remove", "later"]);
    assert.equal(antiban.stopDeletions(), 0);
});
