// Celebrity scout, run on Fetch.ai's ASI:One (OpenAI-compatible API with live
// web search). It finds well-known public figures per category so the wish menu
// is not hand-typed. It only returns names; everyone it finds starts as
// "wished" (not joined) like any other name. Needs ASI_ONE_API_KEY.
const BASE = process.env.ASI_ONE_BASE_URL || "https://api.asi1.ai/v1";

export const scoutEnabled = () => Boolean(process.env.ASI_ONE_API_KEY);

export const GROUPS = ["Creators", "Athletes", "Musicians", "Actors", "Founders"];

const SCHEMA = {
  type: "json_schema",
  json_schema: {
    name: "scout_result",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["people"],
      properties: {
        people: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["name", "known_for"],
            properties: {
              name: { type: "string", description: "Full public name of one real, living, adult public figure" },
              known_for: { type: "string", description: "Five words or fewer on what they are known for" },
            },
          },
        },
      },
    },
  },
};

// Returns [{ name, knownFor }] for one category. Throws on API errors.
export async function scout(group, count = 6) {
  if (!GROUPS.includes(group)) throw new Error(`unknown group ${group}`);
  const n = Math.max(1, Math.min(10, Number(count) || 6));
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.ASI_ONE_API_KEY}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model: process.env.ASI_ONE_MODEL || "asi1",
      web_search_options: { search_context_size: "low" },
      response_format: SCHEMA,
      messages: [
        {
          role: "system",
          content:
            "You build a list of famous public figures that fans most want to meet right now. Use web search for who is popular this month. Only real, living adults who are public figures. No private individuals, no minors, no fictional characters.",
        },
        {
          role: "user",
          content: `Category: ${group}. Give the ${n} people fans would most want a 3-minute video call with this month.`,
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`ASI:One ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();
  const parsed = JSON.parse(body.choices?.[0]?.message?.content ?? "{}");
  // A schema shapes the reply; it does not make it true. Keep only sane names.
  return (parsed.people ?? [])
    .filter((p) => typeof p?.name === "string" && /^[\p{L}][\p{L}\p{M}0-9 .'’-]{2,59}$/u.test(p.name.trim()))
    .slice(0, n)
    .map((p) => ({ name: p.name.trim(), knownFor: String(p.known_for ?? "").slice(0, 60) }));
}
