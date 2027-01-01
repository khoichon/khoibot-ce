// the !help menu. it only shows up in chats where !mod enablehelpmeu is true,
// otherwise !help keeps doing the old txte. the menu is split into categories, !help lists them
// and !help <category> lists the commands inside one.
//
// every category (and every command) has a level so people only see what they can actually use:
//   "all"     everyone can see
//   "admin"   group admins and trusted users only 
//   "trusted" trusted users only 

const DASH = "\u2010";

const CATEGORIES = [
    {
        name: "ai",
        level: "all",
        commands: [
            { name: "ai", level: "all" },
            { name: "summarise", level: "all" },
        ],
    },
    {
        name: "games",
        level: "all",
        commands: [
            { name: "casino", level: "all" },
            { name: "leaderboard", level: "all" },
            { name: "blackjack", level: "all" },
            { name: "slots", level: "all" },
            { name: "chess", level: "all" },
            { name: "ttt", level: "all" },
            { name: "connect4", level: "all" },
            { name: "rps", level: "all" },
            { name: "wordle", level: "all" },
            { name: "wordchain", level: "all" },
            { name: "numguess", level: "all" },
            { name: "anagram", level: "all" },
            { name: "decrypt", level: "all" },
            { name: "math", level: "all" },
            { name: "hotpotato", level: "all" },
            { name: "minesweeper", level: "all" },
            { name: "crossword", level: "all" },
            { name: "pass", level: "all" },
            { name: "tournament", level: "all" },
            { name: "hangman", level: "all" },
            { name: "trivia", level: "all" },
        ],
    },
    {
        name: "utils",
        level: "all",
        commands: [
            { name: "translate", level: "all" },
            { name: "chineseify", level: "all" },
            { name: "littranslate", level: "all" },
            { name: "tts", level: "all" },
            { name: "ttssearch", level: "all" },
            { name: "ts", level: "all" },
            { name: "tscss", level: "all" },
            { name: "edit", level: "all" },
            { name: "coin", level: "all" },
            { name: "roll", level: "all" },
            { name: "joke", level: "all" },
            { name: "fact", level: "all" },
            { name: "quote", level: "all" },
            { name: "roast", level: "all" },
            { name: "compliment", level: "all" },
            { name: "ship", level: "all" },
            { name: "cat", level: "all" },
            { name: "dog", level: "all" },
            { name: "meme", level: "all" },
            { name: "scp", level: "all" },
            { name: "define", level: "all" },
            { name: "wiki", level: "all" },
            { name: "weather", level: "all" },
            { name: "toimage", level: "all" },
            { name: "togif", level: "all" },
            { name: "tomp3", level: "all" },
            { name: "plane", level: "all" },
            { name: "plot", level: "all" },
            { name: "calc", level: "all" },
            { name: "func", level: "all" },
            { name: "cmd", level: "all" },
            { name: "pfp", level: "all" },
            { name: "whoami", level: "all" },
            { name: "docs", level: "all" },
            { name: "credits", level: "all" },
            { name: "up", level: "all" },
            { name: "down", level: "all" },
            { name: "drunkify", level: "all" },
            { name: "sticker", level: "all" },
            { name: "image", level: "all" },
            { name: "pokemon", level: "all" },
            { name: "qr", level: "all" },
            { name: "flight", level: "all" },
            { name: "song", level: "all" },
        ],
    },
    {
        name: "web",
        level: "all",
        commands: [
            { name: "websearch", level: "all" },
            { name: "news", level: "all" },
            { name: "youtube", level: "all" },
            { name: "reddit", level: "all" },
            { name: "hn", level: "all" },
            { name: "gif", level: "all" },
            { name: "read", level: "all" },
            { name: "tldr", level: "all" },
            { name: "expand", level: "all" },
            { name: "redirects", level: "all" },
            { name: "screenshot", level: "all" },
            { name: "archive", level: "all" },
            { name: "isup", level: "all" },
            { name: "pinghost", level: "all" },
            { name: "dns", level: "all" },
            { name: "whois", level: "all" },
            { name: "ip", level: "all" },
            { name: "github", level: "all" },
            { name: "ytinfo", level: "all" },
            { name: "video", level: "all" },
        ],
    },
    {
        name: "moderation",
        level: "admin",
        commands: [
            { name: "warn", level: "admin" },
            { name: "slowmode", level: "admin" },
            { name: "deletelog", level: "admin" },
            { name: "adminlog", level: "admin" },
            { name: "modlog", level: "admin" },
            { name: "warnings", level: "admin" },
            { name: "unwarn", level: "admin" },
            { name: "ban", level: "admin" },
            { name: "unban", level: "admin" },
            { name: "shush", level: "admin" },
            { name: "unshush", level: "admin" },
            { name: "mute", level: "admin" },
            { name: "unmute", level: "admin" },
            { name: "automute", level: "admin" },
            { name: "autounmute", level: "admin" },
            { name: "execute", level: "admin" },
            { name: "promote", level: "admin" },
            { name: "demote", level: "admin" },
            { name: "delete", level: "admin" },
            { name: "mod", level: "admin" },
        ],
    },
    {
        name: "trusted",
        level: "trusted",
        commands: [
            { name: "enable", level: "trusted" },
            { name: "special", level: "trusted" },
            { name: "blacklist", level: "trusted" },
            { name: "antiban", level: "trusted" },
            { name: "messagedelay", level: "trusted" },
            { name: "messagecooldown", level: "trusted" },
            { name: "groupcooldown", level: "trusted" },
            { name: "bot", level: "trusted" },
            { name: "lockdown", level: "trusted" },
        ],
    },
];

