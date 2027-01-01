const { EXAMPLES } = require("./scriptpacks.js");

const DASH = "\u2010";
const GUIDE_EXAMPLES = ["ex_args", "ex_contains", "ex_access", "ex_stats", "ex_schedule", "ex_ship", "ex_rps", "ex_economy"];

const FUNCTION_DOCS = {
    messages: {
        reply: ["reply(text)", "answers the message", "reply(\"hi\")"],
        reply_to: ["reply_to(msg, text)", "answers a certain message", "reply_to(message, \"nice\")"],
        react: ["react(emoji)", "reacts to the message", "react(\"🔥\")"],
        edit_own: ["edit_own(msg, text)", "changes a message a script sent", "edit_own(reply(\"wait\"), \"done\")"],
        delete_own: ["delete_own(msg)", "deletes a message a script sent", "delete_own(reply(\"oops\"))"],
        pin: ["pin(msg)", "pins a message for a week, the bot has to be an admin", "pin(message)"],
        send_poll: ["send_poll(question, options)", "sends a poll with 2 to 12 options", "send_poll(\"Lunch?\", [\"rice\", \"noodles\"])"],
        poll_results: ["poll_results(poll)", "how many votes each option has, as a dict", "poll_results(send_poll(\"Lunch?\", [\"rice\", \"noodles\"]))"],
        quote_text: ["quote_text()", "what the message they replied to says", "reply(quote_text() or \"nothing\")"],
        quoted_sender: ["quoted_sender()", "who sent the message they replied to", "reply(quoted_sender())"],
        has_media: ["has_media()", "True if there's a picture, video, sticker, voice note or file", "reply(has_media())"],
        media_type: ["media_type()", "image, video, gif, sticker, voice, audio or file", "reply(media_type())"],
        run: ["run(command)", "runs one of the bot's own commands", "run(\"!coin\")"]
    },
    people: {
        name: ["name(user)", "their name", "reply(name(caller))"],
        mention: ["mention(user)", "tags them", "reply(f\"hey {mention(caller)}\")"],
        is_admin: ["is_admin(user)", "True if they're a group admin", "reply(is_admin(caller))"],
        is_trusted: ["is_trusted(user)", "True if the bot trusts them", "reply(is_trusted(caller))"],
        msg_count: ["msg_count(user)", "how many messages they've sent here", "reply(msg_count(caller))"],
        last_seen: ["last_seen(user)", "when they last said something, or None", "reply(format_time(last_seen(caller) or now()))"],
        joined_at: ["joined_at(user)", "when they joined, or None if the bot missed it", "reply(format_time(joined_at(caller) or now()))"],
        members: ["members()", "everyone in the group", "reply(len(members()))"],
        member_count: ["member_count()", "how many people are in the group", "reply(member_count())"],
        random_member: ["random_member()", "someone random from the group", "reply(f\"{random_member()} is it\")"],
        top_chatters: ["top_chatters(n)", "who talks the most, with their message counts", "reply(top_chatters(3))"],
        online_guess: ["online_guess()", "whoever said something in the last 10 minutes", "reply(online_guess())"],
        group_name: ["group_name()", "what the group is called", "reply(group_name())"],
        group_id: ["group_id()", "the group's id, for send_to", "reply(group_id())"]
    },
    tags: {
        add_tag: ["add_tag(user, tag)", "gives someone a tag", "add_tag(caller, \"Knight\")"],
        remove_tag: ["remove_tag(user, tag)", "takes a tag away", "remove_tag(caller, \"Knight\")"],
        has_tag: ["has_tag(user, tag)", "True if they have it", "reply(has_tag(caller, \"Knight\"))"],
        tags: ["tags(user)", "all of their tags", "reply(tags(caller))"],
        tagged: ["tagged(tag)", "everyone with that tag", "reply(tagged(\"Knight\"))"]
    },
    saving: {
        get_user: ["get_user(key, default, user)", "something you saved for a person", "reply(get_user(\"cookies\", 0))"],
        set_user: ["set_user(key, value, user)", "saves something for a person", "set_user(\"wins\", 5)"],
        delete_user: ["delete_user(key, user)", "forgets it again", "delete_user(\"points\")"],
        get_group: ["get_group(key, default)", "something you saved for the group", "reply(get_group(\"topic\", \"none\"))"],
        set_group: ["set_group(key, value)", "saves something for the group", "set_group(\"topic\", \"food\")"],
        delete_group: ["delete_group(key)", "forgets it again", "delete_group(\"topic\")"],
        get_community: ["get_community(key, default)", "something you saved for the whole community", "reply(get_community(\"wins\", 0))"],
        set_community: ["set_community(key, value)", "saves something for the whole community", "set_community(\"wins\", 1)"],
        delete_community: ["delete_community(key)", "forgets it again", "delete_community(\"wins\")"]
    },
    asking: {
        ask: ["ask(user, question, time)", "waits for the next thing they say, or None", "reply(ask(caller, \"What's your name?\"))"],
        confirm: ["confirm(question, user, time)", "True if they say yes", "reply(confirm(\"Really?\"))"],
        menu: ["menu(options, question, user, time)", "the option they pick, or None", "reply(menu([\"tea\", \"coffee\"], \"Which one?\"))"],
        wait: ["wait(time)", "waits up to 60 seconds", "wait(\"5s\")"]
    },
    sending: {
        remind: ["remind(user, time, text)", "tags them later, from 30 minutes to 30 days", "remind(caller, \"2h\", \"take the food out\")"],
        dm: ["dm(user, text)", "messages them privately if they sent !cmd dms on", "dm(caller, \"psst\")"],
        send_to: ["send_to(group, text)", "posts in another group with custom commands on", "send_to(\"1234567890@g.us\", \"hello from here\")"],
        emit: ["emit(event, text)", "sets off every on_event with that name", "emit(\"party\", \"tonight\")"]
    },
    media: {
        ai: ["ai(prompt)", "asks the AI and gives its short answer as text, or None if it can't. It only works while the pc is on", "reply(ai(\"write a haiku\") or \"not now\")"],
        random_fact: ["random_fact()", "a random fact, or None", "reply(random_fact() or \"not now\")"],
        tts: ["tts(text, voice)", "sends a voice note, !tts listaccents has the voices", "tts(\"hello there\", \"uk\")"],
        sticker: ["sticker(source)", "makes a sticker from a message or a link", "sticker(quoted)"],
        meme: ["meme(source, top, bottom)", "puts text on a picture", "meme(quoted, \"top text\", \"bottom text\")"]
    },
    money: {
        money: ["money(user, currency)", "how much they have", "reply(money())"],
        give_money: ["give_money(amount, user, currency)", "gives them some", "give_money(50)"],
        take_money: ["take_money(amount, user, currency)", "takes some, False if they don't have enough", "reply(take_money(10))"],
        pay: ["pay(user, amount, currency)", "moves money from the caller to someone else", "reply(pay(target, 10))"],
        top_money: ["top_money(n, currency)", "who has the most", "reply(top_money(3))"],
        inventory: ["inventory(user)", "a dict of what they have", "reply(inventory())"],
        item_count: ["item_count(item, user)", "how many of something they have", "reply(item_count(\"sword\"))"],
        give_item: ["give_item(item, user, amount)", "gives them an item", "give_item(\"sword\")"],
        take_item: ["take_item(item, user, amount)", "takes an item, False if they don't have it", "reply(take_item(\"sword\"))"],
        shop: ["shop(items, currency)", "turns a dict of prices into a list you can send", "reply(shop({\"sword\": 50, \"apple\": 5}))"],
        buy: ["buy(items, item, currency, amount)", "takes the money and gives the item, False if they can't afford it", "reply(buy({\"apple\": 5}, \"apple\"))"],
        trade: ["trade(user, give, want, currency)", "asks the other person, then swaps", "reply(trade(target, \"sword\", 50))"]
    },
    levels: {
        xp: ["xp(user)", "how much xp they have", "reply(xp())"],
        give_xp: ["give_xp(amount, user)", "gives xp, True when they level up", "reply(give_xp(100))"],
        level: ["level(user)", "their level", "reply(level())"],
        xp_left: ["xp_left(user)", "how much xp until the next level", "reply(xp_left())"],
        top_xp: ["top_xp(n)", "who has the most xp", "reply(top_xp(3))"],
        badges: ["badges(user)", "all of their badges", "reply(badges())"],
        give_badge: ["give_badge(badge, user)", "gives them a badge", "give_badge(\"early bird\")"],
        take_badge: ["take_badge(badge, user)", "takes a badge away", "take_badge(\"early bird\")"],
        daily: ["daily(name, user)", "True the first time each day, then False", "reply(daily(\"work\"))"],
        streak: ["streak(name, user)", "how many days in a row they did a daily", "reply(streak(\"work\"))"]
    },
    games: {
        draw: ["draw(n, deck)", "takes a card, or a list of n cards", "reply(draw())"],
        new_deck: ["new_deck(deck)", "shuffles a full deck", "new_deck()"],
        cards_left: ["cards_left(deck)", "how many cards are left", "reply(cards_left())"],
        card_value: ["card_value(card)", "what a card is worth in blackjack", "reply(card_value(\"K♠\"))"],
        join_lobby: ["join_lobby(game, user)", "puts them in a lobby, False if they're already in", "reply(join_lobby(\"race\"))"],
        leave_lobby: ["leave_lobby(game, user)", "takes them out, False if they weren't in", "reply(leave_lobby(\"race\"))"],
        lobby: ["lobby(game)", "everyone in the lobby", "reply(lobby(\"race\"))"],
        clear_lobby: ["clear_lobby(game)", "empties the lobby", "clear_lobby(\"race\")"],
        start_turns: ["start_turns(game, people)", "starts taking turns and gives you who's first", "reply(start_turns(\"race\", [caller, target]))"],
        turn: ["turn(game)", "whose turn it is", "reply(turn(\"race\"))"],
        next_turn: ["next_turn(game)", "moves on to the next person", "reply(next_turn(\"race\"))"],
        leave_turns: ["leave_turns(game, user)", "takes someone out of the turns", "reply(leave_turns(\"race\"))"],
        end_turns: ["end_turns(game)", "stops taking turns", "end_turns(\"race\")"],
        start_timer: ["start_timer(name, time)", "starts a timer, up to a day", "start_timer(\"race\", \"30s\")"],
        time_left: ["time_left(name)", "seconds left, 0 when it's over, None if there isn't one", "reply(time_left(\"race\"))"],
        stop_timer: ["stop_timer(name)", "forgets the timer", "stop_timer(\"race\")"]
    },
    fun: {
        dice: ["dice(sides, n)", "throws a dice, or a list of n dice", "reply(dice(6, 2))"],
        roll: ["roll(text)", "rolls dice and adds them up", "reply(roll(\"2d6+1\"))"],
        coinflip: ["coinflip()", "heads or tails", "reply(coinflip())"],
        eightball: ["eightball(question)", "a magic 8 ball answer", "reply(eightball(\"will it rain?\"))"],
        ship: ["ship(a, b)", "how well two things match, 0 to 100", "reply(ship(\"tea\", \"milk\"))"],
        rate: ["rate(thing)", "rates it from 0 to 10", "reply(rate(\"pizza\"))"],
        fortune: ["fortune()", "a fortune cookie", "reply(fortune())"],
        rps: ["rps(choice)", "the bot's pick and win, lose or tie", "reply(rps(\"rock\"))"],
        ascii_art: ["ascii_art(text)", "big block letters, up to 21", "reply(ascii_art(\"HI\"))"],
        emoji_mix: ["emoji_mix(a, b)", "one emoji for the pair", "reply(emoji_mix(\"🐸\", \"👑\"))"]
    },
    luck: {
        random: ["random()", "a number from 0 to 1", "reply(random())"],
        randint: ["randint(low, high)", "a random whole number", "reply(randint(1, 10))"],
        chance: ["chance(percent)", "True that often", "reply(chance(25))"],
        choice: ["choice(list)", "one random thing from a list", "reply(choice([\"tea\", \"coffee\"]))"],
        weighted: ["weighted(dict)", "a random pick where bigger numbers win more", "reply(weighted({\"common\": 9, \"rare\": 1}))"],
        shuffle: ["shuffle(list)", "the list in a random order", "reply(shuffle([1, 2, 3]))"],
        sample: ["sample(list, n)", "n random things from a list", "reply(sample([1, 2, 3], 2))"]
    },
    text: {
        upper: ["upper(text)", "all capitals", "reply(upper(\"hi\"))"],
        lower: ["lower(text)", "no capitals", "reply(lower(\"HI\"))"],
        title: ["title(text)", "a capital on every word", "reply(title(\"hello there\"))"],
        capitalize: ["capitalize(text)", "a capital on the first letter only", "reply(capitalize(\"hello there\"))"],
        strip: ["strip(text, chars)", "cuts spaces off both ends, or those characters", "reply(strip(\"  hi  \"))"],
        split: ["split(text, separator)", "cuts text into a list", "reply(split(\"a,b\", \",\"))"],
        join: ["join(list, separator)", "sticks a list together", "reply(join([\"a\", \"b\"], \" and \"))"],
        replace: ["replace(text, old, new)", "swaps some text for other text", "reply(replace(\"hi bob\", \"bob\", \"ann\"))"],
        startswith: ["startswith(text, start)", "True if it starts with that", "reply(startswith(\"hello\", \"he\"))"],
        endswith: ["endswith(text, end)", "True if it ends with that", "reply(endswith(\"hello\", \"lo\"))"],
        contains: ["contains(thing, value)", "True if it's in the text, list or dict", "reply(contains(\"hello\", \"ell\"))"],
        reverse: ["reverse(thing)", "text or a list backwards", "reply(reverse(\"hello\"))"],
        repeat: ["repeat(thing, n)", "text or a list n times over", "reply(repeat(\"ha\", 3))"],
        pad: ["pad(text, n)", "adds spaces until it's n long", "reply(pad(\"hi\", 5) + \"!\")"],
        truncate: ["truncate(text, n)", "cuts it to n characters with ... at the end", "reply(truncate(\"a very long story\", 10))"],
        count: ["count(thing, value)", "how many times it's in there", "reply(count(\"banana\", \"a\"))"],
        words: ["words(text)", "a list of the words", "reply(words(\"hello there, bob\"))"],
        slug: ["slug(text)", "lowercase with dashes", "reply(slug(\"My Cool Post\"))"],
        censor: ["censor(text, words)", "stars out the words you pick", "reply(censor(\"i like cheese\", [\"cheese\"]))"],
        mock: ["mock(text)", "lIkE tHiS", "reply(mock(\"like this\"))"],
        uwu: ["uwu(text)", "makes it uwu", "reply(uwu(\"hello there\"))"],
        str: ["str(value)", "turns anything into text", "reply(\"you have \" + str(5))"]
    },
    numbers: {
        abs: ["abs(x)", "drops the minus", "reply(abs(-5))"],
        round: ["round(x, n)", "rounds, with n decimals if you want", "reply(round(3.14159, 2))"],
        floor: ["floor(x)", "rounds down", "reply(floor(2.9))"],
        ceil: ["ceil(x)", "rounds up", "reply(ceil(2.1))"],
        min: ["min(list)", "the smallest one", "reply(min(3, 1, 2))"],
        max: ["max(list)", "the biggest one", "reply(max(3, 1, 2))"],
        sum: ["sum(list)", "adds it all up", "reply(sum([1, 2, 3]))"],
        avg: ["avg(list)", "the average", "reply(avg([1, 2, 3]))"],
        clamp: ["clamp(x, low, high)", "keeps a number between two others", "reply(clamp(15, 0, 10))"],
        pow: ["pow(x, n)", "x to the power of n", "reply(pow(2, 8))"],
        sqrt: ["sqrt(x)", "the square root", "reply(sqrt(16))"],
        percent: ["percent(part, whole)", "what percent one is of the other", "reply(percent(5, 20))"],
        format_num: ["format_num(x)", "shortens big numbers, like 1.2k", "reply(format_num(1200))"],
        roman: ["roman(x)", "roman numerals, 1 to 3999", "reply(roman(14))"],
        ordinal: ["ordinal(x)", "1st, 2nd, 3rd", "reply(ordinal(2))"],
        is_number: ["is_number(value)", "True if it's a number or looks like one", "reply(is_number(\"12\"))"],
        to_number: ["to_number(value, default)", "turns text into a number, or gives the default", "reply(to_number(\"12\", 0))"],
        int: ["int(value)", "a whole number, decimals cut off", "reply(int(\"12\"))"],
        float: ["float(value)", "a number that keeps its decimals", "reply(float(\"1.5\"))"],
        bool: ["bool(value)", "False for 0, None and anything empty, otherwise True", "reply(bool(\"hi\"))"]
    },
    lists: {
        len: ["len(thing)", "how long it is", "reply(len([1, 2, 3]))"],
        list: ["list(thing)", "makes a list, a fresh copy if it was one", "reply(list(\"abc\"))"],
        dict: ["dict(pairs)", "makes a dict from pairs", "reply(dict([[\"a\", 1]]))"],
        range: ["range(start, end, step)", "a list of numbers, the end isn't in it", "reply(range(1, 4))"],
        append: ["append(list, value)", "adds something to the end", "append([1, 2], 3)"],
        remove: ["remove(list, value)", "takes out the first one it finds", "remove([1, 2], 1)"],
        pop: ["pop(list, position)", "takes one out and gives it to you, the last one if you don't pick", "reply(pop([1, 2, 3]))"],
        sort: ["sort(list, key, backwards)", "puts it in order", "reply(sort([3, 1, 2]))"],
        sorted: ["sorted(list, key, backwards)", "the same thing as sort", "reply(sorted([3, 1, 2]))"],
        unique: ["unique(list)", "takes out the repeats", "reply(unique([1, 1, 2]))"],
        zip: ["zip(a, b)", "pairs up 2 to 5 lists", "reply(zip([1, 2], [\"a\", \"b\"]))"],
        enumerate: ["enumerate(list, start)", "puts a number on each one", "reply(enumerate([\"a\", \"b\"], 1))"],
        keys: ["keys(dict)", "the names in a dict", "reply(keys({\"a\": 1}))"],
        values: ["values(dict)", "the values in a dict", "reply(values({\"a\": 1}))"],
        items: ["items(dict)", "both, as pairs", "reply(items({\"a\": 1}))"],
        filter: ["filter(list, function)", "keeps the ones where the function says True", "reply(filter([\"1\", \"a\"], is_number))"],
        map: ["map(list, function)", "runs a function on each one", "reply(map([\"a\", \"b\"], upper))"],
        find: ["find(list, function)", "the first one where the function says True, or None", "reply(find([\"a\", \"1\"], is_number))"],
        any: ["any(list, function)", "True if at least one is", "reply(any([False, True]))"],
        all: ["all(list, function)", "True if every one is", "reply(all([True, True]))"],
        chunk: ["chunk(list, n)", "cuts it into lists of n", "reply(chunk([1, 2, 3], 2))"],
        flatten: ["flatten(list)", "takes lists out of their lists", "reply(flatten([1, [2, 3]]))"]
    },
    time: {
        now: ["now()", "the time right now, in seconds", "reply(now())"],
        today: ["today()", "today's date", "reply(today())"],
        weekday: ["weekday(when)", "what day it is", "reply(weekday())"],
        is_weekend: ["is_weekend(when)", "True on Saturday and Sunday", "reply(is_weekend())"],
        time_until: ["time_until(when)", "seconds until then", "reply(time_until(\"21:00\"))"],
        time_since: ["time_since(when)", "seconds since then", "reply(time_since(\"2026-01-01\"))"],
        countdown: ["countdown(when)", "time left, like 4d 3h", "reply(countdown(\"fri 18:00\"))"],
        format_time: ["format_time(when, style)", "shows a time as short, time, date, day or full", "reply(format_time(\"in 2h\", \"time\"))"],
        in_timezone: ["in_timezone(when, zone)", "what time that is somewhere else", "reply(in_timezone(now(), \"Europe/London\"))"],
        parse_time: ["parse_time(text)", "turns text into a time, or None", "reply(parse_time(\"tomorrow 9am\"))"]
    },
    filter: {
        normalize: ["normalize(text)", "undoes tricks like h3llo", "reply(normalize(\"h3llo\"))"],
        is_slur: ["is_slur(text)", "True if the slur filter would catch it", "reply(is_slur(text))"],
        is_porn: ["is_porn(text)", "True if the dirty word filter would catch it", "reply(is_porn(text))"],
        is_bad: ["is_bad(text)", "True if either one would", "reply(is_bad(text))"]
    }
};

