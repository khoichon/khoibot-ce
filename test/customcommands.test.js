const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const STATE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "customcommands-")), "state.json");
process.env.CUSTOMCOMMANDS_STATE_FILE = STATE_FILE;
process.env.LOCKDOWN_STATE_FILE = path.join(os.tmpdir(), `khoibot-lockdown-cmd-${process.pid}.json`);

const doc = { version: 1, trusted: ["900@lid"], enabledGroups: ["1@g.us", "2@g.us", "3@g.us"], groupSettings: {} };
const storePath = path.resolve(__dirname, "../storage/store.js");
require.cache[storePath] = {
    id: storePath,
    filename: storePath,
    loaded: true,
    exports: { getStoreDoc: () => doc, markDirty() {} }
};

const aitools = require("../aitools.js");
const config = require("../config.js");
const lockdown = require("../lockdown.js");
const customcommands = require("../customcommands.js");

const ANN = { id: "100@lid", phoneNumber: "6581111111@s.whatsapp.net", name: "Ann" };
const BEN = { id: "200@lid", phoneNumber: "6582222222@s.whatsapp.net", name: "Ben" };
const MOD = { id: "300@lid", admin: "admin", name: "Mod" };
const BOSS = { id: "900@lid", name: "Boss" };
const builtIns = new Set(["coin", "wordle", "special"]);

config.setCommunity("1@g.us", "50@g.us");
config.setCommunity("2@g.us", "50@g.us");

const EXAMPLE = `on "a":
    reply("b")

cmd greet:
    count = get_user("greets", 0) + 1
    set_user("greets", count)
    reply(f"hi {caller}, thats {count} times")`;

function setup(t) {
    customcommands._test.reset();
    customcommands.everywhereCommand("true");
    t.after(() => lockdown._test.setActive(false));
    const sent = [];
    const ran = [];
    const sock = {
        groupMetadata: async () => ({ subject: "Group", participants: [ANN, BEN, MOD, BOSS] }),
        sendMessage: async (jid, content, options) => {
            sent.push({ jid, ...content, options });
            return { key: { id: "sent" } };
        },
        ev: { emit: (event, { messages }) => ran.push(...messages) }
    };
    const say = async (who, text, { chatId = "1@g.us", contextInfo, getCommunityGroups } = {}) => {
        sent.length = 0;
        ran.length = 0;
        const msg = { key: { remoteJid: chatId, participant: who.id, participantAlt: who.phoneNumber, id: "m" }, pushName: who.name, message: { extendedTextMessage: { text, contextInfo } } };
        const ctx = { chatId, text, isGroup: true, trusted: who === BOSS, groupAdmin: who === MOD, commandPrefix: "!", builtIns, getCommunityGroups };
        if (!await customcommands.fire(sock, msg, ctx)) {
            await customcommands.handleCommand(sock, msg, ctx);
        }
        return sent.map(item => item.react ? `[${item.react.text}]` : item.text).join("\n");
    };
    const add = async (script, { who = ANN, name = "x", ...options } = {}) => assert.equal(await say(who, `!cmd add ${name}\n${script}`, options), "[✅]");
    return { sock, sent, ran, say, add };
}

test("the example works", async t => {
    const { say, add } = setup(t);
    await add(EXAMPLE);
    assert.equal(await say(BEN, "a"), "b");
    assert.equal(await say(BEN, "!greet"), "hi Ben, thats 1 times");
    customcommands._test.coolDown();
    assert.equal(await say(BEN, "!greet"), "hi Ben, thats 2 times");
    customcommands._test.coolDown();
    assert.equal(await say(ANN, "!greet"), "hi Ann, thats 1 times");
});

test("keywords only match whole words", async t => {
    const { say, add } = setup(t);
    await add("on \"Cat\":\n    reply(\"meow\")\n\non \"don't\":\n    reply(\"ok\")");
    for (const text of ["cat", "my CAT!", "cat?"]) {
        assert.equal(await say(BEN, text), "meow", text);
        customcommands._test.coolDown();
    }
    for (const text of ["cats", "concat", "cat_s", "!cat", "dog"]) {
        assert.equal(await say(BEN, text), "", text);
    }
    assert.equal(await say(BEN, "I don’t know"), "ok");
});

test("keywords catch look-alike letters", async t => {
    const { say, add } = setup(t);
    await add("on \"shinuo\":\n    reply(text)\n\non \"c++\":\n    reply(\"code\")\n\non \"ok\":\n    reply(\"fine\")");
    for (const text of ["shinuo", "SHINUO", "ßħïñüö", "ẞĦÏÑÜÖ", "ßħïñüö".normalize("NFD"), "shïnuo", "ѕһіnuо", "sh1nu0", "s h i n u o", "wheres ßħïñüö lol", "shinuo and ßħïñüö"]) {
        assert.equal(await say(BEN, text), text);
        customcommands._test.coolDown();
    }
    for (const text of ["shinuos", "myshinuo", "shunio", "c", "c?", "0k", "hello there"]) {
        assert.equal(await say(BEN, text), "", text);
    }
    assert.equal(await say(BEN, "i like C++ a lot"), "code");
    assert.equal(await say(BEN, "OK"), "fine");
});

test("anywhere and contains pick how a keyword matches", async t => {
    const { say, add } = setup(t);
    await add("on \"hi\":\n    reply(\"plain\")", { name: "plain" });
    await add("on \"hi\" anywhere:\n    reply(\"anywhere\")", { name: "anywhere" });
    await add("on \"hi\" contains:\n    reply(\"contains\")", { name: "contains" });
    for (const [text, wanted] of [["hi", "plain\nanywhere\ncontains"], ["ok HI guys", "plain\nanywhere\ncontains"], ["hi hi this hi", "plain\nanywhere\ncontains"], ["this", "contains"], ["this and this", "contains"], ["hello", ""], ["!this", ""]]) {
        assert.equal(await say(BEN, text), wanted, text);
        customcommands._test.coolDown();
    }
    assert.match(await say(BEN, "!cmd list"), /"hi" anywhere[\s\S]*"hi" contains/);
    config.setGroupSetting("1@g.us", "customcommands", false);
    t.after(() => config.setGroupSetting("1@g.us", "customcommands", null));
    assert.equal(await say(BEN, "hi"), "");
    assert.equal(await say(MOD, "hi"), "plain\nanywhere\ncontains");
});

test("anywhere and contains work with phrases and look-alike letters", async t => {
    const { say, add } = setup(t);
    await add("on \"good night\" anywhere:\n    reply(\"sleep well\")\n\non \"shinuo\" contains:\n    reply(\"found\")");
    for (const [text, wanted] of [["ok Good  Night all", "sleep well"], ["gööd nïght", "sleep well"], ["good nights", ""], ["good last night", ""], ["myßħïñüös", "found"], ["xsh1nu0x", "found"], ["shin", ""]]) {
        assert.equal(await say(BEN, text), wanted, text);
        customcommands._test.coolDown();
    }
});

test("anywhere and contains have the same cooldowns and breaks as plain keywords", async t => {
    const { say, add } = setup(t);
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    for (const [flag, chatId] of [["anywhere", "1@g.us"], ["contains", "3@g.us"]]) {
        customcommands._test.coolDown();
        await add(Array.from({ length: 10 }, (_, i) => `on "w${i}" ${flag}:\n    reply("r")`).join("\n"), { chatId });
        assert.equal(await say(ANN, "w0", { chatId }), "r");
        t.mock.timers.tick(14000);
        assert.equal(await say(ANN, "w0", { chatId }), "");
        t.mock.timers.tick(1000);
        for (let i = 0; i < 9; i++) {
            assert.equal(await say(ANN, `w${i}`, { chatId }), "r");
        }
        t.mock.timers.tick(60000);
        assert.equal(await say(ANN, "w9", { chatId }), "");
        assert.equal(await say(BEN, "w9", { chatId }), "r");
        t.mock.timers.tick(120000);
        assert.equal(await say(ANN, "w9", { chatId }), "r");
    }
});

test("caller, target, text and args", async t => {
    const { say, sent, add } = setup(t);
    await add("cmd who:\n    reply(f\"{caller}|{target}|{text}|{len(args)}\")");
    assert.equal(await say(BEN, "!who one two"), "Ben|None|one two|2");
    customcommands._test.coolDown();
    assert.equal(await say(BEN, "!who @777", { contextInfo: { mentionedJid: ["777@lid"] } }), "Ben|@777|@777|1");
    assert.deepEqual(sent[0].mentions, ["777@lid"]);
    customcommands._test.coolDown();
    assert.equal(await say(BEN, "!who", { contextInfo: { participant: "778@lid", quotedMessage: { conversation: "x" } } }), "Ben|@778||0");
});

test("saved data per user, group and community", async t => {
    const { say, add } = setup(t);
    await add(`cmd hug:
    set_user("hugs", get_user("hugs", 0, target) + 1, target)
    set_group("last", {"who": [str(caller), 1]})
    set_community("all", get_community("all", 0) + 1)
cmd show:
    reply([get_user("hugs", 0), get_group("last"), get_community("all")])
cmd wipe:
    delete_user("hugs")
    delete_group("last")
    reply([get_user("hugs", 0), get_group("last", "none")])`, { name: "hugs" });
    await say(ANN, "!hug", { contextInfo: { mentionedJid: [BEN.phoneNumber] } });
    assert.equal(await say(BEN, "!show"), "[1, {'who': ['Ann', 1]}, 1]");
    assert.equal(await say(BEN, "!wipe"), "[0, 'none']");
    await add("cmd total:\n    reply([get_community(\"all\"), get_group(\"last\")])", { name: "total", chatId: "2@g.us" });
    assert.equal(await say(ANN, "!total", { chatId: "2@g.us" }), "[1, None]");
});

test("saved things have limits and nothing is kept when a script stops", async t => {
    const { say, add } = setup(t);
    await add(`cmd big:
    try:
        set_group("k", "a" * 2500)
    except as e:
        reply(e)
cmd many:
    for i in range(150):
        set_group(str(i), 1)
cmd half:
    set_group("half", 1)
    reply("no")
    reply(1 / 0)
cmd person:
    set_group("p", caller)
cmd check:
    reply([get_group("0"), get_group("half"), get_group("p")])`);
    assert.match(await say(BEN, "!big"), /too much to save/);
    assert.equal(await say(BEN, "!many"), "");
    assert.equal(await say(BEN, "!half"), "");
    assert.equal(await say(BEN, "!person"), "");
    assert.equal(await say(BEN, "!check"), "[None, None, None]");
});

