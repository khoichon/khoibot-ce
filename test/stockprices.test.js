const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const logPath = path.resolve(__dirname, "../logging.js");
require.cache[logPath] = { id: logPath, filename: logPath, loaded: true, exports: { log: { warn() {}, error() {}, info() {} } } };

const { getQuote, cleanSymbol } = require("../stockprices.js");

const realFetch = global.fetch;

function respond(handler) {
    global.fetch = async url => handler(String(url));
}

test.after(() => {
    global.fetch = realFetch;
});

test("tickers get cleaned up", () => {
    assert.equal(cleanSymbol(" aapl "), "AAPL");
    assert.equal(cleanSymbol("btc-usd"), "BTC-USD");
    assert.equal(cleanSymbol("rm -rf"), null);
});

test("yahoo prices are read", async () => {
    respond(url => {
        assert.match(url, /query1\.finance\.yahoo\.com\/v8\/finance\/chart\/MSFT/);
        return { ok: true, status: 200, json: async () => ({ chart: { result: [{ meta: { symbol: "MSFT", regularMarketPrice: 410.5, chartPreviousClose: 400, currency: "USD", longName: "Microsoft" } }] } }) };
    });
    const quote = await getQuote("msft");
    assert.equal(quote.price, 410.5);
    assert.equal(quote.previousClose, 400);
    assert.equal(quote.name, "Microsoft");
});

test("stooq is used when yahoo is down", async () => {
    respond(url => {
        if (url.includes("yahoo")) {
            return { ok: false, status: 500 };
        }
        assert.match(url, /s=nvda\.us/);
        return { ok: true, status: 200, text: async () => "Symbol,Date,Time,Open,High,Low,Close,Volume\nNVDA.US,2026-12-10,22:00:00,100,110,95,105.25,1000\n" };
    });
    const quote = await getQuote("NVDA");
    assert.equal(quote.price, 105.25);
    assert.equal(quote.currency, "USD");
});

test("both down and unknown tickers are told apart", async () => {
    respond(() => ({ ok: false, status: 503 }));
    assert.equal((await getQuote("ZZZZ")).error, "down");
    respond(url => url.includes("yahoo")
        ? { ok: false, status: 404 }
        : { ok: true, status: 200, text: async () => "Symbol,Date,Time,Open,High,Low,Close,Volume\nQQQQ.US,N/D,N/D,N/D,N/D,N/D,N/D,N/D\n" });
    assert.equal((await getQuote("QQQQ")).error, "missing");
});
