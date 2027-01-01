const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { addTransactionCapability, makeCacheableSignalKeyStore, useMultiFileAuthState } = require("baileys");

const { makeKeyCache } = require("../keycache.js");

const quiet = { level: "silent", trace() {}, debug() {}, info() {}, warn() {}, error() {}, child: () => quiet };

async function setup(t) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "keycache-"));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    const cache = makeKeyCache();
    const open = async (kept = cache) => {
        const { state } = await useMultiFileAuthState(folder);
        return addTransactionCapability(makeCacheableSignalKeyStore(state.keys, undefined, kept), quiet, { maxCommitRetries: 1, delayBetweenTriesMs: 1 });
    };
    return { folder, open, keys: await open() };
}

test("keys go to disk straight away", async t => {
    const { open, keys } = await setup(t);
    await keys.set({ "sender-key": { a: Buffer.from("secret") }, session: { b: { version: "v1", _sessions: { x: { n: 1 } } } } });
    const fresh = await open(makeKeyCache());
    assert.deepEqual((await fresh.get("sender-key", ["a"])).a, Buffer.from("secret"));
    assert.deepEqual((await fresh.get("session", ["b"])).b, { version: "v1", _sessions: { x: { n: 1 } } });
});

test("keys come from memory after the first read", async t => {
    const { folder, keys } = await setup(t);
    await keys.set({ "sender-key": { a: Buffer.from("secret") } });
    fs.rmSync(path.join(folder, "sender-key-a.json"));
    const { a } = await keys.get("sender-key", ["a"]);
    assert.ok(Buffer.isBuffer(a));
    assert.equal(a.toString(), "secret");
});

test("a send that fails doesn't change what's kept", async t => {
    const { keys } = await setup(t);
    await keys.set({ "sender-key-memory": { g: { ann: true } } });
    await assert.rejects(keys.transaction(async () => {
        const { g } = await keys.get("sender-key-memory", ["g"]);
        g.ben = true;
        throw new Error("no connection");
    }, "me"));
    assert.deepEqual((await keys.get("sender-key-memory", ["g"])).g, { ann: true });
});

test("deleted keys stay deleted", async t => {
    const { open, keys } = await setup(t);
    await keys.set({ session: { a: { version: "v1" } } });
    await keys.set({ session: { a: null } });
    assert.ok(!(await keys.get("session", ["a"])).a);
    assert.ok(!(await (await open(makeKeyCache())).get("session", ["a"])).a);
});

test("a reconnect sees what the old connection saved", async t => {
    const { open, keys } = await setup(t);
    const next = await open();
    await next.get("session", ["a"]);
    await next.set({ session: { a: { n: 1 } } });
    await keys.set({ session: { a: { n: 2 } } });
    assert.deepEqual((await next.get("session", ["a"])).a, { n: 2 });
});

test("keys are read again after an hour", t => {
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    const cache = makeKeyCache();
    cache.set("a", { n: 1 });
    t.mock.timers.tick(60 * 60 * 1000 - 1);
    assert.deepEqual(cache.get("a"), { n: 1 });
    t.mock.timers.tick(1);
    assert.equal(cache.get("a"), undefined);
});
