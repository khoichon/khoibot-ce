const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const stateFile = path.join(root, "ai-state.json");
const requests = [];
const searches = [];
const pages = [];
const logged = { info: [], error: [] };
let script = [];
let savedState = null;
let searchFails = false;

const chat = async params => {
    requests.push(structuredClone(params));
    const next = script.shift();
    if (!next) throw new Error("the script ran out");
    if (next instanceof Error) throw next;
    return { message: { role: "assistant", content: "", ...next } };
};

class Ollama {
    chat(params) {
        return chat(params);
    }
}

const log = {
    info: (...args) => logged.info.push(args.join(" ")),
    warn() {},
    error: (...args) => logged.error.push(args.join(" "))
};

const web = {
    webEnabled: () => process.env.ENABLE_WEB === "1",
    search: async query => {
        searches.push(query);
        if (searchFails) throw new Error("searxng answered 500");
        const round = searches.length;
        return [1, 2, 3, 4].map(number => ({ title: `Title ${round}.${number}`, url: `https://example.com/${round}/${number}`, snippet: `snippet ${round}.${number}` }));
    },
    fetchPage: async url => {
        pages.push(url);
        return { text: `page text of ${url}` };
    }
};

const fakes = {
    ollama: { Ollama, default: { chat } },
    "./logging.js": { log, describeGroup: id => id },
    "./utils.js": { reply: async () => {} },
    "./mediamod.js": {},
    "./config.js": { getGroupSetting: () => undefined },
    "./web.js": web
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
    return Object.hasOwn(fakes, request) ? fakes[request] : realLoad.call(this, request, ...rest);
};

const real = { read: fs.readFileSync, write: fs.writeFileSync, rename: fs.renameSync, setTimeout: global.setTimeout };
fs.readFileSync = (file, ...rest) => {
    if (file === stateFile) throw Object.assign(new Error("no state"), { code: "ENOENT" });
    return real.read(file, ...rest);
};
fs.writeFileSync = (file, data, ...rest) => {
    if (String(file).startsWith(stateFile)) {
        savedState = JSON.parse(data);
        return;
    }
    real.write(file, data, ...rest);
};
fs.renameSync = (from, to) => {
    if (to !== stateFile) real.rename(from, to);
};
global.setTimeout = (...args) => real.setTimeout(...args).unref();

const ENV = ["ENABLE_AI_SEARCH", "ENABLE_WEB", "AI_SEARCH_MODE", "AI_SEARCH_COOLDOWN_SECONDS", "AI_MODELS", "AI_NUM_CTX", "USE_DESKTOP_AI"];
const oldEnv = Object.fromEntries(ENV.map(name => [name, process.env[name]]));
for (const name of ENV) delete process.env[name];

const { handleAi } = require("../aitools.js");
const aiactions = require("../aiactions.js");

const who = { trusted: false, groupAdmin: false };
const groupContext = { name: "Sam (@6591234567)", speaker: "Sam", recentText: "", recentTextLong: "", replied: null, catalog: aiactions.catalog(who), tool: aiactions.toolFor(who) };
const directContext = { name: "Sam", speaker: "", recentText: "", recentTextLong: "", replied: null, catalog: "", tool: null };

const search = query => ({ function: { name: "web_search", arguments: { query } } });
const command = (name, args = "") => ({ function: { name: "run_command", arguments: { name, args } } });
const toolNames = request => (request.tools || []).map(tool => tool.function.name);
const toolReplies = request => request.messages.filter(message => message.role === "tool");

let chats = 0;
const newChat = () => `chat${++chats}@g.us`;

test.beforeEach(() => {
    requests.length = 0;
    searches.length = 0;
    pages.length = 0;
    logged.info.length = 0;
    logged.error.length = 0;
    script = [];
    savedState = null;
    searchFails = false;
    process.env.ENABLE_AI_SEARCH = "1";
    process.env.ENABLE_WEB = "1";
    process.env.AI_SEARCH_MODE = "tool";
    process.env.AI_SEARCH_COOLDOWN_SECONDS = "0";
});

