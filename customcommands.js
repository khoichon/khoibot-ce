const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { createHash, randomBytes } = require("node:crypto");
const { decryptPollVote, generateMessageIDV2 } = require("baileys");
const aiactions = require("./aiactions.js");
const aitools = require("./aitools.js");
const antiban = require("./antiban.js");
const extras = require("./extras.js");
const groupstats = require("./groupstats.js");
const lockdown = require("./lockdown.js");
const media = require("./scriptmedia.js");
const { keepBrokenCopy } = require("./backup.js");
const { CATEGORIES } = require("./help.js");
const { communityOf, getGroupSetting, isGroupEnabled, isTrusted, replaceEverywhere } = require("./config.js");
const { hasSlur, hasPorn, hasSwear, normalizeText } = require("./moderation.js");
const { parse, runBlock, cleanSource, describeError, Thing, ScriptError, LimitError, SHORTEST_EVERY, LONGEST_EVERY } = require("./script.js");
const { scriptGuide, scriptHelp } = require("./scriptdocs.js");
const { gameFunctions } = require("./scriptgames.js");
const { PACKS } = require("./scriptpacks.js");
const { parseTime, partsOf, readDuration, secondsAt } = require("./scripttime.js");
const { reply } = require("./utils.js");
const { writeBehind } = require("./writebehind.js");
const { log, nameFor, describeGroup, mediaLabel } = require("./logging.js");

const STATE_FILE = process.env.CUSTOMCOMMANDS_STATE_FILE || path.join(__dirname, "customcommands-state.json");

const MAX_EFFECTS = { reply: 3, react: 3, run: 3, edit: 3, delete: 3, pin: 1, poll: 1, ask: 5, ai: 1, fact: 1, tts: 1, picture: 1, remind: 3, post: 1, dm: 1, emit: 3 };
const MAX_PINGS = 5;
const MAX_SCHEDULES = 5;
const MAX_TAGS = 10;
const MAX_SENT = 100;
const MAX_POLLS = 20;
const MAX_FIRED = 3;
const MAX_WAITS = 5;
const MAX_WAITING = 5;
const LONGEST_WAIT = 60;
const MAX_REMINDERS = 5;
const MAX_CHAIN = 3;
const MEDIA_COOLDOWN_MS = 10 * 1000;
const FACT_COOLDOWN_MS = 10 * 1000;
const OUTSIDE_COOLDOWN_MS = 60 * 1000;
const AI_SYSTEM = "You answer inside a small custom command in a WhatsApp group chat. Keep it short, in plain text with no markdown, and only give the answer itself.";
const GEN_SYSTEM = `You write scripts for custom commands in a WhatsApp group chat, in a small language that looks like python but isn't. Only use what's described below, nothing else from python exists.

- Every line goes under a trigger. Pick the one trigger that fits and only add more if they asked for it. It's cmd name: unless they want it to go off when someone says something, at a certain time, when someone joins or leaves, or when someone pings (tags) people. That's on ping admin:, on ping trusted:, on ping member: or on ping all: for anyone, never cmd with is_admin. When they ping you, the bot, it's on mention: instead.
- caller is whoever sent it. target is whoever they tagged or replied to, or None if they didn't, so check it first with if not target:. Never set caller or target yourself, and never look for the tag in text.
- text is what they wrote after the command and args is the same thing as a list of words. quoted is the message they replied to, or None, and quote_text() is what it says.
- get_user(key, 0) and set_user(key, value) save things for caller. For someone else put them last in both, like get_user(key, 0, target) and set_user(key, value, target). get_group and set_group are for the whole group. Use give_money and take_money for coins.
- pinged is whoever got pinged, and only on ping has it. on ping admin: already checks that they're an admin, so don't check again. caller is the one who pinged them.
- weekday() gives the name of the day, like Tuesday.
- Do just what was asked, with no extra rules or limits, in as few lines as you can. Keep what it says short and casual.
- Give only the script, with no explanation and no comments.
- Scripts can't delete other people's messages, kick, mute, warn or ban people for what they say, make people admins, change the group, look things up online, or see edited and deleted messages. If what they want needs that or anything else that isn't below, don't write a script that does something else instead, or one that only says it can't. Answer with only CAN'T: and a short reason. Everything else is fine, so write the script.

The examples from here on only show how the language looks. Don't copy what they do or say, write what was asked for.

Someone asks for flip: flip a coin
cmd flip:
    reply(f"it's {coinflip()}")

Someone asks for coffee: count how many coffees I've had
cmd coffee:
    count = get_user("coffees", 0) + 1
    set_user("coffees", count)
    reply(f"that's {count} coffees, {caller}")

Someone asks for pizza: when someone says pizza ask for a slice
on "pizza":
    reply(f"save me a slice {caller}")

Someone asks for homework: use the ai to check if what I write is about school, true or false
cmd homework:
    answer = ai(f"Is this about school? Only say true or false: {text}") or "false"
    if "true" in answer.lower():
        reply("back to work")
    else:
        reply("carry on")

Someone asks for rain: when someone says rain, get the ai to check if they mean the weather, and say bring an umbrella if it's true
on "rain":
    answer = ai(f"Is this about the weather? Only say true or false: {text}") or "false"
    if "true" in answer.lower():
        reply("bring an umbrella")

Someone asks for bell: when someone pings a trusted user, ring a bell for them and count the rings
on ping trusted:
    rings = get_user("rings", 0, pinged) + 1
    set_user("rings", rings, pinged)
    reply(f"ding ding {pinged}, {caller} wants you, that's {rings} rings")

Someone asks for hush: mute people who say lol
CAN'T: scripts can't mute people

Someone asks for news: tell me what's in the news today
CAN'T: scripts can't look things up online

Someone asks for facts: send a random fact every 6 hours
every "6h":
    reply(random_fact() or "no fact this time")

Someone asks for praise: say something nice about whoever I tag
cmd praise:
    if not target:
        reply("tag someone first")
        return
    reply(f"{target} is {choice(['a legend', 'so cool', 'the best'])}")

Someone asks for highfive: high five whoever I tag and count their high fives
cmd highfive:
    if not target:
        reply("tag someone first")
        return
    count = get_user("highfives", 0, target) + 1
    set_user("highfives", count, target)
    reply(f"{caller} high fives {target}, that's {count} high fives")

Someone asks for movie: save a movie with !movie add, and !movie picks one
cmd movie:
    movies = get_group("movies", [])
    if args and args[0] == "add":
        movies.append(join(args[1:], " "))
        set_group("movies", movies)
        reply("saved")
    elif movies:
        reply(choice(movies))
    else:
        reply("no movies yet")

${scriptGuide()}`;
const CHANGE_RULES = "Write the whole script again with the change below, and keep the rest how it is, triggers too unless they ask for another one.";
const GEN_COOLDOWN_MS = 60 * 1000;
const DRAFT_MS = 10 * 60 * 1000;
const MAX_REQUEST = 1000;
const MAX_REASON = 200;
const MAX_KEYS = 100;
const MAX_KEY_LENGTH = 50;
const MAX_VALUE = 2000;
const MAX_DATA = 200000;
const COOLDOWNS = { command: 3, keyword: 15 };
const LEAST_COOLDOWNS = { command: 1, keyword: 3 };
const MAX_COOLDOWN = 60 * 60;
const VOTE_COOLDOWN_MS = 3 * 1000;
const EVENT_COOLDOWN_MS = 10 * 1000;
const KEYWORDS_PER_MINUTE = 10;
const KEYWORDS_PER_PERSON = 10;
const KEYWORDS_PER_STRETCH = 30;
const KEYWORD_STRETCH_MS = 10 * 60 * 1000;
const KEYWORD_BREAK_MS = 2 * 60 * 1000;
const SCHEDULE_CHECK_MS = 15 * 1000;
const SCHEDULE_GAP_MS = 2 * 60 * 1000;
const ACTIVE_SECONDS = 10 * 60;
const PIN_SECONDS = 7 * 24 * 60 * 60;
const MAX_UNPACKED = 50000;
const MAX_TOKEN = 60000;

const THREE_LETTERS = /\p{L}.*\p{L}.*\p{L}/u;
const NAME = /^[\p{L}\p{N}_]{1,20}$/u;
const TAG = /^[\p{L}\p{N}_ ]{1,20}$/u;
const EMOJI = /^(?=.*[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3])[^\s\p{L}]{1,16}$/u;
const COMMUNITY_FLAG = /^[-\u2013\u2014]+community$/i;
const ASKS_FOR_PING = /\b(some|any|every)(one|body) (pings|tags|mentions)\b|\bgets? (pinged|tagged|mentioned)\b/i;
const TOKEN = /^kc1([0-9a-f]{2,})$/i;
const OTHER_COMMANDS = ["cmd", "commhelper", "disable", "enable", "groups", "menu", "ping", "toggle", "trust", "trusted", "untrust"];
const OPEN_COMMANDS = new Set(["help", "ping", "animsticker"]);
const YES = new Set(["y", "yes", "yeah", "yea", "yep", "yup", "ok", "okay", "sure", "deal", "confirm"]);
const NO = new Set(["n", "no", "nah", "nope", "cancel", "no deal"]);
const LEVELS = { all: 0, admin: 1, trusted: 2 };
const GREET = "cmd greet:\n    reply(f\"hi {caller}\")";
const FORMATS = {
    add: ["add <name> [-community], with the script on the lines under it", `add greet\n${GREET}`],
    edit: ["edit <name>, with the whole new script on the lines under it", `edit greet\n${GREET}`],
    import: ["import <token> [new name] [-community]", `import ${makeToken("greet", GREET)} hello`],
    gen: ["gen <name> <what it should do> [-community]", "gen cookie give whoever I tag a cookie"],
    aichange: ["aichange <name> <what to change>", "aichange greet say good morning instead of hi"],
    "gen redo": ["gen redo <what to change>", "gen redo count the cookies too"],
    cooldown: ["cooldown <!name commands> <keyword replies>, or cooldown reset", "cooldown 1 5"],
    copy: ["copy <name|all>", "copy greet"],
    pack: ["pack <add|remove|make>", "pack add examples"],
    "pack add": ["pack add <name or token> [-community]", "pack add examples"],
    "pack remove": ["pack remove <name>", "pack remove examples"],
    "pack make": ["pack make <name> <command> [more commands]", "pack make fun greet cookie"]
};
const DOCS_LINK = "https://khoichon.dev/khoibot-docs/custom-commands";
const ONE_WORD = "Names can only be one word, and -community goes at the very end.";
const BAD_TOKEN = "That token doesn't look right. Make sure you copied the whole thing.";

const commandLevels = new Map(CATEGORIES.flatMap(category => category.commands.map(command => [command.name, command.level])));

const emptyState = () => ({
    everywhere: false,
    scripts: Object.create(null),
    data: Object.create(null),
    tags: Object.create(null),
    sent: Object.create(null),
    polls: Object.create(null),
    reminders: Object.create(null),
    dms: Object.create(null),
    cooldowns: Object.create(null)
});

let state = emptyState();
let liveSock = null;
let scheduleTimer = null;
let lastCheck = Date.now();
const sizes = new Map();
const compiled = new WeakMap();
const lastFired = new Map();
const recentKeywords = new Map();
const keywordBreaks = new Map();
const waiting = new Map();
const questions = new Map();
const lastUsed = new Map();
const drafts = new Map();

const isObject = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const copyOf = value => Object.assign(Object.create(null), value);

function loadState() {
    try {
        const saved = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
        state.everywhere = saved?.everywhere === true;
        for (const [scope, scripts] of Object.entries(isObject(saved?.scripts) ? saved.scripts : {})) {
            state.scripts[scope] = Object.create(null);
            for (const [name, script] of Object.entries(isObject(scripts) ? scripts : {})) {
                if (typeof script?.source === "string" && Array.isArray(script.by)) {
                    const access = script.access === "admins" || typeof script.access?.tag === "string" ? { access: script.access } : {};
                    const pack = typeof script.pack === "string" ? { pack: script.pack } : {};
                    state.scripts[scope][name] = { source: script.source, by: script.by, creator: Array.isArray(script.creator) ? script.creator : script.by, savedAt: Number(script.savedAt) || Date.now(), ...access, ...pack };
                }
            }
        }
        for (const [scope, data] of Object.entries(isObject(saved?.data) ? saved.data : {})) {
            state.data[scope] = { shared: copyOf(data?.shared), users: Object.create(null) };
            for (const [user, values] of Object.entries(isObject(data?.users) ? data.users : {})) {
                state.data[scope].users[user] = copyOf(values);
            }
        }
        for (const part of ["tags", "sent", "polls", "reminders", "dms"]) {
            state[part] = copyOf(isObject(saved?.[part]) ? saved[part] : {});
        }
        for (const [chatId, cooldowns] of Object.entries(isObject(saved?.cooldowns) ? saved.cooldowns : {})) {
            if (areCooldowns(cooldowns)) {
                state.cooldowns[chatId] = cooldowns;
            }
        }
    } catch (error) {
        if (error.code !== "ENOENT") {
            keepBrokenCopy(STATE_FILE);
            log.error("cmd", "Could not read customcommands-state.json, starting fresh:", error);
        }
    }
}

function saveNow() {
    try {
        const temp = `${STATE_FILE}.tmp`;
        fs.writeFileSync(temp, JSON.stringify(state), "utf8");
        fs.renameSync(temp, STATE_FILE);
    } catch (error) {
        log.error("cmd", "Could not save customcommands-state.json:", error);
    }
}

const saveState = writeBehind(saveNow);

loadState();

function onEverywhere() {
    return state.everywhere;
}

function isOn(chatId) {
    return state.everywhere && getGroupSetting(chatId, "customcommands") !== false;
}

function worksFor(chatId, isStaff) {
    return state.everywhere && (Boolean(isStaff) || isOn(chatId));
}

