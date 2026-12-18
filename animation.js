// Animated stickers: the !ts animation styles, videos and GIFs, and image slideshows.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

const MAX_BYTES = 480 * 1024;
const FRAME_DELAY_MS = 80;
const VIDEO_MAX_SECONDS = 8;
const LONG_MAX_SECONDS = 20;
const VIDEO_MAX_INPUT_BYTES = 20 * 1024 * 1024;
const FFMPEG_TIMEOUT_MS = 90 * 1000;

const STYLES = ["wave", "bounce", "glitch", "typewriter", "neon", "spin", "appear"];


// ---------- Text animation styles ----------

function frameCount(style, length) {
    if (style === "appear") {
        return 24;
    }
    return style === "typewriter" ? Math.min(32, Math.max(12, length + 8)) : 20;
}

// Starts small, blurred and faint, as if far behind, then comes forward and sharpens.
function appearLook(progress) {
    const eased = 1 - Math.pow(1 - Math.min(1, Math.max(0, progress)), 3);
    return { scale: 0.55 + 0.45 * eased, blur: 14 * (1 - eased), opacity: 0.1 + 0.9 * eased };
}

// Small seeded generator so the glitch frames look the same every time.
function seeded(seed) {
    let value = (seed * 9301 + 49297) % 233280;
    return () => {
        value = (value * 9301 + 49297) % 233280;
        return value / 233280;
    };
}

// What frame `index` of `count` looks like for a style.
// transform: applied to the whole text. blur: glow size. glitch: offsets for the colored copies.
// dy(k) and visible(k): vertical shift and visibility of the k-th character.
function frameState(style, index, count, length) {
    const t = index / count;
    const state = { transform: null, blur: null, glitch: null, dy: null, visible: null, appear: null };

    if (style === "wave") {
        state.dy = k => 18 * Math.sin(2 * Math.PI * t - k * 0.5);
    } else if (style === "bounce") {
        const height = Math.abs(Math.sin(Math.PI * t));
        const squash = 0.1 * (1 - height);
        state.transform = `translate(0 ${-60 * height}) translate(256 256) scale(${1 + squash} ${1 - squash}) translate(-256 -256)`;
    } else if (style === "spin") {
        const cos = Math.cos(2 * Math.PI * t);
        const scale = cos >= 0 ? Math.max(cos, 0.05) : Math.min(cos, -0.05);
        state.transform = `translate(256 0) scale(${scale} 1) translate(-256 0)`;
    } else if (style === "neon") {
        state.blur = 2 + 7 * (0.5 + 0.5 * Math.sin(2 * Math.PI * t));
    } else if (style === "glitch") {
        if (index % 4 !== 0) {
            const random = seeded(index + 1);
            state.glitch = {
                offset: 4 + random() * 8,
                bandY: random() * 400,
                bandHeight: 20 + random() * 60,
                bandShift: (random() < 0.5 ? -1 : 1) * (10 + random() * 30)
            };
        }
    } else if (style === "appear") {
        state.appear = appearLook(index / Math.max(1, count - 9));
    } else if (style === "typewriter") {
        const hold = 6;
        const shown = Math.ceil(length * Math.min(1, index / Math.max(1, count - hold)));
        state.visible = k => k < shown;
    }

    return state;
}


// ---------- Encoding ----------

// Combines PNG frames into one animated webp, lowering the quality until it fits.
async function framesToWebp(frames, delays) {
    const sharp = require("sharp");
    const delay = Array.isArray(delays) ? delays : Array(frames.length).fill(delays);
    let output;
    for (const quality of [70, 55, 40, 30, 20]) {
        output = await sharp(frames, { join: { animated: true } })
            .webp({ quality, loop: 0, delay })
            .toBuffer();
        if (output.length <= MAX_BYTES) {
            return output;
        }
    }
    throw new Error("The sticker is too large even at the lowest quality.");
}

const MAX_INPUT_PIXELS = 50 * 1000 * 1000;

