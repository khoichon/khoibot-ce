const { FUNCTIONS, METHODS } = require("./scriptlib.js");
const { readDuration, readClock } = require("./scripttime.js");

const MAX_SCRIPT = 4000;
const MAX_STEPS = 100000;
const MAX_DEPTH = 100;
const MAX_NESTING = 40;
const MAX_TEXT = 5000;
const MAX_LIST = 2000;
const MAX_BLOCKS = 10;
const MAX_KEYWORD = 50;
const SHORTEST_EVERY = 30 * 60;
const LONGEST_EVERY = 30 * 24 * 60 * 60;
const EVENTS = ["join", "leave", "vote", "mention"];
const PING_ROLES = ["admin", "trusted", "member", "all"];

const DOUBLE_QUOTES = "\"“”„";
const SINGLE_QUOTES = "'‘’";
const ESCAPES = { n: "\n", t: "    ", "\\": "\\", "'": "'", "\"": "\"", "\n": "" };
const KEYWORDS = new Set(["def", "return", "if", "elif", "else", "for", "in", "while", "break", "continue", "pass", "try", "except", "as", "and", "or", "not", "is", "del", "True", "False", "None"]);
const NOT_HERE = new Set(["import", "from", "class", "lambda", "with", "global", "nonlocal", "yield", "async", "await", "raise", "finally", "assert"]);
const COMPARISONS = new Set(["==", "!=", "<", "<=", ">", ">="]);
const CHANGES = new Set(["+=", "-=", "*=", "/=", "//=", "%=", "**="]);
const OPERATOR = /\*\*=|\/\/=|\*\*|\/\/|==|!=|<=|>=|[-+*\/%]=|[-+*\/%<>=()[\]{}:,.]/y;
const NUMBER = /\d+(?:\.\d+)?|\.\d+/y;
const WORD = /[\p{L}\p{N}_]+/uy;

class ScriptError extends Error {
    constructor(message, line = null) {
        super(message);
        this.line = line;
    }
}

class LimitError extends Error {}

class Thing {
    constructor(kind, id, label) {
        this.kind = kind;
        this.id = id;
        this.label = label;
    }
}

class ScriptFunction {
    constructor(node, defaults, scope) {
        this.name = node.name;
        this.params = node.params;
        this.body = node.body;
        this.defaults = defaults;
        this.scope = scope;
    }
}

class BuiltIn {
    constructor(name, entry) {
        this.name = name;
        this.entry = entry;
    }
}

const fail = (message, line) => {
    throw new ScriptError(message, line);
};

function describeError(error) {
    return error.line ? `Line ${error.line}: ${error.message}` : error.message;
}

function cleanSource(source) {
    return String(source || "")
        .replace(/\r\n?/g, "\n")
        .replace(/\t/g, "    ")
        .replace(/[\u00a0\u202f]/g, " ")
        .replace(/[\u200b\u200e\u200f\u2060\ufeff]/g, "")
        .replace(/^\s*```[a-z]*[ ]*\n/i, "")
        .replace(/\s*```\s*$/, "")
        .trimEnd();
}

function unescape(text) {
    return text.replace(/\\([\s\S])/g, (whole, char) => (Object.hasOwn(ESCAPES, char) ? ESCAPES[char] : whole));
}

function isQuote(char) {
    return Boolean(char) && (DOUBLE_QUOTES + SINGLE_QUOTES).includes(char);
}

function readString(text, start, line) {
    const family = DOUBLE_QUOTES.includes(text[start]) ? DOUBLE_QUOTES : SINGLE_QUOTES;
    const closers = text[start] === family[0] ? family[0] : family;
    const closes = at => at < text.length && closers.includes(text[at]);
    const triple = closes(start + 1) && closes(start + 2);
    const size = triple ? 3 : 1;
    let at = start + size;
    while (at < text.length) {
        if (text[at] === "\\") {
            at += 2;
            continue;
        }
        if (closes(at) && (!triple || (closes(at + 1) && closes(at + 2)))) {
            return { raw: text.slice(start + size, at), end: at + size, triple };
        }
        at++;
    }
    return fail("some text is missing its closing quote", line);
}

