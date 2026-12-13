const { proto, prepareWAMessageMedia, generateWAMessageFromContent } = require("baileys");

const AUDIO_STICKER_TAG = (134 << 3) | 2;
const STICKER_AUDIO_TAG = (26 << 3) | 2;
const OPUS_MIMETYPE = "audio/ogg; codecs=opus";

let installed = false;

function soundStickersEnabled() {
    return process.env.ENABLE_SOUND_STICKERS === "1";
}

function installProto() {
    if (installed) {
        return;
    }
    installed = true;

    const message = proto.Message;
    const sticker = proto.Message.StickerMessage;

    if (!("audioStickerMessage" in message.prototype)) {
        const encodeMessage = message.encode;
        message.encode = function (m, w) {
            const writer = encodeMessage.call(this, m, w);
            if (m && m.audioStickerMessage != null) {
                message.FutureProofMessage.encode(m.audioStickerMessage, writer.uint32(AUDIO_STICKER_TAG).fork()).ldelim();
            }
            return writer;
        };
    }

    if (!("audioMessage" in sticker.prototype)) {
        const encodeSticker = sticker.encode;
        sticker.encode = function (m, w) {
            const writer = encodeSticker.call(this, m, w);
            if (m && m.audioMessage != null) {
                message.AudioMessage.encode(m.audioMessage, writer.uint32(STICKER_AUDIO_TAG).fork()).ldelim();
            }
            return writer;
        };
    }
}

async function buildSoundSticker(sock, chatId, webp, ogg, seconds, size = 512) {
    installProto();
    const options = { upload: sock.waUploadToServer };

    const { stickerMessage } = await prepareWAMessageMedia({ sticker: webp }, options);
    stickerMessage.isAnimated = true;
    stickerMessage.width = size;
    stickerMessage.height = size;

    const { audioMessage } = await prepareWAMessageMedia({ audio: ogg, mimetype: OPUS_MIMETYPE, seconds, ptt: false }, options);
    stickerMessage.audioMessage = audioMessage;

    return generateWAMessageFromContent(chatId, { audioStickerMessage: { message: { stickerMessage } } }, { userJid: sock.user?.id });
}

async function sendSoundSticker(sock, chatId, webp, ogg, seconds, size) {
    const full = await buildSoundSticker(sock, chatId, webp, ogg, seconds, size);
    await sock.relayMessage(chatId, full.message, { messageId: full.key.id });
    return full;
}

module.exports = { soundStickersEnabled, installProto, buildSoundSticker, sendSoundSticker };
