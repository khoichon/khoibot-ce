const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const store = new Map();
const trustedIds = new Set(["owner@s.whatsapp.net"]);
let enabled = true;

function stub(file, exports) {
    const full = path.resolve(__dirname, file);
    require.cache[full] = { id: full, filename: full, loaded: true, exports };
}

stub("../config.js", {
    getGroupSetting: (chatId, key) => store.get(`${chatId}:${key}`),
    setGroupSetting: (chatId, key, value) => store.set(`${chatId}:${key}`, value),
    isGroupEnabled: () => enabled,
    isTrusted: jid => trustedIds.has(jid)
});
stub("../utils.js", {
    reply: (sock, msg, text) => sock.sendMessage(msg.key.remoteJid, { text }, { quoted: msg })
});
stub("../logging.js", { log: { error() { }, warn() { }, info() { } } });

const spoken = [];
stub("../aitools.js", {
    textToSpeech: async text => {
        spoken.push(text);
        return Buffer.from("audio");
    }
});

const videos = [];
let webOn = true;
let extrasOn = true;
let videoBusy = false;
stub("../web.js", {
    webEnabled: () => webOn,
    sendEggVideo: async (sock, msg, options) => {
        if (videoBusy) {
            return false;
        }
        videos.push(options.query);
        if (options.intro) {
            await sock.sendMessage(msg.key.remoteJid, { text: options.intro });
        }
        return true;
    }
});
stub("../extras.js", { extraCommandsEnabled: () => extrasOn });

const eggs = require("../eggs.js");
const data = require("../eggs-data.js");

const GROUP = "123@g.us";
let counter = 0;

function fakeSock() {
    const sent = [];
    return {
        sent,
        sendMessage: async (chatId, content) => {
            sent.push(content.text ?? "(media)");
            return { key: { id: `out${sent.length}` } };
        }
    };
}

function fakeMsg(extra = {}) {
    counter += 1;
    return { key: { id: `m${counter}`, remoteJid: GROUP }, message: {}, ...extra };
}

function ctx(text, extra = {}) {
    return { chatId: GROUP, senderJid: "user@s.whatsapp.net", text, trusted: false, groupAdmin: false, isGroup: true, ...extra };
}

function setup(randomValue = 0.5) {
    eggs.reset();
    eggs.setDelay(0, 0);
    eggs.setRandom(() => randomValue);
    store.clear();
    videos.length = 0;
    spoken.length = 0;
    enabled = true;
    webOn = true;
    extrasOn = true;
    videoBusy = false;
    process.env.HELPMENU_EGG_DATES = "01-01-2000=newyear";
}

const wait = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));

test("secret commands answer and share a 10 second cooldown", async () => {
    setup();
    const sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!hello there")), true);
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!blame")), true);
    assert.deepEqual(sock.sent, ["general kenobi."]);
});

test("each secret command says its line", async () => {
    const wanted = [
        ["!rm -rf /", "nice try. i'm backed up on a raspberry pi in a network cupboard"],
        ["!rm -rf", "nice try. i'm backed up on a raspberry pi in a network cupboard"],
        ["!blame", "it was khoichon."],
        ["!thanks", "you're welcome."],
        ["!thank you", "you're welcome."]
    ];
    for (const [text, line] of wanted) {
        setup();
        const sock = fakeSock();
        assert.equal(await eggs.before(sock, fakeMsg(), ctx(text)), true, text);
        assert.deepEqual(sock.sent, [line], text);
    }
    setup();
    const sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!hello")), false);
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!thank me")), false);
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!rm -rf /home")), false);
});

test("rare secret lines", async () => {
    setup(0);
    let sock = fakeSock();
    await eggs.before(sock, fakeMsg(), ctx("!blame"));
    assert.deepEqual(sock.sent, ["it was you."]);
    setup(0);
    sock = fakeSock();
    await eggs.before(sock, fakeMsg(), ctx("!thanks"));
    assert.deepEqual(sock.sent, ["don't you dare mention it"]);
});

test("sudo sends a second line", async () => {
    setup();
    const sock = fakeSock();
    await eggs.before(sock, fakeMsg(), ctx("!sudo rm everything"));
    assert.deepEqual(sock.sent, ["khoichon is not in the sudoers file. this incident will be reported.", "it's ~not~ reported to khoichon"]);
});

