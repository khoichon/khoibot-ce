const { proto } = require("baileys");
const { reply } = require("./utils.js");

const MAX_CACHED = 3000;
const MAX_LOGGED = 50;
const MAX_TEXT = 300;
const DEFAULT_SHOWN = 10;
const MAX_SHOWN = 25;

const cache = new Map();
const entries = new Map();

const REVOKE_STUB = proto?.WebMessageInfo?.StubType?.REVOKE ?? 1;

const userPart = jid => String(jid || "").split("@")[0].split(":")[0];

const clip = text => {
    const clean = String(text).replace(/\s+/g, " ").trim();
    return clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT)}...` : clean;
};

function remember(msg, text) {
    const id = msg?.key?.id;
    const clean = text ? clip(text) : "";
    if (!id || !clean) {
        return;
    }
    const key = `${msg.key.remoteJid}|${id}`;
    cache.delete(key);
    cache.set(key, {
        name: msg.pushName || null,
        jid: msg.key.participant || msg.key.participantAlt || msg.key.remoteJid,
        text: clean
    });
    if (cache.size > MAX_CACHED) {
        cache.delete(cache.keys().next().value);
    }
}

function add(chatId, entry) {
    const list = entries.get(chatId) || [];
    list.push({ ...entry, time: Date.now() });
    entries.set(chatId, list.slice(-MAX_LOGGED));
}

function recordDelete(chatId, id, deleterJid, deleterName) {
    const key = `${chatId}|${id}`;
    const found = cache.get(key);
    if (!found) {
        return false;
    }
    cache.delete(key);
    const byOther = deleterJid && userPart(deleterJid) !== userPart(found.jid);
    add(chatId, {
        kind: "delete",
        name: found.name || userPart(found.jid),
        text: found.text,
        by: byOther ? (deleterName || userPart(deleterJid)) : null
    });
    return true;
}

function recordEdit(chatId, id, newText, pushName) {
    const key = `${chatId}|${id}`;
    const found = cache.get(key);
    const clean = clip(newText);
    if (!clean) {
        return;
    }
    add(chatId, {
        kind: "edit",
        name: found?.name || pushName || (found ? userPart(found.jid) : "Someone"),
        before: found ? found.text : null,
        text: clean
    });
    if (found) {
        found.text = clean;
    }
}

function isRevokeUpdate(update) {
    return update?.messageStubType === REVOKE_STUB;
}

function clock(time) {
    return new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function lines(chatId, count) {
    const list = (entries.get(chatId) || []).slice(-count);
    return list.map(entry => {
        if (entry.kind === "edit") {
            return `${clock(entry.time)} ${entry.name} edited ${entry.before ? `"${entry.before}" to "${entry.text}"` : `a message (I never saw the original) to "${entry.text}"`}`;
        }
        return `${clock(entry.time)} ${entry.by ? `${entry.by} deleted a message from ${entry.name}` : `${entry.name} deleted`}: "${entry.text}"`;
    });
}

async function showLog(sock, msg, { chatId, text, isGroup, trusted, groupAdmin, commandPrefix }, { command, lines, title, empty }) {
    const [name, ...rest] = text.trim().split(/\s+/);
    if (name.toLowerCase() !== `!${command}`) {
        return false;
    }

    if (!isGroup) {
        await reply(sock, msg, `!${command} only works in groups.`);
        return true;
    }
    if (!trusted && !groupAdmin) {
        await reply(sock, msg, "You need to be a group admin or trusted.");
        return true;
    }

    let count = DEFAULT_SHOWN;
    if (rest.length) {
        const wanted = /^\d+$/.test(rest[0]) ? Number(rest[0]) : NaN;
        if (!Number.isInteger(wanted) || wanted < 1 || wanted > MAX_SHOWN) {
            await reply(sock, msg, `Usage: ${commandPrefix}${command} [1-${MAX_SHOWN}]`);
            return true;
        }
        count = wanted;
    }

    const shown = lines(chatId, count);
    if (!shown.length) {
        await reply(sock, msg, empty);
        return true;
    }

    await reply(sock, msg, [`Last ${shown.length} ${title}${shown.length === 1 ? "" : "s"}:`, "", ...shown].join("\n"));
    return true;
}

function handleCommand(sock, msg, ctx) {
    return showLog(sock, msg, ctx, {
        command: "deletelog",
        lines,
        title: "deleted or edited message",
        empty: "Nothing has been deleted or edited since I last started."
    });
}

module.exports = { remember, recordDelete, recordEdit, isRevokeUpdate, showLog, handleCommand };
