process.env.BADWORD_API_KEY = "test";
process.env.ENABLE_SHOW_MESSAGE = "0";

const test = require("node:test");
const assert = require("node:assert");
const { hasPorn, isToxic, isImageBad, resetScoreCache } = require("../moderation.js");

const caught = [
    "porn", "PORN", "Porn is porn", "p*rn", "P*rn", "p0rn", "pr0n", "po*n", "p@rn", "p#rn", "poooorn", "pornnn", "*porn*", "_p*rn_",
    "p o r n", "p.o.r.n", "p-0-r-n", "p*o*r*n", "send p o r n now", "po.rn", "pørn", "рorn", "ｐｏｒｎ", "𝓹𝓸𝓻𝓷", "ⓟⓞⓡⓝ", "po​rn",
    "porno", "p*rno", "p0rnos", "pornhub", "p*rnhub", "Porn Hub", "pornstar", "youporn", "https://www.pornhub.com/", "xvideos.com", "xnxx",
    "hentai", "h3ntai", "hent@i", "straight p*rn last night"
];

const allowed = [
    "popcorn", "corn", "torn", "born", "prawn", "pawn", "spoon", "pron", "pronoun", "pronounce", "acorn", "pornography", "No pornography of any sort",
    "pornographic stickers", "Siriporn", "Pornthip", "Somporn", "Pornchai", "im at the po rn", "go up or no", "p or n", "p**n", "2*p*r*n",
    "PRN", "person", "apron", "portrait", "xxx", "hen tail", "Hunt", "video", "", "@6591234567"
];

function service(t, answer) {
    resetScoreCache();
    t.mock.method(console, "log", () => {});
    return t.mock.method(global, "fetch", async () => Response.json(answer)).mock;
}

test("porn words are caught however they are spelled", () => {
    assert.deepStrictEqual(caught.filter(text => !hasPorn(text)), []);
});

test("normal words and names that look like them are left alone", () => {
    assert.deepStrictEqual(allowed.filter(text => hasPorn(text)), []);
});

test("a porn word is toxic without asking the model", async t => {
    const calls = service(t, { scores: { toxicity: 0.01 } });
    assert.deepEqual(await isToxic("p*rn", 0.99, { scaleShort: true }), { toxic: true, score: 1, scores: { toxicity: 1 } });
    assert.equal(calls.callCount(), 0);
    assert.equal((await isToxic("popcorn", 0.9)).toxic, false);
    assert.equal(calls.callCount(), 1);
});

test("a porn word inside a picture is caught", async t => {
    service(t, { nsfw: 0.01, text: "free p*rn here", scores: { toxicity: 0.01 } });
    const result = await isImageBad(Buffer.from("x"), 0.9);
    assert.equal(result.bad, true);
    assert.equal(result.reason, "text");
});

test("an explicit picture is caught and a normal one is not", async t => {
    service(t, { nsfw: 0.97, text: "", scores: {} });
    assert.equal((await isImageBad(Buffer.from("x"), 0.9)).reason, "explicit");
    t.mock.restoreAll();
    service(t, { nsfw: 0.02, text: "popcorn", scores: { toxicity: 0.01 } });
    assert.equal((await isImageBad(Buffer.from("x"), 0.9)).bad, false);
});

test("long messages do not hang the porn check", () => {
    const started = Date.now();
    hasPorn("p".repeat(60000));
    hasPorn("p*".repeat(30000));
    hasPorn("p ".repeat(30000));
    hasPorn("p" + "o".repeat(60000) + "r");
    hasPorn("a" + "!*".repeat(30000) + "a");
    assert.ok(Date.now() - started < 3000);
});
