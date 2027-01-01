const fs = require("fs");
const path = require("path");
const { normalizeMessageContent } = require("baileys");
const { getGroupSetting } = require("./config.js");
const { reply } = require("./utils.js");
const lockdown = require("./lockdown.js");
const { log } = require("./logging.js");
const { keepBrokenCopy } = require("./backup.js");
const { writeBehind } = require("./writebehind.js");
const { getQuote } = require("./stockprices.js");

const STATE_FILE = process.env.CASINO_STATE_FILE || path.join(__dirname, "casino-state.json");

const START_POINTS = 1000;
const MIN_RANK_BASE = 100;
const TIER_STEPS = [
    ["Bronze", 0],
    ["Silver", 1.5],
    ["Gold", 2.5],
    ["Platinum", 5],
    ["Diamond", 10],
    ["Master", 20],
    ["Legend", 40]
];

const MIN_BET = 10;
const MAX_BET = 10000;
const GAMBLE_WIN_CHANCE = 0.45;
const GAMBLE_COOLDOWN_MS = 8 * 1000;
const DAILY_COOLDOWN_MS = 20 * 60 * 60 * 1000;
const DAILY_STREAK_WINDOW_MS = 48 * 60 * 60 * 1000;
const DAILY_MAX_STREAK_BONUS = 50;
const HOURLY_EARN_CAP = 600;
const WIN_STREAK_WINDOW_MS = 15 * 60 * 1000;
const WIN_STREAK_MAX_BONUS = 0.5;
const TRICKLE_COOLDOWN_MS = 60 * 1000;
const TRICKLE_DAILY_CAP = 30;
const GIVE_FEE = 0.1;
const MIN_GIVE = 10;
const DUEL_TTL_MS = 60 * 1000;
const WEEKLY_PRIZES = [500, 300, 150];
const SG_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const GAME_NAMES = {
    anagram: "anagram",
    blackjack: "blackjack",
    chess: "chess",
    connect4: "connect 4",
    crossword: "crossword",
    decrypt: "decrypt",
    duel: "duel",
    hangman: "hangman",
    math: "math",
    minesweeper: "minesweeper",
    numguess: "number guessing",
    rps: "rock paper scissors",
    tournament: "tournament",
    trivia: "trivia",
    ttt: "tic-tac-toe",
    wordchain: "word chain",
    wordle: "wordle"
};

const SLOT_PAYOUTS = { triple7: 15, triple: 5, pair: 1.5 };

const MAX_GIFT = 1000000;
const DEFAULT_INTEREST = 5;
const MAX_INTEREST = 100;
const LOAN_PERIOD_MS = 12 * 60 * 60 * 1000;
const MIN_LOAN = 10;
const LOAN_CUT = 0.5;
const TRADE_FEE = 0.01;
const MIN_TRADE = 10;
const DEFAULT_SAVE_RATE = 1;
const SAVE_PERIOD_MS = 3 * 60 * 60 * 1000;
const MIN_SAVE_MS = 3 * 60 * 60 * 1000;
const MAX_SAVE_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_SAVE = 10;
const MAX_DEPOSITS = 5;

let data = { groups: {} };
let dirty = false;
let lastSaved = "";

function loadState() {
    try {
        const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
        if (parsed && typeof parsed === "object" && parsed.groups && typeof parsed.groups === "object") {
            data = parsed;
            lastSaved = JSON.stringify(data);
        }
    } catch (error) {
        if (error.code !== "ENOENT") {
            keepBrokenCopy(STATE_FILE);
            log.error("casino", "Could not read casino-state.json:", error);
        }
    }
}

loadState();

function saveNow() {
    if (!dirty) {
        return;
    }
    dirty = false;
    try {
        const text = JSON.stringify(data);
        if (text === lastSaved) {
            return;
        }
        const temp = `${STATE_FILE}.tmp`;
        fs.writeFileSync(temp, text, "utf8");
        fs.renameSync(temp, STATE_FILE);
        lastSaved = text;
    } catch (error) {
        log.error("casino", "Could not save casino-state.json:", error);
    }
}

const scheduleSave = writeBehind(saveNow);

function saveSoon() {
    dirty = true;
    scheduleSave();
}

function tag(jid) {
    return `@${String(jid).split("@")[0]}`;
}

function format(number) {
    return Number(number).toLocaleString("en-US");
}

function ordinal(n) {
    const rest = n % 100;
    if (rest >= 11 && rest <= 13) {
        return `${n}th`;
    }
    return `${n}${["th", "st", "nd", "rd"][n % 10] || "th"}`;
}

function enabled(chatId) {
    return typeof chatId === "string" && chatId.endsWith("@g.us") && Boolean(getGroupSetting(chatId, "pointsenabled"));
}

function gambleEnabled(chatId) {
    return enabled(chatId) && Boolean(getGroupSetting(chatId, "gambleenabled"));
}

function betsAllowed(chatId) {
    return !lockdown.casinoClosedUntil() && enabled(chatId) && Boolean(getGroupSetting(chatId, "casinoenabled"));
}

const EVERYONE = "all";

function groupOf() {
    if (!data.groups[EVERYONE]) {
        data.groups[EVERYONE] = { players: {}, weekId: null, weekly: {} };
    }
    return data.groups[EVERYONE];
}

function startPoints() {
    const saved = data.settings?.startPoints;
    return Number.isInteger(saved) && saved >= 0 ? saved : START_POINTS;
}

function setStartPoints(amount) {
    data.settings = { ...data.settings, startPoints: amount };
    saveSoon();
}

function interestRate() {
    const saved = data.settings?.interestRate;
    return typeof saved === "number" && saved >= 0 && saved <= MAX_INTEREST ? saved : DEFAULT_INTEREST;
}

function setInterestRate(rate) {
    data.settings = { ...data.settings, interestRate: rate };
    saveSoon();
}

function loanOf(chatId, jid, now = Date.now()) {
    const player = playerOf(chatId, jid);
    const loan = player.loan;
    if (!loan) {
        return null;
    }
    const periods = Math.max(0, Math.floor((now - loan.at) / LOAN_PERIOD_MS));
    if (periods) {
        loan.amount = Math.ceil(loan.amount * (1 + loan.rate / 100) ** periods);
        loan.at += periods * LOAN_PERIOD_MS;
        saveSoon();
    }
    return loan;
}

function payLoan(chatId, jid, amount) {
    const loan = loanOf(chatId, jid);
    if (!loan || amount <= 0) {
        return 0;
    }
    const paid = Math.min(amount, loan.amount);
    loan.amount -= paid;
    if (loan.amount <= 0) {
        playerOf(chatId, jid).loan = null;
    }
    saveSoon();
    return paid;
}

function earn(chatId, jid, amount) {
    const loan = loanOf(chatId, jid);
    const toLoan = loan ? payLoan(chatId, jid, Math.floor(amount * LOAN_CUT)) : 0;
    const result = change(chatId, jid, amount - toLoan);
    return { result, toLoan };
}

function loanText(toLoan) {
    return toLoan ? ` ${format(toLoan)} of it went to your loan.` : "";
}

function saveRate() {
    const saved = data.settings?.saveRate;
    return typeof saved === "number" && saved >= 0 && saved <= MAX_INTEREST ? saved : DEFAULT_SAVE_RATE;
}

