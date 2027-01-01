const test = require("node:test");
const assert = require("node:assert");
const Module = require("node:module");

const requests = [];
const sent = [];
let answer = "";
let queue = [];
let online = true;
let hold = null;

class Ollama {
    async list() {
        if (!online) throw new Error("fetch failed");
        return { models: [] };
    }
    async version() {
        return this.list();
    }
    async chat(params) {
        requests.push(params);
        await hold;
        if (!online) throw new Error("fetch failed");
        if (params.messages[1].content.startsWith("Someone asked for:") && !queue.length) {
            return { message: { role: "assistant", content: "ok" } };
        }
        return { message: { role: "assistant", content: queue.shift() ?? answer } };
    }
}

const fakes = {
    ollama: { Ollama, default: new Ollama() },
    "./logging.js": { log: { info() {}, warn() {}, error() {} }, describeGroup: id => id },
    "./utils.js": { reply: async (sock, msg, text) => sent.push({ text }) },
    "./mediamod.js": {},
    "./config.js": { getGroupSetting: () => undefined }
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
    return Object.hasOwn(fakes, request) ? fakes[request] : realLoad.call(this, request, ...rest);
};
const realFetch = global.fetch;
global.fetch = async () => {
    if (!online) throw new Error("fetch failed");
    return { ok: true, json: async () => ({ models: [] }) };
};
Object.assign(process.env, { USE_DESKTOP_AI: "1", DESKTOP_AI_HOST: "http://localhost:1", DESKTOP_AI_MODEL: "test" });
const { handleGencode } = require("../aitools.js");

const sock = { sendMessage: async (jid, content) => sent.push(content) };
const msg = { key: { remoteJid: "1@g.us" } };
const fenced = (code, language = "python") => `\`\`\`${language}\n${code}\n\`\`\``;
const ask = async argument => {
    sent.length = 0;
    await handleGencode(sock, msg, { chatId: "1@g.us", argument });
    assert.equal(sent.length, 1);
    return sent[0];
};

test.after(() => {
    Module._load = realLoad;
    global.fetch = realFetch;
});

test("gencode sends just the code", async () => {
    answer = `Sure!\n${fenced("if True:\n    print(1)")}\nHope that helps`;
    assert.deepEqual(await ask(" print one"), { text: "```if True:\n    print(1)```" });
    answer = `${fenced("pip install x", "bash")}\n\n${fenced("import x\nprint(x.y)")}`;
    assert.deepEqual(await ask("use x"), { text: "```import x\nprint(x.y)```" });
    answer = "python\nprint(1)";
    assert.deepEqual(await ask("print one"), { text: "```print(1)```" });
    assert.match(requests.at(-2).messages[0].content, /Use Python unless they name another language/);
    assert.equal(requests.at(-2).messages[1].content, "print one");
    assert.match(requests.at(-1).messages[1].content, /^Someone asked for: print one\n\nThis is the code:\n```python\nprint\(1\)\n```\n\nCheck that code/);
});

test("the code gets checked once and the fixed one is sent", async () => {
    const before = requests.length;
    queue = [fenced("print(x)"), fenced("x = 1\nprint(x)")];
    assert.deepEqual(await ask("print x"), { text: "```x = 1\nprint(x)```" });
    assert.equal(requests.length, before + 2);
    for (const useless of ["looks good to me", fenced("x = 1\n# rest of the code")]) {
        queue = [fenced("print(1)"), useless];
        assert.deepEqual(await ask("print one"), { text: "```print(1)```" });
    }
});

