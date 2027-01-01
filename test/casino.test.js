const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");

process.env.CASINO_STATE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "casino-")), "state.json");

const settings = new Map();

function stub(file, exports) {
    const full = path.resolve(__dirname, file);
    require.cache[full] = { id: full, filename: full, loaded: true, exports };
}

stub("../config.js", { getGroupSetting: (chatId, key) => settings.get(`${chatId}:${key}`), scopeOf: chatId => chatId });
stub("../utils.js", { reply: async (sock, msg, text) => sock.sent.push(text) });
stub("../logging.js", { log: { error() {}, warn() {}, info() {} } });
stub("../backup.js", { keepBrokenCopy() {} });

const prices = new Map([["AAPL", 100], ["EUR", 5]]);
stub("../stockprices.js", { getQuote: async raw => { const symbol = String(raw).toUpperCase(); if (symbol === "DOWN") return { error: "down" }; if (!prices.has(symbol)) return { error: "missing" }; return { symbol, name: null, price: prices.get(symbol), previousClose: null, currency: symbol === "EUR" ? "EUR" : "USD" }; } });

const casino = require("../casino.js");

const GROUP = "123@g.us";
const ALICE = "111@s.whatsapp.net";
const BOB = "222@s.whatsapp.net";

function makeSock() {
    const sock = { sent: [] };
    sock.sendMessage = async (chatId, content) => {
        sock.sent.push(content.text);
    };
    return sock;
}

function turnOn(chatId, ...keys) {
    for (const key of keys) {
        settings.set(`${chatId}:${key}`, true);
    }
}

function run(sock, jid, text, extra = {}) {
    return casino.COMMANDS["!casino"](sock, { key: { remoteJid: GROUP }, message: extra.message }, { chatId: GROUP, senderJid: jid, text, isGroup: true, commandPrefix: "!" });
}

test("everything stays off until pointsenabled is on", async () => {
    const sock = makeSock();
    assert.equal(casino.enabled(GROUP), false);
    assert.equal(await casino.award(sock, GROUP, ALICE, "decrypt"), 0);
    await run(sock, ALICE, "!casino daily");
    assert.match(sock.sent[0], /pointsenabled/);
});

test("game wins add points and rank up", async () => {
    turnOn(GROUP, "pointsenabled");
    const sock = makeSock();
    const gained = await casino.award(sock, GROUP, ALICE, "decrypt");
    assert.equal(gained, 40);
    assert.equal(casino.balance(GROUP, ALICE), 1040);
    assert.match(sock.sent[0], /\+40 points/);
});

test("hints cut the reward and a streak adds to it", async () => {
    const sock = makeSock();
    const gained = await casino.award(sock, GROUP, BOB, "decrypt", { hints: 2 });
    assert.equal(gained, 20);
    const next = await casino.award(sock, GROUP, BOB, "decrypt");
    assert.equal(next, 44);
});

test("daily pays once and gives less to rich players", async () => {
    const sock = makeSock();
    await run(sock, ALICE, "!casino daily");
    assert.match(sock.sent.at(-1), /claimed 173 points/);
    await run(sock, ALICE, "!casino daily");
    assert.match(sock.sent.at(-1), /already claimed/);
});

test("gambling needs its own switch", async () => {
    const sock = makeSock();
    await run(sock, ALICE, "!casino gamble 50");
    assert.match(sock.sent.at(-1), /gambleenabled/);
    turnOn(GROUP, "gambleenabled");
    const before = casino.balance(GROUP, ALICE);
    await run(sock, ALICE, "!casino gamble 50");
    const after = casino.balance(GROUP, ALICE);
    assert.ok(after === before + 50 || after === before - 50);
});

test("bets need points and casino games on", () => {
    assert.equal(casino.betsAllowed(GROUP), false);
    turnOn(GROUP, "casinoenabled");
    assert.equal(casino.betsAllowed(GROUP), true);
    assert.match(casino.parseBet("5", GROUP, ALICE).error, /smallest/);
    assert.match(casino.parseBet("99999999", GROUP, ALICE).error, /only have/);
    assert.equal(casino.parseBet("20", GROUP, ALICE).amount, 20);
});

