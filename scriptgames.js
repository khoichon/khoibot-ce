const { freshDeck } = require("./scriptfun.js");
const { partsOf, readDuration } = require("./scripttime.js");

const MAX_AMOUNT = 1e12;
const MAX_PLAYERS = 20;
const MAX_BADGES = 30;
const MAX_NAME = 30;
const LONGEST_TIMER = 24 * 60 * 60;
const MONEY = "coins";
const CARDS = "cards";

const nowSeconds = () => Date.now() / 1000;
const sameName = (one, other) => one.toLowerCase() === other.toLowerCase();

function dayNumber() {
    const { year, month, day } = partsOf(nowSeconds());
    return Date.UTC(year, month - 1, day) / (24 * 60 * 60 * 1000);
}

function levelFor(xp) {
    return Math.floor((Math.sqrt(1 + xp / 12.5) - 1) / 2 + 1e-9);
}

function xpFor(level) {
    return 50 * level * (level + 1);
}

function nameIn(tools, value) {
    const name = tools.textIn(value).trim();
    if (!name || name.length > MAX_NAME || name.includes("\n")) {
        tools.fail(`names need to be 1 to ${MAX_NAME} characters on one line`);
    }
    return name;
}

function amountIn(tools, value) {
    const amount = tools.wholeIn(value);
    if (amount < 0 || amount > MAX_AMOUNT) {
        tools.fail("amounts can't be below 0 or above a trillion");
    }
    return amount;
}