function setSaveRate(rate) {
    data.settings = { ...data.settings, saveRate: rate };
    saveSoon();
}

function playerCount() {
    return Object.keys(groupOf().players).length;
}

function resetBalances() {
    const group = groupOf();
    const points = startPoints();
    for (const player of Object.values(group.players)) {
        player.points = points;
        player.loan = null;
        player.holdings = {};
        player.savings = [];
    }
    group.weekly = {};
    saveSoon();
    return Object.keys(group.players).length;
}

function samePerson(a, b) {
    return String(a).split("@")[0].split(":")[0] === String(b).split("@")[0].split(":")[0];
}

function resetPlayer(jid) {
    const group = groupOf();
    const key = Object.hasOwn(group.players, jid) ? jid : Object.keys(group.players).find(other => samePerson(other, jid));
    if (!key) {
        return null;
    }
    const player = group.players[key];
    player.points = startPoints();
    player.loan = null;
    player.holdings = {};
    player.savings = [];
    delete group.weekly[key];
    saveSoon();
    return key;
}

function playerOf(chatId, jid) {
    const group = groupOf(chatId);
    if (!group.players[jid]) {
        group.players[jid] = {
            points: startPoints(),
            wins: 0,
            streak: 0,
            lastWinAt: 0,
            dailyAt: 0,
            dailyStreak: 0,
            gambleAt: 0,
            hour: { start: 0, amount: 0 },
            chat: { day: "", amount: 0, at: 0 }
        };
        saveSoon();
    }
    return group.players[jid];
}

function balance(chatId, jid) {
    return playerOf(chatId, jid).points;
}

function rankBase() {
    return Math.max(MIN_RANK_BASE, startPoints());
}

function tiers() {
    const base = rankBase();
    return TIER_STEPS.map(([name, step]) => [name, Math.round(base * step)]);
}

function tierIndex(points) {
    const TIERS = tiers();
    let found = 0;
    for (let index = 0; index < TIERS.length; index++) {
        if (points >= TIERS[index][1]) {
            found = index;
        }
    }
    return found;
}

function tierName(points) {
    return tiers()[tierIndex(points)][0];
}

function change(chatId, jid, delta, { weekly = true } = {}) {
    const player = playerOf(chatId, jid);
    const before = player.points;
    player.points = Math.max(0, before + delta);
    const applied = player.points - before;
    if (weekly && applied !== 0) {
        const group = groupOf(chatId);
        group.weekly[jid] = (group.weekly[jid] || 0) + applied;
    }
    saveSoon();
    return { before, after: player.points, tierBefore: tierIndex(before), tierAfter: tierIndex(player.points) };
}

function tierNote(result) {
    if (result.tierAfter > result.tierBefore) {
        return `Rank up! You are now ${tiers()[result.tierAfter][0]}.`;
    }
    if (result.tierAfter < result.tierBefore) {
        return `You dropped to ${tiers()[result.tierAfter][0]}.`;
    }
    return "";
}

function standings(chatId) {
    const group = groupOf(chatId);
    return Object.entries(group.players)
        .map(([jid, player]) => ({ jid, points: player.points, wins: player.wins }))
        .sort((a, b) => b.points - a.points || b.wins - a.wins);
}

function position(chatId, jid) {
    const list = standings(chatId);
    return { place: list.findIndex(entry => entry.jid === jid) + 1, total: list.length };
}

function weekStartOf(now = Date.now()) {
    const shifted = new Date(now + SG_OFFSET_MS);
    const sinceMonday = (shifted.getUTCDay() + 6) % 7;
    const start = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - sinceMonday * DAY_MS;
    return start;
}

function weekId(now = Date.now()) {
    return new Date(weekStartOf(now)).toISOString().slice(0, 10);
}

function dayId(now = Date.now()) {
    return new Date(now + SG_OFFSET_MS).toISOString().slice(0, 10);
}

function timeLeftText(ms) {
    const minutes = Math.max(1, Math.ceil(ms / 60000));
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const rest = minutes % 60;
    if (days) {
        return `${days}d ${hours}h`;
    }
    if (hours) {
        return `${hours}h ${rest}m`;
    }
    return `${rest}m`;
}

function weekLeftText() {
    return timeLeftText(weekStartOf() + 7 * DAY_MS - Date.now());
}

function gameWins() {
    const current = weekId();
    if (!data.gameWins) {
        data.gameWins = { wins: {}, chain: null, weekId: current, weekly: {}, weeklyChain: null };
    }
    if (data.gameWins.weekId !== current) {
        Object.assign(data.gameWins, { weekId: current, weekly: {}, weeklyChain: null });
        saveSoon();
    }
    return data.gameWins;
}

function withoutDevice(jid) {
    return String(jid).replace(/:\d+(?=@)/, "");
}

function recordWin(jid, kind) {
    const game = kind.replace(/bot$/, "");
    if (!jid || !Object.hasOwn(GAME_NAMES, game)) {
        return;
    }
    const id = withoutDevice(jid);
    const { wins, weekly } = gameWins();
    for (const table of [wins, weekly]) {
        table[id] ||= {};
        table[id][game] = (table[id][game] || 0) + 1;
    }
    saveSoon();
}

function recordChain(count, players) {
    const saved = gameWins();
    for (const key of ["chain", "weeklyChain"]) {
        if (count > (saved[key]?.count || 0)) {
            saved[key] = { count, players: [...new Set([...players].map(withoutDevice))] };
            saveSoon();
        }
    }
}

async function send(sock, chatId, text, mentions = []) {
    try {
        await sock.sendMessage(chatId, { text, mentions });
    } catch (error) {
        log.error("casino", "Could not send a message:", error);
    }
}

async function weeklyCheck(sock, chatId) {
    const group = groupOf(chatId);
    const current = weekId();
    if (!group.weekId) {
        group.weekId = current;
        saveSoon();
        return;
    }
    if (group.weekId === current) {
        return;
    }

    const top = Object.entries(group.weekly)
        .filter(([, gained]) => gained > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, WEEKLY_PRIZES.length);

    const lines = [];
    const mentions = [];
    top.forEach(([jid, gained], index) => {
        const result = change(chatId, jid, WEEKLY_PRIZES[index], { weekly: false });
        lines.push(`${index + 1}. ${tag(jid)} gained ${format(gained)} points and wins ${format(WEEKLY_PRIZES[index])} (${tierName(result.after)})`);
        mentions.push(jid);
    });

    group.weekly = {};
    group.weekId = current;
    saveSoon();

    if (lines.length) {
        await send(sock, chatId, `Last week's top earners:\n${lines.join("\n")}`, mentions);
    }
}

function basePoints(kind, detail = {}) {
    const guesses = Number(detail.guesses) || 0;
    const byLevel = (table, fallback) => table[detail.level] ?? fallback;
    switch (kind) {
        case "decrypt":
            return 40;
        case "math":
            return byLevel({ easy: 20, medium: 30, hard: 50, impossible: 100, asian: 150 }, 30);
        case "numguess":
            return 30 + Math.max(0, Math.min(9, 10 - guesses)) * 2;
        case "wordle":
            return 40 + Math.max(0, 6 - guesses) * 5;
        case "anagram":
            return 30;
        case "hangman":
            return 30 + Math.max(0, 6 - (Number(detail.misses) || 0)) * 3;
        case "trivia":
            return byLevel({ easy: 10, medium: 20, hard: 30 }, 20);
        case "minesweeper":
            return byLevel({ easy: 50, medium: 80, hard: 150 }, 50);
        case "crossword":
            return 100;
        case "ttt":
            return 50;
        case "tttbot":
            return 15;
        case "connect4":
            return 60;
        case "connect4bot":
            return 25;
        case "chess":
            return 80;
        case "chessbot":
            return byLevel({ easy: 10, medium: 40, hard: 80 }, 40);
        case "tournamentround":
            return 10;
        case "tournament":
            return 150;
        default:
            return 0;
    }
}

