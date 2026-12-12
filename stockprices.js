const { log } = require("./logging.js");

const CACHE_MS = 60 * 1000;
const TIMEOUT_MS = 6000;
const HEADERS = { "User-Agent": "Mozilla/5.0 (khoibot)" };

const cache = new Map();

function cleanSymbol(raw) {
    const symbol = String(raw || "").trim().toUpperCase();
    return /^[A-Z0-9][A-Z0-9.\-=^]{0,14}$/.test(symbol) ? symbol : null;
}

async function fromYahoo(symbol) {
    const response = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`, {
        headers: HEADERS,
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (response.status === 404) {
        return { missing: true };
    }
    if (!response.ok) {
        throw new Error(`yahoo answered ${response.status}`);
    }
    const data = await response.json();
    const meta = data?.chart?.result?.[0]?.meta;
    if (!meta) {
        return { missing: true };
    }
    const price = Number(meta.regularMarketPrice);
    if (!(price > 0)) {
        return { missing: true };
    }
    const previous = Number(meta.chartPreviousClose ?? meta.previousClose);
    return {
        symbol: String(meta.symbol || symbol).toUpperCase(),
        name: meta.longName || meta.shortName || null,
        price,
        previousClose: previous > 0 ? previous : null,
        currency: String(meta.currency || "").toUpperCase()
    };
}

function stooqSymbol(symbol) {
    const crypto = /^([A-Z]{2,6})-USD$/.exec(symbol);
    if (crypto) {
        return `${crypto[1].toLowerCase()}usd`;
    }
    return symbol.includes(".") ? symbol.toLowerCase() : `${symbol.toLowerCase()}.us`;
}

async function fromStooq(symbol) {
    const response = await fetch(`https://stooq.com/q/l/?s=${encodeURIComponent(stooqSymbol(symbol))}&f=sd2t2ohlcv&h&e=csv`, {
        headers: HEADERS,
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok) {
        throw new Error(`stooq answered ${response.status}`);
    }
    const lines = (await response.text()).trim().split(/\r?\n/);
    const values = (lines[1] || "").split(",");
    const close = Number(values[6]);
    const open = Number(values[3]);
    if (!(close > 0)) {
        return { missing: true };
    }
    return {
        symbol,
        name: null,
        price: close,
        previousClose: open > 0 ? open : null,
        currency: symbol.includes(".") && !symbol.endsWith(".US") ? "" : "USD"
    };
}

async function getQuote(raw) {
    const symbol = cleanSymbol(raw);
    if (!symbol) {
        return { error: "bad" };
    }

    const cached = cache.get(symbol);
    if (cached && Date.now() - cached.at < CACHE_MS) {
        return cached.quote;
    }

    const problems = [];
    for (const source of [fromYahoo, fromStooq]) {
        try {
            const result = await source(symbol);
            if (result.missing) {
                continue;
            }
            cache.set(symbol, { at: Date.now(), quote: result });
            if (cache.size > 500) {
                cache.delete(cache.keys().next().value);
            }
            return result;
        } catch (error) {
            problems.push(`${source.name}: ${error.message}`);
        }
    }

    if (problems.length === 2) {
        log.warn("casino", "Could not get a stock price:", problems.join(" / "));
        return { error: "down" };
    }
    return { error: "missing" };
}

module.exports = { getQuote, cleanSymbol };
