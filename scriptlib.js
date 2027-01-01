const { hasSlur, hasPorn, normalizeText } = require("./moderation.js");
const { TIME_FUNCTIONS } = require("./scripttime.js");
const { FUN_FUNCTIONS } = require("./scriptfun.js");
const { uwu } = require("./drunk.js");

const ROMAN = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
const SHORT_NUMBERS = [[1e12, "t"], [1e9, "b"], [1e6, "m"], [1e3, "k"]];
const NUMBER_TEXT = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;

const fn = (least, most, run) => ({ inputs: [least, most], run });
const asMethod = ({ inputs: [least, most], run }) => ({ inputs: [Math.max(0, least - 1), most - 1], run });

const onText = change => fn(1, 1, (tools, text) => {
    tools.tick(tools.textIn(text).length / 20);
    return change(text);
});
const onNumber = change => fn(1, 1, (tools, value) => change(tools.numberIn(value)));

const capital = word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const randomWhole = (low, high) => low + Math.floor(Math.random() * (high - low + 1));

function roundTo(value, places) {
    const scale = 10 ** places;
    const rounded = Math.round((Math.abs(value) + Number.EPSILON * Math.abs(value)) * scale) / scale;
    return Number.isFinite(rounded) ? Math.sign(value) * rounded : value;
}

function strip(tools, text, chars, sides) {
    const unwanted = chars === undefined || chars === null ? null : new Set(tools.textIn(chars));
    const drop = char => (unwanted ? unwanted.has(char) : /\s/.test(char));
    let start = 0;
    let end = tools.textIn(text).length;
    while (sides !== "right" && start < end && drop(text[start])) {
        start++;
    }
    while (sides !== "left" && end > start && drop(text[end - 1])) {
        end--;
    }
    return text.slice(start, end);
}

function replace(tools, text, from, to) {
    if (!tools.textIn(from)) {
        tools.fail("replace needs something to look for");
    }
    const parts = tools.textIn(text).split(from);
    tools.roomForText(text.length + (parts.length - 1) * (tools.textIn(to).length - from.length));
    return parts.join(to);
}

function join(tools, list, separator = "") {
    let text = "";
    for (const [index, item] of tools.itemsOf(list).entries()) {
        text += (index ? tools.textIn(separator) : "") + tools.show(item);
        tools.roomForText(text.length);
    }
    return text;
}

function repeat(tools, value, times) {
    const count = Math.max(0, tools.wholeIn(times));
    if (Array.isArray(value)) {
        tools.roomForList(value.length * count);
        return count && value.length ? Array.from({ length: value.length * count }, (_, index) => value[index % value.length]) : [];
    }
    tools.roomForText(tools.textIn(value).length * count);
    return value ? value.repeat(count) : "";
}

function count(tools, holder, value) {
    if (typeof holder !== "string") {
        return tools.listIn(holder).filter(item => tools.equals(item, value)).length;
    }
    return tools.textIn(value) ? holder.split(value).length - 1 : 0;
}

function reverse(tools, value) {
    return typeof value === "string" ? Array.from(value).reverse().join("") : [...tools.listIn(value)].reverse();
}

