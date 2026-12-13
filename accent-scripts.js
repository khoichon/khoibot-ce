const chinese = require("./accent-chinese.js");

const DEVA_CONS = {
    B: 0x092C, CH: 0x091A, D: 0x0921, DH: 0x0926, F: 0x092B, G: 0x0917, HH: 0x0939, JH: 0x091C, K: 0x0915,
    L: 0x0932, M: 0x092E, N: 0x0928, P: 0x092A, R: 0x0930, S: 0x0938, SH: 0x0936, T: 0x091F, TH: 0x0925,
    V: 0x0935, W: 0x0935, Y: 0x092F, Z: 0x091C, ZH: 0x091C
};

const DEVA_INDEP = { a: 0x0905, aa: 0x0906, i: 0x0907, ii: 0x0908, u: 0x0909, uu: 0x090A, e: 0x090F, ai: 0x0910, o: 0x0913, au: 0x0914, ao: 0x0911 };
const DEVA_MATRA = { aa: 0x093E, i: 0x093F, ii: 0x0940, u: 0x0941, uu: 0x0942, e: 0x0947, ai: 0x0948, o: 0x094B, au: 0x094C, ao: 0x0949 };

const INDIC_VOWELS = {
    AA: ["aa"], AE: ["ai"], AO: ["ao"], AW: ["aa", "u*"], AY: ["aa", "i*"], EH: ["e"], EY: ["e"], IH: ["i"], IY: ["ii"],
    OW: ["o"], OY: ["o", "i*"], UH: ["u"], UW: ["uu"]
};

function shifted(table, shift) {
    return Object.fromEntries(Object.entries(table).map(([key, value]) => [key, value + shift]));
}

function indicSpec({ shift, candra = false, finalMatra = null, finalVirama = false, vowels = INDIC_VOWELS }) {
    const cons = shifted(DEVA_CONS, shift);
    const indep = shifted(DEVA_INDEP, shift);
    const matra = shifted(DEVA_MATRA, shift);
    if (!candra) {
        indep.ao = indep.o;
        matra.ao = matra.o;
    }
    return { cons, indep, matra, virama: 0x094D + shift, anusvara: 0x0902 + shift, vowels, finalMatra, finalVirama };
}

const TAMIL = {
    cons: {
        B: 0x0BAA, CH: 0x0B9A, D: 0x0B9F, DH: 0x0BA4, F: 0x0BAA, G: 0x0B95, HH: 0x0BB9, JH: 0x0B9C, K: 0x0B95, L: 0x0BB2,
        M: 0x0BAE, N: 0x0BA8, NG: 0x0B99, P: 0x0BAA, R: 0x0BB0, S: 0x0BB8, SH: 0x0BB7, T: 0x0B9F, TH: 0x0BA4,
        V: 0x0BB5, W: 0x0BB5, Y: 0x0BAF, Z: 0x0B9C, ZH: 0x0B9C
    },
    indep: { a: 0x0B85, aa: 0x0B86, i: 0x0B87, ii: 0x0B88, u: 0x0B89, uu: 0x0B8A, e: 0x0B8E, ee: 0x0B8F, ai: 0x0B90, o: 0x0B92, oo: 0x0B93, au: 0x0B94 },
    matra: { aa: 0x0BBE, i: 0x0BBF, ii: 0x0BC0, u: 0x0BC1, uu: 0x0BC2, e: 0x0BC6, ee: 0x0BC7, ai: 0x0BC8, o: 0x0BCA, oo: 0x0BCB, au: 0x0BCC },
    virama: 0x0BCD,
    anusvara: null,
    vowels: {
        AA: ["aa"], AE: ["e"], AO: ["oo"], AW: ["aa", "u*"], AY: ["ai"], EH: ["e"], EY: ["ee"], IH: ["i"], IY: ["ii"],
        OW: ["oo"], OY: ["o", "i*"], UH: ["u"], UW: ["uu"]
    },
    finalMatra: null,
    finalVirama: true
};

