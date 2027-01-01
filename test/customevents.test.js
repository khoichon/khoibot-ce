const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const sharp = require("sharp");

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "customevents-"));
process.env.EXTRA_TIMEZONE = "Asia/Singapore";
process.env.CUSTOMCOMMANDS_STATE_FILE = path.join(folder, "commands.json");
process.env.GROUPSTATS_STATE_FILE = path.join(folder, "stats.json");
process.env.LOCKDOWN_STATE_FILE = path.join(folder, "lockdown.json");

const G = "1@g.us";
const H = "2@g.us";
const OFF = "3@g.us";
const doc = { version: 1, trusted: [], enabledGroups: [G, H, OFF], groupSettings: {} };
const storePath = path.resolve(__dirname, "../storage/store.js");
require.cache[storePath] = { id: storePath, filename: storePath, loaded: true, exports: { getStoreDoc: () => doc, markDirty() {} } };

const aitools = require("../aitools.js");
const config = require("../config.js");
const customcommands = require("../customcommands.js");
const lockdown = require("../lockdown.js");
const mediamod = require("../mediamod.js");
const web = require("../web.js");

const ANN = { id: "100@lid", phoneNumber: "6581111111@s.whatsapp.net", name: "Ann" };
const BEN = { id: "200@lid", phoneNumber: "6582222222@s.whatsapp.net", name: "Ben" };
const BOT = { id: "999@lid" };
const { coolDown, runSchedules, setClock } = customcommands._test;
const settle = () => new Promise(resolve => setTimeout(resolve, 15));

function setup(t) {
    customcommands._test.reset();
    customcommands.everywhereCommand("true");
    config.setGroupSetting(OFF, "customcommands", false);
    config.setGroupSetting(G, "toggleai", true);
    t.after(() => lockdown._test.setActive(false));
    const sent = [];
    const everything = [];
    const members = { [G]: [ANN, BEN, BOT], [H]: [ANN, BOT], [OFF]: [ANN, BOT] };
    const sock = {
        user: { id: "6589999999:9@s.whatsapp.net", lid: "999:9@lid" },
        groupMetadata: async id => ({ subject: "Test", participants: members[id] }),
        sendMessage: async (jid, content, options) => {
            sent.push({ jid, options, ...content });
            everything.push(content);
            return { key: { id: options?.messageId || "sent" } };
        },
        ev: { emit() {} }
    };
    const shown = item => (item.jid === G ? "" : `${item.jid}: `) + (item.text ?? (item.react ? `[${item.react.text}]` : Object.keys(item)[2]));
    const said = async () => {
        await settle();
        return sent.splice(0).map(shown).join("\n");
    };
    const say = async (who, text, { chatId = G, contextInfo } = {}) => {
        coolDown();
        sent.length = 0;
        const isGroup = chatId.endsWith("@g.us");
        const key = isGroup ? { remoteJid: chatId, participant: who.id, participantAlt: who.phoneNumber, id: "m" } : { remoteJid: chatId, remoteJidAlt: who.phoneNumber, id: "m" };
        const msg = { key, pushName: who.name, message: { extendedTextMessage: { text, contextInfo } } };
        const ctx = { chatId, text, isGroup, trusted: false, groupAdmin: false, commandPrefix: "!", builtIns: new Set(["coin"]) };
        if (!await customcommands.fire(sock, msg, ctx)) {
            await customcommands.handleCommand(sock, msg, ctx);
        }
        return said();
    };
    const add = async (script, name = "x", who = ANN) => assert.equal(await say(who, `!cmd add ${name}\n${script}`), "[✅]");
    const change = async (name, ...people) => {
        coolDown();
        customcommands.membersChanged(sock, G, name, people);
        return said();
    };
    return { sock, sent, everything, say, add, change, said, members };
}