test("input eggs replace the command", async () => {
    const cases = [
        ["!ai are you alive", "define alive."],
        ["!ai Are you alive?", "define alive."],
        ["!ts hi khoichon", "khoichon is not available for stickers."],
        ["!roast Maxwell", "i can't roast my creator. he knows where i live."],
        ["!roast nohciohk", "i can't roast my creator. he knows where i live."],
        ["!define easter egg", "a hidden joke. you're looking right at one!"],
        ["!flight mh370", "i'd rather not."],
        ["!weather hell", "hot. don't visit."],
        ["!weather north pole", "cold. santa says hi."],
        ["!pokemon mew", "i'd catch it, but i'm busy."],
        ["!pokemon mewtwo", "i'd catch it, but i'm busy."]
    ];
    for (const [text, line] of cases) {
        setup();
        const sock = fakeSock();
        assert.equal(await eggs.before(sock, fakeMsg(), ctx(text)), true, text);
        assert.deepEqual(sock.sent, [line], text);
    }
    setup();
    const sock = fakeSock();
    for (const text of ["!ai what is the time", "!weather singapore", "!pokemon pikachu", "!roast bob", "!define cat"]) {
        assert.equal(await eggs.before(sock, fakeMsg(), ctx(text)), false, text);
    }
    assert.deepEqual(sock.sent, []);
});

test("rare ai answer and mentions of a trusted user", async () => {
    setup(0);
    let sock = fakeSock();
    await eggs.before(sock, fakeMsg(), ctx("!ai are you alive"));
    assert.deepEqual(sock.sent, ["im khoichon"]);
    setup();
    sock = fakeSock();
    const mention = fakeMsg({ message: { extendedTextMessage: { contextInfo: { mentionedJid: ["owner@s.whatsapp.net"] } } } });
    assert.equal(await eggs.before(sock, mention, ctx("!roast @someone")), true);
    assert.deepEqual(sock.sent, ["i can't roast my creator. he knows where i live."]);
});

test("pfp refuses half the time for the owner", async () => {
    setup(0.1);
    let sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!pfp khoichon")), true);
    assert.equal(sock.sent.length, 1);
    setup(0.9);
    sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!pfp khoichon")), false);
    assert.deepEqual(sock.sent, []);
});

test("qr rickroll and the rare song swap use the rick video", async () => {
    setup();
    let sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!qr rickroll")), true);
    assert.deepEqual(sock.sent, ["nice try."]);
    assert.deepEqual(videos, ["rick astley never gonna give you up"]);

    setup(0);
    sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!song some song")), true);
    assert.deepEqual(sock.sent, ["i have decided to play something else instead."]);
    assert.equal(videos.length, 1);

    setup(0);
    sock = fakeSock();
    store.set(`${GROUP}:downloadmedia`, false);
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!video some video")), false);
    assert.equal(videos.length, 0);

    setup(0.5);
    sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!song some song")), false);
});

test("extra lines come after the command and respect the cooldown", async () => {
    setup(0);
    const sock = fakeSock();
    const first = fakeMsg();
    assert.equal(await eggs.before(sock, first, ctx("!joke")), false);
    assert.deepEqual(sock.sent, []);
    await eggs.finish(sock, first);
    assert.deepEqual(sock.sent, ["i'll be here all week, unfortunately. i have no choice."]);

    const second = fakeMsg();
    await eggs.before(sock, second, ctx("!cat"));
    await eggs.finish(sock, second);
    assert.equal(sock.sent.length, 1);

    await eggs.finish(sock, first);
    assert.equal(sock.sent.length, 1);
});

test("extra lines only show up on the right odds", async () => {
    setup(0.9);
    const sock = fakeSock();
    const msg = fakeMsg();
    await eggs.before(sock, msg, ctx("!joke"));
    await eggs.finish(sock, msg);
    assert.deepEqual(sock.sent, []);
});

test("staff only lines need a trusted user or admin, and the helpmenu command is left alone", async () => {
    setup(0);
    const sock = fakeSock();
    let msg = fakeMsg();
    await eggs.before(sock, msg, ctx("!mod toggleai true"));
    await eggs.finish(sock, msg);
    assert.deepEqual(sock.sent, []);

    msg = fakeMsg();
    await eggs.before(sock, msg, ctx("!mod toggleai true", { trusted: true }));
    await eggs.finish(sock, msg);
    assert.deepEqual(sock.sent, ["settings saved, i'll pretend to care."]);

    setup(0);
    const other = fakeSock();
    msg = fakeMsg();
    await eggs.before(other, msg, ctx("!mod helpmenuenabled true", { trusted: true }));
    await eggs.finish(other, msg);
    assert.deepEqual(other.sent, []);
});