function censor(tools, text, words) {
    const list = (typeof words === "string" ? [words] : tools.listIn(words)).map(word => tools.textIn(word).trim()).filter(Boolean);
    tools.textIn(text);
    tools.tick(list.length * (1 + text.length / 100));
    if (!list.length) {
        return text;
    }
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${list.map(escapeRegex).join("|")})(?![\\p{L}\\p{N}_])`, "giu");
    return text.replace(pattern, word => "*".repeat(Array.from(word).length));
}

function mock(text) {
    let upper = true;
    return Array.from(text, char => {
        if (!/\p{L}/u.test(char)) {
            return char;
        }
        upper = !upper;
        return upper ? char.toUpperCase() : char.toLowerCase();
    }).join("");
}

function formatNumber(value) {
    const size = Math.abs(value);
    const index = SHORT_NUMBERS.findIndex(([unit]) => size >= unit);
    if (index === -1) {
        return String(roundTo(value, 1));
    }
    const [unit, letter] = SHORT_NUMBERS[index];
    const short = roundTo(value / unit, 1);
    return Math.abs(short) >= 1000 && index > 0 ? `${short / 1000}${SHORT_NUMBERS[index - 1][1]}` : `${short}${letter}`;
}

function ordinal(value) {
    const size = Math.abs(value) % 100;
    const ending = size >= 11 && size <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[size % 10] || "th";
    return `${value}${ending}`;
}

function roman(tools, value) {
    let left = tools.wholeIn(value);
    if (left < 1 || left > 3999) {
        tools.fail("roman only goes from 1 to 3999");
    }
    let text = "";
    for (const [size, letters] of ROMAN) {
        while (left >= size) {
            text += letters;
            left -= size;
        }
    }
    return text;
}

function readNumber(tools, value) {
    if (tools.isNumber(value)) {
        return Number(value);
    }
    const text = typeof value === "string" ? value.trim().replace(/,(?=\d{3}(?:\D|$))/g, "") : "";
    return NUMBER_TEXT.test(text) && Number.isFinite(Number(text)) ? Number(text) : null;
}

function toNumber(tools, value) {
    const number = readNumber(tools, value);
    return number === null ? tools.fail("that isn't a number") : number;
}

function numbersIn(tools, values) {
    const list = values.length === 1 && !tools.isNumber(values[0]) ? tools.itemsOf(values[0]) : values;
    tools.tick(list.length / 10);
    return list;
}

function furthest(name, better) {
    return fn(1, Infinity, (tools, ...values) => {
        const list = numbersIn(tools, values);
        if (!list.length) {
            tools.fail(`${name} needs at least one thing to pick from`);
        }
        return list.reduce((best, value) => (better(tools.compare(value, best)) ? value : best));
    });
}

function total(tools, values) {
    return numbersIn(tools, values).reduce((sum, value) => sum + tools.numberIn(value), 0);
}

function average(tools, values) {
    const { length } = numbersIn(tools, values);
    if (!length) {
        tools.fail("avg needs at least one number");
    }
    return total(tools, values) / length;
}

function round(tools, value, places = 0) {
    const wanted = tools.wholeIn(places);
    if (wanted < 0 || wanted > 10) {
        tools.fail("round can keep 0 to 10 decimals");
    }
    return roundTo(tools.numberIn(value), wanted);
}

function squareRoot(tools, value) {
    if (tools.numberIn(value) < 0) {
        tools.fail("sqrt needs a number from 0 up");
    }
    return Math.sqrt(value);
}

function percent(tools, part, whole) {
    if (tools.numberIn(whole) === 0) {
        tools.fail("you can't take a percent of 0");
    }
    return roundTo(tools.numberIn(part) / whole * 100, 2);
}

function range(tools, first, second, step = 1) {
    const start = second === undefined ? 0 : tools.wholeIn(first);
    const end = tools.wholeIn(second === undefined ? first : second);
    if (tools.wholeIn(step) === 0) {
        tools.fail("range can't go in steps of 0");
    }
    const length = Math.max(0, Math.ceil((end - start) / step));
    tools.roomForList(length);
    return Array.from({ length }, (_, index) => start + index * step);
}

function pickFrom(tools, value) {
    const list = tools.itemsOf(value);
    return list.length ? list[randomWhole(0, list.length - 1)] : tools.fail("there's nothing to choose from");
}

function weighted(tools, choices) {
    const pairs = choices instanceof Map ? [...choices] : tools.listIn(choices);
    if (pairs.some(pair => tools.listIn(pair).length !== 2)) {
        tools.fail("weighted needs a dict like {\"win\": 1, \"lose\": 9}");
    }
    const weights = pairs.map(([, weight]) => Math.max(0, tools.numberIn(weight)));
    const all = weights.reduce((sum, weight) => sum + weight, 0);
    if (!(all > 0)) {
        tools.fail("weighted needs at least one weight above 0");
    }
    let left = Math.random() * all;
    for (const [index, weight] of weights.entries()) {
        left -= weight;
        if (left < 0) {
            return pairs[index][0];
        }
    }
    return pairs[weights.findLastIndex(weight => weight > 0)][0];
}

function randint(tools, low, high) {
    if (tools.wholeIn(low) > tools.wholeIn(high)) {
        tools.fail("randint needs the smaller number first");
    }
    return randomWhole(Number(low), Number(high));
}

function shuffle(list) {
    const mixed = [...list];
    for (let index = mixed.length - 1; index > 0; index--) {
        const other = randomWhole(0, index);
        [mixed[index], mixed[other]] = [mixed[other], mixed[index]];
    }
    return mixed;
}

function sample(tools, value, size) {
    const list = tools.itemsOf(value);
    if (tools.wholeIn(size) < 0 || size > list.length) {
        tools.fail(`sample can't take ${Number(size)} out of ${list.length}`);
    }
    return shuffle(list).slice(0, size);
}