function everywhereCommand(option) {
    const wanted = String(option || "").toLowerCase();
    if (!wanted) {
        return `Custom commands are ${state.everywhere ? "on" : "off"} for the whole bot. Use !special customcommands <true|false|toggle> to change it.`;
    }
    if (!["true", "on", "false", "off", "toggle"].includes(wanted)) {
        return "Usage: !special customcommands <true|false|toggle>";
    }
    state.everywhere = wanted === "toggle" ? !state.everywhere : ["true", "on"].includes(wanted);
    saveState();
    if (!state.everywhere) {
        return "Custom commands are now off in every group. Nothing gets deleted, so it all comes back when you turn them on again.";
    }
    replaceEverywhere("customcommands", false, null);
    return "Custom commands are now on in every group. A group can still make them admin only with !mod customcommandsenabled false.";
}

function encode(tools, value, depth = 0) {
    tools.tick();
    if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
        return value;
    }
    if (depth > 20) {
        tools.fail("that has too many lists inside each other to save");
    }
    if (Array.isArray(value)) {
        return value.map(item => encode(tools, item, depth + 1));
    }
    if (value instanceof Map) {
        return { dict: [...value].map(([key, item]) => [key, encode(tools, item, depth + 1)]) };
    }
    if (value instanceof Thing && value.kind === "message" && value.key.fromMe) {
        return { message: value.id, chat: value.key.remoteJid };
    }
    return tools.fail(`only text, numbers, lists, dicts and the bot's own messages can be saved, not ${tools.kind(value)}`);
}

function decode(value) {
    if (Array.isArray(value)) {
        return value.map(decode);
    }
    if (value?.message) {
        const sent = (state.sent[value.chat] || []).find(item => item.id === value.message);
        return messageFrom({ remoteJid: value.chat, fromMe: true, id: value.message }, { conversation: sent?.text || "..." });
    }
    return isObject(value) ? new Map(value.dict.map(([key, item]) => [key, decode(item)])) : value;
}

function bucketOf(scope, user) {
    const data = state.data[scope];
    return (user ? data?.users[user] : data?.shared) || {};
}

function costOf(user, key, value) {
    return value === undefined ? 0 : JSON.stringify(value).length + key.length + (user || "").length;
}

function sizeOf(scope) {
    if (!sizes.has(scope)) {
        const data = state.data[scope] || { shared: {}, users: {} };
        let size = 0;
        for (const [user, values] of [["", data.shared], ...Object.entries(data.users)]) {
            for (const [key, value] of Object.entries(values)) {
                size += costOf(user, key, value);
            }
        }
        sizes.set(scope, size);
    }
    return sizes.get(scope);
}

function keyFrom(tools, key) {
    const text = tools.textIn(key);
    if (!text || text.length > MAX_KEY_LENGTH) {
        tools.fail(`the name you save under needs to be 1 to ${MAX_KEY_LENGTH} characters`);
    }
    return text;
}

function readData(job, { scope, user }, key) {
    const changed = job.changes.get(JSON.stringify([scope, user, key]));
    if (changed) {
        return changed.value;
    }
    const bucket = bucketOf(scope, user);
    return Object.hasOwn(bucket, key) ? bucket[key] : undefined;
}

function writeData(job, tools, { scope, user }, key, value) {
    const before = readData(job, { scope, user }, key);
    const mine = [...job.changes.values()].filter(change => change.scope === scope);
    if (value !== undefined) {
        if (JSON.stringify(value).length > MAX_VALUE) {
            tools.fail(`that's too much to save under one name, keep it under ${MAX_VALUE} characters`);
        }
        const added = mine.filter(change => change.user === user && change.value !== undefined && !Object.hasOwn(bucketOf(scope, user), change.key));
        if (before === undefined && Object.keys(bucketOf(scope, user)).length + added.length >= MAX_KEYS) {
            tools.fail(`you can only save ${MAX_KEYS} things there`);
        }
        const growth = mine.reduce((total, change) => total + change.growth, 0) + costOf(user, key, value) - costOf(user, key, before);
        if (growth > 0 && sizeOf(scope) + growth > MAX_DATA) {
            tools.fail("there's no room left to save that here");
        }
    }
    const id = JSON.stringify([scope, user, key]);
    const growth = (job.changes.get(id)?.growth || 0) + costOf(user, key, value) - costOf(user, key, before);
    job.changes.set(id, { scope, user, key, value, growth });
    tools.tick(10 + job.changes.size / 10);
}

function commitData(changes) {
    for (const { scope, user, key, value, growth } of changes.values()) {
        sizes.set(scope, sizeOf(scope) + growth);
        const data = state.data[scope] ||= { shared: Object.create(null), users: Object.create(null) };
        const bucket = user ? data.users[user] ||= Object.create(null) : data.shared;
        if (value === undefined) {
            delete bucket[key];
            if (user && !Object.keys(bucket).length) {
                delete data.users[user];
            }
        } else {
            bucket[key] = value;
        }
    }
    if (changes.size) {
        saveState();
    }
}

function usersWith(job, tools, scope, key) {
    const users = state.data[scope]?.users || {};
    const found = new Map();
    tools.tick(Object.keys(users).length / 2);
    for (const [user, values] of Object.entries(users)) {
        if (Object.hasOwn(values, key)) {
            found.set(user, values[key]);
        }
    }
    for (const change of job.changes.values()) {
        if (change.scope === scope && change.user && change.key === key) {
            found.set(change.user, change.value);
        }
    }
    return [...found].filter(([, value]) => value !== undefined);
}

function dataFunctions(name, placeOf, takesPerson) {
    const extra = takesPerson ? 1 : 0;
    return {
        [`get_${name}`]: {
            inputs: [1, 2 + extra],
            run: (job, tools, key, fallback = null, who) => {
                const value = readData(job, placeOf(job, tools, who), keyFrom(tools, key));
                tools.tick(10);
                return value === undefined ? fallback : decode(value);
            }
        },
        [`set_${name}`]: {
            inputs: [2, 2 + extra],
            run: (job, tools, key, value, who) => writeData(job, tools, placeOf(job, tools, who), keyFrom(tools, key), encode(tools, value))
        },
        [`delete_${name}`]: {
            inputs: [1, 1 + extra],
            run: (job, tools, key, who) => writeData(job, tools, placeOf(job, tools, who), keyFrom(tools, key), undefined)
        }
    };
}

function userPlace(job, tools, who = job.caller) {
    return { scope: job.scope, user: personIn(tools, who).id };
}

function communityPlace(job, tools) {
    const scope = communityOf(job.chatId);
    if (!scope) {
        tools.fail("this group doesn't share with a community");
    }
    return { scope, user: "" };
}

function isClean(text) {
    return !hasSlur(text) && !hasPorn(text);
}

function withoutCheckName(text) {
    return text.replace(/\bis_porn\b/g, "is_bad");
}

function isPolite(text) {
    return isClean(text) && !hasSwear(text);
}

function personIn(tools, value) {
    if (!(value instanceof Thing) || value.kind !== "person") {
        tools.fail("that needs a person, like caller or target");
    }
    return value;
}

function messageIn(tools, value) {
    if (!(value instanceof Thing) || value.kind !== "message") {
        tools.fail("that needs a message, like message, quoted or what reply() gave you");
    }
    return value;
}

function messageFrom(key, content) {
    const message = new Thing("message", key.id, "a message");
    message.key = key;
    message.content = content;
    return message;
}

function addEffect(job, tools, effect) {
    const most = MAX_EFFECTS[effect.type];
    if (job.effects.filter(other => other.type === effect.type).length >= most) {
        tools.limit(`it wants to ${effect.type} more than ${most} time${most === 1 ? "" : "s"}`);
    }
    if (effect.text && !isPolite(effect.text)) {
        effect.blocked = "the word filter stopped it";
    }
    job.effects.push(effect);
    return !effect.blocked;
}

function addMessage(job, tools, effect, content) {
    effect.id = generateMessageIDV2();
    if (!addEffect(job, tools, effect)) {
        return false;
    }
    job.sentIds.add(effect.id);
    return messageFrom({ remoteJid: job.chatId, fromMe: true, id: effect.id }, content);
}

function sendReply(job, tools, value, to = null) {
    const text = tools.show(value).trim();
    if (!text) {
        tools.fail("reply needs some text");
    }
    return addMessage(job, tools, { type: "reply", text, to }, { conversation: text });
}

function isOwn(job, { id, key }) {
    const sent = state.sent[job.chatId] || [];
    return key.remoteJid === job.chatId && (job.sentIds.has(id) || sent.some(item => item.id === id));
}

function changeOwn(job, tools, target, effect) {
    const message = messageIn(tools, target);
    if (!isOwn(job, message)) {
        effect.blocked = "it isn't a message from a custom command";
    }
    return addEffect(job, tools, { ...effect, key: message.key });
}

function editOwn(job, tools, target, value) {
    const text = tools.show(value).trim();
    if (!text) {
        tools.fail("edit_own needs some text");
    }
    return changeOwn(job, tools, target, { type: "edit", text });
}

function pin(job, tools, target) {
    const { key } = messageIn(tools, target);
    const effect = { type: "pin", key };
    if (key.remoteJid !== job.chatId) {
        effect.blocked = "that message is from another group";
    } else if (!isBotAdmin(job)) {
        effect.blocked = "the bot isn't an admin";
    }
    return addEffect(job, tools, effect);
}

function sendPoll(job, tools, question, choices) {
    const name = tools.show(question).trim();
    const options = [...new Set(tools.listIn(choices).map(item => tools.show(item).trim()))];
    if (!name || name.length > 250) {
        tools.fail("a poll needs a question of 1 to 250 characters");
    }
    if (options.length < 2 || options.length > 12 || options.some(option => !option || option.length > 100)) {
        tools.fail("a poll needs 2 to 12 different options, up to 100 characters each");
    }
    const poll = { options, secret: randomBytes(32).toString("base64"), votes: {} };
    const sent = addMessage(job, tools, { type: "poll", text: [name, ...options].join("\n"), name, poll }, { conversation: name });
    if (sent) {
        job.polls.set(sent.id, poll);
    }
    return sent;
}

function pollFor(chatId, id) {
    const polls = state.polls[chatId] || {};
    return Object.hasOwn(polls, id) ? polls[id] : null;
}

function pollResults(job, tools, value) {
    const { id, key } = messageIn(tools, value);
    const poll = job.polls.get(id) || (key.remoteJid === job.chatId && pollFor(job.chatId, id));
    if (!poll) {
        tools.fail("I don't remember that poll");
    }
    const results = new Map(poll.options.map(option => [option, 0]));
    for (const option of Object.values(poll.votes).flat()) {
        results.set(option, results.get(option) + 1);
    }
    return results;
}

function tagsOf(chatId, ids, changes = new Map()) {
    const changed = ids.find(id => changes.has(id));
    if (changed) {
        return changes.get(changed);
    }
    const people = state.tags[chatId] || {};
    return people[ids.find(id => Object.hasOwn(people, id))] || [];
}

function hasTag(tags, wanted) {
    return tags.some(tag => tag.toLowerCase() === wanted.trim().toLowerCase());
}

function changeTag(job, tools, who, value, adding) {
    const person = personIn(tools, who);
    const tag = tools.textIn(value).trim();
    if (!TAG.test(tag)) {
        tools.fail("tags can only be letters, numbers, spaces and _, up to 20 of them");
    }
    const tags = tagsOf(job.chatId, person.ids, job.tags);
    if (hasTag(tags, tag) === adding) {
        return false;
    }
    if (adding && tags.length >= MAX_TAGS) {
        tools.fail(`one person can only have ${MAX_TAGS} tags`);
    }
    job.tags.set(person.id, adding ? [...tags, tag] : tags.filter(other => !hasTag([other], tag)));
    return true;
}

function commitTags(chatId, changes) {
    for (const [id, tags] of changes) {
        const people = state.tags[chatId] ||= Object.create(null);
        if (tags.length) {
            people[id] = tags;
        } else {
            delete people[id];
        }
    }
    if (changes.size) {
        saveState();
    }
}

function statsOf(job, tools, who) {
    return groupstats.find(job.chatId, personIn(tools, who).ids);
}

function everyone(job, tools) {
    tools.tick(job.members.length / 5);
    if (!job.everyone) {
        const others = job.members.filter(member => !idsOf(member).some(id => job.botIds.includes(id)));
        job.everyone = others.slice(0, 2000).map(member => addPerson(job, idsOf(member), null, member));
    }
    return [...job.everyone];
}

function randomMember(job, tools) {
    const people = everyone(job, tools);
    return people[Math.floor(Math.random() * people.length)] ?? null;
}

function topChatters(job, tools, size = 5) {
    const most = Math.max(0, tools.wholeIn(size));
    return everyone(job, tools)
        .map(person => [person, groupstats.find(job.chatId, person.ids)?.count || 0])
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, most);
}

function onlineGuess(job, tools) {
    const since = Math.floor(Date.now() / 1000) - ACTIVE_SECONDS;
    return everyone(job, tools).filter(person => (groupstats.find(job.chatId, person.ids)?.seen || 0) >= since);
}

function mediaType(job) {
    const label = mediaLabel(job.message?.content) || mediaLabel(job.quoted?.content);
    return label ? label.slice(1, -1).replace("animated ", "").replace(" message", "") : null;
}

function quoteText(job) {
    const content = job.quoted?.content;
    const inner = content?.ephemeralMessage?.message || content;
    return inner?.conversation ?? inner?.extendedTextMessage?.text ?? inner?.imageMessage?.caption ?? inner?.videoMessage?.caption ?? null;
}

function spendsPoints(name, rest) {
    if (name === "casino") {
        return rest.length > 0 && !["rank", "top", "weekly"].includes(rest[0].toLowerCase());
    }
    return ["slots", "blackjack"].includes(name) && rest.length > 0;
}