async function award(sock, chatId, jid, kind, detail = {}) {
    recordWin(jid, kind);
    if (lockdown.casinoClosedUntil() || !enabled(chatId) || !jid) {
        return 0;
    }

    await weeklyCheck(sock, chatId);

    let base = basePoints(kind, detail);
    if (!base) {
        return 0;
    }
    const hints = Number(detail.hints) || 0;
    base = Math.round(base * Math.max(0.25, 1 - 0.25 * hints));

    const player = playerOf(chatId, jid);
    const now = Date.now();
    const streak = now - player.lastWinAt <= WIN_STREAK_WINDOW_MS ? player.streak + 1 : 1;
    const bonus = Math.min(WIN_STREAK_MAX_BONUS, 0.1 * (streak - 1));
    let amount = Math.round(base * (1 + bonus));

    if (now - player.hour.start >= 60 * 60 * 1000) {
        player.hour = { start: now, amount: 0 };
    }
    amount = Math.min(amount, HOURLY_EARN_CAP - player.hour.amount);
    if (amount <= 0) {
        return 0;
    }

    player.hour.amount += amount;
    player.streak = streak;
    player.lastWinAt = now;
    player.wins += 1;
    const { result, toLoan } = earn(chatId, jid, amount);

    const streakText = streak > 1 ? ` (win streak x${streak})` : "";
    const note = tierNote(result);
    await send(
        sock,
        chatId,
        `${tag(jid)} +${format(amount)} points${streakText}.${loanText(toLoan)} ${tierName(result.after)}, ${format(result.after)} total.${note ? ` ${note}` : ""}`,
        [jid]
    );
    return amount;
}

async function trickle(sock, chatId, jid) {
    if (lockdown.casinoClosedUntil() || !enabled(chatId) || !jid) {
        return;
    }

    await weeklyCheck(sock, chatId);
    await payMatured(sock, chatId, jid);

    const player = playerOf(chatId, jid);
    const now = Date.now();
    const today = dayId(now);
    if (player.chat.day !== today) {
        player.chat = { day: today, amount: 0, at: player.chat.at };
    }
    if (now - player.chat.at < TRICKLE_COOLDOWN_MS || player.chat.amount >= TRICKLE_DAILY_CAP) {
        return;
    }

    player.chat.at = now;
    player.chat.amount += 1;
    const result = change(chatId, jid, 1);
    if (result.tierAfter !== result.tierBefore) {
        await send(sock, chatId, `${tag(jid)} ${tierNote(result)}`, [jid]);
    }
}

function parseAmount(raw, points) {
    const word = String(raw || "").toLowerCase();
    let amount;
    if (word === "all") {
        amount = points;
    } else if (word === "half") {
        amount = Math.floor(points / 2);
    } else if (/^\d{1,9}$/.test(word)) {
        amount = Number(word);
    } else {
        return { error: "Give an amount like 100, half or all." };
    }

    if (amount > points) {
        return { error: `You only have ${format(points)} points.` };
    }
    if (amount > MAX_BET) {
        if (word === "all" || word === "half") {
            amount = MAX_BET;
        } else {
            return { error: `The most you can bet at once is ${format(MAX_BET)} points.` };
        }
    }
    if (amount < MIN_BET) {
        return { error: `The smallest bet is ${MIN_BET} points.` };
    }
    return { amount };
}

function parseBet(raw, chatId, jid) {
    return parseAmount(raw, balance(chatId, jid));
}

function placeBet(chatId, jid, amount) {
    const result = change(chatId, jid, -amount);
    return result.tierBefore;
}

function settleBet(chatId, jid, bet, returned, tierBefore) {
    const result = change(chatId, jid, returned);
    const net = returned - bet;
    const outcome = net > 0 ? `won ${format(net)}` : net < 0 ? `lost ${format(-net)}` : "got the bet back";
    const note = tierNote({ tierBefore, tierAfter: result.tierAfter });
    return `You ${outcome} points. ${format(result.after)} total (${tierName(result.after)}).${note ? ` ${note}` : ""}`;
}

function slotsPayout(reels) {
    const distinct = new Set(reels).size;
    if (distinct === 1 && reels[0] === "7️⃣") {
        return SLOT_PAYOUTS.triple7;
    }
    if (distinct === 1) {
        return SLOT_PAYOUTS.triple;
    }
    if (distinct === 2) {
        return SLOT_PAYOUTS.pair;
    }
    return 0;
}

function targetOf(msg) {
    const context = msg.message?.extendedTextMessage?.contextInfo;
    return context?.mentionedJid?.[0] || context?.participant || null;
}

function notReady(chatId, isGroup) {
    if (!isGroup) {
        return "The casino points only work in a group.";
    }
    if (!enabled(chatId)) {
        return "A moderator has not turned points on in this group. They can with !mod pointsenabled true.";
    }
    return lockdown.casinoClosedText();
}

async function showRank(sock, msg, chatId, jid, own, commandPrefix) {
    const player = playerOf(chatId, jid);
    const index = tierIndex(player.points);
    const { place, total } = position(chatId, jid);
    const TIERS = tiers();
    const next = TIERS[index + 1];
    const nextText = next ? ` ${format(next[1] - player.points)} more points for ${next[0]}.` : " That is the top rank.";
    const loan = loanOf(chatId, jid);
    const owes = loan ? ` Owes ${format(loan.amount)} on a loan.` : "";
    const lines = [`${tag(jid)}: ${TIERS[index][0]}, ${format(player.points)} points, ${ordinal(place)} of ${total}.${nextText}${owes}`];
    if (own) {
        lines.push(`Try ${commandPrefix}casino daily, top, weekly, gamble, duel or give.`);
    }
    await send(sock, chatId, lines.join("\n"), [jid]);
}

async function showTop(sock, chatId) {
    const list = standings(chatId).slice(0, 10);
    if (!list.length) {
        await send(sock, chatId, "Nobody has any points yet.");
        return;
    }
    const lines = list.map((entry, index) => `${index + 1}. ${tag(entry.jid)} - ${tierName(entry.points)} - ${format(entry.points)}`);
    await send(sock, chatId, `Top ${list.length}\n${lines.join("\n")}`, list.map(entry => entry.jid));
}

async function showWeekly(sock, chatId) {
    const group = groupOf(chatId);
    const list = Object.entries(group.weekly)
        .filter(([, gained]) => gained > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);
    const prizes = WEEKLY_PRIZES.map((prize, index) => `${ordinal(index + 1)} ${format(prize)}`).join(", ");
    const lines = list.map(([jid, gained], index) => `${index + 1}. ${tag(jid)} +${format(gained)}`);
    const body = lines.length ? lines.join("\n") : "Nobody has gained points this week yet.";
    await send(sock, chatId, `This week's top earners (resets in ${weekLeftText()})\n${body}\nPrizes: ${prizes}.`, list.map(([jid]) => jid));
}

