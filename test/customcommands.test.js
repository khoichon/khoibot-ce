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
        groupMetadata: async () => ({ participants: [ANN, BEN, MOD, BOSS] }),
        sendMessage: async (jid, content, options) => {
            sent.push({ jid, ...content, options });
            return { key: { id: "sent" } };
        },
        ev: { emit: (event, { messages }) => ran.push(...messages) }
    };
    const say = async (who, text, { chatId = "1@g.us", contextInfo } = {}) => {
        sent.length = 0;
        ran.length = 0;
        const msg = { key: { remoteJid: chatId, participant: who.id, participantAlt: who.phoneNumber, id: "m" }, pushName: who.name, message: { extendedTextMessage: { text, contextInfo } } };
        const ctx = { chatId, text, isGroup: true, trusted: who === BOSS, groupAdmin: who === MOD, commandPrefix: "!", builtIns };
        if (!await customcommands.fire(sock, msg, ctx)) {
            await customcommands.handleCommand(sock, msg, ctx);
        }
        return sent.map(item => item.text ?? `[${item.react.text}]`).join("\n");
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
    assert.equal(await say(BEN, "!cmd del hello"), "[✅]");
    customcommands._test.coolDown();
    assert.equal(await say(BEN, "!greet"), "");
    assert.match(await say(BEN, "!cmd del hello"), /nothing here called that/);
    assert.match(await say(BEN, "!cmd list"), /aren't any here yet/);
    assert.match(await say(BEN, "!cmd"), /^Usage: /);
    assert.match(await say(BEN, "!cmd add"), /^Usage: /);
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

test("a group can only have so many", async t => {
    const { say, add } = setup(t);
    for (let i = 0; i < 30; i++) {
        await add(`cmd c${i}:\n    pass`, { name: `c${i}` });
    }
    assert.match(await say(ANN, "!cmd add more\ncmd more:\n    pass"), /already 30 here/);
    await add("cmd more:\n    pass", { name: "more", chatId: "3@g.us" });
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
    assert.match(await say(MOD, token.replace("pack add", "import"), there), /token doesn't look right/);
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
    for (const value of [["fine", []], ["fine", "cmd a:\n    pass"], ["no good", [command("a")]], ["fine", [["a"]]], ["fine", [["x y", ""]]], [1, []], { name: 1 }, ["bomb", [["a", "a".repeat(5000000)]]]]) {
        assert.match(await say(MOD, pack(value)), /token doesn't look right/);
    }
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
    assert.match(await say(BEN, "!cmd packs"), /don't come with any packs for now/);
    assert.equal(await say(BEN, "!cmd bundles"), await say(BEN, "!cmd packs"));
    assert.match(await say(MOD, "!cmd pack add cuddles"), /don't have a pack called that/);
    customcommands._test.PACKS.cuddles = [["hug", "cmd hug:\n    reply(\"hug\")"]];
    assert.match(await say(BEN, "!cmd packs"), /cuddles: hug$/);
    assert.equal(await say(MOD, "!cmd pack add Cuddles"), "[✅]");
    assert.equal(await say(BEN, "!hug"), "hug");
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
