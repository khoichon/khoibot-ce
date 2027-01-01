const test = require("node:test");
const assert = require("node:assert");
const { parse, runBlock, describeError, ScriptError, LimitError } = require("../script.js");
const moderation = require("../moderation.js");

const indent = body => body.split("\n").map(line => `    ${line}`).join("\n");

async function run(body, { above = "", values = {}, functions = {} } = {}) {
    const program = parse(`${above}\ncmd t:\n${indent(body)}`);
    const said = [];
    const reply = { inputs: [1, 1], run: (tools, value) => { said.push(tools.show(value)); } };
    await runBlock(program, program.blocks[0], { values, functions: { reply, ...functions } });
    return said;
}

async function value(expression, options) {
    return (await run(`reply(${expression})`, options))[0];
}

async function check(pairs) {
    for (const [expression, expected] of pairs) {
        assert.equal(await value(expression), expected, expression);
    }
}

const stopsWith = (body, kind, pattern) => assert.rejects(run(body), error => {
    assert.ok(error instanceof kind, `${error.constructor.name}: ${error.message}`);
    assert.match(error.message, pattern);
    return true;
});

const badParse = (source, pattern) => assert.throws(() => parse(source), error => {
    assert.ok(error instanceof ScriptError, error.stack);
    assert.match(describeError(error), pattern);
    return true;
});

test("parses several blocks with shared functions above them", () => {
    const program = parse("bonus = 2\ndef twice(x):\n    return x * bonus\n\non \"Good  Morning\":\n    reply(\"hi\")\n\ncmd 8ball:\n    reply(twice(4))\n");
    assert.deepEqual(program.blocks.map(block => [block.type, block.name || block.keyword]), [["on", "good morning"], ["cmd", "8ball"]]);
    assert.equal(program.setup.length, 2);
});

test("keywords can have anywhere or contains after them", () => {
    const program = parse("on \"a\":\n    pass\non \"b\" anywhere:\n    pass\non \"good night\" contains: pass");
    assert.deepEqual(program.blocks.map(block => [block.keyword, block.flag]), [["a", undefined], ["b", "anywhere"], ["good night", "contains"]]);
    for (const line of ["on \"a\" nearby:", "on \"a\" anywhere contains:", "on_event \"a\" contains:"]) {
        badParse(`${line}\n    pass`, /^Line 1: /);
    }
});

test("phone keyboards and code fences are fine", async () => {
    const program = parse("```\ncmd t:\n\treply(“it’s” + ‘ ok’)\n```");
    assert.equal(program.blocks[0].name, "t");
    assert.deepEqual(await run("reply(“it’s” + ‘ ok’)  # note"), ["it’s ok"]);
});

test("any indent works as long as it lines up", async () => {
    for (const space of [" ", "  ", "   ", "    ", "\t"]) {
        const source = "def odd(x):\n>return x % 2 == 1\n\ncmd t:\n>for n in range(4):\n>>if odd(n):\n>>>reply(n)\n>>else:\n>>>pass\n>reply(\"done\")";
        const program = parse(source.replaceAll(">", space));
        const said = [];
        const reply = { inputs: [1, 1], run: (tools, value) => { said.push(tools.show(value)); } };
        await runBlock(program, program.blocks[0], { functions: { reply } });
        assert.deepEqual(said, ["1", "3", "done"], JSON.stringify(space));
    }
    assert.equal(parse("cmd a:\n  reply(1)\n\ncmd b:\n    reply(2)").blocks.length, 2);
    badParse("cmd a:\n  reply(1)\n   reply(2)", /^Line 3: there are extra spaces/);
});

test("text can go over several lines", async () => {
    const lines = "*first* line\nsecond _line_\n\n    third  line";
    const ruban = parse(`cmd rubancore:\n reply("${lines}")`);
    const said = [];
    const reply = { inputs: [1, 1], run: (tools, value) => { said.push(tools.show(value)); } };
    await runBlock(ruban, ruban.blocks[0], { functions: { reply } });
    assert.deepEqual(said, [lines]);
    for (const [open, close] of [["\"", "\""], ["'", "'"], ["\"\"\"", "\"\"\""], ["'''", "'''"], ["“", "”"], ["f\"", "\""]]) {
        const program = parse(`cmd a:\n  if True:\n    x = ${open}${lines}${close}\n    reply(x)\n  reply("end")\n\ncmd b:\n  reply(2)`);
        said.length = 0;
        await runBlock(program, program.blocks[0], { functions: { reply } });
        assert.deepEqual(said, [lines, "end"], open);
        assert.equal(program.blocks.length, 2);
    }
});

