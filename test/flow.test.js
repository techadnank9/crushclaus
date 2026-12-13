import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/store.js";
import { handle, celebJoined, pickNumber } from "../src/flow.js";

const say = async (store, phone, text) => (await handle(store, phone, text)).join("\n");

test("pickNumber reads digits and words, rejects out of range", () => {
  assert.equal(pickNumber("2", 3), 2);
  assert.equal(pickNumber("2!!", 3), 2);
  assert.equal(pickNumber("the second one", 3), 2);
  assert.equal(pickNumber("7", 3), null);
  assert.equal(pickNumber("mrbeast", 3), null);
});

test("fan picks by number and lands on the ask list", async () => {
  const store = createStore(null);
  const menu = await say(store, "a", "hi");
  assert.match(menu, /1 MrBeast/);
  assert.match(await say(store, "a", "1"), /What's it for\?/);
  const done = await say(store, "a", "2");
  assert.match(done, /fan #1 wishing for MrBeast/);
  assert.match(done, /hasn't joined yet/);
  assert.deepEqual(store.inviteQueue(), [{ id: "mrbeast", name: "MrBeast", wishes: 1 }]);
});

test("fan can chat a name instead of a number", async () => {
  const store = createStore(null);
  await say(store, "a", "hi");
  assert.match(await say(store, "a", "zendaya please"), /Zendaya\. What's it for\?/);
  assert.match(await say(store, "a", "it's a gift for my sister"), /fan #1 wishing for Zendaya/);
});

test("unknown name is confirmed before it is added", async () => {
  const store = createStore(null);
  await say(store, "a", "hi");
  assert.match(await say(store, "a", "Keanu Reeves"), /Wish for "Keanu Reeves"\?/);
  assert.match(await say(store, "a", "1"), /Keanu Reeves\. What's it for\?/);
});

test("gibberish repeats the question instead of guessing", async () => {
  const store = createStore(null);
  await say(store, "a", "hi");
  await say(store, "a", "1");
  assert.match(await say(store, "a", "qwrtp zzz"), /Reply with a number/);
  assert.equal(store.data.wishes.length, 0);
});

test("same fan wishing twice is not counted twice", async () => {
  const store = createStore(null);
  for (const t of ["hi", "1", "1", "1", "1", "1"]) await say(store, "a", t);
  assert.equal(store.wishCount("mrbeast"), 1);
});

test("when someone joins, wishers are told and can book a slot", async () => {
  const store = createStore(null);
  for (const t of ["hi", "1", "1"]) await say(store, "a", t);
  const notices = celebJoined(store, "mrbeast", ["Today 5:00 PM", "Sun 11:00 AM"]);
  assert.equal(notices.length, 1);
  assert.match(notices[0].text, /said yes/);
  assert.match(await say(store, "a", "2"), /Booked: 3 minutes with MrBeast, Sun 11:00 AM/);
  assert.equal(store.data.bookings.length, 1);
  assert.deepEqual(store.inviteQueue(), []);
});

test("a person who has not joined is never offered slots", async () => {
  const store = createStore(null);
  await say(store, "a", "hi");
  const r = await say(store, "a", "1");
  assert.doesNotMatch(r, /Pick a slot/);
});