function tokenize(text, firstLine = 1, longText = {}) {
    const tokens = [];
    const indents = [0];
    let position = 0;
    let line = firstLine;
    let brackets = 0;
    let freshLine = true;

    const push = (type, value) => tokens.push({ type, value, line });
    const match = pattern => {
        pattern.lastIndex = position;
        return pattern.exec(text)?.[0] || null;
    };

    while (position < text.length) {
        if (freshLine && brackets === 0) {
            const start = position;
            while (text[position] === " ") {
                position++;
            }
            if (position < text.length && text[position] !== "\n" && text[position] !== "#") {
                const width = position - start;
                if (width > indents[indents.length - 1]) {
                    indents.push(width);
                    push("indent");
                }
                while (width < indents[indents.length - 1]) {
                    indents.pop();
                    push("dedent");
                }
                if (width !== indents[indents.length - 1]) {
                    fail("the spaces at the start don't line up with the lines above", line);
                }
            }
            freshLine = false;
            continue;
        }

        const char = text[position];
        if (char === "\n") {
            if (brackets === 0 && tokens.length && !["newline", "dedent"].includes(tokens[tokens.length - 1].type)) {
                push("newline");
            }
            position++;
            line++;
            freshLine = true;
        } else if (char === " ") {
            position++;
        } else if (char === "#") {
            while (position < text.length && text[position] !== "\n") {
                position++;
            }
        } else if (isQuote(char) || (/f/i.test(char) && isQuote(text[position + 1]))) {
            const formatted = !isQuote(char);
            const { raw, end, triple } = readString(text, position + (formatted ? 1 : 0), line);
            push(formatted ? "format" : "text", raw);
            if (!triple && raw.includes("\n")) {
                longText.line ??= line;
            }
            line += raw.split("\n").length - 1;
            position = end;
        } else {
            const number = match(NUMBER);
            const word = match(WORD);
            if (number && (!word || number.length >= word.length)) {
                push("number", Number(number));
                position += number.length;
            } else if (word) {
                push(KEYWORDS.has(word) ? "keyword" : "name", word);
                position += word.length;
            } else {
                const operator = match(OPERATOR);
                if (!operator) {
                    fail(`I don't understand ${String.fromCodePoint(text.codePointAt(position))} there`, line);
                }
                if ("([{".includes(operator)) {
                    brackets++;
                } else if (")]}".includes(operator)) {
                    brackets = Math.max(0, brackets - 1);
                }
                push("operator", operator);
                position += operator.length;
            }
        }
    }

    push("newline");
    while (indents.pop() > 0) {
        push("dedent");
    }
    push("end");
    return tokens;
}

function findClosing(raw, start, line) {
    let depth = 0;
    let spec = -1;
    for (let at = start; at < raw.length; at++) {
        const char = raw[at];
        if (isQuote(char)) {
            at = readString(raw, at, line).end - 1;
        } else if ("([{".includes(char)) {
            depth++;
        } else if (char === "}" && depth === 0) {
            return { end: at, spec };
        } else if (")]}".includes(char)) {
            depth--;
        } else if (char === ":" && depth === 0 && spec === -1) {
            spec = at;
        }
    }
    return fail("an f text has a { without a }", line);
}