async function claimDaily(sock, chatId, jid) {
    const player = playerOf(chatId, jid);
    const now = Date.now();
    const wait = player.dailyAt + DAILY_COOLDOWN_MS - now;
    if (wait > 0) {
        await send(sock, chatId, `${tag(jid)} you already claimed today. Come back in ${timeLeftText(wait)}.`, [jid]);
        return;
    }

    const streak = player.dailyAt && now - player.dailyAt <= DAILY_STREAK_WINDOW_MS ? player.dailyStreak + 1 : 1;
    const base = Math.max(25, Math.round(200 * 0.5 ** (player.points / (5 * rankBase()))));
    const bonus = Math.min(DAILY_MAX_STREAK_BONUS, (streak - 1) * 10);
    player.dailyAt = now;
    player.dailyStreak = streak;
    const { result, toLoan } = earn(chatId, jid, base + bonus);
    const note = tierNote(result);
    const streakText = streak > 1 ? ` (day ${streak} in a row)` : "";
    await send(
        sock,
        chatId,
        `${tag(jid)} claimed ${format(base + bonus)} points${streakText}.${loanText(toLoan)} ${tierName(result.after)}, ${format(result.after)} total.${note ? ` ${note}` : ""}`,
        [jid]
    );
}

async function gamble(sock, chatId, jid, raw) {
    const player = playerOf(chatId, jid);
    const now = Date.now();
    const wait = player.gambleAt + GAMBLE_COOLDOWN_MS - now;
    if (wait > 0) {
        await send(sock, chatId, `${tag(jid)} slow down, try again in ${Math.ceil(wait / 1000)}s.`, [jid]);
        return;
    }

    const parsed = parseAmount(raw, player.points);
    if (parsed.error) {
        await send(sock, chatId, `${tag(jid)} ${parsed.error}`, [jid]);
        return;
    }

    player.gambleAt = now;
    const won = Math.random() < GAMBLE_WIN_CHANCE;
    const result = change(chatId, jid, won ? parsed.amount : -parsed.amount);
    const note = tierNote(result);
    await send(
        sock,
        chatId,
        `${tag(jid)} bet ${format(parsed.amount)} and ${won ? "won" : "lost"}. ${tierName(result.after)}, ${format(result.after)} total.${note ? ` ${note}` : ""}`,
        [jid]
    );
}

const duels = new Map();

async function duel(sock, msg, chatId, jid, args, commandPrefix) {
    const pending = duels.get(chatId);
    const action = (args[0] || "").toLowerCase();

    if (action === "accept" || action === "decline") {
        if (!pending || pending.expires < Date.now()) {
            duels.delete(chatId);
            await send(sock, chatId, "There is no duel waiting.");
            return;
        }
        if (action === "decline") {
            if (jid !== pending.to && jid !== pending.from) {
                await send(sock, chatId, "That duel is not yours.");
                return;
            }
            duels.delete(chatId);
            await send(sock, chatId, `${tag(jid)} called off the duel.`, [jid]);
            return;
        }
        if (jid !== pending.to) {
            await send(sock, chatId, "Only the person who was challenged can accept.");
            return;
        }
        if (balance(chatId, pending.from) < pending.amount || balance(chatId, pending.to) < pending.amount) {
            duels.delete(chatId);
            await send(sock, chatId, "One of you no longer has enough points, so the duel was cancelled.");
            return;
        }

        duels.delete(chatId);
        const fromWins = Math.random() < 0.5;
        const winner = fromWins ? pending.from : pending.to;
        const loser = fromWins ? pending.to : pending.from;
        const won = change(chatId, winner, pending.amount);
        const lost = change(chatId, loser, -pending.amount);
        recordWin(winner, "duel");
        const notes = [tierNote(won) && `${tag(winner)} ${tierNote(won)}`, tierNote(lost) && `${tag(loser)} ${tierNote(lost)}`].filter(Boolean);
        await send(
            sock,
            chatId,
            [`${tag(winner)} beat ${tag(loser)} and takes ${format(pending.amount)} points.`, ...notes].join("\n"),
            [winner, loser]
        );
        return;
    }

    const target = targetOf(msg);
    if (!target) {
        await send(sock, chatId, `Usage: ${commandPrefix}casino duel @user <amount>`);
        return;
    }
    if (target === jid) {
        await send(sock, chatId, "You can't duel yourself.");
        return;
    }
    if (pending && pending.expires >= Date.now()) {
        await send(sock, chatId, "There is already a duel waiting in this group.");
        return;
    }

    const amountWord = args.find(word => !word.startsWith("@") && !/^\d{9,}$/.test(word));
    const parsed = parseAmount(amountWord, balance(chatId, jid));
    if (parsed.error) {
        await send(sock, chatId, `${tag(jid)} ${parsed.error}`, [jid]);
        return;
    }
    if (balance(chatId, target) < parsed.amount) {
        await send(sock, chatId, `${tag(target)} does not have ${format(parsed.amount)} points to put up.`, [target]);
        return;
    }

    duels.set(chatId, { from: jid, to: target, amount: parsed.amount, expires: Date.now() + DUEL_TTL_MS });
    await send(
        sock,
        chatId,
        `${tag(jid)} challenges ${tag(target)} to a duel for ${format(parsed.amount)} points. ${tag(target)}, send ${commandPrefix}casino duel accept within ${DUEL_TTL_MS / 1000} seconds.`,
        [jid, target]
    );
}

async function give(sock, msg, chatId, jid, args, commandPrefix) {
    const target = targetOf(msg);
    if (!target) {
        await send(sock, chatId, `Usage: ${commandPrefix}casino give @user <amount>`);
        return;
    }
    if (target === jid) {
        await send(sock, chatId, "You can't give points to yourself.");
        return;
    }

    const points = balance(chatId, jid);
    const word = (args.find(item => !item.startsWith("@") && !/^\d{9,}$/.test(item)) || "").toLowerCase();
    let amount;
    if (word === "all") {
        amount = points;
    } else if (word === "half") {
        amount = Math.floor(points / 2);
    } else if (/^\d{1,9}$/.test(word)) {
        amount = Number(word);
    } else {
        await send(sock, chatId, `Usage: ${commandPrefix}casino give @user <amount>`);
        return;
    }

    if (amount < MIN_GIVE) {
        await send(sock, chatId, `The smallest amount you can give is ${MIN_GIVE} points.`);
        return;
    }
    if (amount > points) {
        await send(sock, chatId, `${tag(jid)} you only have ${format(points)} points.`, [jid]);
        return;
    }

    const fee = Math.max(1, Math.ceil(amount * GIVE_FEE));
    const sent = change(chatId, jid, -amount, { weekly: false });
    const got = change(chatId, target, amount - fee, { weekly: false });
    const notes = [tierNote(sent) && `${tag(jid)} ${tierNote(sent)}`, tierNote(got) && `${tag(target)} ${tierNote(got)}`].filter(Boolean);
    await send(
        sock,
        chatId,
        [`${tag(jid)} gave ${tag(target)} ${format(amount - fee)} points (${format(fee)} went to the house).`, ...notes].join("\n"),
        [jid, target]
    );
}

function giftAmount(args) {
    const word = args.find(item => !item.startsWith("@") && !/^\d{9,}$/.test(item)) || "";
    return /^\d{1,7}$/.test(word) && Number(word) <= MAX_GIFT ? Number(word) : 0;
}