test.afterEach(() => {
    assert.equal(script.length, 0);
});

test.after(() => {
    Module._load = realLoad;
    fs.readFileSync = real.read;
    fs.writeFileSync = real.write;
    fs.renameSync = real.rename;
    global.setTimeout = real.setTimeout;
    for (const name of ENV) {
        if (oldEnv[name] === undefined) delete process.env[name];
        else process.env[name] = oldEnv[name];
    }
});

test("auto is the default and searches before the model answers", async () => {
    delete process.env.AI_SEARCH_MODE;
    script = [{ content: "It is 5 dollars [1]." }];
    const answer = await handleAi(newChat(), "what is the latest price of milk", directContext);
    assert.deepEqual(searches, ["what is the latest price of milk"]);
    assert.equal(requests.length, 1);
    assert.deepEqual(toolNames(requests[0]), []);
    assert.ok(requests[0].messages.some(message => message.role === "system" && message.content.includes("[1] Title 1.1")));
    assert.equal(answer, "It is 5 dollars [1].\n\nSources:\nhttps://example.com/1/1");
});

test("the tool is only offered when all three settings are on", async () => {
    for (const [name, value] of [["ENABLE_AI_SEARCH", "0"], ["ENABLE_WEB", "0"], ["AI_SEARCH_MODE", "auto"]]) {
        const before = process.env[name];
        process.env[name] = value;
        script = [{ content: "Hello!" }];
        await handleAi(newChat(), "good morning friend", directContext);
        assert.deepEqual(toolNames(requests.at(-1)), []);
        process.env[name] = before;
    }
    script = [{ content: "Hello!" }];
    assert.equal(await handleAi(newChat(), "tell me a joke", directContext), "Hello!");
    assert.deepEqual(toolNames(requests.at(-1)), ["web_search"]);
    assert.deepEqual(searches, []);
});

test("small talk never searches in either mode", async () => {
    const chatty = ["hi", "Hey Caleb!", "yo khoibot, wyd", "good morning everyone", "what’s up", "how’s your day going", "hows it going today", "hello, how are you?", "how is everyone doing today?", "HOW ARE YOU 😭", "are you ok?", "thanks so much!"];
    const real = ["hey what's the weather today", "hi who won the race yesterday", "how is it going to rain tomorrow", "how are you made and what is the latest version", "hello kitty price", "yo news", "what's up with bitcoin today", "how is everyone reacting to the election today", "thanks, who is the president of france"];
    for (const mode of ["tool", "auto"]) {
        process.env.AI_SEARCH_MODE = mode;
        for (const text of chatty) {
            script = [{ content: "Good, you?" }];
            assert.equal(await handleAi(newChat(), text, groupContext), "Good, you?", text);
            assert.ok(!toolNames(requests.at(-1)).includes("web_search"), text);
            assert.deepEqual(searches, [], text);
        }
    }
    process.env.AI_SEARCH_MODE = "tool";
    for (const text of real) {
        searches.length = 0;
        script = [{ tool_calls: [search("facts")] }, { content: "Here [1]." }];
        assert.match(await handleAi(newChat(), text, directContext), /Sources:/, text);
        assert.deepEqual(searches, ["facts"], text);
    }
});

test("auto searches loose questions and lookups but not chat", async () => {
    process.env.AI_SEARCH_MODE = "auto";
    const lookups = ["whats the top 10 rarest items in 3008", "what's the tallest building in asia", "whos the owner of tesla", "wats the capital of peru", "list of every minecraft biome", "tier list of genshin characters"];
    const chat = ["whats up", "wats good bro", "whats your name", "what do you think of me", "top 10 reasons you suck", "i love this song", "tell me a joke about cats"];
    for (const text of lookups) {
        searches.length = 0;
        script = [{ content: "Here [1]." }];
        assert.match(await handleAi(newChat(), text, directContext), /Sources:/, text);
        assert.deepEqual(searches, [text], text);
    }
    for (const text of chat) {
        searches.length = 0;
        script = [{ content: "Sure." }];
        assert.equal(await handleAi(newChat(), text, directContext), "Sure.", text);
        assert.deepEqual(searches, [], text);
    }
});