// the longer explanation shown by !help <command>. usage lines are written without the prefix,
// buildHelp adds whatever prefix the bot is using. a command with no entry here just says which category it's in
const DETAILS = {
    ai: {
        about: "Chats with the AI. It follows the group's conversation, and can also draw pictures and write short stories, song lyrics and code. If web search is on for the bot, the start of your question may be sent to its search server.",
        usage: ["ai <prompt>", "ai witt (reply to a picture)", "ai <prompt> -voice [uk, es, fr, ja...] [-local]", "ai imagine <description>", "ai story <idea>", "ai genlyrics <prompt>", "ai gencode <what you want>", "ai model [name]", "ai setpersonality preset <name>"],
    },
    summarise: {
        about: "Summarises some text, a message you reply to, or the last few messages in the group.",
        usage: ["summarise <text>", "summarise <number>", "summarise (as a reply to a message)"],
    },
    casino: {
        about: "Points, ranks and gambling. Everyone has one balance across the whole bot. Game wins and a daily claim earn points, and your points decide your rank from Bronze up to Legend. A moderator turns points on with pointsenabled and gambling with gambleenabled.",
        usage: ["casino", "casino rank [@user]", "casino top", "casino weekly", "casino daily", "casino gamble <amount>", "casino duel @user <amount>", "casino duel accept", "casino give @user <amount>", "casino givepts @user <amount>", "casino givepts <amount> (as a reply)", "casino removepts @user <amount>", "casino removepts <amount> (as a reply)", "casino resetpts @user", "casino resetpts (as a reply)", "casino loan [amount]", "casino repay <amount|all>", "casino invest", "casino invest price <ticker>", "casino invest buy <ticker> <points>", "casino invest sell <ticker> <points|all>", "casino save [points] [time]", "casino withdraw <number>"],
    },
    leaderboard: {
        about: "Who's won the most games, out of the people in this group. Wins count from every group the bot is in. Add a game to see just that one, or weekly for this week only. In a DM it shows your own wins. !top does the same thing.",
        usage: ["leaderboard", "leaderboard <game>", "leaderboard weekly", "leaderboard <game> weekly"],
    },
    blackjack: {
        about: "A round of blackjack against the bot. Reply hit or stand. Needs casino games turned on in the group. With points turned on you can bet points.",
        usage: ["blackjack", "blackjack <bet>", "blackjack hint", "blackjack cancel"],
    },
    slots: {
        about: "Your normal slots game. With points turned on you can bet points.",
        usage: ["slots", "slots <bet>"],
    },
    chess: {
        about: "Chess against another person or the bot. Send moves as plain messages like e4 or Nf3.",
        usage: ["chess", "chess join", "chess ai [easy|medium|hard]", "chess resign", "chess hint", "chess cancel"],
    },
    ttt: {
        about: "Tic-tac-toe against another person or the bot. Send a square from 1 to 9 to play.",
        usage: ["ttt", "ttt join", "ttt ai", "ttt hint", "ttt cancel"],
    },
    connect4: {
        about: "Connect four in a row against another person or the bot. Send a column from 1 to 7 to drop a piece.",
        usage: ["connect4", "connect4 join", "connect4 ai", "connect4 hint", "connect4 cancel"],
    },
    rps: {
        about: "Rock paper scissors against the bot.",
        usage: ["rps <rock|paper|scissors>"],
    },
    wordle: {
        about: "A shared 5 letter wordle for the whole group, with 6 guesses.",
        usage: ["wordle", "wordle <word>", "wordle hint", "wordle cancel"],
    },
    wordchain: {
        about: "Take turns saying a word that starts with the last letter of the one before.",
        usage: ["wordchain", "wordchain hint", "wordchain cancel"],
    },
    minesweeper: {
        about: "Clear the board without hitting a mine, or flag every mine correctly. Anyone can play. Send dig b3 to open a square and flag b3 to mark one.",
        usage: ["minesweeper [easy|medium|hard]", "minesweeper hint", "minesweeper cancel"],
    },
    crossword: {
        about: "A small crossword for the whole group. Answer by number, like 1 across word or 3d word.",
        usage: ["crossword", "crossword hint", "crossword cancel"],
    },
    numguess: {
        about: "Guess the number. The bot says higher or lower.",
        usage: ["numguess [max]", "numguess hint"],
    },
    anagram: {
        about: "Unscramble the word before anyone else does.",
        usage: ["anagram", "anagram hint", "anagram skip"],
    },
    decrypt: {
        about: "A word game for the group, with up to 2 hints per game.",
        usage: ["decrypt", "decrypt hint"],
    },
    math: {
        about: "An arithmetic and algebra game with a time limit, longer for the harder levels. Leave the level out and it picks one at random.",
        usage: ["math [easy|medium|hard|impossible|asian]", "math hint", "math cancel"],
    },
    hotpotato: {
        about: "Pass the potato on before the fuse runs out. Whoever is holding it when it blows up loses. A moderator can switch it off for the group with !mod hotpotatoenabled false.",
        usage: ["hotpotato", "hotpotato cancel"],
    },
    pass: {
        about: "Passes the hot potato to someone, or back if you don't mention anyone.",
        usage: ["pass @user", "pass"],
    },
    tournament: {
        about: "Runs a decrypt or math tournament for the group.",
        usage: ["tournament create [points]", "tournament join", "tournament start [decrypt|math]", "tournament status", "tournament cancel"],
    },
    translate: {
        about: "Translates some text into the language you pick.",
        usage: ["translate <language> <text>", "translate <language> (as a reply to a message)"],
    },
    chineseify: {
        about: "Writes your text in Chinese characters that sound like it, using a built in sound table.",
        usage: ["chineseify <text>", "chineseify (as a reply to a message)"],
    },
    littranslate: {
        about: "Turns Chinese characters into pinyin with tone marks.",
        usage: ["littranslate <chinese text>", "littranslate (as a reply to a message)"],
    },
    tts: {
        about: "Reads text out loud as a voice note with Fish Audio. Pick an accent or language first if you want, otherwise it works out the language itself. Add -local at the end to use the voice on the bot's machine instead, or -nolocal to use Fish Audio when the default has been set to local.",
        usage: ["tts [accent, language or voice id] <text> [-local|-nolocal]", "tts google <text> (uses the Google Translate voice, this one can't go with -local)", "tts listaccents (shows every accent and voice number you can use)", "tts setdefault <local|nolocal> (trusted only, picks which voices are used when you give no flag)", "tts addvoice <name> <fish voice id> (trusted only, saves a Fish Audio voice so tts <name> works everywhere. add the same name again and it becomes name2, name3 and so on)", "tts removevoice <name> (trusted only, removes a voice you added, like bob or bob2)", "tts ja <english text> (english said with a japanese accent, the english is turned into katakana first)", "tts hi <english text> (english said with an indian accent, it is respelled in devanagari first. works the same for ko ch ru ar te ta ml kn gu mr)", "tts es <english text> -translate (the same for es fr de it pt nl id tr vi, these need -translate because they use the normal alphabet)", "tts hi <text> -asis (reads the text as it is with the local piper voice)", "tts (as a reply to a message)"],
    },
    ttssearch: {
        about: "Searches Fish Audio for voices. Reply with a number to get the voice id, then use it with !tts.",
        usage: ["ttssearch <query>", "tts <voice id> <text>"]
    },
    ts: {
        about: "Draws text on a sticker. Run it on its own to see the fonts and options.",
        usage: ["ts [font] <text>", "ts (as a reply to a message)"],
    },
    tscss: {
        about: "Draws text on a sticker with your own css, so it can look however you want. Run it on its own for an example. You can save a default style for yourself.",
        usage: ["tscss <text> | <css>", "tscss <text> [-css <css>] [-bg <background>] [-clr <color>] [-size <number>]", "tscss save <flags>", "tscss reset", "tscss show"]
    },
    edit: {
        about: "Edits an image or sticker with crop, cut, draw and text. Run it on its own for the full help.",
        usage: ["edit grid", "edit"],
    },
    coin: {
        about: "Flips a coin.",
        usage: ["coin"],
    },
    roll: {
        about: "Rolls dice.",
        usage: ["roll [sides]", "roll <count>d<sides>"],
    },
    joke: {
        about: "Sends a random joke.",
        usage: ["joke"],
    },
    fact: {
        about: "Sends a random fact.",
        usage: ["fact"],
    },
    quote: {
        about: "Quotes some text and mentions you.",
        usage: ["quote <text>", "quote (as a reply to a message)"],
    },
    roast: {
        about: "A short, friendly roast. About you if you leave it blank.",
        usage: ["roast @user", "roast <text>", "roast"],
    },
    compliment: {
        about: "A short compliment. About you if you leave it blank.",
        usage: ["compliment @user", "compliment <text>", "compliment"],
    },
    ship: {
        about: "Ships two people or things together and gives their ship name and how compatible they are. The same pair always gets the same score. With one name it ships that with you.",
        usage: ["ship <name>, <name>", "ship @user @user", "ship @user", "ship (as a reply)"],
    },
    define: {
        about: "Looks up the definition of a word.",
        usage: ["define <word>"],
    },
    wiki: {
        about: "Sends a Wikipedia summary.",
        usage: ["wiki <query>"],
    },
    sticker: {
        about: "Turns an image into a sticker, or a video or gif into an animated one. Add -long to keep up to 20 seconds of a video at lower quality. Add 2 to 8 images with sticker add and finish with sticker done for a slideshow.",
        usage: ["sticker", "sticker -long", "sticker add", "sticker done", "sticker cancel"],
    },
    weather: {
        about: "Shows the weather for a place. Add forecast 7 for the next 7 days, or forecast 24 for the next 24 hours.",
        usage: ["weather <location>", "weather forecast 7 <location>", "weather forecast 24 <location>"],
    },
    plot: {
        about: "Plots a maths expression and sends the graph.",
        usage: ["plot <expression>"],
    },
    calc: {
        about: "Works out a maths expression, one per line. It understands π, √, ×, ÷, ^, ! and %, and functions like sqrt, sin, cos and log.",
        usage: ["calc <expression>"],
    },
    func: {
        about: "Defines functions and works them out with exact whole numbers, so recursion like fibonacci works, and ack(m, n) gives the Ackermann function straight away. Put the definitions first and what to work out last, split with ;. It gives up if the answer needs too many steps or gets too big.",
        usage: ["func <definitions>; <expression>"],
    },
    cmd: {
        about: "Makes your own commands and keyword replies for this group in a small language that looks like python. !cmd help shows you how to start, and !cmd pack add examples gives you a bunch to look at. Put the script on the lines under !cmd add, or say what you want with !cmd gen and the AI writes it for you while the pc is on, or tells you if it's something scripts can't do. Reply save to the script it sends back to keep it, or change it first with !cmd gen redo. !cmd aichange does the same for a command that's already here. cmd name: makes !name, on \"word\": goes off when someone says that word, even in look-alike letters, on \"word\" contains: also goes off when it's inside another word, and every \"2h\": or at \"21:00\": goes off by itself. on join:, on leave:, on vote: and on mention: go off when those things happen, and on ping admin: goes off when someone tags a group admin (trusted, member and all work too, or a few of them with commas). Scripts can have their own games, shops, money and levels, ask the AI, make stickers and memes, and set reminders. They can only message you privately if you turn it on with !cmd dms on. Anyone can add or edit them, but only admins or whoever made one can delete it. Admins can also pick who gets to use one with !cmd access, change how long !name commands and keywords wait in the group with !cmd cooldown or wipe them all with !cmd clear. A pack is a bunch of commands you can add in one go. Anyone can make one out of their own commands with !cmd pack make, which gives you a token to share, and admins can add or remove them. !cmd bundle does the same thing as !cmd pack. Put -community at the end of !cmd add, !cmd gen, !cmd import or !cmd pack add to share it with every group in the community. Community admins can also use !cmd copy to give every other group in the community its own copy of a command, or of all of them. It's off until a trusted user turns it on for the whole bot, and after that a moderator can make it admin only with !mod customcommandsenabled false, which covers the whole community if the group shares its settings.",
        usage: ["cmd help [topic or function]", "cmd docs", "cmd add <name> [-community] (script on the next lines)", "cmd gen <name> <what it should do> [-community]", "cmd gen redo <what to change>", "cmd aichange <name> <what to change>", "cmd edit <name> (new script on the next lines)", "cmd del <name>", "cmd clear", "cmd access <name> [everyone|admins|tag <tag>]", "cmd cooldown [<!name commands> <keyword replies>|reset] (in seconds)", "cmd list", "cmd source <name>", "cmd test <name> [message] (tries it without sending or saving anything)", "cmd export <name>", "cmd import <token> [new name] [-community]", "cmd copy <name|all>", "cmd packs", "cmd pack add <name or token> [-community]", "cmd pack remove <name>", "cmd pack make <name> <command> [more commands]", "cmd dms [on|off]"],
    },
    whoami: {
        about: "Shows your phone number, your LID and the group ID.",
        usage: ["whoami"],
    },
    docs: {
        about: "Sends a link to the khoibot docs.",
        usage: ["docs"],
    },
    credits: {
        about: "Shows who gets the credit for the minesweeper and connect 4 games, for youtube, and for picking songs and videos by number.",
        usage: ["credits"],
    },
    up: {
        about: ":eyes: ",
        usage: ["up"],
    },
    down: {
        about: ":eyes: ",
        usage: ["down"],
    },
    drunkify: {
        about: "Turns your text into slurred drunk talk.",
        usage: ["drunkify <text>"],
    },
    cat: {
        about: "Sends a random cat photo.",
        usage: ["cat"],
    },
    dog: {
        about: "Sends a random dog photo.",
        usage: ["dog"],
    },
    meme: {
        about: "Sends a random meme.",
        usage: ["meme"],
    },
    scp: {
        about: "Looks up an SCP Foundation entry by its number and sends its name, object class, containment procedures, the start of its description and a link.",
        usage: ["scp <number>"],
    },
    plane: {
        about: "Searches for plane photos.",
        usage: ["plane [keywords]"],
    },
    pfp: {
        about: "Looks up someone's profile picture.",
        usage: ["pfp <number>"],
    },
    websearch: {
        about: "Searches the web and sends the top results.",
        usage: ["websearch <query>"],
    },
    news: {
        about: "Searches the news and sends the top headlines. Leave it blank for world news.",
        usage: ["news [topic]"],
    },
    youtube: {
        about: "Finds YouTube videos and sends the links.",
        usage: ["youtube <query>"],
    },
    reddit: {
        about: "Searches Reddit and sends the top posts.",
        usage: ["reddit <query>"],
    },
    hn: {
        about: "Sends the Hacker News front page, or searches the stories if you give it something to look for.",
        usage: ["hn [query]"],
    },
    gif: {
        about: "Finds a gif and sends it. If the bot can't convert it, you get the link instead.",
        usage: ["gif <query>"],
    },
    read: {
        about: "Reads a web page and sends back the text from it.",
        usage: ["read <link>"],
    },
    tldr: {
        about: "Summarises a web page for you.",
        usage: ["tldr <link>"],
    },
    expand: {
        about: "Follows a short link and tells you where it goes.",
        usage: ["expand <link>"],
    },
    redirects: {
        about: "Shows every hop/transfers a link takes before it lands.",
        usage: ["redirects <link>"],
    },
    screenshot: {
        about: "Takes a screenshot of a web page and sends it.",
        usage: ["screenshot <link>"],
    },
    archive: {
        about: "Looks for the closest saved copy of a page on the Wayback Machine.",
        usage: ["archive <link>"],
    },
    isup: {
        about: "Checks if a site is up and how fast it answers.",
        usage: ["isup <site>"],
    },
    pinghost: {
        about: "Times a connection to a host on port 443, then 80.",
        usage: ["pinghost <host>"],
    },
    dns: {
        about: "Looks up the dns records for a domain. A is the default.",
        usage: ["dns <domain> [A|AAAA|MX|NS|TXT|CNAME|SOA]"],
    },
    whois: {
        about: "Looks up who registered a domain and when.",
        usage: ["whois <domain>"],
    },
    ip: {
        about: "Shows roughly where an ip address or a domain is and who runs it.",
        usage: ["ip <address or domain>"],
    },
    github: {
        about: "Shows a GitHub user or a repo.",
        usage: ["github <user>", "github <user>/<repo>"],
    },
    image: {
        about: "Searches for an image and sends it.",
        usage: ["image <query>"],
    },
    pokemon: {
        about: "Shows a pokemon, by name or number. Typos are fine, and forms work too, like alolan vulpix, mega charizard x or charizard gmax. Add shiny for the shiny artwork.",
        usage: ["pokemon <name or number>", "pokemon shiny <name>", "pokemon alolan <name>"],
    },
    qr: {
        about: "Makes a qr code from some text or a link.",
        usage: ["qr <text or link>"],
    },
    flight: {
        about: "Shows the usual route for a flight number, not the live status.",
        usage: ["flight <flight number>"],
    },
    song: {
        about: "Sends a song as an mp3 (30 minutes and 50 MB max). Give it some words and it lists 5 youtube matches, then just reply with a number from 1 to 5 (no command) or cancel, or give it a youtube, instagram or tiktok link. Add a number like -192 at the end to pick the quality in kbps. A mod can turn it off with !mod downloadsenabled.",
        usage: ["song <youtube, instagram or tiktok link, or search> [-64|-96|-128|-160|-192|-256|-320]"],
    },
    warn: {
        about: "Gives someone a warning.",
        usage: ["warn <@user|number> <reason>"],
    },
    modlog: {
        about: "Lists who has warnings or a shush. Add a person to see every moderation action on them.",
        usage: ["modlog", "modlog <@user|number>"],
    },
    warnings: {
        about: "Lists warnings with the reason, who gave it and when. Add a person to see just theirs.",
        usage: ["warnings", "warnings <@user|number>"],
    },
    unwarn: {
        about: "Takes a warning off someone. Add all to clear them.",
        usage: ["unwarn <@user|number> [all]", "unwarn <@user|number> warnnumber <number>"],
    },
    ban: {
        about: "Makes the bot ignore someone in this group, for a set time if you want. Leave the time out for no end. A time looks like 10min, 2h, 1h30min or 30d.",
        usage: ["ban [@user|number] [duration]"],
    },
    unban: {
        about: "Lets the bot listen to someone again.",
        usage: ["unban [@user|number]"],
    },
    shush: {
        about: "Deletes everything someone sends until you unshush them, for a set time if you want. A reason is needed. Leave the time out for no end. A time looks like 10min, 2h, 1h30min or 30d.",
        usage: ["shush [duration] <@user|number> <reason>"],
    },
    unshush: {
        about: "Stops deleting someone's messages.",
        usage: ["unshush <@user|number>"],
    },
    mute: {
        about: "Locks the group so only admins can talk, for a set time if you want. Leave the time out for no end. A time looks like 10min, 2h, 1h30min or 30d.",
        usage: ["mute [duration]"],
    },
    unmute: {
        about: "Unlocks the group.",
        usage: ["unmute"],
    },
    automute: {
        about: "Mutes the group on a schedule.",
        usage: ["automute <once|all> <HH:MM>", "automute off"],
    },
    autounmute: {
        about: "Unmutes the group on a schedule.",
        usage: ["autounmute <once|all> <HH:MM>", "autounmute off"],
    },
    execute: {
        about: "Kicks someone out of the group.",
        usage: ["execute <@user|number>"],
    },
    promote: {
        about: "Makes people group admins. List as many as you like, up to 10 at a time. The bot has to be an admin.",
        usage: ["promote <@user|number>", "promote @user @user @user", "promote (as a reply)"],
    },
    demote: {
        about: "Takes group admin away from people. List as many as you like, up to 10 at a time. The bot has to be an admin, and the group owner can't be demoted.",
        usage: ["demote <@user|number>", "demote @user @user @user", "demote (as a reply)"],
    },
    delete: {
        about: "Deletes the last few messages in the group, whoever sent them. Reply to a message with it to delete just that one. The bot has to be an admin to delete other people's messages, but it can always delete its own.",
        usage: ["delete <1-100>", "delete (as a reply)"],
    },
    mod: {
        about: "Changes the settings for this group.",
        usage: ["mod <setting> <value>"],
    },
    enable: {
        about: "Turns the bot on in a group. To get it into a new one: 1. Add the bot's number to the group yourself, same as adding anyone else. 2. Get a trusted user to send !enable in that group, it ignores everyone who isn't trusted until then. If you can't add it yourself, a trusted user can send !special join <invite link> to do step 1 for you.",
        usage: ["enable", "enable <group name|id>", "disable", "disable <group name|id>"],
    },
    special: {
        about: "Trusted extras, like adding someone to the group, force banning a number or stopping every deletion that's still waiting.",
        usage: ["special addmember <number>", "special forceban <add|remove|list> [number]", "special sendmessage <group id|name> <message>", "special stopdeletions", "special resetaimodel [model]"],
    },
    blacklist: {
        about: "Trusted only. Each group has its own blacklist, and a number on it gets kicked as soon as they join that group (the bot has to be admin). Run it in the group you mean.",
        usage: ["blacklist list", "blacklist add <number>", "blacklist remove <number>"],
    },
    antiban: {
        about: "Shows the anti-ban status and lets you change the rate limits.",
        usage: ["antiban", "antiban banrisk", "antiban reset"],
    },
    messagedelay: {
        about: "Changes how long the bot waits before sending a message. The switch gap is the extra wait when the next message is for a different chat than the last one.",
        usage: ["messagedelay set <min> <max>", "messagedelay reset", "messagedelay switch <min> <max>", "messagedelay switch off", "messagedelay switch reset"],
    },
    messagecooldown: {
        about: "Changes how long people wait between commands.",
        usage: ["messagecooldown <normal> <heavy>", "messagecooldown <on|off>"],
    },
    groupcooldown: {
        about: "Gives this group its own command cooldown instead of the normal one from messagecooldown.",
        usage: ["groupcooldown <normal> <heavy>", "groupcooldown off", "groupcooldown reset"],
    },
    bot: {
        about: "Stops or resumes all sending from the bot.",
        usage: ["bot on", "bot off"],
    },
    lockdown: {
        about: "Holds the ban risk at 100 and ignores everyone who isn't trusted. Trusted users can still use everything except !shush, !mute and !warn, which are paused along with scheduled mutes and automatic warnings. A group that's already muted stays muted (a timed mute can still run out), but anyone who's shushed can talk until it ends. Easter eggs and welcome messages are off, and the casino stays closed for a week after it ends.",
        usage: ["lockdown", "lockdown on", "lockdown off"],
    },
    ytinfo: {
        about: "Shows the title, channel, length and views of a youtube link.",
        usage: ["ytinfo <youtube link>"],
    },
    video: {
        about: "Sends a youtube, instagram or tiktok video as an mp4 (10 minutes and 40 MB max, and youtube videos are 480p unless you add a quality like -720 at the end). Give it a link, or some words and it lists 5 matches, then just reply with a number from 1 to 5 (no command) or cancel. A mod can turn it off with !mod downloadsenabled.",
        usage: ["video <youtube, instagram or tiktok link, or search> [-144|-240|-360|-480|-720|-1080]"],
    },
    toimage: {
        about: "Turns a sticker into a normal picture.",
        usage: ["toimage (reply to a sticker)"],
    },
    togif: {
        about: "Turns an animated sticker or a short video into a gif.",
        usage: ["togif (reply to an animated sticker or video)"],
    },
    tomp3: {
        about: "Pulls the sound out of a video or voice note as an mp3.",
        usage: ["tomp3 (reply to a video or voice note)"],
    },
    slowmode: {
        about: "Makes people wait a bit between messages in this group.",
        usage: ["slowmode <seconds>", "slowmode off", "slowmode"],
    },
    deletelog: {
        about: "Shows the last messages people deleted or edited in this group, with the original text. It only remembers what happened since the bot last started.",
        usage: ["deletelog", "deletelog <1-25>"],
    },
    adminlog: {
        about: "Shows who was made admin or removed as admin in this group lately, and who did it. If the group is in a community, changes to the community's admins are in there too.",
        usage: ["adminlog", "adminlog <1-25>"],
    },
    hangman: {
        about: "Guess the word one letter at a time. Six wrong guesses and you lose.",
        usage: ["hangman", "hangman hint", "hangman cancel"],
    },
    trivia: {
        about: "A multiple choice question. Answer with A to D, a wrong answer puts you out.",
        usage: ["trivia", "trivia hint"],
    },
};

