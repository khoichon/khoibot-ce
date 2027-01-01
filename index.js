// simple baileys bot!!!

// libsignal dumps a whole session (keys and all) every time it swaps one, which floods the logs
// so we quietly drop those few lines and let everything else through
const noisySessionLines = ["Closing session:", "Opening session:", "Removing old closed session:", "Migrating session to:"];
const originalConsoleInfo = console.info.bind(console);
console.info = (...args) => {
    if (typeof args[0] === "string" && noisySessionLines.some(line => args[0].startsWith(line))) {
        return;
    }
    originalConsoleInfo(...args);
};

const {
    default: makeWASocket,
    useMultiFileAuthState,
    makeCacheableSignalKeyStore,
    DisconnectReason,
    fetchLatestWaWebVersion,
    normalizeMessageContent
} = require("baileys");

const qrcode = require("qrcode-terminal");

const { getText, reply, replyTemporary, rememberKey, findParticipant } = require("./utils.js");

const aitools = require("./aitools.js");
const chatlog = require("./chatlog.js");
const editdecrypt = require("./editdecrypt.js");
const { makeDeviceCache } = require("./devicecache.js");
const { makeKeyCache } = require("./keycache.js");
const aiactions = require("./aiactions.js");
const { closeStore } = require("./storage");
const helpmenuegg = require("./helpmenuegg.js");
const eggs = require("./eggs.js");

const {
    isTrusted,
    addTrusted,
    removeTrusted,
    getTrusted,
    normalizeTrustId,

    isGroupEnabled,
    enableGroup,
    disableGroup,
    getEnabledGroups,
    getConfigSnapshot,

    getGroupSettings,
    getGroupSetting,
    setGroupSetting,
    getEffectiveSettings,
    communityOf,
    setCommunity,
    setLocalSetting,
    isLocalOnly
} = require("./config.js");

const games = require("./games.js");
const autoDeploy = require("./autodeploy.js");
const extras = require("./extras.js");
const web = require("./web.js");
const ttssearch = require("./ttssearch.js");
const casino = require("./casino.js");
const tools = require("./tools.js");
const slowmode = require("./slowmode.js");
const deletelog = require("./deletelog.js");
const adminlog = require("./adminlog.js");
const func = require("./func.js");
const customcommands = require("./customcommands.js");
const antiban = require("./antiban.js");
const lockdown = require("./lockdown.js");
const help = require("./help.js");
const logging = require("./logging.js");
const { log } = logging;

const { isToxic, hasSlur, hasPorn } = require("./moderation.js");

const ENV_BADWORD_THRESHOLD = Number(process.env.BADWORD_THRESHOLD);
const MOD_RENAMES = {
    antibadwordnosay: "antibadword",
    disablelinkingnosay: "disablelinking",
    toggleai: "aienabled",
    warntoggle: "warnenabled",
    downloadmedia: "downloadsenabled",
    welcomemsgenabled: "welcomeenabled",
    edgypreset: "edgypresetenabled",
    drunkmode: "drunkmodeenabled",
    customcommands: "customcommandsenabled",
    helpmenutoggle: "helpmenuenabled",
    forcehelpmenutoggle: "forcehelpmenuenabled"
};

const MOD_TOGGLES = new Set([
    "antibadword", "antibadwordsay", "antibadwordreport", "welcomeenabled", "gamesenabled", "casinoenabled", "pointsenabled", "gambleenabled",
    "hotpotatoenabled", "downloadsenabled", "trustedonly", "helpmenuenabled", "aienabled", "antispam",
    "disablelinking", "disablelinkingsay", "linkexempt", "warnenabled", "warntrusted", "edgypresetenabled",
    "drunkmodeenabled", "customcommandsenabled", "communitywide"
]);

const MOD_KEYS = {
    antibadword: ["antibadwordnosay"],
    antibadwordsay: ["antibadword"],
    antibadwordreport: ["antibadwordreport"],
    badwordlog: ["badwordlog"],
    badwordthreshold: ["badwordthreshold"],
    welcomeenabled: ["welcomeMsgEnabled"],
    welcomemsg: ["welcomeMsg"],
    gamesenabled: ["gamesenabled"],
    casinoenabled: ["casinoenabled"],
    pointsenabled: ["pointsenabled"],
    gambleenabled: ["gambleenabled"],
    hotpotatoenabled: ["hotpotatoenabled"],
    downloadsenabled: ["downloadmedia"],
    trustedonly: ["trustedonly"],
    aienabled: ["toggleai"],
    antispam: ["antispam"],
    spamaction: ["spamaction", "spamduration"],
    spammessages: ["spammessages"],
    spamseconds: ["spamseconds"],
    spamcounts: ["spamcounts"],
    kickshushspammers: ["kickshushspammers"],
    raidmode: ["raidmode"],
    disablelinking: ["disablelinkingnosay"],
    disablelinkingsay: ["disablelinking"],
    linkblocklist: ["linkblocklist"],
    linkwhitelist: ["linkwhitelist"],
    linkexempt: ["linkexempt"],
    linkaction: ["linkaction", "linkduration"],
    warnenabled: ["warntoggle"],
    warntrusted: ["warntrusted"],
    warnlimit: ["warnlimit"],
    warnaction: ["warnaction", "warnbanduration"],
    warnexpiry: ["warnexpiry"],
    warncurses: ["warncurses"],
    warncursestime: ["warncursestime"],
    edgypresetenabled: ["edgypreset"],
    drunkmodeenabled: ["drunkmode"],
    customcommandsenabled: ["customcommands"],
    gametimer: ["gametimer"],
    helpmenuenabled: ["enablehelpmenu"],
    menudeletetime: ["menudeletetime"]
};

function modNameOf(key) {
    return Object.keys(MOD_KEYS).find(name => MOD_KEYS[name].includes(key)) || key;
}

const SAY_PAIRS = {
    antibadword: "antibadwordsay",
    antibadwordsay: "antibadword",
    disablelinking: "disablelinkingsay",
    disablelinkingsay: "disablelinking"
};

function modValue(chatId, name) {
    return getGroupSetting(chatId, MOD_KEYS[name][0]);
}

function sayPairNote(chatId, name, enabled) {
    const other = SAY_PAIRS[name];
    if (!modValue(chatId, other)) {
        return "";
    }
    if (!enabled) {
        return `. ${other} is still on though, so turn that off too if you want it to stop.`;
    }
    return name.endsWith("say") ? ` ${other} is on too, so the bot stays quiet until you turn that off.` : "";
}

const COMMUNITY_CHECK_MS = 10 * 60 * 1000;
const communityChecked = new Map();

function learnCommunity(sock, chatId) {
    const now = Date.now();
    if (now - (communityChecked.get(chatId) || 0) < COMMUNITY_CHECK_MS) {
        return;
    }
    communityChecked.set(chatId, now);
    sock.groupMetadata(chatId).then(metadata => {
        if (!metadata || !Array.isArray(metadata.participants)) {
            return;
        }
        if (setCommunity(chatId, metadata.linkedParent || null)) {
            log.info("mod", `${chatId} is now ${metadata.linkedParent ? `linked to the community ${metadata.linkedParent}` : "not in a community"}`);
        }
    }).catch(error => {
        log.warn("mod", "Could not check which community a group is in:", error.message);
    });
}

const TOGGLE_WORDS = {
    true: "true", on: "true", yes: "true", enable: "true", enabled: "true", 1: "true",
    false: "false", off: "false", no: "false", disable: "false", disabled: "false", 0: "false"
};

function modSetting(raw) {
    const lowered = String(raw || "").toLowerCase();
    const name = MOD_RENAMES[lowered] || lowered;
    if (name === "customcommandsenabled" && !customcommands.onEverywhere()) {
        return "";
    }
    return name;
}

function localNames(chatId) {
    const names = getGroupSettings(chatId).localsettings.map(modNameOf);
    return [...new Set(names)].filter(name => modSetting(name)).join(", ") || "none";
}

