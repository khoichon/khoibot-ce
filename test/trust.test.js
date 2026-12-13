const test = require("node:test");
const assert = require("node:assert");
const { normalizeTrustId } = require("../storage/normalize.js");

test("a plain number becomes a whatsapp id", () => {
    assert.strictEqual(normalizeTrustId("+65 9734 0358"), "6597340358@s.whatsapp.net");
    assert.strictEqual(normalizeTrustId("(65)97340358"), "6597340358@s.whatsapp.net");
    assert.strictEqual(normalizeTrustId("65-9734-0358"), "6597340358@s.whatsapp.net");
});

test("full ids are kept and lowercased", () => {
    assert.strictEqual(normalizeTrustId("30387665424523@lid"), "30387665424523@lid");
    assert.strictEqual(normalizeTrustId("6597340358@S.WhatsApp.net"), "6597340358@s.whatsapp.net");
});

test("groups, words and short or empty input are refused", () => {
    assert.strictEqual(normalizeTrustId("120363000000000000@g.us"), null);
    assert.strictEqual(normalizeTrustId("everyone"), null);
    assert.strictEqual(normalizeTrustId("1234"), null);
    assert.strictEqual(normalizeTrustId("123456789012345678901"), null);
    assert.strictEqual(normalizeTrustId(""), null);
    assert.strictEqual(normalizeTrustId(null), null);
    assert.strictEqual(normalizeTrustId("6597340358@evil.com"), null);
});
