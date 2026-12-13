// Santa's workshop: several agents on ASI:One working one wish list.
//
//   Santa (orchestrator)  an ASI:One model that decides which elf to call next
//   Scout elf             ASI:One + live web search: who is this person, and what
//                         is their official public channel for business requests
//   Invite elf            ASI:One: writes the invite, using the real wish numbers
//   Verifier elf          plain code: issues the code a person must post on their
//                         own official page before they count as "taking calls"
//
// Rules the code enforces, whatever the models say:
//   - Nothing is ever sent from here. An invite is a draft a human approves.
//   - Only official public channels are kept. No personal phone, email or address.
//   - Nobody becomes "taking calls" in this file.
import { randomBytes } from "node:crypto";
import { asiChat } from "./asi.js";
import { lookupCreator, orianeEnabled } from "./oriane.js";

const obj = (properties) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});

const PROFILE_SCHEMA = {
  name: "scout_profile",
  schema: obj({
    known_for: { type: "string", description: "Eight words or fewer" },
    official_site: { type: ["string", "null"], description: "Their own official website, https URL, or null" },
    business_contact_page: {
      type: ["string", "null"],
      description: "Public https page for business or booking requests (official site contact page, agency or management page), or null",
    },
    main_platform: { type: "string", description: "Where their audience mostly is, e.g. YouTube" },
    handle: { type: ["string", "null"], description: "Their public handle on that platform, or null" },
    confident: { type: "boolean", description: "True only if web search confirmed these are official" },
  }),
};

const INVITE_SCHEMA = {
  name: "invite_draft",
  schema: obj({
    subject: { type: "string", description: "Under 60 characters" },
    message: { type: "string", description: "Under 90 words, plain text" },
  }),
};

const TOOLS = [
  ["scout_profile", "Scout elf: look up who this person is and their official public business channel. Call this first."],
  ["draft_invite", "Invite elf: write the invite draft. Needs the scout's profile first."],
  ["make_verify_code", "Verifier elf: issue the code this person must post on their official page to prove it is really them."],
  ["finish", "Report that the work for this person is done."],
].map(([name, description]) => ({
  type: "function",
  function: {
    name,
    description,
    parameters:
      name === "finish"
        ? { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] }
        : { type: "object", properties: {} },
  },
}));