const START = `Make your own commands for this group. Copy this, change it and send it:

!cmd add greet
cmd greet:
    reply(f"hi {caller}")

Now !greet works. !cmd test greet shows what it would do without sending it, !cmd edit greet swaps in a new script and !cmd del greet deletes it, if you made it or you're an admin.

Don't feel like writing it? !cmd gen greet say hi to whoever sends it gets the AI to do it.

Send !cmd help <topic> for more: triggers, scripts, gen, packs, functions
!cmd docs has the link to all of it`;

const TOPICS = {
    triggers: [
        "What sets a script off. The lines under one say what happens.",
        "cmd hi: makes !hi",
        "on \"hello\": when someone says that word",
        "on \"hello\" anywhere: the same thing, just spelled out",
        "on \"hello\" contains: also when it's inside another word, like othello",
        "on join: when someone joins",
        "on leave: when someone leaves",
        "on vote: when someone votes in a script's poll",
        "on mention: when someone tags me",
        "on ping admin: when someone tags a group admin. trusted, member and all work too, or a few at once like on ping admin, trusted:",
        "on_event \"party\": when a script does emit(\"party\")",
        "every \"2h\": over and over, from 30 minutes to 30 days",
        "at \"21:00\": once a day"
    ],
    scripts: [
        "How scripts look. It's a small version of python, with spaces in front of the lines inside a block.",
        "Who did it: reply(f\"hi {caller}\")",
        "Who they tagged or replied to: reply(f\"{caller} gives {target} a cookie\")",
        "Who got tagged, in on ping: reply(f\"{caller} pinged {pinged}\")",
        "What they wrote after the command: reply(text)",
        "The same thing as a list of words: reply(args[0])",
        "The message they replied to: reply_to(quoted, \"this one\")",
        "Keep something: count = get_group(\"count\", 0) + 1",
        "Check something: if count > 5:",
        "Do it a few times: for word in args:",
        "Your own function: def double(x): return x * 2",
        "Carry on after an error: try: and except as problem:",
        "Try it out first: !cmd test greet !greet bob",
        "See what's in one: !cmd source greet",
        "Pick who can use it: !cmd access greet admins",
        "Change how many seconds !name commands and keywords wait in this group, if you're an admin: !cmd cooldown 1 5",
        "Share it with the community: !cmd add greet -community",
        "Take it to another group: !cmd export greet",
        "Give every other group in the community its own copy, if you're a community admin: !cmd copy greet, or !cmd copy all"
    ],
    gen: [
        "Say what you want and the AI writes the script. It only works while the pc is on.",
        "Ask for one: !cmd gen cookie give whoever I tag a cookie and count them",
        "Keep it: reply save to the script I send back",
        "Change it first: !cmd gen redo make it say how many they have",
        "Change a command that's already here: !cmd aichange cookie make it say who gave it, then reply save to the new one",
        "Share it with the community: put -community at the end",
        "If it's something scripts can't do, like kicking people, I'll tell you instead of making something else up",
        "You get one draft at a time and it's gone after 10 minutes. You can ask for a new one once a minute, and redo it as much as you want."
    ],
    packs: [
        "A pack is a bunch of commands in one go. Adding and removing them is for admins.",
        "See the ones I come with: !cmd packs",
        "Add one: !cmd pack add examples",
        "Take it out again: !cmd pack remove examples",
        "Make one from your own commands: !cmd pack make fun greet cookie",
        "Look inside an example: !cmd source ex_poll"
    ]
};

