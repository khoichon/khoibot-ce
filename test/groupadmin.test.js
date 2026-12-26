const test = require("node:test");
const assert = require("node:assert");
const { findParticipant } = require("../utils.js");

const admin = { id: "1@lid", phoneNumber: "651@s.whatsapp.net", lid: undefined, admin: "admin" };
const member = { id: "2@lid", phoneNumber: "652@s.whatsapp.net", lid: undefined, admin: null };
const older = { id: "653@s.whatsapp.net", lid: "3@lid", phoneNumber: undefined, admin: null };
const group = [admin, member, older];

test("a missing second id doesn't match the first person in the group", () => {
    assert.strictEqual(findParticipant(group, ["2@lid", undefined]), member);
    assert.strictEqual(findParticipant(group, ["9@lid", undefined]), undefined);
    assert.strictEqual(findParticipant(group, [undefined, undefined]), undefined);
    assert.strictEqual(findParticipant(group, ["", null]), undefined);
});

test("people are found by any of their ids", () => {
    assert.strictEqual(findParticipant(group, ["1@lid", undefined]), admin);
    assert.strictEqual(findParticipant(group, ["651@s.whatsapp.net", undefined]), admin);
    assert.strictEqual(findParticipant(group, ["9@lid", "652@s.whatsapp.net"]), member);
    assert.strictEqual(findParticipant(group, ["3@lid"]), older);
});