function runCommand(job, tools, value) {
    if (!job.message) {
        tools.fail(`run doesn't work ${job.where}`);
    }
    const text = tools.textIn(value).trim();
    const [first, ...rest] = text.split(/\s+/);
    const name = first.slice(1).toLowerCase();
    if (!first.startsWith("!") || name === "cmd" || !isBuiltIn(name, job.builtIns)) {
        tools.fail("run only works with a built in command, like run(\"!coin\")");
    }
    const needed = commandLevels.get(name) ?? (OPEN_COMMANDS.has(name) ? "all" : "trusted");
    const effect = { type: "run", text };
    if (job.level < LEVELS[needed] || (spendsPoints(name, rest) && !job.ownScript)) {
        effect.blocked = "not allowed";
    }
    return addEffect(job, tools, effect);
}

function commit(job) {
    if (job.testing) {
        return;
    }
    commitData(job.changes);
    commitTags(job.chatId, job.tags);
    job.changes.clear();
    job.tags.clear();
}

function stillAllowed({ chatId, level, testing, scope, name, script, members, caller }) {
    const trusted = level === LEVELS.trusted;
    return testing || (
        state.scripts[scope]?.[name] === script &&
        isGroupEnabled(chatId) &&
        worksFor(chatId, caller && isStaff(members, caller.ids)) &&
        !antiban.commandsOff({ trusted }) &&
        (trusted || !lockdown.active())
    );
}

async function pause(job, tools, waitFor) {
    const { chatId } = job;
    if (++job.waits > MAX_WAITS) {
        tools.limit(`it wants to wait more than ${MAX_WAITS} times`);
    }
    if (job.testing) {
        return null;
    }
    const already = waiting.get(chatId) || 0;
    if (already >= MAX_WAITING) {
        tools.limit("too many scripts are already waiting here");
    }
    waiting.set(chatId, already + 1);
    try {
        commit(job);
        job.onWait();
        await job.flush();
        const result = await waitFor();
        job.members = (await groupInfo(job.sock, chatId)).members;
        job.everyone = null;
        job.known.clear();
        if (job.caller) {
            job.level = Math.min(job.level, levelOf(job.members, job.caller.ids));
        }
        if (!stillAllowed(job)) {
            tools.limit("it was changed or turned off while it was waiting");
        }
        return result;
    } finally {
        const left = waiting.get(chatId) - 1;
        if (left) {
            waiting.set(chatId, left);
        } else {
            waiting.delete(chatId);
        }
    }
}

function secondsIn(tools, value) {
    const seconds = typeof value === "string" ? readDuration(value.slice(0, 50)) : tools.numberIn(value);
    if (!(seconds >= 1) || seconds > LONGEST_WAIT) {
        tools.fail(`that can only wait 1 to ${LONGEST_WAIT} seconds`);
    }
    return seconds;
}

function* waitFor(job, tools, time) {
    const seconds = secondsIn(tools, time);
    yield pause(job, tools, () => new Promise(resolve => setTimeout(resolve, seconds * 1000)));
}

function questionFor(chatId, ids) {
    return (questions.get(chatId) || []).find(question => question.ids.some(id => ids.includes(id)));
}

function openQuestion(chatId, ids, read) {
    const entry = { ids, read };
    entry.answered = new Promise(resolve => {
        entry.answer = resolve;
    });
    questions.set(chatId, [...(questions.get(chatId) || []), entry]);
    return entry;
}

function closeQuestion(chatId, entry) {
    const left = (questions.get(chatId) || []).filter(other => other !== entry);
    if (left.length) {
        questions.set(chatId, left);
    } else {
        questions.delete(chatId);
    }
}

async function answerTo(entry, seconds) {
    entry.open = true;
    const timer = setTimeout(entry.answer, seconds * 1000, null);
    const answer = await entry.answered;
    clearTimeout(timer);
    return answer;
}

function* askFor(job, tools, who, value, time, read) {
    const { chatId } = job;
    const person = personIn(tools, who);
    const seconds = secondsIn(tools, time);
    const question = tools.show(value).trim();
    if (!question) {
        tools.fail("ask needs a question");
    }
    if (questionFor(chatId, person.ids)) {
        tools.limit("they're still answering something else");
    }
    const text = job.message && person.id === job.caller.id ? question : `@${digits(person.jid)} ${question}`;
    const effect = { type: "ask", text, to: null };
    if (!addMessage(job, tools, effect, { conversation: text })) {
        return null;
    }
    const entry = job.testing ? null : openQuestion(chatId, person.ids, read);
    try {
        return yield pause(job, tools, async () => (effect.sent ? answerTo(entry, seconds) : null));
    } finally {
        closeQuestion(chatId, entry);
    }
}

function takeAnswer(chatId, ids, text) {
    const question = questionFor(chatId, ids);
    const answer = question?.open && !text.startsWith("!") ? question.read(text.slice(0, 1000)) : null;
    if (answer === null) {
        return false;
    }
    question.open = false;
    question.answer(answer);
    return true;
}

function ask(job, tools, who, question, time = LONGEST_WAIT) {
    return askFor(job, tools, who, question, time, text => text || null);
}

function readYesNo(text) {
    const said = plainText(text).replace(/[.!]+$/, "");
    return YES.has(said) ? "yes" : NO.has(said) ? "no" : null;
}

function* confirm(job, tools, question = "Are you sure?", who = job.caller, time = LONGEST_WAIT) {
    const answer = yield* askFor(job, tools, who, `${tools.show(question)} (yes/no)`, time, readYesNo);
    return answer === "yes";
}

function menu(job, tools, choices, question = "Pick one:", who = job.caller, time = LONGEST_WAIT) {
    const options = tools.itemsOf(choices).map(item => tools.show(item).trim());
    if (options.length < 2 || options.length > 12 || options.some(option => !option || option.length > 100)) {
        tools.fail("a menu needs 2 to 12 options, up to 100 characters each");
    }
    const lines = options.map((option, index) => `${index + 1}. ${option}`);
    return askFor(job, tools, who, [tools.show(question), ...lines].join("\n"), time, text => {
        const said = plainText(text).replace(/[.)]+$/, "");
        return options.find(option => plainText(option) === said) ?? (/^\d{1,2}$/.test(said) ? options[Number(said) - 1] : null) ?? null;
    });
}

function personFor(job, tools, id) {
    if (!job.known.has(id)) {
        tools.tick(job.members.length / 5);
        const member = findMember(job.members, [id]);
        job.known.set(id, member || !job.members.length ? addPerson(job, [id], null, member) : null);
    }
    return job.known.get(id);
}

function cooledDown(key, length) {
    const now = Date.now();
    if (now - (lastUsed.get(key) ?? -Infinity) < length) {
        return false;
    }
    if (lastUsed.size > 1000) {
        lastUsed.clear();
    }
    lastUsed.set(key, now);
    return true;
}

function* ai(job, tools, value) {
    const { chatId } = job;
    const text = tools.show(value).trim();
    if (!text || text.length > 1000) {
        tools.fail("ai needs a question of 1 to 1000 characters");
    }
    if (!addEffect(job, tools, { type: "ai", text }) || job.testing) {
        return null;
    }
    if (!getGroupSetting(chatId, "toggleai")) {
        log.info("cmd", `Skipped the ai for a custom command in ${describeGroup(chatId)}: it's off there`);
        return null;
    }
    const answer = yield pause(job, tools, () => aitools.answerScript(AI_SYSTEM, text).catch(error => {
        log.warn("cmd", "The ai didn't answer a custom command:", error.message);
        return null;
    }));
    if (answer && !isPolite(answer)) {
        log.info("cmd", `Held back an ai answer from a custom command in ${describeGroup(chatId)}: the word filter stopped it`);
        return null;
    }
    return answer?.slice(0, 1500) || null;
}

function* randomFact(job, tools) {
    if (!addEffect(job, tools, { type: "fact" }) || job.testing) {
        return null;
    }
    if (!extras.extraCommandsEnabled() || !cooledDown(`fact ${job.chatId}`, FACT_COOLDOWN_MS)) {
        return null;
    }
    const fact = yield pause(job, tools, () => extras.randomFact());
    return fact && isPolite(fact) ? fact : null;
}

function addMedia(job, tools, effect) {
    if (!job.testing && !cooledDown(`media ${job.chatId}`, MEDIA_COOLDOWN_MS)) {
        effect.blocked = "there was one less than 10 seconds ago";
    }
    return addMessage(job, tools, effect, { conversation: effect.text });
}

function tts(job, tools, value, voice = "auto") {
    const text = tools.show(value).trim();
    const accent = tools.textIn(voice).trim().toLowerCase();
    if (!text || text.length > 500) {
        tools.fail("tts needs 1 to 500 characters");
    }
    if (accent !== "auto" && !aitools.knowsVoice(accent)) {
        tools.fail("I don't know that voice, !tts listaccents shows them all");
    }
    return addMedia(job, tools, { type: "tts", text, accent });
}

function sourceIn(job, tools, value) {
    if (typeof value === "string") {
        const link = value.trim();
        return /^https?:\/\/\S{1,500}$/i.test(link) ? { link, shown: link } : tools.fail("a picture needs a link that starts with https://");
    }
    const { key, content } = messageIn(tools, value ?? job.quoted ?? job.message);
    return { message: { key, message: content }, shown: "" };
}

function sticker(job, tools, value) {
    const source = sourceIn(job, tools, value);
    return addMedia(job, tools, { type: "picture", text: source.shown || "a sticker", source, sticker: true });
}

function meme(job, tools, value, above = "", below = "") {
    const source = sourceIn(job, tools, value);
    const [top, bottom] = [above, below].map(text => tools.show(text).trim());
    if (top.length > 100 || bottom.length > 100) {
        tools.fail("meme text can be up to 100 characters on each side");
    }
    const text = [source.shown, top, bottom].filter(Boolean).join("\n") || "a picture";
    return addMedia(job, tools, { type: "picture", text, source, top, bottom });
}

function remind(job, tools, who, time, value) {
    const person = personIn(tools, who);
    const text = tools.show(value).trim();
    const now = Math.floor(Date.now() / 1000);
    tools.tick(200);
    const at = typeof time === "string" ? parseTime(time.slice(0, 100), now) : tools.wholeIn(time);
    if (!text || text.length > 500) {
        tools.fail("a reminder needs 1 to 500 characters");
    }
    if (at === null || at - now < SHORTEST_EVERY || at - now > LONGEST_EVERY) {
        tools.fail("a reminder needs a time from 30 minutes to 30 days away, like \"2h\" or \"21:00\"");
    }
    const added = job.effects.slice(job.handled).filter(effect => effect.type === "remind").length;
    if ((state.reminders[job.chatId] || []).length + added >= MAX_REMINDERS) {
        tools.fail(`a group can only have ${MAX_REMINDERS} reminders waiting`);
    }
    return addEffect(job, tools, { type: "remind", text, user: person.jid, at });
}

function sendTo(job, tools, group, value) {
    const target = tools.textIn(group).trim();
    const text = tools.show(value).trim();
    if (!target.endsWith("@g.us") || target === job.chatId) {
        tools.fail("send_to needs the id of another group, group_id() gives you it");
    }
    if (!text) {
        tools.fail("send_to needs some text");
    }
    const effect = { type: "post", text, target };
    if (!isGroupEnabled(target) || !isOn(target)) {
        effect.blocked = "that group doesn't have custom commands on";
    }
    return addEffect(job, tools, effect);
}

function wantsDms(chatId, ids) {
    const people = state.dms[chatId] || {};
    return ids.some(id => Object.hasOwn(people, id));
}

function dm(job, tools, who, value) {
    const person = personIn(tools, who);
    const text = tools.show(value).trim();
    if (!text) {
        tools.fail("dm needs some text");
    }
    const effect = { type: "dm", text, target: person.ids.find(id => id.endsWith("@s.whatsapp.net")) || person.jid };
    if (!wantsDms(job.chatId, person.ids)) {
        effect.blocked = "they haven't turned dms on";
    }
    return addEffect(job, tools, effect);
}

function emit(job, tools, event, value = "") {
    const name = tools.textIn(event).replace(/\s+/g, " ").trim().toLowerCase();
    if (!name || name.length > 50) {
        tools.fail("emit needs a name of 1 to 50 characters");
    }
    return addEffect(job, tools, { type: "emit", text: name, data: tools.show(value) });
}

