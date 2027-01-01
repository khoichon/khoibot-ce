const sharp = require("sharp");
const aitools = require("./aitools.js");
const mediamod = require("./mediamod.js");
const extras = require("./extras.js");
const web = require("./web.js");

const MAX_INPUT_PIXELS = 50 * 1000 * 1000;
const MAX_SIDE = 1024;
const MAX_BYTES = 5 * 1024 * 1024;
const PICTURE_FORMATS = new Set(["jpeg", "png", "webp", "gif"]);

async function readSource(sock, { link, message }) {
    if (!link) {
        const found = await mediamod.getPicture(sock, message, true);
        if (!found) {
            throw new Error("there's no picture in that message");
        }
        return found.buffer;
    }
    if (!web.webEnabled()) {
        throw new Error("links need ENABLE_WEB=1");
    }
    if (!mediamod.enabled()) {
        throw new Error("links need the picture filter, which is off (BADWORD_VISION)");
    }
    const found = await web.downloadImage(link, ["image/jpeg", "image/png", "image/webp", "image/gif"], MAX_BYTES);
    if (!found) {
        throw new Error("that link isn't a picture I can open");
    }
    return found.buffer;
}

async function getPicture(sock, source) {
    const raw = await readSource(sock, source);
    const { format } = await sharp(raw, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    if (!PICTURE_FORMATS.has(format)) {
        throw new Error("that isn't a normal picture");
    }
    const picture = await sharp(raw, { limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 90 })
        .toBuffer();
    if (mediamod.enabled() && (await mediamod.checkPicture(picture)).bad) {
        throw new Error("the picture filter stopped it");
    }
    return picture;
}

async function makeSticker(sock, source) {
    return extras.toStickerBuffer(await getPicture(sock, source));
}

async function makeMeme(sock, source, top, bottom) {
    const picture = await getPicture(sock, source);
    const { width, height } = await sharp(picture).metadata();
    const size = Math.max(12, Math.round(Math.min(width, height) / 9));
    const above = extras.wrapText(top.toUpperCase(), size, 0.68, width);
    const below = extras.wrapText(bottom.toUpperCase(), size, 0.68, width);
    const draw = (line, y) => `<text x="${width / 2}" y="${Math.round(y)}" font-family="Impact, sans-serif" font-weight="bold" font-size="${size}" text-anchor="middle" fill="white" stroke="black" stroke-width="${Math.max(2, Math.round(size / 8))}" paint-order="stroke" stroke-linejoin="round">${extras.escapeXml(line)}</text>`;
    const lines = [
        ...above.map((line, index) => draw(line, size * (1.1 + index * 1.1))),
        ...below.map((line, index) => draw(line, height - size * (0.4 + (below.length - 1 - index) * 1.1)))
    ];
    const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${lines.join("")}</svg>`);
    return sharp(picture).composite([{ input: overlay }]).jpeg({ quality: 85 }).toBuffer();
}

function makeVoice(text, voice) {
    return aitools.voiceNote(text, voice, "cmd", { mode: "asis" });
}

module.exports = { makeSticker, makeMeme, makeVoice };