test("a bet is taken up front and paid back on a win", () => {
    const start = casino.balance(GROUP, BOB);
    const tier = casino.placeBet(GROUP, BOB, 30);
    assert.equal(casino.balance(GROUP, BOB), start - 30);
    const text = casino.settleBet(GROUP, BOB, 30, 60, tier);
    assert.match(text, /won 30/);
    assert.equal(casino.balance(GROUP, BOB), start + 30);
});

test("slots payouts", () => {
    assert.equal(casino.slotsPayout(["a", "a", "a"]), 5);
    assert.equal(casino.slotsPayout(["7️⃣", "7️⃣", "7️⃣"]), 15);
    assert.equal(casino.slotsPayout(["a", "a", "b"]), 1.5);
    assert.equal(casino.slotsPayout(["a", "b", "c"]), 0);
});

test("giving points takes a fee", async () => {
    const sock = makeSock();
    const message = { extendedTextMessage: { contextInfo: { mentionedJid: [BOB] } } };
    const start = casino.balance(GROUP, BOB);
    const mine = casino.balance(GROUP, ALICE);
    await run(sock, ALICE, "!casino give @222 100", { message });
    assert.equal(casino.balance(GROUP, ALICE), mine - 100);
    assert.equal(casino.balance(GROUP, BOB), start + 90);
});

test("a duel moves the stake from loser to winner", async () => {
    const sock = makeSock();
    const message = { extendedTextMessage: { contextInfo: { mentionedJid: [BOB] } } };
    const total = casino.balance(GROUP, ALICE) + casino.balance(GROUP, BOB);
    await run(sock, ALICE, "!casino duel @222 20", { message });
    assert.match(sock.sent.at(-1), /challenges/);
    await run(sock, BOB, "!casino duel accept");
    assert.match(sock.sent.at(-1), /takes 20 points/);
    assert.equal(casino.balance(GROUP, ALICE) + casino.balance(GROUP, BOB), total);
});

test("the balance is the same in every group", async () => {
    const other = "456@g.us";
    settings.set(`${other}:pointsenabled`, true);
    const sock = makeSock();
    const before = casino.balance(GROUP, ALICE);
    assert.equal(casino.balance(other, ALICE), before);
    await casino.award(sock, other, ALICE, "anagram");
    assert.ok(casino.balance(GROUP, ALICE) > before);
});

test("givepts is only for admins and trusted users", async () => {
    const sock = makeSock();
    const message = { extendedTextMessage: { contextInfo: { mentionedJid: [BOB] } } };
    const start = casino.balance(GROUP, BOB);
    const call = extra => casino.COMMANDS["!casino"](sock, { key: { remoteJid: GROUP }, message }, { chatId: GROUP, senderJid: ALICE, text: "!casino givepts @222 500", isGroup: true, commandPrefix: "!", ...extra });
    await call({});
    assert.match(sock.sent.at(-1), /Only group admins/);
    assert.equal(casino.balance(GROUP, BOB), start);
    await call({ groupAdmin: true });
    assert.equal(casino.balance(GROUP, BOB), start + 500);
});

test("the starting balance can change and a reset uses it", () => {
    casino.setStartPoints(250);
    assert.equal(casino.balance(GROUP, "999@s.whatsapp.net"), 250);
    const count = casino.resetBalances();
    assert.equal(count, casino.playerCount());
    assert.equal(casino.balance(GROUP, ALICE), 250);
    assert.equal(casino.balance(GROUP, BOB), 250);
});

test("the rank steps follow the starting balance", () => {
    casino.setStartPoints(1000);
    assert.deepEqual(casino.tiers().map(([, min]) => min), [0, 1500, 2500, 5000, 10000, 20000, 40000]);
    casino.setStartPoints(200);
    assert.deepEqual(casino.tiers().map(([, min]) => min), [0, 300, 500, 1000, 2000, 4000, 8000]);
    casino.setStartPoints(0);
    assert.equal(casino.tiers()[1][1], 150);
    assert.equal(casino.tierName(0), "Bronze");
});

test("givepts works as a reply", async () => {
    const sock = makeSock();
    const message = { extendedTextMessage: { text: "!casino givepts 300", contextInfo: { participant: BOB, quotedMessage: { conversation: "hi" } } } };
    const start = casino.balance(GROUP, BOB);
    await casino.COMMANDS["!casino"](sock, { key: { remoteJid: GROUP }, message }, { chatId: GROUP, senderJid: ALICE, text: "!casino givepts 300", isGroup: true, trusted: true, commandPrefix: "!" });
    assert.equal(casino.balance(GROUP, BOB), start + 300);
});