test("tool searches tell the model to use what came back and log the count", async () => {
    script = [{ tool_calls: [search("top 10 rarest items in 3008")] }, { content: "The gamecube [1]." }];
    await handleAi(newChat(), "whats the top 10 rarest items in 3008", directContext);
    const note = toolReplies(requests[1])[0].content;
    assert.match(note, /^These are the results of the web search you just ran\. Answer the question from them/);
    assert.doesNotMatch(note, /background only/);
    assert.ok(logged.info.includes("ai Search results: 4"));

    process.env.AI_SEARCH_MODE = "auto";
    script = [{ content: "It is 5 dollars [1]." }];
    await handleAi(newChat(), "what is the latest price of milk", directContext);
    assert.ok(requests.at(-1).messages.some(message => message.role === "system" && message.content.startsWith("Web search results for the latest question, as background only.")));
    assert.equal(logged.info.filter(line => line === "ai Search results: 4").length, 2);
});

test("genlyrics writes one song without searching, tools or history", async () => {
    const chatId = newChat();
    const song = "Checkmate Again\n\n[Verse 1]\nMy queen walked off the board today";
    for (const mode of ["tool", "auto"]) {
        process.env.AI_SEARCH_MODE = mode;
        script = [{ content: `\n${song}\n` }];
        assert.equal(await handleAi(chatId, "GenLyrics the latest news about chess", groupContext), song);
        const { messages } = requests.at(-1);
        assert.deepEqual(messages.map(message => message.role), ["system", "user"]);
        assert.match(messages[0].content, /never copy or reword lyrics from a real song/);
        assert.equal(messages[1].content, "Write song lyrics for: the latest news about chess");
        assert.deepEqual(toolNames(requests.at(-1)), []);
    }
    assert.deepEqual(searches, []);
    assert.equal(savedState, null);

    assert.match(await handleAi(chatId, "genlyrics", groupContext), /^Usage: !ai genlyrics <prompt>/);
    assert.match(await handleAi(chatId, `genlyrics ${"a".repeat(201)}`, groupContext), /too long \(200/);
    assert.equal(requests.length, 2);

    script = [{ content: "la ".repeat(2000) }];
    assert.equal((await handleAi(chatId, "genlyrics la la la", groupContext)).length, 3501);
    script = [{ content: "" }];
    assert.equal(await handleAi(chatId, "genlyrics nothing", groupContext), "The model gave me empty lyrics. Try again.");
    script = [{ content: "you ch1nk" }];
    assert.equal(await handleAi(chatId, "genlyrics something mean", groupContext), "Those lyrics came out too rude to send. Try something else.");
});

test("story still works and only one piece is written at a time", async () => {
    const chatId = newChat();
    script = [{ content: "Once upon a time." }];
    const story = handleAi(chatId, "story a lost sock", groupContext);
    assert.equal(await handleAi(chatId, "genlyrics a lost sock", groupContext), "I am still answering the last message. Give me a moment.");
    assert.equal(await story, "Once upon a time.");
    assert.equal(requests[0].messages[1].content, "Write a story about: a lost sock");
    script = [new Error("fetch failed")];
    await assert.rejects(handleAi(chatId, "genlyrics a lost sock", groupContext));
    script = [{ content: "Sock Song" }];
    assert.equal(await handleAi(chatId, "genlyrics a lost sock", groupContext), "Sock Song");
});

test("a tool call searches, answers with sources and saves only plain text", async () => {
    const chatId = newChat();
    script = [{ content: "Let me look that up.", tool_calls: [search("f1 winner")] }, { content: "Max won [2]." }];
    const answer = await handleAi(chatId, "who won the race", groupContext);
    assert.deepEqual(searches, ["f1 winner"]);
    assert.deepEqual(pages, ["https://example.com/1/1", "https://example.com/1/2"]);
    const [assistant, result] = requests[1].messages.slice(-2);
    assert.deepEqual(assistant, { role: "assistant", content: "", tool_calls: [search("f1 winner")] });
    assert.equal(result.role, "tool");
    assert.equal(result.tool_name, "web_search");
    assert.match(result.content, /\[2\] Title 1\.2\npage text/);
    assert.equal(answer, "Max won [2].\n\nSources:\nhttps://example.com/1/2");
    assert.deepEqual(savedState.history[chatId].messages, [
        { role: "user", content: "Sam: who won the race" },
        { role: "assistant", content: "Max won." }
    ]);
});

test("two searches at most, with the sources numbered on", async () => {
    script = [{ tool_calls: [search("one")] }, { tool_calls: [search("two")] }, { content: "Both [1] and [5]." }];
    const answer = await handleAi(newChat(), "compare these two things", directContext);
    assert.deepEqual(searches, ["one", "two"]);
    assert.deepEqual(requests.map(toolNames), [["web_search"], ["web_search"], []]);
    assert.match(toolReplies(requests[2])[1].content, /\[5\] Title 2\.1/);
    assert.equal(answer, "Both [1] and [5].\n\nSources:\nhttps://example.com/1/1\nhttps://example.com/2/1");
});

test("extra searches in one go are turned down", async () => {
    script = [{ tool_calls: [search("a"), search("b"), search("c")] }, { content: "Done." }];
    assert.equal(await handleAi(newChat(), "look at all of these", directContext), "Done.");
    assert.deepEqual(searches, ["a", "b"]);
    assert.match(toolReplies(requests[1])[2].content, /cannot search again/);
});

test("a model that keeps calling after the limit still gives an answer", async () => {
    script = [{ tool_calls: [search("a"), search("b")] }, { tool_calls: [search("c")] }, { content: "Fine, here [1]." }];
    assert.match(await handleAi(newChat(), "look at all of these", directContext), /^Fine, here \[1\]\.\n\nSources:/);
    assert.equal(searches.length, 2);
    assert.equal(toolReplies(requests[2]).length, 2);
});

test("queries are cut to 200 characters and empty ones are not sent", async () => {
    script = [{ tool_calls: [search(`  ${"x".repeat(300)}`)] }, { tool_calls: [search("  ")] }, { content: "Okay." }];
    await handleAi(newChat(), "look this up for me", directContext);
    assert.deepEqual(searches, ["x".repeat(200)]);
});

test("the cooldown is per chat and keeps the tool on offer", async () => {
    process.env.AI_SEARCH_COOLDOWN_SECONDS = "60";
    const chatId = newChat();
    script = [{ tool_calls: [search("a")] }, { tool_calls: [search("b")] }, { content: "First." }];
    await handleAi(chatId, "tell me about this", directContext);
    assert.deepEqual(searches, ["a", "b"]);

    script = [{ tool_calls: [search("c")] }, { content: "Not sure." }];
    assert.equal(await handleAi(chatId, "tell me about that", directContext), "Not sure.");
    assert.deepEqual(searches, ["a", "b"]);
    assert.deepEqual(requests.slice(-2).map(toolNames), [["web_search"], []]);

    script = [{ tool_calls: [search("d")] }, { content: "Sure." }];
    await handleAi(newChat(), "tell me about that", directContext);
    assert.deepEqual(searches, ["a", "b", "d"]);
});

test("a failed search is logged and the model answers anyway", async () => {
    searchFails = true;
    script = [{ tool_calls: [search("a")] }, { content: "I am not sure." }];
    assert.equal(await handleAi(newChat(), "look this up for me", directContext), "I am not sure.");
    assert.equal(logged.error.length, 1);
    assert.match(toolReplies(requests[1])[0].content, /found nothing/);
});

test("a model without tools gets the old search first", async () => {
    script = [new Error("gemma3:4b does not support tools"), { content: "It is 5 dollars [1]." }];
    const answer = await handleAi(newChat(), "what is the latest price of milk", directContext);
    assert.deepEqual(searches, ["what is the latest price of milk"]);
    assert.equal("tools" in requests[1], false);
    assert.ok(requests[1].messages.some(message => message.role === "system" && message.content.includes("[1] Title 1.1")));
    assert.match(answer, /Sources:\nhttps:\/\/example\.com\/1\/1$/);

    script = [new Error("gemma3:4b does not support tools"), { content: "Hey!" }];
    assert.equal(await handleAi(newChat(), "tell me a joke", directContext), "Hey!");
    assert.equal(searches.length, 1);
});

test("a search call written out as text is run and never shown", async () => {
    script = [{ content: '{"name": "web_search", "parameters": {"query": "milk"}}' }, { content: "Milk [1]." }];
    assert.match(await handleAi(newChat(), "tell me about milk", directContext), /^Milk \[1\]\.\n\nSources:/);
    assert.deepEqual(searches, ["milk"]);
});

test("run_command still works with the search tool next to it", async () => {
    script = [{ content: "Flipping!", tool_calls: [command("coin")] }];
    assert.equal(await handleAi(newChat(), "flip a coin", groupContext), "Flipping!\n[[run: !coin]]");
    assert.deepEqual(toolNames(requests[0]), ["run_command", "web_search"]);
    assert.deepEqual(searches, []);
});

test("a command and a search in the same answer both happen once", async () => {
    script = [{ tool_calls: [command("coin"), search("f1 winner")] }, { content: "Max won [1].", tool_calls: [command("coin")] }];
    const answer = await handleAi(newChat(), "flip a coin and look up who won the race", groupContext);
    assert.equal(answer, "Max won [1].\n\nSources:\nhttps://example.com/1/1\n[[run: !coin]]");
    assert.deepEqual(toolNames(requests[1]), ["run_command", "web_search"]);
});

test("the uwu preset uwuifies answers but keeps purrs, links, mentions and commands", async () => {
    const chatId = newChat();
    assert.equal(await handleAi(chatId, "setpersonality preset uwu", directContext), "Personality set to the uwu preset.");
    const plain = "Hello friend, nya! I really love it _purr_~ Try !roll or https://example.com/rules with @6591234567~\n!math hard";
    script = [{ content: plain }];
    const answer = await handleAi(chatId, "tell me a joke", directContext);
    assert.equal(answer, "Hewwo fwiend, nya! I weawwy wuv it _purr_~ Twy !roll ow https://example.com/rules with @6591234567~\n!math hard");
    assert.ok(requests.at(-1).messages.some(message => message.role === "system" && message.content.includes("End every sentence with ~")));
    assert.equal(savedState.history[chatId].messages.at(-1).content, plain);

    await handleAi(chatId, "setpersonality reset", directContext);
    script = [{ content: "Really lovely." }];
    assert.equal(await handleAi(chatId, "tell me a joke", directContext), "Really lovely.");
});

test("the uwu preset keeps the sources readable", async () => {
    process.env.AI_SEARCH_MODE = "auto";
    const chatId = newChat();
    await handleAi(chatId, "setpersonality preset uwu", directContext);
    script = [{ content: "Milk is really 5 dollars, nya!~ [1]" }];
    assert.equal(await handleAi(chatId, "what is the latest price of milk", directContext), "Miwk is weawwy 5 dowwaws, nya!~ [1]\n\nSources:\nhttps://example.com/1/1");
});

test("the uwu preset covers picture answers too", async () => {
    const chatId = newChat();
    await handleAi(chatId, "setpersonality preset uwu", directContext);
    script = [{ content: "A red car." }, { content: "It is a really red car, nya!~" }];
    assert.equal(await handleAi(chatId, "what is this", directContext, Buffer.from("picture")), "It is a weawwy wed caw, nya!~");
});
