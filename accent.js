const scripts = require("./accent-scripts.js");

let dictionaryPromise = null;

function loadDictionary() {
    if (!dictionaryPromise) {
        dictionaryPromise = import("cmu-pronouncing-dictionary").then(module => module.dictionary);
    }
    return dictionaryPromise;
}

const VOWELS = new Set(["AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY", "IH", "IY", "OW", "OY", "UH", "UW"]);

const LETTER_SOUNDS = [
    ["tch", "CH"], ["sch", "S K"], ["igh", "AY"], ["ough", "AH F"], ["tion", "SH AH N"], ["sion", "ZH AH N"],
    ["sh", "SH"], ["ch", "CH"], ["th", "TH"], ["ph", "F"], ["ck", "K"], ["ng", "NG"], ["qu", "K W"], ["wh", "W"],
    ["kn", "N"], ["wr", "R"], ["gh", ""], ["oo", "UW"], ["ee", "IY"], ["ea", "IY"], ["ai", "EY"], ["ay", "EY"],
    ["oa", "OW"], ["ou", "AW"], ["ow", "OW"], ["oi", "OY"], ["oy", "OY"], ["au", "AO"], ["aw", "AO"], ["ie", "IY"],
    ["ue", "UW"], ["ew", "UW"], ["ey", "EY"],
    ["a", "AE"], ["b", "B"], ["c", "K"], ["d", "D"], ["e", "EH"], ["f", "F"], ["g", "G"], ["h", "HH"], ["i", "IH"],
    ["j", "JH"], ["k", "K"], ["l", "L"], ["m", "M"], ["n", "N"], ["o", "AA"], ["p", "P"], ["q", "K"], ["r", "R"],
    ["s", "S"], ["t", "T"], ["u", "AH"], ["v", "V"], ["w", "W"], ["x", "K S"], ["y", "Y"], ["z", "Z"]
];

