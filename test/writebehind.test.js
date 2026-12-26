const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { writeBehind } = require("../writebehind.js");

test("a burst of saves is one write", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let writes = 0;
    const save = writeBehind(() => writes++);
    save();
    save();
    t.mock.timers.tick(1499);
    assert.equal(writes, 0);
    t.mock.timers.tick(1);
    assert.equal(writes, 1);
    save();
    t.mock.timers.tick(1500);
    assert.equal(writes, 2);
});

for (const [how, code] of [
    ["exit", "process.exit(0)"],
    ["SIGINT", "process.emit('SIGINT')"],
    ["SIGTERM", "process.emit('SIGTERM')"],
    ["a crash", "throw new Error('boom')"]
]) {
    test(`a waiting save is written on ${how}`, () => {
        const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "writebehind-")), "saved.txt");
        const script = `
            const { writeBehind } = require(${JSON.stringify(path.resolve(__dirname, "../writebehind.js"))});
            writeBehind(() => require("node:fs").appendFileSync(${JSON.stringify(file)}, "saved"))();
            ${code};
            setInterval(() => {}, 1000);
        `;
        try {
            execFileSync(process.execPath, ["-e", script], { stdio: "ignore", timeout: 10000 });
        } catch (error) {
            assert.notEqual(error.code, "ETIMEDOUT");
        }
        assert.equal(fs.readFileSync(file, "utf8"), "saved");
    });
}