// Images shown one after another, each for `holdMs`.
async function slideshowToWebp(images, holdMs = 700) {
    const sharp = require("sharp");
    const frames = [];
    for (const image of images) {
        frames.push(
            await sharp(image, { limitInputPixels: MAX_INPUT_PIXELS })
                .resize(512, 512, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
                .ensureAlpha()
                .png()
                .toBuffer()
        );
    }
    return framesToWebp(frames, holdMs);
}

function run(command, args, timeout) {
    return new Promise((resolve, reject) => {
        execFile(command, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
            if (error) {
                error.stderr = stderr;
                reject(error);
            } else {
                resolve(stdout);
            }
        });
    });
}

// Tries a few settings, from best to smallest, until the file fits.
const VIDEO_ATTEMPTS = [
    { fps: 12, quality: 50, seconds: VIDEO_MAX_SECONDS, size: 512 },
    { fps: 10, quality: 40, seconds: VIDEO_MAX_SECONDS, size: 512 },
    { fps: 8, quality: 30, seconds: 6, size: 448 },
    { fps: 8, quality: 20, seconds: 5, size: 384 }
];

const LONG_ATTEMPTS = [
    [12, 50, 512], [10, 50, 512], [10, 35, 512], [10, 20, 512], [10, 20, 448], [10, 20, 384], [10, 20, 320]
].map(([fps, quality, size]) => ({ fps, quality, size, seconds: LONG_MAX_SECONDS, long: true }));

function looksLikeText(buffer) {
    const head = buffer.subarray(0, 64);
    if (head.length < 12) {
        return true;
    }
    return head.every(byte => byte === 9 || byte === 10 || byte === 13 || (byte >= 32 && byte <= 126));
}

function badInput(what) {
    const error = new Error(`The ${what} is not a real media file.`);
    error.code = "BAD_INPUT";
    return error;
}

// Returns { buffer, reduced } where reduced says if anything past the first try was needed.
async function videoToWebp(input, { ffmpeg = "ffmpeg", long = false } = {}) {
    if (input.length > VIDEO_MAX_INPUT_BYTES) {
        const error = new Error("The video is too large.");
        error.code = "TOO_LARGE";
        throw error;
    }
    if (looksLikeText(input)) {
        throw badInput("video");
    }

    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "animsticker-"));
    const source = path.join(dir, "input");
    const target = path.join(dir, "output.webp");

    try {
        await fs.promises.writeFile(source, input);

        const attempts = long ? [...LONG_ATTEMPTS, ...VIDEO_ATTEMPTS] : VIDEO_ATTEMPTS;
        for (let attempt = 0; attempt < attempts.length; attempt += 1) {
            const { fps, quality, seconds, size, long: quiet } = attempts[attempt];
            const base = [
                `fps=${fps}`,
                `scale=${size}:${size}:force_original_aspect_ratio=decrease:flags=lanczos`,
                "format=rgba",
                `pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=black@0`
            ].join(",");

            const args = ["-y", "-v", "error", "-protocol_whitelist", "file", "-i", source, "-t", String(seconds), "-an", "-vf", base,
                "-c:v", "libwebp_anim", "-lossless", "0", "-quality", String(quality),
                "-compression_level", "4", "-loop", "0", target];

            try {
                await run(ffmpeg, args, FFMPEG_TIMEOUT_MS);
            } catch (error) {
                if (error.code === "ENOENT") {
                    error.code = "NO_FFMPEG";
                }
                throw error;
            }

            const buffer = await fs.promises.readFile(target);
            if (buffer.length <= MAX_BYTES) {
                return { buffer, reduced: !quiet && attempt > 0, seconds, size };
            }
            if (long && attempt === LONG_ATTEMPTS.length - 1) {
                const { delay } = await require("sharp")(buffer, { animated: true }).metadata();
                const length = delay.reduce((total, ms) => total + ms, 0) / 1000;
                const fits = Math.floor(length * MAX_BYTES / buffer.length * 0.9);
                if (fits >= VIDEO_MAX_SECONDS) {
                    attempts.splice(attempt + 1, 0, { fps, quality, size, seconds: fits });
                }
            }
        }
        throw new Error("The sticker is too large even at the lowest settings.");
    } finally {
        await fs.promises.rm(dir, { recursive: true, force: true });
    }
}