test("loans add interest every 12 hours and take half of what you earn", async () => {
    casino.setStartPoints(1000);
    casino.setInterestRate(5);
    const sock = makeSock();
    const CAROL = "333@s.whatsapp.net";
    const run2 = text => casino.COMMANDS["!casino"](sock, { key: { remoteJid: GROUP } }, { chatId: GROUP, senderJid: CAROL, text, isGroup: true, commandPrefix: "!" });

    await run2("!casino loan 5");
    assert.match(sock.sent.at(-1), /smallest loan is 10/);
    await run2("!casino loan 1000");
    assert.match(sock.sent.at(-1), /borrowed 1,000 points at 5%/);
    assert.equal(casino.balance(GROUP, CAROL), 2000);
    await run2("!casino loan 10");
    assert.match(sock.sent.at(-1), /already owe 1,000/);

    const realNow = Date.now;
    const start = realNow();
    Date.now = () => start + 25 * 60 * 60 * 1000;
    try {
        await run2("!casino loan");
        assert.match(sock.sent.at(-1), /owe 1,103 points/);
        await casino.award(sock, GROUP, CAROL, "decrypt");
        assert.match(sock.sent.at(-1), /20 of it went to your loan/);
        assert.equal(casino.balance(GROUP, CAROL), 2020);
        await run2("!casino repay all");
        assert.match(sock.sent.at(-1), /paid back 1,083 points. The loan is paid off/);
        assert.equal(casino.balance(GROUP, CAROL), 937);
    } finally {
        Date.now = realNow;
    }
});

