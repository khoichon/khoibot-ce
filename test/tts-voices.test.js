const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const stateFile = path.join(root, "ai-state.json");
const id = letter => letter.repeat(32);
const logged = [];
const requests = [];
const encoded = [];
let state = null;
let saveFails = false;
let answer = () => new Response("audio");

const log = { info: (...args) => logged.push(args.join(" ")), warn() {}, error: (...args) => logged.push(args.join(" ")) };
const execFile = (file, args, options, done) => {
    if (file !== "ffmpeg") {
        done(Object.assign(new Error("not installed"), { code: "ENOENT" }));
        return;
    }
    encoded.push(real.read(args[args.indexOf("-i") + 1], "utf8"));
    real.write(args.at(-1), "ogg");
    done(null, "", "");
};
const fakes = {
    ollama: { Ollama: class {}, default: {} },
    "node:child_process": { execFile },
    "./logging.js": { log, describeGroup: chat => chat },
    "./utils.js": { reply: async () => {} },
    "./mediamod.js": {},
    "./config.js": { getGroupSetting: () => undefined }
};
const realLoad = Module._load;
const real = { read: fs.readFileSync, write: fs.writeFileSync, rename: fs.renameSync, fetch: global.fetch };
Module._load = function (request, ...rest) {
    return Object.hasOwn(fakes, request) ? fakes[request] : realLoad.call(this, request, ...rest);
};
fs.readFileSync = (file, ...rest) => {
    if (file !== stateFile) return real.read(file, ...rest);
    if (!state) throw Object.assign(new Error("no state"), { code: "ENOENT" });
    return state;
};
fs.writeFileSync = (file, data, ...rest) => {
    if (!String(file).startsWith(stateFile)) return real.write(file, data, ...rest);
    if (saveFails) throw new Error("disk is full");
    state = data;
};
fs.renameSync = (from, to) => {
    if (to !== stateFile) real.rename(from, to);
};
global.fetch = async (url, options) => {
    const request = { url: new URL(url), body: options.body && JSON.parse(options.body) };
    requests.push(request);
    return answer(request);
};

const ENV = ["FISH_API_KEY", "FISH_VOICES", "PIPER_VOICES"];
const oldEnv = Object.fromEntries(ENV.map(name => [name, process.env[name]]));
process.env.FISH_API_KEY = "test";
process.env.FISH_VOICES = `ja=${id("a")}`;
delete process.env.PIPER_VOICES;

function restart() {
    delete require.cache[require.resolve("../aitools.js")];
    return require("../aitools.js");
}

let ai;
test.beforeEach(() => {
    state = null;
    saveFails = false;
    answer = () => new Response("audio");
    logged.length = requests.length = encoded.length = 0;
    ai = restart();
});

test.after(() => {
    Module._load = realLoad;
    fs.readFileSync = real.read;
    fs.writeFileSync = real.write;
    fs.renameSync = real.rename;
    global.fetch = real.fetch;
    for (const name of ENV) {
        if (oldEnv[name] === undefined) delete process.env[name];
        else process.env[name] = oldEnv[name];
    }
});

const usedVoice = async text => {
    requests.length = 0;
    await ai.textToSpeech(text);
    return requests[0]?.body?.reference_id;
};

test("google splits long text and joins the audio in order", async () => {
    const text = Array.from({ length: 80 }, (_, index) => `word${index}`).join(" ");
    answer = async ({ url }) => {
        await new Promise(resolve => setTimeout(resolve, url.searchParams.get("q").startsWith("word0 ") ? 30 : 0));
        return new Response(`[${url.searchParams.get("q")}]`);
    };
    assert.equal((await ai.textToSpeech(`google ${text}`)).toString(), "ogg");
    const chunks = requests.map(({ url }) => url.searchParams.get("q"));
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every(chunk => chunk.length <= 200));
    assert.equal(chunks.join(" "), text);
    assert.equal(encoded[0], chunks.map(chunk => `[${chunk}]`).join(""));
    assert.equal(requests[0].url.searchParams.get("tl"), "en");
});

