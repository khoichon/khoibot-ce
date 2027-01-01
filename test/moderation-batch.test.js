process.env.BADWORD_API_KEY = "test";
process.env.ENABLE_SHOW_MESSAGE = "0";

const test = require("node:test");
const assert = require("node:assert");
const { isToxic, resetScoreCache, resetRetryPause } = require("../moderation.js");

function scoreOf(text, scores) {
    return { toxicity: 0.01, obscene: 0.01, ...scores[text] };
}

function service(t, { scores = {}, old = false, broken = false, drift = 0 } = {}) {
    resetScoreCache();
    resetRetryPause();
    t.mock.method(console, "log", () => {});
    const calls = [];
    t.mock.method(global, "fetch", async (url, { body }) => {
        const sent = JSON.parse(body);
        calls.push(sent);
        if (sent.texts) {
            if (old) return new Response("{}", { status: 422 });
            if (broken) return new Response("{}", { status: 500 });
            return Response.json({
                results: sent.texts.map(text => {
                    const found = scoreOf(text, scores);
                    return { scores: { ...found, toxicity: found.toxicity + drift } };
                })
            });
        }
        return Response.json({ scores: scoreOf(sent.text, scores) });
    });
    return calls;
}

const CASES = [
    ["a clean message", "hello there everyone", {}],
    ["the plain text is toxic", "fuuuuck you all", { "fuuuuck you all": { toxicity: 0.95 }, "fuck you all": { toxicity: 0.99 } }],
    ["only the squeezed version is toxic", "you are stuuuupid man", { "you are stupid man": { toxicity: 0.97 } }],
    ["the symbols version goes before the squeezed one", "you are a \\/ery baaaad man", { "you are a very baaaad man": { toxicity: 0.91 }, "you are a ery bad man": { toxicity: 0.99 } }],
    ["the highest clean score is kept", "you are stuuuupid man", { "you are stuuuupid man": { toxicity: 0.2 }, "you are stupid man": { toxicity: 0.6 } }],
    ["one letter off is ignored under a half", "that is a nice shirt", { "that is a nice shirt": { toxicity: 0.4 }, "that is a nice shit": { toxicity: 0.99 } }],
    ["one letter off counts from a half", "that is a nice shirt", { "that is a nice shirt": { toxicity: 0.5 }, "that is a nice shit": { toxicity: 0.99 } }],
    ["a short swear", "daaaamn", { damn: { toxicity: 0.91, obscene: 0.96 } }]
];

for (const [name, text, scores] of CASES) {
    for (const scaleShort of [false, true]) {
        test(`same verdict with and without batches: ${name}${scaleShort ? ", scaled" : ""}`, async t => {
            service(t, { scores, old: true });
            const before = await isToxic(text, 0.9, { scaleShort });
            t.mock.restoreAll();
            service(t, { scores });
            assert.deepEqual(await isToxic(text, 0.9, { scaleShort }), before);
        });
    }
}

test("the verdicts in the cases above are the expected ones", async t => {
    const toxic = [];
    for (const [name, text, scores] of CASES) {
        service(t, { scores });
        if ((await isToxic(text, 0.9)).toxic) toxic.push(name);
        t.mock.restoreAll();
    }
    assert.deepEqual(toxic, [CASES[1][0], CASES[2][0], CASES[3][0], CASES[6][0], CASES[7][0]]);
});

test("every version goes out in one request and a repeat needs none", async t => {
    const calls = service(t);
    await isToxic("you are stuuuupid man", 0.9);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].texts.slice(0, 2), ["you are stuuuupid man", "you are stupid man"]);
    await isToxic("you are stuuuupid man", 0.9);
    assert.equal(calls.length, 1);
});

test("a remembered score still follows each group's own threshold", async t => {
    const calls = service(t, { scores: { "you are a bad person": { toxicity: 0.8 } } });
    assert.equal((await isToxic("you are a bad person", 0.9)).toxic, false);
    assert.equal((await isToxic("you are a bad person", 0.7)).toxic, true);
    assert.equal(calls.length, 1);
});

test("a batch score right at the threshold is checked again by itself", async t => {
    const calls = service(t, { scores: { "you are stuuuupid man": { toxicity: 0.9 } }, drift: -0.00001 });
    assert.equal((await isToxic("you are stuuuupid man", 0.9)).toxic, true);
    assert.deepEqual(calls.at(-1), { text: "you are stuuuupid man" });
});

test("an older service without batches is only asked for one once", async t => {
    const calls = service(t, { old: true });
    await isToxic("you are stuuuupid man", 0.9);
    await isToxic("he is stuuuupid man", 0.9);
    assert.equal(calls.filter(call => call.texts).length, 1);
    assert.equal(calls.filter(call => call.text).length, 4);
});

test("a batch that breaks the service falls back to one at a time", async t => {
    service(t, { broken: true, scores: { "you are stupid man": { toxicity: 0.97 } } });
    assert.equal((await isToxic("you are stuuuupid man", 0.9)).toxic, true);
});

test("a failed check is not remembered", async t => {
    resetScoreCache();
    resetRetryPause();
    t.mock.method(console, "log", () => {});
    const timedOut = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    t.mock.method(global, "fetch", async () => { throw timedOut; });
    await assert.rejects(isToxic("hello there", 0.9), { name: "TimeoutError" });
    t.mock.restoreAll();
    const calls = service(t);
    await isToxic("hello there", 0.9);
    assert.equal(calls.length, 1);
});