const DRAVIDIAN_VOWELS = { ...INDIC_VOWELS, AW: ["au"], AY: ["ai"] };

function indicUnits(spec, phones, isVowel) {
    const units = [];
    phones.forEach((item, index) => {
        const last = index === phones.length - 1;
        if (item.p === "NG") {
            if (spec.anusvara) {
                units.push({ t: "n" }, { t: "c", cp: spec.cons.G });
            } else {
                units.push({ t: "c", cp: spec.cons.NG });
            }
            return;
        }
        if (item.p === "ER") {
            units.push({ t: "v", kinds: ["a"] }, { t: "c", cp: spec.cons.R });
            return;
        }
        if (item.p === "AH") {
            units.push({ t: "v", kinds: item.s === 0 && last && index > 0 ? ["aa"] : ["a"] });
            return;
        }
        if (isVowel(item)) {
            units.push({ t: "v", kinds: spec.vowels[item.p] || ["a"] });
            return;
        }
        if (spec.cons[item.p] !== undefined) {
            units.push({ t: "c", cp: spec.cons[item.p] });
        }
    });
    return units;
}

function indicRenderer(spec, isVowel) {
    return phones => {
        let out = "";
        let open = false;
        for (const unit of indicUnits(spec, phones, isVowel)) {
            if (unit.t === "c") {
                if (open) {
                    out += String.fromCodePoint(spec.virama);
                }
                out += String.fromCodePoint(unit.cp);
                open = true;
            } else if (unit.t === "n") {
                out += String.fromCodePoint(spec.anusvara);
                open = false;
            } else {
                unit.kinds.forEach((raw, index) => {
                    const forced = raw.endsWith("*");
                    const kind = forced ? raw.slice(0, -1) : raw;
                    if (kind === "a") {
                        if (!open) {
                            out += String.fromCodePoint(spec.indep.a);
                        }
                    } else if (index === 0 && open && !forced) {
                        out += String.fromCodePoint(spec.matra[kind]);
                    } else {
                        out += String.fromCodePoint(spec.indep[kind]);
                    }
                    open = false;
                });
            }
        }
        if (open) {
            if (spec.finalMatra) {
                out += String.fromCodePoint(spec.matra[spec.finalMatra]);
            } else if (spec.finalVirama) {
                out += String.fromCodePoint(spec.virama);
            }
        }
        return out;
    };
}

const HANGUL_ONSET = { B: 7, CH: 14, D: 3, DH: 3, F: 17, G: 0, HH: 18, JH: 12, K: 15, L: 5, M: 6, N: 2, P: 17, R: 5, S: 9, SH: 9, T: 16, TH: 9, V: 7, Z: 12, ZH: 12 };
const HANGUL_CODA = { K: 1, P: 17, T: 19, M: 16, N: 4, NG: 21, L: 8 };
const HANGUL_VOWEL = { AA: 0, AE: 1, AH: 4, AO: 8, AW: 0, AY: 0, EH: 5, ER: 4, EY: 5, IH: 20, IY: 20, OW: 8, OY: 8, UH: 13, UW: 13 };
const HANGUL_AFTER = { AW: 13, AY: 20, EY: 20, OY: 20 };
const HANGUL_W = { AA: 9, AE: 10, AH: 14, ER: 14, EH: 15, EY: 15, IH: 16, IY: 16, AO: 14, OW: 14, UH: 13, UW: 13 };
const HANGUL_Y = { AA: 2, AE: 3, AH: 6, ER: 6, EH: 7, EY: 7, AO: 12, OW: 12, UH: 17, UW: 17, IH: 20, IY: 20 };
const HANGUL_SOFT = new Set(["CH", "JH", "SH", "ZH"]);
const SHORT_VOWELS = new Set(["AE", "EH", "IH", "AH", "UH", "AA", "AO"]);

function syllable(onset, vowel, coda = 0) {
    return String.fromCodePoint(0xAC00 + (onset * 21 + vowel) * 28 + coda);
}

