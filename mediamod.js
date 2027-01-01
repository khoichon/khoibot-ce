// checks pictures for the anti-badword settings. images, stickers and video thumbnails
// go to the detoxify api, which looks for explicit content and reads any text in the picture.
// everything here fails open, if the api is down the media just stays.

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { downloadMediaMessage, normalizeMessageContent } = require("baileys");
const sharp = require("sharp");
const { isImageBad } = require("./moderation.js");
const { log } = require("./logging.js");

const execFileAsync = promisify(execFile);

// the vision models eat a lot of ram, so the api only loads them when BADWORD_VISION is 1
// and the bot only sends pictures when the same switch is on
function enabled() {
    return process.env.BADWORD_VISION === "1";
}

const silentLogger = {
    level: "silent",
    trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {},
    child() { return silentLogger; }
};

// anything bigger than this is not worth downloading just to look at it
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_INPUT_PIXELS = 50 * 1000 * 1000;
const FRAME_SPOTS = [0.1, 0.5, 0.9];
const FRAME_TIMEOUT_MS = 15 * 1000;

// the model is slow on the pi, so only a few pictures are checked at the same time.
// when it is busy the extra ones are let through instead of piling up
const MAX_PENDING = 4;
let pending = 0;

// forwarded or reposted pictures have the same hash, so the answer is remembered for a while
const seen = new Map();
const SEEN_LIMIT = 200;

function remember(hash, verdict) {
    if (!hash) {
        return;
    }
    if (seen.size >= SEEN_LIMIT) {
        seen.delete(seen.keys().next().value);
    }
    seen.set(hash, verdict);
}

// finds the picture inside a message, view once and disappearing messages included.
function findMedia(msg) {
    const content = normalizeMessageContent(msg.message);
    if (!content) {
        return null;
    }
    const wrapped = { key: msg.key, message: content };

    if (content.imageMessage) {
        return { kind: "image", info: content.imageMessage, wrapped, download: true };
    }
    if (content.stickerMessage) {
        return { kind: "sticker", info: content.stickerMessage, wrapped, download: true };
    }
    const video = content.videoMessage || content.ptvMessage;
    if (video) {
        return { kind: "video", info: video, wrapped, download: false };
    }
    return null;
}

function hashOf(buffer) {
    return crypto.createHash("sha256").update(buffer).digest("hex");
}

async function downloadCapped(sock, media) {
    const stream = await downloadMediaMessage(
        media.wrapped,
        "stream",
        { host: "mmg.whatsapp.net" },
        { logger: silentLogger, reuploadRequest: sock.updateMediaMessage }
    );
    const chunks = [];
    let total = 0;
    for await (const chunk of stream) {
        total += chunk.length;
        if (total > MAX_BYTES) {
            stream.destroy();
            return null;
        }
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

async function videoFrames(raw) {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "khoibot-frames-"));
    try {
        const input = path.join(dir, "video");
        await fs.promises.writeFile(input, raw);
        const { stdout } = await execFileAsync("ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", input], { timeout: FRAME_TIMEOUT_MS });
        const seconds = Number(stdout.trim()) || 0;
        const frames = [];
        for (const second of new Set(FRAME_SPOTS.map(spot => (seconds * spot).toFixed(2)))) {
            const output = path.join(dir, `${second}.jpg`);
            await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", "-protocol_whitelist", "file", "-ss", second, "-i", input, "-frames:v", "1", "-q:v", "3", output], { timeout: FRAME_TIMEOUT_MS });
            if (fs.existsSync(output)) {
                frames.push({ raw: await fs.promises.readFile(output), page: 0 });
            }
        }
        return frames;
    } finally {
        await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
}

