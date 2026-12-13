const { reply } = require("./utils.js");

const MAX_PROGRAM = 600;
const MAX_STEPS = 200000;
const MAX_MS = 2000;
const MAX_DEPTH = 300;
const MAX_BITS = 100000;
const LIMIT = 1n << BigInt(MAX_BITS);
const BUILTINS = new Set(["abs", "min", "max", "gcd", "ack"]);

class FuncError extends Error {}

const fail = message => {
    throw new FuncError(message);
};

const TOKEN = /\s*(?:(\d+)|([a-z_][a-z0-9_]*)|(==|!=|<=|>=|&&|\|\||[-+*\/%^<>!?:(),]))/iy;

function tokenize(source) {
    const tokens = [];
    const end = source.trimEnd().length;
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < end) {
        const start = TOKEN.lastIndex;
        const match = TOKEN.exec(source);
        if (!match) {
            fail(`I did not understand "${source.slice(start).trim().charAt(0)}" in ${source.trim().slice(0, 40)}`);
        }
        if (match[1] !== undefined) {
            tokens.push({ type: "num", value: BigInt(match[1]) });
        } else if (match[2] !== undefined) {
            tokens.push({ type: "name", value: match[2].toLowerCase() });
        } else {
            tokens.push({ type: "op", value: match[3] });
        }
    }
    return tokens;
}

function parseExpression(source) {
    const tokens = tokenize(source);
    let position = 0;

    const peek = () => tokens[position];
    const isOp = value => peek()?.type === "op" && peek().value === value;
    const take = value => {
        if (isOp(value)) {
            position++;
            return true;
        }
        return false;
    };
    const expect = value => {
        if (!take(value)) {
            fail(`Expected "${value}" in ${source.trim().slice(0, 40)}`);
        }
    };

    const binary = (next, operators) => () => {
        let left = next();
        while (peek()?.type === "op" && operators.includes(peek().value)) {
            const op = tokens[position++].value;
            left = { type: "binary", op, left, right: next() };
        }
        return left;
    };

    const parseTernary = () => {
        const condition = parseOr();
        if (take("?")) {
            const yes = parseTernary();
            expect(":");
            return { type: "if", condition, yes, no: parseTernary() };
        }
        return condition;
    };

    const parseUnary = () => {
        if (take("-")) {
            return { type: "negate", value: parseUnary() };
        }
        if (take("!")) {
            return { type: "not", value: parseUnary() };
        }
        return parsePower();
    };

    const parsePower = () => {
        const base = parsePrimary();
        if (take("^")) {
            return { type: "binary", op: "^", left: base, right: parseUnary() };
        }
        return base;
    };

    const parsePrimary = () => {
        const token = tokens[position++];
        if (!token) {
            fail(`That ended too early: ${source.trim().slice(0, 40)}`);
        }
        if (token.type === "num") {
            return { type: "num", value: token.value };
        }
        if (token.type === "name") {
            if (take("(")) {
                const args = [];
                if (!take(")")) {
                    do {
                        args.push(parseTernary());
                    } while (take(","));
                    expect(")");
                }
                return { type: "call", name: token.value, args };
            }
            return { type: "name", name: token.value };
        }
        if (token.value === "(") {
            const inner = parseTernary();
            expect(")");
            return inner;
        }
        fail(`Unexpected "${token.value}" in ${source.trim().slice(0, 40)}`);
    };

    const parseMul = binary(parseUnary, ["*", "/", "%"]);
    const parseAdd = binary(parseMul, ["+", "-"]);
    const parseRelation = binary(parseAdd, ["<", "<=", ">", ">="]);
    const parseEquality = binary(parseRelation, ["==", "!="]);
    const parseAnd = binary(parseEquality, ["&&"]);
    const parseOr = binary(parseAnd, ["||"]);

    const tree = parseTernary();
    if (position < tokens.length) {
        fail(`Unexpected "${tokens[position].value}" in ${source.trim().slice(0, 40)}`);
    }
    return tree;
}

const isName = text => /^[a-z_][a-z0-9_]*$/i.test(text);