// the text for !help <command>, or null when there's no write up for it yet
function commandDetails(name, prefix) {
    const details = DETAILS[name];
    if (!details) return null;

    const usage = details.usage.map((line) => `${DASH} ${prefix}${line}`);
    return `*${prefix}${name}*\n\n${details.about}\n\nUsage:\n${usage.join("\n")}`;
}

// trusted people can see everything, admins can see admin and all, everyone else just "all"
function canSee(level, { trusted, groupAdmin }) {
    if (level === "all") return true;
    if (level === "admin") return Boolean(trusted || groupAdmin);
    return Boolean(trusted);
}

function visibleCategories(who) {
    return CATEGORIES.filter((category) => canSee(category.level, who));
}

function categoryOf(name, who) {
    return visibleCategories(who).find((item) => item.commands.some((command) => command.name === name && canSee(command.level, who)));
}

function categoryList(who, prefix) {
    const lines = visibleCategories(who).map((category) => `${DASH} ${category.name}`);
    return `${lines.join("\n")}\n\n_Use ${prefix}help <category> to see what's in one._`;
}


// how many single character edits it takes to turn one word into the other, so typos still get caught
function editDistance(a, b) {
    const row = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i++) {
        let diagonal = row[0];
        row[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const above = row[j];
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + cost);
            diagonal = above;
        }
    }
    return row[b.length];
}