test("buying and selling a stock moves points with the price, minus the fee", async () => {
    casino.setStartPoints(1000);
    casino.resetBalances();
    const sock = makeSock();
    const DAVE = "444@s.whatsapp.net";
    const go = text => casino.COMMANDS["!casino"](sock, { key: { remoteJid: GROUP } }, { chatId: GROUP, senderJid: DAVE, text, isGroup: true, commandPrefix: "!" });

    await go("!casino invest buy AAPL 500");
    assert.match(sock.sent.at(-1), /bought 4.95 AAPL at \$100.00 for 500 points \(5 was the fee\)/);
    assert.equal(casino.balance(GROUP, DAVE), 500);

    await go("!casino invest buy EUR 100");
    assert.match(sock.sent.at(-1), /priced in EUR/);
    await go("!casino invest buy DOWN 100");
    assert.match(sock.sent.at(-1), /couldn't get stock prices/);
    await go("!casino invest buy NOPE 100");
    assert.match(sock.sent.at(-1), /couldn't find a price for NOPE/);

    prices.set("AAPL", 200);
    await go("!casino invest");
    assert.match(sock.sent.at(-1), /AAPL: 4.95 shares, worth 990 \(\+490\)/);

    await go("!casino invest sell AAPL all");
    assert.match(sock.sent.at(-1), /sold 4.95 AAPL at \$200.00 for 980 points \(10 was the fee\), \+480 on what it cost/);
    assert.equal(casino.balance(GROUP, DAVE), 1480);
    await go("!casino invest sell AAPL all");
    assert.match(sock.sent.at(-1), /don't own any AAPL/);
    prices.set("AAPL", 100);
});

test("savings pay interest every 3 hours and unlock by themselves", async () => {
    casino.setSaveRate(1);
    const sock = makeSock();
    const ERIN = "555@s.whatsapp.net";
    const go = text => casino.COMMANDS["!casino"](sock, { key: { remoteJid: GROUP } }, { chatId: GROUP, senderJid: ERIN, text, isGroup: true, commandPrefix: "!" });

    await go("!casino save 1000 1h");
    assert.match(sock.sent.at(-1), /Usage/);
    await go("!casino save 1000 1d");
    assert.match(sock.sent.at(-1), /locked away 1,000 points for 1d 0h at 1% every 3 hours. It pays back 1,082/);
    assert.equal(casino.balance(GROUP, ERIN), 0);

    await go("!casino save 0 6h");
    assert.match(sock.sent.at(-1), /smallest deposit/);

    const realNow = Date.now;
    const start = realNow();
    Date.now = () => start + 25 * 60 * 60 * 1000;
    try {
        await go("!casino");
        assert.ok(sock.sent.some(text => /savings of 1,000 points unlocked and paid out 1,082 \(\+82\)/.test(text)));
        assert.equal(casino.balance(GROUP, ERIN), 1082);
    } finally {
        Date.now = realNow;
    }
});

test("an early withdraw gives the points back without interest", async () => {
    const sock = makeSock();
    const FRANK = "666@s.whatsapp.net";
    const go = text => casino.COMMANDS["!casino"](sock, { key: { remoteJid: GROUP } }, { chatId: GROUP, senderJid: FRANK, text, isGroup: true, commandPrefix: "!" });
    await go("!casino save 400 3d");
    assert.equal(casino.balance(GROUP, FRANK), 600);
    await go("!casino withdraw 1");
    assert.match(sock.sent.at(-1), /took out 400 points early/);
    assert.equal(casino.balance(GROUP, FRANK), 1000);
});

test("one person's balance can be reset on its own", async () => {
    casino.setStartPoints(1000);
    const sock = makeSock();
    const GINA = "777@s.whatsapp.net";
    const HANK = "888@s.whatsapp.net";
    const go = (who, text) => casino.COMMANDS["!casino"](sock, { key: { remoteJid: GROUP } }, { chatId: GROUP, senderJid: who, text, isGroup: true, commandPrefix: "!" });
    await go(GINA, "!casino loan 500");
    await go(GINA, "!casino save 300 1d");
    await go(HANK, "!casino loan 200");
    assert.equal(casino.resetPlayer("777:5@s.whatsapp.net"), GINA);
    assert.equal(casino.balance(GROUP, GINA), 1000);
    await go(GINA, "!casino loan");
    assert.match(sock.sent.at(-1), /don't have a loan/);
    await go(GINA, "!casino save");
    assert.match(sock.sent.at(-1), /no savings/);
    assert.equal(casino.balance(GROUP, HANK), 1200);
    assert.equal(casino.resetPlayer("999999@s.whatsapp.net"), null);
});

test("removepts takes points and never goes below 0", async () => {
    casino.setStartPoints(1000);
    const sock = makeSock();
    const IVAN = "1212@s.whatsapp.net";
    const tagged = { extendedTextMessage: { contextInfo: { mentionedJid: [IVAN] } } };
    const replied = { extendedTextMessage: { contextInfo: { participant: IVAN, quotedMessage: { conversation: "hi" } } } };
    const call = (text, message, extra) => casino.COMMANDS["!casino"](sock, { key: { remoteJid: GROUP }, message }, { chatId: GROUP, senderJid: ALICE, text, isGroup: true, commandPrefix: "!", ...extra });
    assert.equal(casino.balance(GROUP, IVAN), 1000);

    await call("!casino removepts @1212 300", tagged, {});
    assert.match(sock.sent.at(-1), /Only group admins/);
    for (const [text, message] of [["!casino removepts 300"], ["!casino removepts @1212", tagged], ["!casino removepts @1212 0", tagged], ["!casino removepts @1212 1000001", tagged], ["!casino removepts @1212 -5", tagged]]) {
        await call(text, message, { trusted: true });
        assert.match(sock.sent.at(-1), /^Usage: !casino removepts/);
    }
    assert.equal(casino.balance(GROUP, IVAN), 1000);

    await call("!casino removepts @1212 300", tagged, { groupAdmin: true });
    assert.match(sock.sent.at(-1), /took 300 points from @1212\. /);
    assert.equal(casino.balance(GROUP, IVAN), 700);
    await call("!casino removepts 5000", replied, { trusted: true });
    assert.match(sock.sent.at(-1), /took 700 points from @1212, that's all they had/);
    assert.equal(casino.balance(GROUP, IVAN), 0);
    await call("!casino removepts 5", replied, { trusted: true });
    assert.match(sock.sent.at(-1), /doesn't have any points/);

    const gained = await casino.award(sock, GROUP, IVAN, "decrypt");
    await call(`!casino removepts ${gained}`, replied, { trusted: true });
    assert.equal(casino.balance(GROUP, IVAN), 0);
    await call("!casino weekly");
    assert.match(sock.sent.at(-1), new RegExp(`@1212\\D+${gained}\\b`));
});

test("resetpts resets one person and is only for trusted users", async () => {
    casino.setStartPoints(1000);
    const sock = makeSock();
    const JUDY = "1313@s.whatsapp.net";
    const KEN = "1414@s.whatsapp.net";
    const tagged = { extendedTextMessage: { contextInfo: { mentionedJid: [JUDY] } } };
    const replied = { extendedTextMessage: { contextInfo: { participant: JUDY, quotedMessage: { conversation: "hi" } } } };
    const call = (who, text, message, extra) => casino.COMMANDS["!casino"](sock, { key: { remoteJid: GROUP }, message }, { chatId: GROUP, senderJid: who, text, isGroup: true, commandPrefix: "!", ...extra });
    await call(KEN, "!casino loan 200");

    for (const message of [tagged, replied]) {
        await call(JUDY, "!casino loan 500");
        await call(JUDY, "!casino save 300 1d");
        await call(JUDY, "!casino invest buy AAPL 100");
        assert.equal(casino.balance(GROUP, JUDY), 1100);
        await call(ALICE, "!casino resetpts", message, { groupAdmin: true });
        assert.match(sock.sent.at(-1), /Only trusted users/);
        await call(ALICE, "!casino resetpts", undefined, { trusted: true });
        assert.match(sock.sent.at(-1), /^Usage: !casino resetpts/);
        assert.equal(casino.balance(GROUP, JUDY), 1100);

        await call(ALICE, "!casino resetpts", message, { trusted: true });
        assert.match(sock.sent.at(-1), /^Reset @1313's casino balance to 1,000 points/);
        assert.equal(casino.balance(GROUP, JUDY), 1000);
        await call(JUDY, "!casino loan");
        assert.match(sock.sent.at(-1), /don't have a loan/);
        await call(JUDY, "!casino save");
        assert.match(sock.sent.at(-1), /no savings/);
        await call(JUDY, "!casino invest sell AAPL all");
        assert.match(sock.sent.at(-1), /don't own any AAPL/);
    }
    assert.equal(casino.balance(GROUP, KEN), 1200);

    await call(ALICE, "!casino resetpts @1515", { extendedTextMessage: { contextInfo: { mentionedJid: ["1515@s.whatsapp.net"] } } }, { trusted: true });
    assert.match(sock.sent.at(-1), /doesn't have a casino balance/);
});

test("resetcasinobal only does everyone, and only after a plain confirm", () => {
    casino.setStartPoints(1000);
    casino.resetBalances();
    casino.setStartPoints(400);
    const plain = { message: { conversation: "x" } };
    const mention = { mentionedJid: [BOB] };
    const quote = { participant: BOB, quotedMessage: { conversation: "hi" } };
    const refused = [
        [{ message: { extendedTextMessage: { contextInfo: mention } } }, ["@222"]],
        [{ message: { extendedTextMessage: { contextInfo: mention } } }, ["confirm", "@222"]],
        [{ message: { extendedTextMessage: { contextInfo: quote } } }, []],
        [{ message: { extendedTextMessage: { contextInfo: quote } } }, ["confirm"]],
        [{ message: { imageMessage: { contextInfo: quote } } }, ["confirm"]],
        [{ message: { ephemeralMessage: { message: { extendedTextMessage: { contextInfo: quote } } } } }, ["confirm"]],
        [plain, ["6591234567"]],
        [plain, ["confirm", "6591234567"]]
    ];
    for (const [msg, args] of refused) {
        assert.match(casino.resetAllCommand(msg, args), /!casino resetpts @user/);
    }
    assert.match(casino.resetAllCommand(plain, []), /Send !special resetcasinobal confirm/);
    assert.equal(casino.balance(GROUP, ALICE), 1000);
    assert.equal(casino.balance(GROUP, BOB), 1000);

    assert.match(casino.resetAllCommand({ message: { extendedTextMessage: { contextInfo: { expiration: 86400 } } } }, ["Confirm"]), /^Reset \d+ casino balances to 400 points/);
    assert.equal(casino.balance(GROUP, ALICE), 400);
    assert.equal(casino.balance(GROUP, BOB), 400);
});