test("line numbers stay right around long text", async () => {
    badParse("cmd a:\n  reply(\"one\ntwo\nthree\")\n  x = (1", /^Line 5: /);
    badParse("cmd a:\n  x = 1\n  reply(\"one\ntwo", /^Line 3: some text is missing its closing quote$/);
    badParse("cmd a:\n  reply(\"\"\"one\ntwo\")", /^Line 2: some text is missing its closing quote$/);
    badParse("cmd a:\n  reply(\"one)\n  reply(\"two\")", /^Line 3: .*Check the quotes on line 2 too$/);
    await assert.rejects(run("reply(\"one\ntwo\")\nx = 1 / 0"), error => error.line === 5);
});

test("broken scripts say which line", () => {
    badParse("cmd a:\nreply(1)", /^Line 2: the lines under a : need some spaces/);
    badParse("cmd a\n    reply(1)", /^Line 1: that line needs a : at the end/);
    badParse("cmd a:\n    reply(\"hi)", /^Line 2: some text is missing its closing quote/);
    badParse("cmd a:\n    x = (1 + 2", /there's a \) missing/);
    badParse("cmd a:\n    import os", /^Line 2: import doesn't work here/);
    badParse("cmd a:\n    if 1:\n            x = 1\n        y = 2", /^Line 4: the spaces at the start/);
    badParse("cmd a:\n    break", /only works inside a loop/);
    badParse("cmd a:\n    f(x) = 2", /can't put a value in that/);
    badParse("cmd a:\n    reply(f\"{\")", /f text/);
    badParse("reply(1)\ncmd a:\n    pass", /^Line 1: that has to go inside/);
    badParse("x = 1", /there's no cmd name/);
    badParse("cmd a:\n    x = 5 $ 3", /I don't understand \$/);
    badParse("cmd a:\n    try:\n        pass\n    x = 1", /try needs an except/);
});

test("the parser has its own caps", () => {
    badParse(`cmd a:\n    x = "${"a".repeat(4100)}"`, /too long/);
    badParse(`cmd a:\n    x = ${"(".repeat(500)}1${")".repeat(500)}`, /too many things inside each other/);
    badParse(`cmd a:\n    x = ${"-".repeat(3000)}1`, /too many things inside each other/);
    badParse(`cmd a:\n    x = ${"not ".repeat(900)}1`, /too many things inside each other/);
    badParse(Array.from({ length: 11 }, (_, index) => `cmd a${index}:\n    pass`).join("\n"), /too many blocks/);
});

test("maths and comparisons work like python", () => check([
    ["2 + 3 * 4", "14"], ["(2 + 3) * 4", "20"], ["7 // 2", "3"], ["-7 // 2", "-4"], ["-7 % 3", "2"], ["2 ** 3 ** 2", "512"], ["-2 ** 2", "-4"], ["10 / 4", "2.5"],
    ["1 < 2 < 3", "True"], ["1 < 3 < 2", "False"], ["1 == True", "True"], ["'a' < 'b'", "True"], ["not 1 == 2", "True"],
    ["'a' in 'cat'", "True"], ["2 not in [1, 2]", "False"], ["None is None", "True"], ["1 is not None", "True"],
    ["0 or 'x'", "x"], ["'' and 1", ""], ["'yes' if 2 > 1 else 'no'", "yes"], ["[1, [2, 'a']] == [1, [2, 'a']]", "True"], ["{'a': 1} == {'a': 1}", "True"]
]));

test("text, lists and dicts", () => check([
    ["'ab' * 3", "ababab"], ["'hello'[1:3]", "el"], ["'hello'[-1]", "o"], ["[1, 2, 3][1:]", "[2, 3]"], ["[1] + [2]", "[1, 2]"], ["{'a': 1, 2: None}", "{'a': 1, 2: None}"],
    ["'A b'.lower().split()", "['a', 'b']"], ["', '.join(['a', 'b'])", "a, b"], ["' x '.strip()", "x"], ["'hi'.upper()", "HI"], ["'a-b'.replace('-', '+')", "a+b"],
    ["{'a': 1}.get('b', 5)", "5"], ["'abc'.find('c')", "2"], ["'12'.isdigit()", "True"]
]));

test("f text", async () => {
    assert.deepEqual(await run("name = 'Max'\nd = {'a': 2}\nreply(f\"hi {name}, {d['a'] + 1} {{ok}} {1/3:.2f} {12345:,}\")"), ["hi Max, 3 {ok} 0.33 12,345"]);
});

test("functions, loops and unpacking", async () => {
    assert.deepEqual(await run("def fact(n):\n    if n < 2:\n        return 1\n    return n * fact(n - 1)\nreply(fact(10))"), ["3628800"]);
    assert.deepEqual(await run("def add(a, b=2):\n    return a + b\nreply(add(1))\nreply(add(1, 5))"), ["3", "6"]);
    assert.deepEqual(await run("total = 0\nfor i in range(10):\n    if i == 2: continue\n    elif i == 5:\n        break\n    else:\n        total += i\nreply(total)"), ["8"]);
    assert.deepEqual(await run("n = 3\nwhile n:\n    n -= 1\nreply(n)"), ["0"]);
    assert.deepEqual(await run("for k, v in {'a': 1, 'b': 2}.items():\n    reply(f'{k}{v}')"), ["a1", "b2"]);
    assert.deepEqual(await run("a, b = 1, 2\na, b = b, a\nd = {'x': [1]}\nd['x'][0] += 4\ndel d['x'][0]\nreply([a, b, d])"), ["[2, 1, {'x': []}]"]);
    assert.deepEqual(await run("reply(1)\nreturn\nreply(2)"), ["1"]);
    assert.deepEqual(await run("reply(double(4))", { above: "def double(x):\n    return x * 2" }), ["8"]);
});

test("try and except", async () => {
    assert.deepEqual(await run("try:\n    x = 1 / 0\nexcept ZeroDivisionError as e:\n    reply(e)"), ["you can't divide by zero"]);
    assert.deepEqual(await run("try:\n    to_number('abc')\nexcept:\n    reply('nope')\nreply('after')"), ["nope", "after"]);
});

test("errors are friendly and know their line", async () => {
    await assert.rejects(run("x = 1\nreply('a' + x)"), error => describeError(error) === "Line 4: you can't add text and a number, use str() or an f text");
    await stopsWith("reply(nope)", ScriptError, /I don't know what nope is/);
    await stopsWith("upper()", ScriptError, /upper needs 1 input, but got 0/);
    await stopsWith("'a'.upper(1)", ScriptError, /needs 0 inputs, but got 1/);
    await stopsWith("[1][5]", ScriptError, /nothing at 5/);
    await stopsWith("reply(10.0 ** 400)", ScriptError, /too big/);
});

test("nothing from javascript leaks in", async () => {
    for (const name of ["process", "require", "constructor", "globalThis", "__proto__", "eval", "toString", "hasOwnProperty"]) {
        await stopsWith(`reply(${name})`, ScriptError, /I don't know what/);
        await stopsWith(`reply('a'.${name}())`, ScriptError, /text doesn't have/);
        await stopsWith(`reply([].${name}())`, ScriptError, /a list doesn't have/);
        await stopsWith(`reply({}.${name}())`, ScriptError, /a dict doesn't have/);
        await stopsWith(`reply(upper.${name}())`, ScriptError, /a function doesn't have/);
    }
    assert.deepEqual(await run("d = {'__proto__': 5}\nreply(d['__proto__'])\nreply({}.get('polluted'))"), ["5", "None"]);
});

test("caps stop a script and try can't catch them", async () => {
    await stopsWith("while True:\n    pass", LimitError, /too many steps/);
    await stopsWith("while True:\n    try:\n        while True: pass\n    except:\n        pass", LimitError, /too many steps/);
    await stopsWith("def f(n):\n    return f(n + 1)\nf(0)", LimitError, /levels deep/);
    await stopsWith("s = 'ab'\nwhile True:\n    s += s", LimitError, /text gets too long/);
    await stopsWith("repeat('ab', 1000000000)", LimitError, /text gets too long/);
    await stopsWith("'a' * 10000000000", LimitError, /text gets too long/);
    await stopsWith("replace('a' * 4000, 'a', 'b' * 4000)", LimitError, /text gets too long/);
    await stopsWith("join(repeat(['a' * 4000], 2000))", LimitError, /text gets too long/);
    await stopsWith("pad('a', 1000000000)", LimitError, /text gets too long/);
    await stopsWith("range(1000000000)", LimitError, /too big/);
    await stopsWith("a = []\nwhile True:\n    a.append(1)", LimitError, /too big/);
    await stopsWith("a = [1]\na.append(a)\nstr(a)", LimitError, /lists inside it/);
    await stopsWith("a = [1]\na.append(a)\nflatten(a)", LimitError, /lists inside it/);
    await stopsWith("a = [1]\nfor i in range(39):\n    a = [a, a]\nb = [1]\nfor i in range(39):\n    b = [b, b]\na == b", LimitError, /too many steps/);
});

test("built ins can wait for something", async () => {
    const slow = { inputs: [1, 1], run: async (tools, text) => `${text}!` };
    const broken = { inputs: [0, 0], run: async tools => tools.fail("no luck") };
    assert.deepEqual(await run("reply(slow('a'))\ntry:\n    broken()\nexcept as e:\n    reply(e)", { functions: { slow, broken } }), ["a!", "no luck"]);
});

test("text functions", () => check([
    ["upper('aB')", "AB"], ["lower('aB')", "ab"], ["title(\"it's a dog\")", "It's A Dog"], ["strip('  a ')", "a"], ["split('a,b', ',')", "['a', 'b']"], ["split(' a  b ')", "['a', 'b']"],
    ["join([1, 'b'], '-')", "1-b"], ["replace('aXbX', 'X', 'y')", "ayby"], ["startswith('abc', 'ab')", "True"], ["endswith('abc', 'ab')", "False"],
    ["contains('abc', 'b')", "True"], ["contains([1, 2], 3)", "False"], ["reverse('abc')", "cba"], ["reverse([1, 2])", "[2, 1]"], ["repeat('ab', 2)", "abab"], ["repeat('ab', -1)", ""],
    ["pad('ab', 4) + '|'", "ab  |"], ["truncate('hello world', 8)", "hello..."], ["truncate('hi', 8)", "hi"], ["count('banana', 'an')", "2"], ["count([1, 1, 2], 1)", "2"],
    ["words(\"hey, it's me!\")", "['hey', 'it's', 'me']"], ["slug('Héllo, Big  World!')", "hello-big-world"],
    ["censor('Darn it, darnit', ['darn'])", "**** it, darnit"], ["censor('a.b axb', 'a.b')", "*** axb"], ["censor('abc', [])", "abc"],
    ["mock('hello there')", "hElLo ThErE"], ["uwu('really love no')", "weawwy wuv nyo"]
]));

test("maths functions", () => check([
    ["abs(-3)", "3"], ["round(2.456, 2)", "2.46"], ["round(1.005, 2)", "1.01"], ["round(-2.5)", "-3"], ["round(7)", "7"], ["floor(2.9)", "2"], ["ceil(2.1)", "3"],
    ["min(3, 1, 2)", "1"], ["max([3, 1, 2])", "3"], ["sum([1, 2, 3])", "6"], ["sum(1, 2)", "3"], ["avg([1, 2])", "1.5"], ["clamp(15, 0, 10)", "10"], ["clamp(-1, 0, 10)", "0"],
    ["pow(2, 10)", "1024"], ["sqrt(16)", "4"], ["percent(1, 3)", "33.33"], ["format_num(950)", "950"], ["format_num(1234)", "1.2k"], ["format_num(999999)", "1m"], ["format_num(-2500000)", "-2.5m"],
    ["roman(1994)", "MCMXCIV"], ["ordinal(1)", "1st"], ["ordinal(2)", "2nd"], ["ordinal(3)", "3rd"], ["ordinal(11)", "11th"], ["ordinal(112)", "112th"], ["ordinal(21)", "21st"],
    ["is_number('1,200.5')", "True"], ["is_number('abc')", "False"], ["is_number('')", "False"], ["to_number('1,200')", "1200"], ["to_number('x', 7)", "7"], ["int('12') + int(3.9)", "15"]
]));

test("maths functions say what is wrong", async () => {
    await stopsWith("sqrt(-1)", ScriptError, /from 0 up/);
    await stopsWith("percent(1, 0)", ScriptError, /percent of 0/);
    await stopsWith("roman(0)", ScriptError, /1 to 3999/);
    await stopsWith("avg([])", ScriptError, /at least one/);
    await stopsWith("max([])", ScriptError, /at least one/);
    await stopsWith("to_number('x')", ScriptError, /isn't a number/);
    await stopsWith("randint(5, 1)", ScriptError, /smaller number first/);
    await stopsWith("choice([])", ScriptError, /nothing to choose/);
});

test("random functions follow the dice", async t => {
    const roll = number => t.mock.method(Math, "random", () => number);
    roll(0);
    await check([["random()", "0"], ["randint(1, 6)", "1"], ["choice(['a', 'b'])", "a"], ["chance(1)", "True"], ["chance(0)", "False"], ["weighted({'a': 0, 'b': 1})", "b"]]);
    roll(0.999);
    await check([["randint(1, 6)", "6"], ["choice(['a', 'b'])", "b"], ["chance(50)", "False"], ["chance(100)", "True"], ["weighted([['a', 9], ['b', 1]])", "b"], ["weighted({'a': 1, 'b': 0})", "a"]]);
});

test("list and dict functions", () => check([
    ["len('abc') + len([1]) + len({'a': 1})", "5"], ["sort([3, 1, 2])", "[1, 2, 3]"], ["sort([{'n': 2}, {'n': 1}], 'n')", "[{'n': 1}, {'n': 2}]"], ["sort(['bb', 'a'], len)", "['a', 'bb']"],
    ["sort([[1, 5], [2, 3]], 1)", "[[2, 3], [1, 5]]"], ["unique([1, 2, 1, [3], [3]])", "[1, 2, [3]]"], ["sort(shuffle([2, 1, 3]))", "[1, 2, 3]"], ["len(sample([1, 2, 3], 2))", "2"],
    ["range(3)", "[0, 1, 2]"], ["range(5, 0, -2)", "[5, 3, 1]"], ["zip([1, 2], ['a', 'b', 'c'])", "[[1, 'a'], [2, 'b']]"], ["enumerate(['a', 'b'], 1)", "[[1, 'a'], [2, 'b']]"],
    ["keys({'a': 1})", "['a']"], ["values({'a': 1})", "[1]"], ["items({'a': 1})", "[['a', 1]]"], ["map([1, 2], str)", "['1', '2']"], ["any([0, 1])", "True"], ["all([0, 1])", "False"], ["all([])", "True"],
    ["chunk([1, 2, 3], 2)", "[[1, 2], [3]]"], ["flatten([1, [2, [3]]])", "[1, 2, 3]"]
]));

test("functions can be handed to functions", async () => {
    const above = "def big(x):\n    return x > 1";
    assert.equal(await value("filter([1, 2, 3], big)", { above }), "[2, 3]");
    assert.equal(await value("find([1, 2, 3], big)", { above }), "2");
    assert.equal(await value("find([1], big)", { above }), "None");
    assert.equal(await value("any([1], big)", { above }), "False");
    assert.equal(await value("all([2, 3], big)", { above }), "True");
    assert.equal(await value("map([1, 2], big)", { above }), "[False, True]");
});

test("append, remove and pop change the list, sort and shuffle don't", async () => {
    assert.deepEqual(await run("a = [3, 1]\nappend(a, 2)\nremove(a, 3)\nreply(pop(a))\nreply(a)\nb = [2, 1]\nsort(b)\nreply(b)\nb.sort()\nreply(b)\nd = {'x': 1}\nreply(pop(d, 'x'))\nreply(d)"), ["2", "[1]", "[2, 1]", "[1, 2]", "1", "{}"]);
    await stopsWith("remove([1], 2)", ScriptError, /isn't in the list/);
    await stopsWith("pop([])", ScriptError, /already empty/);
});

test("normalize undoes the usual tricks", () => check([
    ["normalize('$up3r c00l')", "super cool"], ["normalize('h e l l o there')", "hello there"], ["normalize('h.e.l.l.o')", "hello"], ["normalize('heyyyyyy')", "hey"],
    ["normalize('b@n@n@')", "banana"], ["normalize('i have 15 cats')", "i have 15 cats"], ["normalize('good book')", "good book"], ["normalize('wow!')", "wow"], ["normalize('ßħïñüö')", "shinuo"]
]));

test("the word checks are the bot's own and only say yes or no", async () => {
    const samples = ["hello", "p*rn", "p o r n", "ch1nk", "a chink in the armour", "xvideos"];
    for (const text of samples) {
        const values = { text };
        assert.equal(await value("is_slur(text)", { values }), moderation.hasSlur(text) ? "True" : "False", text);
        assert.equal(await value("is_porn(text)", { values }), moderation.hasPorn(text) ? "True" : "False", text);
        assert.equal(await value("is_bad(text)", { values }), moderation.hasSlur(text) || moderation.hasPorn(text) ? "True" : "False", text);
    }
    assert.equal(await value("is_bad('p*rn')"), "True");
    assert.equal(await value("is_slur('ch1nk')"), "True");
});