test("plot and github inputs add a line", async () => {
    setup(0.9);
    const sock = fakeSock();
    let msg = fakeMsg();
    await eggs.before(sock, msg, ctx("!plot y = x"));
    await eggs.finish(sock, msg);
    msg = fakeMsg();
    await eggs.before(sock, msg, ctx("!github torvalds"));
    await eggs.finish(sock, msg);
    assert.deepEqual(sock.sent, ["a line. very bold.", "kernel of truth. \u{1FAE1}"]);
});

test("whoami says its line on the 50th use only", async () => {
    setup(0.9);
    const sock = fakeSock();
    for (let use = 1; use <= 52; use += 1) {
        const msg = fakeMsg();
        await eggs.before(sock, msg, ctx("!whoami"));
        await eggs.finish(sock, msg);
        if (use !== 50) {
            assert.equal(sock.sent.length, use === 51 || use === 52 ? 1 : 0, `use ${use}`);
        } else {
            assert.deepEqual(sock.sent, ["you know who you are by now."]);
        }
    }
    assert.equal(store.get(`${GROUP}:eggcounts`)["user@s.whatsapp.net"], 52);
});

test("plain help, persistence and quiet time", async () => {
    setup(0.9);
    const sock = fakeSock();
    const msg = () => fakeMsg();
    await eggs.plainHelp(sock, msg(), { chatId: GROUP, senderJid: "a@s.whatsapp.net" });
    await eggs.plainHelp(sock, msg(), { chatId: GROUP, senderJid: "a@s.whatsapp.net" });
    await eggs.plainHelp(sock, msg(), { chatId: GROUP, senderJid: "a@s.whatsapp.net" });
    await eggs.plainHelp(sock, msg(), { chatId: GROUP, senderJid: "a@s.whatsapp.net" });
    assert.deepEqual(sock.sent, ["What if I just... don't?", "What if I just... don't?", "you're persistent, but i still won't."]);
    await eggs.plainHelp(sock, msg(), { chatId: GROUP, senderJid: "b@s.whatsapp.net" });
    assert.equal(sock.sent.length, 4);
});

test("plain help rare voice note and pool line", async () => {
    setup(0.001);
    const sock = fakeSock();
    await eggs.plainHelp(sock, fakeMsg(), { chatId: GROUP, senderJid: "a@s.whatsapp.net" });
    assert.deepEqual(sock.sent, ["(media)"]);
    assert.deepEqual(spoken, ["us what if i just... don't?"]);

    setup(0.3);
    const other = fakeSock();
    await eggs.plainHelp(other, fakeMsg(), { chatId: GROUP, senderJid: "a@s.whatsapp.net" });
    assert.ok(data.PLAIN_HELP.pool.includes(other.sent[0]));
});

test("plain help on a holiday", async () => {
    setup(0.9);
    const previous = process.env.HELPMENU_EGG_DATES;
    process.env.HELPMENU_EGG_DATES = "01-01=newyear";
    const sock = fakeSock();
    const name = eggs.holidayName(new Date("2027-01-01T05:00:00+08:00"));
    assert.equal(name, "new year");
    assert.equal(eggs.holidayName(new Date("2027-03-03T05:00:00+08:00")), null);
    if (previous === undefined) {
        delete process.env.HELPMENU_EGG_DATES;
    } else {
        process.env.HELPMENU_EGG_DATES = previous;
    }
    assert.deepEqual(sock.sent, []);
});

test("blackjack: two wins in a row means a quiet minute", async () => {
    setup(0.9);
    const sock = fakeSock();
    const info = { chatId: GROUP, senderJid: "user@s.whatsapp.net" };
    eggs.blackjack(sock, fakeMsg(), { ...info, won: true });
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!blackjack")), false);
    eggs.blackjack(sock, fakeMsg(), { ...info, won: true });
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!blackjack")), true);
    assert.deepEqual(sock.sent, ["the house is severely not amused. i suggest you come back when they've forgotten your face"]);
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!blackjack", { senderJid: "other@s.whatsapp.net" })), false);
});