async function stickerFrames(raw) {
    const { pages = 1 } = await sharp(raw, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    const spots = pages > 1 ? FRAME_SPOTS : [0];
    return [...new Set(spots.map(spot => Math.floor(pages * spot)))].map(page => ({ raw, page }));
}

async function checkFrames(frames, threshold) {
    let result = null;
    for (const { raw, page } of frames) {
        const picture = await sharp(raw, { page, limitInputPixels: MAX_INPUT_PIXELS })
            .rotate()
            .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
            .flatten({ background: "#ffffff" })
            .jpeg({ quality: 85 })
            .toBuffer();
        result = await isImageBad(picture, threshold);
        if (result.bad) {
            break;
        }
    }
    return result;
}

async function checkVideo(sock, media, threshold) {
    const hash = media.info.fileSha256?.length ? Buffer.from(media.info.fileSha256).toString("hex") : null;
    if (seen.has(hash)) {
        return seen.get(hash);
    }
    const preview = media.info.jpegThumbnail?.length ? Buffer.from(media.info.jpegThumbnail) : null;
    const result = preview && await checkFrames([{ raw: preview, page: 0 }], threshold);
    if (result?.bad || Number(media.info.fileLength) > MAX_BYTES) {
        return result;
    }
    try {
        const raw = await downloadCapped(sock, media);
        const checked = raw && await checkFrames(await videoFrames(raw), threshold);
        if (!checked) {
            return result;
        }
        remember(hash, checked);
        return checked;
    } catch (error) {
        log.warn("mod", "Could not check the frames of a video:", error.message);
        return result;
    }
}

// returns null when there is nothing to check, otherwise { bad, kind, reason, score, text }
async function checkMessage(sock, msg, threshold = 0.9) {
    const media = findMedia(msg);
    if (!media) {
        return null;
    }

    if (pending >= MAX_PENDING) {
        return null;
    }
    pending++;
    try {
        if (!media.download) {
            const result = await checkVideo(sock, media, threshold);
            return result && { ...result, kind: media.kind };
        }
        if (Number(media.info.fileLength) > MAX_BYTES) {
            return null;
        }
        const raw = await downloadCapped(sock, media);
        if (!raw) {
            return null;
        }

        const hash = hashOf(raw);
        if (seen.has(hash)) {
            return { ...seen.get(hash), kind: media.kind };
        }

        const result = await checkFrames(await stickerFrames(raw), threshold);
        const verdict = {
            bad: result.bad,
            reason: result.reason,
            score: result.score,
            text: result.text
        };
        remember(hash, verdict);
        return { ...verdict, kind: media.kind };
    } finally {
        pending--;
    }
}

async function checkPicture(picture, threshold = 0.9) {
    if (pending >= MAX_PENDING) {
        throw new Error("the picture filter is busy");
    }
    pending++;
    try {
        return await checkFrames([{ raw: picture, page: 0 }], threshold);
    } finally {
        pending--;
    }
}

function findContext(content) {
    if (!content) {
        return null;
    }
    for (const value of Object.values(content)) {
        if (value && typeof value === "object" && value.contextInfo) {
            return value.contextInfo;
        }
    }
    return null;
}

// finds the picture for !ai describeimage. it is either in the message itself (a picture with the command as its caption)
// or in the message that was replied to. gives back { buffer, kind } as a normal sized jpeg, or null when there is no picture
async function getPicture(sock, msg, ownOnly) {
    const candidates = [msg];

    const content = normalizeMessageContent(msg.message);
    const context = findContext(content);
    if (!ownOnly && context && context.quotedMessage) {
        candidates.push({
            key: { remoteJid: msg.key.remoteJid, id: context.stanzaId, participant: context.participant, fromMe: false },
            message: context.quotedMessage
        });
    }

    for (const candidate of candidates) {
        const media = findMedia(candidate);
        // videos only carry a tiny blurry preview, that is not enough to describe anything
        if (!media || !media.download) {
            continue;
        }
        if (Number(media.info.fileLength) > MAX_BYTES) {
            return null;
        }
        const raw = await downloadCapped(sock, media);
        if (!raw) {
            return null;
        }
        const buffer = await sharp(raw, { limitInputPixels: MAX_INPUT_PIXELS })
            .rotate()
            .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
            .flatten({ background: "#ffffff" })
            .jpeg({ quality: 85 })
            .toBuffer();
        return { buffer, kind: media.kind };
    }

    if (!ownOnly) {
        const keysOf = (m) => Object.keys(normalizeMessageContent(m) || {}).join(",") || "nothing";
        log.info("ai", "No picture found. message has: " + keysOf(msg.message) + ", reply has: " + (context && context.quotedMessage ? keysOf(context.quotedMessage) : "no reply"));
    }
    return null;
}

module.exports = { enabled, checkMessage, checkPicture, findMedia, getPicture };
