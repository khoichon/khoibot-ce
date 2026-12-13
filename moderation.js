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

async function analyzeText(text) {
    const apiKey = process.env.BADWORD_API_KEY;

    if (!apiKey) {
        throw new Error("BADWORD_API_KEY is not configured");
    }

    const response = await withConnectionRetry(() => fetch(API_URL, {
        method: "POST",
        // dont wait forever if the model api hangs, errors already fail open
        signal: AbortSignal.timeout(8000),

        headers: {
            "Content-Type": "application/json",
            "X-API-Key": apiKey
        },

        body: JSON.stringify({
            text
        })
    }));

    if (!response.ok) {
        throw new Error(
            `Moderation API returned ${response.status}`
        );
    }

    return response.json();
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
    const result = await analyzeText(cleaned);

    const needed = neededScore(cleaned, threshold, scaleShort);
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
    const joined = cleaned.replace(/(?<![\p{L}\p{M}])\p{L}(?: \p{L})+(?![\p{L}\p{M}])/gu, run => run.replace(/ /g, ""));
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
    const cleaned = deobfuscate(text);
    if (!/[^0-9 .,!?+*/=%()-]/.test(cleaned)) {
        return { toxic: false, score: 0, scores: {} };
    }

    let best = await judge(cleaned, threshold, scaleShort);
    if (best.toxic) {
        return best;
    }
    const symbols = deobfuscate(readSymbols(text));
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

    if (result.nsfw >= NSFW_THRESHOLD) {
        return { bad: true, reason: "explicit", score: result.nsfw, text };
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
    isImageBad,
    withConnectionRetry,
    isConnectionError,
    resetRetryPause
};
