const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const UNIT_SECONDS = { d: 24 * 60 * 60, h: 60 * 60, m: 60, s: 1 };
const DURATION_PART = /(\d+(?:\.\d+)?)\s*(d|h|m|s)(?:ays?|ours?|rs?|in(?:ute)?s?|ec(?:ond)?s?)?(?![a-z])/g;
const FURTHEST = 8000000000;
const TIME_COST = 200;

const formatters = new Map();

function timeZone() {
    const zone = process.env.EXTRA_TIMEZONE || "Asia/Singapore";
    try {
        formatterFor(zone);
        return zone;
    } catch {
        return "Asia/Singapore";
    }
}

function formatterFor(zone) {
    if (!formatters.has(zone)) {
        const formatter = new Intl.DateTimeFormat("en-GB", {
            timeZone: zone,
            year: "numeric",
            month: "numeric",
            day: "numeric",
            hour: "numeric",
            minute: "numeric",
            second: "numeric",
            hourCycle: "h23"
        });
        if (formatters.size > 50) {
            formatters.clear();
        }
        formatters.set(zone, formatter);
    }
    return formatters.get(zone);
}

function partsOf(seconds, zone = timeZone()) {
    const parts = {};
    for (const { type, value } of formatterFor(zone).formatToParts(new Date(seconds * 1000))) {
        parts[type] = Number(value);
    }
    parts.weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
    return parts;
}

function secondsAt({ year, month, day, hour = 0, minute = 0 }) {
    const wanted = Date.UTC(year, month - 1, day, hour, minute) / 1000;
    let seconds = wanted;
    for (let round = 0; round < 2; round++) {
        const shown = partsOf(seconds);
        seconds += wanted - Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute, shown.second) / 1000;
    }
    return seconds;
}

function daysAfter({ year, month, day }, days) {
    const date = new Date(Date.UTC(year, month - 1, day + days));
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function readDuration(text) {
    let total = 0;
    const left = String(text).trim().toLowerCase().replace(DURATION_PART, (whole, amount, unit) => {
        total += Number(amount) * UNIT_SECONDS[unit];
        return "";
    });
    return total > 0 && !left.replace(/and|[\s,]/g, "") ? Math.round(total) : null;
}

function readClock(text) {
    const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(String(text).trim().toLowerCase());
    if (!match || (!match[2] && !match[3])) {
        return null;
    }
    let hour = Number(match[1]);
    const minute = Number(match[2] || 0);
    if (match[3]) {
        if (hour < 1 || hour > 12) {
            return null;
        }
        hour = hour % 12 + (match[3] === "pm" ? 12 : 0);
    }
    return hour < 24 && minute < 60 ? { hour, minute } : null;
}

function readDay(text, now) {
    const today = partsOf(now);
    if (text === "today" || text === "tomorrow") {
        return daysAfter(today, text === "today" ? 0 : 1);
    }
    const weekday = text.length >= 3 ? DAYS.findIndex(name => name.toLowerCase().startsWith(text)) : -1;
    if (weekday !== -1) {
        return { ...daysAfter(today, (weekday - today.weekday + 7) % 7), repeats: true };
    }
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
    if (!match) {
        return null;
    }
    const [year, month, day] = match.slice(1).map(Number);
    const real = daysAfter({ year, month, day }, 0);
    return real.month === month && real.day === day ? real : null;
}

function parseTime(text, now = Math.floor(Date.now() / 1000)) {
    const wanted = text.trim().toLowerCase().replace(/\s+/g, " ");
    if (wanted === "now") {
        return now;
    }
    const duration = readDuration(wanted.replace(/^in /, ""));
    if (duration !== null) {
        return now + duration;
    }
    const clock = readClock(wanted.replace(/^at /, ""));
    if (clock) {
        const today = secondsAt({ ...partsOf(now), ...clock });
        return today > now ? today : secondsAt({ ...readDay("tomorrow", now), ...clock });
    }
    const [first, ...rest] = wanted.split(" ");
    const day = readDay(first, now);
    const time = rest.length ? readClock(rest.join(" ").replace(/^at /, "")) : {};
    if (!day || !time) {
        return null;
    }
    const found = secondsAt({ ...day, ...time });
    return day.repeats && found <= now ? secondsAt({ ...daysAfter(day, 7), ...time }) : found;
}

function describeSpan(seconds) {
    const parts = [];
    let left = Math.max(0, Math.floor(seconds));
    for (const [unit, size] of Object.entries(UNIT_SECONDS)) {
        const amount = Math.floor(left / size);
        left %= size;
        if (amount) {
            parts.push(`${amount}${unit}`);
        }
    }
    return parts.slice(0, 2).join(" ") || "0s";
}

function showTime(seconds, style, zone) {
    const { year, month, day, hour, minute, weekday } = partsOf(seconds, zone);
    const clock = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    const shortMonth = MONTHS[month - 1].slice(0, 3);
    const styles = {
        short: `${day} ${shortMonth}, ${clock}`,
        time: clock,
        date: `${day} ${shortMonth} ${year}`,
        day: DAYS[weekday],
        full: `${DAYS[weekday]}, ${day} ${MONTHS[month - 1]} ${year}, ${clock}`
    };
    return Object.hasOwn(styles, style) ? styles[style] : null;
}

function nowSeconds() {
    return Math.floor(Date.now() / 1000);
}

function timeIn(tools, when) {
    tools.tick(TIME_COST);
    const seconds = typeof when === "string" ? parseTime(when.slice(0, 100)) : tools.numberIn(when);
    if (seconds === null || Math.abs(seconds) > FURTHEST) {
        tools.fail("I don't know what time that is, try something like \"in 5m\", \"21:00\" or \"2026-12-25 18:00\"");
    }
    return seconds;
}

function today(tools) {
    tools.tick(TIME_COST);
    const { year, month, day } = partsOf(nowSeconds());
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function formatTime(tools, when, style = "short") {
    const shown = showTime(timeIn(tools, when), tools.textIn(style));
    if (shown === null) {
        tools.fail("format_time can do \"short\", \"time\", \"date\", \"day\" or \"full\"");
    }
    return shown;
}

function inTimezone(tools, when, zone) {
    const seconds = timeIn(tools, when);
    try {
        return showTime(seconds, "short", tools.textIn(zone));
    } catch (error) {
        if (error instanceof RangeError) {
            tools.fail("I don't know that timezone, they look like Europe/London");
        }
        throw error;
    }
}

const fn = (least, most, run) => ({ inputs: [least, most], run });

const TIME_FUNCTIONS = {
    now: fn(0, 0, nowSeconds),
    today: fn(0, 0, today),
    weekday: fn(0, 1, (tools, when = nowSeconds()) => DAYS[partsOf(timeIn(tools, when)).weekday]),
    is_weekend: fn(0, 1, (tools, when = nowSeconds()) => [0, 6].includes(partsOf(timeIn(tools, when)).weekday)),
    time_until: fn(1, 1, (tools, when) => Math.max(0, timeIn(tools, when) - nowSeconds())),
    time_since: fn(1, 1, (tools, when) => Math.max(0, nowSeconds() - timeIn(tools, when))),
    countdown: fn(1, 1, (tools, when) => describeSpan(timeIn(tools, when) - nowSeconds())),
    format_time: fn(1, 2, formatTime),
    in_timezone: fn(2, 2, inTimezone),
    parse_time: fn(1, 1, (tools, text) => {
        tools.tick(TIME_COST);
        return parseTime(tools.textIn(text).slice(0, 100));
    })
};

module.exports = { TIME_FUNCTIONS, readDuration, readClock, partsOf, secondsAt, parseTime };