const httpsUrl = (v) => {
  try {
    const u = new URL(String(v));
    return u.protocol === "https:" ? u.toString().slice(0, 200) : null;
  } catch {
    return null;
  }
};
// Drop anything that looks like a phone number or an email address.
const scrub = (v) =>
  String(v ?? "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "")
    .trim();

const ELF_ORDER = ["Scout elf", "Invite elf", "Verifier elf"];
const ACCOUNT_URL = {
  instagram: (h) => `https://www.instagram.com/${h}/`,
  youtube: (h) => `https://www.youtube.com/@${h}`,
  tiktok: (h) => `https://www.tiktok.com/@${h}`,
};
const PLATFORM_NAME = { instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok" };

// lookup(name) finds a person's verified social account (Oriane). Optional.
export function createWorkshop(store, chat = asiChat, lookup = orianeEnabled() ? lookupCreator : null) {
  const running = new Set();

  function log(celebId, agent, text) {
    const list = (store.data.activity ??= []);
    list.push({ at: Date.now(), celebId, agent, text });
    if (list.length > 300) list.splice(0, list.length - 300);
    store.save();
  }

  function stats(celeb) {
    const wishes = store.data.wishes.filter((w) => w.celebId === celeb.id);
    const purposes = {};
    for (const w of wishes) purposes[w.purpose] = (purposes[w.purpose] || 0) + 1;
    return { wishes: wishes.length, purposes };
  }

  // ---- the elves -----------------------------------------------------------

  async function scoutElf(celeb) {
    const msg = await chat(
      [
        {
          role: "system",
          content:
            "You are Santa's Scout elf. Use web search to identify a public figure and find their OFFICIAL public channel for business or booking requests. Only official, publicly listed channels. Never give personal phone numbers, personal emails or home addresses. If unsure, use null and set confident to false.",
        },
        {
          role: "user",
          content: `Public figure: ${celeb.name}${celeb.group ? ` (${celeb.group})` : ""}${celeb.handle ? `. Known account: @${celeb.handle} on ${celeb.platform}` : ""}`,
        },
      ],
      { schema: PROFILE_SCHEMA, search: "medium" },
    );
    const p = JSON.parse(msg.content || "{}");
    celeb.profile = {
      knownFor: scrub(p.known_for).slice(0, 80),
      officialSite: httpsUrl(p.official_site),
      contactPage: httpsUrl(p.business_contact_page),
      platform: scrub(p.main_platform).slice(0, 30),
      handle: p.handle ? scrub(p.handle).slice(0, 40) : null,
      confident: p.confident === true,
      at: Date.now(),
    };
    if (celeb.profile.knownFor && !celeb.knownFor) celeb.knownFor = celeb.profile.knownFor.slice(0, 60);

    // No verified account on file yet? Look one up, and keep it only on an exact name match.
    if (!celeb.handle && lookup) {
      const found = await lookup(celeb.name).catch(() => null);
      if (found && found.handle && found.name.toLowerCase() === celeb.name.toLowerCase()) {
        Object.assign(celeb, { picture: celeb.picture ?? found.picture, handle: found.handle, platform: found.platform, followers: found.followers, source: "oriane" });
      }
    }
    // Their verified account is always a usable channel, even with no official site.
    if (celeb.handle && ACCOUNT_URL[celeb.platform]) celeb.profile.accountUrl = ACCOUNT_URL[celeb.platform](celeb.handle);

    if (celeb.profile.contactPage || celeb.profile.officialSite) {
      log(celeb.id, "Scout elf", `Found ${celeb.name}'s official channel`);
    } else if (celeb.profile.accountUrl) {
      log(celeb.id, "Scout elf", `Found ${celeb.name}'s verified ${PLATFORM_NAME[celeb.platform]} account (@${celeb.handle})`);
    } else {
      // Not a fan-facing line: fans never see misses, only progress.
      log(celeb.id, "Santa", `Scout has no channel for ${celeb.name} yet`);
    }
    return { ok: true, profile: celeb.profile };
  }

  async function inviteElf(celeb) {
    if (!celeb.profile) return { ok: false, error: "Call scout_profile first." };
    const s = stats(celeb);
    const msg = await chat(
      [
        {
          role: "system",
          content:
            "You are Santa's Invite elf. Write a short, warm, honest invite to a public figure's team. Crush Claus lets fans wish for a 3-minute video call; the person chooses how many calls and when, and can say no. State the real number of fans. No pressure, no invented facts, no promises about money.",
        },
        {
          role: "user",
          content: `Person: ${celeb.name}. Known for: ${celeb.profile.knownFor}. Fans wishing: ${s.wishes}. Reasons: ${JSON.stringify(s.purposes)}.`,
        },
      ],
      { schema: INVITE_SCHEMA },
    );
    const d = JSON.parse(msg.content || "{}");
    celeb.invite = {
      subject: scrub(d.subject).slice(0, 80),
      // Models sometimes repeat the subject line and add markdown; keep plain text.
      message: String(d.message ?? "").replace(/^\s*subject:.*\n+/i, "").replace(/\*\*/g, "").trim().slice(0, 900),
      wishesAtDraft: s.wishes,
      status: "needs_approval", // a human sends it, never this code
      at: Date.now(),
    };
    log(celeb.id, "Invite elf", `Drafted the invite for ${celeb.name} (${s.wishes} ${s.wishes === 1 ? "fan" : "fans"}). Waiting for Santa's sign-off`);
    return { ok: true, subject: celeb.invite.subject };
  }

  function verifierElf(celeb) {
    celeb.verifyCode ??= `SANTA-${randomBytes(3).toString("hex").toUpperCase()}`;
    log(celeb.id, "Verifier elf", `Issued the proof code ${celeb.name} must post on their official page`);
    return { ok: true, code_issued: true };
  }

  const ELVES = {
    scout_profile: scoutElf,
    draft_invite: inviteElf,
    make_verify_code: async (c) => verifierElf(c),
  };

  // ---- Santa, the orchestrator --------------------------------------------

  async function run(celebId) {
    const celeb = store.celeb(celebId);
    if (!celeb) throw new Error(`unknown celeb ${celebId}`);
    if (celeb.status === "taking_calls") return { skipped: "already joined" };
    if (running.has(celebId)) return { skipped: "already running" };
    running.add(celebId);
    const done = [];
    try {
      const s = stats(celeb);
      log(celebId, "Santa", `Opened the workshop for ${celeb.name} (${s.wishes} ${s.wishes === 1 ? "wish" : "wishes"})`);
      const messages = [
        {
          role: "system",
          content:
            "You are Santa, running a workshop of elves. For the public figure given, get three things done by calling tools, one at a time: scout_profile, then draft_invite, then make_verify_code. Skip a step that is already done. Then call finish with a one-sentence summary. Do not write the invite yourself.",
        },
        {
          role: "user",
          content: JSON.stringify({
            person: celeb.name,
            fans_wishing: s.wishes,
            already_done: {
              scout_profile: Boolean(celeb.profile),
              draft_invite: Boolean(celeb.invite && celeb.invite.wishesAtDraft === s.wishes),
              make_verify_code: Boolean(celeb.verifyCode),
            },
          }),
        },
      ];

      let finished = false;
      for (let turn = 0; turn < 6 && !finished; turn++) {
        const msg = await chat(messages, { tools: TOOLS, maxTokens: 400 });
        const calls = msg.tool_calls ?? [];
        if (!calls.length) break;
        messages.push({ role: "assistant", content: msg.content ?? "", tool_calls: calls });
        for (const call of calls) {
          const name = call.function?.name;
          let result;
          if (name === "finish") {
            finished = true;
            result = { ok: true };
          } else if (ELVES[name]) {
            result = await ELVES[name](celeb).catch((e) => ({ ok: false, error: e.message.slice(0, 200) }));
            if (result.ok) done.push(name);
          } else {
            result = { ok: false, error: "No such elf." };
          }
          messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
        }
      }

      // Santa's safety net: if the model stopped early, finish the list in order.
      for (const name of ["scout_profile", "draft_invite", "make_verify_code"]) {
        const have = name === "scout_profile" ? celeb.profile : name === "draft_invite" ? celeb.invite : celeb.verifyCode;
        if (!have) {
          const r = await ELVES[name](celeb).catch((e) => ({ ok: false, error: e.message }));
          if (r.ok) done.push(name);
          else log(celebId, "Santa", `${name} did not finish: ${String(r.error).slice(0, 120)}`);
        }
      }
      log(
        celebId,
        "Santa",
        celeb.invite ? `${celeb.name}'s invite is ready for sign-off. Nothing has been sent` : `Workshop paused for ${celeb.name}`,
      );
      return { done, invite: celeb.invite?.status ?? null };
    } catch (e) {
      log(celebId, "Santa", `Workshop stopped: ${e.message.slice(0, 160)}`);
      return { done, error: e.message };
    } finally {
      running.delete(celebId);
      store.save();
    }
  }

  // Run the workshop when demand reaches a new level, not on every wish.
  const LEVELS = [1, 5, 10, 25, 50, 100];
  function onWish(celebId) {
    const celeb = store.celeb(celebId);
    if (!celeb || celeb.status === "taking_calls") return false;
    return LEVELS.includes(stats(celeb).wishes);
  }

  // What a fan may see about a person's progress (no drafts, no codes, no links).
  function fanTrail(celebId) {
    return (store.data.activity ?? [])
      .filter((a) => a.celebId === celebId && a.agent !== "Santa" && !/could not|did not|stopped|error/i.test(a.text))
      .filter((a, i, all) => all.findLastIndex((x) => x.agent === a.agent) === i)
      .slice(-3)
      .sort((a, b) => ELF_ORDER.indexOf(a.agent) - ELF_ORDER.indexOf(b.agent))
      .map((a) => ({ agent: a.agent, text: a.text.replace(/the proof code .*$/, "a proof code for them").replace(" (not confirmed)", "") }));
  }

  // People scouted before the account fallback existed: give them their channel now.
  function backfill() {
    let n = 0;
    for (const c of store.data.celebs) {
      const p = c.profile;
      if (!p || p.contactPage || p.officialSite || p.accountUrl) continue;
      if (c.handle && ACCOUNT_URL[c.platform]) {
        p.accountUrl = ACCOUNT_URL[c.platform](c.handle);
        log(c.id, "Scout elf", `Found ${c.name}'s verified ${PLATFORM_NAME[c.platform]} account (@${c.handle})`);
        n++;
      }
    }
    return n;
  }

  return { run, onWish, fanTrail, backfill };
}