function* sort(tools, value, key = null, backwards = false) {
    const keyed = [];
    for (const item of tools.itemsOf(value)) {
        let by = item;
        if (item instanceof Map && typeof key === "string") {
            by = item.has(key) ? item.get(key) : tools.fail("something in that list doesn't have that key");
        } else if (Array.isArray(item) && typeof key === "number") {
            by = key in item ? item[key] : tools.fail("something in that list is too short for that key");
        } else if (key !== null) {
            by = yield* tools.call(key, [item]);
        }
        keyed.push({ item, by });
    }
    keyed.sort((a, b) => (tools.truthy(backwards) ? tools.compare(b.by, a.by) : tools.compare(a.by, b.by)));
    return keyed.map(({ item }) => item);
}

function* passes(tools, item, test) {
    return tools.truthy(test === undefined ? item : yield* tools.call(test, [item]));
}

function* filter(tools, list, test) {
    const kept = [];
    for (const item of tools.itemsOf(list)) {
        if (yield* passes(tools, item, test)) {
            kept.push(item);
        }
    }
    return kept;
}

function* map(tools, list, change) {
    const changed = [];
    for (const item of tools.itemsOf(list)) {
        changed.push(yield* tools.call(change, [item]));
    }
    return changed;
}

function* find(tools, list, test) {
    for (const item of tools.itemsOf(list)) {
        if (yield* passes(tools, item, test)) {
            return item;
        }
    }
    return null;
}

function* any(tools, list, test) {
    for (const item of tools.itemsOf(list)) {
        if (yield* passes(tools, item, test)) {
            return true;
        }
    }
    return false;
}

function* all(tools, list, test) {
    for (const item of tools.itemsOf(list)) {
        if (!(yield* passes(tools, item, test))) {
            return false;
        }
    }
    return true;
}

function unique(tools, value) {
    const kept = [];
    for (const item of tools.itemsOf(value)) {
        if (!kept.some(other => tools.equals(other, item))) {
            kept.push(item);
        }
    }
    return kept;
}

function chunk(tools, value, size) {
    const list = tools.itemsOf(value);
    if (tools.wholeIn(size) < 1) {
        tools.fail("chunk needs a size of at least 1");
    }
    return Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, (index + 1) * size));
}

function flatten(tools, value, kept = [], depth = 0) {
    if (depth > 40) {
        tools.limit("a list has too many lists inside it");
    }
    for (const item of tools.listIn(value)) {
        tools.tick();
        if (Array.isArray(item)) {
            flatten(tools, item, kept, depth + 1);
        } else {
            kept.push(item);
            tools.roomForList(kept.length);
        }
    }
    return kept;
}

function append(tools, list, value) {
    tools.listIn(list).push(value);
    tools.roomForList(list.length);
}

function pop(tools, holder, key, fallback) {
    if (holder instanceof Map) {
        const wanted = tools.toKey(key ?? null);
        if (!holder.has(wanted)) {
            return fallback === undefined ? tools.fail("that key isn't in the dict") : fallback;
        }
        const value = holder.get(wanted);
        holder.delete(wanted);
        return value;
    }
    const list = tools.listIn(holder);
    const index = key === undefined ? list.length - 1 : tools.wholeIn(key) < 0 ? list.length + key : Number(key);
    if (index < 0 || index >= list.length) {
        tools.fail(list.length ? `there's nothing at ${Number(key)} to take out` : "that list is already empty");
    }
    return list.splice(index, 1)[0];
}

function remove(tools, list, value) {
    const index = tools.listIn(list).findIndex(item => tools.equals(item, value));
    if (index === -1) {
        tools.fail("that isn't in the list, so it can't be removed");
    }
    list.splice(index, 1);
}

function lengthOf(tools, value) {
    if (value instanceof Map) {
        return value.size;
    }
    return typeof value === "string" ? value.length : tools.listIn(value).length;
}

function makeDict(tools, value = []) {
    if (value instanceof Map) {
        return new Map(value);
    }
    const dict = new Map();
    for (const pair of tools.listIn(value)) {
        if (tools.listIn(pair).length !== 2) {
            tools.fail("dict needs pairs of a key and a value");
        }
        dict.set(tools.toKey(pair[0]), pair[1]);
    }
    return dict;
}

