const { createHash } = require("node:crypto");
const { hasSlur, hasPorn, hasSwear } = require("./moderation.js");
const { randomInt, newDeck, cardValue: valueOf, RPS_CHOICES, RPS_BEATS } = require("./games.js");
const { shipScore } = require("./extras.js");

const DICE = /^(\d{0,3})d(\d{1,4})(?:([+-])(\d{1,4}))?$/;
const EMOJI = /^(?=.*[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3])[^\s\p{L}]{1,16}$/u;
const LETTERS_PER_LINE = 7;
const MOST_LETTERS = 21;

const CARD = /^(A|[2-9]|10|J|Q|K)[♠♥♦♣]$/;

const EIGHTBALL = [
    "Yes.", "Definitely.", "Looks like it.", "I'd bet on it.", "Without a doubt.", "Yeah, go for it.", "Signs point to yes.",
    "Maybe.", "Ask me again later.", "I'm not telling you that.", "Hard to say.", "Depends on your mood.",
    "No.", "Nope, not a chance.", "I wouldn't count on it.", "Very doubtful.", "My sources say no.", "In your dreams."
];

const FORTUNES = [
    "Something good is coming, probably food.",
    "You'll find what you lost in the last place you look.",
    "A nap will fix more than you think.",
    "Someone in this chat is about to surprise you.",
    "Your phone battery will outlive your patience today.",
    "Good luck is on the way, but it's stuck in traffic.",
    "Say yes to the next snack you're offered.",
    "You'll laugh at something dumb before the day ends.",
    "An old friend is thinking about you.",
    "Drink some water and your luck will improve.",
    "The thing you're putting off only takes ten minutes.",
    "Today is a good day to leave someone on read.",
    "You'll win an argument you didn't need to have.",
    "Big changes are coming. Small ones too.",
    "Trust your gut, unless it's just hungry.",
    "Tomorrow will be better if you sleep tonight."
];

const MIXES = ["🤡", "👻", "🐸", "🦄", "🐲", "👽", "🤖", "🎃", "🦖", "🐙", "🌋", "🌈", "🍕", "🧃", "💎", "🪩", "🚀", "🧨", "🫠", "🥸", "🤠", "🥶", "🦆", "🧌"];

const FONT = {
    A: "25755", B: "65656", C: "34443", D: "65556", E: "74647", F: "74644", G: "34553", H: "55755", I: "72227",
    J: "11152", K: "55655", L: "44447", M: "57755", N: "75555", O: "25552", P: "65644", Q: "25563", R: "65655",
    S: "34216", T: "72222", U: "55557", V: "55552", W: "55775", X: "55255", Y: "55222", Z: "71247",
    0: "75557", 1: "26227", 2: "71747", 3: "71717", 4: "55711", 5: "74717", 6: "74757", 7: "71222", 8: "75757", 9: "75717",
    " ": "00000", "!": "22202", "?": "71202", ".": "00002", "-": "00700", "+": "02720"
};

const fn = (least, most, run) => ({ inputs: [least, most], run });
const pick = list => list[randomInt(0, list.length - 1)];

function numberFor(text) {
    return createHash("md5").update(text).digest().readUInt32BE(0);
}

function nameIn(tools, value) {
    return tools.show(value).toLowerCase().trim() || tools.fail("that needs a name or some text");
}

function dice(tools, sides = 6, amount) {
    const most = tools.wholeIn(sides);
    if (most < 2 || most > 10000) {
        tools.fail("a dice can have 2 to 10000 sides");
    }
    if (amount === undefined) {
        return randomInt(1, most);
    }
    if (tools.wholeIn(amount) < 1 || amount > 100) {
        tools.fail("you can throw 1 to 100 dice at once");
    }
    return Array.from({ length: Number(amount) }, () => randomInt(1, most));
}

function roll(tools, text) {
    const match = DICE.exec(tools.textIn(text).slice(0, 50).toLowerCase().replace(/\s/g, ""));
    if (!match) {
        tools.fail("roll needs something like \"2d6\" or \"d20+3\"");
    }
    const [, amount, sides, sign, extra] = match;
    const thrown = dice(tools, Number(sides), Number(amount || 1)).reduce((sum, value) => sum + value, 0);
    return thrown + (sign === "-" ? -1 : 1) * Number(extra || 0);
}

function rps(tools, choice) {
    const picked = tools.textIn(choice).trim().toLowerCase();
    if (!Object.hasOwn(RPS_CHOICES, picked)) {
        tools.fail("rps needs rock, paper or scissors");
    }
    const mine = pick(Object.keys(RPS_BEATS));
    const yours = RPS_CHOICES[picked];
    if (mine === yours) {
        return [mine, "tie"];
    }
    return [mine, RPS_BEATS[yours] === mine ? "win" : "lose"];
}

function asciiArt(tools, value) {
    const text = tools.textIn(value).trim().toUpperCase();
    if (!text || text.length > MOST_LETTERS || [...text].some(char => !Object.hasOwn(FONT, char))) {
        tools.fail(`ascii_art needs 1 to ${MOST_LETTERS} plain letters or numbers`);
    }
    tools.drawn = (tools.drawn || "") + text;
    tools.tick(200 + tools.drawn.length * 10);
    if ([text, tools.drawn].some(drawn => hasSlur(drawn) || hasPorn(drawn) || hasSwear(drawn))) {
        tools.fail("ascii_art can't draw that");
    }
    const blocks = [];
    for (let start = 0; start < text.length; start += LETTERS_PER_LINE) {
        const letters = [...text.slice(start, start + LETTERS_PER_LINE)];
        const rows = [0, 1, 2, 3, 4].map(row => letters
            .map(letter => Number(FONT[letter][row]).toString(2).padStart(3, "0"))
            .join("0")
            .replace(/0/g, " ")
            .replace(/1/g, "█")
            .trimEnd());
        blocks.push(rows.join("\n"));
    }
    return `\`\`\`${blocks.join("\n\n")}\`\`\``;
}

function emojiMix(tools, first, second) {
    const pair = [first, second].map(value => tools.textIn(value).trim());
    if (pair.some(emoji => !EMOJI.test(emoji))) {
        tools.fail("emoji_mix needs two emojis");
    }
    return MIXES[numberFor(pair.sort().join("|")) % MIXES.length];
}

function freshDeck() {
    return newDeck().map(({ rank, suit }) => rank + suit);
}

function cardValue(tools, card) {
    const rank = CARD.exec(tools.textIn(card).trim())?.[1];
    if (!rank) {
        tools.fail("card_value needs a card, like \"K♠\"");
    }
    return valueOf({ rank });
}

const FUN_FUNCTIONS = {
    dice: fn(0, 2, dice),
    roll: fn(1, 1, roll),
    coinflip: fn(0, 0, () => pick(["heads", "tails"])),
    card_value: fn(1, 1, cardValue),
    eightball: fn(1, 1, (tools, question) => (tools.textIn(question).trim() ? pick(EIGHTBALL) : tools.fail("eightball needs a question"))),
    ship: fn(2, 2, (tools, first, second) => shipScore(nameIn(tools, first), nameIn(tools, second))),
    rate: fn(1, 1, (tools, value) => numberFor(`rate|${nameIn(tools, value)}`) % 11),
    fortune: fn(0, 0, () => pick(FORTUNES)),
    rps: fn(1, 1, rps),
    ascii_art: fn(1, 1, asciiArt),
    emoji_mix: fn(2, 2, emojiMix)
};

module.exports = { FUN_FUNCTIONS, freshDeck };
