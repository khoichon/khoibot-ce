# khoibotv4 - Community Edition

## Getting it running

1. (Optional, for moderation) Go to `detoxify/` and uvicorn the API there. The address can be changed in `moderation.js`. It loads the multilingual Detoxify model by default. Set `BADWORD_MODEL=textdetox` to use the textdetox model instead, which handles Chinese and Japanese better but needs more memory and is a little slower.
2. Clone [This repository](https://github.com/roowus/Jetphotos-API) and run it. It should be on port 8787, which can be changed in `index.js`.
3. (Optional) Run Ollama for the AI features. It uses `qwen3:8b` by default, and you can swap that in `aitools.js`. If you have a desktop running Ollama, set `USE_DESKTOP_AI=1` and `DESKTOP_AI_HOST=http://<desktop ip>:11434`, and it'll try the desktop first and fall back to the local one when the desktop is off. `DESKTOP_AI_MODEL`, `LOCAL_AI_MODEL` and `DESKTOP_AI_THINK` tune that side of things.
4. Just run the code with `npm start`. Please don't use `npm run dev`, it clashes with my own development setup.

Most of what's below is optional. Each feature has a flag in `.env` and stays off until you set it to `1`, apart from a few of the logging ones that work the other way round. `.env.example` lists the lot, along with the numbers you can tweak.

## Storage

Trusted users, enabled groups and per-group settings all live in one config document. It's a plain JSON file by default, but it can be in a database instead. Pick one with `STORAGE_BACKEND` and `STORAGE_URL` in `.env`:

| Backend | `STORAGE_BACKEND` | `STORAGE_URL` example | Driver |
|---|---|---|---|
| JSON file (default) | `file` | not needed, or a path | built-in |
| MySQL / MariaDB | `mysql`, `mariadb` | `mysql://user:pass@localhost:3306/khoibot` | `mysql2` |
| Redis | `redis` | `redis://localhost:6379/0` (`rediss://` for TLS) | `ioredis` |
| Postgres / Supabase | `postgres`, `supabase` | `postgres://user:pass@host:5432/postgres` (Supabase gives you one under *Project Settings → Database*) | `pg` |

The SQL backends make their own table on startup, so there's no schema to set up, and Redis keys go under the `khoibot:v1` prefix (`STORAGE_REDIS_PREFIX` changes it). `npm run migrate` (or `node storage/migrate.js`) copies the config between any two backends and checks it afterwards:

```
node storage/migrate.js --from file --to mysql --to-url mysql://user:pass@localhost:3306/khoibot --yes
node storage/migrate.js --from redis --from-url redis://localhost:6379/0 --to supabase --to-url postgres://...
```

`--from` defaults to `file`, and a missing URL falls back to `STORAGE_URL`. The destination gets completely replaced, so the script asks first unless you pass `--yes`, and `--dry-run` shows what would happen without writing. A plain backup is just a file to file copy.

## Link blocker

Turn it on in a group with `!mod disablelinking true`, and the bot deletes every message that contains a link. A link is anything that looks like a website, such as `apple.com` or `www.apple.com/page`, and the bot does a DNS lookup to check that the domain really exists, so something like `index.js` is left alone. If the DNS servers don't answer, anything that looks like a website gets deleted anyway. The bot needs to be a group admin to delete messages, and it says so in the log when it isn't. After each deletion it replies with a short notice, and `!mod disablelinkingnosay true` does the same thing without the bot saying anything in the chat.

By default every link is blocked. `!mod linkwhitelist add <domain>` makes exceptions that are never blocked, and `!mod linkblocklist add <domain>` switches to blocking only the domains on that list, with the whitelist still winning. Both lists also take `remove` and `clear`, and run on their own they show the list. Subdomains count as the main domain, so `apple.com` also covers `music.apple.com`. Group admins and trusted users can post links unless you turn that off with `!mod linkexempt false`, although their own `!mod` commands always go through.

## Summaries

- `!summarise <text>` summarises some text, and replying to a message with `!summarise` summarises that message. `!summarise <number>` summarises the last that many messages in a group, up to 200. The bot only knows about messages sent while it was running, and it keeps them in `chatlog-state.json` so a restart doesn't wipe them. Commands aren't saved.

## Image generation

- `!ai imagine <description>` draws a picture and sends it back with the description as the caption. The bot can't do this itself, since a Raspberry Pi would take ages, so it asks Stable Diffusion WebUI running on your desktop, which has to be started with the `--api` flag. Put `DESKTOP_IMAGINE_HOST` in `.env`. `IMAGINE_STEPS`, `IMAGINE_WIDTH` and `IMAGINE_HEIGHT` are optional.
- Options go after the description, for example `!ai imagine a cat astronaut -style anime -size wide`. The styles are anime, photo, watercolor, pixel, oil, sketch, cartoon and 3d. The sizes are wide, tall and square, and square uses the default from `.env`. The caption shows what was picked.
- It is off to begin with. A trusted user turns it on or off for the whole bot with `!special imagegen true`, `!special imagegen false` or `!special imagegen toggle`, and the choice is saved. `!special imagegen` on its own says which one it is. Only one picture is made at a time, descriptions can be up to 300 characters, and the bot says so if the desktop is switched off.
- Unless you add `-local`, it tries online generators first and only uses your desktop if they all fail, so the description gets sent to those services: OVH, then AI Horde, then the shizo api. `-nolocal` skips the desktop and `-local` skips the online ones. `OVH_AI_TOKEN`, `HORDE_API_KEY`, `IMAGINE_API_URL` and `IMAGINE_API_KEY` are optional. Without a `HORDE_API_KEY` AI Horde is used anonymously, and its jobs and pictures can be seen by other people. Only AI Horde and the desktop use `-size`, so the caption only shows the size when it was actually used.
- The bot adds a negative prompt that steers away from nudity and gore, but that is only a nudge and not a real filter, so only turn it on in chats you trust.

## Search, reading pictures and voice

- `!ai` can look things up on the web before it answers when a question needs fresh info, like news or prices, and it adds the links it used at the end. Turn it on with `ENABLE_AI_SEARCH=1` (it needs `ENABLE_WEB=1` and searxng running). It can add a few seconds to some replies. The first 200 characters of those questions are sent to the SearXNG at `SEARXNG_URL`, so if that points at another server, that server sees what people ask.
- `!ai witt` reads the text out of a picture you reply to. How good it is depends on the vision model, so small ones will miss things.
- `!ai <prompt> -voice` answers as a voice note instead of text, in a US accent. Put `uk` after it (`-voice uk`) for a British one. It uses piper (`pip install piper-tts`, then download each voice with `python3 -m piper.download_voices <voice> --data-dir ~/piper-voices`) and falls back to `espeak-ng` if piper isn't set up (`sudo apt install espeak-ng`, or point `ESPEAK_PATH` at it). `.env.example` shows how to add more accents.

## Stories

- `!ai story <idea>` writes a short story with a twist, for example `!ai story <prompt>`. It uses the same model as `!ai` chat, so with `USE_DESKTOP_AI=1` it runs on the desktop and otherwise on the Pi. The idea can be up to 200 characters, and the story doesn't touch the chat memory.

## Choosing the AI model

`!ai model <name>` picks which model a chat uses, and `!ai <name> <prompt>` uses one for a single prompt. `!ai model default` goes back to the model from `DESKTOP_AI_MODEL` and `LOCAL_AI_MODEL`. The names and models come from `AI_MODELS` in `.env`, written as `name=desktop model|local model` with commas between names, for example `AI_MODELS=qwen=qwen3:14b|qwen3:1.7b,llama=llama3.1:8b|llama3.2:1b`. The first model is used when the desktop answers and the second when the Pi does. If you give only one model it is used for both. Every model has to be pulled with `ollama pull` on the machine that will use it. (important!!!) The names `model`, `default`, `reset`, `personality`, `forget`, `setpersonality`, `story` and `imagine` are taken. Without `AI_MODELS` the bot offers qwen, llama and gemma.

A group admin can switch the AI off for one chat with `!mod aienabled false`, and back on with `!mod aienabled true`. `!mod aienabled` on its own flips whatever it is now. It covers `!ai` and all of its subcommands, and it is on by default.

The bot also tells the model who is asking and, in a group, roughly what the last few messages were about, so `!ai` can follow the conversation instead of answering each question cold.

## Personality presets

`!ai setpersonality preset <name>` sets a ready made personality for the chat, for example `!ai setpersonality preset pirate`. `!ai setpersonality preset` lists the names, which are auntie, caveman, detective, drunk, edgy, grandma, kdrama, pirate, rapper, robot, shakespeare, singlish, tigermum and yoda. A preset is saved and cleared the same way as a custom personality, with `!ai setpersonality reset`. `!ai forget` makes the AI forget the conversation in that chat. The edgy preset swears and makes crude jokes, so only use it in chats where that is fine. *cough* The drunk preset garbles every answer in code, and sometimes the bot just burps instead of answering.

`!mod drunkmodeenabled true` makes every text reply the bot sends in that chat come out drunk, and `!mod drunkmodeenabled false` sobers it up again. `!mod drunkmodeenabled` on its own flips it. `!drunkify <text>` does the same garbling to any text you give it.

## Letting the AI run commands

With `!special aicontrol true` the AI can run bot commands for people in groups, so `!ai start a trivia game` or `!ai warn him for spamming` (as a reply) does the command. It is off to begin with, and `!special aicontrol false` or `toggle` turns it off again for the whole bot. It only ever runs what the person asking could run themselves, at most 3 commands at a time, and never `!special`, `!blacklist`, `!antiban`, `!messagedelay`, `!messagecooldown` or `!bot`. Admin commands, `!mod` and changing the AI's model or personality first say what they are about to do, and only run if the same person replies yes within 60 seconds. The AI gets the command list from the help menu and can see the last 10 minutes of the chat (30 on the desktop) plus the message being replied to. On the Pi it only gets the command list when the message sounds like it wants something done, to keep it fast.

## Maths commands

`!calc <expression>` works out a sum, one expression per line. It understands `π`, `√`, `×`, `÷`, `^`, `!` and `%` and functions like `sqrt`, `sin`, `cos` and `log`, and it rounds away float noise so `0.1+0.2-0.3` gives 0.

`!func <definitions>; <expression>` is for recursion. It works with exact whole numbers, so `!func f(n) = n < 2 ? n : f(n - 1) + f(n - 2); f(20)` works out fibonacci, and `ack(m, n)` is built in for the Ackermann function. It gives up when something needs too many steps or gets too big. If someone sends the AI a plain sum, the bot works it out with `!calc` itself instead of asking the model.

## Games

- `!decrypt` starts a word game and `!math [easy|medium|hard|impossible|asian]` an arithmetic and algebra one (the difficulty is random if you leave it out, and impossible and asian only happen  up when you ask for it). Every game except the tournaments is saved in `games-state.json` with its time left, so a restart doesn't wipe them. One that ran out of time while the bot was down is dropped without a word.
- `!math cancel` ends the game, and only whoever started it or a trusted user can do that. There is a cooldown between `!math` games in a group, 20 seconds by default, and you can change it with `MATH_COOLDOWN_SECONDS` in `.env` (0 turns it off). A game also ends by itself if nobody gets it in time: 60 seconds for easy, 90 for medium, 2 minutes for hard, 3 for impossible and 5 for asian. >:D
- Hints are limited to 2 per game. The first one only works after a short wait from when the game starts, and each one after that waits a bit since the last hint. Both waits are 30 seconds by default, and you can change them with `HINT_START_DELAY_SECONDS` and `HINT_COOLDOWN_SECONDS` in `.env` (0 turns a wait off). You can use `hint` in decrypt, math, numguess, wordle, anagram, hangman, trivia, minesweeper, wordchain and blackjack, and in tic-tac-toe, connect 4 and chess when you're playing the bot. Crossword hints have no limit. The luck games (coin, roll, rps, slots, hot potato) don't get any.
- `!tournament create [points]` opens a tournament and enters you automatically. Others join with `!tournament join`, and the creator starts it with `!tournament start [decrypt|math]` (decrypt is the default). `!tournament status` shows the scores and `!tournament cancel` ends it.

### Extra games (opt-in)

These live in `games.js` too and need `ENABLE_EXTRA_GAMES=1`. Like the games above they follow the per-group games setting, and tic-tac-toe, chess, blackjack and hot potato only hold up the people playing them. Every other game holds up the whole group, and so do tournaments, and a group can't run two of the same game at once.

- `!coin` flips a coin, `!roll [sides]` or `!roll <count>d<sides>` rolls dice, and `!rps <rock|paper|scissors>` plays against the bot (`r`, `p` and `s` work too).
- `!ttt` opens a tic-tac-toe lobby. A second player joins with `!ttt join`, and then you take turns sending a square from 1 to 9. `!ttt cancel` ends it.
- `!numguess [max]` picks a number (up to 100 by default) and everyone guesses by sending plain numbers, with the bot saying higher or lower. `!wordle` starts a shared 5 letter wordle with 6 guesses, and `!anagram` scrambles a word for the first person to unscramble. All three take `hint`, and anagram takes `skip`.
- `!hotpotato` starts a hot potato with a random fuse of 20 to 40 seconds. Pass it on with `!pass @user` (plain `!pass` hands it back). Whoever's holding it when it blows up loses, and `!hotpotato cancel` ends it early. `!mod hotpotatoenabled <true|false>` turns it on or off for a group (it's on by default), and a game that is already running when it's turned off still finishes.
- `!blackjack` deals a round of blackjack against the bot to whoever started it, who then replies `hit` or `stand`. The dealer stands on 17. `!slots` spins three reels once and tells you how you did, and `!wordchain` has everyone take turns saying a word that starts with the last letter of the one before, with no repeats and no going twice in a row. It ends when the group goes quiet for a minute. Blackjack and wordchain both take `cancel`, and neither is saved across a restart. Blackjack and slots count as casino games, so they also need `!mod casinoenabled true` in that group (it's off by default, and `gamesenabled` still has to be on).
- `!casino` is the points and ranks side of things. It's off in every group until a moderator runs `!mod pointsenabled true`. Points are bot wide, so you have one balance that follows you into every group, and everyone starts with 1,000.
- Your points decide your rank: Bronze, Silver (1.5x the starting balance), Gold (2.5x), Platinum (5x), Diamond (10x), Master (20x) and Legend (40x). With the default start that's 1,500, 2,500, 5,000, 10,000, 20,000 and 40,000. Change the start and the ranks move with it.
- You earn points by winning games. Harder games and fewer hints pay more, wins in a row within 15 minutes add up to 50% on top, and beating the bot pays less than beating a person. Games give 600 points an hour at most.
- `!casino daily` gives 200 at the bottom, halving for every 5x the starting balance you already have, plus up to 50 extra for claiming on consecutive days. Chatting gives 1 point a minute at most, up to 30 a day. The weekly top 3 get 500, 300 and 150, and `!casino give @user <amount>` sends points to someone for a 10% fee.
- `!casino` or `!casino rank [@user]` shows a rank and place on the bot. `!casino top` is the bot wide top 10, and `!casino weekly` shows this week's earners (the week resets on Monday, Singapore time).
- Gambling needs `!mod gambleenabled true` too. Then `!casino gamble <amount|half|all>` has a 45% chance to double the bet, and `!casino duel @user <amount>` challenges someone, who gets a minute to send `!casino duel accept`. Bets go from 10 to 10,000 points.
- With `!mod casinoenabled true` and points on, `!blackjack <bet>` and `!slots <bet>` bet points too. Blackjack pays 1 to 1 (2.5 to 1 for a natural). Slots pay 1.5x for a pair, 5x for three of a kind and 15x for triple sevens, which works out about even over time. Points are kept in `casino-state.json`, which isn't committed.
- Group admins and trusted users can hand out free points with `!casino givepts @user <amount>`, or by replying to someone with `!casino givepts <amount>` (up to 1,000,000 at a time). Trusted users can set what new players start with using `!special casinodefbal <amount>`. `!special resetcasinobal` puts everyone back to that amount, after asking for `!special resetcasinobal confirm` first. It also clears the weekly leaderboard and wipes all loans, investments and savings.
- `!casino loan <amount>` borrows any amount from 10 points up, one loan at a time. Interest gets added every 12 hours on whatever's still owed, 5% by default. Trusted users change it with `!special casinointrestrate <percent>`, and loans already taken keep their rate. Until a loan is paid off, half of every game win and daily claim goes to it. `!casino loan` on its own shows what you owe, and `!casino repay <amount|all>` pays it back.
- `!casino invest buy <ticker> <points|half|all>` buys real stocks or crypto at the live price. Any ticker priced in US dollars works, like AAPL, TSLA, SPY or BTC-USD. 1 point counts as $1 and fractional shares are fine. `!casino invest sell <ticker> <points|all>` sells, `!casino invest price <ticker>` shows the price, and `!casino invest` shows what you own and how it's doing. Every buy and sell has a 1% fee, and stocks don't count towards the leaderboard until they're sold.
- Prices come from Yahoo Finance, with stooq.com as a backup, and get cached for a minute. If neither answers, trading is refused and nothing is lost.
- `!casino save <points|half|all> <time>` locks points away for anything from 3 hours to 30 days, like `1000 3d` or `500 12h` (a plain number means days). It earns 1% every 3 hours by default. Trusted users change the rate with `!special casinosaverate <percent>`, and deposits already made keep theirs. You can have up to 5 at once. Each one pays out by itself once it unlocks, the next time the person chats or uses `!casino`. `!casino save` lists them, and `!casino withdraw <number>` takes one out early with no interest.
- `!chess` opens a chess lobby and `!chess join` takes the other side, with colours picked at random. `!chess ai [easy|medium|hard] [white|black]` plays the bot instead, and in a DM `!chess` starts a game against the bot straight away. Moves are plain messages like `e4` or `Nf3`, and the board comes back as a picture after every move. `!chess board` sends it again, `!chess resign` gives up, `!chess draw` offers a draw (the bot accepts when it isn't ahead on material) and `!chess cancel` ends the game. A lobby nobody joins closes after 2 minutes, and a game nobody moves in after 10. Set `STOCKFISH_PATH` in `.env` to let Stockfish pick the bot's moves, otherwise a small built-in engine plays.

Wordle and anagram pull their words from the same random word API as decrypt, and every word gets checked against a dictionary first. With the desktop AI on, hints reword that dictionary definition. The games time out on their own if nobody plays.

`!hangman` picks a random word and everyone in the chat guesses it by sending a single letter or the whole word. Six wrong letters and it is over. The board is a picture that gets sent again after every guess, `!hangman cancel` ends the game, and it times out after 3 minutes. `!trivia` asks one multiple choice question from the Open Trivia Database. Answer with A to D (or 1 to 4), the first right answer wins and a wrong answer puts you out of that question. It times out after 30 seconds. Both turn on with `ENABLE_EXTRA_GAMES=1` like the other extra games.

## Extra commands (opt-in)

Everything here lives in `extras.js` and is switched on with `ENABLE_EXTRA_COMMANDS=1`. The small ones first:

- `!fact` and `!joke` send a random one, `!define <word>` looks up a definition, and `!wiki <query>` sends a Wikipedia summary.
- `!toimage`, `!togif` and `!tomp3` work on a message you reply to (they live in `tools.js`, behind the same switch). `!toimage` turns a sticker into a picture, `!togif` turns an animated sticker or a short video into a gif and `!tomp3` pulls the sound out of a video or voice note. Files over 20 MB are refused and only one of each runs at a time. `!togif` and `!tomp3` need ffmpeg, and both count as heavy commands.
- `!roast` and `!compliment` write a short, friendly roast or compliment with the AI, and use some built-in lines when it cannot be reached. They take a mention, a reply or any text you type (up to 100 characters), like `!roast @user` or `!compliment my cat`. With nothing after them they are about whoever sent the command.
- `!ship <name>, <name>` (or `!ship @user @user`, or a reply) ships two people or things together, like `!ship ship, boat`. It shows the ship name and a compatibility score, and the same pair always gets the same score. With only one name or mention it ships them with you. (credits to RuBot and wx bot)
- `!translate <language> <text>` translates the text, where the language is a name like `french` or a code like `fr`, and `!quote <text>` quotes it and mentions you. Both of those work as a reply to a message instead.
- `!ttssearch <query>` searches Fish Audio for voices and lists five with a link to listen to each. Reply with a number to get its voice id, then use it with `!tts <voice id> <text>` (it needs Fish Audio, so not with `-local`).
- `!tts [accent or language] <text>` reads the text out loud as a voice note, or reply to a message with it. Start with an accent like `uk` or a language code like `es` if you want one, otherwise it works out the language itself. With `FISH_API_KEY` set in `.env`, `!tts` and `!ai -voice` use the Fish Audio api by default (`FISH_MODEL` picks the model, `s2.1-pro` unless you change it, and `FISH_VOICES` maps an accent or language to a Fish voice id, like `FISH_VOICES=us=<id>,ja=<id>`, and `ja=<id>|<id>` or a repeated `ja=` adds more voices that `ja1`, `ja2` pick, the same way as `PIPER_VOICES`, otherwise Fish picks its own voice). Add `-local` at the end of either one to use the piper voices on the machine instead (like `!tts uk hello there -local`). A trusted user can make local the default for the whole bot with `!tts setdefault local` or `!special setttsdefault local`, and `-nolocal` then goes back to Fish for one message (`nolocal` sets the default back). If Fish fails or the key isn't set it falls back to them by itself. A model with several speakers can be listed once per speaker by adding `:<speaker number>` (like `ja=ja_JP-hi_fi_captain-medium:0|ja_JP-hi_fi_captain-medium:1`, so `ja1` and `ja2` are two different voices). Several models can sit under one name in `PIPER_VOICES` (like `uk=en_GB-alan-medium|en_GB-alba-medium`), and then `uk1`, `uk2` and so on pick them, for `!tts` and `-voice` both. It uses the same voices as `!ai -voice`, so it needs piper (or espeak-ng) and ffmpeg on the machine, and it counts as a heavy command. `!tts ja <text>` turns any English into katakana first, so English comes out with a Japanese accent (it needs `pip install alkana` and `pyopenjtalk` in the piper python, any word it doesn't know stays as letters, and without alkana it just reads the text as it is). `-translate` does the same thing but tells you if alkana is missing, and `!tts ja <text> -asis` reads the text as it is with the local piper voice, so no katakana and no Fish. Every other language gets the same treatment without alkana: the English is looked up in an English pronunciation dictionary (the `cmu-pronouncing-dictionary` package, so `npm install` brings it along) and the sounds are respelled the way that language would write them, so `!tts hi how are you` reads "हाउ आर यू" with the Hindi voice, and the same goes for `ko`, `ch`, `ru`, `ar`, `ta`, `te`, `ml`, `kn`, `gu` and `mr`. Those use their own alphabet, so it happens by itself and only Latin letters are touched. `es`, `fr`, `de`, `it`, `pt`, `nl`, `id`, `tr` and `vi` share our alphabet, so the bot can't tell English from their own language, and you add `-translate` at the end to respell the English (`!tts es hello how are you -translate`). Words the dictionary doesn't know are sounded out by simple letter rules, so names and slang come out rougher. `-translate` and `-asis` work with any of these languages, and all of the flags only count at the very end of the message (`-local` can go with either of the other two).

Stickers and images, which is most of what gets used:

- `!ts [font] <text>` draws the text on a sticker, or reply to a message with it. Options are `-bg <colour>`, `-clr <colour>`, `-size <number>`, `-anim <style>` and `-var <axis=value,...>`. Colours can be a hex code, a basic name, or two separated by a comma for a gradient. Run `!ts` on its own to see the fonts. Animation styles are `wave`, `bounce`, `glitch`, `typewriter`, `neon`, `spin` and `appear`. Text is drawn with fontkit, so run `npm install` after pulling.
- `!tscss <text>` makes a sticker like `!ts`, but the picture is taken of `sticker.html` with your own css on the text, so it can look however css lets it. Options are `-css "<css>"` for the text, `-bg <background>` (`transparent` works), `-clr <colour>` and `-size <number>`, and anything with spaces goes in quotes. The css can also go after a `|` instead of `-css`, like `!tscss hello | color: gold`. `!tscss save <options>` keeps a default style for you, `!tscss reset` clears it and `!tscss show` tells you what it is. It needs `ENABLE_TTSCSS=1` on top of `ENABLE_EXTRA_COMMANDS=1`, Chromium on youe device (set `TTSCSS_BROWSER` if it isn't at `/usr/bin/chromium`, or `TTSCSS_NO_SANDBOX=1` if it won't start) and `npm install` after pulling. `sticker.html` is read again for every sticker, so editing it changes how stickers look straight away.
- `!sticker` turns an image into a sticker (reply to it, or use it as the caption), and `!animsticker` does the same for a video or gif. That one needs `ffmpeg` on the machine (`sudo apt install ffmpeg`), cuts videos to 8 seconds, and refuses anything over 20 MB. `!animsticker add` collects 2 to 8 images for a slideshow and `!animsticker done` builds it. Only one animated sticker gets made at a time, the Pi can't cope with two.
- `!edit` edits an image or sticker. Points are `x,y` on a 512x512 sticker with (0,0) at the top left, and several points are joined with `;`. The operations are `crop`, `cut`, `draw` and `text`, and you can chain them with `|`, for example `!edit crop 10,10;500,10;250,500 | text 256,470 hi`. `!edit grid` sends the picture back with a grid so you can find your points, and `!edit` alone shows the full help.

The rest are for managing a group. Trusted users and group admins only, and the bot needs to be an admin for most of them.

- `!mute [duration]` and `!unmute` lock the group so only admins can talk. A duration like `2h`, `120min` or `1h30min` unmutes it again on its own (anything from 1 minute to 30 days).
- `!ban [@user | number] [duration]` and `!unban` make the bot ignore someone in that group. You can mention them, reply to them, or give a phone number, and the duration works like it does for `!mute`. Trusted users can't be banned.
- `!shush [duration] <@user | number> <reason>` makes the bot delete everything that person sends in the group, and `!unshush <@user | number>` stops it. The reason is required and shows up in `!modlog`. Without a duration the mute lasts until `!unshush`, otherwise it wears off by itself (the duration works like it does for `!mute`). Group admins and trusted users can't be muted, and the bot needs to be an admin to delete the messages. Mutes are kept in `extras-state.json`.
- `!execute <@user | number>` kicks someone out of the group, but it can not remove other admins. Trusted users can also add someone with `!special addmember <number>`, which works in the group you run it in (country code first, like `!special addmember 6591234567`).
- `!promote <@user | number>` and `!demote <@user | number>` make someone a group admin or take it away. You can list up to 10 people in one go, and the bot has to be a group admin itself.
- `!delete <number>` deletes the last 1 to 100 messages in the group, whoever sent them, and the command itself stays. Reply to a message with `!delete` and no number to delete just that one. Trusted users and group admins only, and the bot needs to be an admin. It only knows about messages from after it last started, so it can't reach anything older than that.
- `!automute <once|all> <HH:MM>` and `!autounmute` mute and unmute the group on a schedule, where `once` runs one time and `all` runs every day. `!automute off` cancels it, and running the command with nothing after it shows the schedule. Times follow `EXTRA_TIMEZONE` (Asia/Singapore by default), and the schedules are kept in `extras-state.json`, though one only fires if the bot is running at that exact minute.
- `!warn <@user | number> <reason>` gives someone a warning (you can also reply to them, and put a number before the reason to give that many at once, like `!warn @user 2 spamming`), `!unwarn <@user | number>` takes the newest one off (add `all` to clear them all, or `warnnumber 2` to take off number 2 from `!modlog`), and `!modlog` (or `!warnings`) lists everyone with warnings or mutes, or `!modlog <@user | number>` shows one person with the reason for each warning and their mute if they have one. Trusted users and group admins can't be warned. What happens is set per group with `!mod`: `warnenabled` turns the commands on or off (on by default), `warnlimit` is how many warnings it takes (1 to 20, 3 by default), `warnaction` is `notify` (the default, the bot only says so), `kick`, `ban [duration]` or `shush [duration]` (a time like `2h`, or `0` or nothing for one with no end, and a shush deletes their messages like `!shush` does), which can be mixed freely, except that `shush` can't go with `kick` (like `!mod warnaction kick ban 2h`), and `warnexpiry` makes warnings run out after that many days (0 means they never expire). Warnings are kept in `extras-state.json`. (ps, try not to do `!modlog`, it pings all the people with warnings or mutes)
- `!deletelog [1-25]` shows the last messages people deleted or edited in the group, with what they said before. Group admins and trusted users only. It only remembers things since the bot last started, so it can't show an edit to a message that was sent before a restart.

The bot can also warn people by itself when their messages keep getting deleted for cursing. `!mod warncurses <number>` is how many deleted messages it takes (0 turns it off), and `!mod warncursestime <minutes>` is how long the count lasts (1 to 60). The count is per person, starts at their first deleted message, and goes back to 0 when the time is up. Once it goes past the number they get a warning, and then another for each further deleted message in the same window. It works like `!warn`, so it counts toward `warnlimit` and trusted users and admins are skipped. It needs `ENABLE_EXTRA_COMMANDS=1` and the bot has to be a group admin, since it only counts messages it really deleted. The starting numbers for every group come from `WARN_CURSES_DEFAULT` and `WARN_CURSES_TIME_DEFAULT` in `.env` (5 and 5 if they aren't set), and the counts are forgotten when the bot restarts.

`!mod warntrusted <true/false>` decides whether trusted users and group admins can be warned at all. It is on by default, and even then a warning never kicks or bans them. Setting it to false means warnings skip them entirely.

`!mod menudeletetime <0 or 15-60>` makes the bot delete its own menu again after that many seconds, so long menus don't sit in the chat. 0 leaves the menu alone.

`!mod helpmenuenabled <true|false>` turns the help menu on for a chat. It's off by default, and while it's off `!help` just does its old jokee. With it on, `!help` lists the categories and `!help <category>` lists the commands in one. The categories are ai, games, utils, web, moderation and trusted, and people only see the categories and commands they're allowed to use.

`!mod downloadsenabled <true|false>` turns `!song` and `!video` on or off for a chat. It's on by default, and when it's off those two just say a moderator turned them off.

`!slowmode <seconds>` makes everyone in a group wait that long between messages (1 to 3600), `!slowmode off` turns it off, and plain `!slowmode` shows what it's set to. Group admins and trusted users can change it and are never slowed down themselves. The messages that come too fast get deleted, so the bot has to be a group admin for it to do anything. It only counts normal messages, and game answers always go through.

`!mod antispam <true|false>` deletes everything a person sends when they go over the limit, which is more than 6 messages in 8 seconds by default (`!mod spammessages <2-50|default>` and `!mod spamseconds <2-120|default>` change that, and `SPAM_MESSAGES` and `SPAM_SECONDS` in `.env` set the bot wide default). `!mod spamaction <delete|warn|shush> [duration]` decides what else happens: `delete` only deletes, `warn` (the default) also gives them a warning, and `shush` shushes them for the duration (5 minutes unless you give one). Admins and trusted users are never counted, and the bot has to be a group admin to delete or mute anyone. `!mod spamcounts <all|messages|stickers|media>` picks what counts towards the limit. Pick one or more, like `!mod spamcounts stickers media`. It's all of them by default. Pictures, videos, voice notes and files count as media, even with a caption, and raid mode always counts everything.

`!mod raidmode <on|off>` is the panic button for when a group is being flooded. It sets slowmode to 10 seconds (or leaves it alone if it was already longer), blocks links, makes antispam strict (more than 3 messages in 5 seconds) and locks the group to trusted users only. Turning it off puts every one of those settings back how it was.

## Web commands (opt-in)

These live in `web.js` and need `ENABLE_WEB=1`. The results come from a [SearXNG](https://github.com/searxng/searxng) that runs on the same machine, so that has to be up first. Docker is the easy way: run the `searxng/searxng` image bound to `127.0.0.1:8888`, and make sure `json` is in the `formats` of its `settings.yml`, since the bot asks for json results. `SEARXNG_URL` in `.env` is only needed if it lives somewhere else (`http://127.0.0.1:8888` by default).

- `!websearch <query>` sends the top 2 results with a title, the link and a short snippet. The query can be up to 200 characters, and it counts as a heavy command for the cooldown. If searxng can't be reached the bot just says the search failed.
- `!news [topic]` and `!reddit <query>` are the same idea as `!websearch`, just pointed at news and at reddit. `!news` on its own gives world news.
- `!youtube <query>` finds videos and sends the links. (credits to RuBot)
- `!hn [query]` sends the Hacker News front page, or searches the stories if you give it a query.
- `!gif <query>` and `!image <query>` find a gif or a picture and send it. gifs are converted with ffmpeg, so it has to be installed, and if that fails the link gets sent instead.
- `!read <link>` sends the text of a page, `!tldr <link>` summarises it with the ai, and `!screenshot <link>` sends a picture of it. the screenshot needs Chromium and `playwright-core`, set up the same way as `!tscss`. all three count as heavy commands.
- `!expand <link>` follows a short link to where it ends up, `!redirects <link>` shows every hop on the way, and `!archive <link>` looks for the closest copy on the Wayback Machine.
- `!isup <site>` checks if a site answers and how fast, and `!pinghost <host>` times a connection on port 443, then 80, since a real ping needs root.
- `!dns <domain> [type]`, `!whois <domain>` and `!ip <address or domain>` look up dns records (A, AAAA, MX, NS, TXT, CNAME or SOA), who owns a domain, and roughly where an ip is. `!github <user>` or `!github <user>/<repo>` shows a profile or a repo.
- `!ytinfo <link>` shows the title, channel, length and views of a youtube video, and `!song <link or words>` sends its audio as an mp3 (a link has to be a youtube, instagram or tiktok one, 30 minutes and 50 MB at most for youtube, and it counts as a heavy command). `!video <link or words>` sends the video as an mp4 instead (10 minutes and 40 MB at most, 480p, and also a heavy command). With words instead of a link, both list 5 matches and you reply with just a number from 1 to 5 (no command), or `cancel`, within 5 minutes. (picking by number credits to wx bot) All three want `yt-dlp` installed (`pip install yt-dlp`, or point `YTDLP_PATH` at it). `!ytinfo` still works without it, just with less info. Instagram and tiktok links (reels, posts and tiktok videos, 40 MB at most) are downloaded with [lux](https://github.com/iawia002/lux) instead, so that needs to be installed too (point `LUX_PATH` at it if it is not on the PATH). Searching by words only ever finds youtube videos.
- `!pokemon <name or number>`, `!qr <text or link>` (the text goes to a free qr service) and `!flight <flight number>` (the usual route, not live status) are small lookups that use free apis, so they can be slow or down sometimes. `!weather forecast 7 <location>` and `!weather forecast 24 <location>` give the next 7 days or the next 24 hours, plain `!weather` still works the old way.
- every command that takes a link only accepts http and https on the normal web ports, and refuses anything that points at a private or local address, including links that redirect there for the bot hoster's safety

## Welcome messages

`!mod welcomeenabled true` greets people when they join, and `!mod welcomemsg <text>` sets what it says. `[user]` in the text is replaced with a mention of the person who joined.

When two or more people are added in one go the bot sends a single combined message with `[user]` replaced by "new members" instead of tagging each person, so adding a dozen people doesn't flood the group.

## Bad word filter

`!mod antibadword true` turns the filter on for a group. Every ordinary message is scored by a local moderation service and anything that comes back toxic is deleted, as long as the bot is an admin. Commands starting with `!` are skipped. `!mod antibadwordnosay true` does the same but never says anything in the chat, and `!mod antibadwordreport true` adds a line telling people to contact an admin if they think it was a mistake.

`!mod badwordlog <silent|info|debug>` sets how much the bot says when it deletes something. `silent` just asks them to be nice, `info` adds the toxicity score, and `debug` lists every score the model returned.

`!mod badwordthreshold <0.5-0.99|default>` changes how sure the filter has to be before it deletes a message in that group (trusted users only). Lower catches more but gets things wrong more often. The default comes from `BADWORD_THRESHOLD` in `.env` (0.9 if it is not set).

The service lives in `detoxify/` and runs on its own, so auto deploy does not restart it. `BADWORD_MODEL` picks the model: `detoxify` is the default and lighter, `textdetox` is better at Chinese and Japanese but wants more RAM, and `auto` loads both and picks per message: normal Latin text goes to the English detoxify model, which copes much better with slang, and anything in another script goes to textdetox. Short messages are held to a higher bar than long ones, because the multilingual models flag one or two words far too easily, and `BADWORD_SHORT_THRESHOLD` (0.98 by default) sets that bar.

### Pictures (opt-in)

With `BADWORD_VISION=1` set for both the moderation service and the bot, the two settings above also cover images, stickers, view-once media and the preview frame of videos and GIFs. Each picture is checked for explicit content, and any text inside it is read and scored like a normal message, so a rude meme is caught even with no caption. A flagged picture is deleted and counts towards a warning, exactly like a flagged message.

`BADWORD_NSFW_THRESHOLD` (0.85 by default) sets how sure the model has to be before a picture counts as explicit. Verdicts are remembered per picture, so the same sticker sent twice doesn't bother the service twice, and if the service is down or busy the media is simply left alone.

## Communities

When a group is part of a WhatsApp community, the bot shares the `!mod` settings and warnings across every group in it, so a warning in one group counts in all of them. A group that isn't in a community works on its own like before. The bot works out the community by itself from the group info.

- `!mod communitywide <true|false>` decides if a group shares with its community. It's on by default, so a group dedicated to bots can turn it off and keep everything to itself.
- `!mod local <setting>` keeps one setting to this group, for example `!mod local welcomemsg`, and `!mod local <setting> off` makes it follow the community again. `!mod local` on its own lists them.
- When a group first gets linked to a community, every setting where it differs from the community is marked local, so nothing changes by itself. The first group in a community gives the community its starting settings.
- `trustedonly`, `raidmode` and slowmode are always per group. Bans and mutes also stay per group, and a kick or ban at the warning limit only happens in the group the last warning was given in.

## Trusted only mode

`!mod trustedonly true` makes the bot ignore everyone in that group except trusted users and group admins. It is off by default, it only applies in groups, and the group still has to be switched on for the bot to answer at all. Moderation (the badword check and the link blocker) keeps running for everyone, and `!mod trustedonly false` lets everybody back in.

## Direct messages

Commands are off in DMs by default, so the bot ignores everyone except trusted users. A trusted user turns them on for one person with `!mod dmtoggle <number>`, from any chat. Use the full number with the country code, like `6591234567`. Running it again turns them off. If a DM stays silent after you switch it on, WhatsApp may be showing that chat under a hidden ID instead of the phone number.

## Force banned numbers

A phone number can be force banned so that it can never use the bot, in any chat, including private messages. Commands and game answers from that number are ignored without any reply. Moderation such as the anti-badword filter still applies to them in groups. Trusted users can't be force banned.

There are two ways to set the numbers. The first is the `FORCE_BANNED` variable in `.env`, with the numbers separated by commas. Each number needs the country code and digits only, for example `FORCE_BANNED=6512345678,6587654321`. This is read when the bot starts and it works even when the extra commands are turned off.

The second is from chat, using `!special forceban` (trusted users only):

- `!special forceban add <number>` force bans a number.
- `!special forceban remove <number>` removes a number that was added from chat.
- `!special forceban list` shows every force banned number.

Numbers added from chat are saved in `extras-state.json`. Numbers from `.env` can only be removed by editing `FORCE_BANNED` there. Matching is done by phone number, so it can miss someone whose number WhatsApp doesn't share with the bot.

## Blacklist

A blacklisted number is removed from a group the moment they join it, and they get no welcome message. The bot has to be a group admin for the removal to work, and it only acts in groups where it is switched on. Trusted users can't be blacklisted.

- `!blacklist add <number>` blacklists a number, with the country code and digits only, for example `6512345678`
- `!blacklist remove <number>` takes a number off the list
- `!blacklist list` shows every blacklisted number

Only trusted users can use it. The list is saved in `extras-state.json`. Unlike force banning, it only matters when someone joins, so it does not stop a number from using the bot in a group they are already in. Matching is done by phone number.

## Anti-ban protections (opt-in)

`ENABLE_ANTIBAN=1` switches on the protections below. They're in `antiban.js`, and every number here can be changed in `.env`.

- Before each message the bot shows the typing indicator and waits a random 1 to 3 seconds. It sends at most 20 messages a minute and 300 an hour, and a message that waits more than 2 minutes to send gets dropped.
- Each person has to wait 3 seconds between commands, or 10 between heavy ones, and anything sent too soon is ignored. `!plot`, `!pfp`, `!whoami` and `!animsticker` have their own longer cooldowns. Trusted users are exempt from the general cooldown. On top of that, `!pfp` lookups are capped at 30 an hour across everyone, and `!plot` takes at most 10 expressions and 500 characters, because a huge plot can freeze the bot.
- `!slots` and `!blackjack` share one cooldown, and trusted users set it with `!antiban casinocooldown <seconds>`. It defaults to 5 seconds and accepts 0 to 60.
- Messages older than 60 seconds are ignored, so a reconnect doesn't set off a flood of replies. The bot also waits longer after every failed reconnect, up to 5 minutes. If the connection closes mid-send it just carries on.

Trusted users can change things on the fly, and the changes are kept in `antiban-state.json`:

- `!antiban` shows the status, `!antiban banrisk` shows just the ban risk, and `!antiban perminute <n>`, `!antiban perhour <n>` and `!antiban reset` change the rate limits.
- `!messagedelay set <min> <max>` changes the delay, `set 0 0` turns it off, and `!messagedelay reset` restores the default. `!messagecooldown <normal> <heavy>` changes the cooldowns, and `!messagecooldown on` or `off` switches them. `!plot`, `!pfp`, `!whoami` and `!animsticker` each take `setcooldown <seconds>` of their own.
- `!bot on` and `!bot off` stop or resume all sending, and while it's off, commands from other users are ignored.

### Anti-ban plus (opt-in)

Three more protections, on top of the ones above. Needs `ENABLE_ANTIBAN_PLUS=1` as well as `ENABLE_ANTIBAN=1`, since it builds on them.

- If the bot repeats the same text in the same chat within 10 minutes, it makes small changes so the two messages are never identical. Messages with mentions or links are left alone.
- Disconnects, 403s and failed sends raise a ban risk score from 0 to 100, based on the last hour. At 30 the bot slows to half speed, at 60 only replies to commands go out, and at 85 nothing goes out. The score cools down by itself, and `!antiban` shows it.
- Each chat gets its own queue, with replies to commands going first. A message that fails to send is retried up to 2 times, unless the connection closed or WhatsApp answered with a 403.

## Better console logging (opt-in)

If you'd like tidier console output, set `ENABLE_BETTER_LOGGING=1`. Each line gets a timestamp, a level and a tag, like `[03/10/26 14:05:09] [INFO] [conn] Opened connection.`, and incoming messages look like `[03/10/26 14:05:09] +6591234567 (Maxwell) <GRP: group name> hello`, with `<DM>` for direct messages. Long messages are shortened, and errors show the first three lines of the stack trace. Colours only show up when the output goes to a terminal. Under PM2, set `FORCE_COLOR=1` to keep them in the logs, or `NO_COLOR=1` to turn them off. You can also hide parts of each line by setting any of these to `0`: `ENABLE_SHOW_PH` (shows the LID instead of the phone number), `ENABLE_SHOW_GRP` (hides the group name), `ENABLE_SHOW_NAME` (hides the name in brackets) and `ENABLE_SHOW_MESSAGE` (hides the message text). Normal chat is left out of the logs, so only commands and the bot's replies show up. Set `ENABLE_SHOW_CHAT=1` to log every message.

## Auto deploy (opt-in)

With `ENABLE_AUTO_DEPLOY=1` the bot updates itself. Every 2 minutes, or whatever `AUTO_DEPLOY_MINUTES` says, it checks GitHub for new commits. When there are some, it pulls them, checks that every changed `.js` file still parses (if one doesn't, it goes back to the old version and doesn't restart), runs `npm install` if the dependencies changed, saves any running games and the settings, runs `pm2 save` and exits (that save is skipped when the bot isn't under PM2, and if it fails the bot just logs it and restarts anyway). PM2 brings it straight back up, so a push to `main` goes live without anyone touching the Pi. Setting it up takes three things: a `git pull` by hand with credentials that don't prompt, `git branch --set-upstream-to=origin/main main` so the bot knows which branch to follow, and the flag in `.env` followed by `pm2 restart khoibot`. Worth remembering that a broken push goes live too, so check things before pushing. If a pull fails, usually because of local edits on the Pi, the bot logs one error and skips that commit until a newer one arrives.

*meow*
*meow meowww*