function renderHangul(phones, isVowel) {
    const out = [];
    let current = null;
    let glide = null;
    const flush = filler => {
        if (current && current.vowel === null) {
            current.vowel = filler ?? (HANGUL_SOFT.has(current.kind) ? 20 : 18);
        }
        if (current) {
            out.push(current);
        }
        current = null;
    };
    phones.forEach((item, index) => {
        const next = phones[index + 1];
        const prev = phones[index - 1];
        if (isVowel(item)) {
            let vowel = HANGUL_VOWEL[item.p];
            if (glide === "W" && HANGUL_W[item.p] !== undefined) {
                vowel = HANGUL_W[item.p];
            } else if (glide === "Y" && HANGUL_Y[item.p] !== undefined) {
                vowel = HANGUL_Y[item.p];
            } else if (current && current.kind === "SH" && HANGUL_Y[item.p] !== undefined) {
                vowel = HANGUL_Y[item.p];
            }
            glide = null;
            if (current && current.vowel === null) {
                current.vowel = vowel;
            } else {
                flush();
                current = { onset: 11, vowel, coda: 0, kind: "" };
            }
            if (HANGUL_AFTER[item.p] !== undefined) {
                flush();
                current = { onset: 11, vowel: HANGUL_AFTER[item.p], coda: 0, kind: "" };
            }
            return;
        }
        if (item.p === "W" || item.p === "Y") {
            if (next && isVowel(next)) {
                glide = item.p;
                if (!current) {
                    current = { onset: 11, vowel: null, coda: 0, kind: "" };
                }
                return;
            }
            flush();
            out.push({ onset: 11, vowel: item.p === "W" ? 13 : 20, coda: 0, kind: "" });
            return;
        }
        if (item.p === "HH" && !(next && isVowel(next))) {
            return;
        }
        const afterVowel = current && current.vowel !== null && current.coda === 0;
        if (afterVowel) {
            const nextIsVowel = next && isVowel(next);
            const final = !next;
            if (!nextIsVowel && (item.p === "M" || item.p === "N" || item.p === "NG" || item.p === "L")) {
                current.coda = HANGUL_CODA[item.p];
                return;
            }
            if (!nextIsVowel && item.p === "R") {
                return;
            }
            if (nextIsVowel && item.p === "L") {
                current.coda = HANGUL_CODA.L;
                flush();
                current = { onset: 5, vowel: null, coda: 0, kind: "L" };
                return;
            }
            if (final && HANGUL_CODA[item.p] && SHORT_VOWELS.has(prev.p) && (item.p === "K" || item.p === "P" || item.p === "T")) {
                current.coda = HANGUL_CODA[item.p];
                return;
            }
        }
        if (item.p === "NG") {
            flush();
            out.push({ onset: 11, vowel: 18, coda: 21, kind: "" });
            return;
        }
        if (item.p === "R" && !(next && isVowel(next))) {
            return;
        }
        flush();
        const onset = HANGUL_ONSET[item.p];
        if (onset === undefined) {
            return;
        }
        current = { onset, vowel: null, coda: 0, kind: item.p };
    });
    flush();
    return out.map(item => syllable(item.onset, item.vowel, item.coda)).join("");
}

function renderers({ isVowel }) {
    const hindi = indicRenderer(indicSpec({ shift: 0, candra: true }), isVowel);
    return {
        hi: hindi,
        mr: hindi,
        gu: indicRenderer(indicSpec({ shift: 0x180, candra: true }), isVowel),
        te: indicRenderer(indicSpec({ shift: 0x300, finalMatra: "u", vowels: DRAVIDIAN_VOWELS }), isVowel),
        kn: indicRenderer(indicSpec({ shift: 0x380, finalMatra: "u", vowels: DRAVIDIAN_VOWELS }), isVowel),
        ml: indicRenderer(indicSpec({ shift: 0x400, finalMatra: "u", vowels: DRAVIDIAN_VOWELS }), isVowel),
        ta: indicRenderer(TAMIL, isVowel),
        ko: phones => renderHangul(phones, isVowel),
        ch: phones => chinese.render(phones, isVowel)
    };
}

module.exports = { renderers };
