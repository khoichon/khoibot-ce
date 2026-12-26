const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");

process.env.CASINO_STATE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-")), "state.json");
process.env.ENABLE_EXTRA_GAMES = "1";

const settings = new Map();

function stub(file, exports) {
    const full = path.resolve(__dirname, file);
    require.cache[full] = { id: full, filename: full, loaded: true, exports };
}

stub("../config.js", { getGroupSetting: (chatId, key) => settings.get(`${chatId}:${key}`) ?? key === "gamesenabled", scopeOf: chatId => chatId });
stub("../logging.js", { log: { error() {}, warn() {}, info() {} }, describeSender: () => "", describeGroup: () => "" });
stub("../eggs.js", { event() {}, rps() {}, blackjack() {}, rolled() {}, coinLine() {} });
stub("../aitools.js", { askDesktop: async () => null });
stub("../moderation.js", { isToxic: async () => ({ toxic: false }) });
stub("../wordhelper.js", { randomWord: async () => "planet", getDefinition: async () => null, isRealWord: async () => true });

const casino = require("../casino.js");
const games = require("../games.js");

const GROUP = "123@g.us";
const OTHER = "456@g.us";
const ANN = "111@s.whatsapp.net";
const BEN = "222@s.whatsapp.net";
const CAT = "333@s.whatsapp.net";
const DAN = "444@lid";

const members = {
    [GROUP]: [{ id: ANN }, { id: BEN }, { id: DAN, phoneNumber: "444@s.whatsapp.net" }],
    [OTHER]: [{ id: CAT }]
};

function makeSock() {
    const sock = { sent: [], user: {} };
    sock.sendMessage = async (chatId, content) => sock.sent.push(content);
    sock.groupMetadata = async chatId => ({ participants: members[chatId] });
    sock.last = () => sock.sent.at(-1).text;
    return sock;
}

const message = (chatId, who, extra) => ({ key: { remoteJid: chatId, ...(chatId.endsWith("@g.us") ? { participant: who } : {}), ...extra }, message: {} });

function command(sock, who, text, chatId = GROUP, extra = {}) {
    return games.handleCommand(sock, message(chatId, who, extra), { chatId, senderJid: who, text, isGroup: chatId.endsWith("@g.us"), commandPrefix: "!" });
}

function say(sock, who, text, chatId = GROUP) {
    return games.handleAnswer(sock, message(chatId, who), { chatId, senderJid: who, text });
}

function win(who, kind, times = 1) {
    for (let i = 0; i < times; i++) {
        casino.recordWin(who, kind);
    }
}

test("nobody has won anything at the start", async () => {
    const sock = makeSock();
    await command(sock, ANN, "!leaderboard");
    assert.equal(sock.last(), "Nobody here has won any games yet.");
    await command(sock, ANN, "!top trivia weekly");
    assert.equal(sock.last(), "Nobody here has won a trivia game this week yet.");
});

test("wins count with points off and stay quiet", async () => {
    const sock = makeSock();
    assert.equal(await casino.award(sock, GROUP, ANN, "trivia"), 0);
    assert.equal(sock.sent.length, 0);
    await command(sock, ANN, "!leaderboard trivia");
    assert.equal(sock.last(), "Most trivia wins\n1. @111 - 1 win");
    assert.deepEqual(sock.sent.at(-1).mentions, [ANN]);
});

test("people outside the group are left out and the rows stay in order", async () => {
    const sock = makeSock();
    win(CAT, "chess", 9);
    win(BEN, "chessbot", 3);
    win("444@s.whatsapp.net", "ttt");
    win(DAN, "tttbot");
    win(BEN, "tournamentround", 5);
    await command(sock, ANN, "!top");
    assert.equal(sock.last(), "Most game wins\n1. @222 - 3 wins\n2. @444 - 2 wins\n3. @111 - 1 win");
    await command(sock, CAT, "!top", OTHER);
    assert.equal(sock.last(), "Most game wins\n1. @333 - 9 wins");
    await command(sock, ANN, "!leaderboard Tic Tac Toe");
    assert.equal(sock.last(), "Most tic-tac-toe wins\n1. @444 - 2 wins");
});

test("only the top 10 members show up", async () => {
    const sock = makeSock();
    const crowd = Array.from({ length: 12 }, (_, index) => `90${index}@s.whatsapp.net`);
    members["789@g.us"] = crowd.map(id => ({ id }));
    crowd.forEach((id, index) => win(id, "math", index + 1));
    await command(sock, ANN, "!leaderboard math", "789@g.us");
    const lines = sock.last().split("\n").slice(1);
    assert.equal(lines.length, 10);
    assert.equal(lines[0], "1. @9011 - 12 wins");
    assert.equal(lines[9], "10. @902 - 3 wins");
});