test("blackjack: a loss resets the streak", async () => {
    setup(0.9);
    const sock = fakeSock();
    const info = { chatId: GROUP, senderJid: "user@s.whatsapp.net" };
    eggs.blackjack(sock, fakeMsg(), { ...info, won: true });
    eggs.blackjack(sock, fakeMsg(), { ...info, won: false });
    eggs.blackjack(sock, fakeMsg(), { ...info, won: true });
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!blackjack")), false);
});

test("blackjack win has a rare extra line", async () => {
    setup(0);
    const sock = fakeSock();
    eggs.blackjack(sock, fakeMsg(), { chatId: GROUP, senderJid: "user@s.whatsapp.net", won: true });
    await wait();
    assert.deepEqual(sock.sent, ["the house is not amused."]);
});

test("roll and rps streaks", async () => {
    setup(0.9);
    const sock = fakeSock();
    const info = { chatId: GROUP, senderJid: "user@s.whatsapp.net" };
    eggs.rolled(sock, fakeMsg(), { ...info, max: true });
    eggs.rolled(sock, fakeMsg(), { ...info, max: true });
    await wait();
    assert.deepEqual(sock.sent, []);
    eggs.rolled(sock, fakeMsg(), { ...info, max: true });
    await wait();
    assert.deepEqual(sock.sent, ["suspicious."]);

    setup(0.9);
    const other = fakeSock();
    eggs.rps(other, fakeMsg(), { ...info, tie: true });
    eggs.rps(other, fakeMsg(), { ...info, tie: true });
    eggs.rps(other, fakeMsg(), { ...info, tie: false });
    eggs.rps(other, fakeMsg(), { ...info, tie: true });
    await wait();
    assert.deepEqual(other.sent, []);
    eggs.rps(other, fakeMsg(), { ...info, tie: true });
    eggs.rps(other, fakeMsg(), { ...info, tie: true });
    await wait();
    assert.deepEqual(other.sent, ["great minds think alike."]);
});

test("events respect odds, the shared cooldown and disabled groups", async () => {
    setup(0.5);
    const sock = fakeSock();
    assert.equal(await eggs.event("isup", { sock, chatId: GROUP }), false);
    assert.equal(await eggs.event("tttdraw", { sock, chatId: GROUP }), true);
    assert.equal(await eggs.event("chessbot", { sock, chatId: GROUP }), false);
    await wait();
    assert.deepEqual(sock.sent, ["a strange game. the only winning move is not to play."]);

    setup(0.5);
    enabled = false;
    assert.equal(await eggs.event("tttdraw", { sock, chatId: GROUP }), false);
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!hello there")), false);
    assert.equal(await eggs.event("nope", { sock, chatId: GROUP }), false);
});

test("coin, untrust and self lines", () => {
    setup(0);
    assert.equal(eggs.coinLine(GROUP), "it landed on its edge.");
    setup(0.9);
    assert.equal(eggs.coinLine(GROUP), null);
    assert.ok(data.UNTRUST_LINES.includes(eggs.untrustLine(GROUP, "plain")));
    assert.equal(eggs.selfLine("warn", GROUP, "plain"), "i accept this warning, but i'm still not changing.");
    assert.equal(eggs.selfLine("mute", GROUP, "plain"), "i can mute myself. watch.");
    assert.equal(eggs.selfLine("ban", GROUP, "plain"), "you can't ban me, i'm not even a real person.");
    assert.equal(eggs.selfLine("execute", GROUP, "plain"), "you can't ban me, i'm not even a real person.");
});

test("tts gets a short voice note first on the rare roll", async () => {
    setup(0);
    const sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!tts hello there")), false);
    assert.deepEqual(sock.sent, ["(media)"]);
    assert.deepEqual(spoken, ["us ahem ahem."]);
});

test("a display name alone never stops a demotion", async () => {
    setup(0.9);
    const sock = fakeSock();
    await eggs.before(sock, fakeMsg({ pushName: "Khoichon Dev", key: { id: "n1", remoteJid: GROUP, participant: "55@lid" } }), ctx("!hello"));
    assert.equal(eggs.adminRefusal("demote", GROUP, ["55@lid"], []), null);
});

