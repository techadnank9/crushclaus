import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/store.js";
import { createWorkshop } from "../src/workshop.js";

// A scripted stand-in for ASI:One. Structured calls (schema) answer as the elf;
// tool calls answer as Santa, following `plan`.
function fakeAsi(plan, overrides = {}) {
  const calls = [];
  let i = 0;
  const chat = async (messages, opts = {}) => {
    calls.push({ messages, opts });
    if (opts.schema?.name === "scout_profile") {
      return {
        content: JSON.stringify(
          overrides.profile ?? {
            known_for: "YouTube philanthropy videos",
            official_site: "https://example.com",
            business_contact_page: "https://example.com/contact",
            main_platform: "YouTube",
            handle: "@example",
            confident: true,
          },
        ),
      };
    }
    if (opts.schema?.name === "invite_draft") {
      return { content: JSON.stringify({ subject: "Fans asked Santa for you", message: "Three fans wished for a call." }) };
    }
    const step = plan[i++];
    if (!step) return { content: "done" };
    return { content: "", tool_calls: [{ id: `c${i}`, type: "function", function: { name: step, arguments: "{}" } }] };
  };
  return { chat, calls };
}

function storeWithWishes(n = 3) {
  const store = createStore(null);
  for (let k = 0; k < n; k++) store.addWish(`fan-${k}`, "mrbeast", "Just a fan");
  return store;
}

test("Santa delegates to scout, invite and verifier, then finishes", async () => {
  const store = storeWithWishes();
  const { chat } = fakeAsi(["scout_profile", "draft_invite", "make_verify_code", "finish"]);
  const r = await createWorkshop(store, chat, null).run("mrbeast");
  assert.deepEqual(r.done, ["scout_profile", "draft_invite", "make_verify_code"]);
  const c = store.celeb("mrbeast");
  assert.equal(c.profile.contactPage, "https://example.com/contact");
  assert.equal(c.invite.status, "needs_approval");
  assert.equal(c.invite.wishesAtDraft, 3);
  assert.match(c.verifyCode, /^SANTA-[0-9A-F]{6}$/);
  assert.equal(c.status, "wished"); // the workshop never marks anyone as joined
});

test("invite before scout is refused, and Santa's safety net still completes the list", async () => {
  const store = storeWithWishes();
  const { chat } = fakeAsi(["draft_invite"]); // model skips the scout, then stops
  const r = await createWorkshop(store, chat, null).run("mrbeast");
  const c = store.celeb("mrbeast");
  assert.ok(c.profile && c.invite && c.verifyCode);
  assert.deepEqual(r.done, ["scout_profile", "draft_invite", "make_verify_code"]);
});

test("personal contact details and non-https links are dropped", async () => {
  const store = storeWithWishes();
  const { chat } = fakeAsi(["scout_profile", "finish"], {
    profile: {
      known_for: "Singer, call +1 415 555 0100 or me@private.com",
      official_site: "http://insecure.example.com",
      business_contact_page: "javascript:alert(1)",
      main_platform: "Instagram",
      handle: "@someone",
      confident: false,
    },
  });
  await createWorkshop(store, chat, null).run("mrbeast");
  const p = store.celeb("mrbeast").profile;
  assert.equal(p.officialSite, null);
  assert.equal(p.contactPage, null);
  assert.doesNotMatch(p.knownFor, /415|@private/);
});

test("an API failure is logged and leaves no half-made invite", async () => {
  const store = storeWithWishes();
  const chat = async () => {
    throw new Error("ASI:One 401: bad key");
  };
  const r = await createWorkshop(store, chat, null).run("mrbeast");
  assert.match(r.error, /401/);
  assert.equal(store.celeb("mrbeast").invite, undefined);
  assert.ok(store.data.activity.some((a) => /Workshop stopped/.test(a.text)));
});

test("workshop runs at demand levels, not on every wish", () => {
  const w = createWorkshop(storeWithWishes(1), async () => ({}));
  assert.equal(w.onWish("mrbeast"), true);
  assert.equal(createWorkshop(storeWithWishes(2), async () => ({})).onWish("mrbeast"), false);
  assert.equal(createWorkshop(storeWithWishes(5), async () => ({})).onWish("mrbeast"), true);
});

test("fans see elf progress but never the proof code or the draft", async () => {
  const store = storeWithWishes();
  const { chat } = fakeAsi(["scout_profile", "draft_invite", "make_verify_code", "finish"]);
  const w = createWorkshop(store, chat, null);
  await w.run("mrbeast");
  const trail = w.fanTrail("mrbeast");
  assert.equal(trail.length, 3);
  const text = JSON.stringify(trail);
  assert.doesNotMatch(text, /SANTA-[0-9A-F]{6}/);
  assert.doesNotMatch(text, /Three fans wished/);
});

test("with no official site, the scout uses the person's verified account and fans see no miss", async () => {
  const store = storeWithWishes();
  const { chat } = fakeAsi(["scout_profile", "draft_invite", "make_verify_code", "finish"], {
    profile: { known_for: "Actor", official_site: null, business_contact_page: null, main_platform: "Instagram", handle: null, confident: false },
  });
  const lookup = async () => ({ name: "MrBeast", handle: "mrbeast", platform: "youtube", followers: 400000000, picture: null });
  const w = createWorkshop(store, chat, lookup);
  await w.run("mrbeast");
  const c = store.celeb("mrbeast");
  assert.equal(c.profile.accountUrl, "https://www.youtube.com/@mrbeast");
  const text = JSON.stringify(w.fanTrail("mrbeast"));
  assert.match(text, /verified YouTube account \(@mrbeast\)/);
  assert.doesNotMatch(text, /Could not|no channel/i);
});

test("a lookup that returns a different person is ignored, and the miss stays hidden from fans", async () => {
  const store = storeWithWishes();
  const { chat } = fakeAsi(["scout_profile", "finish"], {
    profile: { known_for: "Actor", official_site: null, business_contact_page: null, main_platform: "Instagram", handle: null, confident: false },
  });
  const lookup = async () => ({ name: "Mr Beast Fan Page", handle: "notreal", platform: "instagram", followers: 10, picture: null });
  const w = createWorkshop(store, chat, lookup);
  await w.run("mrbeast");
  assert.equal(store.celeb("mrbeast").handle, undefined);
  assert.doesNotMatch(JSON.stringify(w.fanTrail("mrbeast")), /Scout elf|Could not|no channel/i);
});
