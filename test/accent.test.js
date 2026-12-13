const test = require("node:test");
const assert = require("node:assert");
const accent = require("../accent.js");

async function dictionaryMissing() {
    try {
        await accent.loadDictionary();
        return false;
    } catch {
        return "the pronunciation dictionary is not installed";
    }
}

const LANGUAGES = ["es", "fr", "de", "it", "pt", "nl", "id", "tr", "vi", "ru", "ar", "hi", "mr", "gu", "te", "ml", "ta", "kn", "ko", "ch"];

test("every language is supported and the ones with their own alphabet work on their own", () => {
    for (const code of LANGUAGES) {
        assert.strictEqual(accent.supports(code), true, code);
    }
    assert.strictEqual(accent.supports("us"), false);
    assert.strictEqual(accent.supports("ja"), false);
    for (const code of ["hi", "ru", "ko", "ch", "ar", "te"]) {
        assert.strictEqual(accent.autoFor(code), true, code);
    }
    for (const code of ["es", "fr", "de", "vi"]) {
        assert.strictEqual(accent.autoFor(code), false, code);
    }
});

test("english comes out in the other alphabet", async t => {
    const skip = await dictionaryMissing();
    if (skip) return t.skip(skip);
    assert.strictEqual(await accent.respell("how are you", "hi"), "हाउ आर यू");
    assert.strictEqual(await accent.respell("street", "hi"), "स्ट्रीट");
    assert.strictEqual(await accent.respell("street", "ru"), "стрит");
    assert.strictEqual(await accent.respell("school", "ko"), "스쿨");
    assert.strictEqual(await accent.respell("street", "es"), "estrit");
    assert.strictEqual(await accent.respell("water", "hi"), "वॉटर");
});

test("a chinese respelling is only chinese characters", async t => {
    const skip = await dictionaryMissing();
    if (skip) return t.skip(skip);
    const text = await accent.respell("hello how are you", "ch");
    assert.match(text, /^[一-鿿 ]+$/);
});

test("punctuation, numbers and other alphabets are left alone", async t => {
    const skip = await dictionaryMissing();
    if (skip) return t.skip(skip);
    assert.strictEqual(await accent.respell("hi, 123! नमस्ते", "hi"), "हाइ, 123! नमस्ते");
});

test("unknown words are sounded out and every language gives an answer", async t => {
    const skip = await dictionaryMissing();
    if (skip) return t.skip(skip);
    for (const code of LANGUAGES) {
        const text = await accent.respell("khoibot says don't worry about xyzzy", code);
        assert.ok(text.trim().length > 0, code);
        assert.doesNotMatch(text, /undefined|null/, code);
    }
});

test("a language that is not supported gives the text back", async () => {
    assert.strictEqual(await accent.respell("hello", "us"), "hello");
});
