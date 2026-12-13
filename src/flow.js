// The conversation is a fixed set of steps. Code decides what comes next, so
// every fan gets the same predictable flow. Replies can be a number or plain
// chat; plain chat is mapped onto one of the options on screen.
import { norm } from "./store.js";

const PAGE = 5;
const MOST = "Most wished";
export const PURPOSES = ["Just a fan", "Want advice", "Gift for someone"];

const WORD_NUMBERS = {
  one: 1, first: 1, "1st": 1,
  two: 2, second: 2, "2nd": 2,
  three: 3, third: 3, "3rd": 3,
  four: 4, fourth: 4, "4th": 4,
  five: 5, fifth: 5, "5th": 5,
};

// "2", "2!!", "the second one", "option 3" -> a number, else null.
export function pickNumber(text, max) {
  const t = norm(text);
  const digit = t.match(/^(?:option |number |no )?(\d)\b/);
  let n = digit ? Number(digit[1]) : null;
  if (n === null) {
    for (const w of t.split(" ")) {
      if (WORD_NUMBERS[w]) {
        n = WORD_NUMBERS[w];
        break;
      }
    }
  }
  return n !== null && n >= 1 && n <= max ? n : null;
}

// First step, same as the web app: pick a category, then a person in it.
function showCats(store, s, lead) {
  s.state = "CATS";
  s.page = 0;
  s.group = null;
  const groups = [...new Set(store.menu().map((c) => c.group || "Fan picks"))].sort();
  s.cats = [...groups, MOST];
  const lines = s.cats.map((g, i) => `${i + 1} ${g}`);
  lines.push(`${s.cats.length + 1} Someone else`);
  return `${lead}\n${lines.join("\n")}`;
}

function menuText(store, s) {
  const all = store.menu().filter((c) => !s.group || s.group === MOST || (c.group || "Fan picks") === s.group);
  const page = all.slice(s.page * PAGE, s.page * PAGE + PAGE);
  s.options = page.map((c) => c.id);
  const lines = page.map((c, i) => {
    const tag =
      c.status === "taking_calls"
        ? " (taking calls)"
        : store.wishCount(c.id)
          ? ` (${store.wishCount(c.id)} ${store.wishCount(c.id) === 1 ? "wish" : "wishes"})`
          : "";
    return `${i + 1} ${c.name}${tag}`;
  });
  const hasMore = (s.page + 1) * PAGE < all.length;
  s.moreAt = hasMore ? page.length + 1 : null;
  s.otherAt = page.length + (hasMore ? 2 : 1);
  if (hasMore) lines.push(`${s.moreAt} More names`);
  lines.push(`${s.otherAt} Someone else`);
  lines.push(`0 Back to categories`);
  return lines.join("\n");
}

function showMenu(store, s, lead) {
  s.state = "MENU";
  return `${lead}\n${menuText(store, s)}`;
}

function askPurpose(s, celeb) {
  s.state = "PURPOSE";
  s.celebId = celeb.id;
  return `${celeb.name}. What's it for?\n${PURPOSES.map((p, i) => `${i + 1} ${p}`).join("\n")}`;
}

function askSlot(s, celeb) {
  s.state = "SLOT";
  s.celebId = celeb.id;
  return `${celeb.name} is taking 3-minute calls. Pick a slot:\n${celeb.slots
    .map((x, i) => `${i + 1} ${x}`)
    .join("\n")}`;
}

function afterWish(s) {
  s.state = "AFTER";
  return "1 Add another wish\n2 My wishes\n3 Done";
}

// handle(store, phone, text) -> array of reply strings.
// `mapChat` is optional: an async (text, optionLabels) => index|null used when
// the rules cannot place a chatty reply. Without it the question is repeated.
export async function handle(store, phone, text, mapChat) {
  const s = store.session(phone);
  const out = await step(store, phone, s, String(text ?? "").trim(), mapChat);
  store.save();
  return Array.isArray(out) ? out : [out];
}