test("ai answers once a run with no wait between", async t => {
    const { say, add } = setup(t);
    const asked = [];
    let answer = "a fine day";
    t.mock.method(aitools, "answerScript", async (system, prompt) => {
        asked.push(prompt);
        if (answer instanceof Error) {
            throw answer;
        }
        return answer;
    });
    await add("cmd q:\n  reply(ai(text))\ncmd two:\n  ai(\"a\")\n  ai(\"b\")");
    assert.equal(await say(ANN, "!q hello"), "a fine day");
    assert.equal(await say(ANN, "!q hello"), "a fine day");
    answer = "you kn1hc".replace("kn1hc", [..."kn1hc"].reverse().join(""));
    assert.equal(await say(ANN, "!q again"), "None");
    answer = new Error("down");
    assert.equal(await say(ANN, "!q again"), "None");
    config.setGroupSetting(G, "toggleai", false);
    assert.equal(await say(ANN, "!q off"), "None");
    config.setGroupSetting(G, "toggleai", true);
    assert.deepEqual(asked, ["hello", "hello", "again", "again"]);
    assert.match(await say(ANN, "!cmd test x !two"), /ai more than 1 time/);
    assert.equal(asked.length, 4);
});

test("ai can answer true or false about a message", async t => {
    const { say, add } = setup(t);
    let answer = "True.";
    const asked = [];
    t.mock.method(aitools, "answerScript", async (system, prompt) => {
        asked.push(prompt);
        return answer;
    });
    await add("on \"rain\":\n    answer = ai(f\"Is this about the weather? Only say true or false: {text}\") or \"false\"\n    if \"true\" in answer.lower():\n        reply(\"bring an umbrella\")");
    assert.equal(await say(ANN, "looks like rain"), "bring an umbrella");
    assert.equal(asked[0], "Is this about the weather? Only say true or false: looks like rain");
    answer = "false";
    assert.equal(await say(ANN, "make it rain"), "");
    assert.equal(asked.length, 2);
    answer = "true";
    assert.equal(await say(ANN, "rain again"), "bring an umbrella");
});

test("join and leave events", async t => {
    const { say, add, change, sent } = setup(t);
    await add("on join:\n  reply(f\"welcome {mention(caller)}\")\non leave:\n  reply(f\"bye {mention(caller)}\")\ncmd a:\n  reply(1)");
    assert.equal(await change("join", BEN), "welcome @200");
    assert.equal(await change("join", "300@lid", "400@lid", "500@lid", "600@lid"), "welcome @300\nwelcome @400\nwelcome @500");
    assert.equal(await change("leave", { id: "200@lid" }), "bye @200");
    assert.equal(await change("join", BOT), "");
    lockdown._test.setActive(true);
    assert.equal(await change("join", BEN), "");
    lockdown._test.setActive(false);
    customcommands.everywhereCommand("false");
    assert.equal(await change("join", BEN), "");
    customcommands.everywhereCommand("true");
    assert.equal(await say(ANN, "!cmd list"), "Custom commands here:\n‐ x: on join, on leave, !a");
    assert.equal(sent.length, 0);
});

