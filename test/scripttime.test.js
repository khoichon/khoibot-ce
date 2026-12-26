const test = require("node:test");
const assert = require("node:assert");

process.env.EXTRA_TIMEZONE = "Asia/Singapore";

const { parse, runBlock, describeError } = require("../script.js");
const { readDuration, readClock, parseTime } = require("../scripttime.js");

const SUNDAY_9PM = Date.UTC(2026, 11, 20, 13, 0) / 1000;
const at = (day, hour, minute = 0) => Date.UTC(2026, 11, day, hour - 8, minute) / 1000;

async function value(expression) {
    const program = parse(`cmd t:\n  reply(${expression})`);
    const said = [];
    const reply = { inputs: [1, 1], run: (tools, shown) => { said.push(tools.show(shown)); } };
    await runBlock(program, program.blocks[0], { functions: { reply } });
    return said[0];
}

test("durations and clock times", () => {
    for (const [text, seconds] of [["2h30m", 9000], ["5 mins", 300], ["1 day and 2 hours", 93600], ["1.5h", 5400], ["90s", 90], ["5 months", null], ["h", null], ["", null], ["0m", null]]) {
        assert.equal(readDuration(text), seconds, text);
    }
    for (const [text, clock] of [["21:00", [21, 0]], ["9pm", [21, 0]], ["12am", [0, 0]], ["9:30 pm", [21, 30]], ["25:00", null], ["13pm", null], ["9", null]]) {
        assert.deepEqual(readClock(text), clock && { hour: clock[0], minute: clock[1] }, text);
    }
});

test("parse_time reads singapore time", () => {
    for (const [text, expected] of [
        ["in 5m", SUNDAY_9PM + 300], ["now", SUNDAY_9PM], ["22:00", at(20, 22)], ["21:00", at(21, 21)], ["at 9am", at(21, 9)],
        ["tomorrow", at(21, 0)], ["tomorrow 8:15", at(21, 8, 15)], ["today at 6pm", at(20, 18)], ["2026-12-25 18:00", at(25, 18)], ["2026-12-25", at(25, 0)],
        ["fri 10:00", at(25, 10)], ["sunday 10:00", at(27, 10)], ["sunday 22:00", at(20, 22)], ["2026-02-30", null], ["whenever", null], ["tomorrow blah", null]
    ]) {
        assert.equal(parseTime(text, SUNDAY_9PM), expected, text);
    }
});

test("time functions in scripts", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: SUNDAY_9PM * 1000 });
    for (const [expression, expected] of [
        ["now()", String(SUNDAY_9PM)], ["today()", "2026-12-20"], ["weekday()", "Sunday"], ["weekday('tomorrow')", "Monday"],
        ["is_weekend()", "True"], ["is_weekend('tomorrow')", "False"], ["time_until('in 5m')", "300"], ["time_until(now() - 50)", "0"],
        ["time_since(now() - 90)", "90"], ["countdown('2026-12-25')", "4d 3h"], ["countdown(now() - 5)", "0s"],
        ["format_time(now())", "20 Dec, 21:00"], ["format_time('22:05', 'time')", "22:05"], ["format_time(now(), 'date')", "20 Dec 2026"],
        ["format_time(now(), 'full')", "Sunday, 20 December 2026, 21:00"], ["in_timezone(now(), 'Europe/London')", "20 Dec, 13:00"], ["parse_time('whenever')", "None"]
    ]) {
        assert.equal(await value(expression), expected, expression);
    }
    await assert.rejects(value("countdown('whenever')"), /what time that is/);
    await assert.rejects(value("in_timezone(now(), 'Mars/Base')"), /don't know that timezone/);
    await assert.rejects(value("format_time(now(), 'constructor')"), /format_time can do/);
    await assert.rejects(value("format_time(99999999999)"), /what time that is/);
});

test("schedule blocks check their times", () => {
    const blocks = parse("every \"2h\":\n  reply(1)\n\nevery(\"1 day\"):\n  reply(2)\n\nat \"9pm\":\n  reply(3)\n\nat(\"07:30\"):\n  reply(4)").blocks;
    assert.deepEqual(blocks.map(block => [block.type, block.seconds ?? [block.hour, block.minute]]), [["every", 7200], ["every", 86400], ["at", [21, 0]], ["at", [7, 30]]]);
    for (const [line, pattern] of [["every \"29m\":", /30 minutes to 30 days/], ["every \"31d\":", /30 minutes to 30 days/], ["every \"often\":", /every needs a time/], ["at \"25:00\":", /at needs a time/], ["every(\"2h\":", /\) missing/]]) {
        assert.throws(() => parse(`${line}\n  reply(1)`), error => pattern.test(describeError(error)), line);
    }
});