const CHAT_FUNCTIONS = {
    reply: {
        inputs: [1, 1],
        run: (job, tools, value) => sendReply(job, tools, value)
    },
    react: {
        inputs: [1, 1],
        run: (job, tools, value) => {
            const text = tools.textIn(value).trim();
            if (!EMOJI.test(text)) {
                tools.fail("react needs one emoji");
            }
            if (!job.message) {
                tools.fail(`there's no message to react to ${job.where}`);
            }
            return addEffect(job, tools, { type: "react", text });
        }
    },
    run: { inputs: [1, 1], run: runCommand },

    reply_to: { inputs: [2, 2], run: (job, tools, to, value) => sendReply(job, tools, value, messageIn(tools, to)) },
    edit_own: { inputs: [2, 2], run: editOwn },
    delete_own: { inputs: [1, 1], run: (job, tools, target) => changeOwn(job, tools, target, { type: "delete" }) },
    pin: { inputs: [1, 1], run: pin },
    send_poll: { inputs: [2, 2], run: sendPoll },
    poll_results: { inputs: [1, 1], run: pollResults },
    quote_text: { inputs: [0, 0], run: quoteText },
    quoted_sender: { inputs: [0, 0], run: job => job.quotedSender },
    has_media: { inputs: [0, 0], run: job => mediaType(job) !== null },
    media_type: { inputs: [0, 0], run: mediaType },

    members: { inputs: [0, 0], run: everyone },
    member_count: { inputs: [0, 0], run: (job, tools) => everyone(job, tools).length },
    random_member: { inputs: [0, 0], run: randomMember },
    group_name: { inputs: [0, 0], run: job => job.groupName },
    name: { inputs: [1, 1], run: (job, tools, who) => personIn(tools, who).label },
    mention: { inputs: [1, 1], run: (job, tools, who) => `@${digits(personIn(tools, who).jid)}` },
    is_admin: { inputs: [1, 1], run: (job, tools, who) => isAdmin(job.members, personIn(tools, who).ids) },
    is_trusted: { inputs: [1, 1], run: (job, tools, who) => personIn(tools, who).ids.some(id => isTrusted(id)) },
    joined_at: { inputs: [1, 1], run: (job, tools, who) => statsOf(job, tools, who)?.joined ?? null },
    msg_count: { inputs: [1, 1], run: (job, tools, who) => statsOf(job, tools, who)?.count ?? 0 },
    last_seen: { inputs: [1, 1], run: (job, tools, who) => statsOf(job, tools, who)?.seen ?? null },
    top_chatters: { inputs: [0, 1], run: topChatters },
    online_guess: { inputs: [0, 0], run: onlineGuess },

    add_tag: { inputs: [2, 2], run: (job, tools, who, tag) => changeTag(job, tools, who, tag, true) },
    remove_tag: { inputs: [2, 2], run: (job, tools, who, tag) => changeTag(job, tools, who, tag, false) },
    has_tag: { inputs: [2, 2], run: (job, tools, who, tag) => hasTag(tagsOf(job.chatId, personIn(tools, who).ids, job.tags), tools.textIn(tag)) },
    tags: { inputs: [1, 1], run: (job, tools, who) => [...tagsOf(job.chatId, personIn(tools, who).ids, job.tags)] },
    tagged: {
        inputs: [1, 1],
        run: (job, tools, tag) => {
            const wanted = tools.textIn(tag);
            return everyone(job, tools).filter(person => hasTag(tagsOf(job.chatId, person.ids, job.tags), wanted));
        }
    },

    ask: { inputs: [2, 3], run: ask },
    confirm: { inputs: [0, 3], run: confirm },
    menu: { inputs: [1, 4], run: menu },
    wait: { inputs: [1, 1], run: waitFor },

    ai: { inputs: [1, 1], run: ai },
    random_fact: { inputs: [0, 0], run: randomFact },
    tts: { inputs: [1, 2], run: tts },
    sticker: { inputs: [0, 1], run: sticker },
    meme: { inputs: [1, 3], run: meme },
    remind: { inputs: [3, 3], run: remind },
    send_to: { inputs: [2, 2], run: sendTo },
    group_id: { inputs: [0, 0], run: job => job.chatId },
    dm: { inputs: [2, 2], run: dm },
    emit: { inputs: [1, 2], run: emit },

    ...gameFunctions({ readData, writeData, usersWith, personIn, personFor, confirm }),

    ...dataFunctions("user", userPlace, true),
    ...dataFunctions("group", job => ({ scope: job.chatId, user: "" }), false),
    ...dataFunctions("community", communityPlace, false)
};

function digits(id) {
    return String(id || "").split("@")[0].split(":")[0];
}

function plainId(id) {
    return `${digits(id)}@${String(id).split("@")[1] || ""}`;
}

function idsOf(member) {
    return [member.id, member.lid, member.phoneNumber, member.jid].filter(Boolean).map(plainId);
}

function findMember(members, ids) {
    return members.find(member => idsOf(member).some(id => ids.includes(id)));
}

function isAdmin(members, ids) {
    return ["admin", "superadmin"].includes(findMember(members, ids)?.admin);
}

function isBotAdmin({ members, botIds }) {
    return isAdmin(members, botIds);
}

async function groupInfo(sock, chatId) {
    try {
        const { participants, subject } = await sock.groupMetadata(chatId);
        return { members: participants || [], groupName: subject || "" };
    } catch {
        return { members: [], groupName: "" };
    }
}

function personFrom(members, rawIds, name, member = null) {
    const ids = rawIds.filter(Boolean).map(plainId);
    const found = member || findMember(members, ids);
    const everyId = [...new Set([...ids, ...(found ? idsOf(found) : [])])];
    const known = name || everyId.map(nameFor).find(Boolean);
    const person = new Thing("person", mainId(everyId), known ? known.trim().slice(0, 50) : `@${digits(ids[0])}`);
    person.jid = ids[0];
    person.ids = everyId;
    return person;
}

function addPerson(job, ids, name, member) {
    const person = personFrom(job.members, ids, name, member);
    job.people.push(person);
    return person;
}

function senderIds(msg) {
    return [msg.key.participant, msg.key.participantAlt].filter(Boolean).map(plainId);
}

function isFrom(msg, ids) {
    return senderIds(msg).some(id => ids.includes(id));
}

function mainId(ids) {
    return ids.find(id => id.endsWith("@lid")) || ids[0];
}

function levelOf(members, ids) {
    if (ids.some(id => isTrusted(id))) {
        return LEVELS.trusted;
    }
    return isAdmin(members, ids) ? LEVELS.admin : LEVELS.all;
}

function isStaff(members, ids) {
    return levelOf(members, ids) > LEVELS.all;
}

async function runScript(sock, msg, ctx, { scope, name, script, program, block, message, args, who, pinged, quoted: about, chain, borrowed }, { testing = false, onWait = () => {} } = {}) {
    const { chatId, trusted, groupAdmin, builtIns } = ctx;
    const { members, groupName } = await groupInfo(sock, chatId);
    const job = {
        sock,
        chatId,
        scope,
        name,
        script,
        testing,
        onWait,
        flush: () => sendEffects(sock, msg, ctx, job, block),
        handled: 0,
        waits: 0,
        where: isSchedule(block) ? "in a schedule" : "in that kind of block",
        chain: chain || { left: MAX_CHAIN },
        builtIns,
        members,
        groupName,
        botIds: botIdsOf(sock),
        caller: null,
        target: null,
        pinged: null,
        message: null,
        quoted: null,
        quotedSender: null,
        people: [],
        known: new Map(),
        level: LEVELS.all,
        ownScript: false,
        effects: [],
        changes: new Map(),
        tags: new Map(),
        polls: new Map(),
        sentIds: new Set()
    };
    if (msg) {
        const context = msg.message?.extendedTextMessage?.contextInfo;
        job.caller = addPerson(job, [msg.key.participant, msg.key.participantAlt], msg.pushName);
        job.message = messageFrom(msg.key, msg.message);
        if (context?.quotedMessage && context.participant) {
            const fromMe = job.botIds.includes(plainId(context.participant));
            job.quoted = messageFrom({ remoteJid: chatId, fromMe, id: context.stanzaId, participant: context.participant }, context.quotedMessage);
            job.quotedSender = addPerson(job, [context.participant]);
        }
        job.target = context?.mentionedJid?.[0] ? addPerson(job, [context.mentionedJid[0]]) : job.quotedSender;
        job.level = Math.min(trusted ? LEVELS.trusted : groupAdmin ? LEVELS.admin : LEVELS.all, levelOf(members, script.by));
        job.ownScript = !borrowed && personFrom(members, script.by).id === job.caller.id;
    }
    if (!msg && who) {
        job.caller = addPerson(job, who);
    }
    if (pinged) {
        job.pinged = addPerson(job, pinged);
    }
    job.quoted = about || job.quoted;
    const functions = {};
    for (const [called, { inputs, run }] of Object.entries(CHAT_FUNCTIONS)) {
        functions[called] = { inputs, run: (...given) => run(job, ...given) };
    }
    const text = message.slice(0, 5000);
    const { caller, target, pinged: tagged, message: asked, quoted } = job;
    const values = { caller, target, pinged: tagged, message: asked, quoted, text, args: args || text.split(/\s+/).filter(Boolean).slice(0, 2000) };
    await runBlock(program, block, { functions, values, finish: () => commit(job) });
    return job;
}

function pingsIn(text, people) {
    const numbers = new Set(text.match(/@\d+/g));
    if (!numbers.size) {
        return {};
    }
    const pinged = people.map(person => person.jid).filter(jid => numbers.has(`@${digits(jid)}`));
    return pinged.length ? { mentions: [...new Set(pinged)].slice(0, MAX_PINGS) } : {};
}

function rememberSent(chatId, { id, text, poll }) {
    state.sent[chatId] = [...(state.sent[chatId] || []), { id, text: text.slice(0, 200) }].slice(-MAX_SENT);
    if (poll) {
        const polls = state.polls[chatId] ||= {};
        polls[id] = poll;
        for (const old of Object.keys(polls).slice(0, -MAX_POLLS)) {
            delete polls[old];
        }
    }
    saveState();
}

async function sendNew(sock, msg, chatId, effect, people, priority, made) {
    const { id, text, name, poll, to } = effect;
    const answering = to ? { key: to.key, message: to.content } : msg;
    const options = { priority, messageId: id };
    if (answering) {
        options.quoted = { ...answering, fromAi: true };
    }
    const content = made || (poll
        ? { poll: { name, values: poll.options, selectableCount: 1, messageSecret: Buffer.from(poll.secret, "base64") } }
        : { text, ...pingsIn(text, people) });
    if (await sock.sendMessage(chatId, content, options)) {
        effect.sent = true;
        rememberSent(chatId, effect);
    }
}

async function makeMedia(sock, { type, text, accent, source, sticker: asSticker, top, bottom }) {
    if (type === "tts") {
        const audio = await media.makeVoice(text, accent);
        return audio && { audio, mimetype: "audio/ogg; codecs=opus", ptt: true };
    }
    return asSticker ? { sticker: await media.makeSticker(sock, source) } : { image: await media.makeMeme(sock, source, top, bottom) };
}

async function sendMedia(sock, msg, job, effect, priority) {
    job.onWait();
    try {
        const made = await makeMedia(sock, effect);
        if (made && stillAllowed(job)) {
            await sendNew(sock, msg, job.chatId, effect, [], priority, made);
        }
    } catch (error) {
        log.info("cmd", `Couldn't make a ${effect.type} for a custom command in ${describeGroup(job.chatId)}: ${error.message}`);
    }
}

function saveReminder({ chatId, scope, name }, { user, at, text }) {
    state.reminders[chatId] = [...(state.reminders[chatId] || []), { user, at, text, scope, name }];
    saveState();
}

async function sendPost(sock, { chatId, script }, { target, text }) {
    const { members } = await groupInfo(sock, target);
    const problem = !findMember(members, script.by)
        ? "whoever saved the script isn't in that group"
        : !cooledDown(`post ${target}`, OUTSIDE_COOLDOWN_MS) && "that group got one in the last minute";
    if (problem) {
        log.info("cmd", `Held back a post from ${describeGroup(chatId)} to ${describeGroup(target)}: ${problem}`);
        return;
    }
    await sendNew(sock, null, target, { id: generateMessageIDV2(), text }, [], "low");
}

async function sendDm(sock, { chatId, groupName }, { target, text }) {
    if (!cooledDown(`dm ${target}`, OUTSIDE_COOLDOWN_MS)) {
        log.info("cmd", `Held back a dm from a custom command in ${describeGroup(chatId)}: they got one in the last minute`);
        return;
    }
    const from = groupName && isPolite(groupName) ? groupName : "a group";
    await sock.sendMessage(target, { text: `${text}\n\n(from a script in ${from}, send !cmd dms off there to stop these)` }, { priority: "low" });
}

async function runSignals(sock, msg, job, { text, data }) {
    const { chatId, level, caller, chain, builtIns, commandPrefix } = job;
    const ctx = { chatId, trusted: level === LEVELS.trusted, groupAdmin: level >= LEVELS.admin, builtIns, commandPrefix };
    for (const match of blocksFor(chatId, "signal", text).slice(0, MAX_FIRED)) {
        if (!canUse(match, ctx, caller?.ids || [])) {
            continue;
        }
        if (chain.left <= 0) {
            log.info("cmd", `Stopped ${match.name} in ${describeGroup(chatId)}: too many scripts set each other off`);
            return;
        }
        chain.left--;
        await start(sock, msg, ctx, { ...match, message: data, who: caller?.ids, chain, borrowed: !job.ownScript });
    }
}

async function sendEffects(sock, msg, { commandPrefix }, job, block) {
    const { chatId, level, people } = job;
    const priority = { cmd: "high", on: "normal" }[block.type] || "low";
    const effects = job.effects.slice(job.handled);
    job.handled = job.effects.length;
    for (const effect of effects) {
        const { type, text, blocked, key } = effect;
        if (blocked) {
            log.info("cmd", `Held back a ${type} from a custom command in ${describeGroup(chatId)}: ${blocked}`);
        } else if (["reply", "poll", "ask"].includes(type)) {
            await sendNew(sock, msg, chatId, effect, people, priority);
        } else if (type === "edit") {
            await sock.sendMessage(chatId, { text, edit: key, ...pingsIn(text, people) });
        } else if (type === "delete") {
            await sock.sendMessage(chatId, { delete: key });
        } else if (type === "pin") {
            await sock.sendMessage(chatId, { pin: key, type: 1, time: PIN_SECONDS }, { priority });
        } else if (type === "react") {
            await sock.sendMessage(chatId, { react: { text, key: msg.key } });
        } else if (type === "tts" || type === "picture") {
            await sendMedia(sock, msg, job, effect, priority);
        } else if (type === "remind") {
            saveReminder(job, effect);
        } else if (type === "post") {
            await sendPost(sock, job, effect);
        } else if (type === "dm") {
            await sendDm(sock, job, effect);
        } else if (type === "emit") {
            await runSignals(sock, msg, job, effect);
        } else if (type === "run") {
            const caller = { ...msg, fromScript: true, aiDepth: Infinity, notTrusted: level < LEVELS.trusted, notAdmin: level < LEVELS.admin };
            await aiactions.run(sock, caller, [text], commandPrefix, []);
        }
    }
}

