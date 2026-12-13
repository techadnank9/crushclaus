// Tiny JSON-file store. Good enough for a hackathon; swap for a database later.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";

// People shown on the wish menu. status "wished" = has NOT agreed to anything.
// Only status "taking_calls" may ever be offered as bookable.
const SEED_CELEBS = [
  { id: "mrbeast", name: "MrBeast", group: "Creators" },
  { id: "zendaya", name: "Zendaya", group: "Actors" },
  { id: "mkbhd", name: "Marques Brownlee", group: "Creators" },
  { id: "steph-curry", name: "Steph Curry", group: "Athletes" },
  { id: "taylor-swift", name: "Taylor Swift", group: "Musicians" },
  { id: "emma-chamberlain", name: "Emma Chamberlain", group: "Creators" },
  { id: "khaby-lame", name: "Khaby Lame", group: "Creators" },
  { id: "simone-biles", name: "Simone Biles", group: "Athletes" },
  { id: "lionel-messi", name: "Lionel Messi", group: "Athletes" },
  { id: "serena-williams", name: "Serena Williams", group: "Athletes" },
  { id: "bad-bunny", name: "Bad Bunny", group: "Musicians" },
  { id: "billie-eilish", name: "Billie Eilish", group: "Musicians" },
  { id: "ed-sheeran", name: "Ed Sheeran", group: "Musicians" },
  { id: "pedro-pascal", name: "Pedro Pascal", group: "Actors" },
  { id: "timothee-chalamet", name: "Timothee Chalamet", group: "Actors" },
  { id: "ryan-reynolds", name: "Ryan Reynolds", group: "Actors" },
  { id: "sam-altman", name: "Sam Altman", group: "Founders" },
  { id: "jensen-huang", name: "Jensen Huang", group: "Founders" },
  { id: "melanie-perkins", name: "Melanie Perkins", group: "Founders" },
  { id: "brian-chesky", name: "Brian Chesky", group: "Founders" },
];

export function createStore(file) {
  let data = {
    celebs: SEED_CELEBS.map((c) => ({ ...c, status: "wished", slots: [] })),
    wishes: [], // { phone, celebId, purpose, at }
    bookings: [], // { phone, celebId, slot, at }
    sessions: {}, // phone -> { state, ... }
  };
  if (file && existsSync(file)) {
    data = { ...data, ...JSON.parse(readFileSync(file, "utf8")) };
  }

  function save() {
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(data, null, 2));
  }

  const wishCount = (celebId) =>
    data.wishes.filter((w) => w.celebId === celebId).length;

  return {
    data,
    save,
    wishCount,
    session(phone) {
      return (data.sessions[phone] ??= { state: "NEW" });
    },
    // Most wished first, so the menu shows what fans actually want.
    menu() {
      return [...data.celebs].sort(
        (a, b) =>
          (b.status === "taking_calls") - (a.status === "taking_calls") ||
          wishCount(b.id) - wishCount(a.id) ||
          Boolean(b.picture) - Boolean(a.picture) || // scouted people (with a photo) before the starter list
          (b.followers || 0) - (a.followers || 0),
      );
    },
    celeb(id) {
      return data.celebs.find((c) => c.id === id);
    },
    findCelebByName(text) {
      const t = norm(text);
      if (t.length < 3) return null;
      return (
        data.celebs.find((c) => norm(c.name) === t) ??
        data.celebs.find((c) => norm(c.name).includes(t) || t.includes(norm(c.name))) ??
        null
      );
    },
    addCeleb(name) {
      const clean = name.trim().replace(/\s+/g, " ").slice(0, 60);
      const id = norm(clean).replace(/ /g, "-") || `celeb-${data.celebs.length}`;
      let c = data.celebs.find((x) => x.id === id);
      if (!c) {
        c = { id, name: clean, status: "wished", slots: [] };
        data.celebs.push(c);
      }
      return c;
    },
    addWish(phone, celebId, purpose) {
      const existing = data.wishes.find(
        (w) => w.phone === phone && w.celebId === celebId,
      );
      if (existing) {
        existing.purpose = purpose;
        return { position: data.wishes.filter((w) => w.celebId === celebId).indexOf(existing) + 1, duplicate: true };
      }
      data.wishes.push({ phone, celebId, purpose, at: new Date().toISOString() });
      return { position: wishCount(celebId), duplicate: false };
    },
    wishesOf(phone) {
      return data.wishes.filter((w) => w.phone === phone);
    },
    // Invite queue: who Santa should ask, biggest demand first. Nothing is sent
    // from here. A human approves and sends each invite.
    inviteQueue() {
      return data.celebs
        .filter((c) => c.status === "wished" && wishCount(c.id) > 0)
        .map((c) => ({ id: c.id, name: c.name, wishes: wishCount(c.id) }))
        .sort((a, b) => b.wishes - a.wishes);
    },
  };
}

export function norm(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
