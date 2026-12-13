const test = require("node:test");
const assert = require("node:assert");
const { evaluate, show } = require("../func.js");

const ACKERMANN = "a(m,n) = m == 0 ? n + 1 : n == 0 ? a(m - 1, 1) : a(m - 1, a(m, n - 1));";

test("works out recursion", () => {
    assert.strictEqual(evaluate("f(n) = n < 2 ? n : f(n - 1) + f(n - 2); f(20)")[0], 6765n);
    assert.strictEqual(evaluate(`${ACKERMANN} a(2, 3)`)[0], 9n);
    assert.strictEqual(evaluate(`${ACKERMANN} a(3, 3)`)[0], 61n);
    assert.strictEqual(evaluate("fact(n) = n <= 1 ? 1 : n * fact(n - 1); fact(30)")[0], 265252859812191058636308480000000n);
});

test("gives up on answers that are too hard", () => {
    assert.match(evaluate(`${ACKERMANN} a(4, 2)`)[2], /too many steps|too long/);
    assert.match(evaluate("f(n) = f(n + 1); f(1)")[2], /too many levels/);
    assert.match(evaluate("2^200000")[2], /too big/);
});

test("big powers are shown short", () => {
    const [value, , error] = evaluate("2^65536");
    assert.strictEqual(error, null);
    assert.match(show(value), /\(19729 digits\)$/);
});

test("basic arithmetic and builtins", () => {
    assert.strictEqual(evaluate("(2 + 3) * 4 - 7 % 4")[0], 17n);
    assert.strictEqual(evaluate("-2^2")[0], -4n);
    assert.strictEqual(evaluate("gcd(48, 18) + max(1, 5, 3) + abs(-4)")[0], 15n);
    assert.strictEqual(evaluate("x = 5; y = x * 2; y + 1")[0], 11n);
});

test("explains mistakes", () => {
    assert.match(evaluate("10 / 0")[2], /divide by zero/);
    assert.match(evaluate("1 +")[2], /ended too early/);
    assert.match(evaluate("5 $ 3")[2], /did not understand/);
    assert.match(evaluate("1 + 2; 3")[2], /one expression/);
    assert.match(evaluate("f(a, a) = 1; 1")[2], /same input name/);
    assert.match(evaluate("")[2], /Nothing/);
});

test("ack gives the ackermann function", () => {
    assert.strictEqual(evaluate("ack(2, 3)")[0], 9n);
    assert.strictEqual(evaluate("ack(3, 3)")[0], 61n);
    assert.strictEqual(evaluate("ack(4, 1)")[0], 65533n);
    assert.strictEqual(evaluate("ack(4, 2)")[0], (1n << 65536n) - 3n);
    assert.match(evaluate("ack(4, 3)")[2], /too big/);
});