async function givePoints(sock, msg, chatId, jid, args, commandPrefix) {
    const target = targetOf(msg);
    const amount = giftAmount(args);
    if (!target || !amount) {
        await send(sock, chatId, `Usage: ${commandPrefix}casino givepts @user <1-${format(MAX_GIFT)}>, or reply to someone with ${commandPrefix}casino givepts <amount>`);
        return;
    }

    const result = change(chatId, target, amount, { weekly: false });
    const note = tierNote(result);
    log.info("casino", `${jid} gave ${target} ${amount} free points in ${chatId}`);
    await send(
        sock,
        chatId,
        `${tag(jid)} gave ${tag(target)} ${format(amount)} points. ${tierName(result.after)}, ${format(result.after)} total.${note ? ` ${tag(target)} ${note}` : ""}`,
        [jid, target]
    );
}

async function removePoints(sock, msg, chatId, jid, args, commandPrefix) {
    const target = targetOf(msg);
    const amount = giftAmount(args);
    if (!target || !amount) {
        await send(sock, chatId, `Usage: ${commandPrefix}casino removepts @user <1-${format(MAX_GIFT)}>, or reply to someone with ${commandPrefix}casino removepts <amount>`);
        return;
    }

    const result = change(chatId, target, -amount, { weekly: false });
    const taken = result.before - result.after;
    if (!taken) {
        await send(sock, chatId, `${tag(target)} doesn't have any points to take.`, [target]);
        return;
    }
    const note = tierNote(result);
    log.info("casino", `${jid} took ${taken} points from ${target} in ${chatId}`);
    await send(
        sock,
        chatId,
        `${tag(jid)} took ${format(taken)} points from ${tag(target)}${taken < amount ? ", that's all they had" : ""}. ${tierName(result.after)}, ${format(result.after)} total.${note ? ` ${tag(target)} ${note}` : ""}`,
        [jid, target]
    );
}

async function resetPoints(sock, msg, chatId, jid, commandPrefix) {
    const target = targetOf(msg);
    if (!target) {
        await send(sock, chatId, `Usage: ${commandPrefix}casino resetpts @user, or reply to someone with ${commandPrefix}casino resetpts`);
        return;
    }
    const key = resetPlayer(target);
    if (!key) {
        await send(sock, chatId, "That person doesn't have a casino balance yet.");
        return;
    }
    log.info("casino", `${jid} reset the balance of ${key} in ${chatId}`);
    await send(sock, chatId, `Reset ${tag(withoutDevice(key))}'s casino balance to ${format(startPoints())} points and cleared their loan, investments and savings.`, [key]);
}

function resetAllCommand(msg, args) {
    const context = Object.values(normalizeMessageContent(msg.message) || {}).find(part => part?.contextInfo)?.contextInfo;
    const word = args.join(" ").toLowerCase();
    if (context?.mentionedJid?.length || context?.participant || context?.quotedMessage || (word && word !== "confirm")) {
        return "This command resets everybody's casino balance, so I haven't touched anything. For one person use !casino resetpts @user. To reset everyone, send !special resetcasinobal on its own, not as a reply.";
    }
    const amount = format(startPoints());
    if (!word) {
        return `This puts all ${playerCount()} casino balances back to ${amount} points, wipes every loan, investment and savings deposit, and clears this week's leaderboard. It can't be undone. Send !special resetcasinobal confirm to do it.`;
    }
    const count = resetBalances();
    return `Reset ${count} casino ${count === 1 ? "balance" : "balances"} to ${amount} points.`;
}

function timeToInterest(loan) {
    return timeLeftText(loan.at + LOAN_PERIOD_MS - Date.now());
}

async function takeLoan(sock, chatId, jid, raw, commandPrefix) {
    const loan = loanOf(chatId, jid);
    if (!raw) {
        if (!loan) {
            await send(sock, chatId, `${tag(jid)} you don't have a loan. Borrow points with ${commandPrefix}casino loan <amount>, at ${interestRate()}% every 12 hours.`, [jid]);
            return;
        }
        await send(sock, chatId, `${tag(jid)} you owe ${format(loan.amount)} points at ${loan.rate}% every 12 hours. The next interest is added in ${timeToInterest(loan)}. Pay it back with ${commandPrefix}casino repay <amount|all>.`, [jid]);
        return;
    }
    if (loan) {
        await send(sock, chatId, `${tag(jid)} you already owe ${format(loan.amount)} points. Pay it back with ${commandPrefix}casino repay first.`, [jid]);
        return;
    }
    if (!/^\d{1,9}$/.test(raw)) {
        await send(sock, chatId, `Usage: ${commandPrefix}casino loan <amount>`);
        return;
    }

    const amount = Number(raw);
    if (amount < MIN_LOAN) {
        await send(sock, chatId, `${tag(jid)} the smallest loan is ${MIN_LOAN} points.`, [jid]);
        return;
    }

    const rate = interestRate();
    playerOf(chatId, jid).loan = { amount, at: Date.now(), rate };
    const result = change(chatId, jid, amount, { weekly: false });
    const note = tierNote(result);
    await send(
        sock,
        chatId,
        `${tag(jid)} borrowed ${format(amount)} points at ${rate}% every 12 hours. ${format(result.after)} total.${note ? ` ${note}` : ""}\nUntil it's paid back, half of what you earn goes to the loan. Pay it back with ${commandPrefix}casino repay <amount|all>.`,
        [jid]
    );
}

async function repayLoan(sock, chatId, jid, raw, commandPrefix) {
    const loan = loanOf(chatId, jid);
    if (!loan) {
        await send(sock, chatId, `${tag(jid)} you don't owe anything.`, [jid]);
        return;
    }

    const points = balance(chatId, jid);
    const word = String(raw || "").toLowerCase();
    let amount;
    if (word === "all") {
        amount = Math.min(points, loan.amount);
    } else if (/^\d{1,9}$/.test(word)) {
        amount = Math.min(Number(word), loan.amount);
    } else {
        await send(sock, chatId, `Usage: ${commandPrefix}casino repay <amount|all>`);
        return;
    }
    if (amount < 1) {
        await send(sock, chatId, `${tag(jid)} you don't have any points to pay with.`, [jid]);
        return;
    }
    if (amount > points) {
        await send(sock, chatId, `${tag(jid)} you only have ${format(points)} points.`, [jid]);
        return;
    }

    const paid = payLoan(chatId, jid, amount);
    const result = change(chatId, jid, -paid, { weekly: false });
    const left = playerOf(chatId, jid).loan;
    const note = tierNote(result);
    await send(
        sock,
        chatId,
        `${tag(jid)} paid back ${format(paid)} points. ${left ? `You still owe ${format(left.amount)}.` : "The loan is paid off."} ${format(result.after)} total.${note ? ` ${note}` : ""}`,
        [jid]
    );
}

function formatShares(shares) {
    return Number(shares.toFixed(shares >= 100 ? 2 : 4)).toLocaleString("en-US", { maximumFractionDigits: 4 });
}

function formatPrice(price) {
    return `$${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: price < 1 ? 6 : 2 })}`;
}

function signed(number) {
    return `${number >= 0 ? "+" : "-"}${format(Math.abs(Math.round(number)))}`;
}

