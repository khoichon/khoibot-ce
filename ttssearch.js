const { reply } = require("./utils.js");
const { log } = require("./logging.js");

const SEARCH_URL = "https://api.fish.audio/model";
const PICK_COUNT = 5;
const PICK_TTL_MS = 5 * 60 * 1000;
const SEARCH_TIMEOUT_MS = 15 * 1000;
const MAX_SEARCHES = 4;

const pending = new Map();
const choosing = new Set();
let searching = 0;

function pickKey(ctx) {
    return `${ctx.chatId}:${ctx.senderJid}`;
}

function shorten(text, length) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    return clean.length > length ? `${clean.slice(0, length - 1)}...` : clean;
}

async function searchVoices(query) {
    const params = new URLSearchParams({ title: query, page_size: String(PICK_COUNT), sort_by: "score" });
    const headers = process.env.FISH_API_KEY ? { Authorization: `Bearer ${process.env.FISH_API_KEY}` } : {};
    const response = await fetch(`${SEARCH_URL}?${params}`, { headers, signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS) });
    if (!response.ok) {
        throw new Error(`fish audio answered ${response.status}`);
    }
    const data = await response.json();
    return (Array.isArray(data.items) ? data.items : [])
        .filter(item => /^[0-9a-f]{32}$/.test(String(item._id)))
        .slice(0, PICK_COUNT)
        .map(item => ({
            id: item._id,
            title: item.title,
            languages: Array.isArray(item.languages) ? item.languages : [],
            author: item.author?.nickname || ""
        }));
}

async function handleTtssearch(sock, msg, ctx) {
    const query = String(ctx.text || "").replace(/^\S+\s*/, "").trim();
    if (!query) {
        await reply(sock, msg, `Usage: ${ctx.commandPrefix}ttssearch <query>, for example ${ctx.commandPrefix}ttssearch excited person \nIt searches Fish Audio for voices. Reply with a number to get the voice id, then use it like ${ctx.commandPrefix}tts <voice id> hello there.`);
        return;
    }

    const key = pickKey(ctx);
    if (ctx.senderJid === ctx.chatId && ctx.chatId.endsWith("@g.us")) {
        await reply(sock, msg, "I cannot tell who you are in this chat, so please try again in a moment.");
        return;
    }
    if (choosing.has(key)) {
        await reply(sock, msg, "I am still working on your last search. Please wait a moment.");
        return;
    }
    if (searching >= MAX_SEARCHES) {
        await reply(sock, msg, "I am searching for other people right now. Please try again in a moment.");
        return;
    }

    choosing.add(key);
    try {
        searching++;
        let voices;
        try {
            voices = await searchVoices(query);
        } catch (error) {
            log.error("ttssearch", "Could not search Fish Audio:", error.message);
            await reply(sock, msg, "I could not search Fish Audio right now. Please try again later.");
            return;
        } finally {
            searching--;
        }
        if (!voices.length) {
            await reply(sock, msg, `I could not find a voice with "${shorten(query, 50)}" in it.`);
            return;
        }

        const lines = voices.map((voice, index) => {
            const languages = voice.languages.length ? ` [${voice.languages.slice(0, 3).join(", ")}]` : "";
            const author = voice.author ? ` by ${shorten(voice.author, 25)}` : "";
            return `${index + 1}. ${shorten(voice.title, 60)}${languages}${author}\nhttps://fish.audio/m/${voice.id}`;
        });
        await reply(sock, msg, `*Voices for ${shorten(query, 50)}*\n${lines.join("\n")}\n\nReply with a number from 1 to ${voices.length} to get its voice id, or cancel to cancel.`);

        for (const [oldKey, old] of pending) {
            if (old.expires <= Date.now()) {
                pending.delete(oldKey);
            }
        }
        pending.set(key, { voices, expires: Date.now() + PICK_TTL_MS });
    } finally {
        choosing.delete(key);
    }
}

async function handlePick(sock, msg, ctx) {
    const key = pickKey(ctx);
    const saved = pending.get(key);
    if (!saved) {
        return false;
    }
    if (saved.expires <= Date.now()) {
        pending.delete(key);
        return false;
    }

    const answer = String(ctx.text || "").trim().toLowerCase();
    if (answer === "cancel") {
        pending.delete(key);
        await reply(sock, msg, "Cancelled.");
        return true;
    }
    if (!/^\d$/.test(answer)) {
        return false;
    }

    const voice = saved.voices[Number(answer) - 1];
    if (!voice) {
        await reply(sock, msg, `Reply with a number from 1 to ${saved.voices.length}, or reply cancel.`);
        return true;
    }

    pending.delete(key);
    await reply(sock, msg, `*${shorten(voice.title, 60)}*\n${voice.id}\n\nUse it like ${ctx.commandPrefix}tts ${voice.id} hello there`);
    return true;
}

module.exports = { handleTtssearch, handlePick, searchVoices };
