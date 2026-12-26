const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "customgames-"));
process.env.EXTRA_TIMEZONE = "Asia/Singapore";
process.env.CUSTOMCOMMANDS_STATE_FILE = path.join(folder, "commands.json");
process.env.GROUPSTATS_STATE_FILE = path.join(folder, "stats.json");
process.env.LOCKDOWN_STATE_FILE = path.join(folder, "lockdown.json");

const G = "1@g.us";
const H = "2@g.us";
const doc = { version: 1, trusted: ["900@lid"], enabledGroups: [G, H], groupSettings: {} };
const storePath = path.resolve(__dirname, "../storage/store.js");
require.cache[storePath] = { id: storePath, filename: storePath, loaded: true, exports: { getStoreDoc: () => doc, markDirty() {} } };

const customcommands = require("../customcommands.js");
const extras = require("../extras.js");
const lockdown = require("../lockdown.js");

const ANN = { id: "100@lid", phoneNumber: "6581111111@s.whatsapp.net", name: "Ann" };
const BEN = { id: "200@lid", phoneNumber: "6582222222@s.whatsapp.net", name: "Ben" };
const CAT = { id: "300@lid", phoneNumber: "6583333333@s.whatsapp.net", name: "Cat" };
const BOT = { id: "999@lid" };
const { coolDown, saveNow } = customcommands._test;

const settle = async () => {
    for (let round = 0; round < 50; round++) {
        await Promise.resolve();
    }
};

function setup(t, { dropped = false } = {}) {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-20T04:00:00Z") });
    customcommands._test.reset();
    customcommands.everywhereCommand("true");
    t.after(() => {
        lockdown._test.setActive(false);
        customcommands._test.reset();
    });
    const sent = [];
    let members = [ANN, BEN, CAT, BOT];
    const sock = {
        user: { id: "6589999999:9@s.whatsapp.net", lid: "999:9@lid" },
        groupMetadata: async () => ({ subject: "Test", participants: members }),
        sendMessage: async (jid, content, options) => {
            if (dropped) {
                return undefined;
            }
            sent.push({ jid, options, ...content });
            return { key: { id: options?.messageId || "sent" } };
        },
        ev: { emit() {} }
    };
    const said = () => sent.splice(0).map(item => item.text ?? `[${item.react?.text}]`).join("\n");
    const say = async (who, text, { chatId = G, target } = {}) => {
        coolDown();
        const contextInfo = target ? { mentionedJid: [target.phoneNumber] } : undefined;
        const msg = {
            key: { remoteJid: chatId, participant: who.id, participantAlt: who.phoneNumber, id: "m" },
            pushName: who.name,
            message: { extendedTextMessage: { text, contextInfo } }
        };
        const ctx = { chatId, text, isGroup: true, trusted: false, groupAdmin: false, commandPrefix: "!", builtIns: new Set(["coin"]) };
        const taken = await customcommands.fire(sock, msg, ctx) || await customcommands.handleCommand(sock, msg, ctx);
        await settle();
        return taken ? said() : `${said()}(ignored)`;
    };
    const add = async (script, name = "x", chatId = G) => assert.equal(await say(ANN, `!cmd add ${name}\n${script}`, { chatId }), "[✅]");
    const pass = async seconds => {
        t.mock.timers.tick(seconds * 1000);
        await settle();
        return said();
    };
    return { sent, say, add, pass, setMembers: list => { members = list; } };
}

test("ask waits for that person and gives up quietly", async t => {
    const { say, add, pass, sent } = setup(t);
    await add("cmd hi:\n  who = ask(caller, \"Name?\")\n  if who is None:\n    set_group(\"late\", True)\n    return\n  reply(f\"hi {who}\")\ncmd late:\n  reply(get_group(\"late\", False))");
    assert.equal(await say(ANN, "!hi"), "Name?");
    assert.equal(await say(BEN, "me me"), "(ignored)");
    assert.equal(await say(ANN, "!late"), "False");
    assert.equal(await say(ANN, "Annie"), "hi Annie");
    assert.equal(await say(ANN, "Annie"), "(ignored)");
    assert.equal(await say(ANN, "!hi"), "Name?");
    assert.equal(await pass(59), "");
    assert.equal(await say(ANN, "!hi"), "");
    assert.equal(await pass(1), "");
    assert.equal(await say(ANN, "too late"), "(ignored)");
    assert.equal(await say(ANN, "!late"), "True");
    assert.equal(sent.length, 0);
});