function quoteProblem(quote, symbol) {
    if (quote.error === "bad") {
        return "That doesn't look like a ticker. Try something like AAPL, TSLA or BTC-USD.";
    }
    if (quote.error === "down") {
        return "I couldn't get stock prices right now. Try again in a bit.";
    }
    if (quote.error === "missing") {
        return `I couldn't find a price for ${String(symbol).toUpperCase()}.`;
    }
    if (quote.currency && quote.currency !== "USD") {
        return `${quote.symbol} is priced in ${quote.currency}. Only tickers priced in US dollars work for now.`;
    }
    return null;
}

function holdingsOf(chatId, jid) {
    const player = playerOf(chatId, jid);
    if (!player.holdings || typeof player.holdings !== "object") {
        player.holdings = {};
    }
    return player.holdings;
}

async function investPrice(sock, chatId, raw, commandPrefix) {
    if (!raw) {
        await send(sock, chatId, `Usage: ${commandPrefix}casino invest price <ticker>`);
        return;
    }
    const quote = await getQuote(raw);
    const problem = quoteProblem(quote, raw);
    if (problem) {
        await send(sock, chatId, problem);
        return;
    }
    const changeText = quote.previousClose
        ? `, ${quote.price >= quote.previousClose ? "+" : ""}${(((quote.price - quote.previousClose) / quote.previousClose) * 100).toFixed(2)}% today`
        : "";
    await send(sock, chatId, `${quote.symbol}${quote.name ? ` (${quote.name})` : ""} is ${formatPrice(quote.price)}${changeText}. 1 point is $1.`);
}

async function investBuy(sock, chatId, jid, args, commandPrefix) {
    const [symbolWord, amountWord] = args;
    if (!symbolWord || !amountWord) {
        await send(sock, chatId, `Usage: ${commandPrefix}casino invest buy <ticker> <points|half|all>`);
        return;
    }

    const points = balance(chatId, jid);
    const word = amountWord.toLowerCase();
    const amount = word === "all" ? points : word === "half" ? Math.floor(points / 2) : /^\d{1,9}$/.test(word) ? Number(word) : NaN;
    if (!Number.isInteger(amount)) {
        await send(sock, chatId, `Usage: ${commandPrefix}casino invest buy <ticker> <points|half|all>`);
        return;
    }
    if (amount < MIN_TRADE) {
        await send(sock, chatId, `${tag(jid)} the smallest buy is ${MIN_TRADE} points.`, [jid]);
        return;
    }
    if (amount > points) {
        await send(sock, chatId, `${tag(jid)} you only have ${format(points)} points.`, [jid]);
        return;
    }

    const quote = await getQuote(symbolWord);
    const problem = quoteProblem(quote, symbolWord);
    if (problem) {
        await send(sock, chatId, problem);
        return;
    }
    if (balance(chatId, jid) < amount) {
        await send(sock, chatId, `${tag(jid)} you don't have ${format(amount)} points anymore.`, [jid]);
        return;
    }

    const fee = Math.max(1, Math.round(amount * TRADE_FEE));
    const shares = (amount - fee) / quote.price;
    const holdings = holdingsOf(chatId, jid);
    const held = holdings[quote.symbol] || { shares: 0, cost: 0 };
    held.shares += shares;
    held.cost += amount;
    holdings[quote.symbol] = held;
    const result = change(chatId, jid, -amount);
    const note = tierNote(result);
    await send(
        sock,
        chatId,
        `${tag(jid)} bought ${formatShares(shares)} ${quote.symbol} at ${formatPrice(quote.price)} for ${format(amount)} points (${format(fee)} was the fee). You now have ${formatShares(held.shares)} ${quote.symbol}. ${format(result.after)} points left.${note ? ` ${note}` : ""}`,
        [jid]
    );
}

async function investSell(sock, chatId, jid, args, commandPrefix) {
    const [symbolWord, amountWord] = args;
    if (!symbolWord || !amountWord) {
        await send(sock, chatId, `Usage: ${commandPrefix}casino invest sell <ticker> <points|all>`);
        return;
    }

    const symbol = symbolWord.toUpperCase();
    const holdings = holdingsOf(chatId, jid);
    const held = holdings[symbol];
    if (!held || held.shares <= 0) {
        await send(sock, chatId, `${tag(jid)} you don't own any ${symbol}.`, [jid]);
        return;
    }

    const word = amountWord.toLowerCase();
    if (word !== "all" && !/^\d{1,9}$/.test(word)) {
        await send(sock, chatId, `Usage: ${commandPrefix}casino invest sell <ticker> <points|all>`);
        return;
    }

    const quote = await getQuote(symbol);
    const problem = quoteProblem(quote, symbol);
    if (problem) {
        await send(sock, chatId, problem);
        return;
    }

    const current = holdingsOf(chatId, jid)[symbol];
    if (!current || current.shares <= 0) {
        await send(sock, chatId, `${tag(jid)} you don't own any ${symbol}.`, [jid]);
        return;
    }
    const worth = current.shares * quote.price;
    let shares;
    if (word === "all") {
        shares = current.shares;
    } else {
        const wanted = Number(word);
        if (wanted < MIN_TRADE) {
            await send(sock, chatId, `${tag(jid)} the smallest sale is ${MIN_TRADE} points.`, [jid]);
            return;
        }
        if (wanted > worth + 0.5) {
            await send(sock, chatId, `${tag(jid)} your ${symbol} is only worth ${format(Math.floor(worth))} points.`, [jid]);
            return;
        }
        shares = Math.min(current.shares, wanted / quote.price);
    }

    const value = shares * quote.price;
    const fee = Math.max(1, Math.round(value * TRADE_FEE));
    const received = Math.max(0, Math.floor(value) - fee);
    const costPart = current.cost * (shares / current.shares);
    current.shares -= shares;
    current.cost -= costPart;
    if (current.shares <= 1e-9) {
        delete holdingsOf(chatId, jid)[symbol];
    }
    const result = change(chatId, jid, received);
    const note = tierNote(result);
    await send(
        sock,
        chatId,
        `${tag(jid)} sold ${formatShares(shares)} ${symbol} at ${formatPrice(quote.price)} for ${format(received)} points (${format(fee)} was the fee), ${signed(received - costPart)} on what it cost. ${format(result.after)} points total.${note ? ` ${note}` : ""}`,
        [jid]
    );
}

async function investList(sock, chatId, jid, commandPrefix) {
    const holdings = holdingsOf(chatId, jid);
    const symbols = Object.keys(holdings);
    if (!symbols.length) {
        await send(sock, chatId, `${tag(jid)} you don't own any stocks. Try ${commandPrefix}casino invest buy <ticker> <points>, and ${commandPrefix}casino invest price <ticker> to check one first.`, [jid]);
        return;
    }

    const quotes = await Promise.all(symbols.map(symbol => getQuote(symbol)));
    let totalWorth = 0;
    let totalCost = 0;
    let missing = false;
    const lines = symbols.map((symbol, index) => {
        const held = holdings[symbol];
        const quote = quotes[index];
        totalCost += held.cost;
        if (quote.error || !(quote.price > 0)) {
            missing = true;
            return `${symbol}: ${formatShares(held.shares)} shares, no price right now`;
        }
        const worth = held.shares * quote.price;
        totalWorth += worth;
        return `${symbol}: ${formatShares(held.shares)} shares, worth ${format(Math.floor(worth))} (${signed(worth - held.cost)})`;
    });
    const total = missing
        ? "Some prices are missing, so there is no total right now."
        : `Worth ${format(Math.floor(totalWorth))} in total, ${signed(totalWorth - totalCost)} overall.`;
    await send(sock, chatId, `${tag(jid)}'s investments\n${lines.join("\n")}\n${total}`, [jid]);
}