// turns a gif into an mp4
async function gifToMp4(input, { ffmpeg = "ffmpeg" } = {}) {
    if (input.length > VIDEO_MAX_INPUT_BYTES) {
        const error = new Error("The gif is too large.");
        error.code = "TOO_LARGE";
        throw error;
    }
    if (looksLikeText(input)) {
        throw badInput("gif");
    }

    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "memevid-"));
    const source = path.join(dir, "input.gif");
    const target = path.join(dir, "output.mp4");

    try {
        await fs.promises.writeFile(source, input);

        const args = ["-y", "-v", "error", "-protocol_whitelist", "file", "-i", source, "-an", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", target];

        try {
            await run(ffmpeg, args, FFMPEG_TIMEOUT_MS);
        } catch (error) {
            if (error.code === "ENOENT") {
                error.code = "NO_FFMPEG";
            }
            throw error;
        }

        return await fs.promises.readFile(target);
    } finally {
        await fs.promises.rm(dir, { recursive: true, force: true });
    }
}

// ---------- One job at a time ----------

let busy = false;

async function exclusive(task) {
    if (busy) {
        const error = new Error("Another sticker is being made.");
        error.code = "BUSY";
        throw error;
    }
    busy = true;
    try {
        return await task();
    } finally {
        busy = false;
    }
}


function oggOpusSeconds(buffer) {
    const head = buffer.indexOf("OpusHead");
    const preSkip = head === -1 ? 0 : buffer.readUInt16LE(head + 10);
    let last = -1;
    for (let at = buffer.indexOf("OggS"); at !== -1; at = buffer.indexOf("OggS", at + 4)) {
        last = at;
    }
    if (last === -1 || last + 14 > buffer.length) {
        return null;
    }
    const length = (Number(buffer.readBigUInt64LE(last + 6)) - preSkip) / 48000;
    return length > 0 ? length : null;
}

async function videoToOpus(input, seconds, { ffmpeg = "ffmpeg" } = {}) {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "soundsticker-"));
    const source = path.join(dir, "input");
    const first = path.join(dir, "first.ogg");
    const target = path.join(dir, "output.ogg");

    try {
        await fs.promises.writeFile(source, input);
        const length = String(Math.max(0.5, seconds - 0.1));
        const passes = [
            ["-y", "-v", "error", "-protocol_whitelist", "file", "-i", source, "-t", length, "-vn", "-map", "0:a:0",
                "-c:a", "libopus", "-b:a", "64k", "-f", "ogg", first],
            ["-y", "-v", "error", "-protocol_whitelist", "file", "-i", first, "-ac", "1", "-c:a", "libopus", "-b:a", "32k", "-f", "ogg", target]
        ];
        try {
            for (const args of passes) {
                await run(ffmpeg, args, FFMPEG_TIMEOUT_MS);
            }
        } catch (error) {
            if (error.code === "ENOENT") {
                error.code = "NO_FFMPEG";
                throw error;
            }
            return null;
        }
        const buffer = await fs.promises.readFile(target);
        if (!buffer.length) {
            return null;
        }
        return { buffer, seconds: Math.max(1, Math.round(oggOpusSeconds(buffer) ?? seconds)) };
    } finally {
        await fs.promises.rm(dir, { recursive: true, force: true });
    }
}

module.exports = {
    STYLES,
    FRAME_DELAY_MS,
    MAX_BYTES,
    VIDEO_MAX_INPUT_BYTES,
    looksLikeText,
    frameCount,
    frameState,
    framesToWebp,
    slideshowToWebp,
    videoToWebp,
    videoToOpus,
    oggOpusSeconds,
    gifToMp4,
    exclusive
};
