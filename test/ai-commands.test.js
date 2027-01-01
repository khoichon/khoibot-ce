const test = require("node:test");
const assert = require("node:assert");
const aiactions = require("../aiactions.js");

test("commands only run when the message asked for something like them", () => {
    const wanted = {
        "start a trivia game": "!trivia",
        "lets play something": "!hangman",
        "flip a coin": "!coin",
        "roll 2 dice": "!roll 2",
        "roast me": "!roast",
        "draw a cat wearing a hat": "!ai imagine a cat wearing a hat",
        "look up black holes": "!wiki black holes",
        "search for cheap laptops": "!websearch cheap laptops",
        "kick @6591234567": "!execute @6591234567",
        "make him stop talking": "!shush @6591234567",
        "warn him for spamming": "!warn @6591234567 spamming",
        "make @6591234567 an admin": "!promote @6591234567",
        "lock the group, mute it": "!mute",
        "turn on slowmode": "!slowmode 10s",
        "turn off the link blocker": "!mod linkblocker false",
        "get me a picture of a dog": "!image dog",
        "can you give us a fun fact": "!fact",
        "whats the weather in singapore": "!weather singapore",
        "run fibonacci of 20": "!func f(n) = n < 2 ? n : f(n - 1) + f(n - 2); f(20)",
        "do 12 * 34": "!calc 12 * 34",
        "act like a pirate, change your personality": "!ai setpersonality preset pirate",
        "yes do it": "!warn @6591234567",
        "run !fact": "!fact",
        "do a joke": "!joke"
    };
    for (const [prompt, command] of Object.entries(wanted)) {
        assert.equal(aiactions.mayRun(prompt, command), true, `${prompt} -> ${command}`);
    }
});

test("commands nobody asked for never run", () => {
    const extras = [
        ["why do cats purr", "!cat"],
        ["do dogs dream", "!dog"],
        ["do you like anime", "!anime info narnia"],
        ["i need to make friends", "!ship Sam Sam"],
        ["show me how photosynthesis works", "!wiki photosynthesis"],
        ["give me 3 reasons to study", "!quote text=study"],
        ["give me advice on sleeping better", "!fact"],
        ["what should i do today", "!roast @6591234567"],
        ["flip a coin", "!roast @6591234567"],
        ["tell me a joke", "!ai imagine a clown"],
        ["run !coin", "!fact"],
        ["make it shorter", "!up"],
        ["how do i boil an egg", "!wiki egg"]
    ];
    for (const [prompt, command] of extras) {
        assert.equal(aiactions.mayRun(prompt, command), false, `${prompt} -> ${command}`);
    }
});

test("the desktop only gets the command list when something was asked for", () => {
    assert.equal(aiactions.wantsCatalog("how do i boil an egg", true), false);
    assert.equal(aiactions.wantsCatalog("show us a picture of a dog", true), true);
    assert.equal(aiactions.wantsCatalog("start a trivia game", true), true);
    assert.equal(aiactions.wantsCatalog("what commands do you have", true), true);
});
