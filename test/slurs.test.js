const test = require("node:test");
const assert = require("node:assert");
const { hasSlur } = require("../moderation.js");

const caught = [
    "nigger", "NIGGER", "Nigga", "niggas", "niggaz", "nigggggerrr", "NIGGGAAAAA", "Nigge-", "niggerp", "NIGGERLO",
    "niga", "nihher", "nihherrss", "niggah", "niqqa", "nlgga", "sandnigger", "Deniggafied", "Stupid nigger",
    "n1gg3r", "n!gg@", "ni99a", "n*gga", "ni**a", "n***er", "*nigger*", "nigga.io", "!nigger", "!ai nigger",
    "n i g g e r", "n.i.g.g.a", "n-i-g-g-e-r", "n_i_g_g_a", "n|i|g|g|e|r", "nig ger", "ni gga", "n igga",
    "ni​gger", "ñïggér", "ｎｉｇｇｅｒ", "𝓷𝓲𝓰𝓰𝓮𝓻", "ⓝⓘⓖⓖⓔⓡ", "🇳 🇮 🇬 🇬 🇦", "niggеr", "|\\|igger",
    "chink", "ch1nk", "c h i n k", "chinks", "gook", "g00ks", "kike", "p4ki", "pakis", "c00n", "c.o.o.n", "spic",
    "wetback", "beaners", "raghead", "towelhead", "porch monkey", "ching chong", "chinky", "keling",
    "$pic", "$p1c", "5p1c", "6ook", "9ooks"
];

const allowed = [
    "Niger", "Nigeria", "Nigerian", "snigger", "he sniggered", "sniggering", "niggle", "niggardly", "night",
    "Benin gazette", "an igloo", "Nigel", "Nigam", "Finnigan", "Pakistan", "Pakistani", "spice", "spicy food",
    "spic and span", "spic & span", "a chink in the armour", "a chink of light", "maine coon", "raccoon", "keeling over", "Kelling",
    "cocoon", "tycoon", "gobbledygook", "we have 600k", "I think so", "like a bike", "chunk", "cook",
    "ni hao", "no way", "big game", "n = 9", "my pa kindly", "urine", "hell no", "",
    "n*n = 9", "**bold** text", "@85291860209", "https://www.instagram.com/reel/Dg62Jejv8Sp/",
    "send 5pics", "5pic", "5 pics", "90ok", "$600k"
];

test("racial slurs are caught however they are spelled", () => {
    assert.deepStrictEqual(caught.filter(text => !hasSlur(text)), []);
});

test("normal words that look like them are left alone", () => {
    assert.deepStrictEqual(allowed.filter(text => hasSlur(text)), []);
});

test("long messages do not hang the check", () => {
    const started = Date.now();
    hasSlur("n*".repeat(30000));
    hasSlur("n".repeat(60000));
    hasSlur("a" + "!*".repeat(30000) + "a");
    hasSlur("a" + "|#".repeat(30000) + "a");
    hasSlur("a ".repeat(30000));
    assert.ok(Date.now() - started < 3000);
});