function suggestions(query, who, prefix) {
    if (!query) return [];

    const typoLimit = query.length <= 4 ? 1 : 2;
    const options = [];
    for (const category of visibleCategories(who)) {
        options.push({ name: category.name, text: `${prefix}help ${category.name}` });
        for (const command of category.commands) {
            if (canSee(command.level, who)) {
                options.push({ name: command.name, text: `${prefix}${command.name}` });
            }
        }
    }

    const scored = [];
    for (const option of options) {
        const distance = editDistance(query, option.name);
        let rank = null;
        if (option.name.startsWith(query)) rank = 0;
        else if (option.name.includes(query)) rank = 1;
        else if (distance <= typoLimit) rank = 2;
        if (rank !== null) scored.push({ ...option, rank, distance });
    }

    scored.sort((a, b) => a.rank - b.rank || a.distance - b.distance);
    return [...new Set(scored.map((option) => option.text))].slice(0, 3);
}

function buildHelp(argument, who, prefix = "!") {
    const wanted = String(argument || "").trim().toLowerCase();

    if (!wanted) {
        return `*Help menu*\n\n${categoryList(who, prefix)}`;
    }

    const category = visibleCategories(who).find((item) => item.name === wanted);
    if (!category) {
        // people type !help ttt or !help messagecool, so look for a command before giving up
        const query = wanted.startsWith(prefix) ? wanted.slice(prefix.length) : wanted;
        const owner = categoryOf(query, who);
        if (owner) {
            return commandDetails(query, prefix) || `${prefix}${query} is in the *${owner.name}* category, use ${prefix}help ${owner.name} to see the rest.`;
        }

        const maybe = suggestions(query, who, prefix);
        if (maybe.length) {
            return `Did you mean ${maybe.join(" or ")}?`;
        }

        return `There's no category called "${wanted}".\n\n${categoryList(who, prefix)}`;
    }

    const names = category.commands
        .filter((command) => canSee(command.level, who))
        .map((command) => `${DASH} ${prefix}${command.name}`);

    return `*${category.name}*\n\n${names.join("\n")}`;
}

