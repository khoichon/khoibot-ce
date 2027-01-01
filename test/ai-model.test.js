const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const stateFile = path.resolve(__dirname, "..", "ai-state.json");
const settings = { toggleai: true };
let models = {};
const video = "https://www.youtube.com/watch?v=uOI13AJIQCI";

const fakes = {
    "./logging.js": { log: { info() {}, warn() {}, error() {} }, describeGroup: id => id },
    "./config.js": { getGroupSetting: (chatId, name) => settings[name] }
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
    return Object.hasOwn(fakes, request) ? fakes[request] : realLoad.call(this, request, ...rest);
};
const real = { read: fs.readFileSync, write: fs.writeFileSync, rename: fs.renameSync };
fs.readFileSync = (file, ...rest) => {
    if (file === stateFile) throw Object.assign(new Error("no state"), { code: "ENOENT" });
    return real.read(file, ...rest);
};
fs.writeFileSync = (file, data, ...rest) => {
    if (String(file).startsWith(stateFile)) {
        models = JSON.parse(data).models;
        return;
    }
    real.write(file, data, ...rest);
};
fs.renameSync = (from, to) => {
    if (to !== stateFile) real.rename(from, to);
};

const names = ["qwen", "llama", "gemma", "ornith", "gpt-oss", "deepseek", "granite", "ministral", "phi", "olmo", "glm", "command-r", "nemotron"];
process.env.USE_DESKTOP_AI = "1";
process.env.DESKTOP_AI_HOST = "http://127.0.0.1:9";
process.env.DESKTOP_AI_MODEL = "big-gemma";
process.env.AI_MODELS = names.map(name => `${name}=big-${name}|small`).join(",");
delete process.env.ENABLE_WEB;

const aitools = require("../aitools.js");
const web = require("../web.js");

test.after(() => {
    Module._load = realLoad;
    Object.assign(fs, { readFileSync: real.read, writeFileSync: real.write, renameSync: real.rename });
});

let chats = 0;
function newChat() {
    const chatId = `model${++chats}@g.us`;
    const sent = [];
    const sock = { sendMessage: async (jid, content) => { sent.push(content.text); return { key: { id: "x" } }; }, sendPresenceUpdate: async () => {} };
    const msg = text => ({ key: { remoteJid: chatId, id: "1" }, message: { conversation: text } });
    return {
        chatId,
        list: async (senderJid = "sam") => { sent.length = 0; await aitools.handleModels(sock, msg("!ai model"), { chatId, senderJid }); return sent[0]; },
        videos: () => web.offerPick(sock, msg("!video x"), { chatId, senderJid: "sam" }, { title: "Results for x", lines: ["one"], kind: "video", targets: [video] }),
        say: async (text, senderJid = "sam") => {
            sent.length = 0;
            const used = await web.handlePick(sock, msg(text), { text, chatId, senderJid, isGroup: true, trusted: true, commandPrefix: "!" });
            return used ? sent.join("\n") : false;
        }
    };
}

test("the list has every model with the default marked", async () => {
    const lines = (await newChat().list()).split("\n");
    assert.equal(lines[0], "*AI models for this chat:*");
    assert.deepEqual(lines.slice(1, 14), names.map((name, index) => `${index + 1}. ${name}${name === "gemma" ? " (default)" : ""}`));
    assert.equal(lines.at(-1), "Reply with a number from 1 to 13 to pick one, or cancel to cancel.");
});

test("a two digit pick switches the model once and the default goes back", async () => {
    const chat = newChat();
    await chat.list();
    assert.equal(await chat.say("13"), "Model set: nemotron");
    assert.equal(models[chat.chatId], "nemotron");
    assert.equal(await chat.say("1"), false);
    assert.match(await chat.list(), /3\. gemma \(default\)\n[\s\S]*13\. nemotron \(current\)/);
    assert.equal(await chat.say("3"), "Model reset to the default.");
    assert.equal(models[chat.chatId], undefined);
});

test("cancel, wrong numbers and other messages", async () => {
    const chat = newChat();
    await chat.list();
    for (const wrong of ["0", "14", "99"]) {
        assert.equal(await chat.say(wrong), "Reply with a number from 1 to 13, or reply cancel.");
    }
    for (const other of ["100", "hello", "1 more"]) {
        assert.equal(await chat.say(other), false);
    }
    assert.equal(await chat.say("2", "mia"), false);
    assert.equal(await chat.say("cancel"), "Cancelled.");
    assert.equal(await chat.say("2"), false);
    assert.equal(models[chat.chatId], undefined);
});

test("the newest list wins between a video and a model", async () => {
    const chat = newChat();
    await chat.videos();
    await chat.list();
    assert.equal(await chat.say("1"), "Model set: qwen");
    await chat.list();
    await chat.videos();
    assert.equal(await chat.say("2"), "Reply with a number from 1 to 1, or reply cancel.");
    assert.equal(await chat.say("12"), false);
    assert.equal(models[chat.chatId], "qwen");
});

test("a pick does nothing once the ai is switched off", async t => {
    t.after(() => { settings.toggleai = true; });
    const chat = newChat();
    await chat.list();
    settings.toggleai = false;
    assert.equal(await chat.say("1"), "The AI commands are switched off in this chat.");
    assert.equal(models[chat.chatId], undefined);
});

test("typing the name still works", async () => {
    const { chatId } = newChat();
    assert.equal(await aitools.handleAi(chatId, "model ornith"), "Model set: ornith");
    assert.equal(await aitools.handleAi(chatId, "model default"), "Model reset to the default.");
    assert.match(await aitools.handleAi(chatId, "model nope"), /^I do not know that model\. Available: qwen, /);
});