test("google cuts text with no spaces and picks the language", async () => {
    await ai.textToSpeech(`google ${"你".repeat(450)}`);
    assert.deepEqual(requests.map(({ url }) => url.searchParams.get("q").length), [200, 200, 50]);
    assert.equal(requests[0].url.searchParams.get("tl"), "zh-CN");
});

test("google handles the local flags", async () => {
    await assert.rejects(ai.textToSpeech("google hello -local"), error => error.userFacing && /leave out -local/.test(error.message));
    assert.match(ai.takeVoiceFlag(" hi -voice google -local").problem, /leave out -local/);
    assert.equal(ai.takeVoiceFlag(" hi -voice google").accent, "google");
    assert.equal(requests.length, 0);
    ai.ttsDefaultCommand("local");
    await ai.textToSpeech("google hello");
    await ai.textToSpeech("google hello -nolocal");
    await ai.textToSpeech("google", "from the reply");
    assert.deepEqual(requests.map(({ url }) => url.searchParams.get("q")), ["hello", "hello", "from the reply"]);
    assert.match(ai.voiceList(), /^google - /m);
});

test("google says so when it fails", async () => {
    answer = () => new Response("no", { status: 429 });
    await assert.rejects(ai.textToSpeech("google hello"), error => error.userFacing);
});

test("added voices get numbers and survive a restart", async () => {
    assert.match(ai.addVoiceCommand("Bob", id("B")), /!tts bob hello/);
    assert.match(ai.addVoiceCommand("bob", id("c")), /!tts bob2 hello/);
    assert.match(ai.addVoiceCommand("ja", id("d")), /!tts ja2 hello/);
    ai = restart();
    assert.match(ai.voiceList(), /^bob \(bob1-bob2\)$/m);
    assert.equal(await usedVoice("bob hello"), id("b"));
    assert.equal(await usedVoice("bob2 hello"), id("c"));
    assert.equal(await usedVoice("ja hello"), id("a"));
    assert.equal(await usedVoice("ja2 hello"), id("d"));
    ai.ttsDefaultCommand("local");
    assert.equal(await usedVoice("bob hello"), id("b"));
    assert.equal(ai.takeVoiceFlag(" hi -voice bob2").accent, "bob2");
});

test("removing leaves the env voices alone", async () => {
    for (const letter of ["f", "b", "c", "d"]) ai.addVoiceCommand("bob", id(letter));
    ai.addVoiceCommand("ja", id("e"));
    assert.match(ai.removeVoiceCommand("ja"), /\.env/);
    assert.match(ai.removeVoiceCommand("ja1"), /\.env/);
    assert.equal(ai.removeVoiceCommand("ja2"), "Removed ja2.");
    assert.match(ai.removeVoiceCommand("ja2"), /don't have/);
    assert.equal(ai.removeVoiceCommand("bob"), "Removed bob, so bob2 and up each moved down one.");
    assert.equal(ai.removeVoiceCommand("bob2"), "Removed bob2, so bob3 is bob2 now.");
    ai = restart();
    assert.equal(await usedVoice("bob2 hello"), id("d"));
    assert.equal(ai.removeVoiceCommand("bob"), "Removed bob, so bob2 is bob now.");
    assert.equal(ai.removeVoiceCommand("bob"), "Removed bob.");
    assert.doesNotMatch(ai.voiceList(), /bob/);
    assert.match(ai.removeVoiceCommand("google"), /don't have/);
    assert.deepEqual(JSON.parse(state).ttsvoices, []);
});

test("bad voice names and ids are refused", () => {
    for (const name of ["bob2", "__proto__", "google", "setdefault", "auto", "a".repeat(21)]) {
        ai.addVoiceCommand(name, id("b"));
    }
    ai.addVoiceCommand("bob", "nope");
    ai.addVoiceCommand("bob");
    assert.equal(state, null);
    assert.match(ai.addVoiceCommand("constructor", id("b")), /!tts constructor hello/);
    saveFails = true;
    assert.match(ai.addVoiceCommand("bob", id("b")), /could not save/);
});