const MOD_SETTINGS = [
    "test - Check whether the bot is a group admin",
    "antibadword <true|false>",
    "antibadwordsay <true|false>",
    "antibadwordreport <true|false>",
    "badwordlog <silent|info|debug>",
    "badwordthreshold <0.5-0.99|default> (trusted only)",
    "welcomeenabled <true|false>",
    "welcomemsg <string>",
    "gamesenabled <true|false>",
    "communitywide <true|false>",
    "local [setting] [off]",
    "casinoenabled <true|false>",
    "pointsenabled <true|false>",
    "gambleenabled <true|false>",
    "hotpotatoenabled <true|false>",
    "customcommandsenabled <true|false>",
    "downloadsenabled <true|false>",
    "trustedonly <true|false>",
    "aienabled <true|false>",
    "antispam <true|false>",
    "spamaction <delete|warn|shush> [duration]",
    "spammessages <2-50|default>",
    "spamseconds <2-120|default>",
    "spamcounts <all|messages|stickers|media>",
    "kickshushspammers <on|off|2-100>",
    "raidmode <on|off>",
    "disablelinking <true|false>",
    "disablelinkingsay <true|false>",
    "linkaction <delete|notify|shush|ban|kick> [duration]",
    "linkblocklist <add|remove|clear> <domain>",
    "linkwhitelist <add|remove|clear> <domain>",
    "linkexempt <true|false>",
    "warnenabled <true|false>",
    "warntrusted <true|false>",
    "warnlimit <1-20>",
    "warnaction <kick|ban|shush|notify [duration]>",
    "warnexpiry <0-365>",
    "warncurses <0-50>",
    "warncursestime <1-60>",
    "edgypresetenabled <true|false>",
    "gametimer <10-3600 seconds|off>",
    "helpmenuenabled <true|false>",
    "menudeletetime <0|15-60>",
];

function modSettings(customCommands) {
    return MOD_SETTINGS.filter(line => customCommands || !line.startsWith("customcommandsenabled"));
}

module.exports = { buildHelp, categoryOf, CATEGORIES, DETAILS, modSettings };
