const fs = require("node:fs");
const path = require("node:path");
const { keepBrokenCopy } = require("./backup.js");
const { getGroupSettings } = require("./config.js");
const { showLog } = require("./deletelog.js");
const { log, describeAdminChange, timestamp } = require("./logging.js");
const { writeBehind } = require("./writebehind.js");

const STATE_FILE = process.env.ADMINLOG_STATE_FILE || path.join(__dirname, "adminlog-state.json");
const MAX_KEPT = 50;

const changes = load();

function load() {
    try {
        const saved = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
        return new Map(Object.entries(saved || {}).filter(([, list]) => Array.isArray(list)));
    } catch (error) {
        if (error.code !== "ENOENT") {
            keepBrokenCopy(STATE_FILE);
            log.error("group", "Could not read adminlog-state.json, starting fresh:", error);
        }
        return new Map();
    }
}

const saveState = writeBehind(() => {
    try {
        const temp = `${STATE_FILE}.tmp`;
        fs.writeFileSync(temp, JSON.stringify(Object.fromEntries(changes)), "utf8");
        fs.renameSync(temp, STATE_FILE);
    } catch (error) {
        log.error("group", "Could not save adminlog-state.json:", error);
    }
});

function record(chatId, { date, ...change }) {
    const list = changes.get(chatId) || [];
    list.push({ ...change, time: date.getTime() });
    changes.set(chatId, list.slice(-MAX_KEPT));
    saveState();
}

function lines(chatId, count) {
    return [chatId, getGroupSettings(chatId).community]
        .flatMap(id => changes.get(id) || [])
        .sort((a, b) => a.time - b.time)
        .slice(-count)
        .map(change => `${timestamp(new Date(change.time))} ${describeAdminChange(change)}`);
}

function handleCommand(sock, msg, ctx) {
    return showLog(sock, msg, ctx, {
        command: "adminlog",
        lines,
        title: "admin change",
        empty: "I haven't seen any admin changes here yet."
    });
}

module.exports = { record, handleCommand };