async function invest(sock, chatId, jid, args, commandPrefix) {
    const action = (args[0] || "").toLowerCase();
    if (!action) {
        await investList(sock, chatId, jid, commandPrefix);
        return;
    }
    if (action === "price") {
        await investPrice(sock, chatId, args[1], commandPrefix);
        return;
    }
    if (action === "buy") {
        await investBuy(sock, chatId, jid, args.slice(1), commandPrefix);
        return;
    }
    if (action === "sell") {
        await investSell(sock, chatId, jid, args.slice(1), commandPrefix);
        return;
    }
    await send(sock, chatId, `Usage: ${commandPrefix}casino invest [price <ticker>|buy <ticker> <points>|sell <ticker> <points|all>]`);
}

function savingsOf(chatId, jid) {
    const player = playerOf(chatId, jid);
    if (!Array.isArray(player.savings)) {
        player.savings = [];
    }
    return player.savings;
}

function depositPayout(deposit) {
    const periods = Math.floor((deposit.until - deposit.at) / SAVE_PERIOD_MS);
    return Math.floor(deposit.amount * (1 + deposit.rate / 100) ** periods);
}

function parseSaveTime(raw) {
    const match = /^(\d{1,3})(h|d)?$/i.exec(String(raw || "").trim());
    if (!match) {
        return null;
    }
    const ms = Number(match[1]) * ((match[2] || "d").toLowerCase() === "h" ? 60 * 60 * 1000 : DAY_MS);
    return ms >= MIN_SAVE_MS && ms <= MAX_SAVE_MS ? ms : null;
}

async function payMatured(sock, chatId, jid) {
    const savings = savingsOf(chatId, jid);
    const now = Date.now();
    const ready = savings.filter(deposit => deposit.until <= now);
    if (!ready.length) {
        return;
    }
    playerOf(chatId, jid).savings = savings.filter(deposit => deposit.until > now);
    const paid = ready.reduce((sum, deposit) => sum + depositPayout(deposit), 0);
    const saved = ready.reduce((sum, deposit) => sum + deposit.amount, 0);
    const result = change(chatId, jid, paid, { weekly: false });
    const note = tierNote(result);
    await send(
        sock,
        chatId,
        `${tag(jid)} your savings of ${format(saved)} points unlocked and paid out ${format(paid)} (${signed(paid - saved)}). ${format(result.after)} points total.${note ? ` ${note}` : ""}`,
        [jid]
    );
}

async function save(sock, chatId, jid, args, commandPrefix) {
    const savings = savingsOf(chatId, jid);
    if (!args.length) {
        if (!savings.length) {
            await send(sock, chatId, `${tag(jid)} you have no savings. Lock points away with ${commandPrefix}casino save <points> <time>, like 1000 3d or 500 12h, for ${saveRate()}% every 3 hours.`, [jid]);
            return;
        }
        const lines = savings.map((deposit, index) => `${index + 1}. ${format(deposit.amount)} points, pays ${format(depositPayout(deposit))}, unlocks in ${timeLeftText(deposit.until - Date.now())}`);
        await send(sock, chatId, `${tag(jid)}'s savings\n${lines.join("\n")}\nTake one out early with ${commandPrefix}casino withdraw <number>, but it loses the interest.`, [jid]);
        return;
    }

    const usage = `Usage: ${commandPrefix}casino save <points|half|all> <time>, from 3h to 30d, like 1000 3d or 500 12h`;
    const points = balance(chatId, jid);
    const word = String(args[0]).toLowerCase();
    const amount = word === "all" ? points : word === "half" ? Math.floor(points / 2) : /^\d{1,9}$/.test(word) ? Number(word) : NaN;
    const length = parseSaveTime(args[1]);
    if (!Number.isInteger(amount) || length === null) {
        await send(sock, chatId, usage);
        return;
    }
    if (amount < MIN_SAVE) {
        await send(sock, chatId, `${tag(jid)} the smallest deposit is ${MIN_SAVE} points.`, [jid]);
        return;
    }
    if (amount > points) {
        await send(sock, chatId, `${tag(jid)} you only have ${format(points)} points.`, [jid]);
        return;
    }
    if (savings.length >= MAX_DEPOSITS) {
        await send(sock, chatId, `${tag(jid)} you can only have ${MAX_DEPOSITS} deposits at once.`, [jid]);
        return;
    }

    const now = Date.now();
    const deposit = { amount, at: now, until: now + length, rate: saveRate() };
    savings.push(deposit);
    const result = change(chatId, jid, -amount, { weekly: false });
    const note = tierNote(result);
    await send(
        sock,
        chatId,
        `${tag(jid)} locked away ${format(amount)} points for ${timeLeftText(length)} at ${deposit.rate}% every 3 hours. It pays back ${format(depositPayout(deposit))}. ${format(result.after)} points left.${note ? ` ${note}` : ""}`,
        [jid]
    );
}

async function withdraw(sock, chatId, jid, raw, commandPrefix) {
    const savings = savingsOf(chatId, jid);
    const index = Number(raw) - 1;
    if (!/^\d{1,2}$/.test(String(raw || "")) || !savings[index]) {
        await send(sock, chatId, savings.length ? `Usage: ${commandPrefix}casino withdraw <number>, the number from ${commandPrefix}casino save` : `${tag(jid)} you have no savings.`, [jid]);
        return;
    }
    const [deposit] = savings.splice(index, 1);
    saveSoon();
    const result = change(chatId, jid, deposit.amount, { weekly: false });
    const note = tierNote(result);
    await send(
        sock,
        chatId,
        `${tag(jid)} took out ${format(deposit.amount)} points early, so there is no interest. ${format(result.after)} points total.${note ? ` ${note}` : ""}`,
        [jid]
    );
}