function parseTokens(tokens, nesting) {
    let position = 0;
    let loops = 0;
    let level = nesting;

    const peek = (ahead = 0) => tokens[Math.min(position + ahead, tokens.length - 1)];
    const is = (type, value, ahead = 0) => peek(ahead).type === type && (value === undefined || peek(ahead).value === value);
    const take = (type, value) => (is(type, value) ? tokens[position++] : null);

    const unexpected = () => {
        const { type, value, line } = peek();
        if (NOT_HERE.has(value)) {
            fail(`${value} doesn't work here`, line);
        }
        if (type === "indent") {
            fail("there are extra spaces at the start", line);
        }
        fail(["newline", "dedent", "end"].includes(type) ? "that line ends too early" : `I didn't expect ${type === "text" || type === "format" ? "some text" : value} there`, line);
    };
    const expect = (type, value) => {
        const token = take(type, value);
        if (!token) {
            if (value === ":") {
                fail("that line needs a : at the end", peek().line);
            }
            if (value && !NOT_HERE.has(peek().value)) {
                fail(`there's a ${value} missing`, peek().line);
            }
            unexpected();
        }
        return token;
    };
    const nested = parsePart => {
        if (++level > MAX_NESTING) {
            fail("that has too many things inside each other", peek().line);
        }
        const node = parsePart();
        level--;
        return node;
    };

    const parseFormat = ({ value: raw, line }) => {
        const parts = [];
        let plain = "";
        for (let at = 0; at < raw.length; at++) {
            const char = raw[at];
            if ((char === "{" || char === "}") && raw[at + 1] === char) {
                plain += char;
                at++;
            } else if (char === "}") {
                fail("an f text has a } without a {", line);
            } else if (char === "{") {
                const { end, spec } = findClosing(raw, at + 1, line);
                const inner = raw.slice(at + 1, spec === -1 ? end : spec);
                const format = spec === -1 ? null : raw.slice(spec + 1, end).trim().match(/^(,)?(?:\.(\d)f)?$/);
                if (!inner.trim() || (spec !== -1 && !format)) {
                    fail("I don't understand what's inside the { } of an f text", line);
                }
                parts.push(unescape(plain), {
                    value: nested(() => parseTokens(tokenize(inner.trim(), line), level).expression()),
                    commas: Boolean(format?.[1]),
                    decimals: format?.[2] === undefined ? null : Number(format[2])
                });
                plain = "";
                at = end;
            } else {
                plain += char;
                if (char === "\\" && at + 1 < raw.length) {
                    plain += raw[++at];
                }
            }
        }
        parts.push(unescape(plain));
        return { type: "format", parts };
    };

    const parseItems = closing => {
        const items = [];
        while (!take("operator", closing)) {
            items.push(parseExpression());
            if (is("operator", "=")) {
                fail("name=value doesn't work inside ( ), just give the value", peek().line);
            }
            if (!is("operator", closing)) {
                expect("operator", ",");
            }
        }
        return items;
    };

    const parseAtom = () => {
        const token = tokens[position++];
        if (token.type === "number") {
            return { type: "value", value: token.value };
        }
        if (token.type === "text") {
            return { type: "value", value: unescape(token.value) };
        }
        if (token.type === "format") {
            return parseFormat(token);
        }
        if (token.type === "name" && !NOT_HERE.has(token.value)) {
            return { type: "name", name: token.value };
        }
        if (token.type === "keyword" && ["True", "False", "None"].includes(token.value)) {
            return { type: "value", value: token.value === "None" ? null : token.value === "True" };
        }
        if (token.type === "operator" && token.value === "(") {
            if (take("operator", ")")) {
                return { type: "list", items: [] };
            }
            const inner = parseExpressions();
            expect("operator", ")");
            return inner;
        }
        if (token.type === "operator" && token.value === "[") {
            return { type: "list", items: parseItems("]") };
        }
        if (token.type === "operator" && token.value === "{") {
            const pairs = [];
            while (!take("operator", "}")) {
                const key = parseExpression();
                expect("operator", ":");
                pairs.push([key, parseExpression()]);
                if (!is("operator", "}")) {
                    expect("operator", ",");
                }
            }
            return { type: "dict", pairs };
        }
        position--;
        return unexpected();
    };

    const parsePostfix = () => {
        let node = parseAtom();
        for (;;) {
            const { line } = peek();
            if (take("operator", "(")) {
                node = { type: "call", target: node, args: parseItems(")"), line };
            } else if (take("operator", "[")) {
                const start = is("operator", ":") ? null : parseExpression();
                if (take("operator", ":")) {
                    const end = is("operator", "]") ? null : parseExpression();
                    node = { type: "slice", target: node, start, end };
                } else {
                    node = { type: "index", target: node, key: start };
                }
                expect("operator", "]");
            } else if (take("operator", ".")) {
                node = { type: "member", target: node, name: expect("name").value };
            } else {
                return node;
            }
        }
    };

    const parsePower = () => {
        const base = parsePostfix();
        if (take("operator", "**")) {
            return { type: "binary", op: "**", left: base, right: parseUnary() };
        }
        return base;
    };

    const parseUnary = () => nested(() => {
        if (take("operator", "-")) {
            return { type: "negate", value: parseUnary() };
        }
        take("operator", "+");
        return parsePower();
    });

    const binary = (next, operators) => () => {
        let left = next();
        while (is("operator") && operators.includes(peek().value)) {
            const op = tokens[position++].value;
            left = { type: "binary", op, left, right: next() };
        }
        return left;
    };

    const parseProduct = binary(parseUnary, ["*", "/", "//", "%"]);
    const parseSum = binary(parseProduct, ["+", "-"]);

    const comparison = () => {
        if (is("operator") && COMPARISONS.has(peek().value)) {
            return tokens[position++].value;
        }
        if (take("keyword", "in")) {
            return "in";
        }
        if (is("keyword", "not") && is("keyword", "in", 1)) {
            position += 2;
            return "not in";
        }
        if (take("keyword", "is")) {
            return take("keyword", "not") ? "!=" : "==";
        }
        return null;
    };

    const parseComparison = () => {
        const first = parseSum();
        const rest = [];
        for (let op = comparison(); op; op = comparison()) {
            rest.push({ op, value: parseSum() });
        }
        return rest.length ? { type: "compare", first, rest } : first;
    };

    const parseNot = () => nested(() => (take("keyword", "not") ? { type: "not", value: parseNot() } : parseComparison()));

    const logical = (next, word) => () => {
        let left = next();
        while (take("keyword", word)) {
            left = { type: word, left, right: next() };
        }
        return left;
    };

    const parseAnd = logical(parseNot, "and");
    const parseOr = logical(parseAnd, "or");

    const parseExpression = () => nested(() => {
        const value = parseOr();
        if (!take("keyword", "if")) {
            return value;
        }
        const condition = parseOr();
        expect("keyword", "else");
        return { type: "choose", condition, yes: value, no: parseExpression() };
    });

    const parseExpressions = () => {
        const first = parseExpression();
        if (!is("operator", ",")) {
            return first;
        }
        const items = [first];
        while (take("operator", ",")) {
            if (is("newline") || is("operator", ")") || is("operator", "=")) {
                break;
            }
            items.push(parseExpression());
        }
        return { type: "list", items };
    };

    const asTarget = (node, line) => {
        if (node.type === "name" || node.type === "index") {
            return node;
        }
        if (node.type === "list" && node.items.length) {
            return { type: "targets", items: node.items.map(item => asTarget(item, line)) };
        }
        return fail("you can't put a value in that", line);
    };

    const parseBody = () => nested(() => {
        expect("operator", ":");
        if (!take("newline")) {
            return [parseSimple()];
        }
        if (!take("indent")) {
            fail("the lines under a : need some spaces in front", peek().line);
        }
        const body = [];
        while (!take("dedent")) {
            body.push(parseStatement());
        }
        return body;
    });

    const parseLoopBody = () => {
        loops++;
        const body = parseBody();
        loops--;
        return body;
    };

    const parseSimple = () => {
        const { line, value: word, type } = peek();
        let node;
        if (type === "keyword" && ["return", "break", "continue", "pass", "del"].includes(word)) {
            position++;
            if ((word === "break" || word === "continue") && !loops) {
                fail(`${word} only works inside a loop`, line);
            }
            node = { type: word, line };
            if (word === "return") {
                node.value = is("newline") ? null : parseExpressions();
            } else if (word === "del") {
                node.target = parsePostfix();
                if (node.target.type !== "index") {
                    fail("del only works on something like list[0] or dict[\"key\"]", line);
                }
            }
        } else {
            const value = parseExpressions();
            if (is("operator", "=")) {
                const targets = [value];
                while (take("operator", "=")) {
                    targets.push(parseExpressions());
                }
                const given = targets.pop();
                node = { type: "assign", targets: targets.map(target => asTarget(target, line)), value: given, line };
            } else if (is("operator") && CHANGES.has(peek().value)) {
                const op = tokens[position++].value.slice(0, -1);
                const target = asTarget(value, line);
                if (target.type === "targets") {
                    fail("you can only change one thing at a time like that", line);
                }
                node = { type: "change", target, op, value: parseExpressions(), line };
            } else {
                node = { type: "expression", value, line };
            }
        }
        if (!take("newline")) {
            unexpected();
        }
        return node;
    };

    const parseIf = line => {
        const condition = parseExpression();
        const yes = parseBody();
        let no = [];
        const next = peek().line;
        if (take("keyword", "elif")) {
            no = [nested(() => parseIf(next))];
        } else if (take("keyword", "else")) {
            no = parseBody();
        }
        return { type: "if", condition, yes, no, line };
    };

    const parseFunction = line => {
        const name = expect("name").value;
        const params = [];
        expect("operator", "(");
        while (!take("operator", ")")) {
            const param = { name: expect("name").value, value: take("operator", "=") ? parseExpression() : null };
            if (params.some(other => other.name === param.name)) {
                fail(`${name} uses the same input name twice`, line);
            }
            if (!param.value && params.some(other => other.value)) {
                fail(`in ${name}, inputs with a default have to go last`, line);
            }
            params.push(param);
            if (!is("operator", ")")) {
                expect("operator", ",");
            }
        }
        const outside = loops;
        loops = 0;
        const body = parseBody();
        loops = outside;
        return { type: "def", name, params, body, line };
    };

    const parseTry = line => {
        const body = parseBody();
        if (!take("keyword", "except")) {
            fail("a try needs an except after it", peek().line);
        }
        take("name");
        const name = take("keyword", "as") ? expect("name").value : null;
        return { type: "try", body, name, rescue: parseBody(), line };
    };

    const parseStatement = () => {
        const { line } = peek();
        if (take("keyword", "if")) {
            return parseIf(line);
        }
        if (take("keyword", "while")) {
            return { type: "while", condition: parseExpression(), body: parseLoopBody(), line };
        }
        if (take("keyword", "for")) {
            const names = [parsePostfix()];
            while (take("operator", ",")) {
                names.push(parsePostfix());
            }
            const target = asTarget(names.length === 1 ? names[0] : { type: "list", items: names }, line);
            expect("keyword", "in");
            return { type: "for", target, list: parseExpressions(), body: parseLoopBody(), line };
        }
        if (take("keyword", "def")) {
            return parseFunction(line);
        }
        if (take("keyword", "try")) {
            return parseTry(line);
        }
        return parseSimple();
    };

    const parseSchedule = (type, line) => {
        position++;
        const wrapped = take("operator", "(");
        const when = unescape(tokens[position++].value).trim().toLowerCase();
        if (wrapped) {
            expect("operator", ")");
        }
        if (type === "at") {
            const clock = readClock(when);
            if (!clock) {
                fail("at needs a time like \"21:00\" or \"9pm\"", line);
            }
            return { type, when, ...clock, body: parseBody(), line };
        }
        const seconds = readDuration(when);
        if (!seconds) {
            fail("every needs a time like \"2h\" or \"1h30m\"", line);
        }
        if (seconds < SHORTEST_EVERY || seconds > LONGEST_EVERY) {
            fail("every can be anything from 30 minutes to 30 days", line);
        }
        return { type, when, seconds, body: parseBody(), line };
    };

    const parsePing = line => {
        position += 2;
        const roles = new Set();
        do {
            const role = take("name")?.value.toLowerCase();
            if (!PING_ROLES.includes(role)) {
                fail(`on ping works with ${PING_ROLES.join(", ")}, like on ping admin:`, line);
            }
            roles.add(role);
        } while (take("operator", ","));
        return { type: "event", name: "ping", roles: [...roles], body: parseBody(), line };
    };

    const parseTrigger = () => {
        const { line, value } = peek();
        const hasTime = is("text", undefined, 1) || (is("operator", "(", 1) && is("text", undefined, 2));
        if ((is("name", "every") || is("name", "at")) && hasTime) {
            return parseSchedule(value, line);
        }
        if (is("name", "cmd") && ["name", "number", "keyword"].includes(peek(1).type)) {
            position++;
            return { type: "cmd", name: String(tokens[position++].value).toLowerCase(), body: parseBody(), line };
        }
        if (is("name", "on") && is("name", undefined, 1) && peek(1).value.toLowerCase() === "ping") {
            return parsePing(line);
        }
        if (is("name", "on") && is("name", undefined, 1) && is("operator", ":", 2)) {
            const name = peek(1).value.toLowerCase();
            if (!EVENTS.includes(name)) {
                fail(`on works with ${EVENTS.join(", ")}, ping or a word in quotes`, line);
            }
            position += 2;
            return { type: "event", name, body: parseBody(), line };
        }
        if ((is("name", "on") || is("name", "on_event")) && is("text", undefined, 1)) {
            const isSignal = value === "on_event";
            position++;
            const keyword = unescape(tokens[position++].value).replace(/\s+/g, " ").trim().toLowerCase();
            if (!keyword || keyword.length > MAX_KEYWORD) {
                fail(`${isSignal ? "an event name" : "a keyword"} needs to be 1 to ${MAX_KEYWORD} characters`, line);
            }
            if (isSignal) {
                return { type: "signal", name: keyword, body: parseBody(), line };
            }
            const flag = (take("name", "anywhere") || take("name", "contains"))?.value;
            return { type: "on", keyword, flag, body: parseBody(), line };
        }
        return null;
    };

    const program = () => {
        const setup = [];
        const blocks = [];
        while (!is("end")) {
            const { line } = peek();
            const block = parseTrigger();
            if (block) {
                blocks.push(block);
                continue;
            }
            const statement = parseStatement();
            if (!["def", "assign"].includes(statement.type)) {
                fail("that has to go inside a cmd, on, every or at block", line);
            }
            setup.push(statement);
        }
        if (!blocks.length) {
            fail("there's no cmd name: or on \"word\": block in that");
        }
        if (blocks.length > MAX_BLOCKS) {
            fail(`that has too many blocks, ${MAX_BLOCKS} is the most`);
        }
        return { setup, blocks };
    };

    const expression = () => {
        const node = parseExpressions();
        take("newline");
        if (!is("end")) {
            unexpected();
        }
        return node;
    };

    return { program, expression };
}

