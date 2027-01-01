const { betterLoggingEnabled, log } = require("./logging.js");

const API_URL = "http://localhost:8000/api/v1/analyze";

// Keep only the original odd lookalikes that aren't part of standard math blocks
const baseAlpha = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const HOOKED = "ƁɓƇƈƊɗƑƒƓɠƘƙⱮɱƝɲƤƥƬƭƲʋƳƴȤȥƵƶĦħŦŧǤǥƗɨƚɌɍɆɇɈɉɄʉɎɏꝀꝁȻȼɃƀⱣᵽɫɽʂȿʐɕʑɟøØđĐłŁıİ";
const HOOKED_TO = "BbCcDdFfGgKkMmNnPpTtVvYyZzZzHhTtGgIilRrEeJjUuYyKkCcBbPplrsszczjoOdDlLiI";
const baseLookalikes = "аᖯсԁеғɡһіјкӏｍпорզгѕтսνωху𝗓ΑΒСDΕҒＧНІЈΚLMΝОΡQRЅΤՍ𝖵𝖶ΧΥΖ";

const LOOKALIKES = new Map(Array.from(baseLookalikes).map((char, index) => [char, baseAlpha[index]]));

function deobfuscate(text) {
    if (!text) return "";
    
    // 1. Universally strips out ALL math fonts (bold, italic, monospace 𝖽𝖺𝗆𝗇, etc.)
    let normalized = text.normalize("NFKC").normalize("NFD").replace(/([A-Za-z])[\u0300-\u036f]+/g, "$1").normalize("NFC");
    
    // 2. Fallback loop for custom alphabets/lookalikes (like Cyrillic/Armenian swaps)
    return Array.from(normalized).map(char => {
        const plain = LOOKALIKES.get(char);
        if (plain) return plain;
        const hooked = HOOKED.indexOf(char);
        return hooked !== -1 ? HOOKED_TO[hooked] : char;
    }).join('')
        .replace(/[\r\n]+/g, " ")
        .replace(/[^\p{L}\p{N}\p{M}\s'\u2019]/gu, "")
        .replace(/\s+/g, " ")
        .trim();
}




function readSymbols(text) {
    return String(text || "").normalize("NFKC")
        .replace(/\\\/\\\//g, "w")
        .replace(/\|_\|/g, "u")
        .replace(/\|-\|/g, "h")
        .replace(/\|\\\|/g, "n")
        .replace(/\|</g, "k")
        .replace(/\|\)/g, "d")
        .replace(/\/\\/g, "a")
        .replace(/\\\//g, "v")
        .replace(/(?<=\p{L})\((?=\p{L})/gu, "c")
        .replace(/(?<=\p{L})\|(?=\p{L})/gu, "i");
}

const LETTER_CLASSES = { a: "[a4@*]", e: "[e3€]", i: "[i1!|*]", o: "[o0*]", s: "[s5$]", g: "[g69]" };
const slurPattern = word => word.replace(/(.)\1*/g, (run, letter) => (LETTER_CLASSES[letter] || letter) + "{" + run.length + ",}");
const OTHER_SLURS = new RegExp("^(?:" + ["chink", "chinky", "gook", "kike", "wetback", "beaner", "paki", "coon", "spic", "raghead", "towelhead", "jigaboo", "porchmonkey", "zipperhead", "golliwog", "darkie", "chingchong", "chinaman"].map(slurPattern).join("|") + ")[s5$z]?$|^kelings?$");
const N_WORD = /n+[i1!|ly*]+[g69q*]{2,}(?:[e3€*]+r|[a4@*]|u+[hr])/;
const N_WORD_JOINED = /^n+[i1!|ly*]+[g69q*]{2,}(?:[e3€*]+r+|[a4@*]+h?|u+[hr]+)[s5$z!]*$/;
const N_WORD_SPELLINGS = /^n+[i1!]+(?:g+[a4@]+[hsz5$]*|h{2,}[e3]+r+[s5$z]*|[g69]{2,}[e3]+[sz]?)$/;
const NOT_SLURS = /^(?:sniggers?|sniggered|sniggerers?|sniggering(?:ly)?|niggard(?:s|ly|liness)?)$/;
const HARMLESS_AFTER = { chink: ["in", "of"], chinks: ["in", "of"], spic: ["and", "n", "span"] };
const HARMLESS_BEFORE = { coon: "maine", coons: "maine" };

function symbolLetter(char) {
    const code = char.codePointAt(0);
    const base = [0x1F130, 0x1F150, 0x1F170, 0x1F1E6].find(start => code >= start && code < start + 26);
    return String.fromCharCode(97 + code - base);
}

function slurText(text) {
    const plain = String(text || "")
        .replace(/[\u{1F130}-\u{1F149}\u{1F150}-\u{1F169}\u{1F170}-\u{1F189}\u{1F1E6}-\u{1F1FF}]/gu, symbolLetter)
        .normalize("NFKC")
        .normalize("NFD")
        .replace(/[\p{M}\p{Cf}]/gu, "");
    return Array.from(plain, char => LOOKALIKES.get(char) || char).join("").toLowerCase();
}

function isOtherSlur(word) {
    return /^.?[a-z]/.test(word) && /[a-z].*[a-z]/.test(word) && !/^5pics?$/.test(word) && OTHER_SLURS.test(word);
}

function slurInPieces(pieces) {
    for (let start = 0; start < pieces.length; start++) {
        const word = pieces[start];
        if (!NOT_SLURS.test(word) && (N_WORD.test(word) || N_WORD_SPELLINGS.test(word))) {
            return true;
        }
        if (isOtherSlur(word) && !HARMLESS_AFTER[word]?.includes(pieces[start + 1]) && (!HARMLESS_BEFORE[word] || pieces[start - 1] !== HARMLESS_BEFORE[word])) {
            return true;
        }
        let joined = word;
        let spelledOut = word.length === 1;
        for (let end = start + 1; end < pieces.length && joined.length + pieces[end].length <= 14; end++) {
            joined += pieces[end];
            spelledOut = spelledOut && pieces[end].length === 1;
            if (N_WORD_JOINED.test(joined) && !NOT_SLURS.test(joined)) {
                return true;
            }
            if ((spelledOut || /^(?:porchmonkey|chingchong)s?$/.test(joined)) && isOtherSlur(joined)) {
                return true;
            }
        }
    }
    return false;
}

function hasSlur(text) {
    return [text, readSymbols(text)].some(version => {
        const plain = slurText(version).replace(/(.)\1{3,}/g, "$1$1$1");
        return [/[^a-z0-9@$€!|*#]+/, /[^a-z0-9@$€]+/].some(separator => slurInPieces(
            plain.split(separator)
                .map(piece => piece.replace(/^[!|*#]+|(?<![!|*#])[!|*#]+$/g, ""))
                .map(piece => piece.length > 40 ? piece.replace(/\*/g, "").replace(/(.)\1{3,}/g, "$1$1$1") : piece)
                .filter(Boolean)
        ));
    });
}

const PORN_WORDS = /^(?:(?:you)?p+(?:[o0*@#]+r+|[o0]+\*+|r+0+)n+(?:[o0]?[s5$z]?|hubs?|stars?|sites?|vid(?:eo)?s?)|h+[e3*]+nt[a4@*]+[i1!]+[s5$]?|xvideos?|xnxx|xhamster|redtube|brazzers)$/;

function hasPorn(text) {
    return [text, readSymbols(text), deobfuscate(text)].some(version => {
        const plain = slurText(version);
        return [/[^a-z0-9@$!|*#]+/, /[^a-z0-9@$]+/].some(separator => {
            const pieces = plain.split(separator).map(piece => piece.replace(/^[!|*#]+|(?<![!|*#])[!|*#]+$/g, "")).filter(Boolean);
            return pieces.some((piece, index) => {
                if (PORN_WORDS.test(piece)) {
                    return true;
                }
                const letters = pieces.slice(index, index + 4);
                return letters.every(letter => letter.length === 1) && PORN_WORDS.test(letters.join(""));
            });
        });
    });
}

const LETTER_LOOKALIKES = new Map();
for (const [letter, group] of Object.entries(LETTER_CLASSES)) {
    for (const char of group.slice(1, -1)) {
        if (char !== letter && char !== "*" && !LETTER_LOOKALIKES.has(char)) {
            LETTER_LOOKALIKES.set(char, letter);
        }
    }
}

function joinSpacedLetters(text) {
    return text.replace(/(?<![\p{L}\p{M}])\p{L}(?: \p{L})+(?![\p{L}\p{M}])/gu, run => run.replace(/ /g, ""));
}

function readLookalikes(word) {
    if (!/[a-z]/.test(word)) {
        return word;
    }
    return Array.from(word.replace(/[!|]+$/, ""), char => LETTER_LOOKALIKES.get(char) || char).join("");
}

function normalizeText(text) {
    const joined = slurText(readSymbols(text)).replace(/ß/g, "s").replace(/(?<!\S)\S(?: \S){2,}(?!\S)/g, run => {
        const letters = run.match(/[a-z]/g) || [];
        return letters.length > 1 ? run.replace(/ /g, "") : run;
    });
    const plain = joined.split(/(\s+)/).map(readLookalikes).join("");
    return joinSpacedLetters(deobfuscate(plain)).replace(/(\p{L})\1{2,}/gu, "$1");
}

const RETRY_DELAY_MS = 2000;
const RETRY_PAUSE_MS = 15000;
let retriesPausedUntil = 0;

function isConnectionError(error) {
    return error?.name !== "TimeoutError" && error?.name !== "AbortError" && error?.message === "fetch failed";
}

async function withConnectionRetry(send, { delayMs = RETRY_DELAY_MS } = {}) {
    try {
        return await send();
    } catch (error) {
        if (!isConnectionError(error) || Date.now() < retriesPausedUntil) {
            throw error;
        }
        await new Promise(resolve => setTimeout(resolve, delayMs));
        try {
            return await send();
        } catch (retryError) {
            if (isConnectionError(retryError)) {
                retriesPausedUntil = Date.now() + RETRY_PAUSE_MS;
            }
            throw retryError;
        }
    }
}

function resetRetryPause() {
    retriesPausedUntil = 0;
}

async function askModel(body, timeoutMs = 8000) {
    const apiKey = process.env.BADWORD_API_KEY;

    if (!apiKey) {
        throw new Error("BADWORD_API_KEY is not configured");
    }

    const response = await withConnectionRetry(() => fetch(API_URL, {
        method: "POST",
        // dont wait forever if the model api hangs, errors already fail open
        signal: AbortSignal.timeout(timeoutMs),

        headers: {
            "Content-Type": "application/json",
            "X-API-Key": apiKey
        },

        body: JSON.stringify(body)
    }));

    if (!response.ok) {
        const error = new Error(
            `Moderation API returned ${response.status}`
        );
        error.status = response.status;
        throw error;
    }

    return response.json();
}

function analyzeText(text) {
    return askModel({ text });
}

const SCORE_CACHE_MS = 10 * 60 * 1000;
const SCORE_CACHE_MAX = 300;
const MAX_BATCH_MS = 20000;
const BATCH_PAUSE_MS = 10 * 60 * 1000;
const CLOSE_CALL = 0.001;
const scoreCache = new Map();
let batchesPausedUntil = 0;

function cachedScores(text) {
    const entry = scoreCache.get(text);
    return entry && Date.now() - entry.time < SCORE_CACHE_MS ? entry : null;
}

function rememberScores(text, result, batched) {
    if (typeof result?.scores?.toxicity !== "number") {
        return;
    }
    scoreCache.delete(text);
    scoreCache.set(text, { result, batched, time: Date.now() });
    if (scoreCache.size > SCORE_CACHE_MAX) {
        scoreCache.delete(scoreCache.keys().next().value);
    }
}

function resetScoreCache() {
    scoreCache.clear();
    batchesPausedUntil = 0;
}

async function scoreTogether(texts) {
    const wanted = [...new Set(texts)].filter(text => text && !cachedScores(text));
    if (wanted.length < 2 || Date.now() < batchesPausedUntil) {
        return;
    }
    let answer;
    try {
        answer = await askModel({ texts: wanted }, Math.min(8000 * wanted.length, MAX_BATCH_MS));
    } catch (error) {
        if (!error?.status) {
            throw error;
        }
        if (error.status === 422) {
            batchesPausedUntil = Date.now() + BATCH_PAUSE_MS;
        }
        return;
    }
    if (answer?.results?.length === wanted.length) {
        wanted.forEach((text, index) => rememberScores(text, answer.results[index], true));
    }
}

function isCloseCall(scores, limits) {
    return limits.some(limit => Math.abs(scores.toxicity - limit) < CLOSE_CALL) ||
        Math.abs(scores.obscene - SHORT_OBSCENE_THRESHOLD) < CLOSE_CALL;
}

async function scoresOf(text, limits) {
    const cached = cachedScores(text);
    if (cached && !(cached.batched && isCloseCall(cached.result.scores, limits))) {
        return cached.result;
    }
    const result = await analyzeText(text);
    rememberScores(text, result, false);
    return result;
}

// one or two short words get flagged way too easily by the multilingual model (a plain "look" got deleted),
// so they need a much higher score before anything is removed. chinese, japanese and korean are left alone
// because a whole sentence can be one "word" there
const SHORT_MESSAGE_THRESHOLD = Number(process.env.BADWORD_SHORT_THRESHOLD) || 0.98;
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

const SHORT_OBSCENE_THRESHOLD = Number(process.env.BADWORD_SHORT_OBSCENE) || 0.95;

function isShort(cleaned) {
    const trimmed = cleaned.trim();
    return trimmed.split(/\s+/).length <= 2 && trimmed.length <= 12 && !CJK.test(trimmed);
}

function thresholdFor(cleaned, threshold) {
    if (isShort(cleaned)) {
        return Math.max(threshold, SHORT_MESSAGE_THRESHOLD);
    }
    return threshold;
}

// messages with nothing but numbers and basic punctuation (game answers, math)
// cant be toxic, so we dont bother the model with them
function neededScore(cleaned, threshold, scaleShort) {
    if (!scaleShort) {
        return thresholdFor(cleaned, threshold);
    }
    if (isShort(cleaned)) {
        return Math.max(threshold, Math.min(SHORT_MESSAGE_THRESHOLD, threshold + 0.08));
    }
    return threshold;
}

function shownText(text) {
    return process.env.ENABLE_SHOW_MESSAGE === "0" ? "" : `: ${text}`;
}

async function judge(cleaned, threshold, scaleShort = false) {
    if (!betterLoggingEnabled()) console.log("Analyzing text: " + cleaned);
    const needed = neededScore(cleaned, threshold, scaleShort);
    const result = await scoresOf(cleaned, [needed, threshold, 0.5]);

    const obscene = result.scores.obscene === undefined
        ? cleaned.toLowerCase().split(/\s+/).some(word => HIDDEN_SWEARS.includes(word))
        : result.scores.obscene >= SHORT_OBSCENE_THRESHOLD;
    const plainSwear = isShort(cleaned) && result.scores.toxicity >= threshold && obscene;
    const toxic = result.scores.toxicity >= needed || plainSwear;
    if (!toxic && result.scores.toxicity >= 0.5) {
        log.info("mod", `Not flagged, scored ${result.scores.toxicity} but needs ${needed}${shownText(cleaned)}`);
    }
    return {
        toxic,
        score: result.scores.toxicity,
        scores: result.scores
    };
}

const HIDDEN_SWEARS = ["fuck", "shit", "bitch", "cunt", "dick", "cock", "pussy", "whore", "slut", "bastard", "asshole", "wanker", "twat"]; // haha twat ahahaa 
const MAX_HIDDEN_VERSIONS = 3;
const squeeze = word => word.replace(/(.)\1+/g, "$1");
const INSIDE_WORDS = new Set(["shit", "cunt", "dick", "cock", "twat"]);
const SWEARS_ANYWHERE = HIDDEN_SWEARS.filter(word => !INSIDE_WORDS.has(word)).map(squeeze).join("|");
const SWEAR_WORDS = new RegExp(`${SWEARS_ANYWHERE}|^(?:bul|dip|holy|horse)?(?:${[...INSIDE_WORDS].join("|")})(?:s|z|y|ed|ers?|ing?|heads?|faces?|holes?|suckers?)?$`);

function hasSwear(text) {
    return [normalizeText(text), slurText(text)].some(version => version.split(/[^a-z]+/).some(piece => SWEAR_WORDS.test(squeeze(piece))));
}

function withoutLetters(letters, word, fromEnd) {
    const chars = Array.from(letters);
    const order = fromEnd ? chars.map((_, index) => chars.length - 1 - index) : chars.map((_, index) => index);
    const wanted = fromEnd ? Array.from(word).reverse() : Array.from(word);
    const used = new Set();
    let next = 0;
    for (const index of order) {
        if (next < wanted.length && chars[index] === wanted[next]) {
            used.add(index);
            next++;
        }
    }
    if (next < wanted.length) return null;
    return chars.filter((_, index) => !used.has(index)).join("");
}

function hiddenVersions(cleaned) {
    const found = new Set();
    for (const token of cleaned.split(" ")) {
        const letters = token.toLowerCase().replace(/[^\p{L}]/gu, "");
        if (letters.length < 6 || letters.length > 24) continue;
        for (const word of HIDDEN_SWEARS) {
            if (word.length >= letters.length) continue;
            for (const fromEnd of [false, true]) {
                const rest = withoutLetters(letters, word, fromEnd);
                if (rest && rest.length >= 3 && rest !== letters) found.add(rest);
            }
        }
    }
    return [...found].slice(0, MAX_HIDDEN_VERSIONS);
}

function oneLetterOff(cleaned) {
    const fixed = cleaned.split(" ").map(token => {
        const letters = Array.from(token.toLowerCase());
        if (letters.length < 5 || letters.length > 8) return token;
        for (let i = 0; i < letters.length; i++) {
            const shorter = letters.filter((_, index) => index !== i).join("");
            if (HIDDEN_SWEARS.includes(shorter)) return shorter;
        }
        return token;
    }).join(" ");
    return fixed === cleaned ? [] : [fixed];
}

function extraVersions(cleaned, score) {
    const joined = joinSpacedLetters(cleaned);
    const bases = joined !== cleaned ? [cleaned, joined] : [cleaned];
    const versions = joined !== cleaned ? [joined] : [];
    for (const base of bases) {
        const squeezed = base.replace(/(\p{L})\1+/giu, "$1");
        if (base.length - squeezed.length >= 2) {
            versions.push(squeezed);
        }
        versions.push(...hiddenVersions(base));
    }
    if (score >= 0.5) {
        versions.push(...oneLetterOff(cleaned));
    }
    const seen = new Set([cleaned.toLowerCase()]);
    return versions.filter(version => {
        const key = version.toLowerCase();
        if (!version.trim() || seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

async function isToxic(text, threshold = 0.7, { scaleShort = false } = {}) {
    if (hasPorn(text)) {
        return { toxic: true, score: 1, scores: { toxicity: 1 } };
    }

    const cleaned = deobfuscate(text);
    if (!/[^0-9 .,!?+*/=%()-]/.test(cleaned)) {
        return { toxic: false, score: 0, scores: {} };
    }

    const symbols = deobfuscate(readSymbols(text));
    if (!cachedScores(cleaned)) {
        await scoreTogether([cleaned, symbols, ...extraVersions(cleaned, 1)]);
    }
    let best = await judge(cleaned, threshold, scaleShort);
    if (best.toxic) {
        return best;
    }
    const versions = extraVersions(cleaned, best.score);
    if (symbols && symbols !== cleaned) {
        versions.unshift(symbols);
    }
    for (const version of versions) {
        const result = await judge(version, threshold, scaleShort);
        if (result.toxic) {
            log.info("mod", `Caught by the cleaned up version${shownText(version)}`);
            return result;
        }
        if (result.score > best.score) {
            best = result;
        }
    }
    return best;
}


// pictures
const IMAGE_API_URL = "http://localhost:8000/api/v1/analyze-image";

// how sure the picture model has to be before a picture counts as explicit
const NSFW_THRESHOLD = Number(process.env.BADWORD_NSFW_THRESHOLD) || 0.85;

// sends one jpeg to the api, it answers with an explicit score and the text it read inside the picture
async function analyzeImage(buffer) {
    const apiKey = process.env.BADWORD_API_KEY;

    if (!apiKey) {
        throw new Error("BADWORD_API_KEY is not configured");
    }

    const response = await withConnectionRetry(() => fetch(IMAGE_API_URL, {
        method: "POST",
        // the pi needs a few seconds for a picture, but dont wait forever
        signal: AbortSignal.timeout(20000),
        headers: {
            "Content-Type": "application/json",
            "X-API-Key": apiKey
        },
        body: JSON.stringify({
            image: buffer.toString("base64")
        })
    }));

    if (!response.ok) {
        throw new Error(
            "Picture moderation API returned " + response.status
        );
    }

    return response.json();
}

// bad means explicit, or the words inside the picture are as toxic as a bad text message would be
async function isImageBad(buffer, threshold = 0.7) {
    const result = await analyzeImage(buffer);
    const text = deobfuscate(result.text || "");

    if (hasSlur(result.text)) {
        return { bad: true, reason: "slur", score: 1, text };
    }

    if (result.nsfw >= NSFW_THRESHOLD) {
        return { bad: true, reason: "explicit", score: result.nsfw, text };
    }

    if (hasPorn(result.text)) {
        return { bad: true, reason: "text", score: 1, text };
    }

    const toxicity = result.scores ? result.scores.toxicity : undefined;
    if (text.trim() && typeof toxicity === "number" && toxicity >= thresholdFor(text, threshold)) {
        return { bad: true, reason: "text", score: toxicity, text };
    }

    return { bad: false, reason: null, score: result.nsfw, text };
}

module.exports = {
    analyzeText,
    analyzeImage,
    isToxic,
    hasSlur,
    hasPorn,
    hasSwear,
    normalizeText,
    isImageBad,
    withConnectionRetry,
    isConnectionError,
    resetRetryPause,
    resetScoreCache
};