async function handleCasino(sock, msg, { chatId, senderJid, text, isGroup, trusted, groupAdmin, commandPrefix }) {
    const problem = notReady(chatId, isGroup);
    if (problem) {
        await reply(sock, msg, problem);
        return;
    }

    await weeklyCheck(sock, chatId);
    await payMatured(sock, chatId, senderJid);

    const words = text.trim().split(/\s+/).slice(1);
    const sub = (words[0] || "").toLowerCase();
    const rest = words.slice(1);

    if (sub === "" || sub === "rank") {
        const target = sub === "rank" ? targetOf(msg) : null;
        await showRank(sock, msg, chatId, target || senderJid, !target, commandPrefix);
        return;
    }
    if (sub === "top") {
        await showTop(sock, chatId);
        return;
    }
    if (sub === "weekly") {
        await showWeekly(sock, chatId);
        return;
    }
    if (sub === "daily") {
        await claimDaily(sock, chatId, senderJid);
        return;
    }
    if (sub === "givepts") {
        if (!trusted && !groupAdmin) {
            await reply(sock, msg, "Only group admins and trusted users can give out free points.");
            return;
        }
        await givePoints(sock, msg, chatId, senderJid, rest, commandPrefix);
        return;
    }
    if (sub === "removepts") {
        if (!trusted && !groupAdmin) {
            await reply(sock, msg, "Only group admins and trusted users can take points away.");
            return;
        }
        await removePoints(sock, msg, chatId, senderJid, rest, commandPrefix);
        return;
    }
    if (sub === "resetpts") {
        if (!trusted) {
            await reply(sock, msg, "Only trusted users can reset someone's points.");
            return;
        }
        await resetPoints(sock, msg, chatId, senderJid, commandPrefix);
        return;
    }
    if (sub === "invest") {
        await invest(sock, chatId, senderJid, rest, commandPrefix);
        return;
    }
    if (sub === "save") {
        await save(sock, chatId, senderJid, rest, commandPrefix);
        return;
    }
    if (sub === "withdraw") {
        await withdraw(sock, chatId, senderJid, rest[0], commandPrefix);
        return;
    }
    if (sub === "loan") {
        await takeLoan(sock, chatId, senderJid, rest[0], commandPrefix);
        return;
    }
    if (sub === "repay") {
        await repayLoan(sock, chatId, senderJid, rest[0], commandPrefix);
        return;
    }
    if (sub === "give") {
        await give(sock, msg, chatId, senderJid, rest, commandPrefix);
        return;
    }
    if (sub === "gamble" || sub === "duel") {
        if (!gambleEnabled(chatId)) {
            await reply(sock, msg, "A moderator has not turned gambling on in this group. They can with !mod gambleenabled true.");
            return;
        }
        if (sub === "gamble") {
            await gamble(sock, chatId, senderJid, rest[0]);
        } else {
            await duel(sock, msg, chatId, senderJid, rest, commandPrefix);
        }
        return;
    }

    await reply(sock, msg, `Usage: ${commandPrefix}casino [rank [@user]|top|weekly|daily|gamble <amount>|duel @user <amount>|give @user <amount>|givepts @user <amount>|removepts @user <amount>|resetpts @user|loan [amount]|repay <amount|all>|invest|save|withdraw]`);
}

function winCount(table, ids, game) {
    let total = 0;
    for (const id of ids) {
        for (const [name, count] of Object.entries(table[id] || {})) {
            if (!game || name === game) {
                total += count;
            }
        }
    }
    return total;
}

function plural(count, word) {
    return `${format(count)} ${word}${count === 1 ? "" : "s"}`;
}

async function showGroupWins(sock, msg, chatId, { table, chain, game, weekly }) {
    let members;
    try {
        members = (await sock.groupMetadata(chatId)).participants
            .map(member => [...new Set([member.id, member.lid, member.phoneNumber, member.jid].filter(Boolean).map(withoutDevice))]);
    } catch (error) {
        log.error("casino", "Could not get the group members for the leaderboard:", error);
        await reply(sock, msg, "I couldn't check who's in this group right now. Try again in a bit.");
        return;
    }

    const list = members
        .map(ids => ({ jid: ids[0], wins: winCount(table, ids, game) }))
        .filter(entry => entry.wins > 0)
        .sort((a, b) => b.wins - a.wins)
        .slice(0, 10);
    const mentions = list.map(entry => entry.jid);
    const lines = list.length
        ? [
            `Most ${game ? GAME_NAMES[game] : "game"} wins${weekly ? ` this week (resets in ${weekLeftText()})` : ""}`,
            ...list.map((entry, index) => `${index + 1}. ${tag(entry.jid)} - ${plural(entry.wins, "win")}`)
        ]
        : [`Nobody here has won ${game ? `a ${GAME_NAMES[game]} game` : "any games"}${weekly ? " this week" : ""} yet.`];
    if (chain) {
        const players = members.filter(ids => ids.some(id => chain.players.includes(id))).map(ids => ids[0]);
        lines.push(`Longest chain${weekly ? " this week" : ""}: ${plural(chain.count, "word")}${players.length ? `, played by ${players.map(tag).join(", ")}` : ""}.`);
        mentions.push(...players);
    }
    await send(sock, chatId, lines.join("\n"), [...new Set(mentions)]);
}

async function showOwnWins(sock, msg, { table, chain, game, weekly }) {
    const mine = [msg.key.remoteJid, msg.key.remoteJidAlt].filter(Boolean).map(withoutDevice);
    const when = weekly ? " this week" : "";
    const wins = winCount(table, mine, game);
    const lines = [];
    if (wins) {
        const ahead = Object.keys(table).filter(id => !mine.includes(id) && winCount(table, [id], game) > wins).length;
        lines.push(`You've got ${plural(wins, `${game ? GAME_NAMES[game] : "game"} win`)}${when}, ${ordinal(ahead + 1)} on the whole bot.`);
        if (!game) {
            const each = Object.keys(GAME_NAMES)
                .map(name => ({ name, count: winCount(table, mine, name) }))
                .filter(entry => entry.count > 0)
                .sort((a, b) => b.count - a.count);
            lines.push(each.map(entry => `${GAME_NAMES[entry.name]}: ${format(entry.count)}`).join(", "));
        }
    } else {
        lines.push(`You haven't won ${game ? `a ${GAME_NAMES[game]} game` : "any games"}${when} yet.`);
    }
    if (chain) {
        lines.push(`Longest chain${when}: ${plural(chain.count, "word")}${chain.players.some(id => mine.includes(id)) ? ", and you were in it" : ""}.`);
    }
    await reply(sock, msg, lines.join("\n"));
}

async function handleLeaderboard(sock, msg, { chatId, text, isGroup, commandPrefix }) {
    if (isGroup && !getGroupSetting(chatId, "gamesenabled")) {
        await reply(sock, msg, "A moderator has disabled games in this group.");
        return;
    }

    const words = text.trim().toLowerCase().split(/\s+/).slice(1);
    const weekly = words.includes("weekly");
    const squash = name => name.replace(/[^a-z0-9]/g, "");
    const wanted = words.filter(word => word !== "weekly").join("");
    const game = wanted ? Object.keys(GAME_NAMES).find(name => [name, squash(GAME_NAMES[name])].includes(squash(wanted))) : null;
    if (wanted && !game) {
        await reply(sock, msg, `I don't keep score for that one. Usage: ${commandPrefix}leaderboard [game] [weekly]\nGames: ${Object.keys(GAME_NAMES).join(", ")}`);
        return;
    }

    const saved = gameWins();
    const view = {
        table: weekly ? saved.weekly : saved.wins,
        chain: game === "wordchain" ? (weekly ? saved.weeklyChain : saved.chain) : null,
        game,
        weekly
    };
    if (isGroup) {
        await showGroupWins(sock, msg, chatId, view);
    } else {
        await showOwnWins(sock, msg, view);
    }
}

const COMMANDS = {
    "!casino": handleCasino,
    "!leaderboard": handleLeaderboard,
    "!top": handleLeaderboard
};

module.exports = {
    COMMANDS,
    enabled,
    gambleEnabled,
    betsAllowed,
    award,
    recordWin,
    recordChain,
    trickle,
    balance,
    startPoints,
    setStartPoints,
    playerCount,
    resetBalances,
    resetPlayer,
    resetAllCommand,
    interestRate,
    setInterestRate,
    saveRate,
    setSaveRate,
    parseBet,
    placeBet,
    settleBet,
    slotsPayout,
    weekId,
    basePoints,
    tierName,
    tiers
};