async function pickGroup(sock, msg, { text, command, isGroup, chatId }) {
    const target = text.slice(command.length).trim().replace(/^["'“‘](.*)["'”’]$/, "$1").trim();
    if (!target) {
        if (!isGroup) {
            await reply(sock, msg, `Use this in a group, or name one: ${command} <group name or id>. You can get the id from !special listgroups.`);
            return null;
        }
        return { id: chatId, name: null };
    }
    try {
        const groups = Object.values(await sock.groupFetchAllParticipating());
        const matches = target.endsWith("@g.us")
            ? groups.filter(group => group.id === target)
            : groups.filter(group => (group.subject || "").trim().toLowerCase() === target.toLowerCase());
        if (!matches.length) {
            await reply(sock, msg, `I couldn't find a group called "${target}". Check !special listgroups.`);
            return null;
        }
        if (matches.length > 1) {
            await reply(sock, msg, `More than one group is called "${target}", so use the group id instead. You can get it from !special listgroups.`);
            return null;
        }
        return { id: matches[0].id, name: matches[0].subject || matches[0].id };
    } catch (error) {
        log.error("group", "Error looking up a group:", error);
        await reply(sock, msg, "That didn't work. Make sure the bot is in that group.");
        return null;
    }
}

const DEFAULT_BADWORD_THRESHOLD =
    ENV_BADWORD_THRESHOLD >= 0.5 && ENV_BADWORD_THRESHOLD <= 0.99 ? ENV_BADWORD_THRESHOLD : 0.9;

function badwordThreshold(chatId) {
    const saved = getGroupSetting(chatId, "badwordthreshold");
    return typeof saved === "number" ? saved : DEFAULT_BADWORD_THRESHOLD;
}
const mediamod = require("./mediamod.js");
const linkblock = require("./linkblock.js");

const { getWeather } = require("./get_weather.js");

const { 
    getCatPhoto,
    getDogPhoto,
    getMeme,
    getMemeVideo,
    calculateEquation,
    sleep
} = require("./random-apis.js");

const {
    plot,
    parseExpression,
    evaluate
} = require("./mathplots.js")

const { drunkify } = require("./drunk.js");

const devMode = process.argv.includes("--dev");
const commandPrefix = devMode ? "t!" : "!";

// the antibadword only skips real commands. if it skipped everything that starts with ! anyone could put a ! in front of a bad word
const KNOWN_COMMANDS = new Set([
    "archive", "delete", "dns", "expand", "flight", "gif", "github", "hn", "image", "ip", "isup", "news", "pinghost", "pokemon", "qr", "read", "reddit", "redirects", "screenshot", "song", "tldr", "youtube",
    "video", "ytinfo", "tscss", "hangman", "slowmode", "togif", "toimage", "tomp3", "trivia",
    "adminlog", "ai", "anagram", "animsticker", "antiban", "lockdown", "casino", "automute", "autounmute", "ban", "blackjack", "blacklist", "bot", "cat", "chess", "chineseify", "calc", "cmd", "coin", "compliment", "connect4", "credits", "crossword", "decrypt", "define", "deletelog", "docs", "dog", "down", "drunkify", "edit", "execute", "fact", "func", "groupcooldown", "help", "hotpotato", "joke", "leaderboard", "littranslate", "math", "meme", "menu", "messagecooldown", "messagedelay", "minesweeper", "mod", "modlog", "mute", "shush", "numguess", "pass", "pfp", "plane", "plot", "quote", "roast", "roll", "rps", "scp", "ship", "slots", "special", "sticker", "summarise", "top", "tournament", "translate", "tts", "ttssearch", "ts", "ttt", "unban", "unmute", "unshush", "unwarn", "up", "warn", "weather", "websearch", "whoami", "wiki", "wordchain", "wordle", "warnings",
    "promote", "demote", "blame", "hello", "rm", "sudo", "thank", "thanks"
]);

function writtenIn(message) {
    const content = normalizeMessageContent(message);
    const poll = content?.pollCreationMessage || content?.pollCreationMessageV2 || content?.pollCreationMessageV3;
    return [
        content?.conversation,
        content?.extendedTextMessage?.text,
        content?.imageMessage?.caption,
        content?.videoMessage?.caption,
        content?.documentMessage?.caption,
        poll?.name,
        ...(poll?.options || []).map(option => option.optionName)
    ].filter(Boolean).join("\n");
}

const READS_THE_REPLY = /^\s*!(?:(?:ai|summarise(?!\s+\d+$)|ts|tscss|tts)(?:\s|$)|(?:quote|littranslate)\s*$|translate(?:\s+\S+)?\s*$|chineseify(?:\s+-(?:ai|table))*\s*$)/i;

const WORDLE_SUBCOMMANDS = new Set(["", "cancel", "hint"]);

function isKnownCommand(text) {
    const [first, ...rest] = text.split(" ");
    const word = first.toLowerCase();
    if (!word.startsWith("!") || !KNOWN_COMMANDS.has(word.slice(1))) {
        return false;
    }

    if (word === "!wordle") {
        return WORDLE_SUBCOMMANDS.has(rest.join(" ").trim().toLowerCase());
    }

    return true;
}

function lowerCommandWord(text) {
    return text.startsWith("!") ? text.replace(/^\S+/, word => word.toLowerCase()) : text;
}

const path = require("node:path");
// ============================================================
// Welcome message
// ============================================================

async function sendWelcomeMessage(sock, groupId, participants, welcomeMsg) {
    // When a bunch of people get added in one go, one message for all of them
    if (participants.length >= 2) {
        await sock.sendMessage(
            groupId,
            { text: welcomeMsg.replace("[user]", "new members") },
            { priority: "low" }
        );
        return;
    }

    for (const entry of participants) {
        // Baileys 7 sends objects ({ id, phoneNumber, ... }); !special welcome sends a string
        const participant = typeof entry === "string" ? entry : entry?.id;
        if (!participant) {
            continue;
        }
        const userId = participant.split("@")[0];
        await sock.sendMessage(
            groupId,
            {
                text: welcomeMsg.replace("[user]", `@${userId}`),
                mentions: [participant]
            },
            // welcome messages can wait if the ban risk goes up
            { priority: "low" }
        );
    }
}

// SCP
async function getSCP(scpNumber) {
    try {
        scpNumber = String(scpNumber)
            .trim()
            .replace(/^scp[-\s]*/i, "");

        if (!/^\d+$/.test(scpNumber)) {
            return "That SCP Item could not be found.";
        }

        const response = await fetch(
            `https://api.scpos.site/scrape?number=${encodeURIComponent(scpNumber)}`
        );

        if (!response.ok) {
            return "That SCP Item could not be found.";
        }

        const result = await response.json();

        if (
            result?.success !== true ||
            !result.data ||
            typeof result.data.name !== "string" ||
            typeof result.data.objectClass !== "string" ||
            !Array.isArray(result.data.containment) ||
            !Array.isArray(result.data.description) ||
            typeof result.data.url !== "string"
        ) {
            return "That SCP Item could not be found.";
        }

        const { name, objectClass, containment, description, url } = result.data;

        return `${name}
Class: ${objectClass}
${containment.join("\n")}

${description.slice(0, 3).join("\n")}

${url}`;
    } catch {
        return "That SCP Item could not be found.";
    }
}

// ============================================================
// Group admin check
// ============================================================

async function isGroupAdmin(sock, msg) {
    const chatId = msg.key.remoteJid;

    if (!chatId?.endsWith("@g.us")) {
        return false;
    }

    try {
        const metadata = await sock.groupMetadata(chatId);

        logging.rememberGroupName(chatId, metadata.subject);

        const participant = findParticipant(metadata.participants, [msg.key.participant, msg.key.participantAlt]);

        if (!participant) {
            return false;
        }

        return (
            participant.admin === "admin" ||
            participant.admin === "superadmin"
        );

    } catch (error) {
        log.error("group",
            "Failed to get group metadata:",
            error
        );

        return false;
    }
}




// ============================================================
// Start socket
// ============================================================

const keyCache = makeKeyCache();

const startSock = async () => {

    const {
        state,
        saveCreds
    } = await useMultiFileAuthState(
        path.join(__dirname, "auth")
    );


    // Group metadata cache. Without it Baileys asks WhatsApp for the member
    // list on every group send, which causes rate-overlimit (429) errors.
    const GROUP_CACHE_TTL_MS = 10 * 60 * 1000;
    const groupMetadataCache = new Map();

    const latest = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(10000) });
    let baileysLogger;
    if (process.env.BAILEYS_LOG_LEVEL) {
        try {
            baileysLogger = require("pino")({ level: process.env.BAILEYS_LOG_LEVEL });
        } catch (error) {
            log.warn("conn", "Could not set up the Baileys logger:", error);
        }
    }

    const sock = makeWASocket({
        ...(baileysLogger ? { logger: baileysLogger } : {}),
        auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, baileysLogger, keyCache) },
        ...(latest.isLatest ? { version: latest.version } : {}),
        userDevicesCache: makeDeviceCache(),
        cachedGroupMetadata: async (jid) => {
            const entry = groupMetadataCache.get(jid);
            if (entry && Date.now() - entry.time < GROUP_CACHE_TTL_MS) {
                return entry.metadata;
            }
            return undefined;
        }
    });

    let offlineTimer = null;
    const stopOfflineBatches = () => {
        if (offlineTimer) {
            clearInterval(offlineTimer);
            offlineTimer = null;
            log.info("conn", "Done asking for queued messages.");
        }
    };
    sock.ws.on("CB:ib,,offline_preview", () => {
        stopOfflineBatches();
        let requests = 0;
        log.info("conn", "Asking WhatsApp for the rest of the queued messages.");
        offlineTimer = setInterval(() => {
            requests++;
            if (requests > 200) {
                stopOfflineBatches();
                return;
            }
            sock.sendNode({ tag: "ib", attrs: {}, content: [{ tag: "offline_batch", attrs: { count: "100" } }] }).catch(() => { });
        }, 5000);
    });
    sock.ws.on("CB:ib,,offline", stopOfflineBatches);
    sock.ev.on("connection.update", ({ connection }) => {
        if (connection === "close") {
            stopOfflineBatches();
        }
    });

    const fetchGroupMetadata = sock.groupMetadata.bind(sock);
    const groupMetadataLookups = new Map();
    sock.groupMetadata = async (jid) => {
        const entry = groupMetadataCache.get(jid);
        if (entry && Date.now() - entry.time < GROUP_CACHE_TTL_MS) {
            return entry.metadata;
        }
        let lookup = groupMetadataLookups.get(jid);
        if (!lookup) {
            lookup = fetchGroupMetadata(jid).then(metadata => {
                if (groupMetadataLookups.get(jid) === lookup) {
                    groupMetadataCache.set(jid, { metadata, time: Date.now() });
                }
                return metadata;
            }).finally(() => {
                if (groupMetadataLookups.get(jid) === lookup) {
                    groupMetadataLookups.delete(jid);
                }
            });
            groupMetadataLookups.set(jid, lookup);
        }
        return lookup;
    };

    // Drop a group from the cache whenever it changes.
    sock.ev.on("groups.update", (updates) => {
        for (const update of updates) {
            groupMetadataCache.delete(update.id);
            groupMetadataLookups.delete(update.id);
        }
    });
    sock.ev.on("group-participants.update", ({ id }) => {
        groupMetadataCache.delete(id);
        groupMetadataLookups.delete(id);
    });

    // log what the bot sends back, so the console shows each reply under its command.
    // this has to run before antiban.init so the line shows up when the message really goes out.
    logging.watchReplies(sock);
    logging.watchAdmins(sock, adminlog.record);

    const sendPlain = sock.sendMessage.bind(sock);
    sock.sendMessage = (jid, content, ...rest) => {
        if (String(jid).endsWith("@g.us") && getGroupSetting(jid, "drunkmode")) {
            const drunkContent = { ...content };
            if (typeof drunkContent.text === "string") {
                drunkContent.text = drunkify(drunkContent.text);
            }
            if (typeof drunkContent.caption === "string") {
                drunkContent.caption = drunkify(drunkContent.caption);
            }
            content = drunkContent;
        }
        return sendPlain(jid, content, ...rest);
    };

    // Both only do anything when their env flag is set.
    antiban.init(sock);
    extras.init(sock);
    customcommands.init(sock);


    // ========================================================
    // Credentials
    // ========================================================

    sock.ev.on(
        "creds.update",
        saveCreds
    );


    // ========================================================
    // Connection
    // ========================================================

    sock.ev.on(
        "connection.update",
        (update) => {

            const {
                connection,
                lastDisconnect,
                qr
            } = update;


            // ----------------------------
            // QR code
            // ----------------------------

            if (qr) {

                log.info("conn",
                    "\nScan this QR code with WhatsApp:\n"
                );

                qrcode.generate(
                    qr,
                    {
                        small: true
                    }
                );
            }


            // ----------------------------
            // Connection closed
            // ----------------------------

            if (connection === "close") {

                const statusCode =
                    lastDisconnect
                        ?.error
                        ?.output
                        ?.statusCode;


                // the health monitor wants to know about every drop
                const closeReason = Object.keys(DisconnectReason).find((name) => DisconnectReason[name] === statusCode);
                antiban.connectionClosed(statusCode, closeReason);

                const shouldReconnect =
                    statusCode !==
                    DisconnectReason.loggedOut;


                log.info("conn",
                    "Connection closed.",
                    lastDisconnect?.error
                );


                if (shouldReconnect) {

                    log.info("conn",
                        "Reconnecting..."
                    );

                    const waitMs = antiban.reconnectDelay(statusCode);

                    if (waitMs > 0) {
                        log.info("conn",
                            `Waiting ${Math.round(waitMs / 1000)} seconds before reconnecting.`
                        );
                    }

                    setTimeout(startSock, waitMs);

                } else {

                    log.info("conn",
                        "Logged out."
                    );

                    log.info("conn",
                        "Delete the auth folder and restart to pair again."
                    );
                }
            }


            // ----------------------------
            // Connected
            // ----------------------------

            else if (connection === "open") {

                antiban.connectionOpened();
                // bring back any word or number games that were running before the restart
                games.restoreGames(sock);
                // checks github for new commits and restarts when there are some, if its turned on
                autoDeploy.start({
                    beforeRestart: async () => {
                        games.saveGames();
                        await closeStore();
                    }
                });

                log.info("conn",
                    "Opened connection!"
                );
            }
        }
    );


    // ========================================================
    // helpers
    // ========================================================

    function normalizeUserJid(jid) {
        if (typeof jid !== "string") {
            return null;
        }

        const [user, server] = jid.split("@");
        if (!user || !server) {
            return null;
        }

        return `${user.split(":")[0]}@${server}`;
    }

    async function isBotAdmin(jid) {
        if (!jid || !jid.endsWith("@g.us")) {
            return false;
        }

        try {
            const groupMetadata = await sock.groupMetadata(jid);
            const botIds = [
                sock.user?.id,
                sock.user?.lid
            ].map(normalizeUserJid).filter(Boolean);

            const botParticipant = groupMetadata.participants.find((participant) => {
                const participantIds = [
                    participant.id,
                    participant.jid,
                    participant.lid,
                    participant.phoneNumber
                ].map(normalizeUserJid).filter(Boolean);

                return participantIds.some(id => botIds.includes(id));
            });

            return (
                botParticipant?.admin === "admin" ||
                botParticipant?.admin === "superadmin" ||
                botParticipant?.isAdmin === true ||
                botParticipant?.isSuperAdmin === true
            );
        } catch (error) {
            log.error("admin", "Failed to check bot admin status:", error);
            return false;
        }
    }

    function hasNodeTag(node, tag) {
        if (!node || typeof node !== "object") {
            return false;
        }

        if (node.tag === tag) {
            return true;
        }

        return Array.isArray(node.content) &&
            node.content.some(child => hasNodeTag(child, tag));
    }

    async function isBotInGroup(groupJid) {
        const participatingGroups = await sock.groupFetchAllParticipating();
        return Boolean(participatingGroups[groupJid]);
    }

    const communityHelperSessions = new Map();

    async function getCommunityGroups(groupJid) {
        const metadata = await sock.groupMetadata(groupJid);
        if (!metadata.isCommunity && !metadata.linkedParent) {
            throw new Error("The supplied chat is not a community or linked group.");
        }

        const result = await sock.communityFetchLinkedGroups(groupJid);
        return {
            communityJid: result.communityJid,
            linkedGroups: result.linkedGroups.filter(group => group.id)
        };
    }

    async function sendCommunityHelper(userJid, groupJid) {
        const {
            communityJid,
            linkedGroups
        } = await getCommunityGroups(groupJid);
        const participatingGroups = await sock.groupFetchAllParticipating();
        const participatingIds = new Set(Object.keys(participatingGroups));

        communityHelperSessions.set(userJid, {
            communityJid,
            groups: linkedGroups
        });

        const groupList = linkedGroups.length
            ? linkedGroups
                .map((group, index) => {
                    const status = participatingIds.has(group.id)
                        ? "joined"
                        : "not joined";
                    return `${index + 1}. ${group.subject || "(unnamed group)"} - ${status}`;
                })
                .join("\n")
            : "No linked groups found.";

        await sock.sendMessage(userJid, {
            text: [
                "Community group helper",
                `Community: ${communityJid}`,
                "",
                groupList,
                "",
                "Controls:",
                "!commhelper list",
                "!commhelper join <number>",
                "!commhelper leave <number>",
                "!commhelper exit",
                "",
                "Join uses the community link for the selected subgroup."
            ].join("\n")
        });
    }

    async function handleCommunityHelperCommand(msg, userJid, text) {
        const args = text.trim().split(/\s+/);
        const subcommand = args[1]?.toLowerCase();

        if (subcommand === "exit") {
            if (communityHelperSessions.delete(userJid)) {
                await reply(sock, msg, "Exited community helper mode.");
            } else {
                await reply(sock, msg, "No community helper session is active.");
            }
            return;
        }

        const session = communityHelperSessions.get(userJid);
        if (!session) {
            await reply(
                sock,
                msg,
                "No community helper session is active. Run !special commhelper in a community group first."
            );
            return;
        }

        const communityJid = session.communityJid;

        if (!subcommand || subcommand === "list") {
            await sendCommunityHelper(userJid, communityJid);
            return;
        }

        const {
            linkedGroups
        } = await getCommunityGroups(communityJid);

        if (subcommand === "join") {
            const groupNumber = Number(args[2]);
            const group = Number.isInteger(groupNumber)
                ? linkedGroups[groupNumber - 1]
                : undefined;

            if (!group) {
                await reply(sock, msg, "Usage: !commhelper join <number> (use !commhelper list)");
                return;
            }

            try {
                const result = await sock.query({
                    tag: "iq",
                    attrs: {
                        type: "set",
                        xmlns: "w:g2",
                        to: communityJid
                    },
                    content: [{
                        tag: "join_linked_group",
                        attrs: {
                            jid: group.id
                        }
                    }]
                });

                if (!result) {
                    await reply(
                        sock,
                        msg,
                        `Joining ${group.subject || group.id} timed out and could not be confirmed.`
                    );
                    return;
                }

                if (hasNodeTag(result, "membership_approval_request")) {
                    await reply(
                        sock,
                        msg,
                        `Join request sent for ${group.subject || group.id}; community approval is required.`
                    );
                    return;
                }

                let joined = false;
                for (let attempt = 0; attempt < 3; attempt += 1) {
                    joined = await isBotInGroup(group.id);
                    if (joined) {
                        break;
                    }
                    await sleep(2000);
                }

                await reply(
                    sock,
                    msg,
                    joined
                        ? `Joined ${group.subject || group.id}.`
                        : `WhatsApp accepted the join request, but membership in ${group.subject || group.id} could not be confirmed.`
                );
            } catch (error) {
                log.error("group", "Error joining community group:", error);
                await reply(sock, msg, "Failed to join that community group.");
            }
            return;
        }

        if (subcommand === "leave") {
            const groupNumber = Number(args[2]);
            const group = Number.isInteger(groupNumber)
                ? linkedGroups[groupNumber - 1]
                : undefined;

            if (!group) {
                await reply(sock, msg, "Usage: !commhelper leave <number> (use !commhelper list)");
                return;
            }

            try {
                await sock.groupLeave(group.id);
                await reply(sock, msg, `Left ${group.subject || group.id}.`);
            } catch (error) {
                log.error("group", "Error leaving community group:", error);
                await reply(sock, msg, "Failed to leave that community group.");
            }
            return;
        }

        await reply(
            sock,
            msg,
            "Usage: !commhelper list | !commhelper join <number> | !commhelper leave <number> | !commhelper exit"
        );
    }

    // ========================================================
    // Welcome message
    // ========================================================

    sock.ev.on(
        "group-participants.update",
        async (update) => {

            const {
                id: groupId,
                participants,
                action
            } = update;

            if (action === "remove") {
                customcommands.membersChanged(sock, groupId, "leave", participants);
            }

            if (action !== "add") {
                return;
            }

            if (!isGroupEnabled(groupId)) {
                return;
            }

            customcommands.sawJoin(groupId, participants);

            const newcomers = [];
            const blacklisted = [];
            for (const entry of participants) {
                const ids = typeof entry === "string" ? [entry] : [entry?.id, entry?.phoneNumber, entry?.lid];
                (extras.isBlacklisted(groupId, ids) ? blacklisted : newcomers).push(entry);
            }

            if (blacklisted.length) {
                try {
                    if (await isBotAdmin(groupId)) {
                        await sock.groupParticipantsUpdate(
                            groupId,
                            blacklisted.map(entry => typeof entry === "string" ? entry : entry.id),
                            "remove"
                        );
                        log.info("group", "Removed a blacklisted member from " + logging.describeGroup(groupId));
                    } else {
                        log.info("group", "A blacklisted member joined " + logging.describeGroup(groupId) + " but the bot is not admin there");
                    }
                } catch (error) {
                    log.error("group", "Could not remove a blacklisted member:", error);
                }
            }

            if (!newcomers.length) {
                return;
            }

            customcommands.membersChanged(sock, groupId, "join", newcomers);

            const welcomeMsgEnabled =
                getGroupSetting(
                    groupId,
                    "welcomeMsgEnabled"
                );

            if (!welcomeMsgEnabled || lockdown.active()) {
                return;
            }

            const welcomeMsgTemplate =
                getGroupSetting(
                    groupId,
                    "welcomeMsg"
                );
            // If the welcome message is not a string, default to a standard message.
            const welcomeMsg = typeof welcomeMsgTemplate === "string" ? welcomeMsgTemplate : "Welcome to the group, [user]!";

            await sendWelcomeMessage(sock, groupId, newcomers, welcomeMsg);
        }
    );

    // ========================================================
    // Messages
    // ========================================================

    const seenEdits = new Set();

    async function moderateEdit(rawKey, editedMessage, pushName) {
        try {
            const chatId = rawKey?.remoteJid;
            const text = writtenIn(editedMessage);
            if (!chatId || !text || !rawKey.id) {
                return;
            }
            const part = id => String(id || "").split("@")[0].split(":")[0];
            const mine = [sock.user?.id, sock.user?.lid].filter(Boolean).map(part);
            if (mine.includes(part(rawKey.participant)) || (!chatId.endsWith("@g.us") && mine.includes(part(chatId)))) {
                return;
            }
            const key = { ...rawKey, fromMe: false };
            const marker = `${chatId}|${key.id}|${text}`;
            if (seenEdits.has(marker)) {
                return;
            }
            seenEdits.add(marker);
            deletelog.recordEdit(chatId, key.id, text, pushName);
            if (seenEdits.size > 200) {
                seenEdits.delete(seenEdits.values().next().value);
            }
            if (logging.showChat() || /^\s*t?!/.test(text)) {
                const shown = `(edited) ${text}`;
                const editedMsg = { key, pushName, message: editedMessage };
                if (logging.betterLoggingEnabled()) {
                    console.log(logging.formatMessage({ msg: editedMsg, text: shown, edited: true }));
                } else {
                    console.log(`[${chatId}] [${key.participant || chatId}] ${shown}`);
                }
            }
            if (!chatId.endsWith("@g.us")) {
                return;
            }
            const nosaySetting = getGroupSetting(chatId, "antibadwordnosay");
            const slur = hasSlur(text);
            if (!isGroupEnabled(chatId) || (!slur && isKnownCommand(text)) || (!getGroupSetting(chatId, "antibadword") && !nosaySetting)) {
                return;
            }
            const noSay = slur || nosaySetting;
            const result = slur ? { toxic: true, score: 1 } : await isToxic(text, badwordThreshold(chatId), { scaleShort: true });
            if (!result.toxic) {
                return;
            }
            log.info("mod", `Detected toxic edit (${result.score})`);
            const botIsAdmin = await isBotAdmin(chatId);
            const original = { remoteJid: chatId, id: key.id, fromMe: false, participant: key.participant };
            if (!noSay) {
                const mode = getGroupSetting(chatId, "badwordlog");
                const score = mode === "silent" ? "" : `\nToxicity score: ${result.score}`;
                await sock.sendMessage(chatId, { text: `${botIsAdmin ? "This edited message was deleted. " : ""}Please be nice.${score}` }, { quoted: { key: original, message: editedMessage } });
            }
            if (botIsAdmin) {
                await sock.sendMessage(chatId, { delete: original });
                if (extras.extraCommandsEnabled() && key.participant) {
                    try {
                        await extras.curseDeleted(sock, { key: original, message: editedMessage }, { chatId, senderJid: key.participant });
                    } catch (error) {
                        log.error("mod", "Could not give the curse warning:", error);
                    }
                }
            }
        } catch (error) {
            log.error("mod", "Could not check an edited message:", error);
        }
    }

    sock.ev.on("messages.update", updates => {
        for (const { key, update } of updates || []) {
            if (deletelog.isRevokeUpdate(update) && key?.id && key.remoteJid && !key.fromMe) {
                deletelog.recordDelete(key.remoteJid, key.id, key.participant || key.participantAlt, null);
            }
            const m = update?.message;
            const edited = m?.editedMessage?.message || m?.protocolMessage?.editedMessage;
            if (edited) {
                moderateEdit(key, edited);
            }
        }
    });

    sock.ev.on(
        "messages.upsert",
        async ({ messages }) => {

            for (const msg of messages) {

                if (!msg.message) {
                    continue;
                }

                if (msg.key.remoteJid === "status@broadcast") {
                    continue;
                }

                editdecrypt.remember(msg);

                if (msg.message.secretEncryptedMessage && !msg.key.fromMe) {
                    const opened = editdecrypt.decryptEdit(msg);
                    if (opened.plain) {
                        const content = editdecrypt.editedContent(opened.plain);
                        if (content) {
                            moderateEdit({ remoteJid: msg.key.remoteJid, id: opened.target.id, participant: opened.target.participant || msg.key.participant, participantAlt: msg.key.participantAlt }, content, msg.pushName);
                        }
                    } else {
                        log.info("edit", `could not open an encrypted edit: ${opened.error} ${(opened.senders || []).join(" ")}`);
                    }
                    continue;
                }

                if (msg.key.fromMe) {
                    continue;
                }

                let inner = msg.message;
                for (let i = 0; i < 4; i++) {
                    const next = inner.editedMessage?.message || inner.ephemeralMessage?.message || inner.viewOnceMessage?.message || inner.documentWithCaptionMessage?.message;
                    if (!next) {
                        break;
                    }
                    inner = next;
                }
                const editProtocol = inner.protocolMessage;
                if (editProtocol && !editProtocol.editedMessage && Number(editProtocol.type) === 0 && editProtocol.key?.id) {
                    deletelog.recordDelete(msg.key.remoteJid, editProtocol.key.id, msg.key.participant || msg.key.participantAlt, msg.pushName);
                    continue;
                }
                if (editProtocol?.editedMessage && editProtocol.key?.id) {
                    moderateEdit({ ...editProtocol.key, remoteJid: editProtocol.key.remoteJid || msg.key.remoteJid, participant: editProtocol.key.participant || msg.key.participant, participantAlt: editProtocol.key.participantAlt || msg.key.participantAlt, fromMe: false }, editProtocol.editedMessage, msg.pushName);
                    continue;
                }

                // Old messages replayed after a reconnect.
                if (antiban.isStale(msg)) {
                    continue;
                }
                if (!msg.fromAi) {
                    rememberKey(msg.key.remoteJid, msg.key);
                }


                try {

                    // ====================================================
                    // Message text
                    // ====================================================

                    // An image sent with !sticker as its caption counts as a command too.
                    const receivedText =
                        getText(msg.message) ??
                        (extras.extraCommandsEnabled() ? extras.captionText(msg.message) : null);


                    // pictures, stickers and videos mostly have no text, so the text check below would skip them.
            // they get their own check here and follow the same antibadword and antibadwordnosay settings
            const mediaChatId = msg.key.remoteJid;
            if (
                mediaChatId.endsWith("@g.us") &&
                mediamod.enabled() &&
                (getGroupSetting(mediaChatId, "antibadword") ||
                    getGroupSetting(mediaChatId, "antibadwordnosay")) &&
                isGroupEnabled(mediaChatId)
            ) {
                let verdict = null;
                try {
                    verdict = await mediamod.checkMessage(sock, msg, 0.9);
                } catch (error) {
                    // fail open, if the picture api is down the bot should keep working
                    log.error("mod", "Picture moderation error:", error);
                }

                if (verdict && verdict.bad) {
                    log.info("mod",
                        "Detected bad " + verdict.kind + " in " + logging.describeGroup(mediaChatId) + " (" + verdict.reason + ", " + verdict.score + ")"
                    );

                    const botIsAdmin = await isBotAdmin(mediaChatId);

                    // nosay deletes quietly, everything else says why
                    if (verdict.reason !== "slur" && !getGroupSetting(mediaChatId, "antibadwordnosay")) {
                        const mode = getGroupSetting(mediaChatId, "badwordlog");
                        let note = (botIsAdmin ? "This " + verdict.kind + " was deleted. " : "") + "Please be nice.";
                        if (getGroupSetting(mediaChatId, "antibadwordreport")) {
                            note += " (If you think it was a mistake please contact the group admin.)";
                        }
                        if (mode !== "silent") {
                            const why = verdict.reason === "explicit" ? "explicit picture" : "toxic text in the picture";
                            note += "\nReason: " + why + "\nScore: " + verdict.score;
                        }
                        await reply(sock, msg, note);
                    }

                    if (botIsAdmin) {
                        await sock.sendMessage(mediaChatId, {
                            delete: msg.key
                        });

                        // same as the text check, a deleted picture counts toward a warning
                        if (extras.extraCommandsEnabled()) {
                            try {
                                await extras.curseDeleted(sock, msg, {
                                    chatId: mediaChatId,
                                    senderJid: msg.key.participant || msg.key.participantAlt || mediaChatId
                                });
                            } catch (error) {
                                log.error("mod", "Could not give the curse warning:", error);
                            }
                        }
                    }
                    continue;
                }
            }

            if (
                !receivedText &&
                msg.key.remoteJid.endsWith("@g.us") &&
                isGroupEnabled(msg.key.remoteJid) &&
                extras.isUserMuted(msg.key.remoteJid, [msg.key.participant, msg.key.participantAlt, msg.key.remoteJidAlt]) &&
                ![msg.key.participant, msg.key.participantAlt, msg.key.remoteJidAlt, msg.key.remoteJid].some(id => isTrusted(id)) &&
                !(await isGroupAdmin(sock, msg)) &&
                await isBotAdmin(msg.key.remoteJid)
            ) {
                extras.deleteShushed(sock, msg);
            }

            logging.rememberName(msg);
            const mediaTag = logging.mediaLabel(msg.message);
            customcommands.sawMessage(sock, msg, Boolean(receivedText || mediaTag), ids => extras.isBanned(msg.key.remoteJid, ids) || extras.isForceBanned(ids));

            if (msg.key.remoteJid.endsWith("@g.us")) {
                deletelog.remember(msg, [mediaTag, receivedText].filter(Boolean).join(" "));
            }

            const slurChatId = msg.key.remoteJid;
            if (
                slurChatId.endsWith("@g.us") &&
                (getGroupSetting(slurChatId, "antibadword") || getGroupSetting(slurChatId, "antibadwordnosay")) &&
                isGroupEnabled(slurChatId) &&
                hasSlur(writtenIn(msg.message))
            ) {
                const botIsAdmin = await isBotAdmin(slurChatId);
                log.info("mod", `Slur: ${botIsAdmin ? "deleted" : "not deleted (bot is not an admin)"} a message from ${msg.pushName || msg.key.participant}`);
                if (botIsAdmin) {
                    await sock.sendMessage(slurChatId, { delete: msg.key });
                    if (extras.extraCommandsEnabled()) {
                        try {
                            await extras.curseDeleted(sock, msg, { chatId: slurChatId, senderJid: msg.key.participant || msg.key.participantAlt || slurChatId });
                        } catch (error) {
                            log.error("mod", "Could not give the curse warning:", error);
                        }
                    }
                }
                continue;
            }

            const caption = getText(msg.message) ? "" : writtenIn(msg.message);
            if (
                slurChatId.endsWith("@g.us") &&
                (getGroupSetting(slurChatId, "antibadword") || getGroupSetting(slurChatId, "antibadwordnosay")) &&
                isGroupEnabled(slurChatId) &&
                !isKnownCommand(caption) &&
                hasPorn(caption)
            ) {
                const botIsAdmin = await isBotAdmin(slurChatId);
                log.info("mod", `Porn word in a caption or poll: ${botIsAdmin ? "deleted" : "not deleted (bot is not an admin)"} a message from ${msg.pushName || msg.key.participant}`);
                if (!getGroupSetting(slurChatId, "antibadwordnosay")) {
                    let note = (botIsAdmin ? "This message was deleted. " : "") + "Please be nice.";
                    if (getGroupSetting(slurChatId, "antibadwordreport")) {
                        note += " (If you think it was a mistake please contact the group admin.)";
                    }
                    if (getGroupSetting(slurChatId, "badwordlog") !== "silent") {
                        note += "\nToxicity score: 1";
                    }
                    await reply(sock, msg, note);
                }
                if (botIsAdmin) {
                    await sock.sendMessage(slurChatId, { delete: msg.key });
                    if (extras.extraCommandsEnabled()) {
                        try {
                            await extras.curseDeleted(sock, msg, { chatId: slurChatId, senderJid: msg.key.participant || msg.key.participantAlt || slurChatId });
                        } catch (error) {
                            log.error("mod", "Could not give the curse warning:", error);
                        }
                    }
                }
                continue;
            }

            if (!receivedText) {
                const mediaGroup = msg.key.remoteJid;
                if (
                    mediaGroup.endsWith("@g.us") &&
                    (getGroupSetting(mediaGroup, "antispam") || getGroupSetting(mediaGroup, "raidmode")) &&
                    isGroupEnabled(mediaGroup)
                ) {
                    const mediaStaff = [msg.key.participant, msg.key.participantAlt, msg.key.remoteJidAlt, mediaGroup].some(id => isTrusted(id)) || await isGroupAdmin(sock, msg);
                    if (!mediaStaff && await extras.spamCheck(sock, msg, { chatId: mediaGroup, senderJid: msg.key.participant || msg.key.participantAlt || mediaGroup, trusted: false, groupAdmin: false })) {
                        continue;
                    }
                }
                if (mediaTag && logging.showChat()) {
                    console.log(
                        logging.betterLoggingEnabled()
                            ? logging.formatMessage({ msg, text: mediaTag })
                            : `[${msg.key.remoteJid}] [${msg.key.participant || msg.key.remoteJid}] ${mediaTag}`
                    );
                }
                continue;
            }

                    if (devMode && receivedText.startsWith("!")) {
                        continue;
                    }

                    const text = lowerCommandWord(
                        devMode && receivedText.startsWith("t!")
                            ? `!${receivedText.slice(2)}`
                            : receivedText
                    );


                    // ====================================================
                    // Sender
                    // ====================================================

                    const senderPN =
                        msg.key.participant;

                    const senderLID =
                        msg.key.participantAlt;

                    const senderRemoteAlt =
                        msg.key.remoteJidAlt;


                    // ====================================================
                    // Chat
                    // ====================================================

                    const chatId =
                        msg.key.remoteJid;

                    const senderJid =
                        senderPN ||
                        senderLID ||
                        chatId;

                    // In direct messages WhatsApp does not set participant,
                    // so the sender is identified by remoteJid instead.
                    const trusted = !msg.notTrusted && (
                        isTrusted(senderPN) ||
                        isTrusted(senderLID) ||
                        isTrusted(senderRemoteAlt) ||
                        isTrusted(chatId)
                    );

                    const isGroup =
                        chatId?.endsWith("@g.us");

                    if (isGroup) {
                        learnCommunity(sock, chatId);
                    }


                    // ====================================================
                    // Group admin
                    // ====================================================

                    const groupAdmin =
                        isGroup && !msg.notAdmin
                            ? await isGroupAdmin(
                                sock,
                                msg
                            )
                            : false;


                    // ====================================================
                    // Logging
                    // ====================================================

                    const shouldLog = logging.showChat() || /^\s*t?!/.test(receivedText);
                    if (shouldLog && logging.betterLoggingEnabled()) {

                        console.log(
                            logging.formatMessage({ msg, text: mediaTag ? mediaTag + " " + text : text })
                        );

                    } else if (shouldLog) {

                        console.log(
                            `[${chatId}] ` +
                            `[${senderPN || senderLID}] ` +
                            `${mediaTag ? mediaTag + " " : ""}${text}`
                        );
                    }


                    // ====================================================
                    // Disabled group check
                    //
                    // Trusted users bypass this.
                    // ====================================================

                    // groups and dms both need to be switched on, trusted people dunt neeeds dis
                    const chatEnabled = isGroup
                        ? isGroupEnabled(chatId)
                        // dms can show up as a phone number or a lid, so we check every id we know for them
                        : [chatId, senderPN, senderLID, senderRemoteAlt].some(id => isGroupEnabled(id));

                    if (!chatEnabled && !trusted) {
                        continue;
                    }

                    // banned people can't play or run commands, but moderation still applies
                    // to them. trusted users can't be banned.
                    // force banned numbers are banned everywhere, even in dms
                    const banned = !trusted && ((isGroup && extras.isBanned(chatId, [senderPN, senderLID, senderRemoteAlt])) || extras.isForceBanned([senderPN, senderLID, senderRemoteAlt]));

                    if (isGroup && !trusted && !groupAdmin && extras.isUserMuted(chatId, [senderPN, senderLID, senderRemoteAlt])) {
                        if (await isBotAdmin(chatId)) {
                            extras.deleteShushed(sock, msg);
                        }
                        continue;
                    }

                    // ====================================================
                    // Anti-badword (ignores commands)
                    // ====================================================

                    if (
                        isGroup &&
                        !msg.fromScript &&
                        !isKnownCommand(text) &&
                        (getGroupSetting(chatId, "antibadword") ||
                            getGroupSetting(chatId, "antibadwordnosay"))
                    ) {
                        // the nosay version deletes the message and never says a word in the chat
                        const noSay = getGroupSetting(chatId, "antibadwordnosay");

                        const currentBadwordlog = getGroupSetting(chatId, "badwordlog");

                        if (
                            !noSay &&
                            (currentBadwordlog === undefined ||
                            !["silent", "info", "debug"].includes(currentBadwordlog))
                        ) {
                            setGroupSetting(chatId, "badwordlog", "info");
                            await reply(
                                sock,
                                msg,
                                "Moderation defaulted to info because the group warning setting was missing or invalid."
                            );
                        }

                        try {

                            const result =
                                await isToxic(text, badwordThreshold(chatId), { scaleShort: true });


                            if (result.toxic) {

                                log.info("mod",
                                    `Detected toxic message ` +
                                    `(${result.score})`
                                );

                                const botIsAdmin = await isBotAdmin(chatId);
                                const badwordreportEnabled = getGroupSetting(chatId, "antibadwordreport");
                                // debug logging, and nosay skips all of the replies below
                                if (noSay) {
                                    // stay quiet, the message just gets deleted
                                } else if (
                                    getGroupSetting(
                                        chatId,
                                        "badwordlog"
                                    ) === "debug"
                                ) {
                                    await reply(
                                    sock,
                                    msg,
                                    `${botIsAdmin ? "This message was deleted.": "" } Please be nice. ${badwordreportEnabled ? "(If you think it was a mistake please contact the group admin.)" : ""}
Debug:
${Object.entries(result.scores)
    .sort(([, a], [, b]) => b - a)
    .map(([name, score]) => `${name}: ${score}`)
    .join("\n")}`
                                );
                                } else if (
                                    getGroupSetting(
                                        chatId,
                                        "badwordlog"
                                    ) === "info"
                                ) {
                                    await reply(
                                    sock,
                                    msg,
                                    `${botIsAdmin ? "This message was deleted.": "" } Please be nice. ${badwordreportEnabled ? "(If you think it was a mistake please contact the group admin.)" : ""}
Toxicity score: ${result.score}`
                                );
                                } else if (
                                    getGroupSetting(
                                        chatId,
                                        "badwordlog"
                                    ) === "silent"
                                ) {
                                    await reply(
                                    sock,
                                    msg,
                                    `${botIsAdmin ? "This message was deleted.": "" } Please be nice. ${badwordreportEnabled ? "(If you think it was a mistake please contact the group admin.)" : ""}`
                                );
                                } else {
                                    log.error("mod",
                                        `Unknown badwordlog setting: ${getGroupSetting(chatId,"badwordlog")}`
                                    );
                                    await reply(
                                        sock,
                                        msg,
                                        `Something went horribly wrong with the moderation settings. Please contact the group admin.`
                                    )
                                }

                                if (botIsAdmin) {
                                    await sock.sendMessage(msg.key.remoteJid, {
                                        delete: msg.key
                                    });

                                    // a deleted message counts toward a warning, but only if the bot actually deleted it
                                    if (extras.extraCommandsEnabled()) {
                                        try {
                                            await extras.curseDeleted(sock, msg, { chatId, senderJid });
                                        } catch (error) {
                                            log.error("mod", "Could not give the curse warning:", error);
                                        }
                                    }
                                }

                                if (logging.betterLoggingEnabled()) {
                                    log.warn("mod",
                                        `${botIsAdmin ? "Deleted" : "Not deleted (bot is not an admin)"} ` +
                                        `(toxicity ${result.score}):`,
                                        logging.summarizeMessage({ msg, text })
                                    );
                                }
                                continue;
                                
                            }

                        } catch (error) {

                            log.error("mod",
                                "Moderation API error:",
                                error
                            );

                            // Fail open:
                            // If the moderation API is down,
                            // don't break the bot.
                        }
                    }

                    if (!banned && (trusted || !lockdown.active()) && await games.handleAnswer(sock, msg, { chatId, senderJid, text })) {
                        continue;
                    }

                    if (!banned && !lockdown.active() && !(isGroup && getGroupSetting(chatId, "trustedonly") && !trusted && !groupAdmin)) {
                        helpmenuegg.listen(sock, msg, { chatId, senderJid, text });
                    }

                    if (!banned && (trusted || !lockdown.active()) && await web.handlePick(sock, msg, { chatId, senderJid, text, isGroup, trusted, groupAdmin, commandPrefix })) {
                        continue;
                    }
                    if (!banned && (trusted || !lockdown.active()) && await ttssearch.handlePick(sock, msg, { chatId, senderJid, text, commandPrefix })) {
                        continue;
                    }
                    // ====================================================
                    // Link blocker
                    //
                    // deletes messages with links when disablelinking (or disablelinkingnosay) is on.
                    // linkblock.js decides what counts as a link
                    // ====================================================

                    if (
                        isGroup &&
                        (getGroupSetting(chatId, "disablelinking") ||
                        getGroupSetting(chatId, "disablelinkingnosay"))
                    ) {
                        const staff = trusted || groupAdmin;
                        // admins and trusted people can post links unless the group turned linkexempt off.
                        // their !mod commands always get through so nobody locks themselves out
                        const allowedToPost = staff && getGroupSetting(chatId, "linkexempt") !== false;
                        const modCommand = staff && /^!mod(\s|$)/.test(text);

                        if (!allowedToPost && !modCommand) {
                            try {
                                const blockedLink = await linkblock.findBlockedLink(text, {
                                    blocklist: getGroupSetting(chatId, "linkblocklist"),
                                    whitelist: getGroupSetting(chatId, "linkwhitelist")
                                });

                                if (blockedLink) {
                                    log.info("mod", `Detected a blocked link (${blockedLink})`);

                                    const botIsAdmin = await isBotAdmin(chatId);

                                    // no admin rights means no deleting, so just leave a note in the log
                                    if (botIsAdmin) {
                                        const gone = await sock.sendMessage(msg.key.remoteJid, {
                                            delete: msg.key
                                        });
                                        if (gone === null) {
                                            continue;
                                        }

                                        const quiet = getGroupSetting(chatId, "disablelinkingnosay");
                                        const handled = !msg.fromScript && await extras.linkPosted(sock, chatId, senderJid, { isStaff: staff, quiet });
                                        if (!handled && !quiet) {
                                            await reply(
                                                sock,
                                                msg,
                                                "That message was deleted because links are not allowed in this group."
                                            );
                                        }
                                    }

                                    if (logging.betterLoggingEnabled()) {
                                        log.warn("mod",
                                            `${botIsAdmin ? "Deleted" : "Not deleted (bot is not an admin)"} ` +
                                            `(link ${blockedLink}):`,
                                            logging.summarizeMessage({ msg, text })
                                        );
                                    }
                                    continue;
                                }
                            } catch (error) {
                                log.error("mod", "Link check error:", error);
                                // fail open: if the check breaks, dont break the bot
                            }
                        }
                    }


                    if (isGroup && !msg.fromScript && await extras.spamCheck(sock, msg, { chatId, senderJid, trusted, groupAdmin })) {
                        continue;
                    }

                    if (isGroup && !msg.fromScript && slowmode.tooFast({ chatId, senderJid, trusted, groupAdmin })) {
                        // no admin rights means no deleting, so the message is just ignored
                        const botIsAdmin = await isBotAdmin(chatId);
                        if (botIsAdmin) {
                            await sock.sendMessage(msg.key.remoteJid, { delete: msg.key });
                        }
                        log.info("mod", `Slowmode: ${botIsAdmin ? "deleted" : "not deleted (bot is not an admin)"} a message from ${msg.pushName || senderJid}`);
                        continue;
                    }

                    // moderation is done, so banned people stop here
                    if (banned) {
                        continue;
                    }

                    // trustedonly: the bot only listens to trusted people and group admins, everyone else gets the silent treatment (L)
                    if (isGroup && getGroupSetting(chatId, "trustedonly") && !trusted && !groupAdmin) {
                        continue;
                    }

                    // keeps the latest messages of each group so !summarise <number> has something to read.
                    // commands are left out since nobody wants those in a summary
                    if (isGroup && !text.startsWith("!")) {
                        chatlog.record(chatId, msg.pushName, text, senderJid);
                    }

                    if (isGroup && (trusted || !lockdown.active()) && aitools.aiControlEnabled() && await aiactions.confirm(sock, msg, { chatId, text })) {
                        continue;
                    }

                    // ====================================================
                    // Commands
                    // ====================================================

                    if (
                        isGroup &&
                        text.trimStart().startsWith("!") &&
                        (getGroupSetting(chatId, "antibadword") || getGroupSetting(chatId, "antibadwordnosay")) &&
                        (hasSlur(writtenIn(msg.message)) ||
                            (READS_THE_REPLY.test(text) && hasSlur(writtenIn(normalizeMessageContent(msg.message)?.extendedTextMessage?.contextInfo?.quotedMessage))))
                    ) {
                        continue;
                    }

                    if (await lockdown.handleCommand(sock, msg, { text, trusted, commandPrefix })) {
                        continue;
                    }

                    if (lockdown.blocked({ text, trusted })) {
                        continue;
                    }

                    if (await customcommands.fire(sock, msg, { chatId, text, isGroup, trusted, groupAdmin, commandPrefix, builtIns: KNOWN_COMMANDS })) {
                        continue;
                    }

                    if (antiban.shouldIgnoreCommand({ text, trusted, senderJid, chatId, animated: /^!sticker(\s|$)/i.test(text) && extras.wantsAnimatedSticker(msg, text) })) {
                        continue;
                    }

                    if (await eggs.before(sock, msg, { chatId, senderJid, text, trusted, groupAdmin, isGroup })) {
                        continue;
                    }

                    if (await antiban.handleCommand(sock, msg, { text, trusted, commandPrefix })) {
                        continue;
                    }

                    if (await games.handleCommand(sock, msg, { chatId, senderJid, text, isGroup, trusted, groupAdmin, commandPrefix })) {
                        continue;
                    }

                    if (await web.handleCommand(sock, msg, { chatId, senderJid, text, isGroup, trusted, groupAdmin, commandPrefix })) {
                        continue;
                    }

                    if (await tools.handleCommand(sock, msg, { chatId, senderJid, text, isGroup, trusted, groupAdmin, commandPrefix })) {
                        continue;
                    }

                    if (await slowmode.handleCommand(sock, msg, { chatId, senderJid, text, isGroup, trusted, groupAdmin, commandPrefix })) {
                        continue;
                    }

                    if (await deletelog.handleCommand(sock, msg, { chatId, text, isGroup, trusted, groupAdmin, commandPrefix })) {
                        continue;
                    }

                    if (await adminlog.handleCommand(sock, msg, { chatId, text, isGroup, trusted, groupAdmin, commandPrefix })) {
                        continue;
                    }

                    if (await func.handleCommand(sock, msg, { text })) {
                        continue;
                    }

                    if (await customcommands.handleCommand(sock, msg, { chatId, text, isGroup, trusted, groupAdmin, commandPrefix, builtIns: KNOWN_COMMANDS, getCommunityGroups })) {
                        continue;
                    }

                    if (await extras.handleCommand(sock, msg, { chatId, senderJid, text, isGroup, trusted, groupAdmin, commandPrefix })) {
                        continue;
                    }

                    // ----------------------------------------------------
                    // !summarise
                    // ----------------------------------------------------
                    
                    if (
                        text.startsWith("!summarise")
                    ) {

                        // "!summarise 50" with just a number summarises that many of the latest messages in the group
                        const countMatch = text.match(/^!summarise\s+(\d+)$/);
                        if (countMatch) {
                            if (!isGroup) {
                                await reply(sock, msg, "This command can only be used in a group.");
                                continue;
                            }

                            const wanted = Math.min(Number(countMatch[1]), chatlog.MAX_KEPT);
                            if (wanted < 1) {
                                await reply(sock, msg, `Please give a number between 1 and ${chatlog.MAX_KEPT}.`);
                                continue;
                            }

                            const { count, text: recentText } = chatlog.recent(chatId, wanted);
                            if (!count) {
                                await reply(sock, msg, "I haven't saved any messages in this group yet. I can only summarise messages that were sent while I was running.");
                                continue;
                            }

                            try {
                                // the summarizer only sees plain text, so say what kind of text it is
                                const summary = await aitools.summarizeText(`This is a group chat conversation, oldest message first. Each line is the sender's name and then their message.\n\n${recentText}`);
                                await reply(sock, msg, `Summary of the last ${count} ${count === 1 ? "message" : "messages"}:\n\n${summary}`);
                            } catch (error) {
                                log.error("ai", "Error summarizing the group messages:", error);
                                await reply(sock, msg, "Something went wrong while summarising the messages. Please try again later.");
                            }
                            continue;
                        }

                        // First, check if the message is a reply to another message, if it is, we will summarize the replied message instead of the command message itself.
                        let textToSummarize = text.slice("!summarise".length).trim();

                        if (msg.message.extendedTextMessage?.contextInfo?.quotedMessage) {
                            const quotedMessage = msg.message.extendedTextMessage.contextInfo.quotedMessage;
                            textToSummarize = getText(quotedMessage);
                        }

                        if (!textToSummarize) {
                            await reply(
                                sock,
                                msg,
                                "Usage: !summarise <text>, reply to a message with !summarise, or use !summarise <number> to summarise the last messages in this group."
                            );
                            continue;
                        }

                        try {
                            const summary = await aitools.summarizeText(textToSummarize);
                            await reply(
                                sock,
                                msg,
                                summary
                            );
                        } catch (error) {
                            log.error("ai", "Error summarizing text:", error);
                            await reply(
                                sock,
                                msg,
                                "Something went wrong while summarizing the text. Please try again later."
                            );
                        }
                    }

                    // ----------------------------------------------------
                    // !ai
                    // ----------------------------------------------------
                    if (text === "!ai" || text.startsWith("!ai ")) {
                        // this chat turned the ai off with !mod aienabled
                        if (!getGroupSetting(chatId, "toggleai")) {
                            await reply(sock, msg, "The AI commands are switched off in this chat.");
                            continue;
                        }

                        try {
                            const firstWord = text.slice("!ai".length).trim().split(/\s+/)[0].toLowerCase();
                            // pictures have their own handler since the answer is an image, not text
                            if (firstWord === "imagine") {
                                await aitools.handleImagine(sock, msg, {
                                    chatId,
                                    trusted,
                                    argument: text.slice("!ai".length).trim().slice("imagine".length)
                                });
                                continue;
                            }
                            // describing a picture needs the whole message to find the picture, so like imagine it answers by itself
                            if (firstWord === "describeimage") {
                                await aitools.handleDescribeImage(sock, msg, {
                                    chatId,
                                    argument: text.slice("!ai".length).trim().slice("describeimage".length)
                                });
                                continue;
                            }
                            if (firstWord === "gencode") {
                                await web.withTyping(aitools.handleGencode)(sock, msg, {
                                    chatId,
                                    argument: text.slice("!ai".length).trim().slice("gencode".length)
                                });
                                continue;
                            }
                            if (firstWord === "witt") {
                                await aitools.handleWitt(sock, msg, { chatId });
                                continue;
                            }
                            if (/^!ai\s+model$/i.test(text.trim())) {
                                await aitools.handleModels(sock, msg, { chatId, senderJid });
                                continue;
                            }
                            const ownPicture = (await mediamod.getPicture(sock, msg, true))?.buffer;
                            const isChat = (firstWord || ownPicture) && firstWord !== "setpersonality" && firstWord !== "forget";
                            const voiceFlag = isChat ? aitools.takeVoiceFlag(text.slice("!ai".length)) : null;
                            const aiPrompt = voiceFlag ? voiceFlag.prompt : text.slice("!ai".length);
                            if (voiceFlag?.problem) {
                                await reply(sock, msg, voiceFlag.problem);
                                continue;
                            }
                            if (voiceFlag?.empty && !ownPicture) {
                                await reply(sock, msg, "Tell me what to say, like !ai how are you -voice es");
                                continue;
                            }
                            const refused = isChat && isGroup && aitools.aiCanControl(msg) ? aiactions.refusal(aiPrompt, { trusted, groupAdmin }) : null;
                            if (refused) {
                                await reply(sock, msg, refused);
                                continue;
                            }
                            // show "typing..." while the model thinks. whatsapp drops it after a few seconds
                            // so we keep poking it until the answer is ready.
                            const sendPresence = (state) => Promise.resolve().then(() => sock.sendPresenceUpdate(state, msg.key.remoteJid)).catch(() => {});
                            let typingTimer = null;
                            const typingState = voiceFlag ? "recording" : "composing";
                            if (isChat) {
                                sendPresence(typingState);
                                typingTimer = setInterval(() => sendPresence(typingState), 8000);
                            }
                            let answer;
                            const idDigits = id => String(id || "").split("@")[0].split(":")[0];
                            const aiRecent = isGroup ? chatlog.recent(chatId, 15, { withIds: true, withinMs: 10 * 60 * 1000 }) : null;
                            const aiRecentLong = isGroup ? chatlog.recent(chatId, 40, { withIds: true, withinMs: 30 * 60 * 1000 }) : null;
                            try {
                                // tell the ai who is asking and, in groups, what the others just said
                                const quoted = msg.message?.extendedTextMessage?.contextInfo;
                                const botDigits = [sock.user?.id, sock.user?.lid].filter(Boolean).map(idDigits);
                                const repliedText = quoted?.quotedMessage
                                    ? (getText(quoted.quotedMessage) || quoted.quotedMessage.imageMessage?.caption || quoted.quotedMessage.videoMessage?.caption || logging.mediaLabel(quoted.quotedMessage) || "[a message]")
                                    : "";
                                const aiContext = isChat ? {
                                    name: isGroup && senderJid ? `${msg.pushName || "Someone"} (@${idDigits(senderJid)})` : (msg.pushName || "Someone"),
                                    speaker: isGroup ? (msg.pushName || "Someone") : "",
                                    recentText: aiRecent ? aiRecent.text : "",
                                    recentTextLong: aiRecentLong ? aiRecentLong.text : "",
                                    replied: repliedText ? {
                                        who: botDigits.includes(idDigits(quoted.participant)) ? "you (the bot)" : `@${idDigits(quoted.participant)}`,
                                        text: String(repliedText).slice(0, 500)
                                    } : null,
                                    who: { trusted, groupAdmin },
                                    catalog: isGroup && aitools.aiCanControl(msg) ? aiactions.catalog({ trusted, groupAdmin, customCommands: customcommands.onEverywhere() }) : "",
                                    tool: isGroup && aitools.aiCanControl(msg) ? aiactions.toolFor({ trusted, groupAdmin }) : null
                                } : undefined;
                                answer = await aitools.handleAi(chatId, aiPrompt, aiContext, ownPicture);
                            } finally {
                                if (typingTimer) {
                                    clearInterval(typingTimer);
                                    sendPresence("paused");
                                }
                            }
                            const planned = aiactions.split(answer);
                            if (!planned.commands.length) {
                                const bare = aiactions.bareCommand(planned.text, aiPrompt);
                                if (bare) {
                                    planned.commands.push(bare.command);
                                    planned.text = bare.text;
                                }
                            }
                            answer = planned.text;
                            const aiCommands = isGroup && aitools.aiCanControl(msg) ? planned.commands.filter(command => aiactions.mayRun(aiPrompt, command)) : [];
                            const runAiCommands = () => (aiCommands.length
                                ? aiactions.plan(sock, msg, aiCommands, { trusted, groupAdmin, prefix: commandPrefix, known: aiRecentLong ? aiRecentLong.ids : [] })
                                : null);
                            if (!answer) {
                                if (aiCommands.length) {
                                    await runAiCommands();
                                } else if (planned.commands.length) {
                                    await reply(sock, msg, "I didn't run any command for that, so nothing happened. Try typing it yourself.");
                                } else {
                                    await reply(sock, msg, "The model gave me an empty answer. Try again.");
                                }
                                continue;
                            }
                            if (voiceFlag) {
                                try {
                                    const audio = await aitools.voiceNote(answer, voiceFlag.accent, "ai", { local: voiceFlag.local });
                                    if (audio) {
                                        await sock.sendMessage(msg.key.remoteJid, { audio, mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: msg });
                                        await runAiCommands();
                                        continue;
                                    }
                                } catch (error) {
                                    log.error("ai", "Could not make the voice note, sending text instead:", error);
                                }
                            }
                            // in groups the answer starts with a ping/mention so the person who asked actually sees it
                            let aiContent = { text: answer };
                            const askerJid = msg.key.participant;
                            if (isChat && isGroup && askerJid) {
                                aiContent = { text: `@${askerJid.split("@")[0].split(":")[0]} ${answer}`, mentions: [askerJid] };
                            }
                            await sock.sendMessage(msg.key.remoteJid, aiContent, { quoted: msg });
                            await runAiCommands();
                        } catch (error) {
                            log.error("ai", "Error in !ai:", error);
                            await reply(sock, msg, "Something went wrong with the AI. Please try again later.");
                        }
                        continue;
                    }

                    // ----------------------------------------------------
                    // !help
                    // ----------------------------------------------------

                    else if (
                        text === "!help" ||
                        text === "!menu" ||
                        text.startsWith("!help ") ||
                        text.startsWith("!menu ")
                    ) {
                        // with the menu turned on (!mod helpmenuenabled) show it, otherwise !help keeps doing the old tetx
                        if (getGroupSetting(chatId, "enablehelpmenu")) {
                            await reply(sock, msg, help.buildHelp(text.split(/\s+/)[1], { trusted, groupAdmin }, commandPrefix));
                        } else if (text === "!help") {
                            // only legacy khoibot users know the joke
                            await eggs.plainHelp(sock, msg, { chatId, senderJid });
                        }
                    }

                    // ----------------------------------------------------
                    // !ping
                    // ----------------------------------------------------

                    if (text === "!ping") {

                        // Skips the message delay, otherwise the delay would
                        // be what gets measured.
                        const sendNow = (sock.sendMessageImmediate ?? sock.sendMessage).bind(sock);
                        const startedAt = Date.now();

                        const sent = await sendNow(
                            chatId,
                            { text: "pong" },
                            { quoted: msg }
                        );

                        // Edit the ms in once the send has gone through.
                        try {
                            if (sent?.key) {
                                await sendNow(chatId, {
                                    text: `pong ${Date.now() - startedAt}ms`,
                                    edit: sent.key
                                });
                            }
                        } catch (error) {
                            log.error("cmd", "Could not add the ping time:", error);
                        }
                    }

                    // ----------------------------------------------------
                    // !ping BUT one letter is typed wrongly
                    // ----------------------------------------------------
                    // use regex?
                    const pingRegex = /^!(?:[a-hj-z]ing|p[a-mo-z]ng|pi[a-mo-z]g|pin[a-fh-z])$/;

                    if (pingRegex.test(text)) {
                        // MAKE SURE IT ISNT ping
                        if (text === "!ping") {
                            continue;
                        }
                        await reply(
                            sock,
                            msg,
                            `${text.slice(1)} 🥀`
                        );
                    }

                    // ----------------------------------------------------
                    // !alaganalexgizmotik22
                    // ----------------------------------------------------

                    if (text === "!alaganalexgizmotik22") {

                        await reply(
                            sock,
                            msg,
                            "wow this guy is so tuff am i right"
                        );
                    }

                    if (text === "!credits") {

                        await reply(
                            sock,
                            msg,
                            "Minesweeper and Connect 4 credit goes to ASHBot, the !youtube credit goes to RuBot, the !ship credit goes to RuBot and wx bot, and picking songs and videos by number, !ttssearch, the voice notes for !tts and using Fish Audio credit goes to wx bot."
                        );
                    }

                    if (text === "!up") {

                        await reply(
                            sock,
                            msg,
                            "Bot is up and running!"
                        );
                    }

                    if (text === "!down") {

                        await reply(
                            sock,
                            msg,
                            "Bot is down and walking."
                        );
                    }

                    if (text === "!drunkify" || text.startsWith("!drunkify ")) {
                        const input = text.slice(9).trim();
                        if (!input) {
                            await reply(sock, msg, "Usage: !drunkify <text>");
                            continue;
                        }
                        if (input.length > 1000) {
                            await reply(sock, msg, "That text is too long (1000 characters maximum).");
                            continue;
                        }
                        await sock.sendMessage(chatId, { text: drunkify(input) }, { quoted: msg });
                    }

                    if (text === "!cat") {
                        const catlink = await getCatPhoto();
                        // check if catlink is a valid URL
                        try {
                            new URL(catlink);
                        } catch (error) {
                            log.error("cmd", "Invalid cat photo URL:", catlink);
                            await reply(
                                sock,
                                msg,
                                "Something went wrong while fetching the cat photo. Please try again later."
                            );
                            continue;
                        }

                        await sock.sendMessage(
                            chatId,
                            {
                                image: {
                                    url: catlink
                                },
                                caption: "meow"
                            },
                            {
                                quoted: msg
                            }
                        );
                    }

                    if (text === "!dog") {
                        const doglink = await getDogPhoto();
                        // check if doglink is a valid URL
                        try {
                            new URL(doglink);
                        } catch (error) {
                            log.error("cmd", "Invalid dog photo URL:", doglink);
                            await reply(
                                sock,
                                msg,
                                "Something went wrong while fetching the dog photo. Please try again later."
                            );
                            continue;
                        }

                        await sock.sendMessage(
                            chatId,
                            {
                                image: {
                                    url: doglink
                                },
                                caption: "woof"
                            },
                            {
                                quoted: msg
                            }
                        );
                    }



                    if (text.startsWith("!plane")) {
                        const keywords = text.slice("!plane".length).trim();

                        const url = new URL("http://127.0.0.1:8787/");
                        url.searchParams.set("page", "1");
                        url.searchParams.set("sort-order", "0");

                        if (keywords) {
                            url.searchParams.set("keywords", keywords);
                        }

                        const res = await fetch(url);
                        if (!res.ok) {
                            throw new Error(`Plane API returned HTTP ${res.status}`);
                        }

                        const data = await res.json();

                        if (!data.photos?.length) {
                            await sock.sendMessage(
                                chatId,
                                { text: "No planes found??" },
                                { quoted: msg }
                            );
                            continue;
                        }

                        const photo = data.photos[Math.floor(Math.random() * data.photos.length)];

                        await sock.sendMessage(
                            chatId,
                            {
                                image: {
                                    url: photo.imageUrl
                                },
                                caption: `${photo.registration} - ${photo.aircraftType}\n${photo.airline}`
                            },
                            {
                                quoted: msg
                            }
                        );
                    }


                    // ----------------------------------------------------
                    // !plot [silent] <expression>
                    // Plots the given mathematical expression and returns the image.
                    // ----------------------------------------------------
                    
                    else if (
                        text.startsWith("!plot ")
                    ) {
                        try {
                            const plotInput = text.slice(6).trim();
                            const silent = /^silent(?:\s+|$)/i.test(plotInput);
                            const expression = silent
                                ? plotInput.replace(/^silent\s+/i, "").trim()
                                : plotInput;
                            const tooLarge = antiban.plotInputProblem(expression);
                            if (tooLarge) {
                                await reply(sock, msg, tooLarge);
                                continue;
                            }

                            const imageData = await plot(expression);
                            // imageData is a buffer, we can send it as an image
                            await sock.sendMessage(
                                chatId,
                                {
                                    image: imageData,
                                    ...(silent ? {} : { caption: `Plot of: ${expression}` })
                                },
                                {
                                    quoted: msg
                                }
                            );
                        } catch (error) {
                            log.error("plot", "Error plotting expression:", error);
                            await reply(
                                sock,
                                msg,
                                "Something went wrong while plotting the expression. Please ensure it's a valid mathematical expression and try again.\n\nError details: " + error.message
                            );
                        }
                    }


                    // ----------------------------------------------------
                    // !meme
                    // ----------------------------------------------------

                    else if (
                        text === "!meme"
                    ) {

                        try {
                            let meme = await getMeme();
                            let video = null;

                            if (meme.isGif) {
                                try {
                                    video = await getMemeVideo(meme.url);
                                } catch (error) {
                                    log.error("meme", "Could not turn the gif into a video:", error);
                                    meme = await getMeme({ imagesOnly: true });
                                }
                            }

                            const content = video
                                ? { video: video, gifPlayback: true, caption: meme.title }
                                : { image: { url: meme.url }, caption: meme.title };

                            await sock.sendMessage(
                                chatId,
                                content,
                                {
                                    quoted: msg
                                }
                            );
                            log.info("meme", "Sent a meme from r/" + meme.subreddit);
                        } catch (error) {
                            log.error("meme", "Error fetching meme:", error);
                            await reply(
                                sock,
                                msg,
                                "Something went wrong while fetching a meme. Please try again later."
                            );
                        }
                    }

                    // ----------------------------------------------------
                    // !docs (qol feature)
                    // ----------------------------------------------------

                    else if (
                        text === "!docs"
                    ) {

                        // just sends the link to the docs site
                        await reply(
                            sock,
                            msg,
                            "Here are the khoibot docs: https://khoichon.dev/khoibot-docs/"
                        );
                    }

                    // ----------------------------------------------------
                    // !whoami
                    // ----------------------------------------------------

                    else if (
                        text === "!whoami"
                    ) {

                        // Baileys 7 can put the LID in the participant field, so sort by suffix.
                        const whoamiIds = [senderPN, senderLID, senderRemoteAlt, chatId].filter(Boolean);
                        const whoamiPN = whoamiIds.find(id => id.endsWith("@s.whatsapp.net"));
                        const whoamiLID = whoamiIds.find(id => id.endsWith("@lid"));

                        await reply(
                            sock,
                            msg,
                            [
                                `PN: ${whoamiPN || "unknown"}`,
                                `LID: ${whoamiLID || "unknown"}`,
                                `Group: ${isGroup ? "yes" : "no"}`,
                                `Group ID: ${isGroup ? chatId : "N/A"}`,
                                `Trusted: ${trusted}`,
                                `Admin: ${groupAdmin}`
                            ].join("\n")
                        );
                    }

                    // ----------------------------------------------------
                    // !calc <expression>
                    // ----------------------------------------------------
                    
                    else if (
                        text.startsWith("!calc ")
                    ) {
                        log.info("calc", "Calculating expression:", text.slice(6).trim());
                        const expressions = text.slice(6).split("\n").map((line) => line.trim()).filter(Boolean);
                        if (!expressions.length) {
                            expressions.push("");
                        }
                        const outputs = expressions.map((expression) => {
                            // It will return a tuple of [result, error], where result is the calculated value or null if there was an error, and error is the error message or null if there was no error.
                            const [result, error] = calculateEquation(expression);
                            log.info("calc", "[CALC] result =", result, "error =", error);
                            if (expressions.length === 1) {
                                return error ? `Error: ${error}` : `Result: ${result}`;
                            }
                            return `${expression} = ${error ? "Error: " + error : result}`;
                        });
                        await reply(sock, msg, outputs.join("\n"));
                    }

                    // ----------------------------------------------------
                    // !weather <location>
                    // ----------------------------------------------------

                    else if (
                        text.startsWith("!weather")
                    ) {
                        const location = text.slice(8).trim();
                        if (!location) {
                            await reply(
                                sock,
                                msg,
                                "Usage: !weather <location>"
                            );
                            continue;
                        }

                        try {
                            const weatherInfo = await getWeather(location);
                            await reply(
                                sock,
                                msg,
                                weatherInfo
                            );
                        } catch (error) {
                            log.error("weather", "Error fetching weather:", error);
                            await reply(
                                sock,
                                msg,
                                error?.userMessage || "Something went wrong while fetching the weather. Please try again later."
                            );
                        }
                    }

                    // ----------------------------------------------------
                    // !trusted
                    // ----------------------------------------------------

                    else if (
                        text === "!trusted"
                    ) {

                        if (!trusted) {

                            await reply(
                                sock,
                                msg,
                                "You aren't trusted."
                            );

                            continue;
                        }


                        const users =
                            getTrusted();


                        await reply(
                            sock,
                            msg,
                            users.length
                                ? users.join("\n")
                                : "Nobody is trusted."
                        );
                    }


                    // ----------------------------------------------------
                    // !groups
                    // ----------------------------------------------------

                    else if (
                        text === "!groups"
                    ) {

                        if (!trusted) {

                            await reply(
                                sock,
                                msg,
                                "You aren't trusted."
                            );

                            continue;
                        }


                        const groups =
                            getEnabledGroups();


                        await reply(
                            sock,
                            msg,
                            groups.length
                                ? groups.join("\n")
                                : "No groups enabled."
                        );
                    }


                    // ----------------------------------------------------
                    // !enable
                    // ----------------------------------------------------

                    else if (
                        text === "!enable" || text.startsWith("!enable ")
                    ) {

                        if (!trusted) {

                            await reply(
                                sock,
                                msg,
                                "You aren't trusted."
                            );

                            continue;
                        }


                        const picked = await pickGroup(sock, msg, { text, command: "!enable", isGroup, chatId });

                        if (!picked) {
                            continue;
                        }


                        const changed =
                            enableGroup(picked.id);


                        await reply(
                            sock,
                            msg,
                            changed
                                ? `${picked.name || "Group"} enabled.`
                                : `${picked.name || "Group"} was already enabled.`
                        );
                    }


                    // ----------------------------------------------------
                    // !disable
                    // ----------------------------------------------------

                    else if (
                        text === "!disable" || text.startsWith("!disable ")
                    ) {

                        if (!trusted) {

                            await reply(
                                sock,
                                msg,
                                "You aren't trusted."
                            );

                            continue;
                        }


                        const picked = await pickGroup(sock, msg, { text, command: "!disable", isGroup, chatId });

                        if (!picked) {
                            continue;
                        }


                        const changed =
                            disableGroup(picked.id);


                        await reply(
                            sock,
                            msg,
                            changed
                                ? `${picked.name || "Group"} disabled.`
                                : `${picked.name || "Group"} was already disabled.`
                        );
                    }


                    // ----------------------------------------------------
                    // !toggle
                    // turns the bot on in this group (or the one you name) if its off, and off if its on. same as !enable and !disable in one command
                    // ----------------------------------------------------

                    else if (text === "!toggle" || text.startsWith("!toggle ")) {
                        if (!trusted) {
                            await reply(sock, msg, "You aren't trusted.");
                            continue;
                        }

                        const picked = await pickGroup(sock, msg, { text, command: "!toggle", isGroup, chatId });
                        if (!picked) {
                            continue;
                        }

                        if (isGroupEnabled(picked.id)) {
                            disableGroup(picked.id);
                            await reply(sock, msg, `${picked.name || "Group"} disabled.`);
                        } else {
                            enableGroup(picked.id);
                            await reply(sock, msg, `${picked.name || "Group"} enabled.`);
                        }
                    }

                    // ----------------------------------------------------
                    // !trust <PN/LID>
                    // ----------------------------------------------------

                    else if (
                        text.startsWith("!trust ")
                    ) {

                        if (!trusted) {

                            await reply(
                                sock,
                                msg,
                                "You aren't trusted."
                            );

                            continue;
                        }


                        // A mention gives the full ID. The typed @text would never match.
                        const identifier =
                            msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] ||
                            text
                                .slice(7)
                                .trim();


                        const cleanId =
                            normalizeTrustId(identifier);


                        if (!cleanId) {

                            await reply(
                                sock,
                                msg,
                                "Usage: !trust <number or number@lid>. Groups and anything that isn't a number can't be trusted."
                            );

                            continue;
                        }


                        const changed =
                            addTrusted(cleanId);


                        await reply(
                            sock,
                            msg,
                            changed
                                ? `Added ${cleanId} to trusted users.`
                                : `${cleanId} is already trusted.`
                        );

                        if ([senderPN, senderLID, senderRemoteAlt].filter(Boolean).map(normalizeTrustId).includes(cleanId)) {
                            eggs.event("trustself", { sock, chatId, msg });
                        }
                    }


                    // ----------------------------------------------------
                    // !untrust <PN/LID>
                    // ----------------------------------------------------

                    else if (
                        text.startsWith("!untrust ")
                    ) {

                        if (!trusted) {

                            await reply(
                                sock,
                                msg,
                                "You aren't trusted."
                            );

                            continue;
                        }


                        // A mention gives the full ID. The typed @text would never match.
                        const identifier =
                            msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] ||
                            text
                                .slice(9)
                                .trim();


                        if (!identifier) {

                            await reply(
                                sock,
                                msg,
                                "Usage: !untrust <PN/LID>"
                            );

                            continue;
                        }


                        const target =
                            normalizeTrustId(identifier) || identifier;


                        if (getTrusted().length <= 1 && getTrusted().includes(target)) {

                            await reply(
                                sock,
                                msg,
                                eggs.untrustLine(chatId, "That's the last trusted user, so they can't be removed.")
                            );

                            continue;
                        }


                        const changed =
                            removeTrusted(target);


                        await reply(
                            sock,
                            msg,
                            changed
                                ? `Removed ${target} from trusted users.`
                                : `${target} wasn't trusted.`
                        );
                    }

                    // -----------------------------------------------------
                    // !scp <number>
                    // -----------------------------------------------------
                    
                    if (
                        text.startsWith("!scp ")
                    ) {
                        const scpNumber =
                            text
                                .slice(5)
                                .trim();

                        if (!scpNumber) {

                            await reply(
                                sock,
                                msg,
                                "Usage: !scp <number>"
                            );

                            continue;
                        }

                        const scpData =
                            await getSCP(scpNumber);

                        await reply(
                            sock,
                            msg,
                            scpData
                        );
                    }

                   

                    // ----------------------------------------------------
                    // !pfp [@user | phone number]
                    // Sends the profile picture of the user
                    // ----------------------------------------------------

                    if (text.startsWith('!pfp')) {
                        const contextInfo =
                            msg.message?.extendedTextMessageMessage?.contextInfo ||
                            msg.message?.extendedTextMessage?.contextInfo ||
                            msg.message?.imageMessage?.contextInfo;

                        const mentionedJid = contextInfo?.mentionedJid?.[0];

                        // Get everything after "!pfp"
                        const argument = text.slice('!pfp'.length).trim();

                        let targetJid;
                        let usedDefault = false;

                        if (mentionedJid) {
                            // !pfp @user
                            targetJid = mentionedJid;
                        } else if (argument.replace(/[\s()+-]/g, '').length > 0 && /^\+?[\d\s()-]+$/.test(argument)) {
                            // !pfp 6591234567 / +65 9123 4567 / 65-9123-4567 / (65) 9123 4567
                            const digitsOnly = argument.replace(/\D/g, '');

                            try {
                                const [result] = await sock.onWhatsApp(digitsOnly);
                                if (result?.exists) {
                                    targetJid = result.jid; // canonical JID (LID or PN) resolved by WhatsApp
                                } else {
                                    await reply(sock, msg, `No WhatsApp account found for ${argument}.`);
                                    continue;
                                }
                            } catch (err) {
                                log.error("pfp", '!pfp onWhatsApp resolve error:', err);
                                await reply(sock, msg, "Could not resolve that number.");
                                continue;
                            }
                        } else {
                            // !pfp with no argument -> sender
                            targetJid =
                                msg.key.participant ||
                                msg.key.remoteJid;
                            usedDefault = true;
                        }

                        log.info("pfp", '!pfp target:', targetJid);

                        try {
                            let pfpUrl;
                            for (const quality of ["image", "preview"]) {
                                try {
                                    pfpUrl = await sock.profilePictureUrl(targetJid, quality);
                                } catch (err) {
                                    log.info("pfp", "!pfp " + quality + " failed:", err.message);
                                }
                                if (pfpUrl) {
                                    break;
                                }
                            }

                            if (!pfpUrl) {
                                throw new Error("no profile picture available");
                            }

                            await sock.sendMessage(
                                msg.key.remoteJid,
                                {
                                    image: { url: pfpUrl },
                                    caption: usedDefault
                                        ? "No user or number specified — showing your own profile picture."
                                        : "Profile picture of " + targetJid, // show their PN or LID if available
                                },
                                {
                                    quoted: msg
                                }
                            );
                        } catch (err) {
                            log.error("pfp", '!pfp error:', err);

                            await reply(
                                sock,
                                msg,
                                "Could not fetch profile picture."
                            );
                        }
                    }

                    // ----------------------------------------------------
                    // !mod
                    // ----------------------------------------------------

                    else if (
                        text === "!mod" ||
                        text.startsWith("!mod ")
                    ) {

                        // Trusted users OR group admins
                        if (
                            !trusted &&
                            !groupAdmin
                        ) {

                            await reply(
                                sock,
                                msg,
                                "You need to be a group admin or trusted."
                            );

                            continue;
                        }


                        // !mod dmtoggle <number> toggles commands on or off for one dm, works from any chat
                        const modArgs = text.trim().split(/\s+/);
                        if (modArgs[1] === "dmtoggle") {
                            // group admins get past the check above so this one is trusted only
                            if (!trusted) {
                                await reply(sock, msg, "You aren't trusted.");
                                continue;
                            }

                            const number = modArgs.slice(2).join("").replace(/\D/g, "");
                            if (!number) {
                                await reply(sock, msg, "Usage: !mod dmtoggle <number>");
                                continue;
                            }

                            const dmId = number + "@s.whatsapp.net";
                            if (isGroupEnabled(dmId)) {
                                disableGroup(dmId);
                                await reply(sock, msg, "Commands are now disabled in the DM with " + number + ".");
                            } else {
                                enableGroup(dmId);
                                await reply(sock, msg, "Commands are now enabled in the DM with " + number + ".");
                            }
                            continue;
                        }


                        if (!isGroup) {

                            await reply(
                                sock,
                                msg,
                                "!mod can only be used in groups."
                            );

                            continue;
                        }


                        const args =
                            text
                                .trim()
                                .split(/\s+/);


                        // ----------------------------
                        // !mod
                        // ----------------------------

                        if (args.length === 1) {

                            const badwordlog =
                                getGroupSetting(
                                    chatId,
                                    "badwordlog"
                                );


                            // the welcome message can be really long, so the menu only shows the start of it
                            const welcome = String(getGroupSetting(chatId, "welcomeMsg")).replace(/\s+/g, " ").trim();
                            const shortWelcome = welcome.length > 30 ? `${welcome.slice(0, 30).trimEnd()}...` : welcome;

                            await replyTemporary(
                                sock,
                                msg,
                                [
                                    "Mod configuration",
                                    "",
                                    "Community",
                                    `  communitywide: ${getGroupSetting(chatId, "communitywide")}  (true|false)${getGroupSettings(chatId).community ? "" : ", not in a community"}`,
                                    `  local: ${localNames(chatId)}  (!mod local <setting> [off])`,
                                    "",
                                    "AntiBadWord",
                                    `  antibadword: ${modValue(chatId, "antibadword")}  (true|false)`,
                                    `  antibadwordsay: ${modValue(chatId, "antibadwordsay")}  (true|false)`,
                                    `  antibadwordreport: ${getGroupSetting(chatId, "antibadwordreport")}  (true|false)`,
                                    `  badwordthreshold: ${badwordThreshold(chatId)}  (0.5-0.99, or default)`,
                                    `  badwordlog: ${badwordlog}  (silent|info|debug)`,
                                    "",
                                    "Welcome",
                                    `  welcomeenabled: ${getGroupSetting(chatId, "welcomeMsgEnabled")}  (true|false)`,
                                    `  welcomemsg: ${shortWelcome}  (string)`,
                                    "",
                                    "Games",
                                    `  gamesenabled: ${getGroupSetting(chatId, "gamesenabled")}  (true|false)`,
                                    `  casinoenabled: ${getGroupSetting(chatId, "casinoenabled")}  (true|false)`,
                                    `  pointsenabled: ${getGroupSetting(chatId, "pointsenabled")}  (true|false)`,
                                    `  gambleenabled: ${getGroupSetting(chatId, "gambleenabled")}  (true|false)`,
                                    `  hotpotatoenabled: ${getGroupSetting(chatId, "hotpotatoenabled")}  (true|false)`,
                                    `  downloadsenabled: ${getGroupSetting(chatId, "downloadmedia")}  (true|false)`,
                                    "",
                                    "AI",
                                    `  aienabled: ${getGroupSetting(chatId, "toggleai")}  (true|false)`,
                                    `  drunkmodeenabled: ${getGroupSetting(chatId, "drunkmode")}  (true|false)`,
                                    "",
                                    ...(customcommands.onEverywhere() ? [
                                        "Custom commands",
                                        `  customcommandsenabled: ${customcommands.isOn(chatId)}  (true|false)`,
                                        ""
                                    ] : []),
                                    "Access",
                                    `  trustedonly: ${getGroupSetting(chatId, "trustedonly")}  (true|false)`,
                                    `  raidmode: ${getGroupSetting(chatId, "raidmode") ? "on" : "off"}  (on|off, slowmode, link blocking, strict antispam and trustedonly together)`,
                                    "",
                                    "Spam",
                                    `  antispam: ${getGroupSetting(chatId, "antispam")}  (true|false)`,
                                    `  spamaction: ${getGroupSetting(chatId, "spamaction")}  (delete|warn|shush [duration])`,
                                    `  spammessages: ${extras.spamSettings(chatId).count}  (2-50, or default)`,
                                    `  spamseconds: ${extras.spamSettings(chatId).seconds}  (2-120, or default)`,
                                    `  spamcounts: ${getGroupSetting(chatId, "spamcounts").join(", ")}  (all, or messages stickers media)`,
                                    `  kickshushspammers: ${getGroupSetting(chatId, "kickshushspammers") || "off"}  (on|off, or 2-100)`,
                                    "",
                                    "Links",
                                    `  disablelinking: ${modValue(chatId, "disablelinking")}  (true|false)`,
                                    `  disablelinkingsay: ${modValue(chatId, "disablelinkingsay")}  (true|false)`,
                                    `  linkaction: ${getGroupSetting(chatId, "linkaction")}  (delete|notify|shush [duration]|ban [duration]|kick)`,
                                    `  linkblocklist: ${(getGroupSetting(chatId, "linkblocklist") || []).join(", ") || "empty"}  (add|remove|clear <domain>)`,
                                    `  linkwhitelist: ${(getGroupSetting(chatId, "linkwhitelist") || []).join(", ") || "empty"}  (add|remove|clear <domain>)`,
                                    `  linkexempt: ${getGroupSetting(chatId, "linkexempt")}  (true|false)`,
                                    "",
                                    "Warnings",
                                    `  warnenabled: ${getGroupSetting(chatId, "warntoggle")}  (true|false)`,
                                    `  warntrusted: ${getGroupSetting(chatId, "warntrusted")}  (true|false)`,
                                    `  warnlimit: ${getGroupSetting(chatId, "warnlimit")}  (1-20)`,
                                    `  warnaction: ${getGroupSetting(chatId, "warnaction").join(" ")}  (kick, ban [duration], shush [duration] and notify, in any mix, but not shush with kick)`,
                                    `  warnexpiry: ${getGroupSetting(chatId, "warnexpiry")}  (days, 0 for never)`,
                                    `  warncurses: ${extras.curseSettings(chatId).limit}  (0-50, 0 for off)`,
                                    `  warncursestime: ${extras.curseSettings(chatId).minutes}  (minutes, 1-60)`,
                                    "",
                                    "Menu",
                                    `  menudeletetime: ${getGroupSetting(chatId, "menudeletetime")}  (0 or 15-60 seconds, 0 keeps the menu)`,
                                    ...(Math.random() < 0.3 ? [`  helpmenuenabled: ${getGroupSetting(chatId, "enablehelpmenu")}  (true|false)`] : []),
                                    "",
                                    "To update: !mod <key> <value>",
                                    "Extra: !mod test checks whether the bot is a group admin.",
                                    "Trusted only: !mod dmtoggle <number> turns commands on or off for one DM."
                                ].join("\n"),
                                getGroupSetting(chatId, "menudeletetime")
                            );

                            continue;
                        }

                        if (args[1]?.toLowerCase() === "test") {
                            const botAdmin = await isBotAdmin(chatId);
                            await reply(
                                sock,
                                msg,
                                botAdmin
                                    ? "I am a group admin."
                                    : "I am not a group admin."
                            );
                            continue;
                        }


                        // ----------------------------
                        // !mod antibadword
                        // ----------------------------

                        const setting = modSetting(args[1]);
                        if (MOD_TOGGLES.has(setting) && args[2] && Object.hasOwn(TOGGLE_WORDS, args[2].toLowerCase())) {
                            args[2] = TOGGLE_WORDS[args[2].toLowerCase()];
                        }


                        if (["antibadword", "antibadwordsay"].includes(setting)) {
                            if (args.length === 2) {
                                await reply(sock, msg, `${setting} is currently ${modValue(chatId, setting)}`);
                                continue;
                            }

                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, `Usage: !mod ${setting} <true|false>`);
                                continue;
                            }

                            const enabled = value === "true";
                            setGroupSetting(chatId, MOD_KEYS[setting][0], enabled);

                            const how = setting === "antibadword" ? "the bot stays quiet about it" : "the bot says so in the chat";
                            await reply(
                                sock,
                                msg,
                                `${setting} set to ${enabled}${enabled ? `. Toxic messages get deleted and ${how}.` : ""}${sayPairNote(chatId, setting, enabled)}`
                            );
                            continue;
                        }

                        // ----------------------------
                        // !mod badwordlog <silent|info|debug>
                        // default: info
                        // This controls the logging level for bad word detection sent in the whatsapp message. It can be set to silent, info, or debug. Silent means no logging, info means basic logging (only the toxic percentage), and debug means detailed logging (all percentage, the old code).
                        // ----------------------------
                        
                        if (setting === "badwordlog") {
                            // Show current value
                            if (args.length === 2) {
                                const value = getGroupSetting(chatId, "badwordlog");
                                await reply(sock, msg, `badwordlog is currently ${value}`);
                                continue;
                            }

                            const value = args[2].toLowerCase();
                            if (!["silent", "info", "debug"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod badwordlog <silent|info|debug>");
                                continue;
                            }

                            setGroupSetting(chatId, "badwordlog", value);
                            await reply(sock, msg, `badwordlog set to ${value}`);
                            continue;
                        }

                        // Welcome message stuff
                        if (setting === "welcomeenabled") {
                            // Show current value
                            if (args.length === 2) {
                                const value = getGroupSetting(chatId, "welcomeMsgEnabled");
                                await reply(sock, msg, `welcomeenabled is currently ${value}`);
                                continue;
                            }
                            // Set new value
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod welcomeenabled <true|false>");
                                continue;
                            }
                            setGroupSetting(chatId, "welcomeMsgEnabled", value === "true");
                            await reply(sock, msg, `welcomeenabled set to ${value}`);
                            continue;
                        }

                        if (setting === "welcomemsg") {
                            // Show current value
                            if (args.length === 2) {
                                const value = getGroupSetting(chatId, "welcomeMsg");
                                await reply(sock, msg, `welcomemsg is currently ${value}`);
                                continue;
                            }
                            // Set new value
                            const welcomeMsgIndex = text.indexOf(args[1]);
                            const value = text
                                .slice(welcomeMsgIndex + args[1].length)
                                .replace(/^[ \t]+/, "")
                                .replace(/^\r?\n/, "");
                            setGroupSetting(chatId, "welcomeMsg", value);
                            await reply(sock, msg, `welcomemsg set to ${value}`);
                            continue;
                        }

                        // !mod gamesenabled <true|false> - Enable or disable games in this group
                        if (setting === "communitywide") {
                            const inCommunity = Boolean(getGroupSettings(chatId).community);
                            if (args.length === 2) {
                                await reply(sock, msg, `communitywide is currently ${getGroupSetting(chatId, "communitywide")}${inCommunity ? "" : ". This group is not in a community."}`);
                                continue;
                            }
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod communitywide <true|false>");
                                continue;
                            }
                            setGroupSetting(chatId, "communitywide", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "false"
                                    ? "communitywide set to false. This group keeps its own settings and warnings."
                                    : inCommunity
                                        ? "communitywide set to true. Settings and warnings are shared with the rest of the community, apart from settings marked local."
                                        : "communitywide set to true. This group is not in a community, so nothing changes until it joins one."
                            );
                            continue;
                        }

                        if (setting === "local") {
                            if (args.length === 2) {
                                const note = communityOf(chatId) ? "" : "\nThis group does not share with a community right now, so every setting is its own anyway.";
                                await reply(
                                    sock,
                                    msg,
                                    `Local settings: ${localNames(chatId)}.\nUse !mod local <setting> to keep a setting to this group, or !mod local <setting> off to follow the community again.${note}`
                                );
                                continue;
                            }
                            const name = modSetting(args[2]);
                            const keys = MOD_KEYS[name];
                            if (!keys) {
                                await reply(sock, msg, "Unknown setting. Use one of the names from !mod, like welcomeenabled or gamesenabled.");
                                continue;
                            }
                            if (keys.some(key => isLocalOnly(key))) {
                                await reply(sock, msg, `${name} is always set per group, so it never follows the community.`);
                                continue;
                            }
                            const off = args[3] && ["off", "false", "no", "0", "disable", "disabled"].includes(args[3].toLowerCase());
                            setLocalSetting(chatId, keys, !off);
                            await reply(
                                sock,
                                msg,
                                off
                                    ? `${name} follows the community again.`
                                    : `${name} is now kept to this group. Changing it here won't touch the rest of the community.`
                            );
                            continue;
                        }

                        if (setting === "gamesenabled") {
                            // Show current value
                            if (args.length === 2) {
                                const value = getGroupSetting(chatId, "gamesenabled");
                                await reply(sock, msg, `gamesenabled is currently ${value}`);
                                continue;
                            }
                            // Set new value
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod gamesenabled <true|false>");
                                continue;
                            }
                            setGroupSetting(chatId, "gamesenabled", value === "true");
                            await reply(sock, msg, `gamesenabled set to ${value}`);
                            continue;
                        }

                        // !mod casinoenabled <true|false> - blackjack and slots, off by default and separate from gamesenabled
                        if (setting === "casinoenabled") {
                            if (args.length === 2) {
                                await reply(sock, msg, `casinoenabled is currently ${getGroupSetting(chatId, "casinoenabled")}`);
                                continue;
                            }
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod casinoenabled <true|false>");
                                continue;
                            }
                            setGroupSetting(chatId, "casinoenabled", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? "casinoenabled set to true. Casino games work here as long as gamesenabled is also on."
                                    : "casinoenabled set to false. Casino games are switched off in this chat."
                            );
                            continue;
                        }

                        if (setting === "pointsenabled") {
                            if (args.length === 2) {
                                await reply(sock, msg, `pointsenabled is currently ${getGroupSetting(chatId, "pointsenabled")}`);
                                continue;
                            }
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod pointsenabled <true|false>");
                                continue;
                            }
                            setGroupSetting(chatId, "pointsenabled", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? "pointsenabled set to true. !casino points, ranks and the leaderboard work here, and game wins earn points."
                                    : "pointsenabled set to false. Points are switched off in this chat. Nothing is lost, they come back when it is turned on again."
                            );
                            continue;
                        }

                        if (setting === "gambleenabled") {
                            if (args.length === 2) {
                                await reply(sock, msg, `gambleenabled is currently ${getGroupSetting(chatId, "gambleenabled")}`);
                                continue;
                            }
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod gambleenabled <true|false>");
                                continue;
                            }
                            setGroupSetting(chatId, "gambleenabled", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? "gambleenabled set to true. !casino gamble and !casino duel work here as long as pointsenabled is also on."
                                    : "gambleenabled set to false. !casino gamble and !casino duel are switched off in this chat."
                            );
                            continue;
                        }

                        if (setting === "hotpotatoenabled") {
                            if (args.length === 2) {
                                await reply(sock, msg, `hotpotatoenabled is currently ${getGroupSetting(chatId, "hotpotatoenabled")}`);
                                continue;
                            }
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod hotpotatoenabled <true|false>");
                                continue;
                            }
                            setGroupSetting(chatId, "hotpotatoenabled", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? "hotpotatoenabled set to true. Hot potato works here as long as gamesenabled is also on."
                                    : "hotpotatoenabled set to false. Nobody can start a hot potato in this chat, but one that is already running finishes."
                            );
                            continue;
                        }

                        if (setting === "customcommandsenabled") {
                            if (args.length === 2) {
                                await reply(sock, msg, `customcommandsenabled is currently ${customcommands.isOn(chatId)}`);
                                continue;
                            }
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod customcommandsenabled <true|false>");
                                continue;
                            }
                            setGroupSetting(chatId, "customcommands", value === "true");
                            const isShared = communityOf(chatId) && !getGroupSettings(chatId).localsettings.includes("customcommands");
                            const covers = isShared ? " for the whole community, apart from groups that keep their own settings" : "";
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? `customcommandsenabled set to true${covers}. Anyone ${isShared ? "in those groups" : "here"} can make their own commands with !cmd now.`
                                    : `customcommandsenabled set to false${covers}. Only group admins and trusted users can use !cmd and everything made with it ${isShared ? "there" : "here"} now, and I'll ignore anyone else who tries.${isShared ? " To only change this group, use !mod local customcommandsenabled first." : ""}`
                            );
                            continue;
                        }

                        if (setting === "downloadsenabled") {
                            if (args.length === 2) {
                                await reply(sock, msg, `downloadsenabled is currently ${getGroupSetting(chatId, "downloadmedia")}`);
                                continue;
                            }
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod downloadsenabled <true|false>");
                                continue;
                            }
                            setGroupSetting(chatId, "downloadmedia", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? "downloadsenabled set to true. !song and !video work in this chat."
                                    : "downloadsenabled set to false. !song and !video are switched off in this chat."
                            );
                            continue;
                        }

                        // !mod helpmenuenabled <true|false> turns the help menu on for this chat, off by default
                        if (setting === "helpmenuenabled") {
                            if (args.length === 2) {
                                await reply(sock, msg, `helpmenuenabled is currently ${getGroupSetting(chatId, "enablehelpmenu")}`);
                                continue;
                            }
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod helpmenuenabled <true|false>");
                                continue;
                            }
                            if (value === "true") {
                                const result = helpmenuegg.attempt(sock, msg, { chatId, senderJid, trusted, groupAdmin });
                                if (result.enable) {
                                    setGroupSetting(chatId, "enablehelpmenu", true);
                                }
                                continue;
                            }
                            setGroupSetting(chatId, "enablehelpmenu", false);
                            await reply(sock, msg, "helpmenuenabled set to false");
                            continue;
                        }

                        // !mod forcehelpmenuenabled skips the random chance and just turns the help menu on for this chat.
                        // its left out of the lists on purpose
                        if (setting === "forcehelpmenuenabled") {
                            setGroupSetting(chatId, "enablehelpmenu", true);
                            await replyTemporary(sock, msg, "helpmenuenabled set to true", 5);
                            setTimeout(() => {
                                sock.sendMessage(chatId, { delete: msg.key }).catch(() => {});
                            }, 5000);
                            continue;
                        }

                        // !mod warntrusted <true|false>  trusted people and group admins can be warned, on by default
                        if (setting === "warntrusted") {
                            if (args.length === 2) {
                                await reply(sock, msg, `warntrusted is currently ${getGroupSetting(chatId, "warntrusted")}. Use !mod warntrusted <true|false>.`);
                                continue;
                            }
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod warntrusted <true|false>");
                                continue;
                            }
                            setGroupSetting(chatId, "warntrusted", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? "warntrusted set to true. Trusted users and group admins can be warned, but they are never kicked or banned for it."
                                    : "warntrusted set to false. Trusted users and group admins can't be warned."
                            );
                            continue;
                        }

                        // !mod trustedonly <true|false>  only trusted people and group admins can use the bot in this chat
                        if (setting === "trustedonly") {
                            if (args.length === 2) {
                                await reply(sock, msg, `trustedonly is currently ${getGroupSetting(chatId, "trustedonly")}`);
                                continue;
                            }
                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod trustedonly <true|false>");
                                continue;
                            }
                            setGroupSetting(chatId, "trustedonly", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? "trustedonly set to true. Only trusted users and group admins can use the bot in this chat."
                                    : "trustedonly set to false. Everyone can use the bot in this chat again."
                            );
                            continue;
                        }

                        // the link rules in plain words, sent after link blocking gets turned on
                        const describeLinkRules = async () => {
                            const blocklist = getGroupSetting(chatId, "linkblocklist") || [];
                            return [
                                blocklist.length > 0
                                    ? "Only domains in linkblocklist are blocked."
                                    : "Every domain is blocked, except the ones in linkwhitelist.",
                                (await isBotAdmin(chatId))
                                    ? ""
                                    : "The bot is not a group admin yet, so it cannot delete anything until it is made one."
                            ].filter(Boolean).join("\n");
                        };

                        if (["disablelinking", "disablelinkingsay"].includes(setting)) {
                            if (args.length === 2) {
                                await reply(sock, msg, `${setting} is currently ${modValue(chatId, setting)}`);
                                continue;
                            }

                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, `Usage: !mod ${setting} <true|false>`);
                                continue;
                            }

                            const enabled = value === "true";
                            setGroupSetting(chatId, MOD_KEYS[setting][0], enabled);
                            const note = sayPairNote(chatId, setting, enabled);

                            if (!enabled) {
                                await reply(sock, msg, `${setting} set to false${note || ". Links are allowed again."}`);
                                continue;
                            }

                            const how = setting === "disablelinking" ? "the bot stays quiet about it" : "the bot says so in the chat";
                            await reply(
                                sock,
                                msg,
                                [
                                    `${setting} set to true. Messages with links get deleted and ${how}.${note}`,
                                    await describeLinkRules()
                                ].join("\n")
                            );
                            continue;
                        }

                        if (setting === "kickshushspammers") {
                            const usage = "Usage: !mod kickshushspammers <on|off|2-100>\nKicks a shushed person once that many of their messages are waiting to be deleted. on means 10.";
                            if (args.length === 2) {
                                await reply(sock, msg, `kickshushspammers is currently ${getGroupSetting(chatId, "kickshushspammers") || "off"}\n${usage}`);
                                continue;
                            }

                            const value = args[2].toLowerCase();
                            const limit = value === "on" ? 10 : value === "off" ? 0 : Number(value);
                            if (value !== "off" && (!Number.isInteger(limit) || limit < 2 || limit > 100)) {
                                await reply(sock, msg, usage);
                                continue;
                            }

                            setGroupSetting(chatId, "kickshushspammers", limit);
                            await reply(
                                sock,
                                msg,
                                limit
                                    ? `kickshushspammers set to ${limit}. Shushed people get kicked once ${limit} of their messages are waiting to be deleted.`
                                    : "kickshushspammers set to off. Shushed people only get their messages deleted."
                            );
                            continue;
                        }

                        if (setting === "linkaction") {
                            const lasts = () => {
                                const length = getGroupSetting(chatId, "linkduration");
                                return length ? `for ${extras.describeDuration(length)}` : "with no end";
                            };

                            if (args.length === 2) {
                                const current = getGroupSetting(chatId, "linkaction");
                                await reply(sock, msg, `linkaction is currently ${current}${["shush", "ban"].includes(current) ? ` (the ${current} lasts ${lasts()})` : ""}`);
                                continue;
                            }

                            const action = args[2].toLowerCase() === "mute" ? "shush" : args[2].toLowerCase();
                            const timed = ["shush", "ban"].includes(action);
                            const duration = args.length > 3 ? (timed ? extras.parseBanTime(args.slice(3).join("")) : null) : 0;
                            if (!["delete", "notify", "shush", "ban", "kick"].includes(action) || duration === null) {
                                await reply(sock, msg, "Usage: !mod linkaction <delete|notify|shush|ban|kick> [duration]\nWhat happens when a link gets deleted. delete does nothing else, notify tells them why, shush deletes everything they send, ban stops them using the bot and kick removes them from the group. A duration like 10min or 2h only goes with shush or ban, use 0 or leave it out for one with no end.");
                                continue;
                            }

                            setGroupSetting(chatId, "linkaction", action);
                            if (timed) {
                                setGroupSetting(chatId, "linkduration", duration);
                            }

                            const effects = {
                                delete: "Links get deleted and nothing else happens.",
                                notify: "Links get deleted and the bot tells the person why.",
                                shush: `Links get deleted and the person is shushed ${lasts()}.`,
                                ban: `Links get deleted and the person is banned from using the bot ${lasts()}.`,
                                kick: "Links get deleted and the person is removed from the group."
                            };
                            const blocking = getGroupSetting(chatId, "disablelinking") || getGroupSetting(chatId, "disablelinkingnosay");
                            await reply(sock, msg, `linkaction set to ${action}. ${effects[action]}${blocking ? "" : " Link blocking is off though, so turn it on with !mod disablelinking true."}`);
                            continue;
                        }

                        // ----------------------------
                        // !mod linkblocklist and !mod linkwhitelist <add|remove|clear> <domains>
                        // the whitelist is the exceptions list, those domains are never blocked
                        // ----------------------------

                        if (["linkblocklist", "linkwhitelist"].includes(setting.toLowerCase())) {
                            const listName = setting.toLowerCase();
                            const current = getGroupSetting(chatId, listName) || [];
                            const action = args[2]?.toLowerCase();

                            // no action just shows the list
                            if (!action) {
                                await reply(sock, msg, current.length ? `${listName}: ${current.join(", ")}` : `${listName} is empty`);
                                continue;
                            }

                            if (action === "clear") {
                                setGroupSetting(chatId, listName, []);
                                await reply(sock, msg, `${listName} cleared`);
                                continue;
                            }

                            const wanted = args.slice(3);
                            if ((action !== "add" && action !== "remove") || wanted.length === 0) {
                                await reply(sock, msg, `Usage: !mod ${listName} <add|remove|clear> <domain>`);
                                continue;
                            }

                            const next = [...current];
                            const done = [];
                            const skipped = [];
                            const invalid = [];

                            for (const entry of wanted) {
                                const domain = linkblock.cleanDomain(entry);
                                if (!domain) {
                                    invalid.push(entry);
                                    continue;
                                }

                                const at = next.indexOf(domain);
                                if (action === "add" && at === -1) {
                                    next.push(domain);
                                    done.push(domain);
                                } else if (action === "remove" && at !== -1) {
                                    next.splice(at, 1);
                                    done.push(domain);
                                } else {
                                    skipped.push(domain);
                                }
                            }

                            if (done.length > 0) {
                                setGroupSetting(chatId, listName, next);
                            }

                            const lines = [];
                            if (done.length > 0) {
                                lines.push(`${action === "add" ? "Added to" : "Removed from"} ${listName}: ${done.join(", ")}`);
                            }
                            if (skipped.length > 0) {
                                lines.push(`${action === "add" ? "Already in" : "Not in"} ${listName}: ${skipped.join(", ")}`);
                            }
                            if (invalid.length > 0) {
                                lines.push(`These do not look like domains: ${invalid.join(", ")}`);
                            }
                            await reply(sock, msg, lines.join("\n"));
                            continue;
                        }

                        // ----------------------------
                        // !mod warnenabled <true|false>
                        // turns the warn commands on or off in this group
                        // ----------------------------

                        if (setting === "warnenabled") {
                            // show the current value
                            if (args.length === 2) {
                                await reply(sock, msg, `warnenabled is currently ${getGroupSetting(chatId, "warntoggle")}`);
                                continue;
                            }

                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod warnenabled <true|false>");
                                continue;
                            }

                            setGroupSetting(chatId, "warntoggle", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? "warnenabled set to true. The warn commands are turned on."
                                    : "warnenabled set to false. The warn commands are turned off."
                            );
                            continue;
                        }

                        // ----------------------------
                        // !mod menudeletetime <0|15-60>
                        // how many seconds the !mod menu and the unknown setting list stay up before the bot deletes them, 0 keeps them
                        // ----------------------------

                        if (setting === "menudeletetime") {
                            // show the current value
                            if (args.length === 2) {
                                await reply(sock, msg, `menudeletetime is currently ${getGroupSetting(chatId, "menudeletetime")}. Use !mod menudeletetime <0|15-60>, 0 keeps the menu.`);
                                continue;
                            }

                            const value = Number(args[2]);
                            if (!Number.isInteger(value) || (value !== 0 && (value < 15 || value > 60))) {
                                await reply(sock, msg, "Usage: !mod menudeletetime <0|15-60>");
                                continue;
                            }

                            setGroupSetting(chatId, "menudeletetime", value);
                            await reply(
                                sock,
                                msg,
                                value === 0
                                    ? "menudeletetime set to 0. The !mod menu stays in the chat now."
                                    : `menudeletetime set to ${value}. The !mod menu and the setting list delete themselves after ${value} seconds.`
                            );
                            continue;
                        }

                        // ----------------------------
                        // !mod warnlimit <1-20>
                        // how many warnings someone can get before the bot does the warnaction
                        // ----------------------------

                        if (setting === "warnlimit") {
                            // show the current value
                            if (args.length === 2) {
                                await reply(sock, msg, `warnlimit is currently ${getGroupSetting(chatId, "warnlimit")}`);
                                continue;
                            }

                            const value = Number(args[2]);
                            if (!Number.isInteger(value) || value < 1 || value > 20) {
                                await reply(sock, msg, "Usage: !mod warnlimit <1-20>");
                                continue;
                            }

                            setGroupSetting(chatId, "warnlimit", value);
                            await reply(sock, msg, `warnlimit set to ${value}. People reach the limit at ${value} warnings.`);
                            continue;
                        }

                        // ----------------------------
                        // !mod warnaction <kick|ban|shush|notify> [duration]
                        // what the bot does when someone hits the warn limit. kick, ban, mute and notify can be used together, except mute and kick. a ban or a mute can have a time on it, 0 or no time means it never ends
                        // ----------------------------

                        if (setting === "warnaction") {
                            // show the current value
                            if (args.length === 2) {
                                const current = getGroupSetting(chatId, "warnaction");
                                const length = getGroupSetting(chatId, "warnbanduration");
                                const lasts = length ? `for ${extras.describeDuration(length)}` : "with no end";
                                await reply(sock, msg, `warnaction is currently ${current.join(" ")}${current.includes("ban") ? ` (the ban lasts ${lasts})` : ""}${current.includes("shush") ? ` (the shush lasts ${lasts})` : ""}`);
                                continue;
                            }

                            const usage = "Usage: !mod warnaction <kick|ban|shush|notify> [duration]\nkick, ban, shush and notify can be used together, for example !mod warnaction kick ban 2h, but shush can't go with kick. A duration is something like 2h, 90min or 1h30min (1 minute to 30 days) and only goes with ban or shush. Use 0 or leave it out for one with no end.";

                            // the actions come first, whatever is left over is the ban time
                            const picked = [];
                            let rest = args.slice(2);
                            while (rest.length && ["kick", "ban", "shush", "mute", "notify"].includes(rest[0].toLowerCase())) {
                                const word = rest[0].toLowerCase() === "mute" ? "shush" : rest[0].toLowerCase();
                                if (!picked.includes(word)) {
                                    picked.push(word);
                                }
                                rest = rest.slice(1);
                            }

                            if (!picked.length) {
                                await reply(sock, msg, usage);
                                continue;
                            }

                            if (picked.includes("shush") && picked.includes("kick")) {
                                await reply(sock, msg, "shush can't be used with kick, a kicked person has no messages left to delete.");
                                continue;
                            }

                            // only a ban or a mute takes a time, 0 means it never ends
                            let duration = 0;
                            if (rest.length) {
                                duration = picked.includes("ban") || picked.includes("shush") ? extras.parseBanTime(rest.join("")) : null;
                                if (duration === null) {
                                    await reply(sock, msg, usage);
                                    continue;
                                }
                            }

                            setGroupSetting(chatId, "warnaction", picked);
                            if (picked.includes("ban") || picked.includes("shush")) {
                                setGroupSetting(chatId, "warnbanduration", duration);
                            }

                            const effects = [];
                            if (picked.includes("kick")) {
                                effects.push("are removed from the group");
                            }
                            if (picked.includes("ban")) {
                                effects.push(duration ? `are banned from using the bot for ${extras.describeDuration(duration)}` : "are banned from using the bot until someone unbans them");
                            }
                            if (picked.includes("shush")) {
                                effects.push(duration ? `have their messages deleted for ${extras.describeDuration(duration)}` : "have their messages deleted until someone unmutes them");
                            }
                            if (picked.includes("notify")) {
                                effects.push("get a message");
                            }
                            await reply(sock, msg, `warnaction set to ${picked.join(" ")}. People who reach the limit ${effects.join(" and ")}.`);
                            continue;
                        }

                        // ----------------------------
                        // !mod warnexpiry <0-365>
                        // warnings older than this many days stop counting, 0 means they never expire
                        // ----------------------------

                        if (setting === "warnexpiry") {
                            // show the current value
                            if (args.length === 2) {
                                await reply(sock, msg, `warnexpiry is currently ${getGroupSetting(chatId, "warnexpiry")}`);
                                continue;
                            }

                            const value = Number(args[2]);
                            if (!Number.isInteger(value) || value < 0 || value > 365) {
                                await reply(sock, msg, "Usage: !mod warnexpiry <0-365>");
                                continue;
                            }

                            setGroupSetting(chatId, "warnexpiry", value);
                            await reply(
                                sock,
                                msg,
                                value === 0
                                    ? "warnexpiry set to 0. Warnings never expire."
                                    : `warnexpiry set to ${value}. Warnings expire after ${value} ${value === 1 ? "day" : "days"}.`
                            );
                            continue;
                        }

                        // ----------------------------
                        // !mod warncurses <0-50>
                        // how many deleted curse messages in the window before a warning, 0 means off
                        // ----------------------------

                        if (setting === "warncurses") {
                            const current = extras.curseSettings(chatId);
                            // show the current value
                            if (args.length === 2) {
                                await reply(sock, msg, current.limit === 0 ? "warncurses is currently 0 (off)." : `warncurses is currently ${current.limit}.`);
                                continue;
                            }

                            const value = Number(args[2]);
                            if (!Number.isInteger(value) || value < 0 || value > 50) {
                                await reply(sock, msg, "Usage: !mod warncurses <0-50>");
                                continue;
                            }

                            setGroupSetting(chatId, "warncurses", value);
                            await reply(
                                sock,
                                msg,
                                value === 0
                                    ? "warncurses is off. Deleted messages will not cause warnings."
                                    : `warncurses set to ${value}. People are warned when more than ${value} of their messages are deleted for cursing within ${current.minutes} ${current.minutes === 1 ? "minute" : "minutes"}.`
                            );
                            continue;
                        }

                        // ----------------------------
                        // !mod warncursestime <1-60>
                        // how many minutes the curse messages are counted over, it starts at someones first deleted message
                        // ----------------------------

                        if (setting === "warncursestime") {
                            const current = extras.curseSettings(chatId);
                            // show the current value
                            if (args.length === 2) {
                                await reply(sock, msg, `warncursestime is currently ${current.minutes} ${current.minutes === 1 ? "minute" : "minutes"}.`);
                                continue;
                            }

                            const value = Number(args[2]);
                            if (!Number.isInteger(value) || value < 1 || value > 60) {
                                await reply(sock, msg, "Usage: !mod warncursestime <1-60>");
                                continue;
                            }

                            setGroupSetting(chatId, "warncursestime", value);
                            const unit = value === 1 ? "minute" : "minutes";
                            await reply(sock, msg, `warncursestime set to ${value} ${unit}. The warncurses count is tracked within a window of ${value} ${unit} from a person's first deleted message.`);
                            continue;
                        }

                        // ----------------------------
                        // !mod linkexempt <true|false>
                        // lets group admins and trusted people post links even when linking is off
                        // ----------------------------

                        if (setting === "linkexempt") {
                            // Show current value
                            if (args.length === 2) {
                                await reply(sock, msg, `linkexempt is currently ${getGroupSetting(chatId, "linkexempt")}`);
                                continue;
                            }

                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod linkexempt <true|false>");
                                continue;
                            }

                            setGroupSetting(chatId, "linkexempt", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? "linkexempt set to true. Group admins and trusted users can post links."
                                    : "linkexempt set to false. Links from group admins and trusted users get deleted too."
                            );
                            continue;
                        }

                        // !mod aienabled [true|false] switches the ai on or off for this chat
                        if (setting === "aienabled") {
                            // no value given just flips whatever it is now
                            let value = !getGroupSetting(chatId, "toggleai");

                            if (args.length > 2) {
                                const wanted = args[2].toLowerCase();
                                if (!["true", "false"].includes(wanted)) {
                                    await reply(sock, msg, "Usage: !mod aienabled <true|false>, or !mod aienabled on its own to flip it.");
                                    continue;
                                }
                                value = wanted === "true";
                            }

                            setGroupSetting(chatId, "toggleai", value);
                            await reply(
                                sock,
                                msg,
                                value
                                    ? "aienabled set to true. The AI commands work in this chat again."
                                    : "aienabled set to false. The AI commands are switched off in this chat."
                            );
                            continue;
                        }

                        if (setting === "antispam") {
                            let value = !getGroupSetting(chatId, "antispam");

                            if (args.length > 2) {
                                const wanted = args[2].toLowerCase();
                                if (!["true", "false"].includes(wanted)) {
                                    await reply(sock, msg, "Usage: !mod antispam <true|false>, or !mod antispam on its own to flip it.");
                                    continue;
                                }
                                value = wanted === "true";
                            }

                            setGroupSetting(chatId, "antispam", value);
                            await reply(
                                sock,
                                msg,
                                value
                                    ? "antispam set to true. People who send too many messages too fast get their messages deleted and punished with the spamaction. I can only delete them if I am an admin."
                                    : "antispam set to false. Flooding is not checked in this chat."
                            );
                            continue;
                        }

                        if (setting === "spamaction") {
                            const usage = "Usage: !mod spamaction <delete|warn|shush> [duration]\ndelete only removes the flood, warn also gives a warning (!mod warnaction decides what happens at the limit), shush also deletes everything they send for a while. A duration like 10min or 2h only goes with shush, 0 means until someone unshushes them.";

                            if (args.length === 2) {
                                const current = getGroupSetting(chatId, "spamaction");
                                const length = getGroupSetting(chatId, "spamduration");
                                await reply(sock, msg, `spamaction is currently ${current}${current === "shush" ? ` (the shush lasts ${length ? extras.describeDuration(length) : "until someone unshushes them"})` : ""}`);
                                continue;
                            }

                            const action = args[2].toLowerCase() === "mute" ? "shush" : args[2].toLowerCase();
                            if (!["delete", "warn", "shush"].includes(action)) {
                                await reply(sock, msg, usage);
                                continue;
                            }

                            let duration = null;
                            if (args.length > 3) {
                                duration = action === "shush" ? extras.parseBanTime(args.slice(3).join("")) : null;
                                if (duration === null) {
                                    await reply(sock, msg, usage);
                                    continue;
                                }
                            }

                            setGroupSetting(chatId, "spamaction", action);
                            if (duration !== null) {
                                setGroupSetting(chatId, "spamduration", duration);
                            }

                            const length = getGroupSetting(chatId, "spamduration");
                            await reply(
                                sock,
                                msg,
                                action === "delete"
                                    ? "spamaction set to delete. Flood messages are deleted and nothing else happens."
                                    : action === "warn"
                                        ? "spamaction set to warn. Flood messages are deleted and the person gets a warning."
                                        : `spamaction set to shush. Flood messages are deleted and the person is shushed ${length ? `for ${extras.describeDuration(length)}` : "until someone unshushes them"}.`
                            );
                            continue;
                        }

                        if (setting === "badwordthreshold") {
                            if (!trusted) {
                                await reply(sock, msg, "You aren't trusted.");
                                continue;
                            }
                            const usage = `Usage: !mod badwordthreshold <0.5-0.99|default>\nHow sure the filter has to be before it deletes a message. Lower catches more but gets things wrong more often. The default is ${DEFAULT_BADWORD_THRESHOLD}.`;

                            if (args.length === 2) {
                                await reply(sock, msg, `badwordthreshold is currently ${badwordThreshold(chatId)}\n${usage}`);
                                continue;
                            }

                            const wanted = args[2].toLowerCase();
                            if (wanted === "default") {
                                setGroupSetting(chatId, "badwordthreshold", null);
                                await reply(sock, msg, `badwordthreshold is back to the default (${DEFAULT_BADWORD_THRESHOLD}).`);
                                continue;
                            }

                            const value = /^(0?\.\d+|1)$/.test(wanted) ? Number(wanted) : NaN;
                            if (!Number.isFinite(value) || value < 0.5 || value > 0.99) {
                                await reply(sock, msg, usage);
                                continue;
                            }

                            setGroupSetting(chatId, "badwordthreshold", value);
                            await reply(sock, msg, `badwordthreshold set to ${value}. Messages that score ${value} or higher get deleted when antibadword or antibadwordsay is on.`);
                            continue;
                        }

                        if (setting === "spamcounts") {
                            const kinds = ["messages", "stickers", "media"];
                            const usage = "Usage: !mod spamcounts <all|messages|stickers|media>, pick one or more, like !mod spamcounts messages stickers";
                            if (args.length === 2) {
                                await reply(sock, msg, `spamcounts is currently ${getGroupSetting(chatId, "spamcounts").join(", ")}\n${usage}`);
                                continue;
                            }
                            const picked = args.slice(2).join(" ").toLowerCase().split(/[\s,]+/).filter(Boolean);
                            const chosen = picked.includes("all")
                                ? kinds
                                : [...new Set(picked.map(word => ({ message: "messages", text: "messages", sticker: "stickers" })[word] || word))];
                            if (!chosen.length || chosen.some(kind => !kinds.includes(kind))) {
                                await reply(sock, msg, usage);
                                continue;
                            }
                            const ordered = kinds.filter(kind => chosen.includes(kind));
                            setGroupSetting(chatId, "spamcounts", ordered);
                            await reply(
                                sock,
                                msg,
                                `spamcounts set to ${ordered.length === kinds.length ? "all" : ordered.join(", ")}. Antispam only counts ${ordered.length === kinds.length ? "everything" : ordered.join(" and ")} now. Raid mode still counts everything.`
                            );
                            continue;
                        }

                        if (setting === "spammessages" || setting === "spamseconds") {
                            const name = setting.toLowerCase();
                            const isCount = name === "spammessages";
                            const [min, max] = isCount ? [2, 50] : [2, 120];
                            const now = extras.spamSettings(chatId);
                            const usage = isCount
                                ? `Usage: !mod spammessages <${min}-${max}|default>\nHow many messages one person can send inside the spamseconds window before it counts as spam.`
                                : `Usage: !mod spamseconds <${min}-${max}|default>\nHow long the window is, in seconds, for counting spammessages.`;

                            if (args.length === 2) {
                                await reply(sock, msg, `${name} is currently ${isCount ? now.count : now.seconds}\n${usage}`);
                                continue;
                            }

                            const wanted = args[2].toLowerCase();
                            if (wanted === "default") {
                                setGroupSetting(chatId, name, null);
                                const after = extras.spamSettings(chatId);
                                await reply(sock, msg, `${name} is back to the default (${isCount ? after.count : after.seconds}).`);
                                continue;
                            }

                            const value = /^\d+$/.test(wanted) ? Number(wanted) : NaN;
                            if (!Number.isInteger(value) || value < min || value > max) {
                                await reply(sock, msg, usage);
                                continue;
                            }

                            setGroupSetting(chatId, name, value);
                            const after = extras.spamSettings(chatId);
                            await reply(sock, msg, `${name} set to ${value}. Antispam now catches more than ${after.count} messages in ${after.seconds} seconds.`);
                            continue;
                        }

                        if (setting === "raidmode") {
                            const active = Boolean(getGroupSetting(chatId, "raidmode"));
                            let value = !active;

                            if (args.length > 2) {
                                const wanted = args[2].toLowerCase();
                                if (!["true", "false", "on", "off"].includes(wanted)) {
                                    await reply(sock, msg, "Usage: !mod raidmode <on|off>, or !mod raidmode on its own to flip it.");
                                    continue;
                                }
                                value = wanted === "true" || wanted === "on";
                            }

                            if (value === active) {
                                await reply(sock, msg, `raidmode is already ${active ? "on" : "off"}.`);
                                continue;
                            }

                            if (value) {
                                const slow = Number(getGroupSetting(chatId, "slowmode")) || 0;
                                setGroupSetting(chatId, "raidsaved", {
                                    slowmode: slow,
                                    disablelinking: Boolean(getGroupSetting(chatId, "disablelinking")),
                                    trustedonly: Boolean(getGroupSetting(chatId, "trustedonly"))
                                });
                                setGroupSetting(chatId, "slowmode", slow >= 10 ? slow : 10);
                                setGroupSetting(chatId, "disablelinking", true);
                                setGroupSetting(chatId, "trustedonly", true);
                                setGroupSetting(chatId, "raidmode", true);
                                const botAdmin = await isBotAdmin(chatId);
                                await reply(
                                    sock,
                                    msg,
                                    "raidmode is on. Slowmode is 10 seconds, links are blocked, flooding is checked strictly (3 messages in 5 seconds) and I only listen to admins and trusted people." +
                                    (botAdmin ? "" : " I am not a group admin, so I can't delete anything yet.") +
                                    "\nTurn it off with !mod raidmode off."
                                );
                                continue;
                            }

                            const saved = getGroupSetting(chatId, "raidsaved") || {};
                            setGroupSetting(chatId, "slowmode", Number(saved.slowmode) || 0);
                            setGroupSetting(chatId, "disablelinking", Boolean(saved.disablelinking));
                            setGroupSetting(chatId, "trustedonly", Boolean(saved.trustedonly));
                            setGroupSetting(chatId, "raidsaved", null);
                            setGroupSetting(chatId, "raidmode", false);
                            await reply(sock, msg, "raidmode is off. Slowmode, link blocking and trustedonly are back to how they were before.");
                            continue;
                        }

                        // !mod drunkmodeenabled [true|false] makes every reply in this chat come out drunk
                        if (setting === "drunkmodeenabled") {
                            // no value given just flips whatever it is now
                            let value = !getGroupSetting(chatId, "drunkmode");

                            if (args.length > 2) {
                                const wanted = args[2].toLowerCase();
                                if (!["true", "false"].includes(wanted)) {
                                    await reply(sock, msg, "Usage: !mod drunkmodeenabled <true|false>, or !mod drunkmodeenabled on its own to flip it.");
                                    continue;
                                }
                                value = wanted === "true";
                            }

                            setGroupSetting(chatId, "drunkmode", value);
                            await reply(
                                sock,
                                msg,
                                value
                                    ? "drunkmodeenabled set to true. The bot is drunk in this chat now."
                                    : "drunkmodeenabled set to false. The bot is sober again."
                            );
                            continue;
                        }

                        if (setting === "antibadwordreport") {
                            if (args.length === 2) {
                                await reply(sock, msg, `antibadwordreport is currently ${getGroupSetting(chatId, "antibadwordreport")}`);
                                continue;
                            }

                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod antibadwordreport <true|false>");
                                continue;
                            }

                            setGroupSetting(chatId, "antibadwordreport", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? "antibadwordreport set to true. The deletion message now tells people to contact the group admin if it was a mistake."
                                    : "antibadwordreport set to false. The deletion message no longer mentions contacting the group admin."
                            );
                            continue;
                        }

                        // ----------------------------
                        // !mod edgypresetenabled <true|false>
                        // lets this group pick the edgy preset for !ai setpersonality, it is off until someone turns it on
                        // ----------------------------

                        if (setting === "edgypresetenabled") {
                            // Show current value
                            if (args.length === 2) {
                                await reply(sock, msg, `edgypresetenabled is currently ${getGroupSetting(chatId, "edgypreset")}`);
                                continue;
                            }

                            const value = args[2].toLowerCase();
                            if (!["true", "false"].includes(value)) {
                                await reply(sock, msg, "Usage: !mod edgypresetenabled <true|false>");
                                continue;
                            }

                            setGroupSetting(chatId, "edgypreset", value === "true");
                            await reply(
                                sock,
                                msg,
                                value === "true"
                                    ? "edgypresetenabled set to true. The edgy preset can now be chosen with !ai setpersonality preset edgy."
                                    : "edgypresetenabled set to false. The edgy preset can no longer be chosen in this group. A personality that is already set stays until it is reset with !ai setpersonality reset."
                            );
                            continue;
                        }

                        if (setting === "gametimer") {
                            if (args.length === 2) {
                                const current = getGroupSetting(chatId, "gametimer");
                                await reply(
                                    sock,
                                    msg,
                                    current
                                        ? "gametimer is currently " + current + " seconds"
                                        : "gametimer is currently off, games use their normal time"
                                );
                                continue;
                            }

                            const raw = args[2].toLowerCase();
                            if (raw === "off") {
                                setGroupSetting(chatId, "gametimer", null);
                                await reply(sock, msg, "gametimer is off. Games use their normal time again.");
                                continue;
                            }

                            const seconds = Number(raw);
                            if (!Number.isInteger(seconds) || seconds < 10 || seconds > 3600) {
                                await reply(sock, msg, "Usage: !mod gametimer <10-3600 seconds|off>");
                                continue;
                            }

                            setGroupSetting(chatId, "gametimer", seconds);
                            await reply(
                                sock,
                                msg,
                                "gametimer set to " + seconds + " seconds. Games in this group use it unless a time is given when starting one."
                            );
                            continue;
                        }

                        // ----------------------------
                        // Unknown setting
                        // ----------------------------

                        await replyTemporary(
                            sock,
                            msg,
                            [
                                "Unknown mod setting.",
                                "",
                                "Available settings:",
                                ...help.modSettings(customcommands.onEverywhere()).filter(line => !line.startsWith("helpmenuenabled") || Math.random() < 0.3)
                            ].join("\n"),
                            getGroupSetting(chatId, "menudeletetime")
                        );
                    }

                    if (text === "!blacklist" || text.startsWith("!blacklist ")) {
                        if (!trusted) {
                            await reply(sock, msg, "You aren't trusted.");
                            continue;
                        }

                        await reply(sock, msg, extras.blacklistCommand(chatId, text.trim().split(/\s+/).slice(1)));
                        continue;
                    }

                    // ----------------------------------------------------
                    // !special
                    // this command is only available ONLY to trusted users, and has a lot of special features that we don't talk about :>
                    // aka a shit ton of subcommands
                    // ----------------------------------------------------
                    if (
                        text === "!commhelper" ||
                        text.startsWith("!commhelper ")
                    ) {
                        if (!trusted) {
                            await reply(sock, msg, "You aren't trusted.");
                            continue;
                        }

                        try {
                            await handleCommunityHelperCommand(
                                msg,
                                senderJid,
                                text
                            );
                        } catch (error) {
                            log.error("community", "Community helper error:", error);
                            await reply(
                                sock,
                                msg,
                                "The community helper could not load this community."
                            );
                        }
                    }

                    else if (
                        text.startsWith("!special")
                    ) {

                        if (!trusted) {

                            await reply(
                                sock,
                                msg,
                                "You aren't trusted."
                            );

                            continue;
                        }
                        // if no subcommand is given, show the list of subcommands
                        const args =
                            text
                                .trim()
                                .split(/\s+/);
                        
                        if (args.length === 1) {
                            await reply(
                                sock,
                                msg,
                                [
                                    "Special commands:",
                                    "",
                                    "join <group invite link> - Join a group via invite link",
                                    "leave <group id> - Leave a group by ID",
                                    "listgroups - List all groups the bot is in",
                                    "debug - Dump message, group, identity, and config details",
                                    "forceban <add|remove|list> [number] - Ban a phone number from using the bot everywhere",
                                    "kickfrom <group id> <number> - Remove a number from a group the bot is in",
                                    "sendmessage <group id or name> <message> - Send a message to a group the bot is in",
                                    "addmember <phone number> - Add a number to the group you run this in",
                                    "stopdeletions - Stop deleting right away and forget every message still waiting to be deleted, in every group",
                                    "resetaimodel [model] - Put every chat back on the default ai model, or on one model",
                                    "setttsdefault <local|nolocal> - Pick whether !tts and !ai -voice use the bot's own voices or Fish Audio first, for the whole bot",
                                    "imagegen <true|false|toggle> - Turn image generation (!ai imagine) on or off for the whole bot",
                                    "aicontrol <true|false|toggle> - Let the ai run bot commands for people in groups, for the whole bot",
                                    "ailoop <true|false|toggle> - Let commands the ai runs use the ai again (up to 25 levels), needs aicontrol",
                                    "customcommands <true|false|toggle> - Turn custom commands (!cmd) on or off in every group",
                                    "toggleeastereggs - Turn the easter eggs on or off in the group you run this in",
                                    "forceeastereggs <duration|off> - Make every easter egg fire in the group you run this in, for testing",
                                    "casinodefbal <amount> - Set how many points new casino players start with",
                                    "resetcasinobal - Put everyone's casino balance back to the starting amount (!casino resetpts @user does just one person)",
                                    "casinointrestrate <percent> - Set the interest on new casino loans, added every 12 hours",
                                    "casinosaverate <percent> - Set the interest on new casino savings, added every 3 hours",
                                ].join("\n")
                            );

                            continue;
                        }
                        // subcommand is the second argument
                        const subcommand =
                            args[1];

                        if (subcommand === "commhelper") {
                            if (!isGroup) {
                                await reply(
                                    sock,
                                    msg,
                                    "!special commhelper must be run in a community group."
                                );
                                continue;
                            }

                            try {
                                await sendCommunityHelper(
                                    senderJid,
                                    chatId
                                );
                                await reply(
                                    sock,
                                    msg,
                                    "I sent you a DM with the community group controls."
                                );
                            } catch (error) {
                                log.error("community", "Error starting community helper:", error);
                                await reply(
                                    sock,
                                    msg,
                                    "This group is not a community, or its linked groups could not be loaded."
                                );
                            }
                        } else if (subcommand === "join") {
                            const inviteLink =
                                args[2];

                            if (!inviteLink) {
                                await reply(
                                    sock,
                                    msg,
                                    "Usage: !special join <group invite link>"
                                );
                                continue;
                            }

                            try {
                                const code = inviteLink.replace("https://chat.whatsapp.com/", "");
                                const result =
                                    await sock.groupAcceptInvite(code);
                                
                                // Fetch the group metadata to get the subject (name)
                                const groupMetadata = await sock.groupMetadata(result);
                                const groupName = groupMetadata.subject;
                                await reply(
                                    sock,
                                    msg,
                                    `Joined group: ${groupName} (${result})`
                                );
                            } catch (error) {
                                log.error("group", "Error joining group:", error);
                                await reply(
                                    sock,
                                    msg,
                                    "Failed to join group. Make sure the invite link is valid."
                                );
                            }
                        } else if (subcommand === "leave") {
                            const groupId =
                                args[2] || msg.key.remoteJid;

                            if (!groupId || !groupId.endsWith("@g.us")) {
                                await reply(
                                    sock,
                                    msg,
                                    "Usage: !special leave <group id> or run it inside the group you want to leave."
                                );
                                continue;
                            }

                            try {
                                const groupMetadata = await sock.groupMetadata(groupId);
                                const groupName = groupMetadata.subject || groupId;

                                await sock.sendMessage(
                                    groupId,
                                    { text: `Leaving group: ${groupName} (${groupId})` }
                                );

                                await sock.groupLeave(groupId);
                            } catch (error) {
                                log.error("group", "Error leaving group:", error);
                                await reply(
                                    sock,
                                    msg,
                                    "Failed to leave group. Make sure the group ID is valid."
                                );
                            }
                        } else if (subcommand === "listgroups") {
                            try {
                                const groups =
                                    await sock.groupFetchAllParticipating();
                                
                                // Convert the groups object to an array of group names and IDs
                                const groupList = Object.values(groups).map(group => `${group.subject} (${group.id})`);
                                // get all config values for the groups and append them to the list
                                const groupListWithConfig = groupList.map(group => {
                                    const groupId = group.match(/\(([^)]+)\)$/)[1]; // extract the group ID from the string
                                    const antibadword = modValue(groupId, "antibadword");
                                    const antibadwordsay = modValue(groupId, "antibadwordsay");
                                    const badwordlog = getGroupSetting(groupId, "badwordlog");
                                    const isEnabled = getEnabledGroups().includes(groupId);
                                    return `${group} - antibadword: ${antibadword}, antibadwordsay: ${antibadwordsay}, badwordlog: ${badwordlog}, enabled: ${isEnabled}`;
                                });
                                await reply(
                                    sock,
                                    msg,
                                    groupListWithConfig.length
                                        ? groupListWithConfig.join("\n")
                                        : "No groups found."
                                );
                            } catch (error) {
                                log.error("group", "Error listing groups:", error);
                                await reply(
                                    sock,
                                    msg,
                                    "Failed to list groups."
                                );
                            }
                        
                        } else if (subcommand === "debug") {
                            const contextInfo =
                                msg.message?.extendedTextMessage?.contextInfo ||
                                msg.message?.imageMessage?.contextInfo ||
                                msg.message?.videoMessage?.contextInfo ||
                                msg.message?.stickerMessage?.contextInfo ||
                                msg.message?.audioMessage?.contextInfo;

                            let groupMetadata = null;
                            let groupMetadataError = null;

                            if (isGroup) {
                                try {
                                    groupMetadata = await sock.groupMetadata(chatId);
                                } catch (error) {
                                    groupMetadataError = {
                                        name: error.name,
                                        message: error.message,
                                        stack: error.stack
                                    };
                                }
                            }

                            const debugData = {
                                command: {
                                    text,
                                    args,
                                    subcommand
                                },
                                message: msg,
                                messageKey: msg.key,
                                messageContent: msg.message,
                                messageContextInfo: msg.message?.messageContextInfo,
                                quotedContextInfo: contextInfo,
                                extractedText: text,
                                sender: {
                                    participant: senderPN,
                                    participantAlt: senderLID,
                                    remoteJid: chatId,
                                    fromMe: msg.key.fromMe,
                                    trusted,
                                    groupAdmin
                                },
                                bot: {
                                    user: sock.user,
                                    id: sock.user?.id,
                                    lid: sock.user?.lid
                                },
                                chat: {
                                    id: chatId,
                                    isGroup,
                                    enabled: isGroup ? isGroupEnabled(chatId) : null,
                                    currentSettings: isGroup ? getEffectiveSettings(chatId) : null,
                                    groupMetadata,
                                    groupMetadataError
                                },
                                config: getConfigSnapshot()
                            };

                            const seen = new WeakSet();
                            const serializedDebugData = JSON.stringify(
                                debugData,
                                (key, value) => {
                                    if (typeof value === "bigint") {
                                        return `${value}n`;
                                    }

                                    if (Buffer.isBuffer(value)) {
                                        return {
                                            type: "Buffer",
                                            data: value.toString("base64")
                                        };
                                    }

                                    if (value instanceof Error) {
                                        return {
                                            name: value.name,
                                            message: value.message,
                                            stack: value.stack
                                        };
                                    }

                                    if (value && typeof value === "object") {
                                        if (seen.has(value)) {
                                            return "[Circular]";
                                        }

                                        seen.add(value);
                                    }

                                    return value;
                                },
                                2
                            );

                            const debugChunks = serializedDebugData.match(/[\s\S]{1,6000}/g) || ["{}"];

                            for (const [index, chunk] of debugChunks.entries()) {
                                await reply(
                                    sock,
                                    msg,
                                    `SPECIAL DEBUG ${index + 1}/${debugChunks.length}\n${chunk}`
                                );
                            }
                        } else if (subcommand === "delete") {
                            const contextInfo =
                                msg.message?.extendedTextMessage?.contextInfo ||
                                msg.message?.imageMessage?.contextInfo ||
                                msg.message?.videoMessage?.contextInfo ||
                                msg.message?.stickerMessage?.contextInfo ||
                                msg.message?.audioMessage?.contextInfo;

                            const quotedId = contextInfo?.stanzaId || contextInfo?.quotedMessage?.stanzaId || contextInfo?.messageID;
                            const quotedParticipant = contextInfo?.participant || contextInfo?.quotedParticipant;
                            const quotedRemoteJid = contextInfo?.remoteJid || msg.key.remoteJid;

                            log.info("delete", "[SPECIAL DELETE DEBUG]", {
                                remoteJid: msg.key.remoteJid,
                                quotedId,
                                quotedParticipant,
                                quotedRemoteJid,
                                contextInfo,
                                botId: sock.user?.id,
                                botLid: sock.user?.lid,
                                messageKeys: Object.keys(msg.message || {})
                            });

                            if (!quotedId) {
                                await reply(
                                    sock,
                                    msg,
                                    "Usage: reply to one of my messages with !special delete"
                                );
                                continue;
                            }

                            const normalizeJid = (jid) => {
                                if (!jid || typeof jid !== "string") {
                                    return "";
                                }

                                return jid
                                    .trim()
                                    .toLowerCase()
                                    .replace(/:\d+(?=@)/, "");
                            };

                            const botCandidateJids = [
                                sock.user?.id,
                                sock.user?.lid,
                                sock.user?.id?.split(":")[0] + "@s.whatsapp.net",
                                sock.user?.id?.split(":")[0] + "@lid",
                                sock.user?.lid?.split(":")[0] + "@lid",
                                sock.user?.lid?.split(":")[0] + "@s.whatsapp.net"
                            ]
                                .map(normalizeJid)
                                .filter(Boolean);

                            const normalizedQuotedParticipant = normalizeJid(quotedParticipant);
                            const normalizedQuotedRemote = normalizeJid(quotedRemoteJid);
                            const normalizedQuotedIds = new Set([
                                normalizedQuotedParticipant,
                                normalizedQuotedRemote,
                                normalizeJid(contextInfo?.participant),
                                normalizeJid(contextInfo?.remoteJid)
                            ].filter(Boolean));
                            const normalizedBotIds = new Set(botCandidateJids);

                            const isBotQuotedMessage =
                                [...normalizedBotIds].some((botId) => normalizedQuotedIds.has(botId)) ||
                                contextInfo?.fromMe === true ||
                                quotedParticipant === sock.user?.id ||
                                quotedParticipant === sock.user?.lid ||
                                quotedParticipant?.split(":")[0] === sock.user?.id?.split(":")[0] ||
                                quotedRemoteJid === sock.user?.id ||
                                quotedRemoteJid === sock.user?.lid;

                            log.info("delete", "[SPECIAL DELETE DEBUG] isBotQuotedMessage =", isBotQuotedMessage);

                            if (!isBotQuotedMessage) {
                                await reply(
                                    sock,
                                    msg,
                                    "I can only delete one of my own messages."
                                );
                                continue;
                            }

                            try {
                                await sock.sendMessage(
                                    msg.key.remoteJid,
                                    {
                                        delete: {
                                            remoteJid: msg.key.remoteJid,
                                            fromMe: true,
                                            id: quotedId,
                                            participant: quotedParticipant || msg.key.participant || sock.user?.id
                                        }
                                    }
                                );
                            } catch (error) {
                                log.error("delete", "Error deleting bot message:", error);
                                await reply(
                                    sock,
                                    msg,
                                    "Failed to delete that message."
                                );
                            }
                        } else if (subcommand === "forceban") {
                            await reply(sock, msg, extras.forceBanCommand(args.slice(2)));
                        } else if (subcommand === "casinodefbal") {
                            const raw = args[2];
                            if (!raw) {
                                await reply(sock, msg, `New casino players start with ${casino.startPoints().toLocaleString("en-US")} points. Usage: !special casinodefbal <0-1000000>`);
                                continue;
                            }
                            if (!/^\d{1,7}$/.test(raw) || Number(raw) > 1000000) {
                                await reply(sock, msg, "Usage: !special casinodefbal <0-1000000>");
                                continue;
                            }
                            casino.setStartPoints(Number(raw));
                            await reply(sock, msg, `New casino players now start with ${Number(raw).toLocaleString("en-US")} points. Anyone who already has a balance keeps it.`);
                        } else if (subcommand === "casinointrestrate" || subcommand === "casinointerestrate") {
                            const raw = args[2];
                            if (!raw) {
                                await reply(sock, msg, `New casino loans get ${casino.interestRate()}% interest every 12 hours. Usage: !special casinointrestrate <0-100>`);
                                continue;
                            }
                            const rate = Number(raw.replace(/%$/, ""));
                            if (!/^\d{1,3}(\.\d{1,2})?%?$/.test(raw) || !(rate >= 0 && rate <= 100)) {
                                await reply(sock, msg, "Usage: !special casinointrestrate <0-100>, for example 5 or 2.5");
                                continue;
                            }
                            casino.setInterestRate(rate);
                            await reply(sock, msg, `New casino loans now get ${rate}% interest every 12 hours. Loans people already have keep the rate they got.`);
                        } else if (subcommand === "casinosaverate") {
                            const raw = args[2];
                            if (!raw) {
                                await reply(sock, msg, `New casino savings get ${casino.saveRate()}% interest every 3 hours. Usage: !special casinosaverate <0-100>`);
                                continue;
                            }
                            const rate = Number(raw.replace(/%$/, ""));
                            if (!/^\d{1,3}(\.\d{1,2})?%?$/.test(raw) || !(rate >= 0 && rate <= 100)) {
                                await reply(sock, msg, "Usage: !special casinosaverate <0-100>, for example 1 or 0.5");
                                continue;
                            }
                            casino.setSaveRate(rate);
                            await reply(sock, msg, `New casino savings now get ${rate}% interest every 3 hours. Savings people already have keep the rate they got.`);
                        } else if (subcommand === "resetcasinobal") {
                            await reply(sock, msg, casino.resetAllCommand(msg, args.slice(2)));
                        } else if (subcommand === "toggleeastereggs") {
                            if (!isGroup) {
                                await reply(sock, msg, "!special toggleeastereggs must be run in a group.");
                                continue;
                            }

                            const eggsOn = getGroupSetting(chatId, "eastereggs") === false;
                            setGroupSetting(chatId, "eastereggs", eggsOn);
                            await reply(sock, msg, `Easter eggs are now ${eggsOn ? "on" : "off"} in this group.`);
                        } else if (subcommand === "forceeastereggs") {
                            if (!isGroup) {
                                await reply(sock, msg, "!special forceeastereggs must be run in a group.");
                                continue;
                            }

                            const wanted = args.slice(2).join("");
                            if (wanted.toLowerCase() === "off") {
                                eggs.force(chatId, 0);
                                await reply(sock, msg, "Forced easter eggs are off in this group.");
                                continue;
                            }

                            const length = extras.parseBanTime(wanted);
                            if (!length || length > 24 * 60 * 60 * 1000) {
                                await reply(sock, msg, "Usage: !special forceeastereggs <duration|off>, for example 10m or 2h. The most is 24h.");
                                continue;
                            }

                            eggs.force(chatId, length);
                            await reply(
                                sock,
                                msg,
                                `Every easter egg will fire in this group for ${extras.describeDuration(length)}. Use !special forceeastereggs off to stop early.` +
                                    (getGroupSetting(chatId, "eastereggs") === false ? " Easter eggs are turned off here though, so use !special toggleeastereggs first." : "")
                            );
                        } else if (subcommand === "stopdeletions") {
                            const dropped = antiban.stopDeletions();
                            log.info("mod", `Stopped all deletions, ${dropped} were waiting`);
                            await reply(sock, msg, `Stopped${dropped ? `, ${dropped} message${dropped === 1 ? "" : "s"} won't get deleted` : ""}. New deletions still work.`);
                        } else if (subcommand === "setttsdefault") {
                            await reply(sock, msg, aitools.ttsDefaultCommand(args[2]));
                        } else if (subcommand === "imagegen") {
                            await reply(sock, msg, aitools.imagegenCommand(args[2]));
                        } else if (subcommand === "aicontrol") {
                            await reply(sock, msg, aitools.aiControlCommand(args[2]));
                        } else if (subcommand === "customcommands") {
                            await reply(sock, msg, customcommands.everywhereCommand(args[2]));
                        } else if (subcommand === "ailoop") {
                            await reply(sock, msg, aitools.aiLoopCommand(args[2]));
                        } else if (subcommand === "resetaimodel") {
                            await reply(sock, msg, aitools.resetAllChatModels(args[2]));
                        } else if (subcommand === "addmember") {
                            // adds a number to the group this is run in
                            await extras.addMember(sock, msg, { chatId, isGroup, number: args.slice(2).join("") });
                        } else if (subcommand === "sendmessage") {
                            const rest = text.replace(/^!special\s+sendmessage\s*/, "");
                            const quoted = rest.match(/^["'“‘](.+?)["'”’]\s+([\s\S]+)$/);
                            const parts = quoted || rest.match(/^(\S+)\s+([\s\S]+)$/);
                            if (!parts) {
                                await reply(sock, msg, "Usage: !special sendmessage <group id or name> <message>. Put the name in quotes if it has spaces, like !special sendmessage \"My Group\" hello");
                            } else {
                                const target = parts[1].trim();
                                const body = parts[2].trim();
                                try {
                                    const groups = Object.values(await sock.groupFetchAllParticipating());
                                    const matches = target.endsWith("@g.us")
                                        ? groups.filter(group => group.id === target)
                                        : groups.filter(group => (group.subject || "").trim().toLowerCase() === target.toLowerCase());
                                    if (!matches.length) {
                                        await reply(sock, msg, `I couldn't find a group called "${target}". Check !special listgroups.`);
                                    } else if (matches.length > 1) {
                                        await reply(sock, msg, `More than one group is called "${target}", so use the group id instead. You can get it from !special listgroups.`);
                                    } else {
                                        const sender = msg.pushName || String(senderJid || "").split("@")[0].split(":")[0] || "someone";
                                        await sock.sendMessage(matches[0].id, { text: `${body}\n\nfrom ${sender}` });
                                        await reply(sock, msg, `Sent to ${matches[0].subject}.`);
                                    }
                                } catch (error) {
                                    log.error("group", "Error sending a special message:", error);
                                    await reply(sock, msg, "That didn't work. Make sure the bot is in that group.");
                                }
                            }
                        } else if (subcommand === "kickfrom") {
                            // one time thing, kicks a number out of a group the bot is in. get the group id from !special listgroups
                            const groupId = args[2] || "";
                            const number = String(args[3] || "").replace(/\D/g, "");
                            if (!groupId.endsWith("@g.us") || !number) {
                                await reply(sock, msg, "Usage: !special kickfrom <group id> <phone number>");
                            } else {
                                try {
                                    // look the person up in the group first, some groups use lid ids instead of phone numbers
                                    const metadata = await sock.groupMetadata(groupId);
                                    const member = metadata.participants.find(p =>
                                        [p.id, p.lid, p.phoneNumber, p.jid].some(x => x && String(x).split("@")[0].split(":")[0] === number)
                                    );
                                    if (!member) {
                                        await reply(sock, msg, "I couldn't find that number in that group.");
                                    } else {
                                        const results = await sock.groupParticipantsUpdate(groupId, [member.id], "remove");
                                        const status = String(results?.[0]?.status || "200");
                                        await reply(sock, msg, status === "200" ? `Removed ${number} from ${metadata.subject}.` : `That didn't work (status ${status}). The bot has to be an admin in that group.`);
                                    }
                                } catch (error) {
                                    await reply(sock, msg, "That didn't work. The bot has to be an admin in that group, and the group id has to be right.");
                                }
                            }
                        } else if (subcommand.startsWith("welcome")) {
                            if (!isGroup) {
                                await reply(
                                    sock,
                                    msg,
                                    "!special welcome can only be used in groups."
                                );
                                continue;
                            }

                            // Send a mock welcome message with the user being the sender, unless there is a mention/user specified.
                            const mockSenderJid =
                                msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] ||
                                msg.key.participant ||
                                msg.key.remoteJid;
                            const welcomeMsgTemplate = getGroupSetting(chatId, "welcomeMsg");

                            sendWelcomeMessage(
                                sock,
                                chatId,
                                [mockSenderJid],
                                welcomeMsgTemplate
                            );
                            await reply(
                                sock,
                                msg,
                                "Sent a mock welcome message."
                            );
                        } else if (
                            subcommand === "tag"
                        ) {
                            if (!isGroup) {
                                await reply(
                                    sock,
                                    msg,
                                    "You can only tag group chats."
                                );
                                continue;
                            }
                            const action = args[2];
                            const tagName = args[3]?.trim();
                            let existingTags = getGroupSetting(chatId,"tags");
                            if (!existingTags) {
                                existingTags = [];
                            }
                            if (!tagName) {
                                await reply(
                                    sock,
                                    msg,
                                    "Did you forget the actual tag?"
                                );
                                continue;
                            }
                            if (action === "add") {
                                if (existingTags.includes(tagName)) {
                                        await reply(
                                            sock,
                                            msg,
                                            `This group is already tagged with "${tagName}"!`
                                        );
                                        continue;
                                    }
                                existingTags.push(tagName);
                                await reply(
                                    sock,
                                    msg,
                                    `This group chat has been tagged with "${tagName}"`
                                )
                            } else if (action === "remove") {
                                if (!existingTags.includes(tagName)) {
                                    await reply(
                                        sock,
                                        msg,
                                        `This group chat is not tagged with "${tagName}", unable to remove.`
                                    );
                                } else {
                                    let tagIndex = existingTags.indexOf(tagName);
                                    if (tagIndex !== -1) {
                                        existingTags.splice(tagIndex,1);
                                        await reply(
                                            sock,
                                            msg,
                                            `Removed ${tagName} tag from the group.`
                                        )
                                    } else {
                                        await reply(
                                            sock,
                                            msg,
                                            "The code reached a literal impossible state. Congratulate yourself, I guess. Nothing happened to the tags, just saying."
                                        )
                                    }
                                }
                            } else {
                                await reply(
                                    sock,
                                    msg,
                                    "Unknown tag action. You can only \"add\", and \"remove\"."
                                )
                            }
                            setGroupSetting(chatId,"tags",existingTags)
                        } else {
                            await reply(
                                sock,
                                msg,
                                "Unknown special subcommand. Available: join, leave, listgroups, debug, delete, stopdeletions, forceban, kickfrom, sendmessage, tag"
                            );
                        }
                    }
                    


                } catch (error) {

                    log.error("msg",
                        "Error processing message:",
                        error
                    );
                } finally {
                    await eggs.finish(sock, msg);
                }
            }
        }
    );
};


// ============================================================
// Start
// ============================================================

// Load the storage backend (file by default; mysql, mariadb,
// redis, postgres or supabase via STORAGE_BACKEND/STORAGE_URL)
// before connecting, so config data is ready when messages
// arrive.
require("./storage")
    .initStorage()
    .then(startSock)
    .catch(error => {
        log.error("storage", "Storage init failed:", error);
        process.exit(1);
    });