function parseProgram(source) {
    const functions = new Map();
    let main = null;
    for (const part of source.split(/[;\n]+/).map(piece => piece.trim()).filter(Boolean)) {
        const defined = part.match(/^([a-z_][a-z0-9_]*)\s*(?:\(([^()]*)\))?\s*=(?!=)\s*(.+)$/i);
        if (!defined) {
            if (main !== null) {
                fail("Only put one expression at the end. Everything before it should be a definition like f(n) = n + 1");
            }
            main = part;
            continue;
        }
        const name = defined[1].toLowerCase();
        const params = defined[2] === undefined || defined[2].trim() === "" ? [] : defined[2].split(",").map(piece => piece.trim().toLowerCase());
        if (BUILTINS.has(name)) {
            fail(`${name} is already built in, pick another name`);
        }
        if (functions.has(name)) {
            fail(`${name} is defined twice`);
        }
        for (const param of params) {
            if (!isName(param)) {
                fail(`"${param}" is not a good name for an input`);
            }
        }
        if (new Set(params).size !== params.length) {
            fail(`${name} uses the same input name twice`);
        }
        functions.set(name, { params, body: parseExpression(defined[3]) });
    }
    if (main === null) {
        fail("Add the thing to work out at the end, like f(5)");
    }
    return { functions, main: parseExpression(main) };
}

function bounded(value) {
    if (value >= LIMIT || value <= -LIMIT) {
        fail("That number gets too big to work out here");
    }
    return value;
}

function power(base, exponent) {
    if (exponent < 0n) {
        fail("Powers have to be 0 or more, only whole numbers work here");
    }
    if (base === 0n || base === 1n) {
        return exponent === 0n ? 1n : base;
    }
    if (base === -1n) {
        return exponent % 2n === 0n ? 1n : -1n;
    }
    const size = (base < 0n ? -base : base).toString(2).length;
    if (exponent > BigInt(MAX_BITS) || BigInt(size - 1) * exponent > BigInt(MAX_BITS)) {
        fail("That number gets too big to work out here");
    }
    return bounded(base ** exponent);
}

function ackermann(m, n) {
    if (m < 0n || n < 0n) {
        fail("ack only takes whole numbers from 0 up");
    }
    if (m === 0n) return bounded(n + 1n);
    if (m === 1n) return bounded(n + 2n);
    if (m === 2n) return bounded(2n * n + 3n);
    if (m === 3n) {
        if (n + 3n > BigInt(MAX_BITS)) {
            fail("That number gets too big to work out here");
        }
        return bounded((1n << (n + 3n)) - 3n);
    }
    if (m === 4n) {
        if (n === 0n) return 13n;
        if (n === 1n) return 65533n;
        if (n === 2n) return bounded((1n << 65536n) - 3n);
    }
    fail("That number gets too big to work out here");
}

function gcd(first, second) {
    let a = first < 0n ? -first : first;
    let b = second < 0n ? -second : second;
    while (b) {
        [a, b] = [b, a % b];
    }
    return a;
}

