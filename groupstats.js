const fs = require("node:fs");
const path = require("node:path");
const { keepBrokenCopy } = require("./backup.js");
const { log } = require("./logging.js");
const { writeBehind } = require("./writebehind.js");

const STATE_FILE = process.env.GROUPSTATS_STATE_FILE || path.join(__dirname, "groupstats-state.json");
const SAVE_DELAY_MS = 60 * 1000;
const MAX_PEOPLE = 2000;

let state = load();

function load() {
    const groups = Object.create(null);
    try {
        const saved = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
        for (const [chatId, people] of Object.entries(saved || {})) {
            groups[chatId] = Object.create(null);
            for (const [id, person] of Object.entries(people || {})) {
                groups[chatId][id] = {
                    count: Number(person?.count) || 0,
                    seen: Number(person?.seen) || null,
                    joined: Number(person?.joined) || null
                };
            }
        }
    } catch (error) {
        if (error.code !== "ENOENT") {
            keepBrokenCopy(STATE_FILE);
            log.error("cmd", "Could not read groupstats-state.json, starting fresh:", error);
        }
    }
    return groups;
}

function saveNow() {
    try {
        const temp = `${STATE_FILE}.tmp`;
        fs.writeFileSync(temp, JSON.stringify(state), "utf8");
        fs.renameSync(temp, STATE_FILE);
    } catch (error) {
        log.error("cmd", "Could not save groupstats-state.json:", error);
    }
}

const saveState = writeBehind(saveNow, SAVE_DELAY_MS);

function knownIds(ids) {
    return ids.filter(Boolean).map(id => String(id).replace(/:\d+(?=@)/, ""));
}

function find(chatId, ids) {
    const people = state[chatId] || {};
    const id = knownIds(ids).find(known => Object.hasOwn(people, known));
    return id ? people[id] : null;
}

function findOrAdd(chatId, ids) {
    const found = find(chatId, ids);
    if (found) {
        return found;
    }
    const known = knownIds(ids);
    const id = known.find(item => item.endsWith("@lid")) || known[0];
    if (!id) {
        return null;
    }
    const people = state[chatId] ||= Object.create(null);
    const everyone = Object.keys(people);
    if (everyone.length >= MAX_PEOPLE) {
        const quietest = everyone.reduce((oldest, other) => ((people[other].seen || 0) < (people[oldest].seen || 0) ? other : oldest));
        delete people[quietest];
    }
    people[id] = { count: 0, seen: null, joined: null };
    return people[id];
}

function recordMessage(chatId, ids) {
    const person = findOrAdd(chatId, ids);
    if (person) {
        person.count++;
        person.seen = Math.floor(Date.now() / 1000);
        saveState();
    }
}

function recordJoin(chatId, ids) {
    const person = findOrAdd(chatId, ids);
    if (person) {
        person.joined = Math.floor(Date.now() / 1000);
        saveState();
    }
}

module.exports = {
    find,
    recordMessage,
    recordJoin,

    _test: {
        reset() {
            state = Object.create(null);
        },
        reload() {
            state = load();
        },
        saveNow
    }
};
