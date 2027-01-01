const test = require("node:test");
const assert = require("node:assert");

const { makeDeviceCache } = require("../devicecache.js");

const HOUR = 60 * 60 * 1000;
const phone = user => [{ user, device: 0 }];
const found = (...users) => users.map(user => ({ key: user, value: phone(user) }));

function setup(t) {
    t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
    return makeDeviceCache();
}

test("devices are kept for an hour", t => {
    const cache = setup(t);
    assert.deepEqual(cache.mget(["a", "b"]), {});
    cache.mset(found("a", "b"));
    t.mock.timers.tick(HOUR - 1);
    assert.deepEqual(cache.mget(["a", "b"]), { a: phone("a"), b: phone("b") });
    assert.deepEqual(cache.get("a"), phone("a"));
    t.mock.timers.tick(1);
    assert.deepEqual(cache.mget(["a", "b"]), {});
});

test("people with no devices are kept too", t => {
    const cache = setup(t);
    cache.mget(["a", "gone"]);
    cache.mset(found("a"));
    assert.deepEqual(cache.mget(["a", "gone"]), { a: phone("a"), gone: [] });
    t.mock.timers.tick(HOUR);
    assert.deepEqual(cache.mget(["gone"]), {});
});

test("nobody is written off when the lookup fails or comes back empty", t => {
    const cache = setup(t);
    cache.mget(["a", "b"]);
    assert.deepEqual(cache.mget(["a", "b"]), {});
    cache.flushAll();
    cache.mget(["a", "b"]);
    cache.mset([]);
    assert.deepEqual(cache.mget(["a", "b"]), {});
});

test("two lookups at once don't write off each other's people", t => {
    const cache = setup(t);
    cache.mget(["a", "x"]);
    cache.mget(["a", "y"]);
    cache.mset(found("a"));
    assert.deepEqual(cache.mget(["a", "x", "y"]), { a: phone("a") });
    cache.flushAll();
    cache.mget(["a", "x"]);
    cache.mget(["b", "y"]);
    cache.mset(found("b"));
    assert.deepEqual(cache.mget(["y"]), { y: [] });
    assert.deepEqual(cache.mget(["x"]), {});
});

test("an old lookup is forgotten", t => {
    const cache = setup(t);
    cache.mget(["a", "x"]);
    t.mock.timers.tick(2 * 60 * 1000);
    cache.mset(found("a"));
    assert.deepEqual(cache.mget(["a", "x"]), { a: phone("a") });
});

test("someone who gets a device is looked up again", t => {
    const cache = setup(t);
    cache.mget(["a", "gone"]);
    cache.mset(found("a"));
    assert.equal(cache.get("gone"), undefined);
    assert.deepEqual(cache.mget(["a", "gone"]), { a: phone("a") });
    cache.del("a");
    assert.deepEqual(cache.mget(["a"]), {});
});

test("someone who changes devices during a lookup isn't written off", t => {
    const cache = setup(t);
    cache.mget(["a", "new"]);
    assert.equal(cache.get("new"), undefined);
    cache.mset(found("a"));
    assert.deepEqual(cache.mget(["a", "new"]), { a: phone("a") });
});