function evaluate(source) {
    const text = String(source || "").trim();
    if (!text) {
        return [null, null, "Nothing to work out"];
    }
    if (text.length > MAX_PROGRAM) {
        return [null, null, `That is too long, keep it under ${MAX_PROGRAM} characters`];
    }
    try {
        const { functions, main } = parseProgram(text);
        const state = { steps: 0, calls: 0, depth: 0, started: Date.now() };

        const call = (name, args) => {
            if (BUILTINS.has(name)) {
                if (name === "abs" && args.length === 1) {
                    return args[0] < 0n ? -args[0] : args[0];
                }
                if ((name === "min" || name === "max") && args.length >= 1) {
                    return args.reduce((best, value) => ((name === "min" ? value < best : value > best) ? value : best));
                }
                if (name === "gcd" && args.length === 2) {
                    return gcd(args[0], args[1]);
                }
                if (name === "ack" && args.length === 2) {
                    return ackermann(args[0], args[1]);
                }
                fail(`${name} got the wrong number of inputs`);
            }
            const found = functions.get(name);
            if (!found) {
                fail(`I don't know a function called ${name}`);
            }
            if (found.params.length !== args.length) {
                fail(`${name} needs ${found.params.length} input${found.params.length === 1 ? "" : "s"}, but got ${args.length}`);
            }
            state.calls++;
            if (++state.depth > MAX_DEPTH) {
                fail("That goes too many levels deep to work out here");
            }
            const scope = new Map(found.params.map((param, index) => [param, args[index]]));
            const result = run(found.body, scope);
            state.depth--;
            return result;
        };

        const run = (node, scope) => {
            if (++state.steps > MAX_STEPS) {
                fail("That takes too many steps to work out here");
            }
            if (state.steps % 128 === 0 && Date.now() - state.started > MAX_MS) {
                fail("That takes too long to work out here");
            }
            switch (node.type) {
                case "num":
                    return node.value;
                case "name":
                    if (scope.has(node.name)) {
                        return scope.get(node.name);
                    }
                    if (functions.get(node.name)?.params.length === 0) {
                        return call(node.name, []);
                    }
                    return fail(`I don't know what ${node.name} is`);
                case "negate":
                    return -run(node.value, scope);
                case "not":
                    return run(node.value, scope) === 0n ? 1n : 0n;
                case "if":
                    return run(node.condition, scope) !== 0n ? run(node.yes, scope) : run(node.no, scope);
                case "call":
                    return call(node.name, node.args.map(arg => run(arg, scope)));
                case "binary": {
                    if (node.op === "&&") {
                        return run(node.left, scope) !== 0n && run(node.right, scope) !== 0n ? 1n : 0n;
                    }
                    if (node.op === "||") {
                        return run(node.left, scope) !== 0n || run(node.right, scope) !== 0n ? 1n : 0n;
                    }
                    const left = run(node.left, scope);
                    const right = run(node.right, scope);
                    switch (node.op) {
                        case "+":
                            return bounded(left + right);
                        case "-":
                            return bounded(left - right);
                        case "*":
                            return bounded(left * right);
                        case "/":
                            return right === 0n ? fail("You can't divide by zero") : left / right;
                        case "%":
                            return right === 0n ? fail("You can't divide by zero") : left % right;
                        case "^":
                            return power(left, right);
                        case "==":
                            return left === right ? 1n : 0n;
                        case "!=":
                            return left !== right ? 1n : 0n;
                        case "<":
                            return left < right ? 1n : 0n;
                        case "<=":
                            return left <= right ? 1n : 0n;
                        case ">":
                            return left > right ? 1n : 0n;
                        default:
                            return left >= right ? 1n : 0n;
                    }
                }
                default:
                    return fail("I could not work that out");
            }
        };

        const value = run(main, new Map());
        return [value, state.calls, null];
    } catch (error) {
        if (error instanceof FuncError) {
            return [null, null, error.message];
        }
        if (error instanceof RangeError) {
            return [null, null, "That goes too deep or gets too big to work out here"];
        }
        throw error;
    }
}

function show(value) {
    const text = value.toString();
    const digits = text.replace("-", "");
    if (digits.length <= 200) {
        return text;
    }
    return `${text.slice(0, 20)}...${text.slice(-10)} (${digits.length} digits)`;
}

const USAGE = [
    "Usage: !func <definitions>; <what to work out>",
    "Example: !func f(n) = n < 2 ? n : f(n - 1) + f(n - 2); f(20)",
    "Whole numbers only. / drops the remainder, % is the remainder, ^ is a power and cond ? a : b is an if. Built in: abs, min, max, gcd and ack(m, n), the Ackermann function."
].join("\n");

async function handleCommand(sock, msg, { text }) {
    const [name] = text.trim().split(/\s+/);
    if (name.toLowerCase() !== "!func") {
        return false;
    }
    const program = text.trim().slice(name.length).trim();
    if (!program) {
        await reply(sock, msg, USAGE);
        return true;
    }
    const [value, calls, error] = evaluate(program);
    if (error) {
        await reply(sock, msg, `Error: ${error}`);
        return true;
    }
    await reply(sock, msg, calls ? `Result: ${show(value)}\n(${calls.toLocaleString("en-US")} function calls)` : `Result: ${show(value)}`);
    return true;
}

module.exports = { evaluate, handleCommand, show };