function guessSounds(word) {
    let rest = word.toLowerCase().replace(/'/g, "");
    if (/[^aeiou]e$/.test(rest) && rest.length > 3) {
        rest = rest.slice(0, -1);
    }
    const out = [];
    while (rest) {
        const hit = LETTER_SOUNDS.find(([letters]) => rest.startsWith(letters));
        if (!hit) {
            rest = rest.slice(1);
            continue;
        }
        if (hit[1]) {
            out.push(hit[1]);
        }
        rest = rest.slice(hit[0].length);
    }
    return out.join(" ").split(" ").filter(Boolean).map((phoneme, index, all) => (
        VOWELS.has(phoneme) && index === all.findIndex(item => VOWELS.has(item)) ? `${phoneme}1` : phoneme
    )).join(" ");
}

function soundsOf(word, dictionary) {
    const lower = word.toLowerCase();
    let found = dictionary[lower];
    if (!found && lower.endsWith("'s") && dictionary[lower.slice(0, -2)]) {
        found = `${dictionary[lower.slice(0, -2)]} Z`;
    }
    if (!found && dictionary[lower.replace(/'/g, "")]) {
        found = dictionary[lower.replace(/'/g, "")];
    }
    return (found || guessSounds(lower)).split(" ").filter(Boolean).map(code => {
        const match = /^([A-Z]+)(\d)?$/.exec(code);
        return { p: match ? match[1] : code, s: match && match[2] ? Number(match[2]) : 0 };
    });
}

function isVowel(item) {
    return Boolean(item) && VOWELS.has(item.p);
}

const CONSONANTS_FALLBACK = {
    B: "b", CH: "ch", D: "d", DH: "d", F: "f", G: "g", HH: "h", JH: "j", K: "k", L: "l", M: "m", N: "n", NG: "ng",
    P: "p", R: "r", S: "s", SH: "sh", T: "t", TH: "t", V: "v", W: "w", Y: "y", Z: "z", ZH: "zh"
};

function spell(table, phones) {
    return phones.map(item => table[item.p] ?? CONSONANTS_FALLBACK[item.p] ?? "").join("");
}

function startsWithCluster(phones, first) {
    return phones.length > 1 && phones[0].p === first && !isVowel(phones[1]);
}

const MARK = { ch: "\u0001", jh: "\u0002", g: "\u0003", sh: "\u0004", c: "\u0005" };

const LATIN = {
    es: {
        v: { AA: "a", AE: "a", AH: "a", AO: "o", AW: "au", AY: "ai", EH: "e", ER: "er", EY: "ei", IH: "i", IY: "i", OW: "o", OY: "oi", UH: "u", UW: "u" },
        c: { B: "b", CH: "ch", D: "d", DH: "d", F: "f", G: "g", HH: "j", JH: "y", K: "k", L: "l", M: "m", N: "n", NG: "ng", P: "p", R: "r", S: "s", SH: "ch", T: "t", TH: "z", V: "b", W: "u", Y: "y", Z: "s", ZH: "y" },
        before: phones => (startsWithCluster(phones, "S") ? [{ p: "EH", s: 0 }, ...phones] : phones),
        after: text => text.replace(/g(?=[eiéí])/g, "gu")
    },
    fr: {
        v: { AA: "a", AE: "a", AH: "e", AO: "o", AW: "aou", AY: "aï", EH: "è", ER: "eur", EY: "é", IH: "i", IY: "i", OW: "o", OY: "oï", UH: "ou", UW: "ou" },
        c: { B: "b", CH: "tch", D: "d", DH: "z", F: "f", G: "g", HH: "", JH: "dj", K: "k", L: "l", M: "m", N: "n", NG: "ng", P: "p", R: "r", S: "s", SH: "ch", T: "t", TH: "s", V: "v", W: "ou", Y: "y", Z: "z", ZH: "j" },
        after: text => text.replace(/g(?=[eiéèy])/g, "gu").replace(/([aeiouyéèï])s(?=[aeiouyéèï])/g, "$1ss").replace(/ouou/g, "ou").replace(/ouu/g, "ou")
    },
    de: {
        v: { AA: "a", AE: "ä", AH: "e", AO: "o", AW: "au", AY: "ai", EH: "e", ER: "er", EY: "ei", IH: "i", IY: "ie", OW: "o", OY: "eu", UH: "u", UW: "u" },
        c: { B: "b", CH: "tsch", D: "d", DH: "s", F: "f", G: "g", HH: "h", JH: "dsch", K: "k", L: "l", M: "m", N: "n", NG: "ng", P: "p", R: "r", S: "ß", SH: "sch", T: "t", TH: "ß", V: "w", W: "w", Y: "j", Z: "s", ZH: "sch" },
        after: text => text.replace(/b$/, "p").replace(/d$/, "t").replace(/g$/, "k")
    },
    it: {
        v: { AA: "a", AE: "e", AH: "a", AO: "o", AW: "au", AY: "ai", EH: "e", ER: "er", EY: "ei", IH: "i", IY: "i", OW: "o", OY: "oi", UH: "u", UW: "u" },
        c: { B: "b", CH: MARK.ch, D: "d", DH: "d", F: "f", G: MARK.g, HH: "", JH: MARK.jh, K: "k", L: "l", M: "m", N: "n", NG: "ng", P: "p", R: "r", S: "s", SH: MARK.sh, T: "t", TH: "t", V: "v", W: "u", Y: "i", Z: "s", ZH: MARK.jh },
        after: text => text
            .replace(/([bdgkpt\u0001\u0002])$/, "$1e")
            .replace(/\u0001(?=[ei])/g, "c").replace(/\u0001/g, "ci")
            .replace(/\u0002(?=[ei])/g, "g").replace(/\u0002/g, "gi")
            .replace(/\u0003(?=[ei])/g, "gh").replace(/\u0003/g, "g")
            .replace(/\u0004(?=[ei])/g, "sc").replace(/\u0004/g, "sci")
    },
    pt: {
        v: { AA: "a", AE: "é", AH: "a", AO: "ó", AW: "au", AY: "ai", EH: "é", ER: "er", EY: "êi", IH: "i", IY: "i", OW: "ô", OY: "ói", UH: "u", UW: "u" },
        c: { B: "b", CH: "tch", D: "d", DH: "d", F: "f", G: "g", HH: "r", JH: "dj", K: "k", L: "l", M: "m", N: "n", NG: "ng", P: "p", R: "r", S: "s", SH: "x", T: "t", TH: "t", V: "v", W: "u", Y: "i", Z: "z", ZH: "j" },
        after: text => text
            .replace(/g(?=[eiéêíi])/g, "gu").replace(/([aeiouáéíóúêôâ])s(?=[aeiouáéíóúêôâ])/g, "$1ss")
            .replace(/(b|d|g|k|p|t|tch|dj|f|v|s|z|x|j)$/, "$1i")
    },
    nl: {
        v: { AA: "a", AE: "e", AH: "e", AO: "o", AW: "au", AY: "ai", EH: "e", ER: "er", EY: "ee", IH: "i", IY: "ie", OW: "oo", OY: "ooi", UH: "oe", UW: "oe" },
        c: { B: "b", CH: "tsj", D: "d", DH: "d", F: "f", G: "g", HH: "h", JH: "dzj", K: "k", L: "l", M: "m", N: "n", NG: "ng", P: "p", R: "r", S: "s", SH: "sj", T: "t", TH: "t", V: "v", W: "w", Y: "j", Z: "z", ZH: "zj" },
        after: text => text.replace(/b$/, "p").replace(/d$/, "t").replace(/v$/, "f").replace(/z$/, "s")
    },
    id: {
        v: { AA: "a", AE: "e", AH: "e", AO: "o", AW: "au", AY: "ai", EH: "e", ER: "er", EY: "ei", IH: "i", IY: "i", OW: "o", OY: "oi", UH: "u", UW: "u" },
        c: { B: "b", CH: "c", D: "d", DH: "d", F: "f", G: "g", HH: "h", JH: "j", K: "k", L: "l", M: "m", N: "n", NG: "ng", P: "p", R: "r", S: "s", SH: "sy", T: "t", TH: "t", V: "f", W: "w", Y: "y", Z: "z", ZH: "j" }
    },
    tr: {
        v: { AA: "a", AE: "e", AH: "ı", AO: "o", AW: "av", AY: "ay", EH: "e", ER: "er", EY: "ey", IH: "i", IY: "i", OW: "o", OY: "oy", UH: "u", UW: "u" },
        c: { B: "b", CH: "ç", D: "d", DH: "d", F: "f", G: "g", HH: "h", JH: "c", K: "k", L: "l", M: "m", N: "n", NG: "ng", P: "p", R: "r", S: "s", SH: "ş", T: "t", TH: "t", V: "v", W: "v", Y: "y", Z: "z", ZH: "j" }
    }
};

const VIET_CODA = new Set(["M", "N", "NG", "P", "T", "K", "CH"]);
const VIET_FINAL = { B: "P", D: "T", G: "K", F: "P", V: "P", S: "T", Z: "T", SH: "CH", JH: "CH", L: "N", TH: "T", DH: "T", R: "", ZH: "CH", HH: "" };

function vietnamesePhones(phones) {
    const out = [];
    phones.forEach((item, index) => {
        const next = phones[index + 1];
        if (isVowel(item)) {
            out.push(item);
            return;
        }
        const before = phones[index - 1];
        const afterVowel = isVowel(before);
        if (!next && afterVowel) {
            const mapped = item.p in VIET_FINAL ? VIET_FINAL[item.p] : item.p;
            if (mapped) {
                out.push({ p: mapped, s: 0 });
            }
            return;
        }
        if (next && !isVowel(next)) {
            if (afterVowel && VIET_CODA.has(item.p)) {
                out.push(item);
                return;
            }
            out.push(item, { p: "ER", s: 0, filler: true });
            return;
        }
        out.push(item);
    });
    return out;
}

const VIETNAMESE = {
    v: { AA: "a", AE: "e", AH: "ơ", AO: "o", AW: "ao", AY: "ai", EH: "e", ER: "ơ", EY: "ây", IH: "i", IY: "i", OW: "ô", OY: "oi", UH: "u", UW: "u" },
    c: { B: "b", CH: "ch", D: "đ", DH: "đ", F: "ph", G: MARK.g, HH: "h", JH: "gi", K: MARK.c, L: "l", M: "m", N: "n", NG: "ng", P: "p", R: "r", S: "x", SH: "s", T: "t", TH: "th", V: "v", W: "u", Y: "gi", Z: "d", ZH: "gi" }
};

function renderVietnamese(phones) {
    const text = spell({ ...VIETNAMESE.v, ...VIETNAMESE.c }, vietnamesePhones(phones));
    return text
        .replace(/\u0003(?=[eêi])/g, "gh").replace(/\u0003/g, "g")
        .replace(/\u0005(?=[eêiy])/g, "k").replace(/\u0005/g, "c");
}

const RUSSIAN = {
    v: { AA: "а", AE: "э", AH: "а", AO: "о", AW: "ау", AY: "ай", EH: "э", ER: "ер", EY: "эй", IH: "и", IY: "и", OW: "оу", OY: "ой", UH: "у", UW: "у" },
    c: { B: "б", CH: "ч", D: "д", DH: "з", F: "ф", G: "г", HH: "х", JH: "дж", K: "к", L: "л", M: "м", N: "н", NG: "нг", P: "п", R: "р", S: "с", SH: "ш", T: "т", TH: "с", V: "в", W: "в", Y: "й", Z: "з", ZH: "ж" }
};

const RUSSIAN_HARD = /[бвгджзклмнпрстфхцчшщ]/;

function renderRussian(phones) {
    let out = "";
    for (const item of phones) {
        if (item.p === "EH") {
            out += RUSSIAN_HARD.test(out.slice(-1)) ? "е" : "э";
        } else if (item.p === "ER") {
            out += RUSSIAN_HARD.test(out.slice(-1)) ? "ер" : "эр";
        } else {
            out += RUSSIAN.v[item.p] ?? RUSSIAN.c[item.p] ?? "";
        }
    }
    return out.replace(/йа/g, "я").replace(/йу/g, "ю").replace(/йо/g, "ё");
}

const ARABIC = {
    v: { AA: "ا", AE: "َ", AH: "َ", AO: "ُو", AW: "َو", AY: "َي", EH: "ِ", ER: "ِر", EY: "َي", IH: "ِ", IY: "ِي", OW: "ُو", OY: "ُوي", UH: "ُ", UW: "ُو" },
    c: { B: "ب", CH: "تش", D: "د", DH: "ذ", F: "ف", G: "غ", HH: "ه", JH: "ج", K: "ك", L: "ل", M: "م", N: "ن", NG: "نغ", P: "ب", R: "ر", S: "س", SH: "ش", T: "ت", TH: "ث", V: "ف", W: "و", Y: "ي", Z: "ز", ZH: "ج" }
};

function renderArabic(phones) {
    let out = "";
    phones.forEach((item, index) => {
        if (isVowel(item) && index === 0) {
            out += "ا";
        }
        if (item.p === "AA") {
            out += index === 0 ? "" : "َا";
            return;
        }
        out += ARABIC.v[item.p] ?? ARABIC.c[item.p] ?? "";
    });
    return out;
}

const RENDERERS = {
    vi: renderVietnamese,
    ru: renderRussian,
    ar: renderArabic
};

for (const [code, spec] of Object.entries(LATIN)) {
    RENDERERS[code] = phones => {
        const used = spec.before ? spec.before(phones) : phones;
        const text = spell({ ...spec.v, ...spec.c }, used);
        return spec.after ? spec.after(text) : text;
    };
}

for (const [code, render] of Object.entries(scripts.renderers({ isVowel }))) {
    RENDERERS[code] = render;
}

const AUTO = new Set(["ru", "ar", "hi", "mr", "te", "ml", "ta", "kn", "gu", "ko", "ch"]);

function supports(code) {
    return Object.hasOwn(RENDERERS, code);
}

function autoFor(code) {
    return AUTO.has(code);
}

function respellWord(word, code, dictionary) {
    const phones = soundsOf(word, dictionary);
    return RENDERERS[code](phones) || word;
}

async function respell(text, code) {
    if (!supports(code)) {
        return text;
    }
    const dictionary = await loadDictionary();
    return String(text).replace(/[A-Za-z]+(?:'[A-Za-z]+)*/g, word => respellWord(word, code, dictionary));
}

module.exports = { respell, supports, autoFor, soundsOf, loadDictionary, RENDERERS };