function checkWords(test) {
    return fn(1, 1, (tools, text) => {
        tools.tick(50 + tools.textIn(text).length * 10);
        return test(text);
    });
}

const sorted = fn(1, 3, sort);

const FUNCTIONS = {
    upper: onText(text => text.toUpperCase()),
    lower: onText(text => text.toLowerCase()),
    title: onText(text => text.replace(/[\p{L}\p{N}'’]+/gu, capital)),
    capitalize: onText(capital),
    strip: fn(1, 2, (tools, text, chars) => strip(tools, text, chars, "both")),
    split: fn(1, 2, (tools, text, separator) => {
        if (separator === undefined || separator === null) {
            return tools.textIn(text).split(/\s+/).filter(Boolean);
        }
        return tools.textIn(separator) ? tools.textIn(text).split(separator) : tools.fail("split needs something to split on");
    }),
    join: fn(1, 2, join),
    replace: fn(3, 3, replace),
    startswith: fn(2, 2, (tools, text, start) => tools.textIn(text).startsWith(tools.textIn(start))),
    endswith: fn(2, 2, (tools, text, end) => tools.textIn(text).endsWith(tools.textIn(end))),
    contains: fn(2, 2, (tools, holder, value) => tools.contains(holder, value)),
    reverse: fn(1, 1, reverse),
    repeat: fn(2, 2, repeat),
    pad: fn(2, 2, (tools, text, size) => {
        tools.roomForText(tools.wholeIn(size));
        return tools.textIn(text).padEnd(size);
    }),
    truncate: fn(2, 2, (tools, text, size) => {
        const most = Math.max(0, tools.wholeIn(size));
        if (tools.textIn(text).length <= most) {
            return text;
        }
        return most <= 3 ? text.slice(0, most) : `${text.slice(0, most - 3).trimEnd()}...`;
    }),
    count: fn(2, 2, count),
    words: onText(text => text.match(/[\p{L}\p{N}\p{M}_]+(?:['’-][\p{L}\p{N}\p{M}_]+)*/gu) || []),
    slug: onText(text => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")),
    censor: fn(2, 2, censor),
    mock: onText(mock),
    uwu: onText(uwu),

    abs: onNumber(Math.abs),
    round: fn(1, 2, round),
    floor: onNumber(Math.floor),
    ceil: onNumber(Math.ceil),
    min: furthest("min", difference => difference < 0),
    max: furthest("max", difference => difference > 0),
    sum: fn(1, Infinity, (tools, ...values) => total(tools, values)),
    avg: fn(1, Infinity, (tools, ...values) => average(tools, values)),
    clamp: fn(3, 3, (tools, value, low, high) => Math.min(Math.max(tools.numberIn(value), tools.numberIn(low)), tools.numberIn(high))),
    pow: fn(2, 2, (tools, base, power) => tools.numberIn(base) ** tools.numberIn(power)),
    sqrt: fn(1, 1, squareRoot),
    percent: fn(2, 2, percent),
    random: fn(0, 0, () => Math.random()),
    randint: fn(2, 2, randint),
    chance: fn(1, 1, (tools, percent) => Math.random() * 100 < tools.numberIn(percent)),
    choice: fn(1, 1, pickFrom),
    weighted: fn(1, 1, weighted),
    format_num: onNumber(formatNumber),
    roman: fn(1, 1, roman),
    ordinal: fn(1, 1, (tools, value) => ordinal(tools.wholeIn(value))),
    is_number: fn(1, 1, (tools, value) => readNumber(tools, value) !== null),
    to_number: fn(1, 2, (tools, value, fallback) => (fallback === undefined ? toNumber(tools, value) : readNumber(tools, value) ?? fallback)),

    str: fn(1, 1, (tools, value) => tools.show(value)),
    int: fn(1, 1, (tools, value) => Math.trunc(toNumber(tools, value))),
    float: fn(1, 1, toNumber),
    bool: fn(1, 1, (tools, value) => tools.truthy(value)),
    list: fn(0, 1, (tools, value = []) => [...tools.itemsOf(value)]),
    dict: fn(0, 1, makeDict),

    len: fn(1, 1, lengthOf),
    append: fn(2, 2, append),
    remove: fn(2, 2, remove),
    pop: fn(1, 3, pop),
    sort: sorted,
    sorted,
    unique: fn(1, 1, unique),
    shuffle: fn(1, 1, (tools, list) => shuffle(tools.itemsOf(list))),
    sample: fn(2, 2, sample),
    range: fn(1, 3, range),
    zip: fn(2, 5, (tools, ...lists) => {
        const all = lists.map(list => tools.itemsOf(list));
        const length = Math.min(...all.map(list => list.length));
        tools.tick(length * all.length / 10);
        return Array.from({ length }, (_, index) => all.map(list => list[index]));
    }),
    enumerate: fn(1, 2, (tools, list, start = 0) => {
        const items = tools.itemsOf(list);
        tools.tick(items.length / 5);
        return items.map((item, index) => [index + tools.wholeIn(start), item]);
    }),
    keys: fn(1, 1, (tools, dict) => [...tools.dictIn(dict).keys()]),
    values: fn(1, 1, (tools, dict) => [...tools.dictIn(dict).values()]),
    items: fn(1, 1, (tools, dict) => {
        tools.tick(tools.dictIn(dict).size / 5);
        return [...dict].map(pair => [...pair]);
    }),
    filter: fn(2, 2, filter),
    map: fn(2, 2, map),
    find: fn(2, 2, find),
    any: fn(1, 2, any),
    all: fn(1, 2, all),
    chunk: fn(2, 2, chunk),
    flatten: fn(1, 1, (tools, list) => flatten(tools, list)),

    ...TIME_FUNCTIONS,
    ...FUN_FUNCTIONS,

    normalize: fn(1, 1, (tools, text) => {
        tools.tick(tools.textIn(text).length);
        return normalizeText(text);
    }),
    is_slur: checkWords(hasSlur),
    is_porn: checkWords(hasPorn),
    is_bad: checkWords(text => hasSlur(text) || hasPorn(text))
};

const methodsOf = names => Object.fromEntries(names.map(name => [name, asMethod(FUNCTIONS[name])]));
const isOnly = pattern => asMethod(onText(text => pattern.test(text)));

const METHODS = {
    text: {
        ...methodsOf(["upper", "lower", "title", "capitalize", "strip", "split", "replace", "startswith", "endswith", "count"]),
        lstrip: fn(0, 1, (tools, text, chars) => strip(tools, text, chars, "left")),
        rstrip: fn(0, 1, (tools, text, chars) => strip(tools, text, chars, "right")),
        join: fn(1, 1, (tools, separator, list) => join(tools, list, separator)),
        find: fn(1, 1, (tools, text, value) => text.indexOf(tools.textIn(value))),
        isdigit: isOnly(/^\p{Nd}+$/u),
        isalpha: isOnly(/^\p{L}+$/u),
        isalnum: isOnly(/^[\p{L}\p{N}]+$/u)
    },
    list: {
        ...methodsOf(["append", "remove", "count"]),
        pop: fn(0, 1, pop),
        insert: fn(2, 2, (tools, list, index, value) => {
            list.splice(tools.wholeIn(index), 0, value);
            tools.roomForList(list.length);
        }),
        extend: fn(1, 1, (tools, list, more) => {
            const items = tools.itemsOf(more);
            tools.roomForList(list.length + items.length);
            tools.tick(items.length / 10);
            list.push(...items);
        }),
        index: fn(1, 1, (tools, list, value) => {
            const index = list.findIndex(item => tools.equals(item, value));
            return index === -1 ? tools.fail("that isn't in the list") : index;
        }),
        sort: fn(0, 2, function* (tools, list, key, backwards) {
            list.splice(0, list.length, ...(yield* sort(tools, [...list], key, backwards)));
        }),
        reverse: fn(0, 0, (tools, list) => {
            list.reverse();
        }),
        clear: fn(0, 0, (tools, list) => {
            list.length = 0;
        }),
        copy: fn(0, 0, (tools, list) => [...list])
    },
    dict: {
        ...methodsOf(["keys", "values", "items"]),
        get: fn(1, 2, (tools, dict, key, fallback = null) => (dict.has(tools.toKey(key)) ? dict.get(key) : fallback)),
        pop: fn(1, 2, pop),
        update: fn(1, 1, (tools, dict, more) => {
            for (const [key, value] of tools.dictIn(more)) {
                tools.tick();
                dict.set(key, value);
            }
            tools.roomForList(dict.size);
        }),
        clear: fn(0, 0, (tools, dict) => {
            dict.clear();
        }),
        copy: fn(0, 0, (tools, dict) => new Map(dict))
    }
};

module.exports = { FUNCTIONS, METHODS };
