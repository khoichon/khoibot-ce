const AFTER = {
    summarise: { every: 30, lines: ["tl;dr, you could have scrolled up."] },
    translate: { every: 100, lines: ["(translated, don't ask me again)"] },
    ttssearch: { every: 100, lines: ["i hope that voice is worth it."] },
    casino: { every: 100, lines: ["the house always wins, eventually."] },
    tscss: { every: 100, lines: ["css is my love language. <3"] },
    edit: { every: 100, lines: ["nice edit! i've seen worse."] },
    sticker: { every: 100, lines: ["the sticker is now stuck. what have you done."] },
    animsticker: { every: 100, lines: ["it moves. you're welcome."] },
    drunkify: { every: 20, lines: ["...hic."] },
    quote: { every: 50, lines: ["(quote not verified)"] },
    compliment: { every: 20, lines: ["and another one."] },
    wiki: { every: 100, lines: ["i ~did not~ read the whole article."] },
    slots: { every: 100, lines: ["the slot machine approves"] },
    joke: { every: 100, lines: ["i'll be here all week, unfortunately. i have no choice."] },
    fact: { every: 100, lines: ["this fact is not legally binding."] },
    cat: { every: 100, lines: ["the cat is not impressed."] },
    dog: { every: 100, lines: ["whose a good doggy?"] },
    meme: { every: 100, lines: ["this is the one."] },
    calc: { every: 100, lines: ["the numbers have been crunched."] },
    func: { every: 100, lines: ["a function, a function everywhere."] },
    docs: { every: 50, lines: ["yes, there are docs. no, nobody reads them. (why does a bot even have docs???)"] },
    plane: { every: 100, lines: ["plane facts: it flies, if you didn't already know"] },
    websearch: { every: 100, lines: ["i searched so you don't have to :)"] },
    news: { every: 100, lines: ["it's all bad because of *someone*. have a nice day."] },
    youtube: { every: 100, lines: ["the algorithm sends its regards."] },
    reddit: { every: 100, lines: ["the comments are not recommended."] },
    hn: { every: 100, lines: ["somewhere, a founder just cried."] },
    gif: { every: 100, lines: ["it's pronounced gif."] },
    read: { every: 100, lines: ["i read the whole thing, mostly."] },
    tldr: { every: 50, lines: ["too long, did not care."] },
    expand: { every: 100, lines: ["short links are a trust fall."] },
    redirects: { every: 100, lines: ["so many hops. so little time."] },
    screenshot: { every: 100, lines: ["say cheese."] },
    archive: { every: 100, lines: ["the internet remembers everything."] },
    pinghost: { every: 100, lines: ["pong."] },
    dns: { every: 100, lines: ["it's always dns."] },
    whois: { every: 100, lines: ["the registrar knows."] },
    ip: { every: 100, lines: ["your ip address is somewhere out there."] },
    image: { every: 100, lines: ["no stock photos were harmed."] },
    ytinfo: { every: 100, lines: ["a perfectly good video."] },
    toimage: { every: 100, lines: ["converted, don't ask me again."], group: "convert" },
    togif: { every: 100, lines: ["converted, don't ask me again."], group: "convert" },
    tomp3: { every: 100, lines: ["converted, don't ask me again."], group: "convert" },
    credits: { every: 20, lines: ["and you, for reading the credits."] },
    unwarn: { every: 100, lines: ["forgiven, but not forgotten."], staff: true },
    unban: { every: 100, lines: ["back from the void."], staff: true },
    unshush: { every: 100, lines: ["the silence is over."], staff: true },
    mute: { every: 100, lines: ["shh."], staff: true },
    unmute: { every: 100, lines: ["go on, spam the chat."], staff: true },
    automute: { every: 100, lines: ["scheduled silence. very civilised."], staff: true },
    delete: { every: 25, lines: ["poof! like it never happened."], staff: true },
    mod: { every: 200, lines: ["settings saved, i'll pretend to care."], staff: true },
    special: { every: 100, lines: ["the plot thickens."], staff: true },
    blacklist: { every: 100, lines: ["do not pass go."], staff: true },
    antiban: { every: 100, lines: ["the bot is safe. unlike its creator's sleep schedule."], staff: true },
    messagedelay: { every: 100, lines: ["patience is a virtue."], staff: true },
    messagecooldown: { every: 100, lines: ["chill."], staff: true },
    bot: { every: 100, lines: ["going quiet. (not really)"], staff: true },
    lockdown: { every: 100, lines: ["battening down the hatches."], staff: true },
    slowmode: { every: 100, lines: ["slow and steady wins the race"], staff: true },
    deletelog: { every: 100, lines: ["the evidence is always there."], staff: true }
};

const EVENTS = {
    isup: { every: 100, line: "it's not you, it's up." },
    wordchain: { every: 50, line: "what a word." },
    tttdraw: { line: "a strange game. the only winning move is not to play." },
    connect4bot: { line: "four in a row, i counted." },
    rpsdraws: { line: "great minds think alike." },
    wordleone: { line: "...are you cheating?" },
    minesweeper: { line: "it happens to the best of us." },
    crossword: { line: "that's a wrap." },
    numguessone: { line: "you are psychic. report to the lab." },
    anagramfast: { line: "faster than my creator!" },
    decryptclean: { line: "no hints. respect. \u{1FAE1}" },
    mathfast: { line: "calculator detected. bad." },
    potato: { every: 5, line: "the potato has chosen..." },
    passbot: { line: "i don't want it. you keep it." },
    tournament: { line: "may the best fingers win." },
    hangmanlose: { line: "the man is fine, he was a stick figure after all." },
    trivia: { line: "~close.~ not close." },
    chessbot: { line: "gg. i had a database." },
    modlogempty: { line: "peaceful. suspiciously peaceful." },
    trustself: { line: "self-trust is acceptable." },
    rollstreak: { line: "suspicious." },
    houseamused: { every: 100, line: "the house is not amused." },
    promote: { every: 15, line: "with great power comes great responsibility." },
    demote: { every: 15, line: "and they're back to being a nobody." },
    promotemany: { line: "if everyone's an admin, nobody is." },
    demotemany: { line: "wow, a mass demotion, how's the power feeling." }
};

const SELF = {
    warn: "i accept this warning, but i'm still not changing.",
    mute: "i can mute myself. watch.",
    ban: "you can't ban me, i'm not even a real person.",
    execute: "you can't ban me, i'm not even a real person.",
    promoteself: "nice try.",
    demoteowner: "khoichon will kill me, so no i won't."
};

const PLAIN_HELP = {
    original: "What if I just... don't?",
    pool: [
        "still just don't.",
        "what if i just... didn't, again?",
        "ask someone else.",
        "the menu is on break.",
        "help is not on the way."
    ],
    persistent: "you're persistent, but i still won't.",
    voice: "what if i just... don't?"
};

const HOLIDAY_NAMES = {
    newyear: "new year",
    cny: "chinese new year",
    harirayaputhasa: "hari raya puasa",
    harirayahaji: "hari raya haji",
    goodfriday: "good friday",
    easter: "easter",
    labour: "labour day",
    vesak: "vesak day",
    nationalday: "national day",
    deepavali: "deepavali",
    christmas: "christmas"
};

const BLACKJACK_SEVERE = "the house is severely not amused. i suggest you come back when they've forgotten your face";

const UNTRUST_LINES = [
    "you can't fire yourself, you're the only one here.",
    "don't you dare fire yourself"
];

module.exports = { AFTER, EVENTS, SELF, PLAIN_HELP, HOLIDAY_NAMES, UNTRUST_LINES, BLACKJACK_SEVERE };