test("menu and confirm only take answers that fit", async t => {
    const { say, add } = setup(t);
    await add("cmd eat:\n  food = menu([\"Rice\", \"Noodles\"], \"Food?\")\n  if confirm(f\"{food}?\"):\n    reply(f\"one {food}\")\n  else:\n    reply(\"ok no\")\ncmd dare:\n  reply(confirm(\"Fight?\", target, 10))");
    assert.equal(await say(ANN, "!eat"), "Food?\n1. Rice\n2. Noodles");
    assert.equal(await say(ANN, "hmm"), "(ignored)");
    assert.equal(await say(ANN, "3"), "(ignored)");
    assert.equal(await say(ANN, "2"), "Noodles? (yes/no)");
    assert.equal(await say(ANN, "wait what"), "(ignored)");
    assert.equal(await say(ANN, "Yes!"), "one Noodles");
    await say(ANN, "!eat");
    assert.equal(await say(ANN, "rice"), "Rice? (yes/no)");
    assert.equal(await say(ANN, "nah"), "ok no");
    assert.equal(await say(ANN, "!dare", { target: BEN }), "@6582222222 Fight? (yes/no)");
    assert.equal(await say(ANN, "yes"), "(ignored)");
    assert.equal(await say(BEN, "yes"), "True");
});

test("a waiting script stops when things change", async t => {
    const { say, add, pass } = setup(t);
    const script = "cmd q:\n  ask(caller, \"?\")\n  reply(\"still here\")";
    await add(script);
    await say(ANN, "!q");
    assert.equal(await say(BEN, `!cmd edit x\n${script}`), "[✅]");
    assert.equal(await say(ANN, "a"), "");
    await say(ANN, "!q");
    await say(BEN, "!cmd del x");
    assert.equal(await say(ANN, "a"), "");
    await add(script);
    await say(ANN, "!q");
    customcommands.everywhereCommand("false");
    assert.equal(await pass(60), "");
    customcommands.everywhereCommand("true");
    await say(ANN, "!q");
    lockdown._test.setActive(true);
    assert.equal(await pass(60), "");
});

test("limits on waiting", async t => {
    const { say, add, pass } = setup(t);
    await add("cmd many:\n  for n in range(9):\n    wait(1)\n    set_group(\"n\", n + 1)\ncmd n:\n  reply(get_group(\"n\"))\ncmd long:\n  wait(61)\ncmd both:\n  wait(\"20s\")\n  reply(\"done\")");
    await say(ANN, "!many");
    for (let second = 0; second < 8; second++) {
        await pass(1);
    }
    assert.equal(await say(ANN, "!n"), "4");
    assert.match(await say(ANN, "!cmd test x !long"), /1 to 60 seconds/);
    for (let run = 0; run < 7; run++) {
        assert.equal(await say(ANN, "!both"), "");
    }
    assert.equal(await pass(20), Array(5).fill("done").join("\n"));
    await say(ANN, "!both");
    assert.equal(await pass(20), "done");
});

test("blocked or dropped questions don't wait", async t => {
    const { say, add } = setup(t);
    await add("cmd bad:\n  ask(caller, reverse(\"kn1hc\"))\n  reply(\"next\")");
    assert.equal(await say(ANN, "!bad"), "next");
});

test("a question that never went out gives nothing", async t => {
    const { say } = setup(t, { dropped: true });
    await say(ANN, "!cmd add x\ncmd q:\n  if ask(caller, \"?\") is None:\n    set_group(\"a\", 1)");
    await say(ANN, "!q");
    assert.equal(await say(ANN, "hello"), "(ignored)");
    saveNow();
    assert.equal(JSON.parse(fs.readFileSync(process.env.CUSTOMCOMMANDS_STATE_FILE)).data[G].shared.a, 1);
});