test("add, edit, list, source and del", async t => {
    const { say, add } = setup(t);
    await add(EXAMPLE, { name: "Hello" });
    assert.match(await say(BEN, "!cmd add hello\ncmd other:\n    pass"), /already one called that/);
    assert.equal(await say(BEN, "!cmd list"), "Custom commands here:\n\u2010 hello: \"a\", !greet");
    assert.equal(await say(BEN, "!cmd source hello"), `\`\`\`${EXAMPLE}\`\`\``);
    assert.equal(await say(BEN, "!cmd edit hello\ncmd greet:\n    reply(\"new\")"), "[✅]");
    assert.equal(await say(BEN, "!greet"), "new");
    assert.equal(await say(ANN, "!cmd del hello"), "[✅]");
    customcommands._test.coolDown();
    assert.equal(await say(BEN, "!greet"), "");
    assert.match(await say(BEN, "!cmd del hello"), /nothing here called that/);
    assert.match(await say(BEN, "!cmd list"), /aren't any here yet/);
    assert.match(await say(BEN, "!cmd"), /^Usage: /);
    assert.match(await say(BEN, "!cmd add"), /^Usage: /);
});

test("only admins, trusted users and whoever made it can delete a command", async t => {
    const { sent, say, add } = setup(t);
    const script = "cmd hug:\n    reply(\"hug\")";
    for (const who of [ANN, MOD, BOSS]) {
        await add(script, { name: "hug" });
        assert.equal(await say(BEN, "!cmd del hug"), "Only admins or whoever made it can delete that one.");
        assert.equal(sent.length, 1);
        assert.equal(await say(BEN, `!cmd edit hug\n${script}`), "[✅]");
        assert.match(await say(BEN, "!cmd del hug"), /^Only admins/);
        assert.equal(await say(who, "!cmd del hug"), "[✅]", who.name);
        assert.match(await say(BEN, "!cmd list"), /aren't any/);
    }
    await add(script, { name: "hug" });
    await say(MOD, "!cmd access hug admins");
    assert.match(await say(BEN, "!cmd del hug"), /^Only admins/);
    assert.equal(await say(ANN, "!cmd del hug"), "[✅]");
});

test("community commands need a community admin to delete", async t => {
    const { sock, sent, say, add } = setup(t);
    const inGroup = sock.groupMetadata;
    const community = { participants: [ANN, { ...BEN, admin: "admin" }, { id: MOD.id }, BOSS] };
    sock.groupMetadata = async jid => jid === "50@g.us" ? community : inGroup(jid);
    const other = { chatId: "2@g.us" };
    for (const who of [ANN, BEN, BOSS]) {
        await add("cmd hug:\n    pass", { name: "hug -community" });
        assert.equal(await say(MOD, "!cmd del hug", other), "Only community admins or whoever made it can delete that one.");
        assert.equal(sent.length, 1);
        assert.equal(await say(who, "!cmd del hug", other), "[✅]", who.name);
        assert.match(await say(BEN, "!cmd list"), /aren't any/);
    }
    await add("cmd hug:\n    pass", { name: "hug -community" });
    sock.groupMetadata = async () => { throw new Error("offline"); };
    assert.match(await say(BEN, "!cmd del hug"), /^Only community admins/);
    assert.equal(await say(ANN, "!cmd del hug"), "[✅]");
});

test("whoever made a command can still delete it after an edit and a restart", async t => {
    const { sock, say, add } = setup(t);
    const script = "cmd hug:\n    pass";
    await add(script, { name: "hug" });
    await add(script.replace("hug", "pat"), { name: "pat" });
    await say(BEN, `!cmd edit hug\n${script}`);
    customcommands._test.saveNow();
    const saved = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    delete saved.scripts["1@g.us"].pat.creator;
    fs.writeFileSync(STATE_FILE, JSON.stringify(saved));
    const file = require.resolve("../customcommands.js");
    const cached = require.cache[file];
    delete require.cache[file];
    const fresh = require("../customcommands.js");
    require.cache[file] = cached;
    const replies = [];
    sock.sendMessage = async (jid, content) => replies.push(content.react?.text || content.text);
    for (const [who, name] of [[BEN, "hug"], [BEN, "pat"], [ANN, "hug"], [ANN, "pat"]]) {
        const msg = { key: { remoteJid: "1@g.us", participant: who.id, id: "m" }, pushName: who.name, message: {} };
        await fresh.handleCommand(sock, msg, { chatId: "1@g.us", text: `!cmd del ${name}`, isGroup: true, trusted: false, groupAdmin: false, commandPrefix: "!", builtIns });
    }
    const refused = "Only admins or whoever made it can delete that one.";
    assert.deepEqual(replies, [refused, refused, "✅", "✅"]);
});

test("names can't clash", async t => {
    const { say, add } = setup(t);
    for (const name of ["coin", "wordle", "weather", "cmd", "trust", "ping"]) {
        assert.match(await say(ANN, `!cmd add ${name}\ncmd fine:\n    pass`), /already one of my commands/, name);
        assert.match(await say(ANN, `!cmd add fine\ncmd ${name}:\n    pass`), /already one of my commands/, name);
    }
    await add("cmd mine:\n    pass");
    assert.match(await say(ANN, "!cmd add y\ncmd mine:\n    pass"), /x already makes !mine/);
    assert.match(await say(ANN, "!cmd add y\ncmd b:\n    pass\ncmd b:\n    pass"), /makes !b twice/);
    assert.match(await say(ANN, "!cmd add no-good\ncmd b:\n    pass"), /only be letters, numbers/);
    assert.match(await say(ANN, "!cmd add y\ncmd b:\n    reply("), /^Line 2: /);
});

test("scripts stay in their group unless they are for the community", async t => {
    const { say, add } = setup(t);
    await add("cmd local:\n    reply(\"local\")", { name: "local" });
    await add("cmd shared:\n    reply(\"shared\")", { name: "shared -community" });
    assert.equal(await say(BEN, "!local", { chatId: "2@g.us" }), "");
    assert.equal(await say(BEN, "!shared", { chatId: "2@g.us" }), "shared");
    assert.equal(await say(BEN, "!shared", { chatId: "3@g.us" }), "");
    assert.match(await say(BEN, "!cmd list", { chatId: "2@g.us" }), /shared \(community\): !shared/);
    assert.match(await say(BEN, "!cmd add z -community\ncmd z:\n    pass", { chatId: "3@g.us" }), /doesn't share with a community/);
});

test("a script that never ends stops quietly", async t => {
    const { say, add } = setup(t);
    await add("cmd loop:\n    reply(\"x\")\n    while True:\n        pass\ncmd spam:\n    while True:\n        reply(\"x\")");
    assert.equal(await say(BEN, "!loop"), "");
    assert.equal(await say(BEN, "!spam"), "");
    assert.match(await say(BEN, "!cmd test x !loop"), /stopped, it takes too many steps/);
});

test("slurs and porn are blocked on save and on send", async t => {
    const { say, sent, add } = setup(t);
    for (const script of ["cmd b:\n    reply(\"ch1nk\")", "on \"p*rn\":\n    reply(\"hi\")", "cmd b:\n    x = 1 # p o r n"]) {
        const said = await say(ANN, `!cmd add bad\n${script}`);
        assert.match(said, /a word in it that isn't allowed/);
        assert.doesNotMatch(said, /ch1nk|p\*rn/);
    }
    assert.match(await say(BEN, "!cmd list"), /aren't any/);
    await add("cmd echo:\n    reply(text)\ncmd build:\n    reply(reverse(\"nrop\"))\n    reply(\"fine\")\ncmd tidy:\n    reply(normalize(text))\ncmd sneak:\n    run(\"!coin \" + reverse(\"nrop\"))");
    assert.equal(await say(BEN, "!echo hello"), "hello");
    assert.equal(await say(BEN, "!build"), "fine");
    assert.equal(await say(BEN, "!tidy p.0.r.n"), "");
    for (const text of ["p*rn", "ch1nk", "c h i n k"]) {
        customcommands._test.coolDown();
        assert.equal(await say(BEN, `!echo ${text}`), "", text);
    }
    assert.equal(sent.length, 0);
    assert.match(await say(BEN, "!cmd test x !build"), /reply blocked, the word filter stopped it/);
});

test("react only takes an emoji", async t => {
    const { say, add } = setup(t);
    await add("cmd r:\n    react(\"🔥\")\ncmd k:\n    react(\"1️⃣\")\ncmd w:\n    react(\"hi\")\ncmd f:\n    react(\"🇸🇬\")");
    assert.equal(await say(BEN, "!r"), "[🔥]");
    assert.equal(await say(BEN, "!k"), "[1️⃣]");
    assert.equal(await say(BEN, "!f"), "[🇸🇬]");
    assert.equal(await say(BEN, "!w"), "");
});

test("run sends a built in command as the caller", async t => {
    const { say, ran, add } = setup(t);
    await add("cmd flip:\n    reply(run(\"!coin now\"))\ncmd self:\n    run(\"!cmd del x\")\ncmd loop:\n    run(\"!flip\")\ncmd chat:\n    run(\"yes\")");
    assert.equal(await say(BEN, "!flip"), "True");
    assert.equal(ran.length, 1);
    assert.equal(ran[0].message.extendedTextMessage.text, "!coin now");
    assert.equal(ran[0].key.participant, BEN.id);
    assert.equal(ran[0].fromScript, true);
    assert.equal(ran[0].notTrusted, true);
    for (const text of ["!self", "!loop", "!chat"]) {
        assert.equal(await say(BEN, text), "", text);
        assert.equal(ran.length, 0, text);
    }
});

test("run never gives anyone extra powers", async t => {
    const { say, ran, add } = setup(t);
    const script = "cmd sp:\n    reply(run(\"!special listgroups\"))\ncmd un:\n    reply(run(\"!trust 1\"))\ncmd wa:\n    reply(run(\"!warn @100 x\"))";
    const tries = async (who, text) => {
        customcommands._test.coolDown();
        return [await say(who, text), ran.length];
    };
    await add(script);
    for (const who of [BEN, MOD, BOSS]) {
        for (const text of ["!sp", "!un", "!wa"]) {
            assert.deepEqual(await tries(who, text), ["False", 0], `${who.name} ${text}`);
        }
    }
    await say(MOD, `!cmd edit x\n${script}`);
    assert.deepEqual(await tries(ANN, "!wa"), ["False", 0]);
    assert.deepEqual(await tries(BOSS, "!sp"), ["False", 0]);
    assert.deepEqual(await tries(BOSS, "!wa"), ["True", 1]);
    assert.deepEqual([ran[0].notTrusted, ran[0].notAdmin], [true, false]);
    await say(BOSS, `!cmd edit x\n${script}`);
    assert.deepEqual(await tries(ANN, "!sp"), ["False", 0]);
    assert.deepEqual(await tries(MOD, "!sp"), ["False", 0]);
    assert.deepEqual(await tries(BOSS, "!sp"), ["True", 1]);
    assert.equal(ran[0].notTrusted, false);
});

test("run can't spend someone else's points", async t => {
    const { say, ran, add } = setup(t);
    await add("cmd pay:\n    run(\"!casino give @100 500\")\ncmd bet:\n    run(\"!slots all\")\ncmd top:\n    run(\"!casino top\")");
    for (const [who, text, count] of [[BEN, "!pay", 0], [BEN, "!bet", 0], [BEN, "!top", 1], [ANN, "!pay", 1], [ANN, "!bet", 1]]) {
        customcommands._test.coolDown();
        await say(who, text);
        assert.equal(ran.length, count, `${who.name} ${text}`);
    }
});

test("export then import in another group", async t => {
    const { say, add } = setup(t);
    await add(EXAMPLE, { name: "hello" });
    const token = await say(BEN, "!cmd export hello");
    assert.match(token, /^!cmd import kc1[0-9a-f]+$/);
    assert.equal(await say(BEN, token, { chatId: "3@g.us" }), "[✅]");
    assert.equal(await say(BEN, "!greet", { chatId: "3@g.us" }), "hi Ben, thats 1 times");
    assert.equal(await say(BEN, "a", { chatId: "3@g.us" }), "b");
    assert.match(await say(BEN, token, { chatId: "3@g.us" }), /already one called that/);
    assert.match(await say(BEN, `${token} again`, { chatId: "3@g.us" }), /hello already makes !greet/);
    for (const bad of ["nope", "kc1ff", `${token.split(" ")[2].slice(0, -6)}`]) {
        assert.match(await say(BEN, `!cmd import ${bad}`), /token doesn't look right/);
    }
});

test("imports go through the same checks", async t => {
    const { say } = setup(t);
    const pack = value => `!cmd import kc1${require("node:zlib").deflateRawSync(JSON.stringify(value)).toString("hex")}`;
    assert.match(await say(BEN, pack(["bad", "cmd b:\n    reply(\"p*rn\")"])), /isn't allowed/);
    assert.match(await say(BEN, pack(["coin", "cmd b:\n    pass"])), /already one of my commands/);
    assert.match(await say(BEN, pack(["huge", "a".repeat(40000)])), /too long/);
    assert.match(await say(BEN, pack(["bomb", "a".repeat(5000000)])), /token doesn't look right/);
    assert.match(await say(BEN, pack({ name: 1 })), /token doesn't look right/);
});

test("names and everything scripts send go through the word filter", async t => {
    const { say, sent, ran, add } = setup(t);
    const media = require("../scriptmedia.js");
    const made = ["makeVoice", "makeSticker", "makeMeme"].map(name => t.mock.method(media, name, async () => Buffer.from("x")));
    for (const name of ["ch1nk", "c_h_i_n_k", "сhіnk"]) {
        assert.match(await say(ANN, `!cmd add ${name}\ncmd fine:\n    pass`), /isn't allowed/, name);
        assert.match(await say(ANN, `!cmd add fine\ncmd ${name}:\n    pass`), /isn't allowed/, name);
    }
    const bad = "reverse(\"kn1hc\")";
    const sends = [
        `reply(${bad})`, `reply_to(message, ${bad})`, `send_poll(${bad}, ["a", "b"])`, `send_poll("q", ["a", ${bad}])`,
        `ask(caller, ${bad}, 1)`, `confirm(${bad}, caller, 1)`, `menu(["a", ${bad}], "q", caller, 1)`, `tts(${bad})`,
        `meme(quoted, "a", ${bad})`, `sticker("https://example.com/" + ${bad})`, `remind(caller, "1h", ${bad})`,
        `send_to("2@g.us", ${bad})`, `dm(caller, ${bad})`, `run("!coin " + ${bad})`, `react(replace("🇨🇭x🇮🇳🇰", "x", ""))`
    ];
    await say(BEN, "!cmd dms on");
    for (const send of sends) {
        customcommands._test.coolDown();
        customcommands._test.coolMedia();
        await add(`cmd t:\n    ${send}`);
        assert.equal(await say(BEN, "!t", { contextInfo: { participant: ANN.id, stanzaId: "q", quotedMessage: { imageMessage: {} } } }), "", send);
        assert.deepEqual([sent.length, ran.length], [0, 0], send);
        assert.match(await say(BEN, "!cmd test x"), /blocked, the word filter stopped it/, send);
        await say(ANN, "!cmd del x");
    }
    assert.ok(made.every(({ mock }) => mock.callCount() === 0));
});

test("swear words can't be names, whatever the mod settings are", async t => {
    const { say, sent, add } = setup(t);
    t.after(() => {
        for (const setting of ["antibadword", "antibadwordnosay"]) {
            config.setGroupSetting("1@g.us", setting, false);
        }
    });
    await add("cmd a:\n    reply(\"a\")", { name: "mine" });
    const pack = value => `!cmd pack add kc1${require("node:zlib").deflateRawSync(JSON.stringify(value)).toString("hex")}`;
    for (const [antibadword, nosay] of [[false, false], [true, false], [false, true]]) {
        config.setGroupSetting("1@g.us", "antibadword", antibadword);
        config.setGroupSetting("1@g.us", "antibadwordnosay", nosay);
        assert.match(await say(ANN, "!cmd add test \ncmd fuck:\n reply(“test”)"), /isn't allowed/);
        assert.equal(await say(ANN, "!fuck"), "");
        for (const name of ["fuck", "FUCK", "fuuuck", "f_u_c_k", "fück", "ƒuсk", "fuck_you", "sh1t", "shit2", "bullshit", "b1tch", "d1ckhead", "pussy", "ch1nk", "nigga"]) {
            for (const text of [`!cmd add ${name}\ncmd b:\n    pass`, `!cmd add b\ncmd ${name}:\n    pass`, `!cmd edit mine\ncmd ${name}:\n    pass`]) {
                assert.match(await say(ANN, text), /isn't allowed/, text);
            }
            assert.match(await say(ANN, `!cmd pack make ${name} mine`), /isn't allowed/, name);
            for (const value of [[name, [["b", "cmd b:\n    pass"]]], ["fine", [["b", `cmd ${name}:\n    pass`]]], ["fine", [[name, "cmd b:\n    pass"]]]]) {
                assert.match(await say(MOD, pack(value)), /(?:isn't allowed)/, name);
                assert.ok(!sent[0].text.includes(name));
            }
        }
        const token = await say(ANN, "!cmd export mine");
        assert.match(await say(ANN, `${token} sh1t`), /isn't allowed/);
    }
    assert.match(await say(ANN, "!cmd list"), /here:\n. mine: !a$/);
    for (const name of ["cocktail", "peacock", "saltwater", "ashita", "scunthorpe", "dickens", "cockpit", "classic", "count", "shift", "duck", "a1"]) {
        await add(`cmd ${name}:\n    reply("ok")`, { name });
        assert.equal(await say(BEN, `!${name}`), "ok", name);
    }
});

test("swear words never get sent, whatever the mod settings are", async t => {
    const { sock, say, sent, ran, add } = setup(t);
    const media = require("../scriptmedia.js");
    const made = ["makeVoice", "makeSticker", "makeMeme"].map(name => t.mock.method(media, name, async () => Buffer.from("x")));
    t.after(() => {
        for (const setting of ["antibadword", "antibadwordnosay"]) {
            config.setGroupSetting("1@g.us", setting, false);
        }
    });
    const sends = [
        "reply(\"oh shit\")", "reply(\"what the f.u.c.k\")", "reply(\"5h1t happens\")", "reply(reverse(\"kcuf\"))", "reply_to(message, \"shit\")",
        "send_poll(\"shit?\", [\"a\", \"b\"])", "send_poll(\"q\", [\"a\", \"shit\"])", "ask(caller, \"shit\", 1)", "confirm(\"shit\", caller, 1)",
        "menu([\"a\", \"shit\"], \"q\", caller, 1)", "tts(\"shit\")", "meme(quoted, \"a\", \"shit\")", "sticker(\"https://example.com/shit\")",
        "remind(caller, \"1h\", \"shit\")", "send_to(\"2@g.us\", \"shit\")", "dm(caller, \"shit\")", "run(\"!coin shit\")", "react(\"🇫🇺🇨🇰\")"
    ];
    await say(BEN, "!cmd dms on");
    for (const [antibadword, nosay] of [[false, false], [true, false], [false, true]]) {
        config.setGroupSetting("1@g.us", "antibadword", antibadword);
        config.setGroupSetting("1@g.us", "antibadwordnosay", nosay);
        for (const send of sends) {
            customcommands._test.coolDown();
            customcommands._test.coolMedia();
            await add(`cmd t:\n    ${send}`);
            assert.equal(await say(BEN, "!t", { contextInfo: { participant: ANN.id, stanzaId: "q", quotedMessage: { imageMessage: {} } } }), "", send);
            assert.deepEqual([sent.length, ran.length], [0, 0], send);
            assert.match(await say(BEN, "!cmd test x"), /blocked, the word filter stopped it/, send);
            await say(ANN, "!cmd del x");
        }
    }
    assert.ok(made.every(({ mock }) => mock.callCount() === 0));

    await add("on \"shit\":\n    reply(\"language!\")\ncmd edit1:\n    edit_own(reply(\"fine\"), \"shit\")\ncmd draw:\n    reply(ascii_art(\"SHIT\"))\ncmd say:\n    reply(text)");
    assert.equal(await say(BEN, "oh shit"), "language!");
    assert.equal(await say(BEN, "!edit1"), "fine");
    assert.equal(await say(BEN, "!draw"), "");
    for (const text of ["peacock cocktail", "it's hit or miss", "salt-water taffy, a class act", "this hit", "ashita no joe", "count to 10"]) {
        customcommands._test.coolDown();
        assert.equal(await say(BEN, `!say ${text}`), text);
    }

    await add("cmd later:\n    remind(caller, \"1h\", \"swap me\")", { name: "later" });
    await say(BEN, "!later");
    customcommands._test.saveNow();
    const file = require.resolve("../customcommands.js");
    const cached = require.cache[file];
    fs.writeFileSync(STATE_FILE, fs.readFileSync(STATE_FILE, "utf8").replace("\"text\":\"swap me\"", "\"text\":\"shit\""));
    delete require.cache[file];
    const fresh = require("../customcommands.js");
    require.cache[file] = cached;
    const now = Date.now() + 3600000;
    sent.length = 0;
    fresh._test.setClock(sock, now);
    await fresh._test.runSchedules(now + 1000);
    assert.equal(sent.length, 0);
    customcommands._test.setClock(sock, now);
    await customcommands._test.runSchedules(now + 1000);
    assert.match(sent[0].text, /swap me/);
});

test("a pack goes from one group to another and back out", async t => {
    const { say, add } = setup(t);
    const there = { chatId: "3@g.us" };
    await add("cmd hug:\n    reply(\"hug\")", { name: "hug" });
    await add("cmd pat:\n    reply(\"pat\")", { name: "pat -community" });
    await add("cmd bens:\n    pass", { name: "bens", who: BEN });
    const token = await say(ANN, "!cmd pack make Cuddles hug PAT hug");
    assert.match(token, /^!cmd pack add kc1[0-9a-f]+$/);
    assert.equal(await say(ANN, "!cmd bundle make cuddles hug pat"), token);
    assert.equal(await say(BEN, token, there), "You need to be a group admin or trusted.");
    assert.equal(await say(MOD, token, there), "[✅]");
    assert.equal(await say(BEN, "!hug", there), "hug");
    assert.equal(await say(BEN, "!pat", there), "pat");
    await add("cmd own:\n    pass", { name: "own", ...there });
    await say(BEN, "!cmd edit pat\ncmd pat:\n    reply(\"new\")", there);
    assert.equal(await say(BEN, "!cmd list", there), "Custom commands here:\n\u2010 hug (cuddles pack): !hug\n\u2010 pat (cuddles pack): !pat\n\u2010 own: !own");
    assert.equal(await say(BEN, "!cmd pack remove cuddles", there), "You need to be a group admin or trusted.");
    assert.equal(await say(BOSS, "!cmd bundle remove Cuddles", there), "[✅]");
    assert.equal(await say(BEN, "!cmd list", there), "Custom commands here:\n\u2010 own: !own");
    assert.match(await say(MOD, "!cmd pack remove cuddles", there), /no pack here called that/);
    assert.match(await say(BEN, "!cmd list"), /hug: !hug/);
    assert.match(await say(ANN, "!cmd pack make mine bens"), /only pack your own commands, and bens isn't yours/);
    assert.match(await say(ANN, "!cmd pack make mine nope"), /nothing here called nope/);
    assert.match(await say(ANN, "!cmd pack make no-good hug"), /only be letters, numbers/);
    assert.match(await say(ANN, "!cmd pack make ch1nk hug"), /can't use that name/);
    assert.match(await say(ANN, "!cmd pack make mine"), /^Usage: !cmd pack make/);
    assert.match(await say(MOD, "!cmd pack add"), /^Usage: !cmd pack add/);
    assert.match(await say(ANN, "!cmd pack"), /^Usage: /);
    assert.match(await say(MOD, token.replace("pack add", "import"), there), /whole pack, so use !cmd pack add/);
});

test("community admins can copy commands to the other groups", async t => {
    const { sock, sent, say: sayPlain, add } = setup(t);
    const linkedGroups = [["1@g.us", "Main"], ["2@g.us", "Trivia"], ["4@g.us", "Art"], ["5@g.us", "Bots"], ["6@g.us", "Elsewhere"]].map(([id, subject]) => ({ id, subject }));
    const inGroup = sock.groupMetadata;
    sock.groupMetadata = async jid => jid === "50@g.us" ? { participants: [{ ...ANN, admin: "superadmin" }, BEN, { id: MOD.id }, BOSS] } : inGroup(jid);
    const say = (who, text, options) => sayPlain(who, text, { getCommunityGroups: async () => ({ linkedGroups }), ...options });
    const list = chatId => sayPlain(BEN, "!cmd list", { chatId });
    doc.enabledGroups.push("4@g.us", "5@g.us");
    for (const id of ["4@g.us", "5@g.us"]) {
        config.setCommunity(id, "50@g.us");
    }
    config.setGroupSetting("5@g.us", "communitywide", false);
    t.after(() => {
        doc.enabledGroups.splice(3);
        for (const id of ["4@g.us", "5@g.us"]) {
            config.setCommunity(id, null);
        }
    });

    await add("cmd hug:\n    reply(\"hug\")", { name: "hug", who: BEN });
    await add("cmd pat:\n    reply(\"pat\")", { name: "pat" });
    await add("cmd hug:\n    reply(\"mine\")", { name: "hug", chatId: "2@g.us" });
    for (const who of [BEN, MOD, BOSS]) {
        assert.equal(await say(who, "!cmd copy all"), "You need to be a community admin.");
    }
    assert.match(await list("4@g.us"), /aren't any/);

    await say(MOD, "!cmd access hug admins");
    assert.equal(await say(ANN, "!cmd copy HUG"), "Made 1 of the 3 copies. I skipped:\n\u2010 Trivia: already has hug\n\u2010 Bots: doesn't share with the community");
    assert.equal(sent.length, 1);
    assert.equal(await say(BEN, "!hug", { chatId: "2@g.us" }), "mine");
    assert.equal(await list("4@g.us"), "Custom commands here:\n\u2010 hug (admins): !hug");
    customcommands._test.saveNow();
    const saved = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")).scripts;
    assert.deepEqual(saved["4@g.us"].hug.by, saved["1@g.us"].hug.by);
    assert.equal(saved["6@g.us"], undefined);
    assert.match(await say(ANN, "!cmd del hug", { chatId: "4@g.us" }), /^Only admins/);
    assert.equal(await say(BEN, "!cmd del hug", { chatId: "4@g.us" }), "[✅]");
    assert.match(await list(), /hug \(admins\): !hug/);
    assert.equal(await say(ANN, "!cmd copy hug"), "Made 1 of the 3 copies. I skipped:\n\u2010 Trivia: already has hug\n\u2010 Bots: doesn't share with the community");

    linkedGroups.splice(3);
    assert.equal(await say(ANN, "!cmd copy pat"), "[✅]");
    assert.equal(await say(ANN, "!cmd copy all"), "Nothing new to copy. I skipped:\n\u2010 Trivia: already has hug, pat\n\u2010 Art: already has hug, pat");
    assert.match(await say(BEN, "!cmd del pat", { chatId: "4@g.us" }), /^Only admins/);
    assert.equal(await say(ANN, "!cmd del pat", { chatId: "4@g.us" }), "[✅]");
    assert.match(await list(), /pat: !pat/);
    assert.equal(await say(ANN, "!cmd copy all"), "Made 1 of the 4 copies. I skipped:\n\u2010 Trivia: already has hug, pat\n\u2010 Art: already has hug");

    await add("cmd wave:\n    pass", { name: "wave" });
    await add("cmd wave:\n    pass", { name: "hello", chatId: "2@g.us" });
    assert.equal(await say(ANN, "!cmd copy wave"), "Made 1 of the 2 copies. I skipped:\n\u2010 Trivia, wave: hello already makes !wave.");
    await add("cmd shared:\n    pass", { name: "shared -community" });
    assert.equal(await say(ANN, "!cmd copy shared"), "The whole community already has that.");
    assert.match(await say(ANN, "!cmd copy nope"), /nothing here called that/);
    for (const text of ["!cmd copy", "!cmd copy hug pat", "!cmd copy hug -community"]) {
        assert.match(await say(ANN, text), /^Usage: !cmd copy <name\|all>/);
    }
    assert.match(await say(ANN, "!cmd copy all", { chatId: "3@g.us" }), /doesn't share with a community/);
    assert.match(await say(ANN, "!cmd copy hug", { getCommunityGroups: async () => { throw new Error("offline"); } }), /couldn't look up the community/);
});

test("copies get the same checks as new commands", async t => {
    const { sock, sent, add } = setup(t);
    sock.groupMetadata = async () => ({ participants: [{ ...ANN, admin: "admin" }] });
    await add("cmd hug:\n    pass", { name: "hug" });
    customcommands._test.saveNow();
    const file = require.resolve("../customcommands.js");
    const cached = require.cache[file];
    fs.writeFileSync(STATE_FILE, fs.readFileSync(STATE_FILE, "utf8").replace("    pass", "    reply('p*rn')"));
    delete require.cache[file];
    const fresh = require("../customcommands.js");
    require.cache[file] = cached;
    const msg = { key: { remoteJid: "1@g.us", participant: ANN.id }, pushName: "Ann", message: {} };
    const ctx = { chatId: "1@g.us", isGroup: true, trusted: false, groupAdmin: false, commandPrefix: "!", builtIns, getCommunityGroups: async () => ({ linkedGroups: [{ id: "2@g.us", subject: "ch1nk" }] }) };
    sent.length = 0;
    await fresh.handleCommand(sock, msg, { ...ctx, text: "!cmd copy hug" });
    assert.equal(sent[0].text, "Nothing new to copy. I skipped:\n\u2010 a group, hug: I can't save that. There's a word in it that isn't allowed.");
    await fresh.handleCommand(sock, msg, { ...ctx, chatId: "2@g.us", text: "!cmd list" });
    assert.match(sent[1].text, /aren't any/);
});

test("packs can be for the whole community", async t => {
    const { say, add } = setup(t);
    await add("cmd hug:\n    reply(\"hug\")", { name: "hug", chatId: "3@g.us" });
    const token = await say(ANN, "!cmd pack make cuddles hug", { chatId: "3@g.us" });
    assert.match(await say(MOD, `${token} -community`, { chatId: "3@g.us" }), /doesn't share with a community/);
    assert.equal(await say(MOD, `${token} -community`), "[✅]");
    assert.equal(await say(BEN, "!hug", { chatId: "2@g.us" }), "hug");
    assert.match(await say(BEN, "!cmd list", { chatId: "2@g.us" }), /hug \(community\) \(cuddles pack\): !hug/);
    assert.equal(await say(MOD, "!cmd pack remove cuddles -community", { chatId: "2@g.us" }), "[✅]");
    assert.match(await say(BEN, "!cmd list"), /aren't any/);
});

test("packs skip what's taken and get the same checks", async t => {
    const { say, sent, add } = setup(t);
    const pack = value => `!cmd pack add kc1${require("node:zlib").deflateRawSync(JSON.stringify(value)).toString("hex")}`;
    const command = name => [name, `cmd ${name}:\n    reply("${name}")`];
    await add("cmd hug:\n    reply(\"mine\")", { name: "hug" });
    await add("cmd poke:\n    reply(\"mine\")", { name: "other" });
    assert.equal(
        await say(MOD, pack(["cuddles", [command("hug"), command("pat"), command("poke"), command("coin")]])),
        "Added 1 of the 4 commands in cuddles. I skipped:\n\u2010 hug: There's already one called that.\n\u2010 poke: other already makes !poke.\n\u2010 coin: !coin is already one of my commands. Pick another name."
    );
    assert.equal(await say(BEN, "!hug"), "mine");
    assert.equal(await say(BEN, "!pat"), "pat");
    assert.match(await say(MOD, pack(["cuddles", [command("hug")]])), /^Nothing new to add from cuddles\. I skipped:/);
    assert.equal(await say(MOD, "!cmd pack remove cuddles"), "[✅]");
    assert.match(await say(BEN, "!cmd list"), /hug: !hug\n. other: !poke$/);
    for (const value of [["ch1nk", [command("a")]], ["fine", [command("a"), command("ch1nk")]], ["fine", [command("a"), ["b", "cmd b:\n    reply(\"p*rn\")"]]]]) {
        const said = await say(MOD, pack(value));
        assert.match(said, /can't add that pack/);
        assert.doesNotMatch(said, /ch1nk|p\*rn/);
        assert.equal(sent.length, 1);
    }
    for (const value of [["fine", []], ["no good", [command("a")]], ["fine", [["a"]]], ["fine", [["x y", ""]]], [1, []], { name: 1 }, ["bomb", [["a", "a".repeat(5000000)]]]]) {
        assert.match(await say(MOD, pack(value)), /token doesn't look right/);
    }
    assert.match(await say(MOD, pack(["fine", "cmd a:\n    pass"])), /just one command, so use !cmd import/);
    assert.match(await say(BEN, "!cmd list"), /hug: !hug\n. other: !poke$/);
});

test("a pack that's too big to share gets refused", async t => {
    const { say, add } = setup(t);
    const names = Array.from({ length: 16 }, (_, index) => `c${index}`);
    for (const name of names) {
        await add(`cmd ${name}:\n    reply("${"hello ".repeat(600)}")`, { name });
    }
    assert.match(await say(ANN, `!cmd pack make big ${names.join(" ")}`), /too much for one pack/);
    assert.match(await say(ANN, `!cmd pack make big ${names.slice(0, 10).join(" ")}`), /^!cmd pack add kc1/);
});

test("built in packs can be listed and added by name", async t => {
    const { say } = setup(t);
    t.after(() => delete customcommands._test.PACKS.cuddles);
    assert.match(await say(BEN, "!cmd packs"), /^Packs you can add with !cmd pack add <name>:\n. examples: ex_reply, /);
    assert.equal(await say(BEN, "!cmd bundles"), await say(BEN, "!cmd packs"));
    assert.match(await say(MOD, "!cmd pack add cuddles"), /don't have a pack called that/);
    customcommands._test.PACKS.cuddles = [["hug", "cmd hug:\n    reply(\"hug\")"]];
    assert.match(await say(BEN, "!cmd packs"), /cuddles: hug$/);
    assert.equal(await say(MOD, "!cmd pack add Cuddles"), "[✅]");
    assert.equal(await say(BEN, "!hug"), "hug");
});

test("the examples pack works, and so does !cmd test on all of it", async t => {
    const { say, sent, add } = setup(t);
    const { PACKS } = customcommands._test;
    assert.equal(await say(MOD, "!cmd pack add examples"), "[✅]");
    const listed = await say(BEN, "!cmd list");
    const quoted = { participant: ANN.id, stanzaId: "q", quotedMessage: { imageMessage: {} } };
    const wants = {
        ex_react: "react: 👋", ex_edit: "edit: done!", ex_poll: "poll: What's for lunch?", ex_reminder: "remind: go stretch", ex_dm: "dm blocked, they haven't turned dms on",
        ex_ai: "ai: say something", ex_random_fact: "fact a message", ex_sticker: "picture: a sticker", ex_meme: "picture: me making commands", ex_voice_note: "tts: hello",
        ex_pin: "pin blocked, the bot isn't an admin", ex_schedule: "every 30d\nreply: ", ex_on: "\"ex_word\"\nreply: ", ex_economy: "you have 20 ex coins", ex_ascii_art: "█"
    };
    for (const [name] of PACKS.examples) {
        assert.ok(name.startsWith("ex_") && listed.includes(`${name} (examples pack): `), name);
        for (const contextInfo of [undefined, quoted]) {
            const shown = await say(BEN, `!cmd test ${name}`, { contextInfo });
            assert.doesNotMatch(shown, /stopped|does nothing|word filter|wouldn't|nothing here/, name);
            assert.ok(shown.includes(`!${name}\n`), name);
            if (contextInfo || !["ex_sticker", "ex_meme", "ex_pin"].includes(name)) {
                assert.ok(shown.includes(wants[name] || "reply: "), `${name}: ${shown}`);
            }
        }
    }
    assert.match(await say(BEN, "!cmd test ex_rps !ex_rps rock"), /I picked (rock|paper|scissors), you (win|lose|tie)$/);
    assert.match(await say(BEN, "!cmd test ex_args !ex_args red blue"), /2 words and the first one is red$/);
    assert.equal(await say(BEN, "!ex_reply"), "hi Ben");
    assert.equal(await say(BEN, "!ex_react"), "[👋]");
    assert.equal(await say(BEN, "!ex_multiline"), "*Group rules*\n1. be nice\n2. no spam\n3. drink water");
    assert.match(await say(BEN, "!ex_economy"), /here's 20/);
    customcommands._test.coolDown();
    assert.match(await say(BEN, "!ex_economy"), /come back tomorrow, you have 20 ex coins/);
    assert.equal(await say(BEN, "!ex_tags"), "Ben is a Knight now");
    assert.match(await say(MOD, "!ex_access"), /you're in/);
    await say(BEN, "!ex_poll");
    assert.deepEqual(sent[0].poll.values, ["rice", "noodles", "nothing"]);
    assert.equal(await say(BEN, "ex_word"), "someone said the word");
    assert.equal(await say(BEN, "myex_parts"), "I saw ex_part in there");
    assert.equal(await say(MOD, "!cmd pack remove examples"), "[✅]");
    assert.match(await say(BEN, "!cmd list"), /aren't any/);
    await add("cmd ex_poll:\n    reply(\"mine\")", { name: "ex_poll" });
    assert.match(await say(MOD, "!cmd pack add examples"), /^Added 25 of the 26 commands in examples\. I skipped:\n. ex_poll: There's already one called that\.$/);
});

test("help covers every function and all of its examples work", async t => {
    const { say, add } = setup(t);
    const { FUNCTION_DOCS } = require("../scriptdocs.js");
    const { FUNCTIONS } = require("../scriptlib.js");
    const documented = Object.values(FUNCTION_DOCS).flatMap(Object.keys).sort();
    assert.deepEqual(documented, [...Object.keys(FUNCTIONS), ...customcommands._test.chatFunctions].sort());
    const start = await say(BEN, "!cmd help");
    assert.equal(await say(ANN, start.slice(start.indexOf("!cmd add"), start.indexOf("\n\nNow"))), "[✅]");
    assert.equal(await say(BEN, "!greet"), "hi Ben");
    for (const topic of ["triggers", "scripts", "packs", "examples", "functions"]) {
        assert.match(await say(BEN, `!cmd help ${topic}`), new RegExp(`^\\*${topic}\\*`));
    }
    assert.match(await say(BEN, "!cmd help nope"), /don't have any help on that/);
    const contextInfo = { participant: ANN.id, stanzaId: "q", mentionedJid: [ANN.id], quotedMessage: { imageMessage: {} } };
    for (const [group, functions] of Object.entries(FUNCTION_DOCS)) {
        const shown = await say(BEN, `!cmd help ${group.toUpperCase()}`);
        assert.equal(shown.split("\n").length, Object.keys(functions).length + 2, group);
        for (const [name, [call, about, example]] of Object.entries(functions)) {
            assert.ok(call.startsWith(`${name}(`) && example.includes(`${name}`), name);
            assert.ok(shown.includes(`${call}: ${about}, like \`${example}\``), name);
            assert.doesNotMatch(await say(BEN, `!cmd test\ncmd t:\n    ${example}`, { contextInfo }), /stopped|Line|word filter/, example);
        }
    }
    assert.match(await say(BEN, "!cmd help send_poll()"), /^send_poll\(question, options\): /);
    await add("cmd check:\n    reply(is_porn(text))", { name: "check" });
    assert.equal(await say(BEN, "!check hello"), "False");
    assert.match(await say(BEN, "!cmd source check"), /is_porn/);
    assert.match(await say(ANN, "!cmd add bad\ncmd b:\n    reply(is_porn(\"p*rn\"))"), /isn't allowed/);
    await add("cmd sneak:\n    reply(\"is_\" + reverse(\"nrop\"))", { name: "sneak" });
    assert.equal(await say(BEN, "!sneak"), "");
});

test("every script in the readme works", async t => {
    const { say } = setup(t);
    const text = fs.readFileSync(path.join(__dirname, "../README.md"), "utf8").replace(/\r/g, "");
    const scripts = [...text.matchAll(/```\n(!cmd add (\w+)[\s\S]*?)\n```/g)];
    assert.ok(scripts.length);
    for (const [, script, name] of scripts) {
        customcommands._test.reset();
        customcommands.everywhereCommand("true");
        assert.equal(await say(ANN, script), "[✅]", name);
        assert.doesNotMatch(await say(BEN, `!cmd test ${name}`), /stopped|word filter/, name);
    }
});

test("!cmd docs sends the link to the docs", async t => {
    const { say } = setup(t);
    assert.equal(await say(BEN, "!cmd docs"), "Here are the custom commands docs: https://khoichon.dev/khoibot-docs/custom-commands");
    assert.match(await say(BEN, "!cmd"), /<help\|docs\|add/);
    assert.match(await say(BEN, "!cmd help"), /!cmd docs has the link/);
    customcommands.everywhereCommand("false");
    assert.equal(await say(BEN, "!cmd docs"), "");
});

test("getting the format wrong shows the right one", async t => {
    const { say, add } = setup(t);
    await add("cmd hug:\n    pass", { name: "hug" });
    const token = await say(ANN, "!cmd export hug");
    const wrong = {
        add: ["!cmd add", "!cmd add greet", "!cmd add greet cmd greet: reply(\"hi\")", "!cmd add my thing\ncmd a:\n    pass", "!cmd add no-good\ncmd a:\n    pass", "!cmd add a\nreply(\"hi\")", "!cmd add a\ncmd a\n    pass", "!cmd add a\ncmd a:\npass"],
        edit: ["!cmd edit", "!cmd edit hug", "!cmd edit hug me\ncmd a:\n    pass", "!cmd edit hug\ncmd a\n    pass"],
        import: ["!cmd import", "!cmd import nope", `${token} my name`, `${token} no-good`],
        "pack add": ["!cmd pack add", "!cmd pack add kc1ff", "!cmd pack add examples please"],
        "pack remove": ["!cmd pack remove"],
        "pack make": ["!cmd pack make", "!cmd pack make fun", "!cmd pack make no-good hug"],
        pack: ["!cmd pack", "!cmd pack examples"]
    };
    for (const [action, texts] of Object.entries(wrong)) {
        for (const text of texts) {
            assert.match(await say(MOD, text), new RegExp(`(^|\n\n)Usage: !cmd ${action} <[^]*\nExample:\n!cmd ${action} `), text);
        }
    }
    assert.match(await say(BEN, "!cmd list"), /here:\n. hug: !hug$/);
    for (const text of ["!cmd add hug\ncmd a:\n    pass", "!cmd add coin\ncmd a:\n    pass", "!cmd add a\ncmd a:\n    reply(\"ch1nk\")"]) {
        assert.doesNotMatch(await say(BEN, text), /Usage/, text);
    }
    const shown = await say(BEN, "!cmd import");
    assert.equal(await say(BEN, shown.slice(shown.lastIndexOf("!cmd import"))), "[✅]");
    assert.equal(await say(BEN, "!greet"), "hi Ben");
});

test("test shows what would happen without doing it", async t => {
    const { say, sent, ran, add } = setup(t);
    await add("cmd n:\n    set_group(\"n\", get_group(\"n\", 0) + 1)\n    reply(get_group(\"n\"))\n    react(\"🔥\")\n    run(\"!coin\")\n    run(\"!trust 1\")\ncmd q:\n    pass");
    const shown = "!n\nreply: 1\nreact: 🔥\nrun: !coin\nrun blocked, not allowed";
    assert.equal(await say(BEN, "!cmd test x !n"), shown);
    assert.equal(await say(BEN, "!cmd test x"), `${shown}\n\n!q\ndoes nothing`);
    assert.equal(sent.length, 1);
    assert.equal(ran.length, 0);
    assert.match(await say(BEN, "!cmd test x hello"), /wouldn't set it off/);
    assert.equal(await say(BEN, "!cmd test\ncmd new:\n    reply(1 / 0)"), "!new\nstopped, Line 2: you can't divide by zero");
    assert.match(await say(BEN, "!cmd list"), /x: !n, !q/);
});

test("cooldowns keep triggers from spamming", async t => {
    const { say, add } = setup(t);
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    await add("on \"hi\":\n    reply(\"hey\")\ncmd go:\n    reply(\"gone\")");
    assert.equal(await say(ANN, "hi"), "hey");
    assert.equal(await say(BEN, "hi"), "");
    assert.equal(await say(BEN, "!go"), "gone");
    assert.equal(await say(BEN, "!go"), "");
    t.mock.timers.tick(3000);
    assert.equal(await say(BEN, "!go"), "gone");
    assert.equal(await say(BEN, "hi"), "");
    t.mock.timers.tick(11000);
    assert.equal(await say(BEN, "hi"), "");
    t.mock.timers.tick(1000);
    assert.equal(await say(BEN, "hi"), "hey");
});

test("a group only gets so many keyword replies a minute", async t => {
    const { say, add } = setup(t);
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    await add(Array.from({ length: 10 }, (_, i) => `on "w${i}":\n    reply("r")`).join("\n"), { name: "one" });
    await add("on \"w0\":\n    reply(\"s\")\non \"z\":\n    reply(\"z\")", { name: "two" });
    assert.equal(await say(BEN, "w0 w1 w2 w3 w4"), "r\nr\nr");
    for (let i = 3; i < 10; i++) {
        assert.equal(await say(BEN, `w${i}`), "r");
    }
    assert.equal(await say(BEN, "z"), "");
    t.mock.timers.tick(60000);
    assert.equal(await say(ANN, "z"), "z");
});

test("someone who sets off too many keywords gets ignored for 2 minutes", async t => {
    const { say, add } = setup(t);
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    const words = Array.from({ length: 12 }, (_, i) => `on "w${i}":\n    reply("r")`);
    await add(words.slice(0, 10).join("\n"), { name: "one" });
    await add(`${words.slice(10).join("\n")}\ncmd go:\n    reply("gone")`, { name: "two" });
    await add("on \"w0\":\n    reply(\"far\")", { chatId: "3@g.us" });
    for (let i = 0; i < 10; i++) {
        assert.equal(await say(BEN, `w${i}`), "r");
        t.mock.timers.tick(5000);
    }
    t.mock.timers.tick(10000);
    assert.equal(await say(BEN, "w10"), "");
    assert.equal(await say(BEN, "w0", { chatId: "3@g.us" }), "");
    assert.equal(await say(BEN, "!go"), "gone");
    assert.equal(await say(ANN, "w10"), "r");
    for (let i = 0; i < 3; i++) {
        t.mock.timers.tick(119999);
        assert.equal(await say(BEN, "w11"), "");
    }
    t.mock.timers.tick(120000);
    assert.equal(await say(BEN, "w11"), "r");
});

test("two bots can't keep each other going", async t => {
    const { say, add } = setup(t);
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    await add(Array.from({ length: 10 }, (_, i) => `on "w${i}":\n    reply("w${(i + 1) % 10}")`).join("\n"));
    let text = "w0";
    let replies = 0;
    while (text && replies < 100) {
        text = await say(BEN, text);
        replies += text ? 1 : 0;
        t.mock.timers.tick(2000);
    }
    assert.equal(replies, 10);
});

test("slow loops stop too", async t => {
    const { say, add } = setup(t);
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    await add(Array.from({ length: 10 }, (_, i) => `on "w${i}":\n    reply("r")`).join("\n"));
    for (let i = 0; i < 40; i++) {
        assert.equal(await say(BEN, `w${i % 10}`), i < 30 ? "r" : "", `${i}`);
        t.mock.timers.tick(13000);
    }
    assert.equal(await say(ANN, "w0"), "r");
    t.mock.timers.tick(600000);
    assert.equal(await say(BEN, "w0"), "r");
});

test("clear deletes everything after a yes from an admin", async t => {
    const { sock, say, add } = setup(t);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const settle = () => new Promise(resolve => setImmediate(resolve));
    assert.equal(await say(MOD, "!cmd clear"), "There aren't any here to clear.");
    await add("cmd one:\n    reply(\"1\")", { name: "one" });
    assert.match(await say(MOD, "!cmd clear"), /delete the only custom command here\.\nReply yes/);
    assert.equal(await say(MOD, "nope"), "");
    await settle();
    await add("cmd two:\n    reply(\"2\")", { name: "two -community" });
    await add("cmd far:\n    reply(\"3\")", { name: "far", chatId: "2@g.us" });
    assert.equal(await say(ANN, "!cmd clear"), "You need to be a group admin or trusted.");
    assert.match(await say(MOD, "!cmd clear"), /all 2 custom commands here\. 1 of them will be gone from the whole community too/);
    assert.match(await say(MOD, "!cmd clear"), /another question/);
    assert.equal(await say(ANN, "yes"), "");
    t.mock.timers.tick(60000);
    await settle();
    assert.equal(await say(MOD, "yes"), "");
    assert.match(await say(BEN, "!cmd list"), /one: !one\n.*two \(community\)/);
    const send = sock.sendMessage;
    sock.sendMessage = async () => undefined;
    await say(BOSS, "!cmd clear");
    sock.sendMessage = send;
    assert.equal(await say(BOSS, "yes"), "");
    assert.match(await say(BEN, "!cmd list"), /one: !one/);
    await say(BOSS, "!cmd clear");
    await say(BOSS, "yes");
    await settle();
    assert.match(await say(BEN, "!cmd list"), /aren't any/);
    assert.match(await say(BEN, "!cmd list", { chatId: "2@g.us" }), /here:\n. far: !far$/);
});

test("replies go through the queue, even for trusted people", async t => {
    const { say, sent, add } = setup(t);
    await add(EXAMPLE);
    await say(BOSS, "!greet");
    assert.equal(sent[0].options.quoted.fromAi, true);
    assert.equal(sent[0].options.priority, "high");
    await say(BOSS, "a");
    assert.equal(sent[0].options.priority, "normal");
});

test("lockdown and switched off groups stay quiet", async t => {
    const { say, add } = setup(t);
    await add(EXAMPLE);
    lockdown._test.setActive(true);
    assert.equal(await say(BEN, "a"), "");
    assert.equal(await say(BEN, "!greet"), "");
    lockdown._test.setActive(false);
    doc.enabledGroups.shift();
    t.after(() => doc.enabledGroups.unshift("1@g.us"));
    assert.equal(await say(BOSS, "a"), "");
});

test("custom commands are off until someone turns them on", async t => {
    const { say, add } = setup(t);
    t.after(() => {
        config.replaceEverywhere("customcommands", true, null);
        config.replaceEverywhere("customcommands", false, null);
    });
    const other = { chatId: "3@g.us" };
    await add(EXAMPLE);
    await add(EXAMPLE, other);
    assert.match(customcommands.everywhereCommand("false"), /now off/);
    for (const text of ["a", "!greet", "!cmd", "!cmd list", "!cmd del x"]) {
        assert.equal(await say(BOSS, text), "", text);
    }
    config.setGroupSetting("3@g.us", "customcommands", true);
    assert.equal(await say(BEN, "a", other), "");
    assert.equal(customcommands.isOn("3@g.us"), false);
    config.setGroupSetting("3@g.us", "customcommands", false);
    customcommands.everywhereCommand("on");
    assert.equal(await say(BEN, "a"), "b");
    assert.equal(await say(BEN, "!greet", other), "hi Ben, thats 1 times");
    config.setGroupSetting("3@g.us", "customcommands", false);
    assert.equal(await say(BEN, "!cmd list", other), "");
    assert.equal(customcommands.isOn("1@g.us"), true);
    config.setGroupSetting("1@g.us", "customcommands", false);
    assert.equal(customcommands.isOn("2@g.us"), false);
    config.setGroupSetting("1@g.us", "customcommands", true);
    assert.equal(customcommands.isOn("2@g.us"), true);
    customcommands.everywhereCommand("off");
    assert.equal(customcommands.isOn("2@g.us"), false);
});

test("turning them off in a group makes them admin only", async t => {
    const { sock, sent, say, add } = setup(t);
    const turn = on => config.setGroupSetting("1@g.us", "customcommands", on);
    t.after(() => turn(null));
    await add(EXAMPLE);
    await add("cmd limited:\n    reply(\"secret\")", { name: "limited" });
    await say(MOD, "!cmd access limited tag Knight");
    await add("cmd spin:\n    reply(run(\"!special\"))", { name: "spin" });
    await add("on join:\n    reply(\"welcome\")", { name: "door" });
    await add("cmd old:\n    reply(2)", { name: "old" });
    const token = (await say(ANN, "!cmd export old")).split(" ").pop();
    await say(ANN, "!cmd del old");
    turn(false);
    const script = "cmd new:\n    reply(1)";
    for (const text of ["a", "!greet", "!cmd", "!cmd list", `!cmd add new\n${script}`, `!cmd edit x\n${script}`, "!cmd del x", `!cmd import ${token} new`, "!cmd pack add examples", "!cmd pack remove examples"]) {
        assert.equal(await say(BEN, text), "", text);
        assert.equal(await say(ANN, text, { chatId: "2@g.us" }), "", text);
    }
    for (const who of [MOD, BOSS]) {
        customcommands._test.coolDown();
        assert.equal(await say(who, "a"), "b");
        assert.equal(await say(who, "!greet"), `hi ${who.name}, thats 1 times`);
        assert.equal(await say(who, "!limited"), "");
        assert.equal(await say(who, "!spin"), "False");
        assert.equal(await say(who, `!cmd add new\n${script}`), "[✅]");
        assert.equal(await say(who, "!cmd del new"), "[✅]");
        assert.equal(await say(who, `!cmd import ${token} new`), "[✅]");
        assert.equal(await say(who, "!cmd del new"), "[✅]");
        await say(who, "!cmd pack add examples");
        assert.match(await say(who, "!cmd list"), /examples pack/);
        assert.equal(await say(who, "!cmd pack remove examples"), "[✅]");
    }
    assert.equal(await say(BEN, "!cmd dms on"), "[✅]");
    assert.equal(await say(BEN, "!cmd dms off"), "[✅]");
    for (const [who, welcome] of [[BEN, []], [MOD, ["welcome"]]]) {
        sent.length = 0;
        customcommands.membersChanged(sock, "1@g.us", "join", [who.id]);
        await new Promise(resolve => setTimeout(resolve, 15));
        assert.deepEqual(sent.map(item => item.text), welcome);
    }
    turn(true);
    customcommands._test.coolDown();
    assert.equal(await say(BEN, "a"), "b");
});

test("a member's script can wait for an answer when an admin sets it off", async t => {
    const { sent, say, add } = setup(t);
    const turn = on => config.setGroupSetting("1@g.us", "customcommands", on);
    t.after(() => turn(null));
    await add("cmd quiz:\n    reply(ask(target, \"tea?\"))", { name: "quiz" });
    turn(false);
    const contextInfo = { mentionedJid: [BEN.id] };
    const settle = () => new Promise(resolve => setTimeout(resolve, 15));
    assert.equal(await say(BEN, "!quiz", { contextInfo }), "");
    for (const who of [MOD, BOSS]) {
        customcommands._test.coolDown();
        assert.match(await say(who, "!quiz", { contextInfo }), /tea\?/);
        await settle();
        await say(BEN, "sure");
        await settle();
        assert.equal(sent.map(item => item.text).join(), "sure");
    }
    turn(true);
    customcommands._test.coolDown();
    assert.match(await say(ANN, "!quiz", { contextInfo }), /tea\?/);
    await settle();
    turn(false);
    await say(BEN, "sure");
    await settle();
    assert.equal(sent.length, 0);
});

test("text over several lines is sent as typed", async t => {
    const { say, add } = setup(t);
    await add("cmd rubancore:\n reply(\"*first* line\nsecond _line_\n\nthird line\")", { name: "rubancore" });
    assert.equal(await say(BEN, "!rubancore"), "*first* line\nsecond _line_\n\nthird line");
    assert.match(await say(ANN, "!cmd add bad\ncmd bad:\n reply(\"hi\nch1nk\")"), /isn't allowed/);
});

test("broken scripts aren't saved", async t => {
    const { say } = setup(t);
    assert.match(await say(ANN, "!cmd add x\ny = 1"), /^There's no cmd name/);
    assert.match(await say(ANN, "!cmd add x\ncmd a:\n    import os"), /^Line 2: import doesn't work here/);
    assert.match(await say(ANN, "!cmd list"), /aren't any/);
});

test("the community flag goes at the end", async t => {
    const { say, add } = setup(t);
    const script = "cmd hey:\n    reply(\"yo\")";
    const other = { chatId: "2@g.us" };
    assert.match(await say(ANN, `!cmd add -community hey\n${script}`), /^Names can only be/);
    assert.equal(await say(ANN, "!cmd list", other), "There aren't any here yet. !cmd shows how to make one.");
    assert.equal(await say(ANN, `!cmd add hey -community\n${script}`), "[✅]");
    assert.match(await say(ANN, "!cmd list", other), /hey \(community\)/);
    const token = await say(ANN, "!cmd export hey");
    await say(ANN, "!cmd del hey");
    assert.match(await say(ANN, token.replace("import ", "import -community ")), /token doesn't look right/);
    for (const text of [`${token} -community`, `${token} hey -community`, `${token.replace("import ", "import\n")} -community`]) {
        assert.equal(await say(ANN, text), "[✅]", text);
        assert.match(await say(ANN, "!cmd list", other), /hey \(community\)/);
        assert.equal(await say(ANN, "!cmd del hey"), "[✅]");
    }
    await add(script, { name: "hey" });
    assert.match(await say(ANN, "!cmd list", other), /aren't any/);
});

test("the mod setting only shows while the bot wide switch is on", t => {
    setup(t);
    const { modSettings } = require("../help.js");
    const { catalog } = require("../aiactions.js");
    const shown = () => {
        const customCommands = customcommands.onEverywhere();
        return [modSettings(customCommands).join("\n"), catalog({ trusted: true, customCommands }).match(/!mod can change.*/)[0]]
            .map(text => text.includes("customcommandsenabled"));
    };
    assert.deepEqual(shown(), [true, true]);
    customcommands.everywhereCommand("off");
    assert.deepEqual(shown(), [false, false]);
});

test("the bot wide switch explains itself", t => {
    setup(t);
    assert.match(customcommands.everywhereCommand(), /are on for the whole bot/);
    assert.match(customcommands.everywhereCommand("maybe"), /^Usage: /);
    assert.match(customcommands.everywhereCommand("toggle"), /now off/);
    assert.match(customcommands.everywhereCommand("toggle"), /now on in every group/);
});

test("everything survives a restart", async t => {
    const { say, add } = setup(t);
    await add(EXAMPLE);
    await say(MOD, await say(ANN, "!cmd pack make kept x"), { chatId: "3@g.us" });
    await say(BEN, "!greet");
    customcommands._test.saveNow();
    const file = require.resolve("../customcommands.js");
    const cached = require.cache[file];
    delete require.cache[file];
    const fresh = require("../customcommands.js");
    require.cache[file] = cached;
    const sent = [];
    const sock = { groupMetadata: async () => ({ participants: [BEN] }), sendMessage: async (jid, content) => sent.push(content.text) };
    const msg = { key: { remoteJid: "1@g.us", participant: BEN.id }, pushName: "Ben", message: {} };
    await fresh.fire(sock, msg, { chatId: "1@g.us", text: "!greet", isGroup: true, trusted: false, groupAdmin: false, commandPrefix: "!", builtIns });
    assert.deepEqual(sent, ["hi Ben, thats 2 times"]);
    await fresh.handleCommand(sock, msg, { chatId: "3@g.us", text: "!cmd list", isGroup: true, trusted: false, groupAdmin: false, commandPrefix: "!", builtIns });
    assert.match(sent[1], /x \(kept pack\)/);
});

const SNACK = "cmd snack:\n    reply(f\"{caller} wants a snack\")";
const DRAFT = { stanzaId: "sent" };
const FAILED = "I couldn't make that one, try wording it differently.";

function writes(t, ...answers) {
    const asked = [];
    t.mock.method(aitools, "writeScript", async (system, prompt) => {
        asked.push(prompt);
        return answers.length > 1 ? answers.shift() : answers[0];
    });
    return asked;
}

test("gen drafts a script and save keeps it", async t => {
    const { say } = setup(t);
    const asked = writes(t, `Here you go:\n\`\`\`python\n${SNACK}\n\`\`\`\nEnjoy!`);
    assert.equal(await say(ANN, "!cmd gen Snack ask\nfor a snack"), `\`\`\`${SNACK}\`\`\`\n\nReply save to this to keep it, or use !cmd gen redo <what to change>.`);
    assert.match(asked[0], /snack: ask for a snack/);
    assert.equal(await say(ANN, "!snack"), "");
    assert.equal(await say(ANN, "save"), "");
    assert.equal(await say(ANN, "save", { contextInfo: { stanzaId: "other" } }), "");
    assert.equal(await say(BEN, "save", { contextInfo: DRAFT }), "");
    assert.equal(await say(ANN, "save", { contextInfo: DRAFT, chatId: "2@g.us" }), "");
    assert.equal(await say(ANN, "SAVE", { contextInfo: DRAFT }), "[✅]");
    assert.equal(await say(ANN, "!snack"), "Ann wants a snack");
    assert.equal(await say(ANN, "save", { contextInfo: DRAFT }), "");
    assert.equal(await say(ANN, "!cmd del snack"), "[✅]");
});

test("gen shares with the community when asked", async t => {
    const { say } = setup(t);
    writes(t, SNACK);
    await say(ANN, "!cmd gen snack ask for a snack -community");
    assert.equal(await say(ANN, "Save", { contextInfo: DRAFT }), "[✅]");
    assert.equal(await say(BEN, "!snack", { chatId: "2@g.us" }), "Ben wants a snack");
    customcommands._test.coolMedia();
    assert.match(await say(ANN, "!cmd gen wave wave -community", { chatId: "3@g.us" }), /doesn't share with a community/);
});

test("gen redo shows how to add words to a keyword", async t => {
    const { say } = setup(t);
    for (const flag of ["", " contains", " anywhere"]) {
        customcommands._test.coolMedia();
        const script = `on "cat"${flag}:\n    reply("meow")`;
        const asked = writes(t, script, `${script}\n\non "kitty"${flag}:\n    reply("meow")`);
        await say(ANN, "!cmd gen meow say meow to cats");
        assert.match(await say(ANN, "!cmd gen redo kitty too"), /on "kitty"/);
        assert.ok(asked[1].includes(script) && asked[1].includes(`on "alpaca"${flag}:`) && asked[1].endsWith("What to change: kitty too"));
    }
    customcommands._test.coolMedia();
    const asked = writes(t, SNACK, SNACK.replace("a snack", "two snacks"));
    await say(ANN, "!cmd gen snack ask for a snack");
    await say(ANN, "!cmd gen redo ask for two");
    assert.ok(!asked[1].includes("llama"));
});

test("drafts that change nothing get another go", async t => {
    const { say } = setup(t);
    const both = "cmd snack:\n    if text:\n        reply(\"yum\")\n    else:\n        reply(\"yum\")";
    const early = "on \"snack\":\n    if text:\n        reply(\"yum\")\n        return\n    reply(\"yum\")";
    const fine = "cmd snack:\n    for word in args:\n        if word == \"a\":\n            return\n    if text:\n        reply(\"yum\")\n        return\n    reply(\"no\")";
    let asked = writes(t, both, SNACK);
    assert.match(await say(ANN, "!cmd gen snack ask for a snack"), /wants a snack/);
    assert.match(asked[1], /The if on line 2 does the same thing either way/);
    asked = writes(t, SNACK, early, SNACK.replace("a snack", "two snacks"));
    assert.equal(await say(ANN, "!cmd gen redo ask for two"), FAILED);
    assert.match(asked[1], /It's the same script as before/);
    asked = writes(t, early, SNACK.replace("a snack", "two snacks"));
    assert.match(await say(ANN, "!cmd gen redo ask for two"), /wants two snacks/);
    assert.match(asked[1], /The if on line 2 does the same thing either way/);
    asked = writes(t, fine);
    assert.match(await say(ANN, "!cmd gen redo say no"), /reply\("no"\)/);
    assert.equal(asked.length, 1);
});

test("gen redo changes the draft and drafts run out", async t => {
    const { say } = setup(t);
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    const asked = writes(t, SNACK, SNACK.replace("a snack", "two snacks"), SNACK.replace("a snack", "two snacks please"));
    assert.match(await say(ANN, "!cmd gen redo do more"), /^You don't have a draft right now/);
    await say(ANN, "!cmd gen snack ask for a snack");
    assert.match(await say(BEN, "!cmd gen redo ask for two"), /^You don't have a draft right now/);
    assert.match(await say(ANN, "!cmd gen redo ask for two"), /wants two snacks/);
    assert.match(await say(ANN, "!cmd gen redo ask for two again"), /wants two snacks please/);
    assert.equal(await say(ANN, "!cmd gen wave wave at people"), "You can only do that once a minute.");
    assert.ok(asked[1].includes(SNACK) && asked[1].includes("ask for two"));
    t.mock.timers.tick(599000);
    assert.equal(await say(ANN, "save", { contextInfo: DRAFT }), "[✅]");
    assert.equal(await say(ANN, "!snack"), "Ann wants two snacks please");
    await say(ANN, "!cmd gen wave wave at people");
    t.mock.timers.tick(600000);
    assert.equal(await say(ANN, "save", { contextInfo: DRAFT }), "");
    assert.match(await say(ANN, "!cmd gen redo wave more"), /^You don't have a draft right now/);
});

test("gen needs the pc on", async t => {
    const { say } = setup(t);
    writes(t, null);
    assert.equal(await say(ANN, "!cmd gen snack ask for a snack"), "The PC is not currently available, try again later.");
    assert.equal(await say(ANN, "save", { contextInfo: DRAFT }), "");
});

test("gen tries a broken script once more", async t => {
    const { say } = setup(t);
    const asked = writes(t, "cmd snack:\n    import time", SNACK);
    assert.match(await say(ANN, "!cmd gen snack ask for a snack"), /wants a snack/);
    assert.match(asked[1], /import doesn't work here/);
    for (const broken of ["not a script", "cmd snack:\n    feed(caller)", "cmd coin:\n    reply(\"hi\")", `cmd snack:\n    reply("${[..."kn1hc"].reverse().join("")}")`]) {
        customcommands._test.coolMedia();
        const tries = writes(t, broken);
        assert.equal(await say(ANN, "!cmd gen snack ask for a snack"), FAILED, broken);
        assert.equal(tries.length, 2);
    }
});

test("gen says when scripts can't do it", async t => {
    const { say, add } = setup(t);
    for (const answer of ["CAN'T: scripts can't kick people", "Can’t: scripts can't kick people\n\ncmd snack:\n    reply(1)", "```\nCAN'T: scripts can't kick people\n```"]) {
        customcommands._test.coolMedia();
        const asked = writes(t, answer);
        assert.equal(await say(ANN, "!cmd gen snack kick whoever says snack"), "I can't make that one, scripts can't kick people");
        assert.equal(asked.length, 1);
        assert.equal(await say(ANN, "save", { contextInfo: DRAFT }), "");
    }
    await add(SNACK, { name: "snack" });
    customcommands._test.coolMedia();
    writes(t, "CAN'T: scripts can't kick people");
    assert.equal(await say(ANN, "!cmd aichange snack kick them too"), "I can't make that one, scripts can't kick people");
    assert.equal(await say(ANN, "!snack"), "Ann wants a snack");
});

test("gen uses on ping when they ask about pings", async t => {
    const { say } = setup(t);
    const right = "on ping admin:\n    reply(f\"leave {pinged} alone\")";
    let asked = writes(t, "cmd calm:\n    if is_admin(caller):\n        reply(\"no\")", right);
    assert.match(await say(ANN, "!cmd gen calm whenever someone pings an admin say no"), /on ping admin:/);
    assert.match(asked[1], /go off by itself when someone gets pinged/);
    customcommands._test.coolMedia();
    asked = writes(t, "cmd calm:\n    reply(f\"leave {pinged} alone\")", right);
    assert.match(await say(ANN, "!cmd gen calm leave them alone"), /on ping admin:/);
    assert.match(asked[1], /pinged only works in on ping/);
});

test("gen has a cooldown for each person and checks the name first", async t => {
    const { say, add } = setup(t);
    const asked = writes(t, SNACK);
    await add("cmd taken:\n    reply(\"hi\")", { name: "taken" });
    for (const [text, wanted] of [["!cmd gen", /^Usage: !cmd gen <name>/], ["!cmd gen snack", /^Usage: !cmd gen <name>/], ["!cmd gen redo", /^Usage: !cmd gen redo/], ["!cmd gen coin flip it", /already one of my commands/], ["!cmd gen taken say hi", /already one called that/], ["!cmd gen a-b say hi", /letters, numbers/], [`!cmd gen snack ${"a".repeat(1001)}`, /under 1000/]]) {
        assert.match(await say(ANN, text), wanted, text);
    }
    assert.equal(asked.length, 0);
    assert.match(await say(ANN, "!cmd gen snack ask for a snack"), /wants a snack/);
    assert.equal(await say(ANN, "!cmd gen snack ask for a snack"), "You can only do that once a minute.");
    assert.match(await say(BEN, "!cmd gen snack ask for a snack"), /wants a snack/);
    assert.equal(asked.length, 2);
});

test("gen and save follow the admin only toggle and name clashes", async t => {
    const { say, add } = setup(t);
    const asked = writes(t, SNACK);
    t.after(() => config.setGroupSetting("1@g.us", "customcommands", null));
    await say(ANN, "!cmd gen snack ask for a snack");
    config.setGroupSetting("1@g.us", "customcommands", false);
    assert.equal(await say(ANN, "save", { contextInfo: DRAFT }), "");
    assert.equal(await say(BEN, "!cmd gen snack ask for a snack"), "");
    assert.equal(asked.length, 1);
    assert.match(await say(MOD, "!cmd gen snack ask for a snack"), /wants a snack/);
    config.setGroupSetting("1@g.us", "customcommands", null);
    await add("cmd other:\n    reply(\"hi\")", { name: "snack", who: BEN });
    assert.match(await say(ANN, "save", { contextInfo: DRAFT }), /already one called that/);
    await say(BEN, "!cmd del snack");
    assert.equal(await say(ANN, "save", { contextInfo: DRAFT }), "[✅]");
});

test("gen is off where !ai is off", async t => {
    const { say } = setup(t);
    const asked = writes(t, SNACK);
    t.after(() => config.setGroupSetting("1@g.us", "toggleai", true));
    await say(ANN, "!cmd gen snack ask for a snack");
    config.setGroupSetting("1@g.us", "toggleai", false);
    assert.equal(await say(BEN, "!cmd gen snack ask for a snack"), "The AI commands are switched off in this chat.");
    assert.equal(await say(ANN, "!cmd gen redo more snacks"), "The AI commands are switched off in this chat.");
    assert.equal(asked.length, 1);
    assert.equal(await say(ANN, "save", { contextInfo: DRAFT }), "[✅]");
});

test("aichange changes a saved command and keeps who made it", async t => {
    const { say, add } = setup(t);
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    await add(SNACK, { name: "snack" });
    const asked = writes(t, SNACK.replace("a snack", "two snacks"), SNACK.replace("a snack", "six snacks"), SNACK.replace("a snack", "ten snacks"));
    assert.match(await say(BEN, "!cmd aichange Snack ask\nfor two"), /wants two snacks[\s\S]*Reply save to this/);
    assert.ok(asked[0].includes(SNACK) && asked[0].includes("ask for two"));
    assert.equal(await say(BEN, "!snack"), "Ben wants a snack");
    assert.match(await say(BEN, "!cmd aichange snack ask for six"), /wants six snacks/);
    assert.match(await say(BEN, "!cmd gen redo ask for ten"), /wants ten snacks/);
    t.mock.timers.tick(3000);
    assert.ok(asked[2].includes("six snacks"));
    assert.equal(await say(ANN, "save", { contextInfo: DRAFT }), "");
    assert.equal(await say(BEN, "Save", { contextInfo: DRAFT }), "[✅]");
    assert.equal(await say(BEN, "!snack"), "Ben wants ten snacks");
    assert.equal(await say(BEN, "save", { contextInfo: DRAFT }), "");
    assert.equal(await say(BEN, "!cmd del snack"), "Only admins or whoever made it can delete that one.");
    assert.equal(await say(ANN, "!cmd del snack"), "[✅]");
});

test("aichange works on community commands and keeps access and packs", async t => {
    const { say, add } = setup(t);
    await add(SNACK, { name: "snack -community" });
    writes(t, SNACK.replace("a snack", "two snacks"));
    await say(BEN, "!cmd aichange snack ask for two", { chatId: "2@g.us" });
    assert.equal(await say(BEN, "save", { contextInfo: DRAFT, chatId: "2@g.us" }), "[✅]");
    assert.equal(await say(ANN, "!snack"), "Ann wants two snacks");
    await say(MOD, "!cmd access snack admins");
    assert.equal(await say(ANN, "!cmd aichange snack ask for two"), "Only group admins and trusted users can change that one.");
    writes(t, SNACK.replace("a snack", "three snacks"));
    await say(MOD, "!cmd aichange snack ask for three");
    assert.equal(await say(MOD, "save", { contextInfo: DRAFT }), "[✅]");
    assert.equal(await say(ANN, "!cmd access snack"), "snack works for admins.");
    await say(MOD, "!cmd pack add examples");
    customcommands._test.coolMedia();
    writes(t, "cmd ex_reply:\n    reply(\"yo\")");
    await say(BEN, "!cmd aichange ex_reply say yo");
    assert.equal(await say(BEN, "save", { contextInfo: DRAFT }), "[✅]");
    assert.match(await say(BEN, "!cmd list"), /ex_reply \(examples pack\): !ex_reply/);
});

test("aichange has the same limits as gen but no wait", async t => {
    const { say, add } = setup(t);
    await add(SNACK, { name: "snack" });
    const asked = writes(t, SNACK.replace("a snack", "two snacks"));
    t.after(() => {
        config.setGroupSetting("1@g.us", "toggleai", true);
        config.setGroupSetting("1@g.us", "customcommands", null);
    });
    assert.match(await say(BEN, "!cmd aichange"), /^Usage: !cmd aichange <name>/);
    assert.match(await say(BEN, "!cmd aichange snack"), /^Usage: !cmd aichange <name>/);
    assert.match(await say(BEN, "!cmd aichange nope say hi"), /^There's nothing here called that/);
    config.setGroupSetting("1@g.us", "toggleai", false);
    assert.equal(await say(BEN, "!cmd aichange snack say hi"), "The AI commands are switched off in this chat.");
    config.setGroupSetting("1@g.us", "toggleai", true);
    assert.equal(asked.length, 0);
    await say(BEN, "!cmd gen wave wave at people");
    assert.match(await say(BEN, "!cmd aichange snack say hi"), /wants two snacks/);
    assert.equal(await say(BEN, "!cmd gen wave wave at people"), "You can only do that once a minute.");
    await say(ANN, "!cmd aichange snack say hi");
    config.setGroupSetting("1@g.us", "customcommands", false);
    assert.equal(await say(ANN, "save", { contextInfo: DRAFT }), "");
    customcommands._test.coolMedia();
    assert.equal(await say(ANN, "!cmd aichange snack say hi"), "");
    config.setGroupSetting("1@g.us", "customcommands", null);
    await say(MOD, "!cmd access snack admins");
    assert.equal(await say(ANN, "save", { contextInfo: DRAFT }), "Only group admins and trusted users can change that one.");
    assert.equal(await say(ANN, "!cmd gen redo say hi"), "Only group admins and trusted users can change that one.");
    await say(MOD, "!cmd del snack");
    assert.match(await say(ANN, "save", { contextInfo: DRAFT }), /^That one's been deleted/);
    assert.match(await say(ANN, "!cmd gen redo say hi"), /^That one's been deleted/);
    await add(SNACK, { name: "snack" });
    writes(t, null);
    customcommands._test.coolMedia();
    assert.equal(await say(ANN, "!cmd aichange snack say hi"), "The PC is not currently available, try again later.");
    const tries = writes(t, "cmd snack:\n    feed(caller)");
    customcommands._test.coolMedia();
    assert.equal(await say(ANN, "!cmd aichange snack say hi"), FAILED);
    assert.equal(tries.length, 2);
    assert.equal(await say(ANN, "!snack"), "Ann wants a snack");
});

test("cooldown sets how long commands and keywords wait in the group", async t => {
    const { say, add } = setup(t);
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    const waits = async (text, reply, seconds, chatId = "1@g.us") => {
        t.mock.timers.tick(60 * 60 * 1000);
        assert.equal(await say(BEN, text, { chatId }), reply);
        t.mock.timers.tick(seconds * 1000 - 1);
        assert.equal(await say(BEN, text, { chatId }), "");
        t.mock.timers.tick(1);
        assert.equal(await say(BEN, text, { chatId }), reply);
    };
    await add("cmd hey:\n    reply(\"yo\")\n\non \"cat\":\n    reply(\"meow\")", { name: "hey -community" });
    await waits("!hey", "yo", 3);
    await waits("cat", "meow", 15);
    assert.equal(await say(MOD, "!cmd cooldown 1 5"), "[✅]");
    await waits("!hey", "yo", 1);
    await waits("cat", "meow", 5);
    await waits("!hey", "yo", 3, "2@g.us");
    await waits("cat", "meow", 15, "2@g.us");
    assert.equal(await say(BOSS, "!cmd cooldown 3600 3"), "[✅]");
    await waits("!hey", "yo", 3600);
    await waits("cat", "meow", 3);
    assert.equal(await say(MOD, "!cmd cooldown Reset"), "[✅]");
    await waits("!hey", "yo", 3);
    await waits("cat", "meow", 15);
});

test("cooldown shows the numbers and only takes good ones from admins", async t => {
    const { say } = setup(t);
    const normal = "Cooldowns for custom commands here:\n‐ !name commands: 3 seconds\n‐ keyword replies: 15 seconds";
    assert.equal(await say(BEN, "!cmd cooldown"), normal);
    assert.equal(await say(BEN, "!cmd cooldown 1 5"), "You need to be a group admin or trusted.");
    assert.equal(await say(BEN, "!cmd cooldown reset"), "You need to be a group admin or trusted.");
    for (const wrong of ["1", "0 5", "1 2", "3601 5", "1 3601", "1.5 5", "-1 5", "a b", "1 5 9", "hey 5", "reset 5", "1 5 -community", "-community"]) {
        assert.match(await say(MOD, `!cmd cooldown ${wrong}`), /^Use whole seconds up to 3600, at least 1 for !name commands and 3 for keywords\.\n\nUsage: !cmd cooldown <!name commands> <keyword replies>/, wrong);
    }
    assert.equal(await say(BEN, "!cmd cooldown"), normal);
    await say(MOD, "!cmd cooldown 1 5");
    assert.equal(await say(BEN, "!cmd cooldown"), "Cooldowns for custom commands here:\n‐ !name commands: 1 second\n‐ keyword replies: 5 seconds");
    customcommands._test.saveNow();
    assert.deepEqual(JSON.parse(fs.readFileSync(STATE_FILE, "utf8")).cooldowns, { "1@g.us": { command: 1, keyword: 5 } });
    assert.match(await say(BEN, "!cmd help scripts"), /!cmd cooldown 1 5/);
});

test("the keyword limits still count with a short cooldown", async t => {
    const { say, add } = setup(t);
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    await add("on \"cat\":\n    reply(\"meow\")", { name: "meow" });
    await say(MOD, "!cmd cooldown 1 3");
    for (let i = 0; i < 10; i++) {
        assert.equal(await say(i % 2 ? ANN : BEN, "cat"), "meow");
        t.mock.timers.tick(3000);
    }
    assert.equal(await say(MOD, "cat"), "");
});