function parse(source) {
    const text = cleanSource(source);
    if (text.length > MAX_SCRIPT) {
        fail(`that script is too long, keep it under ${MAX_SCRIPT} characters`);
    }
    const longText = {};
    try {
        return parseTokens(tokenize(text, 1, longText), 0).program();
    } catch (error) {
        if (error instanceof ScriptError && error.line > longText.line) {
            error.message += `. Check the quotes on line ${longText.line} too`;
        }
        throw error;
    }
}

function createRun(functions, values) {
    const state = { steps: 0, depth: 0, line: null };
    const globals = { vars: new Map(Object.entries(values)), parent: null };

    const limit = message => {
        throw new LimitError(message);
    };
    const tick = (cost = 1) => {
        state.steps += Math.ceil(cost);
        if (state.steps > MAX_STEPS) {
            limit("it takes too many steps");
        }
    };
    const roomForText = size => {
        if (size > MAX_TEXT) {
            limit("some text gets too long");
        }
    };
    const roomForList = size => {
        if (size > MAX_LIST) {
            limit("a list or dict gets too big");
        }
    };

    const made = value => {
        if (typeof value === "string") {
            roomForText(value.length);
            tick(value.length / 100);
        } else if (Array.isArray(value)) {
            roomForList(value.length);
            tick(value.length / 10);
        } else if (value instanceof Map) {
            roomForList(value.size);
            tick(value.size / 10);
        } else if (Number.isNaN(value)) {
            fail("that sum doesn't have a proper answer");
        } else if (value === Infinity || value === -Infinity) {
            fail("that number gets too big");
        }
        return value ?? null;
    };

    const kind = value => {
        if (value === null) return "nothing";
        if (typeof value === "boolean") return "True or False";
        if (typeof value === "number") return "a number";
        if (typeof value === "string") return "text";
        if (Array.isArray(value)) return "a list";
        if (value instanceof Map) return "a dict";
        if (value instanceof Thing) return `a ${value.kind}`;
        return "a function";
    };

    const truthy = value => {
        if (Array.isArray(value)) return value.length > 0;
        if (value instanceof Map) return value.size > 0;
        return Boolean(value);
    };

    const isNumber = value => typeof value === "number" || typeof value === "boolean";

    const deeper = depth => {
        tick();
        if (depth > MAX_NESTING) {
            limit("a list has too many lists inside it");
        }
    };

    const show = (value, inside = false, depth = 0) => {
        deeper(depth);
        if (value === null) return "None";
        if (value === true) return "True";
        if (value === false) return "False";
        if (typeof value === "number") return String(value);
        if (typeof value === "string") return inside ? `'${value}'` : value;
        if (value instanceof Thing) return value.label;
        if (Array.isArray(value) || value instanceof Map) {
            const isList = Array.isArray(value);
            let text = "";
            for (const item of value) {
                const shown = isList ? show(item, true, depth + 1) : `${show(item[0], true, depth + 1)}: ${show(item[1], true, depth + 1)}`;
                text += (text ? ", " : "") + shown;
                roomForText(text.length);
            }
            return isList ? `[${text}]` : `{${text}}`;
        }
        return `<${value.name}>`;
    };

    const equals = (left, right, depth = 0) => {
        deeper(depth);
        if (left === right) return true;
        if (isNumber(left) && isNumber(right)) return Number(left) === Number(right);
        if (left instanceof Thing && right instanceof Thing) return left.kind === right.kind && left.id === right.id;
        if (Array.isArray(left) && Array.isArray(right)) {
            return left.length === right.length && left.every((item, index) => equals(item, right[index], depth + 1));
        }
        if (left instanceof Map && right instanceof Map) {
            return left.size === right.size && [...left].every(([key, value]) => right.has(key) && equals(value, right.get(key), depth + 1));
        }
        return false;
    };

    const compare = (left, right) => {
        tick();
        if (isNumber(left) && isNumber(right)) return Number(left) - Number(right);
        if (typeof left === "string" && typeof right === "string") return left < right ? -1 : left > right ? 1 : 0;
        return fail(`you can't compare ${kind(left)} with ${kind(right)}`);
    };

    const toKey = value => {
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null) {
            return value;
        }
        return fail(`a dict key has to be text or a number, not ${kind(value)}`);
    };

    const numberIn = value => (isNumber(value) ? Number(value) : fail(`I need a number there, not ${kind(value)}`));
    const wholeIn = value => (Number.isSafeInteger(numberIn(value)) ? Number(value) : fail("I need a whole number there"));
    const textIn = value => (typeof value === "string" ? value : fail(`I need text there, not ${kind(value)}. str() turns things into text`));
    const listIn = value => (Array.isArray(value) ? value : fail(`I need a list there, not ${kind(value)}`));
    const dictIn = value => (value instanceof Map ? value : fail(`I need a dict there, not ${kind(value)}`));

    const itemsOf = value => {
        if (Array.isArray(value)) {
            return value;
        }
        if (value instanceof Map) {
            return made([...value.keys()]);
        }
        if (typeof value === "string") {
            return made(Array.from(value));
        }
        return fail(`I need a list there, not ${kind(value)}`);
    };

    const contains = (holder, value) => {
        if (typeof holder === "string") {
            tick(holder.length / 100);
            return holder.includes(textIn(value));
        }
        if (Array.isArray(holder)) return holder.some(item => equals(item, value));
        if (holder instanceof Map) return holder.has(toKey(value));
        return fail(`you can't look inside ${kind(holder)}`);
    };

    const tools = { tick, fail, limit, roomForText, roomForList, kind, truthy, isNumber, show, equals, compare, contains, itemsOf, toKey, numberIn, wholeIn, textIn, listIn, dictIn, call };

    const calculate = (op, left, right) => {
        tick();
        if (op === "+" && typeof left === "string" && typeof right === "string") {
            return made(left + right);
        }
        if (op === "+" && Array.isArray(left) && Array.isArray(right)) {
            return made([...left, ...right]);
        }
        if (op === "*" && (typeof left === "string" || Array.isArray(left)) && isNumber(right)) {
            return made(FUNCTIONS.repeat.run(tools, left, right));
        }
        if (op === "*" && isNumber(left) && (typeof right === "string" || Array.isArray(right))) {
            return made(FUNCTIONS.repeat.run(tools, right, left));
        }
        if (!isNumber(left) || !isNumber(right)) {
            if (op === "+" && (typeof left === "string" || typeof right === "string")) {
                fail(`you can't add ${kind(left)} and ${kind(right)}, use str() or an f text`);
            }
            fail(`you can't use ${op} on ${kind(left)} and ${kind(right)}`);
        }
        const a = Number(left);
        const b = Number(right);
        if (b === 0 && ["/", "//", "%"].includes(op)) {
            fail("you can't divide by zero");
        }
        switch (op) {
            case "+":
                return made(a + b);
            case "-":
                return made(a - b);
            case "*":
                return made(a * b);
            case "/":
                return made(a / b);
            case "//":
                return made(Math.floor(a / b));
            case "%":
                return made(a - b * Math.floor(a / b));
            default:
                return made(a ** b);
        }
    };

    const placeOf = (list, key) => {
        const index = wholeIn(key) < 0 ? Number(key) + list.length : Number(key);
        return index >= 0 && index < list.length ? index : fail(`there's nothing at ${Number(key)}, it only has ${list.length}`);
    };

    const getItem = (holder, key) => {
        if (holder instanceof Map) {
            return holder.has(toKey(key)) ? holder.get(key) : fail("that key isn't in the dict, .get(key, default) is safer");
        }
        if (typeof holder === "string" || Array.isArray(holder)) {
            return holder[placeOf(holder, key)];
        }
        return fail(`you can't use [ ] on ${kind(holder)}`);
    };

    const setItem = (holder, key, value) => {
        if (holder instanceof Map) {
            holder.set(toKey(key), value);
            roomForList(holder.size);
        } else if (Array.isArray(holder)) {
            holder[placeOf(holder, key)] = value;
        } else {
            fail(`you can't change what's inside ${kind(holder)}`);
        }
    };

    const formatValue = (value, { commas, decimals }) => {
        if (!commas && decimals === null) {
            return show(value);
        }
        return numberIn(value).toLocaleString("en-US", {
            useGrouping: commas,
            minimumFractionDigits: decimals ?? 0,
            maximumFractionDigits: decimals ?? 10
        });
    };

    const lookUp = (name, scope) => {
        for (let current = scope; current; current = current.parent) {
            if (current.vars.has(name)) {
                return current.vars.get(name);
            }
        }
        if (Object.hasOwn(functions, name)) {
            return new BuiltIn(name, functions[name]);
        }
        return fail(`I don't know what ${name} is`);
    };

    const checkInputs = (name, least, most, given) => {
        if (given < least || given > most) {
            const wanted = least === most ? least : most === Infinity ? `at least ${least}` : `${least} to ${most}`;
            fail(`${name} needs ${wanted} input${wanted === 1 ? "" : "s"}, but got ${given}`);
        }
    };

    function* runBuiltIn({ run }, args) {
        let result = run(tools, ...args);
        if (typeof result?.next === "function") {
            result = yield* result;
        }
        if (result instanceof Promise) {
            result = yield result;
        }
        return made(result);
    }

    function* call(target, args) {
        tick();
        if (target instanceof BuiltIn) {
            checkInputs(target.name, ...target.entry.inputs, args.length);
            return yield* runBuiltIn(target.entry, args);
        }
        if (!(target instanceof ScriptFunction)) {
            fail(`you can't use ${kind(target)} like a function`);
        }
        checkInputs(target.name, target.params.filter(param => !param.value).length, target.params.length, args.length);
        if (++state.depth > MAX_DEPTH) {
            limit("functions call each other too many levels deep");
        }
        const vars = new Map(target.params.map((param, index) => [param.name, index < args.length ? args[index] : target.defaults[index]]));
        try {
            const signal = yield* runBody(target.body, { vars, parent: target.scope });
            return signal?.value ?? null;
        } finally {
            state.depth--;
        }
    }

    const matches = (op, left, right) => {
        switch (op) {
            case "==":
                return equals(left, right);
            case "!=":
                return !equals(left, right);
            case "in":
                return contains(right, left);
            case "not in":
                return !contains(right, left);
            case "<":
                return compare(left, right) < 0;
            case "<=":
                return compare(left, right) <= 0;
            case ">":
                return compare(left, right) > 0;
            default:
                return compare(left, right) >= 0;
        }
    };

    function* evaluateCall(node, scope) {
        const method = node.target.type === "member" ? node.target.name : null;
        const target = yield* evaluate(method ? node.target.target : node.target, scope);
        const args = [];
        for (const arg of node.args) {
            args.push(yield* evaluate(arg, scope));
        }
        state.line = node.line;
        if (!method) {
            return yield* call(target, args);
        }
        let methods = {};
        if (typeof target === "string") {
            methods = METHODS.text;
        } else if (Array.isArray(target)) {
            methods = METHODS.list;
        } else if (target instanceof Map) {
            methods = METHODS.dict;
        }
        if (!Object.hasOwn(methods, method)) {
            fail(`${kind(target)} doesn't have .${method}()`);
        }
        checkInputs(`.${method}()`, ...methods[method].inputs, args.length);
        return yield* runBuiltIn(methods[method], [target, ...args]);
    }

    function* evaluate(node, scope) {
        tick();
        switch (node.type) {
            case "value":
                return node.value;
            case "name":
                return lookUp(node.name, scope);
            case "format": {
                let text = "";
                for (const part of node.parts) {
                    text += typeof part === "string" ? part : formatValue(yield* evaluate(part.value, scope), part);
                    roomForText(text.length);
                }
                return made(text);
            }
            case "list": {
                const list = [];
                for (const item of node.items) {
                    list.push(yield* evaluate(item, scope));
                }
                return made(list);
            }
            case "dict": {
                const dict = new Map();
                for (const [key, value] of node.pairs) {
                    dict.set(toKey(yield* evaluate(key, scope)), yield* evaluate(value, scope));
                }
                return made(dict);
            }
            case "negate":
                return -numberIn(yield* evaluate(node.value, scope));
            case "not":
                return !truthy(yield* evaluate(node.value, scope));
            case "and": {
                const left = yield* evaluate(node.left, scope);
                return truthy(left) ? yield* evaluate(node.right, scope) : left;
            }
            case "or": {
                const left = yield* evaluate(node.left, scope);
                return truthy(left) ? left : yield* evaluate(node.right, scope);
            }
            case "choose":
                return yield* evaluate(truthy(yield* evaluate(node.condition, scope)) ? node.yes : node.no, scope);
            case "compare": {
                let left = yield* evaluate(node.first, scope);
                for (const { op, value } of node.rest) {
                    const right = yield* evaluate(value, scope);
                    if (!matches(op, left, right)) {
                        return false;
                    }
                    left = right;
                }
                return true;
            }
            case "binary":
                return calculate(node.op, yield* evaluate(node.left, scope), yield* evaluate(node.right, scope));
            case "index":
                return getItem(yield* evaluate(node.target, scope), yield* evaluate(node.key, scope));
            case "slice": {
                const holder = yield* evaluate(node.target, scope);
                const start = node.start ? yield* evaluate(node.start, scope) : null;
                const end = node.end ? yield* evaluate(node.end, scope) : null;
                if (typeof holder !== "string" && !Array.isArray(holder)) {
                    fail(`you can't use [ ] on ${kind(holder)}`);
                }
                return made(holder.slice(start === null ? 0 : wholeIn(start), end === null ? undefined : wholeIn(end)));
            }
            case "call":
                return yield* evaluateCall(node, scope);
            default:
                return fail(`.${node.name} needs ( ) after it`);
        }
    }

    function* assign(target, value, scope) {
        if (target.type === "name") {
            scope.vars.set(target.name, value);
        } else if (target.type === "index") {
            setItem(yield* evaluate(target.target, scope), yield* evaluate(target.key, scope), value);
        } else {
            const items = itemsOf(value);
            if (items.length !== target.items.length) {
                fail(`that gives ${items.length} values for ${target.items.length} names`);
            }
            for (const [index, item] of target.items.entries()) {
                yield* assign(item, items[index], scope);
            }
        }
    }

    function* runChange({ target, op, value }, scope) {
        if (target.type === "name") {
            const before = lookUp(target.name, scope);
            scope.vars.set(target.name, calculate(op, before, yield* evaluate(value, scope)));
            return;
        }
        const holder = yield* evaluate(target.target, scope);
        const key = yield* evaluate(target.key, scope);
        setItem(holder, key, calculate(op, getItem(holder, key), yield* evaluate(value, scope)));
    }

    function* runStatement(node, scope) {
        tick();
        state.line = node.line;
        switch (node.type) {
            case "expression":
                yield* evaluate(node.value, scope);
                return null;
            case "assign": {
                const value = yield* evaluate(node.value, scope);
                for (const target of node.targets) {
                    yield* assign(target, value, scope);
                }
                return null;
            }
            case "change":
                yield* runChange(node, scope);
                return null;
            case "del": {
                const holder = yield* evaluate(node.target.target, scope);
                const key = yield* evaluate(node.target.key, scope);
                getItem(holder, key);
                if (holder instanceof Map) {
                    holder.delete(key);
                } else {
                    listIn(holder).splice(placeOf(holder, key), 1);
                }
                return null;
            }
            case "if":
                return yield* runBody(truthy(yield* evaluate(node.condition, scope)) ? node.yes : node.no, scope);
            case "while":
                while (truthy(yield* evaluate(node.condition, scope))) {
                    const signal = yield* runBody(node.body, scope);
                    if (signal?.type === "break") break;
                    if (signal?.type === "return") return signal;
                }
                return null;
            case "for": {
                const list = itemsOf(yield* evaluate(node.list, scope));
                for (let index = 0; index < list.length; index++) {
                    yield* assign(node.target, list[index], scope);
                    const signal = yield* runBody(node.body, scope);
                    if (signal?.type === "break") break;
                    if (signal?.type === "return") return signal;
                }
                return null;
            }
            case "def": {
                const defaults = [];
                for (const param of node.params) {
                    defaults.push(param.value ? yield* evaluate(param.value, scope) : null);
                }
                scope.vars.set(node.name, new ScriptFunction(node, defaults, scope));
                return null;
            }
            case "try":
                try {
                    return yield* runBody(node.body, scope);
                } catch (error) {
                    if (!(error instanceof ScriptError)) {
                        throw error;
                    }
                    if (node.name) {
                        scope.vars.set(node.name, error.message);
                    }
                }
                return yield* runBody(node.rescue, scope);
            case "return":
                return { type: "return", value: node.value ? yield* evaluate(node.value, scope) : null };
            case "break":
            case "continue":
                return { type: node.type };
            default:
                return null;
        }
    }

    function* runBody(body, scope) {
        for (const node of body) {
            const signal = yield* runStatement(node, scope);
            if (signal) {
                return signal;
            }
        }
        return null;
    }

    function* runProgram(program, block) {
        yield* runBody(program.setup, globals);
        yield* runBody(block.body, { vars: new Map(), parent: globals });
    }

    return { state, runProgram };
}

async function runBlock(program, block, { functions = {}, values = {}, finish = () => {} } = {}) {
    const { state, runProgram } = createRun({ ...FUNCTIONS, ...functions }, values);
    const steps = runProgram(program, block);
    try {
        let next = steps.next();
        while (!next.done) {
            let value;
            let problem = null;
            try {
                value = await next.value;
            } catch (error) {
                problem = error;
            }
            next = problem ? steps.throw(problem) : steps.next(value);
        }
        finish();
    } catch (error) {
        if (error instanceof RangeError) {
            throw new LimitError("it goes too many levels deep");
        }
        if (error instanceof ScriptError) {
            error.line = state.line;
        }
        throw error;
    }
    return state.steps;
}

module.exports = { parse, runBlock, cleanSource, describeError, Thing, ScriptError, LimitError, MAX_SCRIPT, SHORTEST_EVERY, LONGEST_EVERY };