test("what happened before a question stays", async t => {
    const { say, add } = setup(t);
    await add("cmd bet:\n  take_money(10)\n  ask(caller, \"sure?\")\n  give_money(100)\n  oops()\ncmd cash:\n  reply(money())\ncmd start:\n  give_money(30)");
    await say(ANN, "!start");
    assert.equal(await say(ANN, "!bet"), "sure?");
    assert.equal(await say(ANN, "!cash"), "20");
    await say(ANN, "y");
    assert.equal(await say(ANN, "!cash"), "20");
});

test("money can't be spent twice", async t => {
    const { say, add } = setup(t);
    await add("cmd start:\n  give_money(50)\ncmd spend:\n  if take_money(50):\n    give_item(\"hat\")\ncmd show:\n  reply([money(), inventory()])");
    await say(ANN, "!start");
    await Promise.all(Array.from({ length: 4 }, () => say(ANN, "!spend")));
    assert.equal(await say(ANN, "!show"), "[0, {'hat': 1}]");
});

test("money, paying and top lists stay in one group", async t => {
    const { say, add, setMembers } = setup(t);
    const script = "cmd get:\n  give_money(int(text), caller, \"Gems\")\ncmd give:\n  reply(pay(target, 30, \"gems\"))\ncmd top:\n  reply(top_money(5, \"gems\"))\ncmd mine:\n  reply([money(caller, \"gems\"), money()])\ncmd neg:\n  give_money(-5)";
    await add(script);
    await add(script, "x", H);
    await say(ANN, "!get 100");
    await say(BEN, "!get 5");
    assert.equal(await say(ANN, "!give", { target: BEN }), "True");
    assert.equal(await say(BEN, "!give", { target: CAT }), "True");
    assert.equal(await say(BEN, "!give", { target: CAT }), "False");
    assert.equal(await say(ANN, "!give", { target: ANN }), "False");
    assert.equal(await say(ANN, "!mine"), "[70, 0]");
    assert.equal(await say(ANN, "!mine", { chatId: H }), "[0, 0]");
    assert.match(await say(ANN, "!top"), /^\[\[.*, 70\], \[.*, 30\], \[.*, 5\]\]$/);
    setMembers([ANN, BEN, BOT]);
    assert.match(await say(ANN, "!top"), /^\[\[[^[]*, 70\], \[[^[]*, 5\]\]$/);
    assert.match(await say(ANN, "!cmd test x !neg"), /can't be below 0/);
});

test("shop, buying and items", async t => {
    const { say, add } = setup(t);
    await add("items = {\"Sword\": 50, \"apple\": 5}\ncmd shop1:\n  reply(shop(items))\ncmd get:\n  reply([buy(items, text), money(), inventory()])\ncmd start:\n  give_money(60)\ncmd drop:\n  reply([take_item(\"sword\"), take_item(\"sword\"), item_count(\"APPLE\")])\ncmd full:\n  give_item(\"apple\", caller, 1000000000000)\ncmd trick:\n  try:\n    buy(items, \"apple\")\n  except:\n    reply(money())");
    assert.equal(await say(ANN, "!shop1"), "‐ Sword: 50 coins\n‐ apple: 5 coins");
    assert.equal(await say(ANN, "!get sword"), "[False, 0, {}]");
    await say(ANN, "!start");
    assert.equal(await say(ANN, "!get sword"), "[True, 10, {'Sword': 1}]");
    assert.equal(await say(ANN, "!get apple"), "[True, 5, {'Sword': 1, 'apple': 1}]");
    assert.equal(await say(ANN, "!get shield"), "[None, 5, {'Sword': 1, 'apple': 1}]");
    assert.equal(await say(ANN, "!drop"), "[True, False, 1]");
    await say(BEN, "!start");
    await say(BEN, "!full");
    assert.equal(await say(BEN, "!trick"), "60");
});

test("trades need a yes and the goods", async t => {
    const { say, add, pass } = setup(t);
    await add("cmd sword:\n  give_item(\"sword\")\ncmd rich:\n  give_money(80)\ncmd lose:\n  take_item(\"sword\")\ncmd swap:\n  reply(trade(target, \"sword\", 50))\ncmd show:\n  reply([money(), inventory()])");
    assert.equal(await say(ANN, "!swap", { target: BEN }), "False");
    await say(ANN, "!sword");
    await say(BEN, "!rich");
    assert.equal(await say(ANN, "!swap", { target: BEN }), "@6582222222 Ann wants to give you 1 sword for 50 coins. Deal? (yes/no)");
    assert.equal(await say(BEN, "no"), "False");
    await say(ANN, "!swap", { target: BEN });
    assert.equal(await pass(60), "False");
    await say(ANN, "!swap", { target: BEN });
    await say(ANN, "!lose");
    assert.equal(await say(BEN, "yes"), "False");
    await say(ANN, "!sword");
    await say(ANN, "!swap", { target: BEN });
    assert.equal(await say(BEN, "deal"), "True");
    assert.equal(await say(ANN, "!show"), "[50, {}]");
    assert.equal(await say(BEN, "!show"), "[30, {'sword': 1}]");
});

test("xp, badges, dailies and streaks", async t => {
    const { say, add } = setup(t);
    await add("cmd gain:\n  reply([give_xp(int(text)), xp(), level(), xp_left()])\ncmd badge:\n  reply([give_badge(\"Star\"), give_badge(\"star\"), badges(), take_badge(\"STAR\"), badges()])\ncmd day:\n  reply([daily(), streak()])\ncmd run1:\n  reply(streak())");
    assert.equal(await say(ANN, "!gain 99"), "[False, 99, 0, 1]");
    assert.equal(await say(ANN, "!gain 1"), "[True, 100, 1, 200]");
    assert.equal(await say(ANN, "!gain 200"), "[True, 300, 2, 300]");
    assert.equal(await say(ANN, "!badge"), "[True, False, ['Star'], True, []]");
    const jump = hours => t.mock.timers.setTime(Date.now() + hours * 3600000);
    assert.equal(await say(ANN, "!day"), "[True, 1]");
    jump(11);
    assert.equal(await say(ANN, "!day"), "[False, 1]");
    jump(2);
    assert.equal(await say(ANN, "!day"), "[True, 2]");
    jump(24);
    assert.equal(await say(ANN, "!run1"), "2");
    jump(24);
    assert.equal(await say(ANN, "!run1"), "0");
    assert.equal(await say(ANN, "!day"), "[True, 1]");
});

test("a full round with a lobby, turns, cards and a timer", async t => {
    const { say, add, pass, setMembers } = setup(t);
    await add("cmd join:\n  reply(join_lobby(\"g\"))\ncmd leave:\n  reply([leave_lobby(\"g\"), leave_turns(\"g\")])\ncmd go:\n  new_deck()\n  start_timer(\"g\", \"30s\")\n  first = start_turns(\"g\", lobby(\"g\"))\n  clear_lobby(\"g\")\n  reply(f\"{mention(first)} starts\")\ncmd play:\n  if turn(\"g\") != caller:\n    reply(\"not you\")\n    return\n  card = draw()\n  next_turn(\"g\")\n  reply([card_value(card) > 1, cards_left(), time_left(\"g\"), len(lobby(\"g\"))])\ncmd who:\n  reply(mention(turn(\"g\")) if turn(\"g\") else \"nobody\")\ncmd stop1:\n  end_turns(\"g\")\n  stop_timer(\"g\")\n  reply([turn(\"g\"), time_left(\"g\")])\ncmd all:\n  reply([len(draw(60, \"b\")), draw(1, \"b\"), cards_left(\"b\"), draw(None, \"b\")])");
    assert.equal(await say(ANN, "!join"), "True");
    assert.equal(await say(ANN, "!join"), "False");
    await say(BEN, "!join");
    await say(CAT, "!join");
    assert.equal(await say(ANN, "!go"), "@100 starts");
    assert.equal(await say(BEN, "!play"), "not you");
    assert.equal(await say(ANN, "!play"), "[True, 51, 30, 0]");
    await pass(10);
    assert.equal(await say(BEN, "!play"), "[True, 50, 20, 0]");
    setMembers([ANN, BEN, BOT]);
    assert.equal(await say(BEN, "!who"), "@100");
    assert.equal(await say(ANN, "!leave"), "[False, True]");
    assert.equal(await say(BEN, "!who"), "@200");
    await pass(30);
    assert.equal(await say(BEN, "!play"), "[True, 49, 0, 0]");
    assert.equal(await say(BEN, "!stop1"), "[None, None]");
    assert.equal(await say(BEN, "!all"), "[52, [], 0, None]");
});

test("testing a script never waits, sends or saves", async t => {
    const { say, add } = setup(t);
    await add("cmd q:\n  give_money(5)\n  name = ask(caller, \"Name?\")\n  wait(5)\n  reply([name, money()])\ncmd cash:\n  reply(money())");
    assert.equal(await say(ANN, "!cmd test x !q"), "!q\nask: Name?\nreply: [None, 5]");
    assert.equal(await say(ANN, "hello"), "(ignored)");
    assert.equal(await say(ANN, "!cash"), "0");
});

test("scripts have no way to casino points", () => {
    for (const file of ["customcommands.js", "scriptgames.js", "scriptfun.js", "scriptlib.js", "script.js"]) {
        assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), /require\([^)]*(casino|mediamod)/);
    }
});

test("fun functions", async t => {
    const { say, add } = setup(t);
    await add("cmd a:\n  reply(2 <= roll(\"2d6\") <= 12 and 4 <= roll(\"d20+3\") <= 23 and 1 <= dice() <= 6 and len(dice(6, 3)) == 3)"
        + "\ncmd b:\n  reply([ship(\"Ann\", \"ben\") == ship(\"BEN\", \"ann\"), 0 <= ship(\"a\", \"b\") <= 100, 0 <= rate(\"tea\") <= 10, rate(\"tea\") == rate(\"Tea\"), coinflip() in [\"heads\", \"tails\"]])"
        + "\ncmd c:\n  mine, result = rps(\"Rock\")\n  reply({\"rock\": \"tie\", \"paper\": \"lose\", \"scissors\": \"win\"}[mine] == result)"
        + "\ncmd d:\n  reply(ascii_art(\"hi\"))\ncmd e:\n  reply(emoji_mix(\"🐱\", \"🔥\") == emoji_mix(\"🔥\", \"🐱\"))\ncmd f:\n  reply(len(eightball(\"?\")) > 0 and len(fortune()) > 0)\ncmd j:\n  reply(random_fact())"
        + "\ncmd g:\n  ascii_art(reverse(text))\ncmd h:\n  for part in split(reverse(text), \"-\"):\n    ascii_art(part)\ncmd i:\n  roll(\"999d6\")");
    assert.equal(await say(ANN, "!a"), "True");
    assert.equal(await say(ANN, "!b"), "[True, True, True, True, True]");
    for (let round = 0; round < 10; round++) {
        assert.equal(await say(ANN, "!c"), "True");
    }
    assert.equal(await say(ANN, "!d"), "```█ █ ███\n█ █  █\n███  █\n█ █  █\n█ █ ███```");
    assert.equal(await say(ANN, "!e"), "True");
    assert.equal(await say(ANN, "!f"), "True");
    const facts = ["Fact: honey never goes off", "Fact: you kn1hc".replace("kn1hc", [..."kn1hc"].reverse().join(""))];
    t.mock.method(extras, "randomFact", async () => facts.shift() ?? null);
    process.env.ENABLE_EXTRA_COMMANDS = "1";
    t.after(() => delete process.env.ENABLE_EXTRA_COMMANDS);
    assert.equal(await say(ANN, "!j"), "Fact: honey never goes off");
    assert.equal(await say(ANN, "!j"), "None");
    t.mock.method(Date, "now", (now => () => now)(Date.now() + 11000));
    assert.equal(await say(ANN, "!j"), "None");
    assert.equal(facts.length, 0);
    assert.match(await say(ANN, "!cmd test x !g kn1hc"), /can't draw that/);
    assert.match(await say(ANN, "!cmd test x !h kn1-hc"), /can't draw that/);
    assert.match(await say(ANN, "!cmd test x !i"), /1 to 100 dice/);
});
