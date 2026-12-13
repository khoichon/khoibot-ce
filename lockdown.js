const fs = require("fs");
const path = require("path");
const { log } = require("./logging.js");

const STATE_FILE = process.env.LOCKDOWN_STATE_FILE || path.join(__dirname, "lockdown-state.json");
const CASINO_CLOSED_MS = 7 * 24 * 60 * 60 * 1000;

let state = load();

function load() {
    try {
        const saved = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
        const casinoUntil = Number(saved?.casinoUntil) || 0;
        if (saved && saved.on === true) {
            return { on: true, since: Number(saved.since) || Date.now(), casinoUntil };
        }
        return { on: false, since: 0, casinoUntil };
    } catch (error) {
        if (error.code !== "ENOENT") {
            log.warn("lockdown", "Could not read the lockdown state, so lockdown starts off:", error);
        }
    }
    return { on: false, since: 0, casinoUntil: 0 };
}

function save() {
    try {
        fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    } catch (error) {
        log.error("lockdown", "Could not save the lockdown state:", error);
    }
}

function active() {
    return state.on;
}

function setActive(on) {
    state = on ? { on: true, since: Date.now(), casinoUntil: 0 } : { on: false, since: 0, casinoUntil: Date.now() + CASINO_CLOSED_MS };
    save();
}

function casinoClosedUntil() {
    if (state.on) {
        return 0;
    }
    return state.casinoUntil > Date.now() ? state.casinoUntil : 0;
}

function timeZone() {
    const zone = process.env.EXTRA_TIMEZONE || "Asia/Singapore";
    try {
        new Intl.DateTimeFormat("en-GB", { timeZone: zone });
        return zone;
    } catch {
        return "Asia/Singapore";
    }
}

function describeTime(time) {
    return new Date(time).toLocaleString("en-GB", { timeZone: timeZone(), day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function casinoClosedText() {
    const until = casinoClosedUntil();
    if (!until) {
        return null;
    }
    return `The casino is closed after the lockdown, and opens again on ${describeTime(until)}.`;
}

function commandWord(text) {
    const word = String(text || "").trim().split(/\s+/)[0].toLowerCase();
    return word.startsWith("!") ? word.slice(1) : null;
}

function blocked({ text, trusted }) {
    if (!state.on) {
        return false;
    }
    const name = commandWord(text);
    if (trusted || name === null || name === "lockdown") {
        return false;
    }
    return true;
}

function describeSince() {
    const minutes = Math.max(0, Math.round((Date.now() - state.since) / 60000));
    if (minutes < 60) {
        return `${minutes} minute${minutes === 1 ? "" : "s"}`;
    }
    const hours = Math.round(minutes / 60);
    return `${hours} hour${hours === 1 ? "" : "s"}`;
}

function sayNow(sock, msg, text) {
    const send = (sock.sendMessageImmediate ?? sock.sendMessage).bind(sock);
    return send(msg.key.remoteJid, { text }, { quoted: msg });
}

async function handleCommand(sock, msg, { text, trusted, commandPrefix = "!" }) {
    if (commandWord(text) !== "lockdown") {
        return false;
    }
    if (!trusted) {
        if (!state.on) {
            await sayNow(sock, msg, "Only trusted users may use this command.");
        }
        return true;
    }

    const action = String(text).trim().split(/\s+/)[1]?.toLowerCase() || "";
    if (action !== "on" && action !== "off") {
        const casinoNote = !state.on && casinoClosedUntil() ? ` The casino opens again on ${describeTime(casinoClosedUntil())}.` : "";
        await sayNow(sock, msg, `Lockdown is ${state.on ? `on (for ${describeSince()} now)` : "off"}.${casinoNote}\nUsage: ${commandPrefix}lockdown on or ${commandPrefix}lockdown off`);
        return true;
    }

    const wantOn = action === "on";
    if (state.on === wantOn) {
        await sayNow(sock, msg, `Lockdown is already ${action}.`);
        return true;
    }

    setActive(wantOn);
    log.warn("lockdown", wantOn ? "Lockdown is on." : "Lockdown is off.");
    await sayNow(sock, msg, wantOn ? "Lockdown is on." : `Lockdown is off. The casino stays closed until ${describeTime(state.casinoUntil)}.`);
    return true;
}

module.exports = {
    active,
    blocked,
    casinoClosedUntil,
    casinoClosedText,
    handleCommand,

    _test: {
        setActive
    }
};
