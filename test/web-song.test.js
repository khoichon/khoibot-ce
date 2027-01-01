process.env.ENABLE_WEB = "1";

const test = require("node:test");
const assert = require("node:assert");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const { promisify } = require("node:util");

let calls = [];
let failures = [];
let size = 5;
const realExecFile = childProcess.execFile;
childProcess.execFile = Object.assign(() => { throw new Error("not used"); }, {
    [promisify.custom]: async (file, args) => {
        calls.push(args);
        const stderr = failures.shift();
        if (stderr) {
            throw Object.assign(new Error("Command failed"), { code: 1, stderr });
        }
        if (args.includes("--flat-playlist")) {
            return { stdout: "uOI13AJIQCI\tFirst\tSomeone\t65\n_f7HWa4530I\tSecond\tSomeone\t65\n" };
        }
        const output = args[args.indexOf("-o") + 1];
        const isSong = args.includes("-x");
        fs.writeFileSync(output.replace("%(ext)s", isSong ? "mp3" : "mp4"), Buffer.alloc(size));
        return { stdout: isSong ? "Some title\n" : "Some title\t65\t1200\t720\n" };
    }
});
const web = require("../web.js");
childProcess.execFile = realExecFile;

const FORBIDDEN = "ERROR: unable to download video data: HTTP Error 403: Forbidden";

async function ask(t, text, errors = []) {
    calls = [];
    failures = [...errors];
    t.mock.method(console, "log", () => {});
    t.mock.method(console, "warn", () => {});
    t.mock.method(console, "error", () => {});
    const sent = [];
    const sock = { sendMessage: async (jid, content) => { sent.push(content); return { key: { id: "x" } }; } };
    const msg = { key: { remoteJid: "1@s.whatsapp.net", id: "1" }, message: { conversation: text } };
    const ctx = { text, chatId: "1@s.whatsapp.net", senderJid: "1@s.whatsapp.net", isGroup: false, trusted: true, groupAdmin: false, commandPrefix: "!" };
    await (text.startsWith("!") ? web.handleCommand(sock, msg, ctx) : web.handlePick(sock, msg, ctx));
    return sent;
}

function option(name) {
    const args = calls.at(-1);
    return args[args.indexOf(name) + 1];
}

const LINK = "https://www.youtube.com/watch?v=uOI13AJIQCI";

for (const [command, kind] of [["!song", "audio"], ["!video", "video"]]) {
    test(`${command} tries again quietly after a 403`, async t => {
        const sent = await ask(t, `${command} ${LINK}`, [FORBIDDEN, FORBIDDEN]);
        assert.equal(calls.length, 3);
        assert.deepEqual(calls[2], calls[0]);
        assert.ok(sent[0][kind]);
        assert.equal(sent.filter(content => /try again|403/i.test(content.text || "")).length, 0);
    });

    test(`${command} gives up after three 403s with one message`, async t => {
        const sent = await ask(t, `${command} ${LINK}`, [FORBIDDEN, FORBIDDEN, FORBIDDEN, FORBIDDEN]);
        assert.equal(calls.length, 3);
        assert.deepEqual(sent.map(content => content.text), ["I could not download that. Please try again later."]);
    });

    test(`${command} does not retry other errors`, async t => {
        await ask(t, `${command} ${LINK}`, ["ERROR: Video unavailable"]);
        assert.equal(calls.length, 1);
    });

    test(`${command} asks for the streaming formats first`, async t => {
        await ask(t, `${command} ${LINK}`);
        assert.match(calls[0][calls[0].indexOf("-f") + 1].split("/")[0], /protocol\^=m3u8/);
    });
}

test("every video quality can be picked and 480p stays the default", async t => {
    for (const quality of [144, 240, 360, 480, 720, 1080]) {
        const sent = await ask(t, `!video ${LINK} -${quality}`);
        assert.ok(option("-f").startsWith(`bv*[height<=${quality}]`));
        assert.match(sent[0].caption, /Quality: 720p/);
    }
    await ask(t, `!video ${LINK} -720p`);
    assert.match(option("-f"), /height<=720/);
    const sent = await ask(t, `!video ${LINK}`);
    assert.match(option("-f"), /height<=480/);
    assert.doesNotMatch(sent[0].caption, /Quality/);
});

test("every song quality can be picked and the default stays the same", async t => {
    for (const quality of [64, 96, 128, 160, 192, 256, 320]) {
        await ask(t, `!song ${LINK} -${quality}`);
        assert.equal(option("--audio-quality"), `${quality}K`);
    }
    await ask(t, `!song ${LINK}`);
    assert.equal(option("--audio-quality"), "5");
});

test("the quality is kept when you pick a search result", async t => {
    await ask(t, "!video some words -1080");
    assert.equal(option("--"), "ytsearch5:some words");
    await ask(t, "2");
    assert.match(option("-f"), /height<=1080/);
    assert.match(option("--"), /_f7HWa4530I/);
    await ask(t, "!song some words -320");
    await ask(t, "1");
    assert.equal(option("--audio-quality"), "320K");
});

test("other numbers stay part of the search", async t => {
    await ask(t, "!song blink -182");
    assert.equal(option("--"), "ytsearch5:blink -182");
    await ask(t, "cancel");
    const sent = await ask(t, "!video -720");
    assert.match(sent[0].text, /video <youtube/);
    assert.equal(calls.length, 0);
});

test("a quality on an instagram or tiktok video says it only works on youtube", async t => {
    const sent = await ask(t, "!video https://www.tiktok.com/@someone/video/123 -720");
    assert.match(sent[0].text, /only works for youtube/);
    assert.equal(calls.length, 0);
});

test("something too big suggests a lower quality", async t => {
    t.after(() => { size = 5; });
    size = 41 * 1024 * 1024;
    assert.match((await ask(t, `!video ${LINK} -1080`))[0].text, /too big .*like -720 might fit/);
    size = 51 * 1024 * 1024;
    assert.match((await ask(t, `!song ${LINK} -320`))[0].text, /too big .*like -256 might fit/);
});
