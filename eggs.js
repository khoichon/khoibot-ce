const { getGroupSetting, setGroupSetting, isGroupEnabled, isTrusted } = require("./config.js");
const { reply } = require("./utils.js");
const { log } = require("./logging.js");
const data = require("./eggs-data.js");
const helpmenuData = require("./helpmenuegg-data.js");
const helpmenuegg = require("./helpmenuegg.js");
const lockdown = require("./lockdown.js");

const COOLDOWN_MS = 10 * 1000;
const HELP_WINDOW_MS = 2 * 60 * 1000;
const HELP_QUIET_MS = 30 * 1000;
const HELP_REPEATS = 3;
const HELP_VOICE = 0.1;
const HELP_POOL = 0.6;
const BLACKJACK_WINS = 2;
const BLACKJACK_QUIET_MS = 60 * 1000;
const WHOAMI_USES = 50;
const ROLL_REPEATS = 3;
const RPS_REPEATS = 3;
const RICK = "rick astley never gonna give you up";
const OWNER_WORDS = /\b(khoichon|maxwell|nohciohk)\b/i;
const WEB_COMMANDS = new Set(["websearch", "news", "reddit", "youtube", "hn", "read", "tldr", "expand", "redirects", "screenshot", "archive", "isup", "pinghost", "whois", "dns", "ip", "github", "gif", "image", "pokemon", "qr", "flight", "weather", "ytinfo", "song", "video"]);
const EXTRA_COMMANDS = new Set(["fact", "joke", "roast", "compliment", "ship", "define", "wiki", "quote", "translate", "ts", "tts", "ttssearch", "casino", "tscss", "sticker", "animsticker", "edit", "automute", "autounmute", "mute", "unmute", "shush", "unshush", "ban", "unban", "execute", "promote", "demote", "delete", "warn", "unwarn", "modlog", "warnings"]);

let random = Math.random;
let delay = 800;
let sudoGap = 3000;
const pending = new Map();
const secretCool = new Map();
const extraCool = new Map();
const helpHits = new Map();
const helpQuiet = new Map();
const helpLast = new Map();
const blackjackWins = new Map();
const blackjackQuiet = new Map();
const streaks = new Map();
const holidayCache = { raw: null, entries: [] };
const forced = new Map();
const names = new Map();
const MAX_NAMES = 2000;

function setRandom(fn) {
    random = fn || Math.random;
}

function setDelay(ms, gap = 3000) {
    delay = ms;
    sudoGap = gap;
}