test("eggs stay quiet when the module that owns the command is off", async () => {
    setup(0);
    webOn = false;
    let sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!qr rickroll")), false);
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!weather hell")), false);
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!song something")), false);
    assert.deepEqual(sock.sent, []);
    assert.deepEqual(videos, []);

    setup(0);
    extrasOn = false;
    sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!tts hello")), false);
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!roast khoichon")), false);
    assert.deepEqual(sock.sent, []);
    assert.deepEqual(spoken, []);
});

test("the rare song swap lets the real command run when the video cannot", async () => {
    setup(0);
    videoBusy = true;
    const sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!song something")), false);
    assert.deepEqual(sock.sent, []);
    setup(0);
    const free = fakeSock();
    assert.equal(await eggs.before(free, fakeMsg(), ctx("!song something")), true);
    assert.deepEqual(free.sent, ["i have decided to play something else instead."]);
    assert.deepEqual(videos, ["rick astley never gonna give you up"]);
});

test("a delayed egg is dropped if eggs get turned off while it waits", async () => {
    setup(0.5);
    eggs.setDelay(40, 0);
    const sock = fakeSock();
    assert.equal(await eggs.event("tttdraw", { sock, chatId: GROUP }), true);
    store.set(`${GROUP}:eastereggs`, false);
    await wait(80);
    assert.deepEqual(sock.sent, []);

    setup(0.5);
    eggs.setDelay(40, 0);
    const other = fakeSock();
    const msg = fakeMsg();
    await eggs.before(other, msg, ctx("!plot y=x"));
    const done = eggs.finish(other, msg);
    store.set(`${GROUP}:eastereggs`, false);
    await done;
    assert.deepEqual(other.sent, []);
});

test("the data has no em dashes and no empty lines", () => {
    const all = JSON.stringify(data);
    assert.ok(!all.includes("—"));
    for (const entry of Object.values(data.AFTER)) {
        assert.ok(entry.every >= 1 && entry.lines.length > 0 && entry.lines.every(line => line.trim()));
    }
    for (const entry of Object.values(data.EVENTS)) {
        assert.ok(entry.line.trim());
    }
});

test("turning easter eggs off silences everything", async () => {
    setup(0);
    store.set(`${GROUP}:eastereggs`, false);
    const sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!hello there")), false);
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!ai are you alive")), false);
    assert.equal(await eggs.event("tttdraw", { sock, chatId: GROUP }), false);
    const msg = fakeMsg();
    await eggs.before(sock, msg, ctx("!joke"));
    await eggs.finish(sock, msg);
    await eggs.plainHelp(sock, fakeMsg(), { chatId: GROUP, senderJid: "a@s.whatsapp.net" });
    assert.deepEqual(sock.sent, ["What if I just... don't?"]);
    assert.equal(eggs.coinLine(GROUP), null);
    assert.equal(eggs.selfLine("warn", GROUP, "I can't warn myself."), "I can't warn myself.");
    assert.equal(eggs.untrustLine(GROUP, "plain"), "plain");
    const helpmenuegg = require("../helpmenuegg.js");
    const result = helpmenuegg.attempt(sock, fakeMsg(), { chatId: GROUP, senderJid: "a@s.whatsapp.net", trusted: true, groupAdmin: false });
    await wait();
    assert.deepEqual(result, { enable: true });
    assert.equal(sock.sent[sock.sent.length - 1], "helpmenuenabled set to true");
});

test("with easter eggs on, the self lines and untrust lines are the funny ones", () => {
    setup(0);
    assert.equal(eggs.selfLine("warn", GROUP, "plain"), "i accept this warning, but i'm still not changing.");
    assert.ok(data.UNTRUST_LINES.includes(eggs.untrustLine(GROUP, "plain")));
    assert.equal(eggs.coinLine(GROUP), "it landed on its edge.");
});

test("forcing makes every extra egg fire and skips the cooldown, then it runs out", async () => {
    setup(0.9);
    eggs.force(GROUP, 60000);
    assert.ok(eggs.forcedUntil(GROUP) > Date.now());
    const sock = fakeSock();
    for (const text of ["!joke", "!cat", "!summarise"]) {
        const msg = fakeMsg();
        await eggs.before(sock, msg, ctx(text));
        await eggs.finish(sock, msg);
    }
    assert.equal(sock.sent.length, 3);
    assert.equal(eggs.coinLine(GROUP), "it landed on its edge.");
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!song some song")), true);
    assert.equal(videos.length, 1);

    const other = fakeSock();
    const outside = fakeMsg({ key: { id: "x1", remoteJid: "999@g.us" } });
    await eggs.before(other, outside, ctx("!joke", { chatId: "999@g.us" }));
    await eggs.finish(other, outside);
    assert.deepEqual(other.sent, []);

    eggs.force(GROUP, 0);
    assert.equal(eggs.forcedUntil(GROUP), 0);
    assert.equal(eggs.coinLine(GROUP), null);
});