test("events without a message can't react or run", async t => {
    const { say } = setup(t);
    const tryIt = body => say(ANN, `!cmd test\n${body}`);
    assert.match(await tryIt("on join:\n  react(\"👍\")"), /no message to react to in that kind of block/);
    assert.match(await tryIt("on join:\n  run(\"!coin\")"), /run doesn't work in that kind of block/);
    assert.match(await tryIt("on lunch:\n  reply(1)"), /on works with join, leave, vote, mention, ping or a word in quotes/);
});

test("mentions", async t => {
    const { say, add } = setup(t);
    await add("on mention:\n  reply(f\"yes {caller}? {text}\")");
    assert.equal(await say(BEN, "@999 hi", { contextInfo: { mentionedJid: ["999@lid"] } }), "yes Ben? @999 hi");
    assert.equal(await say(BEN, "@999 hi", { contextInfo: { mentionedJid: ["6589999999@s.whatsapp.net"] } }), "yes Ben? @999 hi");
    assert.equal(await say(BEN, "@100 hi", { contextInfo: { mentionedJid: ["100@lid"] } }), "");
});

test("on ping goes off for the roles it lists", async t => {
    const { say, add, members } = setup(t);
    t.after(() => doc.trusted.splice(0));
    const ping = (...ids) => ({ contextInfo: { mentionedJid: ids } });
    members[G] = [{ ...ANN, admin: "admin" }, BEN, { id: "300@lid" }, BOT];
    doc.trusted.push("300@lid");
    await add("on ping admin:\n  reply(f\"admin {mention(pinged)} by {caller}\")", "a");
    assert.equal(await say(BEN, "hey @100", ping(ANN.id)), "admin @100 by Ben");
    assert.equal(await say(BEN, "hey @6581111111", ping(ANN.phoneNumber)), "admin @6581111111 by Ben");
    assert.equal(await say(ANN, "hey @100", ping(ANN.id)), "admin @100 by Ann");
    assert.equal(await say(BEN, "@200 and @100", ping(BEN.id, ANN.id)), "admin @100 by Ben");
    for (const [text, id] of [["@200", BEN.id], ["@300", "300@lid"], ["@999", "999@lid"], ["!hug @100", ANN.id]]) {
        assert.equal(await say(BEN, text, ping(id)), "", text);
    }
    assert.equal(await say(BEN, "admin"), "");
    assert.equal(await say(ANN, "!cmd del a"), "[✅]");
    await add("on ping Member, trusted:\n  reply(f\"{mention(pinged)}: {text}\")", "b");
    assert.equal(await say(ANN, "yo @200", ping(BEN.id)), "@200: yo @200");
    assert.equal(await say(ANN, "yo @300", ping("300@lid")), "@300: yo @300");
    assert.equal(await say(ANN, "yo @100", ping(ANN.id)), "");
    assert.equal(await say(ANN, "!cmd list"), "Custom commands here:\n‐ b: on ping member, trusted");
    assert.equal(await say(ANN, "!cmd del b"), "[✅]");
    doc.trusted.push("100@lid");
    await add("on ping admin:\n  reply(1)\non ping trusted:\n  reply(2)\non ping all:\n  reply(3)\non ping member:\n  reply(4)", "c");
    assert.equal(await say(BEN, "@100", ping(ANN.id)), "1\n2\n3");
    assert.equal(await say(ANN, "@200", ping(BEN.id)), "3\n4");
});

test("on ping waits as long as keywords and can be tested", async t => {
    const { sock, say, add, said } = setup(t);
    const contextInfo = { mentionedJid: [BEN.id] };
    const again = async () => {
        const msg = { key: { remoteJid: G, participant: ANN.id, id: "m" }, pushName: "Ann", message: { extendedTextMessage: { text: "@200", contextInfo } } };
        await customcommands.fire(sock, msg, { chatId: G, text: "@200", isGroup: true, trusted: false, groupAdmin: false, commandPrefix: "!", builtIns: new Set() });
        return said();
    };
    await add("on ping all:\n  reply(f\"{caller} pinged {pinged}\")");
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    assert.equal(await say(ANN, "@200", { contextInfo }), "Ann pinged @200");
    t.mock.timers.tick(14000);
    assert.equal(await again(), "");
    t.mock.timers.tick(1000);
    assert.equal(await again(), "Ann pinged @200");
    assert.equal(await say(BEN, "!cmd test x"), "on ping all\nreply: Ben pinged @200");
    assert.equal(await say(ANN, "!cmd test x hi @200", { contextInfo }), "on ping all\nreply: Ann pinged @200");
    assert.equal(await say(ANN, "!cmd test x hi"), "That message wouldn't set it off.");
    for (const body of ["on ping:", "on ping bob:", "on ping admin,:"]) {
        assert.match(await say(ANN, `!cmd test\n${body}\n  reply(1)`), /on ping works with admin, trusted, member, all, like on ping admin:/, body);
    }
    assert.equal(await say(ANN, "!cmd test\ncmd a:\n  reply(pinged)"), "!a\nreply: None");
});

test("emit reaches other scripts and can't loop", async t => {
    const { say, add } = setup(t);
    await add("cmd win:\n  emit(\"Won\", text)", "a");
    await add("on_event \"won\":\n  reply(f\"{caller} won {text}\")", "b", BEN);
    assert.equal(await say(ANN, "!win gold"), "Ann won gold");
    await add("cmd go:\n  emit(\"loop\")\non_event \"loop\":\n  set_group(\"n\", get_group(\"n\", 0) + 1)\n  emit(\"loop\")\n  emit(\"loop\")\ncmd n:\n  reply(get_group(\"n\"))", "c");
    await say(ANN, "!go");
    assert.equal(await say(ANN, "!n"), "3");
    assert.match(await say(ANN, "!cmd test a !win gold"), /emit: won/);
});

test("reminders follow the schedule limits", async t => {
    const { sock, sent, say, add, said, members } = setup(t);
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    await add("cmd r:\n  remind(caller, args[0], \"eat\")\ncmd many:\n  for n in range(3):\n    remind(caller, \"1h\", \"x\")");
    assert.match(await say(BEN, "!cmd test x !r 10m"), /30 minutes to 30 days/);
    assert.match(await say(BEN, "!cmd test x !r 31d"), /30 minutes to 30 days/);
    await say(BEN, "!r 30m");
    setClock(sock, now);
    const tick = async minutes => {
        for (let minute = 0; minute < minutes; minute++) {
            now += 60000;
            await runSchedules(now);
        }
        return said();
    };
    assert.equal(await tick(29), "");
    await runSchedules(now += 60000);
    await settle();
    assert.deepEqual(sent[0].mentions, [BEN.id]);
    assert.equal(await said(), "@200 eat");
    assert.equal(await tick(5), "");
    await say(ANN, "!many");
    assert.match(await say(ANN, "!cmd test x !many"), /only have 5 reminders/);
    now += 2 * 60 * 60000;
    assert.equal(await tick(1), "");
    await say(BEN, "!r 30m");
    members[G] = [ANN, BOT];
    assert.equal(await tick(31), "");
    members[G] = [ANN, BEN, BOT];
    await say(BEN, "!r 30m");
    await say(ANN, "!cmd del x");
    assert.equal(await tick(31), "");
});

test("posts only reach groups that allow them", async t => {
    const { say, add, sent } = setup(t);
    const script = "cmd post:\n  reply(send_to(args[0], \"hi @100\"))\ncmd id:\n  reply(group_id())";
    await add(script);
    assert.equal(await say(ANN, "!id"), G);
    await say(ANN, `!post ${H}`);
    assert.equal(await say(ANN, `!post ${OFF}`), "False");
    assert.equal(await say(ANN, "!post 9@g.us"), "False");
    assert.equal(await say(ANN, `!post ${H}`), "True");
    await say(ANN, "!cmd del x");
    customcommands._test.reset();
    customcommands.everywhereCommand("true");
    await add(script, "x", BEN);
    assert.equal(await say(ANN, `!post ${H}`), "True");
    await say(BEN, "!cmd del x");
    await add(script);
    assert.equal(await say(ANN, `!post ${H}`), `${H}: hi @100\nTrue`);
    assert.equal(sent.length, 0);
});

test("dms need a yes in that group", async t => {
    const { say, add } = setup(t);
    await add("cmd poke:\n  reply(dm(target, \"hey\"))");
    const ben = { contextInfo: { mentionedJid: [BEN.phoneNumber] } };
    assert.equal(await say(ANN, "!poke", ben), "False");
    assert.equal(await say(BEN, "!cmd dms"), "Scripts in this group can't message you privately. Use !cmd dms <on|off> to change it.");
    assert.equal(await say(BEN, "!cmd dms on"), "[✅]");
    assert.equal(await say(ANN, "!poke", ben), `${BEN.phoneNumber}: hey\n\n(from a script in Test, send !cmd dms off there to stop these)\nTrue`);
    assert.equal(await say(ANN, "!poke", ben), "True");
    assert.match(await say(BEN, "!cmd dms off", { chatId: BEN.id }), /\[✅\]/);
    assert.equal(await say(ANN, "!poke", ben), "False");
    assert.match(await say(BEN, "!cmd dms on", { chatId: BEN.id }), /send !cmd dms on in the group/);
});

test("pictures, memes and voice notes", async t => {
    const { say, add, everything } = setup(t);
    const picture = await sharp({ create: { width: 600, height: 400, channels: 3, background: "#3366aa" } }).png().toBuffer();
    let bad = false;
    const links = [];
    t.mock.method(mediamod, "getPicture", async () => ({ buffer: picture }));
    t.mock.method(mediamod, "checkPicture", async () => ({ bad }));
    t.mock.method(web, "downloadImage", async link => {
        links.push(link);
        return { buffer: link.includes("svg") ? Buffer.from("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"9\" height=\"9\"/>") : picture };
    });
    t.mock.method(aitools, "voiceNote", async (text, voice, source, options) => {
        assert.deepEqual(options, { mode: "asis" });
        return Buffer.from(`${voice} ${text}`);
    });
    await add("cmd s:\n  sticker()\ncmd m:\n  meme(args[0], \"top text\", \"<bottom> & more words than fit on one line of this\")\ncmd t:\n  tts(text)\ncmd two:\n  sticker(quoted)\n  sticker(quoted)\ncmd slur:\n  meme(quoted, reverse(\"kn1hc\"))");
    const replied = { contextInfo: { participant: BEN.id, stanzaId: "q", quotedMessage: { imageMessage: {} } } };
    const media = async (text, options) => {
        customcommands._test.coolMedia();
        everything.length = 0;
        await say(ANN, text, options);
        for (let round = 0; round < 25 && !everything.length; round++) {
            await settle();
        }
        return everything[0];
    };
    const { sticker } = await media("!s", replied);
    assert.deepEqual((({ width, height, format }) => [width, height, format])(await sharp(sticker).metadata()), [512, 512, "webp"]);
    process.env.ENABLE_WEB = "1";
    process.env.BADWORD_VISION = "0";
    assert.equal(await media("!m https://a.com/a.png"), undefined);
    assert.equal(links.length, 0);
    process.env.BADWORD_VISION = "1";
    const { image } = await media("!m https://a.com/a.png");
    assert.equal((await sharp(image).metadata()).width, 600);
    assert.notDeepEqual((await sharp(image).stats()).channels[0].stdev, 0);
    assert.equal(await media("!m https://a.com/svg"), undefined);
    bad = true;
    assert.equal(await media("!m https://a.com/a.png"), undefined);
    assert.equal(await media("!s", replied), undefined);
    assert.equal(await media("!slur", replied), undefined);
    assert.equal((await media("!t hello")).audio.toString(), "auto hello");
    assert.match(await say(ANN, "!cmd test x !two", replied), /picture more than 1 time/);
    assert.match(await say(ANN, "!cmd test x !m ftp://a"), /starts with https/);
});

test("scripts only use the ai on the desktop", async t => {
    const serve = answer => new Promise(resolve => {
        const server = http.createServer((request, response) => {
            request.resume();
            request.on("end", () => answer(request, response));
        }).listen(0, "127.0.0.1", () => resolve(server));
    });
    const send = (response, body) => {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify(body));
    };
    let broken = false;
    const desktop = await serve((request, response) => {
        if (request.url === "/api/tags") {
            send(response, { models: [] });
        } else if (broken) {
            response.statusCode = 500;
            send(response, { error: "out of memory" });
        } else {
            send(response, { message: { content: "<think>hm</think>desktop" } });
        }
    });
    t.after(() => desktop.close());
    const script = "require(process.argv[2]).default.chat = async () => ({ message: { content: 'pi' } }); const ai = require(process.argv[1]); (async () => { const log = console.log; console.log = console.error = () => {}; log(await ai[process.argv[3]]('s', 'p')); process.exit(0); })();";
    const ask = (extra, asker = "answerScript") => new Promise((resolve, reject) => {
        const env = { ...process.env, USE_DESKTOP_AI: "1", DESKTOP_AI_HOST: `http://127.0.0.1:${desktop.address().port}`, ...extra };
        require("node:child_process").execFile(process.execPath, ["-e", script, path.resolve(__dirname, "../aitools.js"), require.resolve("ollama"), asker], { env, cwd: folder }, (error, stdout) => (error ? reject(error) : resolve(stdout.trim())));
    });
    assert.equal(await ask({}), "desktop");
    assert.equal(await ask({}, "writeScript"), "desktop");
    broken = true;
    assert.equal(await ask({}, "writeScript"), "null");
    assert.equal(await ask({ USE_DESKTOP_AI: "0" }, "writeScript"), "null");
    assert.equal(await ask({}), "null");
    assert.equal(await ask({ DESKTOP_AI_HOST: "http://127.0.0.1:9" }), "null");
    assert.equal(await ask({ USE_DESKTOP_AI: "0" }), "null");
});
