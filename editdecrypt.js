const crypto = require("node:crypto");
const { proto } = require("baileys");

const MAX_SECRETS = 4000;
const secrets = new Map();

const EDIT_TYPES = ["Message Edit", "Msg Edit", "Edit", "Event Edit", "Enc Edit"];

const bare = jid => String(jid || "").replace(/:\d+@/, "@");

function unique(list) {
    return [...new Set(list.filter(Boolean).map(bare))];
}

function remember(msg) {
    const info = msg?.message?.messageContextInfo;
    const secret = info?.messageSecret;
    if (!secret || !msg.key?.id) {
        return;
    }
    const id = `${msg.key.remoteJid}|${msg.key.id}`;
    secrets.delete(id);
    secrets.set(id, { secret: Buffer.from(secret), sender: msg.key.participant || msg.key.remoteJid });
    if (secrets.size > MAX_SECRETS) {
        secrets.delete(secrets.keys().next().value);
    }
}

function open(secret, info, aad, iv, payload) {
    const key = Buffer.from(crypto.hkdfSync("sha256", secret, Buffer.alloc(32), info, 32));
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(payload.subarray(payload.length - 16));
    if (aad) {
        decipher.setAAD(aad);
    }
    return Buffer.concat([decipher.update(payload.subarray(0, payload.length - 16)), decipher.final()]);
}

function decryptEdit(msg) {
    const enc = msg?.message?.secretEncryptedMessage;
    const target = enc?.targetMessageKey;
    if (!enc || !target?.id || !enc.encPayload) {
        return { error: "not an encrypted edit" };
    }
    const stored = secrets.get(`${target.remoteJid || msg.key.remoteJid}|${target.id}`);
    if (!stored) {
        return { error: "never saw the original message, so no secret for it", target };
    }
    const iv = Buffer.from(enc.encIv || []);
    const payload = Buffer.from(enc.encPayload);
    const senders = unique([msg.key.participant, msg.key.participantAlt, target.participant, stored.sender, msg.key.remoteJid.endsWith("@g.us") ? null : msg.key.remoteJid]);
    for (const origSender of senders) {
        for (const modSender of senders) {
            for (const type of EDIT_TYPES) {
                const info = Buffer.concat([Buffer.from(target.id), Buffer.from(origSender), Buffer.from(modSender), Buffer.from(type)]);
                for (const aad of [Buffer.from(`${target.id}\u0000${modSender}`), null]) {
                    try {
                        const plain = open(stored.secret, info, aad, iv, payload);
                        return { plain, type, origSender, modSender, aad: Boolean(aad), target, secretEncType: enc.secretEncType };
                    } catch {
                    }
                }
            }
        }
    }
    return { error: "none of the key guesses opened it", target, secretEncType: enc.secretEncType, senders };
}

function editedContent(plain) {
    let decoded;
    try {
        decoded = proto.Message.decode(plain);
    } catch {
        return null;
    }
    return decoded?.protocolMessage?.editedMessage || decoded;
}

module.exports = { remember, decryptEdit, editedContent };