const bullets = lines => lines.map(line => `${DASH} ${line}`).join("\n");
const describe = ([call, about, example]) => `${call}: ${about}, like \`${example}\``;

function functionList() {
    const groups = Object.entries(FUNCTION_DOCS).map(([group, functions]) => `${group}: ${Object.keys(functions).join(", ")}`);
    return `*functions*\n\nSend !cmd help <group> or !cmd help <function> to see how they work.\n${bullets(groups)}`;
}

function exampleList() {
    const groups = Object.entries(EXAMPLES).map(([group, commands]) => `${group}: ${Object.keys(commands).join(", ")}`);
    return `*examples*\n\nAn admin can add these with !cmd pack add examples.\n${bullets(groups)}`;
}

function topicText(topic) {
    if (!topic) {
        return START;
    }
    if (topic === "functions") {
        return functionList();
    }
    if (topic === "examples") {
        return exampleList();
    }
    if (Object.hasOwn(TOPICS, topic)) {
        const [about, ...lines] = TOPICS[topic];
        return `*${topic}*\n\n${about}\n${bullets(lines)}`;
    }
    if (Object.hasOwn(FUNCTION_DOCS, topic)) {
        return `*${topic}*\n\n${bullets(Object.values(FUNCTION_DOCS[topic]).map(describe))}`;
    }
    const group = Object.values(FUNCTION_DOCS).find(functions => Object.hasOwn(functions, topic));
    if (group) {
        return describe(group[topic]);
    }
    return `I don't have any help on that. Try !cmd help with one of these: ${[...Object.keys(TOPICS), "examples", "functions", ...Object.keys(FUNCTION_DOCS)].join(", ")}`;
}

function scriptHelp(topic = "", prefix = "!") {
    return topicText(topic.toLowerCase().replace(/\(.*$/, "")).replaceAll("!cmd", `${prefix}cmd`);
}

function scriptGuide() {
    const lines = [...TOPICS.triggers, ...TOPICS.scripts].filter(line => !line.includes("!cmd"));
    const functions = Object.values(FUNCTION_DOCS).flatMap(Object.values).map(([call, about]) => `${call}: ${about}`);
    const examples = Object.values(EXAMPLES).flatMap(Object.entries).filter(([name]) => GUIDE_EXAMPLES.includes(name)).map(([, source]) => source);
    return `${lines.join("\n")}\n\nThe only functions there are:\n${functions.join("\n")}\n\nExamples:\n\n${examples.join("\n\n")}`;
}

module.exports = { FUNCTION_DOCS, scriptGuide, scriptHelp };