async function step(store, phone, s, text, mapChat) {
  const t = norm(text);

  if (s.state === "NEW" || ["hi", "hello", "hey", "start", "menu", "santa"].includes(t)) {
    return showCats(
      store,
      s,
      "Ho ho ho. Santa here. Tell me who you wish to meet and I'll ask them for 3 minutes with you.\nWhat are you into?",
    );
  }

  if (s.state === "CATS") {
    const total = s.cats.length + 1;
    let n = pickNumber(text, total);
    if (n === null) {
      // A name typed straight away skips the category step.
      const named = store.findCelebByName(text);
      if (named) return chosen(store, s, named);
      const i = s.cats.findIndex((g) => t.includes(g.toLowerCase()) || g.toLowerCase().startsWith(t));
      if (i >= 0 && t.length >= 3) n = i + 1;
      else if (/\b(someone else|other|else)\b/.test(t)) n = total;
    }
    if (n === null && mapChat) {
      const i = await mapChat(text, [...s.cats, "Someone else"]);
      if (i !== null) n = i + 1;
    }
    if (n === null) {
      if (t.length >= 3 && t.split(" ").length <= 4) return confirmName(s, text);
      return showCats(store, s, "Didn't catch that. Reply with a number.\nWhat are you into?");
    }
    if (n === total) {
      s.state = "ASK_NAME";
      return "Who? Type their name.";
    }
    s.group = s.cats[n - 1];
    return showMenu(store, s, s.group === MOST ? "Most wished right now:" : `${s.group}. Who do you wish for?`);
  }

  if (s.state === "MENU") {
    if (/^0\b/.test(t) || /\b(back|categories)\b/.test(t)) return showCats(store, s, "What are you into?");
    let n = pickNumber(text, s.otherAt);
    const named = n === null ? store.findCelebByName(text) : null;
    if (named) return chosen(store, s, named);
    if (n === null && /\b(more|next|others)\b/.test(t) && s.moreAt) n = s.moreAt;
    if (n === null && /\b(someone else|other|else)\b/.test(t)) n = s.otherAt;
    if (n === null && mapChat) {
      const labels = [
        ...s.options.map((id) => store.celeb(id).name),
        ...(s.moreAt ? ["More names"] : []),
        "Someone else",
      ];
      const i = await mapChat(text, labels);
      if (i !== null) n = i + 1;
    }
    if (n === null) {
      // Not on the list and not a number: treat it as a name they typed.
      if (t.length >= 3 && t.split(" ").length <= 4) return confirmName(s, text);
      return showMenu(store, s, "Didn't catch that. Reply with a number.");
    }
    if (n === s.moreAt) {
      s.page += 1;
      return showMenu(store, s, "More names:");
    }
    if (n === s.otherAt) {
      s.state = "ASK_NAME";
      return "Who? Type their name.";
    }
    return chosen(store, s, store.celeb(s.options[n - 1]));
  }

  if (s.state === "ASK_NAME") {
    const named = store.findCelebByName(text);
    if (named) return chosen(store, s, named);
    if (t.length < 3) return "Type their full name.";
    return confirmName(s, text);
  }

  if (s.state === "CONFIRM_NAME") {
    const n = pickNumber(text, 2) ?? (/\b(yes|yep|yeah|correct|right)\b/.test(t) ? 1 : /\b(no|nope|list)\b/.test(t) ? 2 : null);
    if (n === 1) return chosen(store, s, store.addCeleb(s.pendingName));
    if (n === 2) {
      return showCats(store, s, "What are you into?");
    }
    return `Wish for "${s.pendingName}"?\n1 Yes\n2 Show the list`;
  }

  if (s.state === "PURPOSE") {
    let n = pickNumber(text, PURPOSES.length);
    if (n === null) {
      if (/\b(advice|question|ask|help)\b/.test(t)) n = 2;
      else if (/\b(gift|present|birthday|for my|surprise)\b/.test(t)) n = 3;
      else if (/\b(fan|love|just)\b/.test(t)) n = 1;
    }
    if (n === null && mapChat) {
      const i = await mapChat(text, PURPOSES);
      if (i !== null) n = i + 1;
    }
    const celeb = store.celeb(s.celebId);
    if (n === null) return askPurpose(s, celeb).replace(/^.*\n/, "Reply with a number. What's it for?\n");
    const { position, duplicate } = store.addWish(phone, celeb.id, PURPOSES[n - 1]);
    const lead = duplicate
      ? `You already wished for ${celeb.name}. You're fan #${position} on that list.`
      : `Done. You're fan #${position} wishing for ${celeb.name}.`;
    return `${lead}\n${celeb.name} hasn't joined yet. They're on Santa's ask list, and I'll text you if they say yes.\n${afterWish(s)}`;
  }

  if (s.state === "SLOT") {
    const celeb = store.celeb(s.celebId);
    const n = pickNumber(text, celeb.slots.length);
    if (n === null) return askSlot(s, celeb).replace(/^.*\n/, "Reply with a number. Pick a slot:\n");
    const slot = celeb.slots[n - 1];
    store.data.bookings.push({ phone, celebId: celeb.id, slot, at: new Date().toISOString() });
    s.state = "AFTER";
    return `Booked: 3 minutes with ${celeb.name}, ${slot}. Your call link comes 5 minutes before.\n1 Add another wish\n2 My wishes\n3 Done`;
  }

  if (s.state === "AFTER") {
    let n = pickNumber(text, 3);
    if (n === null) {
      if (/\b(another|add|more)\b/.test(t)) n = 1;
      else if (/\b(my|wishes|list|status)\b/.test(t)) n = 2;
      else if (/\b(done|bye|thanks|thank you|no)\b/.test(t)) n = 3;
    }
    if (n === 1) {
      return showCats(store, s, "Who else? What are you into?");
    }
    if (n === 2) {
      const mine = store.wishesOf(phone);
      const lines = mine.map((w) => {
        const c = store.celeb(w.celebId);
        const st = c.status === "taking_calls" ? "said yes" : "not joined yet";
        const k = store.wishCount(c.id);
        return `- ${c.name}: ${st} (${k} ${k === 1 ? "wish" : "wishes"})`;
      });
      return `Your wishes:\n${lines.join("\n") || "- none yet"}\n${afterWish(s)}`;
    }
    if (n === 3) {
      s.state = "IDLE";
      return "Merry Christmas. Text me any time to add a wish.";
    }
    return `Reply with a number.\n${afterWish(s)}`;
  }

  // IDLE or anything unexpected: start over at the menu.
  return showCats(store, s, "Santa here. What are you into?");
}

function confirmName(s, text) {
  s.state = "CONFIRM_NAME";
  s.pendingName = text.trim().replace(/\s+/g, " ").slice(0, 60);
  return `Wish for "${s.pendingName}"?\n1 Yes\n2 Show the list`;
}

function chosen(store, s, celeb) {
  return celeb.status === "taking_calls" && celeb.slots.length
    ? askSlot(s, celeb)
    : askPurpose(s, celeb);
}

// Called when a real, verified person agrees to take calls. Returns the texts
// to send to every fan who wished for them.
export function celebJoined(store, celebId, slots) {
  const celeb = store.celeb(celebId);
  if (!celeb) throw new Error(`unknown celeb ${celebId}`);
  celeb.status = "taking_calls";
  celeb.slots = slots.slice(0, 3);
  const notices = [];
  for (const w of store.data.wishes.filter((x) => x.celebId === celebId)) {
    const s = store.session(w.phone);
    notices.push({ phone: w.phone, text: `Good news from Santa: ${celeb.name} said yes.\n${askSlot(s, celeb)}` });
  }
  store.save();
  return notices;
}