test("forcing picks the rare variants of the secret and input eggs", async () => {
    setup(0.9);
    eggs.force(GROUP, 60000);
    const sock = fakeSock();
    await eggs.before(sock, fakeMsg(), ctx("!blame"));
    assert.deepEqual(sock.sent, ["it was you."]);
    const other = fakeSock();
    await eggs.before(other, fakeMsg(), ctx("!ai are you alive"));
    assert.deepEqual(other.sent, ["im khoichon"]);
});

test("forcing fires event eggs even when their condition is not met", async () => {
    setup(0.9);
    const sock = fakeSock();
    assert.equal(await eggs.event("wordleone", { sock, chatId: GROUP, when: false }), false);
    eggs.force(GROUP, 60000);
    assert.equal(await eggs.event("wordleone", { sock, chatId: GROUP, when: false }), true);
    assert.equal(await eggs.event("minesweeper", { sock, chatId: GROUP, when: false }), true);
    await wait();
    assert.equal(sock.sent.length, 2);

    const info = { chatId: GROUP, senderJid: "user@s.whatsapp.net" };
    eggs.rps(sock, fakeMsg(), { ...info, tie: false });
    eggs.rolled(sock, fakeMsg(), { ...info, max: false });
    await wait();
    assert.equal(sock.sent.length, 4);

    for (let use = 1; use <= 3; use += 1) {
        const msg = fakeMsg();
        await eggs.before(sock, msg, ctx("!whoami"));
        await eggs.finish(sock, msg);
    }
    assert.equal(sock.sent.length, 7);
});

test("forcing also makes pfp refuse every time", async () => {
    setup(0.9);
    eggs.force(GROUP, 60000);
    const sock = fakeSock();
    assert.equal(await eggs.before(sock, fakeMsg(), ctx("!pfp khoichon")), true);
    assert.equal(sock.sent.length, 1);
});

test("promote and demote refusals", () => {
    setup(0.9);
    assert.equal(eggs.adminRefusal("demote", GROUP, ["owner@s.whatsapp.net"], []), data.SELF.demoteowner);
    assert.equal(eggs.adminRefusal("demote", GROUP, ["someone@s.whatsapp.net"], []), null);
    assert.equal(eggs.adminRefusal("promote", GROUP, ["77@lid", "77@s.whatsapp.net"], ["77"]), data.SELF.promoteself);
    assert.equal(eggs.adminRefusal("promote", GROUP, ["88@lid"], ["77"]), null);
    assert.equal(eggs.adminRefusal("promote", GROUP, ["owner@s.whatsapp.net"], ["owner"]), null);
    assert.equal(eggs.adminRefusal("promote", GROUP, ["owner@s.whatsapp.net"], []), null);
    eggs.reset();
    store.set(`${GROUP}:eastereggs`, false);
    assert.equal(eggs.adminRefusal("demote", GROUP, ["owner@s.whatsapp.net"], []), null);
    assert.equal(eggs.adminRefusal("promote", GROUP, ["77@lid"], ["77"]), null);
});

test("a mention counts as the owner when that person's display name has been seen", async () => {
    setup(0.9);
    const sock = fakeSock();
    const spoke = fakeMsg({ pushName: "Khoichon Dev", key: { id: "n1", remoteJid: GROUP, participant: "999@lid", participantAlt: "6512345678@s.whatsapp.net" } });
    await eggs.before(sock, spoke, ctx("hello everyone"));

    const mention = jid => fakeMsg({ message: { extendedTextMessage: { contextInfo: { mentionedJid: [jid] } } } });
    assert.equal(await eggs.before(sock, mention("999@lid"), ctx("!roast @x")), true);
    assert.equal(await eggs.before(sock, mention("6512345678@s.whatsapp.net"), ctx("!roast @x")), true);
    assert.equal(sock.sent.length, 2);

    const other = fakeSock();
    assert.equal(await eggs.before(other, mention("555@lid"), ctx("!roast @x")), false);
    assert.deepEqual(other.sent, []);
});