function gameFunctions({ readData, writeData, usersWith, personIn, personFor, confirm }) {
    const placeOf = (job, person) => ({ scope: `play ${job.chatId}`, user: person ? person.id : "" });

    const read = (job, tools, person, key, fallback) => {
        tools.tick(10);
        return readData(job, placeOf(job, person), key) ?? fallback;
    };
    const write = (job, tools, person, key, value) => writeData(job, tools, placeOf(job, person), key, value);
    const keyOf = (tools, kind, name) => `${kind} ${nameIn(tools, name).toLowerCase()}`;

    const addTo = (job, tools, person, key, amount) => {
        const total = read(job, tools, person, key, 0) + amount;
        if (total < 0) {
            return null;
        }
        if (total > MAX_AMOUNT) {
            tools.fail("that's more than anyone can have");
        }
        write(job, tools, person, key, total || undefined);
        return total;
    };

    const together = (job, run) => {
        const before = new Map(job.changes);
        try {
            return run();
        } catch (error) {
            job.changes = before;
            throw error;
        }
    };

    const top = (job, tools, key, size) => {
        const most = Math.min(50, Math.max(0, tools.wholeIn(size)));
        const ranked = usersWith(job, tools, placeOf(job).scope, key).sort((a, b) => b[1] - a[1]);
        const shown = [];
        for (const [id, amount] of ranked) {
            if (shown.length >= most) {
                break;
            }
            const person = personFor(job, tools, id);
            if (person) {
                shown.push([person, amount]);
            }
        }
        return shown;
    };

    const money = (job, tools, who = job.caller, currency = MONEY) => read(job, tools, personIn(tools, who), keyOf(tools, "money", currency), 0);

    const giveMoney = (job, tools, amount, who = job.caller, currency = MONEY) => addTo(job, tools, personIn(tools, who), keyOf(tools, "money", currency), amountIn(tools, amount));

    const takeMoney = (job, tools, amount, who = job.caller, currency = MONEY) => addTo(job, tools, personIn(tools, who), keyOf(tools, "money", currency), -amountIn(tools, amount)) !== null;

    const pay = (job, tools, to, amount, currency = MONEY) => together(job, () => {
        if (personIn(tools, to).id === personIn(tools, job.caller).id || !takeMoney(job, tools, amount, job.caller, currency)) {
            return false;
        }
        giveMoney(job, tools, amount, to, currency);
        return true;
    });

    const changeItem = (job, tools, person, value, amount) => {
        const name = nameIn(tools, value);
        const items = read(job, tools, person, "items", []);
        const had = items.find(([item]) => sameName(item, name));
        const total = (had?.[1] || 0) + amount;
        if (total < 0) {
            return null;
        }
        if (total > MAX_AMOUNT) {
            tools.fail("that's more than anyone can have");
        }
        const others = items.filter(item => item !== had);
        const changed = total ? [...others, [had?.[0] || name, total]] : others;
        write(job, tools, person, "items", changed.length ? changed : undefined);
        return total;
    };

    const itemCount = (job, tools, item, who = job.caller) => {
        const name = nameIn(tools, item);
        return read(job, tools, personIn(tools, who), "items", []).find(([other]) => sameName(other, name))?.[1] || 0;
    };

    const giveItem = (job, tools, item, who = job.caller, amount = 1) => changeItem(job, tools, personIn(tools, who), item, amountIn(tools, amount));

    const takeItem = (job, tools, item, who = job.caller, amount = 1) => changeItem(job, tools, personIn(tools, who), item, -amountIn(tools, amount)) !== null;

    const shop = (job, tools, items, currency = MONEY) => {
        const unit = nameIn(tools, currency);
        const lines = [...tools.dictIn(items)].map(([item, price]) => `\u2010 ${nameIn(tools, item)}: ${amountIn(tools, price).toLocaleString("en-US")} ${unit}`);
        return lines.length ? lines.join("\n") : tools.fail("shop needs a dict like {\"sword\": 50}");
    };

    const buy = (job, tools, items, item, currency = MONEY, amount = 1) => together(job, () => {
        const wanted = tools.textIn(item).trim();
        tools.tick(tools.dictIn(items).size);
        const found = [...tools.dictIn(items)].find(([name]) => sameName(nameIn(tools, name), wanted));
        if (!found) {
            return null;
        }
        const many = amountIn(tools, amount);
        const [name, price] = found;
        if (!many || !takeMoney(job, tools, amountIn(tools, price) * many, job.caller, currency)) {
            return false;
        }
        giveItem(job, tools, name, job.caller, many);
        return true;
    });

    const offerIn = (tools, value, currency) => {
        if (tools.isNumber(value)) {
            const amount = amountIn(tools, value);
            return { money: amount, items: [], shown: `${amount.toLocaleString("en-US")} ${nameIn(tools, currency)}` };
        }
        const given = typeof value === "string" ? [[value, 1]] : [...tools.dictIn(value)];
        const items = given.map(([name, amount]) => [nameIn(tools, name), amountIn(tools, amount)]).filter(([, amount]) => amount);
        return { money: 0, items, shown: items.map(([name, amount]) => `${amount} ${name}`).join(", ") || "nothing" };
    };

    const canGive = (job, tools, person, { money: amount, items }, currency) => {
        if (money(job, tools, person, currency) < amount) {
            return false;
        }
        const needed = new Map();
        for (const [name, count] of items) {
            const key = name.toLowerCase();
            needed.set(key, (needed.get(key) || 0) + count);
        }
        return [...needed].every(([name, count]) => itemCount(job, tools, name, person) >= count);
    };

    const handOver = (job, tools, from, to, { money: amount, items }, currency) => {
        takeMoney(job, tools, amount, from, currency);
        giveMoney(job, tools, amount, to, currency);
        for (const [name, count] of items) {
            takeItem(job, tools, name, from, count);
            giveItem(job, tools, name, to, count);
        }
    };

    function* trade(job, tools, other, give, want, currency = MONEY) {
        const me = personIn(tools, job.caller);
        const them = personIn(tools, other);
        const mine = offerIn(tools, give, currency);
        const theirs = offerIn(tools, want, currency);
        const possible = () => canGive(job, tools, me, mine, currency) && canGive(job, tools, them, theirs, currency);
        if (me.id === them.id || !possible()) {
            return false;
        }
        const agreed = yield* confirm(job, tools, `${me.label} wants to give you ${mine.shown} for ${theirs.shown}. Deal?`, them);
        if (!agreed || !possible()) {
            return false;
        }
        return together(job, () => {
            handOver(job, tools, me, them, mine, currency);
            handOver(job, tools, them, me, theirs, currency);
            return true;
        });
    }

    const xp = (job, tools, who = job.caller) => read(job, tools, personIn(tools, who), "xp", 0);

    const giveXp = (job, tools, amount, who = job.caller) => {
        const before = xp(job, tools, who);
        return levelFor(addTo(job, tools, personIn(tools, who), "xp", amountIn(tools, amount))) > levelFor(before);
    };

    const badges = (job, tools, who = job.caller) => [...read(job, tools, personIn(tools, who), "badges", [])];

    const changeBadge = adding => (job, tools, value, who = job.caller) => {
        const badge = nameIn(tools, value);
        const had = badges(job, tools, who);
        if (had.some(other => sameName(other, badge)) === adding) {
            return false;
        }
        if (adding && had.length >= MAX_BADGES) {
            tools.fail(`one person can only have ${MAX_BADGES} badges`);
        }
        const now = adding ? [...had, badge] : had.filter(other => !sameName(other, badge));
        write(job, tools, personIn(tools, who), "badges", now.length ? now : undefined);
        return true;
    };

    const daily = (job, tools, name = "daily", who = job.caller) => {
        const person = personIn(tools, who);
        const key = keyOf(tools, "daily", name);
        const today = dayNumber();
        const [last, days] = read(job, tools, person, key, [null, 0]);
        if (last === today) {
            return false;
        }
        write(job, tools, person, key, [today, last === today - 1 ? days + 1 : 1]);
        return true;
    };

    const streak = (job, tools, name = "daily", who = job.caller) => {
        const [last, days] = read(job, tools, personIn(tools, who), keyOf(tools, "daily", name), [null, 0]);
        return last !== null && last >= dayNumber() - 1 ? days : 0;
    };

    const newDeck = (job, tools, game = CARDS) => {
        tools.tick(50);
        write(job, tools, null, keyOf(tools, "deck", game), freshDeck());
    };

    const draw = (job, tools, amount, game = CARDS) => {
        const key = keyOf(tools, "deck", game);
        const deck = read(job, tools, null, key, null) || freshDeck();
        const many = amount === undefined || amount === null ? 1 : amountIn(tools, amount);
        write(job, tools, null, key, deck.slice(many));
        return amount === undefined || amount === null ? deck[0] ?? null : deck.slice(0, many);
    };

    const players = (job, tools, key) => read(job, tools, null, key, []);

    const peopleFrom = (job, tools, ids) => ids.map(id => personFor(job, tools, id)).filter(Boolean);

    const joinLobby = (job, tools, game, who = job.caller) => {
        const { id } = personIn(tools, who);
        const key = keyOf(tools, "lobby", game);
        const inside = players(job, tools, key);
        if (inside.includes(id) || inside.length >= MAX_PLAYERS) {
            return false;
        }
        write(job, tools, null, key, [...inside, id]);
        return true;
    };

    const leaveLobby = (job, tools, game, who = job.caller) => {
        const { id } = personIn(tools, who);
        const key = keyOf(tools, "lobby", game);
        const inside = players(job, tools, key);
        if (!inside.includes(id)) {
            return false;
        }
        const left = inside.filter(other => other !== id);
        write(job, tools, null, key, left.length ? left : undefined);
        return true;
    };

    const turnFrom = (job, tools, key, skip) => {
        const { order, at } = read(job, tools, null, key, { order: [], at: 0 });
        for (let step = skip; step < order.length + skip; step++) {
            const next = (at + step) % order.length;
            const person = personFor(job, tools, order[next]);
            if (person) {
                if (next !== at) {
                    write(job, tools, null, key, { order, at: next });
                }
                return person;
            }
        }
        return null;
    };

    const startTurns = (job, tools, game, people) => {
        const order = [...new Set(tools.listIn(people).map(person => personIn(tools, person).id))];
        if (!order.length || order.length > MAX_PLAYERS) {
            tools.fail(`turns need 1 to ${MAX_PLAYERS} people`);
        }
        const key = keyOf(tools, "turns", game);
        write(job, tools, null, key, { order, at: 0 });
        return turnFrom(job, tools, key, 0);
    };

    const leaveTurns = (job, tools, game, who = job.caller) => {
        const { id } = personIn(tools, who);
        const key = keyOf(tools, "turns", game);
        const { order, at } = read(job, tools, null, key, { order: [], at: 0 });
        const place = order.indexOf(id);
        if (place === -1) {
            return false;
        }
        const left = order.filter(other => other !== id);
        const next = (place < at ? at - 1 : at) % (left.length || 1);
        write(job, tools, null, key, left.length ? { order: left, at: next } : undefined);
        return true;
    };

    const startTimer = (job, tools, name, time) => {
        const seconds = typeof time === "string" ? readDuration(time.slice(0, 50)) : tools.numberIn(time);
        if (!(seconds > 0) || seconds > LONGEST_TIMER) {
            tools.fail("a timer needs a time like \"30s\" or \"5m\", up to a day");
        }
        write(job, tools, null, keyOf(tools, "timer", name), nowSeconds() + seconds);
    };

    const timeLeft = (job, tools, name) => {
        const end = read(job, tools, null, keyOf(tools, "timer", name), null);
        return end === null ? null : Math.max(0, Math.ceil(end - nowSeconds()));
    };

    const clear = kind => ({ inputs: [1, 1], run: (job, tools, name) => write(job, tools, null, keyOf(tools, kind, name), undefined) });

    return {
        money: { inputs: [0, 2], run: money },
        give_money: { inputs: [1, 3], run: giveMoney },
        take_money: { inputs: [1, 3], run: takeMoney },
        pay: { inputs: [2, 3], run: pay },
        top_money: { inputs: [0, 2], run: (job, tools, size = 5, currency = MONEY) => top(job, tools, keyOf(tools, "money", currency), size) },

        inventory: { inputs: [0, 1], run: (job, tools, who = job.caller) => new Map(read(job, tools, personIn(tools, who), "items", [])) },
        item_count: { inputs: [1, 2], run: itemCount },
        give_item: { inputs: [1, 3], run: giveItem },
        take_item: { inputs: [1, 3], run: takeItem },
        shop: { inputs: [1, 2], run: shop },
        buy: { inputs: [2, 4], run: buy },
        trade: { inputs: [3, 4], run: trade },

        xp: { inputs: [0, 1], run: xp },
        give_xp: { inputs: [1, 2], run: giveXp },
        level: { inputs: [0, 1], run: (job, tools, who) => levelFor(xp(job, tools, who)) },
        xp_left: {
            inputs: [0, 1],
            run: (job, tools, who) => {
                const has = xp(job, tools, who);
                return xpFor(levelFor(has) + 1) - has;
            }
        },
        top_xp: { inputs: [0, 1], run: (job, tools, size = 5) => top(job, tools, "xp", size) },
        badges: { inputs: [0, 1], run: badges },
        give_badge: { inputs: [1, 2], run: changeBadge(true) },
        take_badge: { inputs: [1, 2], run: changeBadge(false) },
        daily: { inputs: [0, 2], run: daily },
        streak: { inputs: [0, 2], run: streak },

        new_deck: { inputs: [0, 1], run: newDeck },
        draw: { inputs: [0, 2], run: draw },
        cards_left: { inputs: [0, 1], run: (job, tools, game = CARDS) => read(job, tools, null, keyOf(tools, "deck", game), null)?.length ?? 52 },

        join_lobby: { inputs: [1, 2], run: joinLobby },
        leave_lobby: { inputs: [1, 2], run: leaveLobby },
        lobby: { inputs: [1, 1], run: (job, tools, game) => peopleFrom(job, tools, players(job, tools, keyOf(tools, "lobby", game))) },
        clear_lobby: clear("lobby"),
        start_turns: { inputs: [2, 2], run: startTurns },
        turn: { inputs: [1, 1], run: (job, tools, game) => turnFrom(job, tools, keyOf(tools, "turns", game), 0) },
        next_turn: { inputs: [1, 1], run: (job, tools, game) => turnFrom(job, tools, keyOf(tools, "turns", game), 1) },
        leave_turns: { inputs: [1, 2], run: leaveTurns },
        end_turns: clear("turns"),
        start_timer: { inputs: [2, 2], run: startTimer },
        time_left: { inputs: [1, 1], run: timeLeft },
        stop_timer: clear("timer")
    };
}

module.exports = { gameFunctions };