test("fakes get sent back once and never go out", async () => {
    queue = [fenced("# simulated ping\nprint(5)"), fenced("print(real())")];
    assert.deepEqual(await ask("a ping bot"), { text: "```print(real())```" });
    assert.match(requests.at(-1).messages[1].content, /make those parts real or take them out:\n# simulated ping\n/);
    queue = [fenced("say('simulated gif')\n".repeat(4)), fenced("say('simulated gif')\n".repeat(3))];
    assert.match((await ask("a ping bot")).text, /^I couldn't make all of that for real/);
    queue = [fenced("# simulated planets\n".repeat(4))];
    assert.match((await ask("simulate the planets")).text, /simulated planets/);
    for (const fine of ["# simulates rolling a die\nroll()", "# fill the rest of the password\nfill()", "<input placeholder=\"name\">\n".repeat(5), "dummy = Node(0)"]) {
        queue = [fenced(fine)];
        assert.equal((await ask("something")).text, `\`\`\`${fine.replace(/\n$/, "\n")}\`\`\``);
    }
});

test("a named library picks the language", async () => {
    const asked = async text => {
        answer = fenced("print(1)");
        await ask(text);
        return requests.at(-2).messages[1].content;
    };
    for (const text of ["a whatsapp bot using baileys", "an Express server", "a discord.js bot"]) assert.match(await asked(text), /Write it in javascript/, text);
    assert.match(await asked("a pygame snake"), /Write it in python/);
    for (const text of ["a snake game", "baileys but in typescript", "an express clone in go", "my trip expenses", "100 random numbers"]) assert.equal(await asked(text), text);
});

test("it says how many it made when it couldn't make them all", async () => {
    queue = [`${fenced("print(1)")}\nmade: 12 of the 50 commands`];
    assert.equal((await ask("a bot with 50 other commands")).text, "```print(1)```\n\nI made 12 of the 50 commands");
    assert.match(requests.at(-2).messages[1].content, /50 is too many for one go, so pick the best 15/);
    queue = [`${fenced("x = 1\n".repeat(900).trim())}\nmade: 12 of the 50 commands`];
    assert.equal((await ask("a bot with 50 commands")).caption, "I made 12 of the 50 commands");
    queue = [fenced("print(1)\nmade: 12 of the 50 commands")];
    assert.equal((await ask("a bot with 50 commands")).text, "```print(1)```\n\nI made 12 of the 50 commands");
    queue = [`${fenced("print(1)")}\nmade: 50 of the 50 commands`];
    assert.equal((await ask("a bot with 50 commands")).text, "```print(1)```");
});

test("long code comes as a file named after the language", async () => {
    const long = "x = 1\n".repeat(900).trim();
    for (const [language, name] of [["python", "code.py"], ["JavaScript", "code.js"], ["c++", "code.cpp"], ["html", "code.html"], ["", "code.txt"], ["../x", "code.txt"]]) {
        answer = fenced(long, language);
        const file = await ask("something long");
        assert.equal(file.fileName, name);
        assert.equal(file.document.toString(), long);
    }
    answer = fenced("print('```')");
    assert.equal((await ask("print backticks")).document.toString(), "print('```')");
});

test("gencode says so when it can't", async () => {
    const before = requests.length;
    assert.match((await ask("  ")).text, /^Usage: !ai gencode/);
    assert.match((await ask("a".repeat(2001))).text, /too long \(2000/);
    assert.equal(requests.length, before);
    for (const bad of ["no", "I cannot provide code for that.\n\nTry something else.", "```python\nprint(1)", fenced(" ")]) {
        answer = bad;
        assert.match((await ask("something")).text, /^I couldn't write that one/);
    }
    answer = fenced("print('ch1nk')");
    assert.match((await ask("something")).text, /too rude to send/);
});

test("only one answer at a time in a chat", async () => {
    let release;
    hold = new Promise(resolve => {
        release = resolve;
    });
    answer = fenced("print(1)");
    sent.length = 0;
    const first = handleGencode(sock, msg, { chatId: "1@g.us", argument: "one" });
    await handleGencode(sock, msg, { chatId: "1@g.us", argument: "two" });
    assert.match(sent[0].text, /still answering/);
    hold = null;
    release();
    await first;
    assert.equal(sent.length, 2);
});

test("gencode needs the pc", async () => {
    online = false;
    assert.equal((await ask("print one")).text, "The PC is not currently available, try again later.");
});
