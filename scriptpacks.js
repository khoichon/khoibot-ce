const EXAMPLES = {
    basics: {
        ex_reply: `cmd ex_reply:
    reply(f"hi {caller}")`,
        ex_react: `cmd ex_react:
    react("👋")`,
        ex_edit: `cmd ex_edit:
    sent = reply("thinking...")
    wait(2)
    edit_own(sent, "done!")`,
        ex_dm: `cmd ex_dm:
    if dm(caller, "psst, it works"):
        reply("check your messages")
    else:
        reply("send !cmd dms on first, then try again")`,
        ex_multiline: `cmd ex_multiline:
    reply("*Group rules*
1. be nice
2. no spam
3. drink water")`,
        ex_args: `cmd ex_args:
    if args:
        reply(f"that's {len(args)} words and the first one is {args[0]}")
    else:
        reply("put some words after it, like !ex_args red blue")`,
        ex_tags: `cmd ex_tags:
    if has_tag(caller, "Knight"):
        remove_tag(caller, "Knight")
        reply("you're not a Knight anymore")
    else:
        add_tag(caller, "Knight")
        reply(f"{caller} is a Knight now")`
    },
    triggers: {
        ex_on: `on "ex_word":
    reply("someone said the word")

cmd ex_on:
    reply("say ex_word and see what happens")`,
        ex_contains: `on "ex_part" contains:
    reply("I saw ex_part in there")

cmd ex_contains:
    reply("hide ex_part inside a word, like myex_parts, and see what happens")`,
        ex_access: `cmd ex_access:
    if is_admin(caller) or is_trusted(caller):
        reply("you're in. !cmd access ex_access admins locks the whole command")
    else:
        reply("this one's only for admins")`
    },
    group: {
        ex_poll: `cmd ex_poll:
    send_poll("What's for lunch?", ["rice", "noodles", "nothing"])`,
        ex_pin: `cmd ex_pin:
    if not quoted:
        reply("reply to the message you want pinned")
    elif not pin(quoted):
        reply("I need to be an admin to pin things")`,
        ex_stats: `cmd ex_stats:
    lines = [f"{member_count()} people here, {caller} sent {msg_count(caller)} messages"]
    for person, sent in top_chatters(3):
        lines.append(f"{person}: {sent}")
    reply(join(lines, "\\n"))`,
        ex_schedule: `every "30d":
    reply("it's been another 30 days, time flies")

cmd ex_schedule:
    reply("this one goes off by itself every 30 days")`,
        ex_reminder: `cmd ex_reminder:
    remind(caller, "1h", text or "go stretch your legs")
    reply("okay, I'll remind you in an hour")`
    },
    games: {
        ex_ship: `cmd ex_ship:
    other = target or random_member()
    reply(f"{caller} and {other} are a {ship(caller, other)}% match")`,
        ex_rps: `cmd ex_rps:
    if lower(text) not in ["rock", "paper", "scissors"]:
        reply("pick one, like !ex_rps rock")
        return
    mine, result = rps(text)
    reply(f"I picked {mine}, you {result}")`,
        ex_cards: `cmd ex_cards:
    if cards_left("ex") < 2:
        new_deck("ex")
    hand = draw(2, "ex")
    reply(f"{join(hand, ' ')}, that's {sum(map(hand, card_value))}")`,
        ex_dice: `cmd ex_dice:
    one, two = dice(6, 2)
    reply(f"{one} and {two}, that's {one + two}")`,
        ex_economy: `cmd ex_economy:
    if daily("ex"):
        give_money(20, caller, "ex coins")
        reply(f"here's 20, you have {money(caller, 'ex coins')} ex coins now")
    else:
        reply(f"come back tomorrow, you have {money(caller, 'ex coins')} ex coins")`
    },
    media: {
        ex_ai: `cmd ex_ai:
    reply(ai(text or "say something nice about group chats") or "I can't think right now")`,
        ex_random_fact: `cmd ex_random_fact:
    reply(random_fact() or "I don't have one right now")`,
        ex_sticker: `cmd ex_sticker:
    if has_media():
        sticker()
    else:
        reply("reply to a picture with !ex_sticker")`,
        ex_meme: `cmd ex_meme:
    if has_media():
        meme(quoted or message, "me making commands", "at 3am")
    else:
        reply("reply to a picture with !ex_meme")`,
        ex_ascii_art: `cmd ex_ascii_art:
    try:
        reply(ascii_art(text or "HI"))
    except as problem:
        reply(problem)`,
        ex_voice_note: `cmd ex_voice_note:
    tts(text or "hello from the group chat")`
    }
};

const PACKS = { examples: Object.values(EXAMPLES).flatMap(Object.entries) };

module.exports = { EXAMPLES, PACKS };