test("a dm shows your own wins and nobody else", async () => {
    const sock = makeSock();
    await command(sock, "222@lid", "!leaderboard", "222@lid", { remoteJidAlt: BEN });
    assert.match(sock.last(), /^You've got 3 game wins, \d+th on the whole bot\.\nchess: 3$/);
    await command(sock, "222@lid", "!leaderboard chess", "222@lid", { remoteJidAlt: BEN });
    assert.equal(sock.last(), "You've got 3 chess wins, 2nd on the whole bot.");
    await command(sock, ANN, "!top hangman", ANN);
    assert.equal(sock.last(), "You haven't won a hangman game yet.");
});

test("a game it doesn't know, games turned off and a failed member lookup", async () => {
    const sock = makeSock();
    await command(sock, ANN, "!leaderboard slots");
    assert.match(sock.last(), /don't keep score for that one/);
    settings.set(`${GROUP}:gamesenabled`, false);
    await command(sock, ANN, "!leaderboard");
    assert.match(sock.last(), /disabled games/);
    settings.delete(`${GROUP}:gamesenabled`);
    sock.groupMetadata = async () => { throw new Error("down"); };
    await command(sock, ANN, "!leaderboard");
    assert.match(sock.last(), /couldn't check who's in this group/);
});

test("the last word wins a word chain and the longest chain is kept", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const sock = makeSock();
    const play = async (chatId, players) => {
        await command(sock, players[0], "!wordchain", chatId);
        let letter = /start with ([A-Z])/.exec(sock.last())[1].toLowerCase();
        for (const [index, who] of players.entries()) {
            const next = "abcdefg"[index];
            await say(sock, who, `${letter}ox${next}`, chatId);
            letter = next;
        }
        t.mock.timers.tick(61 * 1000);
        await new Promise(resolve => setImmediate(resolve));
    };

    await play(GROUP, [ANN, BEN, ANN]);
    assert.equal(sock.last(), "The word chain has ended because nobody replied in time. 3 words were chained. @111 got the last word in and wins.");
    assert.deepEqual(sock.sent.at(-1).mentions, [ANN]);
    await command(sock, ANN, "!leaderboard word chain");
    assert.equal(sock.last(), "Most word chain wins\n1. @111 - 1 win\nLongest chain: 3 words, played by @111, @222.");

    await play(OTHER, [CAT, CAT, CAT, CAT]);
    assert.equal(sock.last(), "The word chain has ended because nobody replied in time. 4 words were chained.");
    await command(sock, ANN, "!leaderboard wordchain");
    assert.equal(sock.last(), "Most word chain wins\n1. @111 - 1 win\nLongest chain: 4 words.");
    await command(sock, CAT, "!leaderboard wordchain", OTHER);
    assert.equal(sock.last(), "Nobody here has won a word chain game yet.\nLongest chain: 4 words, played by @333.");
});

test("real games add a win for whoever won", async t => {
    const sock = makeSock();
    const count = async (who, game) => {
        await command(sock, who, `!top ${game}`, who);
        return Number(/got (\d+)/.exec(sock.last())?.[1] || 0);
    };

    await command(sock, ANN, "!anagram");
    await say(sock, BEN, "planet");
    assert.equal(await count(BEN, "anagram"), 1);

    await command(sock, ANN, "!hangman");
    await say(sock, ANN, "planet");
    assert.equal(await count(ANN, "hangman"), 1);

    t.mock.method(Math, "random", () => 0);
    await command(sock, ANN, "!rps paper");
    await command(sock, ANN, "!rps scissors");
    await command(sock, ANN, "!rps rock");
    assert.equal(await count(ANN, "rps"), 1);
});

test("a duel counts for the winner only", async t => {
    settings.set(`${GROUP}:pointsenabled`, true);
    settings.set(`${GROUP}:gambleenabled`, true);
    const sock = makeSock();
    t.mock.method(Math, "random", () => 0);
    const msg = message(GROUP, ANN);
    msg.message = { extendedTextMessage: { contextInfo: { mentionedJid: [BEN] } } };
    await casino.COMMANDS["!casino"](sock, msg, { chatId: GROUP, senderJid: ANN, text: "!casino duel @222 20", isGroup: true, commandPrefix: "!" });
    await command(sock, BEN, "!casino duel accept");
    await command(sock, ANN, "!leaderboard duel");
    assert.equal(sock.last(), "Most duel wins\n1. @111 - 1 win");
});

test("weekly starts over with the casino week and all time stays", async () => {
    const sock = makeSock();
    const realNow = Date.now;
    await command(sock, ANN, "!leaderboard chess weekly");
    assert.match(sock.last(), /^Most chess wins this week \(resets in .+\)\n1\. @222 - 3 wins$/);
    const start = realNow();
    Date.now = () => start + 7 * 24 * 60 * 60 * 1000;
    try {
        await command(sock, ANN, "!top weekly");
        assert.equal(sock.last(), "Nobody here has won any games this week yet.");
        await command(sock, ANN, "!leaderboard wordchain weekly");
        assert.equal(sock.last(), "Nobody here has won a word chain game this week yet.");
        await command(sock, ANN, "!leaderboard chess");
        assert.equal(sock.last(), "Most chess wins\n1. @222 - 3 wins");
        win(ANN, "chess");
        await command(sock, ANN, "!leaderboard chess weekly");
        assert.match(sock.last(), /\n1\. @111 - 1 win$/);
    } finally {
        Date.now = realNow;
    }
});

test("resetting the casino balances keeps the wins", async () => {
    const sock = makeSock();
    casino.resetBalances();
    await command(sock, ANN, "!leaderboard chess");
    assert.match(sock.last(), /1\. @222 - 3 wins/);
});