function reset() {
    delay = 800;
    sudoGap = 3000;
    pending.clear();
    secretCool.clear();
    extraCool.clear();
    helpHits.clear();
    helpQuiet.clear();
    helpLast.clear();
    blackjackWins.clear();
    blackjackQuiet.clear();
    streaks.clear();
    forced.clear();
    names.clear();
    holidayCache.raw = null;
    holidayCache.entries = [];
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function hit(every) {
    return random() < 1 / every;
}

function force(chatId, ms) {
    if (ms > 0) {
        forced.set(chatId, Date.now() + ms);
    } else {
        forced.delete(chatId);
    }
}

function forcedUntil(chatId) {
    const until = forced.get(chatId) || 0;
    if (until <= Date.now()) {
        forced.delete(chatId);
        return 0;
    }
    return until;
}

function rare(chatId, every) {
    return forcedUntil(chatId) > 0 || hit(every);
}

function extraAllowed(chatId) {
    return forcedUntil(chatId) > 0 || cooled(extraCool, chatId);
}

function pick(list) {
    return list[Math.floor(random() * list.length)];
}

function isGroupChat(chatId) {
    return String(chatId || "").endsWith("@g.us");
}

function enabledFor(chatId) {
    return getGroupSetting(chatId, "eastereggs") !== false;
}

function usable(chatId) {
    return !lockdown.active() && enabledFor(chatId) && (!isGroupChat(chatId) || isGroupEnabled(chatId));
}

function moduleOff(cmd) {
    if (WEB_COMMANDS.has(cmd)) {
        return !require("./web.js").webEnabled();
    }
    if (EXTRA_COMMANDS.has(cmd)) {
        return !require("./extras.js").extraCommandsEnabled();
    }
    return false;
}

function cooled(map, chatId) {
    const now = Date.now();
    if ((map.get(chatId) || 0) > now) {
        return false;
    }
    map.set(chatId, now + COOLDOWN_MS);
    return true;
}

async function send(sock, msg, chatId, text) {
    try {
        if (msg) {
            await reply(sock, msg, text);
        } else {
            await sock.sendMessage(chatId, { text });
        }
    } catch (error) {
        log.error("eggs", "Could not send an easter egg:", error.message);
    }
}

async function voice(sock, msg, chatId, text) {
    try {
        const audio = await require("./aitools.js").textToSpeech(`us ${text}`);
        if (!audio) {
            return false;
        }
        await sock.sendMessage(chatId, { audio, mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: msg });
        return true;
    } catch (error) {
        log.error("eggs", "Could not make a voice note:", error.message);
        return false;
    }
}

function queue(msg, text) {
    const id = msg?.key?.id;
    if (!id) {
        return;
    }
    const list = pending.get(id) || [];
    list.push(text);
    pending.set(id, list);
}

async function finish(sock, msg) {
    const id = msg?.key?.id;
    const list = id ? pending.get(id) : null;
    if (!list) {
        return;
    }
    pending.delete(id);
    for (const text of list) {
        await sleep(delay);
        if (!usable(msg.key.remoteJid)) {
            return;
        }
        await send(sock, msg, msg.key.remoteJid, text);
    }
}

async function event(name, { sock, chatId, msg, when = true }) {
    try {
        const entry = data.EVENTS[name];
        if (!entry || !chatId || !usable(chatId)) {
            return false;
        }
        if (!when && forcedUntil(chatId) === 0) {
            return false;
        }
        if (entry.every && !rare(chatId, entry.every)) {
            return false;
        }
        if (!extraAllowed(chatId)) {
            return false;
        }
        const timer = setTimeout(() => {
            if (usable(chatId)) {
                send(sock, msg, chatId, entry.line);
            }
        }, delay);
        timer.unref?.();
        return true;
    } catch (error) {
        log.error("eggs", "An easter egg event failed:", error.message);
        return false;
    }
}

function streak(key, extend, limit) {
    const count = extend ? (streaks.get(key) || 0) + 1 : 0;
    if (count >= limit) {
        streaks.delete(key);
        return true;
    }
    streaks.set(key, count);
    return false;
}

function coinLine(chatId) {
    return enabledFor(chatId) && rare(chatId, 500) ? "it landed on its edge." : null;
}

function rolled(sock, msg, { chatId, senderJid, max }) {
    const full = streak(`roll:${chatId}:${senderJid}`, max, ROLL_REPEATS);
    event("rollstreak", { sock, chatId, msg, when: full });
}

function rps(sock, msg, { chatId, senderJid, tie }) {
    const full = streak(`rps:${chatId}:${senderJid}`, tie, RPS_REPEATS);
    event("rpsdraws", { sock, chatId, msg, when: full });
}

function blackjack(sock, msg, { chatId, senderJid, won }) {
    const key = `${chatId}:${senderJid}`;
    if (!won) {
        blackjackWins.delete(key);
        return;
    }
    event("houseamused", { sock, chatId, msg });
    const wins = (blackjackWins.get(key) || 0) + 1;
    if (wins >= BLACKJACK_WINS) {
        blackjackWins.delete(key);
        blackjackQuiet.set(key, Date.now() + BLACKJACK_QUIET_MS);
        return;
    }
    blackjackWins.set(key, wins);
}

function untrustLine(chatId, fallback) {
    return enabledFor(chatId) ? pick(data.UNTRUST_LINES) : fallback;
}

function adminRefusal(kind, chatId, ids, senderIds) {
    if (!enabledFor(chatId)) {
        return null;
    }
    if (kind === "demote" && ids.some(id => isTrusted(id))) {
        return data.SELF.demoteowner;
    }
    if (kind === "promote" && ids.some(id => senderIds.includes(String(id).split("@")[0].split(":")[0])) && !ids.some(id => isTrusted(id))) {
        return data.SELF.promoteself;
    }
    return null;
}

function selfLine(kind, chatId, fallback) {
    return enabledFor(chatId) && data.SELF[kind] ? data.SELF[kind] : fallback;
}

function holidayName(now = new Date()) {
    const raw = process.env.HELPMENU_EGG_DATES || helpmenuData.DEFAULT_DATES;
    if (holidayCache.raw !== raw) {
        holidayCache.raw = raw;
        holidayCache.entries = helpmenuegg.parseDates(raw);
    }
    const key = helpmenuegg.holidayToday(holidayCache.entries, helpmenuegg.singaporeToday(now));
    return key ? data.HOLIDAY_NAMES[key] || key : null;
}

async function plainHelp(sock, msg, { chatId, senderJid }) {
    if (!enabledFor(chatId)) {
        await reply(sock, msg, data.PLAIN_HELP.original);
        return;
    }
    const key = `${chatId}:${senderJid}`;
    const now = Date.now();
    if ((helpQuiet.get(key) || 0) > now) {
        return;
    }
    const hits = (helpHits.get(key) || []).filter(time => now - time < HELP_WINDOW_MS);
    hits.push(now);
    helpHits.set(key, hits);
    if (hits.length >= HELP_REPEATS) {
        helpHits.delete(key);
        helpQuiet.set(key, now + HELP_QUIET_MS);
        await reply(sock, msg, data.PLAIN_HELP.persistent);
        return;
    }
    const holiday = holidayName();
    if (holiday) {
        await reply(sock, msg, `happy ${holiday}, still no :)`);
        return;
    }
    const roll = forcedUntil(chatId) > 0 ? 0 : random();
    if (roll < HELP_VOICE && await voice(sock, msg, chatId, data.PLAIN_HELP.voice)) {
        return;
    }
    if (roll < HELP_VOICE + HELP_POOL) {
        const options = data.PLAIN_HELP.pool.filter(line => line !== helpLast.get(chatId));
        const line = pick(options);
        helpLast.set(chatId, line);
        await reply(sock, msg, line);
        return;
    }
    await reply(sock, msg, data.PLAIN_HELP.original);
}

function rememberName(msg) {
    const name = msg?.pushName;
    if (!name) {
        return;
    }
    for (const jid of [msg.key?.participant, msg.key?.participantAlt, msg.key?.remoteJidAlt]) {
        if (jid) {
            names.delete(jid);
            names.set(jid, name);
        }
    }
    while (names.size > MAX_NAMES) {
        names.delete(names.keys().next().value);
    }
}

function aboutOwner(input, msg) {
    if (OWNER_WORDS.test(input)) {
        return true;
    }
    const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    return mentioned.some(jid => isTrusted(jid) || OWNER_WORDS.test(names.get(jid) || ""));
}

function whoamiCount(chatId, senderJid) {
    const counts = { ...(getGroupSetting(chatId, "eggcounts") || {}) };
    const next = (Number(counts[senderJid]) || 0) + 1;
    counts[senderJid] = next;
    setGroupSetting(chatId, "eggcounts", counts);
    return next;
}

async function secret(sock, msg, { chatId, cmd, input }) {
    const lowered = input.toLowerCase();
    const full = `${cmd} ${lowered}`.trim();
    let lines = null;
    if (cmd === "sudo") {
        lines = ["khoichon is not in the sudoers file. this incident will be reported.", "it's ~not~ reported to khoichon"];
    } else if (/^rm -rf( \/)?$/.test(full)) {
        lines = ["nice try. i'm backed up on a raspberry pi in a network cupboard"];
    } else if (full === "hello there") {
        lines = ["general kenobi."];
    } else if (cmd === "blame") {
        lines = [rare(chatId, 10) ? "it was you." : "it was khoichon."];
    } else if (cmd === "thanks" || full === "thank you") {
        lines = [rare(chatId, 50) ? "don't you dare mention it" : "you're welcome."];
    }
    if (!lines) {
        return false;
    }
    if (!cooled(secretCool, chatId)) {
        return true;
    }
    await send(sock, msg, chatId, lines[0]);
    if (lines[1]) {
        await sleep(sudoGap);
        await send(sock, msg, chatId, lines[1]);
    }
    return true;
}

async function replacement(sock, msg, { chatId, isGroup, cmd, input }) {
    const lowered = input.toLowerCase();
    const bare = lowered.replace(/[?!.\s]+$/g, "").trim();
    let line = null;
    if (cmd === "ai" && bare === "are you alive") {
        line = rare(chatId, 100) ? "im khoichon" : "define alive.";
    } else if (cmd === "ts" && /khoichon/.test(lowered)) {
        line = "khoichon is not available for stickers.";
    } else if (cmd === "roast" && aboutOwner(input, msg)) {
        line = "i can't roast my creator. he knows where i live.";
    } else if (cmd === "define" && bare === "easter egg") {
        line = "a hidden joke. you're looking right at one!";
    } else if (cmd === "pfp" && aboutOwner(input, msg) && rare(chatId, 2)) {
        line = "khoichon/maxwell will kill me, so no i won't show it.";
    } else if (cmd === "flight" && lowered.includes("mh370")) {
        line = "i'd rather not.";
    } else if (cmd === "weather" && bare === "hell") {
        line = "hot. don't visit.";
    } else if (cmd === "weather" && bare === "north pole") {
        line = "cold. santa says hi.";
    } else if (cmd === "pokemon" && (bare === "mew" || bare === "mewtwo")) {
        line = "i'd catch it, but i'm busy.";
    }
    if (line) {
        await send(sock, msg, chatId, line);
        return true;
    }
    if (cmd === "qr" && lowered.includes("rickroll")) {
        await send(sock, msg, chatId, "nice try.");
        if (!(isGroup && getGroupSetting(chatId, "downloadmedia") === false)) {
            await require("./web.js").sendEggVideo(sock, msg, { chatId, isGroup, query: RICK });
        }
        return true;
    }
    return false;
}

async function before(sock, msg, { chatId, senderJid, text, trusted, groupAdmin, isGroup }) {
    try {
        rememberName(msg);
        if (!text || !text.startsWith("!") || !usable(chatId)) {
            return false;
        }
        const space = text.indexOf(" ");
        const cmd = (space === -1 ? text : text.slice(0, space)).slice(1).toLowerCase();
        const input = space === -1 ? "" : text.slice(space + 1).trim();
        const lowered = input.toLowerCase();
        const key = `${chatId}:${senderJid}`;

        if (moduleOff(cmd)) {
            return false;
        }

        if (cmd === "blackjack" && (blackjackQuiet.get(key) || 0) > Date.now()) {
            await send(sock, msg, chatId, data.BLACKJACK_SEVERE);
            return true;
        }

        if (await secret(sock, msg, { chatId, cmd, input })) {
            return true;
        }

        if (await replacement(sock, msg, { chatId, isGroup, cmd, input })) {
            return true;
        }

        if ((cmd === "song" || cmd === "video") && input && !(isGroup && getGroupSetting(chatId, "downloadmedia") === false) && rare(chatId, 500) && extraAllowed(chatId)) {
            const played = await require("./web.js").sendEggVideo(sock, msg, { chatId, isGroup, query: RICK, intro: "i have decided to play something else instead." });
            if (played) {
                return true;
            }
        }

        if (cmd === "tts" && input && rare(chatId, 150) && extraAllowed(chatId)) {
            await voice(sock, msg, chatId, "ahem ahem.");
        }

        if (cmd === "whoami" && !input && isGroup) {
            const uses = whoamiCount(chatId, senderJid);
            if (uses === WHOAMI_USES || forcedUntil(chatId) > 0) {
                queue(msg, "you know who you are by now.");
            }
        }

        if (cmd === "plot" && lowered.replace(/\s+/g, "") === "y=x") {
            queue(msg, "a line. very bold.");
        }
        if (cmd === "github" && lowered === "torvalds") {
            queue(msg, "kernel of truth. \u{1FAE1}");
        }

        const entry = data.AFTER[cmd];
        if (entry && (!entry.staff || trusted || groupAdmin) && !(cmd === "mod" && (lowered.startsWith("helpmenuenabled") || lowered.startsWith("helpmenutoggle"))) && rare(chatId, entry.every) && extraAllowed(chatId)) {
            queue(msg, pick(entry.lines));
        }
        return false;
    } catch (error) {
        log.error("eggs", "An easter egg check failed:", error.message);
        return false;
    }
}

module.exports = {
    before,
    finish,
    event,
    plainHelp,
    coinLine,
    rolled,
    rps,
    blackjack,
    untrustLine,
    adminRefusal,
    selfLine,
    holidayName,
    force,
    forcedUntil,
    setRandom,
    setDelay,
    reset
};