function programOf(script) {
    if (!compiled.has(script)) {
        let program = null;
        try {
            program = parse(script.source);
        } catch (error) {
            log.warn("cmd", "A saved custom command doesn't work anymore:", error.message);
        }
        compiled.set(script, program);
    }
    return compiled.get(script);
}

function isBuiltIn(name, builtIns) {
    return builtIns.has(name) || commandLevels.has(name) || OTHER_COMMANDS.includes(name);
}

function plainText(text) {
    return text.replace(/[‘’]/g, "'").replace(/\s+/g, " ").toLowerCase();
}

function hasWord(text, wanted, insideWords) {
    if (!text.includes(wanted)) {
        return false;
    }
    return insideWords || new RegExp(`(?<![\\p{L}\\p{N}_])${wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "u").test(text);
}

function hasKeyword(said, { keyword, flag }) {
    const insideWords = flag === "contains";
    const wanted = plainText(keyword);
    if (hasWord(said.plain, wanted, insideWords)) {
        return true;
    }
    const cleaned = normalizeText(wanted);
    return THREE_LETTERS.test(cleaned) && hasWord(said.cleaned, cleaned, insideWords);
}

function scriptsFor(chatId) {
    const found = [];
    for (const scope of [chatId, communityOf(chatId)].filter(Boolean)) {
        for (const [name, script] of Object.entries(state.scripts[scope] || {})) {
            found.push({ scope, name, script, shared: scope !== chatId });
        }
    }
    return found;
}

function blocksFor(chatId, type, name) {
    return scriptsFor(chatId).flatMap(entry => {
        const program = programOf(entry.script);
        const blocks = (program?.blocks || []).filter(block => block.type === type && block.name === name);
        return blocks.map(block => ({ ...entry, program, block, message: "" }));
    });
}

function matchBlocks(entries, text, builtIns) {
    const command = text.match(/^!(\S+)\s*/);
    const name = command?.[1].toLowerCase();
    if (command && (isBuiltIn(name, builtIns) || !isPolite(name))) {
        return [];
    }
    const plain = command ? "" : plainText(text.slice(0, 5000));
    const said = { plain, cleaned: normalizeText(plain) };
    const message = command ? text.slice(command[0].length) : text;
    const found = [];
    for (const entry of entries) {
        const program = entry.program || programOf(entry.script);
        for (const block of program?.blocks || []) {
            const wanted = command ? block.type === "cmd" && block.name === name : block.type === "on" && hasKeyword(said, block);
            if (wanted) {
                found.push({ ...entry, program, block, message });
            }
        }
    }
    return found.slice(0, command ? 1 : MAX_FIRED);
}

function keywordsWithin(key, now, length = 60 * 1000) {
    return (recentKeywords.get(key) || []).filter(time => now - time < length);
}

function countForPerson(person, now) {
    const recent = [...keywordsWithin(person, now, KEYWORD_STRETCH_MS), now];
    recentKeywords.set(person, recent);
    if (recent.length >= KEYWORDS_PER_STRETCH || keywordsWithin(person, now).length >= KEYWORDS_PER_PERSON) {
        keywordBreaks.set(person, now + KEYWORD_BREAK_MS);
    }
    if (recentKeywords.size > 1000) {
        for (const key of recentKeywords.keys()) {
            if (!keywordsWithin(key, now, KEYWORD_STRETCH_MS).length) {
                recentKeywords.delete(key);
            }
        }
    }
    if (keywordBreaks.size > 1000) {
        for (const [key, until] of keywordBreaks) {
            if (until <= now) {
                keywordBreaks.delete(key);
            }
        }
    }
}

function areCooldowns(cooldowns) {
    return Object.entries(LEAST_COOLDOWNS).every(([kind, least]) => Number.isInteger(cooldowns?.[kind]) && cooldowns[kind] >= least && cooldowns[kind] <= MAX_COOLDOWN);
}

function cooldownsFor(chatId) {
    return state.cooldowns[chatId] || COOLDOWNS;
}

function coolEnough(chatId, { scope, name, block }, person) {
    const now = Date.now();
    const key = JSON.stringify([chatId, scope, name, block.type, block.name || block.keyword, block.flag, block.roles]);
    const isWord = block.type === "on" || isPing(block);
    const isKeyword = isWord || block.type === "event";
    if (isWord && now < (keywordBreaks.get(person) ?? 0)) {
        keywordBreaks.set(person, now + KEYWORD_BREAK_MS);
        return false;
    }
    const { command, keyword } = cooldownsFor(chatId);
    const eventWait = block.name === "vote" ? VOTE_COOLDOWN_MS : EVENT_COOLDOWN_MS;
    const wait = isWord ? keyword * 1000 : isKeyword ? eventWait : command * 1000;
    if (now - (lastFired.get(key)?.time ?? -Infinity) < wait) {
        return false;
    }
    if (isKeyword) {
        const recent = keywordsWithin(chatId, now);
        if (recent.length >= KEYWORDS_PER_MINUTE) {
            return false;
        }
        recentKeywords.set(chatId, [...recent, now]);
    }
    if (isWord) {
        countForPerson(person, now);
    }
    lastFired.set(key, { time: now, wait });
    if (lastFired.size > 2000) {
        for (const [oldKey, old] of lastFired) {
            if (now - old.time > old.wait) {
                lastFired.delete(oldKey);
            }
        }
    }
    return true;
}

function canUse({ script }, { chatId, trusted, groupAdmin }, ids) {
    if (!script.access) {
        return true;
    }
    if (script.access === "admins") {
        return Boolean(trusted || groupAdmin);
    }
    return hasTag(tagsOf(chatId, ids), script.access.tag);
}

async function runMatch(sock, msg, ctx, match, onWait) {
    const { chatId } = ctx;
    try {
        const job = await runScript(sock, msg, ctx, match, { onWait });
        await job.flush();
    } catch (error) {
        if (error instanceof LimitError || error instanceof ScriptError) {
            log.info("cmd", `Stopped ${match.name} in ${describeGroup(chatId)}: ${describeError(error)}`);
        } else {
            log.error("cmd", `${match.name} failed:`, error);
        }
    }
}

function start(sock, msg, ctx, match) {
    return new Promise(resolve => {
        runMatch(sock, msg, ctx, match, resolve).then(resolve);
    });
}

function botIdsOf(sock) {
    return [sock.user?.id, sock.user?.lid].filter(Boolean).map(plainId);
}

function mentionedIn(msg) {
    return (msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || []).map(plainId);
}

function mentionsBot(sock, msg) {
    const mine = botIdsOf(sock);
    return mentionedIn(msg).some(id => mine.includes(id));
}

function isPing(block) {
    return block.type === "event" && block.name === "ping";
}

function rolesOf(members, ids) {
    const roles = [];
    if (isAdmin(members, ids)) {
        roles.push("admin");
    }
    if (ids.some(id => isTrusted(id))) {
        roles.push("trusted");
    }
    if (!roles.length && findMember(members, ids)) {
        roles.push("member");
    }
    return ["all", ...roles];
}

async function matchPings(sock, msg, { chatId }, blocks, message) {
    const mine = botIdsOf(sock);
    const pinged = mentionedIn(msg).filter(id => !mine.includes(id));
    const wanted = blocks.filter(({ block }) => isPing(block));
    if (!pinged.length || !wanted.length || message.startsWith("!")) {
        return [];
    }
    const { members } = await groupInfo(sock, chatId);
    const people = pinged.map(id => personFrom(members, [id]).ids);
    return wanted.flatMap(match => {
        const who = people.find(ids => rolesOf(members, ids).some(role => match.block.roles.includes(role)));
        return who ? [{ ...match, message, pinged: who }] : [];
    });
}

async function onlyStaff(sock, chatId, people) {
    const { members } = await groupInfo(sock, chatId);
    return people.filter(ids => isStaff(members, ids));
}

async function fireEvent(sock, chatId, name, people, extra) {
    const mine = botIdsOf(sock);
    const others = people.map(ids => ids.filter(Boolean).map(plainId)).filter(ids => ids.length && !ids.some(id => mine.includes(id)));
    if (!others.length || !isGroupEnabled(chatId) || !state.everywhere || lockdown.active() || antiban.commandsOff({ trusted: false })) {
        return;
    }
    const allowed = isOn(chatId) ? others : await onlyStaff(sock, chatId, others);
    if (!allowed.length) {
        return;
    }
    for (const match of blocksFor(chatId, "event", name).slice(0, MAX_FIRED)) {
        if (!coolEnough(chatId, match)) {
            continue;
        }
        for (const who of allowed.slice(0, MAX_FIRED)) {
            await start(sock, null, { chatId }, { ...match, who, ...extra });
        }
    }
}

function membersChanged(sock, chatId, name, participants) {
    const people = participants.map(entry => (typeof entry === "string" ? [entry] : idsOf(entry)));
    fireEvent(sock, chatId, name, people).catch(error => log.error("cmd", `The ${name} event failed:`, error));
}

async function fire(sock, msg, ctx) {
    const { chatId, text, isGroup, trusted, groupAdmin, builtIns } = ctx;
    if (!isGroup || msg.fromScript || !isGroupEnabled(chatId) || !state.everywhere || antiban.commandsOff({ trusted }) || (lockdown.active() && !trusted)) {
        return false;
    }
    if (await saveDraft(sock, msg, ctx) || takeAnswer(chatId, senderIds(msg), text.trim())) {
        return true;
    }
    if (!worksFor(chatId, trusted || groupAdmin)) {
        return false;
    }
    const mentioned = !text.trim().startsWith("!") && mentionsBot(sock, msg) ? blocksFor(chatId, "event", "mention") : [];
    const pings = await matchPings(sock, msg, ctx, blocksFor(chatId, "event", "ping"), text.trim());
    const found = [...mentioned.map(match => ({ ...match, message: text.trim() })), ...pings, ...matchBlocks(scriptsFor(chatId), text.trim(), builtIns)].slice(0, MAX_FIRED);
    const ids = senderIds(msg);
    for (const match of found) {
        if (canUse(match, ctx, ids) && coolEnough(chatId, match, mainId(ids))) {
            await start(sock, msg, ctx, match);
        }
    }
    return found.length > 0;
}

function isSchedule(block) {
    return block.type === "every" || block.type === "at";
}

function isDue(block, savedAt, from, to) {
    const since = Math.max(from, savedAt);
    if (block.type === "every") {
        const length = block.seconds * 1000;
        return Math.floor((to - savedAt) / length) > Math.floor((since - savedAt) / length);
    }
    return [from, to].some(time => {
        const due = secondsAt({ ...partsOf(time / 1000), hour: block.hour, minute: block.minute }) * 1000;
        return due > since && due <= to;
    });
}

async function runReminders(sock, now) {
    for (const [chatId, reminders] of Object.entries(state.reminders)) {
        const due = reminders.filter(({ at }) => at * 1000 <= now);
        if (!due.length) {
            continue;
        }
        const left = reminders.filter(reminder => !due.includes(reminder));
        if (left.length) {
            state.reminders[chatId] = left;
        } else {
            delete state.reminders[chatId];
        }
        saveState();
        if (!isGroupEnabled(chatId) || !state.everywhere || lockdown.active() || antiban.commandsOff({ trusted: false })) {
            continue;
        }
        const { members } = await groupInfo(sock, chatId);
        for (const { user, at, text, scope, name } of due) {
            if (!isPolite(text)) {
                log.info("cmd", `Held back a remind from a custom command in ${describeGroup(chatId)}: the word filter stopped it`);
                continue;
            }
            const member = findMember(members, [plainId(user)]);
            if (now - at * 1000 <= SCHEDULE_GAP_MS && state.scripts[scope]?.[name] && (member || !members.length)) {
                const effect = { id: generateMessageIDV2(), text: `@${digits(user)} ${text}` };
                await sendNew(sock, null, chatId, effect, [{ jid: user }], "low");
            }
        }
    }
}

async function runSchedules(now = Date.now()) {
    const from = lastCheck;
    lastCheck = now;
    if (liveSock) {
        await runReminders(liveSock, now);
    }
    if (!liveSock || !state.everywhere || now - from > SCHEDULE_GAP_MS || lockdown.active() || antiban.commandsOff({ trusted: false })) {
        return;
    }
    for (const [chatId, scripts] of Object.entries(state.scripts)) {
        if (!isGroupEnabled(chatId) || !isOn(chatId)) {
            continue;
        }
        for (const [name, script] of Object.entries(scripts)) {
            const program = programOf(script);
            for (const block of (program?.blocks || []).filter(isSchedule)) {
                if (isDue(block, script.savedAt, from, now)) {
                    await start(liveSock, null, { chatId }, { scope: chatId, name, script, program, block, message: "" });
                }
            }
        }
    }
}

function init(sock) {
    liveSock = sock;
    if (!scheduleTimer) {
        lastCheck = Date.now();
        scheduleTimer = setInterval(() => {
            runSchedules().catch(error => log.error("cmd", "Schedule check failed:", error));
        }, SCHEDULE_CHECK_MS);
        scheduleTimer.unref();
    }
}

function readVote(sock, msg, pollMsgId, secret) {
    const pollEncKey = Buffer.from(secret, "base64");
    for (const pollCreatorJid of [sock.user?.lid, sock.user?.id].filter(Boolean).map(plainId)) {
        for (const voterJid of senderIds(msg)) {
            try {
                return decryptPollVote(msg.message.pollUpdateMessage.vote, { pollCreatorJid, pollMsgId, pollEncKey, voterJid }).selectedOptions;
            } catch {
                continue;
            }
        }
    }
    return null;
}

function recordVote(sock, msg, isBanned) {
    const id = msg.message.pollUpdateMessage.pollCreationMessageKey?.id;
    const poll = pollFor(msg.key.remoteJid, id);
    if (!poll) {
        return;
    }
    const picked = readVote(sock, msg, id, poll.secret);
    if (!picked) {
        log.info("cmd", "Could not open a vote on a poll from a custom command");
        return;
    }
    const hashes = picked.map(hash => Buffer.from(hash).toString("hex"));
    const ids = senderIds(msg);
    const voter = mainId(ids);
    const chosen = poll.options.filter(option => hashes.includes(createHash("sha256").update(option).digest("hex")));
    poll.votes[voter] = chosen;
    saveState();
    const chatId = msg.key.remoteJid;
    if (chosen.length && !getGroupSetting(chatId, "trustedonly") && !isBanned(ids)) {
        const quoted = messageFrom({ remoteJid: chatId, fromMe: true, id }, { conversation: "a poll" });
        fireEvent(sock, chatId, "vote", [ids], { message: chosen[0], args: chosen, quoted }).catch(error => log.error("cmd", "The vote event failed:", error));
    }
}

function sawMessage(sock, msg, counts, isBanned = () => false) {
    const chatId = msg.key.remoteJid;
    if (!chatId?.endsWith("@g.us") || msg.fromAi || !isGroupEnabled(chatId) || !state.everywhere) {
        return;
    }
    if (msg.message?.pollUpdateMessage) {
        recordVote(sock, msg, isBanned);
    } else if (counts) {
        groupstats.recordMessage(chatId, senderIds(msg));
    }
}

function sawJoin(chatId, participants) {
    if (!state.everywhere) {
        return;
    }
    for (const entry of participants) {
        groupstats.recordJoin(chatId, typeof entry === "string" ? [entry] : idsOf(entry));
    }
}

function say(sock, msg, text) {
    return reply(sock, msg, isClean(withoutCheckName(text)) ? text : "That has a word in it I won't say.");
}

function sayFormat(sock, msg, { commandPrefix }, action, problem = "") {
    const [usage, example] = FORMATS[action];
    return say(sock, msg, `${problem ? `${problem}\n\n` : ""}Usage: ${commandPrefix}cmd ${usage}\nExample:\n${commandPrefix}cmd ${example}`);
}

function done(sock, msg) {
    return sock.sendMessage(msg.key.remoteJid, { react: { text: "✅", key: msg.key } });
}

function labelOf(block) {
    if (isSchedule(block)) {
        return `${block.type} ${block.when}`;
    }
    if (block.type === "event") {
        return `on ${block.name}${block.roles ? ` ${block.roles.join(", ")}` : ""}`;
    }
    if (block.type === "signal") {
        return `on_event "${block.name}"`;
    }
    return block.type === "cmd" ? `!${block.name}` : `"${block.keyword}"${block.flag ? ` ${block.flag}` : ""}`;
}

function commandNames(source) {
    try {
        return parse(source).blocks.filter(block => block.type === "cmd").map(block => block.name);
    } catch {
        return [];
    }
}

function isCleanScript(name, source) {
    return isClean(withoutCheckName(`${name}\n${source}`)) && [name, ...commandNames(source)].every(isPolite);
}

function checkScript({ chatId, builtIns }, name, source, scope) {
    const refuse = (problem, misread = false) => ({ problem, misread });
    if (!isCleanScript(name, source)) {
        return refuse("I can't save that. There's a word in it that isn't allowed.");
    }
    if (!NAME.test(name)) {
        return refuse("Names can only be letters, numbers and _, up to 20 of them.", true);
    }
    if (isBuiltIn(name, builtIns)) {
        return refuse(`!${name} is already one of my commands. Pick another name.`);
    }
    let program;
    try {
        program = parse(source);
    } catch (error) {
        if (error instanceof ScriptError) {
            const reason = describeError(error);
            return refuse(reason.charAt(0).toUpperCase() + reason.slice(1), true);
        }
        throw error;
    }
    const schedules = program.blocks.filter(isSchedule).length;
    if (schedules && scope !== chatId) {
        return refuse("Schedules only work in scripts for one group. Leave -community out.");
    }
    const taken = new Map();
    let running = 0;
    for (const entry of scriptsFor(chatId)) {
        if (entry.name === name && entry.scope === scope) {
            continue;
        }
        for (const block of programOf(entry.script)?.blocks || []) {
            if (isSchedule(block)) {
                running++;
            }
            if (block.type === "cmd") {
                taken.set(block.name, entry.name);
            }
        }
    }
    if (schedules && schedules + running > MAX_SCHEDULES) {
        return refuse(`A group can only have ${MAX_SCHEDULES} schedules, and there are already ${running} here.`);
    }
    const seen = new Set();
    for (const block of program.blocks.filter(item => item.type === "cmd")) {
        if (!NAME.test(block.name)) {
            return refuse("The name after cmd can only be letters, numbers and _, up to 20 of them.", true);
        }
        if (isBuiltIn(block.name, builtIns)) {
            return refuse(`!${block.name} is already one of my commands. Pick another name.`);
        }
        if (taken.has(block.name)) {
            return refuse(`${taken.get(block.name)} already makes !${block.name}.`);
        }
        if (seen.has(block.name)) {
            return refuse(`That makes !${block.name} twice.`);
        }
        seen.add(block.name);
    }
    return { program };
}

function saveScript(msg, ctx, { name, source, scope, editing, access, pack, by = senderIds(msg), creator = by }) {
    const refused = checkScript(ctx, name, source, scope);
    if (refused.problem) {
        return refused;
    }
    state.scripts[scope] ||= Object.create(null);
    state.scripts[scope][name] = { source, by, creator, savedAt: Date.now(), ...(access ? { access } : {}), ...(pack ? { pack } : {}) };
    saveState();
    return null;
}

function removeScripts(scripts) {
    for (const { scope, name } of scripts) {
        delete state.scripts[scope]?.[name];
    }
    saveState();
}

async function store(sock, msg, ctx, script) {
    const { name, editing, format } = script;
    const refused = saveScript(msg, ctx, script);
    if (refused) {
        await (refused.misread && format ? sayFormat(sock, msg, ctx, format, refused.problem) : say(sock, msg, refused.problem));
        return false;
    }
    log.info("cmd", `${msg.pushName || digits(msg.key.participant)} ${editing ? "edited" : "added"} ${name} in ${describeGroup(ctx.chatId)}`);
    await done(sock, msg);
    return true;
}

async function pickScope(sock, msg, { chatId }, wantsCommunity) {
    const scope = wantsCommunity ? communityOf(chatId) : chatId;
    if (!scope) {
        await say(sock, msg, "This group doesn't share with a community. Leave -community out.");
    }
    return scope;
}

async function refuseTaken(sock, msg, { chatId, commandPrefix }, name) {
    if (!scriptsFor(chatId).some(entry => entry.name === name)) {
        return false;
    }
    await say(sock, msg, `There's already one called that. Use ${commandPrefix}cmd edit to change it.`);
    return true;
}

async function handleAdd(sock, msg, ctx, { name, body, rest = [], wantsCommunity, format = "add" }) {
    if (!name || !body || rest.length) {
        await sayFormat(sock, msg, ctx, "add", body && rest.length ? ONE_WORD : "");
        return false;
    }
    const scope = await pickScope(sock, msg, ctx, wantsCommunity);
    if (!scope || await refuseTaken(sock, msg, ctx, name)) {
        return false;
    }
    return store(sock, msg, ctx, { name, source: cleanSource(body), scope, format });
}

function draftOf(msg, chatId) {
    const draft = drafts.get(mainId(senderIds(msg)));
    return draft?.chatId === chatId && Date.now() - draft.time < DRAFT_MS ? draft : null;
}

function keepDraft(msg, draft) {
    for (const [person, { time }] of drafts) {
        if (Date.now() - time >= DRAFT_MS) {
            drafts.delete(person);
        }
    }
    drafts.set(mainId(senderIds(msg)), { ...draft, time: Date.now() });
}

async function saveDraft(sock, msg, ctx) {
    const { chatId, text, trusted, groupAdmin } = ctx;
    const draft = plainText(text.trim()) === "save" ? draftOf(msg, chatId) : null;
    if (!draft || msg.message?.extendedTextMessage?.contextInfo?.stanzaId !== draft.id || !worksFor(chatId, trusted || groupAdmin)) {
        return false;
    }
    const { name, source: body, wantsCommunity, editing } = draft;
    const entry = editing ? await savedFor(sock, msg, ctx, draft) : null;
    if (editing && !entry) {
        return true;
    }
    if (await (editing ? handleEdit(sock, msg, ctx, { name, body, entry, rest: [] }) : handleAdd(sock, msg, ctx, { name, body, wantsCommunity }))) {
        drafts.delete(mainId(senderIds(msg)));
    }
    return true;
}

async function dryRun(sock, msg, ctx, script) {
    for (const block of script.program.blocks) {
        const lines = await tryBlock(sock, msg, ctx, { ...script, block, message: "" });
        const stopped = lines.find(line => line.startsWith("stopped, "));
        if (stopped) {
            return stopped.replace("stopped, ", "");
        }
    }
    return null;
}

function whatItDoes(nodes) {
    return JSON.stringify(nodes, (key, value) => key === "line" ? undefined : value);
}

function withoutReturn(nodes) {
    const last = nodes.at(-1);
    return last?.type === "return" && !last.value ? nodes.slice(0, -1) : nodes;
}

function sameEitherWay(value, isBody = false) {
    if (!value || typeof value !== "object") {
        return null;
    }
    if (value.type === "if" && whatItDoes(value.yes) === whatItDoes(value.no)) {
        return value.line;
    }
    if (isBody) {
        const early = value.find(({ type, yes, no }, i) => type === "if" && !no.length && yes.length > 1 && yes.at(-1).type === "return" && whatItDoes(withoutReturn(yes)) === whatItDoes(withoutReturn(value.slice(i + 1))));
        if (early) {
            return early.line;
        }
    }
    for (const [key, item] of Object.entries(value)) {
        const line = sameEitherWay(item, key === "body" && Boolean(value.type));
        if (line) {
            return line;
        }
    }
    return null;
}

function missesPing(program, request) {
    const catches = program.blocks.some(block => isPing(block) || (block.type === "event" && block.name === "mention"));
    return ASKS_FOR_PING.test(request) && !catches ? "They want it to go off by itself when someone gets pinged, so it needs on ping with admin, trusted, member or all, like on ping admin:, and pinged instead of target." : null;
}

function pointless(program, source, old) {
    if (source === old) {
        return "It's the same script as before, so what they asked to change isn't in it.";
    }
    if (/"name","name":"pinged"/.test(whatItDoes(program.blocks)) && !program.blocks.some(isPing)) {
        return "pinged only works in on ping, so it needs on ping instead of that trigger.";
    }
    const line = sameEitherWay(program.blocks);
    return line ? `The if on line ${line} does the same thing either way.` : null;
}

async function writeDraft(sock, msg, ctx, name, scope, request, old) {
    let prompt = request;
    for (let tries = 0; tries < 2; tries++) {
        const answer = await aitools.writeScript(GEN_SYSTEM, prompt);
        if (!answer) {
            return { problem: "The PC is not currently available, try again later." };
        }
        const cant = answer.match(/^\W*can['’]?t:\s*(.+)/i);
        if (cant) {
            return { problem: `I can't make that one, ${cant[1].slice(0, MAX_REASON)}` };
        }
        const source = cleanSource(answer.match(/```[a-z]*[ ]*\n([\s\S]*?)```/i)?.[1] ?? answer);
        const { program, problem: refused } = checkScript(ctx, name, source, scope);
        const problem = refused || (!tries && missesPing(program, request)) || pointless(program, source, old) || await dryRun(sock, msg, ctx, { scope, name, script: { source, by: senderIds(msg) }, program });
        if (!problem) {
            return { source };
        }
        log.info("cmd", `The ai's script for ${name} didn't work: ${problem}`);
        prompt = `${request}\n\nYou wrote this:\n${source}\n\nThat didn't work: ${problem}\nWrite the whole script again with that fixed.`;
    }
    return { problem: "I couldn't make that one, try wording it differently." };
}

async function refuseNoAi(sock, msg, { chatId }) {
    if (getGroupSetting(chatId, "toggleai")) {
        return false;
    }
    await say(sock, msg, "The AI commands are switched off in this chat.");
    return true;
}

function changeRequest(old, wanted) {
    const trigger = old.match(/^on\s*(["']).+?\1\s*(contains|anywhere)?\s*:/m);
    const lines = [`This is the script now:\n${old}`, CHANGE_RULES];
    if (trigger) {
        const flag = trigger[2] ? ` ${trigger[2]}` : "";
        const blocks = ["llama", "lama", "alpaca"].map(word => `on "${word}"${flag}:\n    reply("spit")`);
        lines.push(`For example, if a script has on "llama"${flag}: and they say people also write lama or alpaca, it gets two more blocks that do the same thing:`, ...blocks);
    }
    return [...lines, `What to change: ${wanted}`].join("\n\n");
}

async function sendDraft(sock, msg, ctx, draft, wanted, isRedo = false) {
    const { name, scope, source: old } = draft;
    if (wanted.length > MAX_REQUEST) {
        await say(sock, msg, `That's a lot. Keep it under ${MAX_REQUEST} characters.`);
        return;
    }
    if (!isRedo && !draft.editing && !cooledDown(`gen ${mainId(senderIds(msg))}`, GEN_COOLDOWN_MS)) {
        await say(sock, msg, "You can only do that once a minute.");
        return;
    }
    const request = old ? changeRequest(old, wanted) : `Someone asks for ${name}: ${wanted}`;
    const { source, problem } = await writeDraft(sock, msg, ctx, name, scope, request, old);
    if (problem) {
        await say(sock, msg, problem);
        return;
    }
    const sent = await say(sock, msg, `\`\`\`${source}\`\`\`\n\nReply save to this to keep it, or use ${ctx.commandPrefix}cmd gen redo <what to change>.`);
    if (sent?.key?.id) {
        keepDraft(msg, { ...draft, id: sent.key.id, chatId: ctx.chatId, source });
    }
}

async function savedFor(sock, msg, { chatId }, { name, scope }) {
    const entry = scriptsFor(chatId).find(item => item.name === name && item.scope === scope);
    if (!entry) {
        await say(sock, msg, "That one's been deleted, so there's nothing to change.");
    }
    return entry;
}

async function handleGen(sock, msg, ctx, { name: first, rest, wantsCommunity: flagged }) {
    const { chatId, commandPrefix } = ctx;
    if (await refuseNoAi(sock, msg, ctx)) {
        return;
    }
    const redo = first === "redo";
    if (!rest.length) {
        await sayFormat(sock, msg, ctx, redo ? "gen redo" : "gen");
        return;
    }
    const old = redo ? draftOf(msg, chatId) : null;
    if (redo && !old) {
        await say(sock, msg, `You don't have a draft right now. ${commandPrefix}cmd gen makes one.`);
        return;
    }
    const wanted = rest.join(" ");
    if (old?.editing) {
        const entry = await savedFor(sock, msg, ctx, old);
        if (entry && !await refuseLimited(sock, msg, ctx, entry)) {
            await sendDraft(sock, msg, ctx, old, wanted, redo);
        }
        return;
    }
    const name = old?.name || first;
    const wantsCommunity = flagged || Boolean(old?.wantsCommunity);
    const scope = await pickScope(sock, msg, ctx, wantsCommunity);
    if (!scope || await refuseTaken(sock, msg, ctx, name)) {
        return;
    }
    const refused = checkScript(ctx, name, GREET.replaceAll("greet", name), scope);
    if (refused.problem) {
        await say(sock, msg, refused.problem);
        return;
    }
    await sendDraft(sock, msg, ctx, { name, scope, wantsCommunity, source: old?.source }, wanted, redo);
}

async function handleAiChange(sock, msg, ctx, { name, entry, rest }) {
    if (await refuseNoAi(sock, msg, ctx) || await refuseLimited(sock, msg, ctx, entry)) {
        return;
    }
    if (!rest.length) {
        await sayFormat(sock, msg, ctx, "aichange");
        return;
    }
    await sendDraft(sock, msg, ctx, { name, scope: entry.scope, source: entry.script.source, editing: true }, rest.join(" "));
}

async function refuseLimited(sock, msg, { trusted, groupAdmin }, { script }) {
    if (!script.access || trusted || groupAdmin) {
        return false;
    }
    await say(sock, msg, "Only group admins and trusted users can change that one.");
    return true;
}

async function handleEdit(sock, msg, ctx, { name, body, entry, rest }) {
    if (await refuseLimited(sock, msg, ctx, entry)) {
        return false;
    }
    if (!body || rest.length) {
        await sayFormat(sock, msg, ctx, "edit", body ? ONE_WORD : "");
        return false;
    }
    return store(sock, msg, ctx, { name, source: cleanSource(body), scope: entry.scope, format: "edit", editing: true, access: entry.script.access, pack: entry.script.pack, creator: entry.script.creator });
}

async function canDelete(sock, msg, { trusted, groupAdmin }, { scope, script, shared }) {
    if (trusted || isFrom(msg, script.creator)) {
        return true;
    }
    return shared ? isAdmin((await groupInfo(sock, scope)).members, senderIds(msg)) : groupAdmin;
}

async function handleDelete(sock, msg, ctx, { name, entry }) {
    if (!await canDelete(sock, msg, ctx, entry)) {
        await say(sock, msg, `Only ${entry.shared ? "community " : ""}admins or whoever made it can delete that one.`);
        return;
    }
    removeScripts([entry]);
    log.info("cmd", `${msg.pushName || digits(msg.key.participant)} deleted ${name} in ${describeGroup(ctx.chatId)}`);
    await done(sock, msg);
}

async function finishClear(sock, msg, ctx, entry, scripts) {
    const answer = await answerTo(entry, LONGEST_WAIT);
    closeQuestion(ctx.chatId, entry);
    if (answer === "no") {
        await say(sock, msg, "Okay, I won't do that.");
    }
    if (answer !== "yes") {
        return;
    }
    removeScripts(scripts);
    log.info("cmd", `${msg.pushName || digits(msg.key.participant)} cleared ${scripts.length} custom commands in ${describeGroup(ctx.chatId)}`);
    await done(sock, msg);
}

async function handleClear(sock, msg, ctx) {
    const { chatId, trusted, groupAdmin } = ctx;
    if (!trusted && !groupAdmin) {
        await say(sock, msg, "You need to be a group admin or trusted.");
        return;
    }
    const scripts = scriptsFor(chatId);
    if (!scripts.length) {
        await say(sock, msg, "There aren't any here to clear.");
        return;
    }
    const ids = senderIds(msg);
    if (questionFor(chatId, ids)) {
        await say(sock, msg, "You've still got another question to answer first.");
        return;
    }
    const shared = scripts.filter(entry => entry.shared).length;
    const what = scripts.length === 1 ? "the only custom command here" : `all ${scripts.length} custom commands here`;
    const warning = shared ? ` ${shared === scripts.length ? "That" : `${shared} of them`} will be gone from the whole community too.` : "";
    const entry = openQuestion(chatId, ids, readYesNo);
    let sent = null;
    try {
        sent = await say(sock, msg, `I'm about to delete ${what}.${warning}\nReply yes within ${LONGEST_WAIT} seconds to go ahead.`);
    } finally {
        if (!sent) {
            closeQuestion(chatId, entry);
        }
    }
    if (sent) {
        finishClear(sock, msg, ctx, entry, scripts).catch(error => log.error("cmd", "Clearing the custom commands failed:", error));
    }
}

function describeAccess({ access }) {
    if (!access) {
        return "everyone";
    }
    return access === "admins" ? "admins" : `tag ${access.tag}`;
}

async function handleAccess(sock, msg, { chatId, trusted, groupAdmin, commandPrefix }, { name, entry, rest }) {
    const [who = "", ...words] = rest;
    const picked = who.toLowerCase();
    if (!picked) {
        await say(sock, msg, `${name} works for ${describeAccess(entry.script)}.`);
        return;
    }
    if (!trusted && !groupAdmin) {
        await say(sock, msg, "You need to be a group admin or trusted.");
        return;
    }
    const tag = words.join(" ");
    if (!["everyone", "admins", "tag"].includes(picked) || (picked === "tag" ? !TAG.test(tag) : tag)) {
        await say(sock, msg, `Usage: ${commandPrefix}cmd access <name> <everyone|admins|tag <tag>>`);
        return;
    }
    if (tag && !isClean(tag)) {
        await say(sock, msg, "I can't save that. There's a word in it that isn't allowed.");
        return;
    }
    if (picked === "everyone") {
        delete entry.script.access;
    } else {
        entry.script.access = picked === "tag" ? { tag } : "admins";
    }
    saveState();
    log.info("cmd", `${msg.pushName || digits(msg.key.participant)} set ${name} to ${describeAccess(entry.script)} in ${describeGroup(chatId)}`);
    await done(sock, msg);
}

async function handleCooldown(sock, msg, ctx, { words, wantsCommunity }) {
    const { chatId, trusted, groupAdmin } = ctx;
    if (!words.length && !wantsCommunity) {
        const { command, keyword } = cooldownsFor(chatId);
        const lines = [["!name commands", command], ["keyword replies", keyword]].map(([label, seconds]) => `\u2010 ${label}: ${seconds} second${seconds === 1 ? "" : "s"}`);
        await say(sock, msg, `Cooldowns for custom commands here:\n${lines.join("\n")}`);
        return;
    }
    if (!trusted && !groupAdmin) {
        await say(sock, msg, "You need to be a group admin or trusted.");
        return;
    }
    const isReset = words.length === 1 && words[0].toLowerCase() === "reset";
    const cooldowns = { command: Number(words[0]), keyword: Number(words[1]) };
    const isRight = words.length === 2 && words.every(word => /^\d{1,4}$/.test(word)) && areCooldowns(cooldowns);
    if (wantsCommunity || (!isReset && !isRight)) {
        await sayFormat(sock, msg, ctx, "cooldown", `Use whole seconds up to ${MAX_COOLDOWN}, at least ${LEAST_COOLDOWNS.command} for !name commands and ${LEAST_COOLDOWNS.keyword} for keywords.`);
        return;
    }
    if (isReset) {
        delete state.cooldowns[chatId];
    } else {
        state.cooldowns[chatId] = cooldowns;
    }
    saveState();
    const { command, keyword } = cooldownsFor(chatId);
    log.info("cmd", `${msg.pushName || digits(msg.key.participant)} set the cooldowns to ${command}s and ${keyword}s in ${describeGroup(chatId)}`);
    await done(sock, msg);
}

async function handleList(sock, msg, { chatId, commandPrefix }) {
    const lines = scriptsFor(chatId).map(({ name, script, shared }) => {
        const labels = (programOf(script)?.blocks || []).map(labelOf).join(", ");
        const limited = script.access ? ` (${describeAccess(script)})` : "";
        const from = script.pack ? ` (${script.pack} pack)` : "";
        return `\u2010 ${name}${shared ? " (community)" : ""}${limited}${from}: ${labels || "broken"}`;
    });
    if (!lines.length) {
        await say(sock, msg, `There aren't any here yet. ${commandPrefix}cmd shows how to make one.`);
        return;
    }
    await say(sock, msg, `Custom commands here:\n${lines.join("\n")}`);
}

async function handleSource(sock, msg, ctx, { entry }) {
    await say(sock, msg, `\`\`\`${entry.script.source}\`\`\``);
}

async function tryBlock(sock, msg, ctx, match) {
    try {
        const noMessage = match.block.type === "event" && !["mention", "ping"].includes(match.block.name);
        const run = noMessage ? { ...match, who: senderIds(msg) } : { ...(isPing(match.block) ? { pinged: senderIds(msg) } : {}), ...match };
        const { effects } = await runScript(sock, noMessage || isSchedule(match.block) ? null : msg, ctx, run, { testing: true });
        const lines = effects.map(({ type, text, blocked }) => {
            if (blocked) {
                return `${type} blocked, ${blocked}`;
            }
            return text ? `${type}: ${text}` : `${type} a message`;
        });
        return lines.length ? lines : ["does nothing"];
    } catch (error) {
        if (error instanceof ScriptError || error instanceof LimitError) {
            return [`stopped, ${describeError(error)}`];
        }
        throw error;
    }
}

async function handleTest(sock, msg, ctx, { name, body, entry, rest }) {
    const source = body ? cleanSource(body) : entry?.script.source;
    if (!source) {
        await say(sock, msg, `Usage: ${ctx.commandPrefix}cmd test <name> [a message to try it with], or put a script on the lines under it`);
        return;
    }
    const scope = entry?.scope || ctx.chatId;
    const { program, problem } = checkScript(ctx, name || "test", source, scope);
    if (problem) {
        await say(sock, msg, problem);
        return;
    }
    const script = { source, by: body ? senderIds(msg) : entry.script.by };
    const message = rest.join(" ");
    const base = { scope, name: name || "test", script, program };
    const blocks = program.blocks.map(block => ({ ...base, block, message: "" }));
    const matches = message ? [...await matchPings(sock, msg, ctx, blocks, message), ...matchBlocks([base], message, ctx.builtIns)] : blocks;
    if (!matches.length) {
        await say(sock, msg, "That message wouldn't set it off.");
        return;
    }
    const shown = [];
    for (const match of matches) {
        shown.push(`${labelOf(match.block)}\n${(await tryBlock(sock, msg, ctx, match)).join("\n")}`);
    }
    const text = shown.join("\n\n");
    await say(sock, msg, text.length > 3000 ? `${text.slice(0, 3000)}...` : text);
}

function makeToken(name, content) {
    return `kc1${zlib.deflateRawSync(JSON.stringify([name, content])).toString("hex")}`;
}

async function handleExport(sock, msg, { commandPrefix }, { name, entry }) {
    await say(sock, msg, `${commandPrefix}cmd import ${makeToken(name, entry.script.source)}`);
}

function openToken(token) {
    try {
        const packed = Buffer.from(TOKEN.exec(token)[1], "hex");
        const [name, content] = JSON.parse(zlib.inflateRawSync(packed, { maxOutputLength: MAX_UNPACKED }).toString("utf8"));
        return { name, content };
    } catch {
        return {};
    }
}

function readToken(token) {
    const { name, content } = openToken(token);
    return typeof name === "string" && typeof content === "string" ? { name, source: content } : null;
}

function readPack(token) {
    const { name, content } = openToken(token);
    const isName = value => typeof value === "string" && NAME.test(value);
    const works = isName(name) && Array.isArray(content) && content.length > 0 &&
        content.every(item => Array.isArray(item) && isName(item[0]) && typeof item[1] === "string");
    return works ? { name: name.toLowerCase(), commands: content } : null;
}

async function handleImport(sock, msg, ctx, { words, wantsCommunity }) {
    const [token, newName, ...extra] = words;
    if (!token) {
        await sayFormat(sock, msg, ctx, "import");
        return;
    }
    const found = readToken(token);
    if (!found) {
        await (readPack(token)
            ? say(sock, msg, `That's a whole pack, so use ${ctx.commandPrefix}cmd pack add with it instead.`)
            : sayFormat(sock, msg, ctx, "import", BAD_TOKEN));
        return;
    }
    if (extra.length) {
        await sayFormat(sock, msg, ctx, "import", ONE_WORD);
        return;
    }
    await handleAdd(sock, msg, ctx, { name: (newName || found.name).toLowerCase(), body: found.source, wantsCommunity, format: "import" });
}

function copyTo(msg, ctx, group, scripts) {
    if (communityOf(group.id) !== communityOf(ctx.chatId)) {
        return { added: 0, problems: [": doesn't share with the community"] };
    }
    if (!isOn(group.id)) {
        return { added: 0, problems: [": custom commands are off there"] };
    }
    const taken = [];
    const problems = [];
    for (const { name, script } of scripts) {
        if (scriptsFor(group.id).some(entry => entry.name === name)) {
            taken.push(name);
            continue;
        }
        const refused = saveScript(msg, { ...ctx, chatId: group.id }, { name, source: script.source, scope: group.id, access: script.access, by: script.by, creator: script.creator });
        if (refused) {
            problems.push(`, ${name}: ${refused.problem}`);
        }
    }
    const added = scripts.length - taken.length - problems.length;
    return { added, problems: taken.length ? [`: already has ${taken.join(", ")}`, ...problems] : problems };
}

async function handleCopy(sock, msg, ctx, { name, words, wantsCommunity }) {
    const { chatId, commandPrefix, getCommunityGroups } = ctx;
    if (words.length !== 1 || wantsCommunity) {
        await sayFormat(sock, msg, ctx, "copy");
        return;
    }
    const community = communityOf(chatId);
    if (!community) {
        await say(sock, msg, "This group doesn't share with a community, so there's nowhere to copy to.");
        return;
    }
    let linkedGroups;
    try {
        const { participants } = await sock.groupMetadata(community);
        if (!isAdmin(participants, senderIds(msg))) {
            await say(sock, msg, "You need to be a community admin.");
            return;
        }
        ({ linkedGroups } = await getCommunityGroups(chatId));
    } catch (error) {
        log.warn("cmd", "Could not look up the community to copy custom commands:", error.message);
        await say(sock, msg, "I couldn't look up the community just now. Try again in a bit.");
        return;
    }
    const found = scriptsFor(chatId).filter(entry => name === "all" || entry.name === name);
    const scripts = found.filter(entry => !entry.shared);
    if (!scripts.length) {
        const missing = name === "all" ? "There aren't any here to copy." : `There's nothing here called that. ${commandPrefix}cmd list shows them all.`;
        await say(sock, msg, found.length ? "The whole community already has that." : missing);
        return;
    }
    const groups = linkedGroups.filter(group => group.id !== chatId && isGroupEnabled(group.id));
    if (!groups.length) {
        await say(sock, msg, "I'm not on in any other group in this community.");
        return;
    }
    let copied = 0;
    const skipped = [];
    for (const group of groups) {
        const { added, problems } = copyTo(msg, ctx, group, scripts);
        const title = group.subject && isPolite(group.subject) ? group.subject : "a group";
        copied += added;
        skipped.push(...problems.map(problem => `\u2010 ${title}${problem}`));
    }
    const total = scripts.length * groups.length;
    log.info("cmd", `${msg.pushName || digits(msg.key.participant)} made ${copied} of ${total} copies of custom commands from ${describeGroup(chatId)}`);
    if (!skipped.length) {
        await done(sock, msg);
        return;
    }
    await say(sock, msg, `${copied ? `Made ${copied} of the ${total} copies` : "Nothing new to copy"}. I skipped:\n${skipped.join("\n")}`);
}

async function handlePacks(sock, msg, { commandPrefix }) {
    const lines = Object.entries(PACKS).map(([name, commands]) => `\u2010 ${name}: ${commands.map(([command]) => command).join(", ")}`);
    await say(sock, msg, `Packs you can add with ${commandPrefix}cmd pack add <name>:\n${lines.join("\n")}`);
}

async function addPack(sock, msg, ctx, { words, wantsCommunity }) {
    const { chatId, commandPrefix } = ctx;
    const wanted = words[0].toLowerCase();
    const isToken = TOKEN.test(wanted);
    const found = isToken ? readPack(wanted) : Object.hasOwn(PACKS, wanted) && { name: wanted, commands: PACKS[wanted] };
    if (!found && isToken) {
        await (readToken(wanted)
            ? say(sock, msg, `That's just one command, so use ${commandPrefix}cmd import with it instead.`)
            : sayFormat(sock, msg, ctx, "pack add", BAD_TOKEN));
        return;
    }
    if (!found) {
        await say(sock, msg, `I don't have a pack called that. ${commandPrefix}cmd packs shows them all.`);
        return;
    }
    const scope = await pickScope(sock, msg, ctx, wantsCommunity);
    if (!scope) {
        return;
    }
    const pack = found.name;
    const commands = found.commands.map(([name, source]) => ({ name: name.toLowerCase(), source: cleanSource(source) }));
    if (!isPolite(pack) || commands.some(({ name, source }) => !isCleanScript(name, source))) {
        await say(sock, msg, "I can't add that pack. There's a word in it that isn't allowed.");
        return;
    }
    const skipped = [];
    for (const { name, source } of commands) {
        const isTaken = scriptsFor(chatId).some(entry => entry.name === name);
        const problem = isTaken ? "There's already one called that." : saveScript(msg, ctx, { name, source, scope, pack })?.problem;
        if (problem) {
            skipped.push(`\u2010 ${name}: ${problem}`);
        }
    }
    const added = commands.length - skipped.length;
    log.info("cmd", `${msg.pushName || digits(msg.key.participant)} added ${added} of ${commands.length} commands from the ${pack} pack in ${describeGroup(chatId)}`);
    if (!skipped.length) {
        await done(sock, msg);
        return;
    }
    await say(sock, msg, `${added ? `Added ${added} of the ${commands.length} commands in ${pack}` : `Nothing new to add from ${pack}`}. I skipped:\n${skipped.join("\n")}`);
}

async function removePack(sock, msg, { chatId, commandPrefix }, { words, wantsCommunity }) {
    const pack = words[0].toLowerCase();
    const scripts = scriptsFor(chatId).filter(entry => entry.script.pack === pack && (!wantsCommunity || entry.shared));
    if (!scripts.length) {
        await say(sock, msg, `There's no pack here called that. ${commandPrefix}cmd list shows which commands came from one.`);
        return;
    }
    removeScripts(scripts);
    log.info("cmd", `${msg.pushName || digits(msg.key.participant)} removed the ${pack} pack in ${describeGroup(chatId)}`);
    await done(sock, msg);
}

async function makePack(sock, msg, ctx, { words }) {
    const { chatId, commandPrefix } = ctx;
    const [pack, ...names] = words.map(word => word.toLowerCase());
    if (!isPolite(pack)) {
        await say(sock, msg, "I can't use that name. There's a word in it that isn't allowed.");
        return;
    }
    if (!NAME.test(pack)) {
        await sayFormat(sock, msg, ctx, "pack make", "Names can only be letters, numbers and _, up to 20 of them.");
        return;
    }
    const commands = [];
    for (const name of new Set(names)) {
        const entry = scriptsFor(chatId).find(item => item.name === name);
        if (!entry) {
            await say(sock, msg, `There's nothing here called ${name}. ${commandPrefix}cmd list shows them all.`);
            return;
        }
        if (!isFrom(msg, entry.script.by)) {
            await say(sock, msg, `You can only pack your own commands, and ${name} isn't yours.`);
            return;
        }
        commands.push([name, entry.script.source]);
    }
    const token = makeToken(pack, commands);
    if (token.length > MAX_TOKEN || !readPack(token)) {
        await say(sock, msg, "That's too much for one pack. Leave a few out.");
        return;
    }
    await say(sock, msg, `${commandPrefix}cmd pack add ${token}`);
}

const PACK_ACTIONS = {
    add: { run: addPack, least: 1, most: 1, needsAdmin: true },
    remove: { run: removePack, least: 1, most: 1, needsAdmin: true },
    make: { run: makePack, least: 2, most: Infinity }
};

async function handlePack(sock, msg, ctx, { words, wantsCommunity }) {
    const { trusted, groupAdmin } = ctx;
    const picked = (words[0] || "").toLowerCase();
    if (!Object.hasOwn(PACK_ACTIONS, picked)) {
        await sayFormat(sock, msg, ctx, "pack");
        return;
    }
    const { run, least, most, needsAdmin } = PACK_ACTIONS[picked];
    if (needsAdmin && !trusted && !groupAdmin) {
        await say(sock, msg, "You need to be a group admin or trusted.");
        return;
    }
    const rest = words.slice(1);
    if (rest.length < least || rest.length > most) {
        await sayFormat(sock, msg, ctx, `pack ${picked}`);
        return;
    }
    await run(sock, msg, ctx, { words: rest, wantsCommunity });
}

function setDms(chatIds, ids, on) {
    for (const chatId of chatIds) {
        const people = state.dms[chatId] ||= {};
        for (const id of ids) {
            if (on) {
                people[id] = true;
            } else {
                delete people[id];
            }
        }
        if (!Object.keys(people).length) {
            delete state.dms[chatId];
        }
    }
    saveState();
}

async function handleDms(sock, msg, { chatId, isGroup, commandPrefix }, { words }) {
    const ids = isGroup ? senderIds(msg) : [msg.key.remoteJid, msg.key.remoteJidAlt].filter(Boolean).map(plainId);
    const wanted = (words[0] || "").toLowerCase();
    if (wanted === "off" || (wanted === "on" && isGroup)) {
        setDms(isGroup ? [chatId] : Object.keys(state.dms), ids, wanted === "on");
        await done(sock, msg);
        return;
    }
    if (!isGroup) {
        await say(sock, msg, `Use ${commandPrefix}cmd dms off here to stop every script from messaging you. To turn it on, send ${commandPrefix}cmd dms on in the group.`);
        return;
    }
    await say(sock, msg, `Scripts in this group ${wantsDms(chatId, ids) ? "can" : "can't"} message you privately. Use ${commandPrefix}cmd dms <on|off> to change it.`);
}

async function handleHelp(sock, msg, { commandPrefix }, { words }) {
    await say(sock, msg, scriptHelp(words.join(" "), commandPrefix));
}

async function handleDocs(sock, msg) {
    await say(sock, msg, `Here are the custom commands docs: ${DOCS_LINK}`);
}

const ACTIONS = {
    help: { run: handleHelp },
    docs: { run: handleDocs },
    add: { run: handleAdd },
    gen: { run: handleGen, readsLines: true },
    aichange: { run: handleAiChange, needsSaved: true, readsLines: true },
    edit: { run: handleEdit, needsSaved: true },
    del: { run: handleDelete, needsSaved: true },
    clear: { run: handleClear },
    access: { run: handleAccess, needsSaved: true },
    cooldown: { run: handleCooldown },
    list: { run: handleList },
    source: { run: handleSource, needsSaved: true },
    test: { run: handleTest },
    export: { run: handleExport, needsSaved: true },
    import: { run: handleImport, readsLines: true },
    copy: { run: handleCopy },
    packs: { run: handlePacks },
    pack: { run: handlePack, readsLines: true },
    bundles: { run: handlePacks },
    bundle: { run: handlePack, readsLines: true },
    dms: { run: handleDms }
};

async function handleCommand(sock, msg, ctx) {
    const { chatId, text, isGroup, trusted, groupAdmin, commandPrefix } = ctx;
    const [head, ...lines] = text.trim().replace(/\r/g, "").split("\n");
    const [first, action = "", ...headWords] = head.trim().split(/\s+/);
    if (first.toLowerCase() !== "!cmd") {
        return false;
    }
    if (!isGroup) {
        if (state.everywhere && action.toLowerCase() === "dms") {
            await handleDms(sock, msg, ctx, { words: headWords });
        } else {
            await say(sock, msg, "Custom commands only work in groups.");
        }
        return true;
    }
    const picked = action.toLowerCase();
    if (!worksFor(chatId, trusted || groupAdmin || picked === "dms")) {
        return true;
    }
    if (!Object.hasOwn(ACTIONS, picked)) {
        await say(sock, msg, `Usage: ${commandPrefix}cmd <help|docs|add|gen|aichange|edit|del|clear|access|cooldown|list|source|test|export|import|copy|packs|pack|dms>\nExample:\n${commandPrefix}cmd add greet\n${GREET}`);
        return true;
    }

    const { run, needsSaved, readsLines } = ACTIONS[picked];
    const words = readsLines ? [...headWords, ...lines.join(" ").split(/\s+/)].filter(Boolean) : headWords;
    const wantsCommunity = words.length > 0 && COMMUNITY_FLAG.test(words[words.length - 1]);
    if (wantsCommunity) {
        words.pop();
    }
    const name = (words[0] || "").toLowerCase();
    const body = lines.join("\n").trim() ? lines.join("\n") : "";
    const entry = scriptsFor(chatId).find(item => item.name === name && (!wantsCommunity || item.shared));
    if (!entry && (needsSaved || (picked === "test" && name && !body))) {
        if (!name && Object.hasOwn(FORMATS, picked)) {
            await sayFormat(sock, msg, ctx, picked);
        } else {
            await say(sock, msg, name ? `There's nothing here called that. ${commandPrefix}cmd list shows them all.` : `Usage: ${commandPrefix}cmd ${picked} <name>`);
        }
        return true;
    }
    await run(sock, msg, ctx, { name, body, entry, wantsCommunity, words, rest: words.slice(1) });
    return true;
}

module.exports = {
    init,
    sawMessage,
    sawJoin,
    membersChanged,
    fire,
    handleCommand,
    isOn,
    onEverywhere,
    everywhereCommand,

    _test: {
        PACKS,
        chatFunctions: Object.keys(CHAT_FUNCTIONS),
        reset() {
            state = emptyState();
            sizes.clear();
            lastFired.clear();
            recentKeywords.clear();
            keywordBreaks.clear();
            waiting.clear();
            questions.clear();
            lastUsed.clear();
            drafts.clear();
        },
        coolDown() {
            lastFired.clear();
            recentKeywords.clear();
            keywordBreaks.clear();
        },
        coolMedia() {
            lastUsed.clear();
        },
        saveNow,
        runSchedules,
        setClock(sock, time) {
            liveSock = sock;
            lastCheck = time;
        }
    }
};
