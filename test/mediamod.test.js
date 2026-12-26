process.env.BADWORD_API_KEY = "test";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { Readable } = require("node:stream");
const sharp = require("sharp");

let file = null;
let downloads = 0;
const baileys = require.resolve("baileys");
require.cache[baileys] = { id: baileys, filename: baileys, loaded: true, exports: {
    normalizeMessageContent: content => content,
    downloadMediaMessage: async () => {
        downloads++;
        if (!file) throw new Error("gone");
        return Readable.from([file]);
    }
} };

const mediamod = require("../mediamod.js");

function frame(color) {
    return sharp({ create: { width: 64, height: 64, channels: 3, background: color } }).png().toBuffer();
}

async function sticker(...colors) {
    const frames = await Promise.all(colors.map(frame));
    return sharp(frames, { join: { animated: true } }).webp({ lossless: true }).toBuffer();
}

function video(t, ...colors) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mediamod-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const output = path.join(dir, "video.mp4");
    const inputs = colors.flatMap(color => ["-f", "lavfi", "-i", `color=${color}:s=64x64:d=1:r=10`]);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...inputs, "-filter_complex", `concat=n=${colors.length}:v=1`, "-pix_fmt", "yuv420p", output]);
    return fs.readFileSync(output);
}

function ffmpegMissing() {
    try {
        execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
        execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
        return false;
    } catch {
        return "ffmpeg is not installed";
    }
}

function service(t) {
    downloads = 0;
    t.mock.method(console, "log", () => {});
    t.mock.method(console, "warn", () => {});
    return t.mock.method(global, "fetch", async (url, { body }) => {
        const { channels: [red, green] } = await sharp(Buffer.from(JSON.parse(body).image, "base64")).stats();
        return Response.json({ nsfw: red.mean > 200 && green.mean < 60 ? 0.99 : 0.01, text: "", scores: {} });
    }).mock;
}

function check(message) {
    return mediamod.checkMessage({}, { key: { id: "1" }, message }, 0.9);
}

test("a bad frame in the middle of an animated sticker is caught", async t => {
    const calls = service(t);
    file = await sticker("blue", "blue", "red", "blue");
    const result = await check({ stickerMessage: {} });
    assert.equal(result.bad, true);
    assert.equal(result.reason, "explicit");
    assert.equal(result.kind, "sticker");
    assert.equal(calls.callCount(), 2);
});

test("a clean animated sticker takes three checks and a normal one takes one", async t => {
    const calls = service(t);
    file = await sticker("blue", "green", "blue", "green", "white");
    assert.equal((await check({ stickerMessage: {} })).bad, false);
    assert.equal(calls.callCount(), 3);
    await check({ stickerMessage: {} });
    assert.equal(calls.callCount(), 3);
    file = await sharp(await frame("white")).webp().toBuffer();
    assert.equal((await check({ stickerMessage: {} })).bad, false);
    assert.equal(calls.callCount(), 4);
});

test("a bad part later in a video is caught behind a clean preview", async t => {
    const skip = ffmpegMissing();
    if (skip) return t.skip(skip);
    const calls = service(t);
    file = video(t, "blue", "red", "blue");
    const result = await check({ videoMessage: { jpegThumbnail: await frame("blue") } });
    assert.equal(result.bad, true);
    assert.equal(result.kind, "video");
    assert.equal(calls.callCount(), 3);
    assert.equal((await check({ ptvMessage: { fileSha256: [1, 2] } })).bad, true);
    const before = calls.callCount();
    assert.equal((await check({ videoMessage: { fileSha256: [1, 2] } })).bad, true);
    assert.equal(calls.callCount(), before);
});

test("a clean video is left alone", async t => {
    const skip = ffmpegMissing();
    if (skip) return t.skip(skip);
    const calls = service(t);
    file = video(t, "blue", "green");
    assert.equal((await check({ videoMessage: { jpegThumbnail: await frame("blue") } })).bad, false);
    assert.equal(calls.callCount(), 4);
});

test("a bad preview is enough, and a huge video is not downloaded", async t => {
    service(t);
    file = null;
    assert.equal((await check({ videoMessage: { jpegThumbnail: await frame("red") } })).bad, true);
    assert.equal((await check({ videoMessage: { jpegThumbnail: await frame("blue"), fileLength: 20 * 1024 * 1024 } })).bad, false);
    assert.equal(downloads, 0);
});

test("a video that can not be downloaded falls back to its preview", async t => {
    service(t);
    file = null;
    assert.equal((await check({ videoMessage: { jpegThumbnail: await frame("blue") } })).bad, false);
    assert.equal(await check({ videoMessage: {} }), null);
    assert.equal(downloads, 2);
});
