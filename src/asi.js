// Thin client for Fetch.ai's ASI:One (OpenAI-compatible chat completions).
// Every agent in the workshop talks to the model through this one function,
// so tests can swap it for a scripted stand-in.
const BASE = process.env.ASI_ONE_BASE_URL || "https://api.asi1.ai/v1";

export const asiEnabled = () => Boolean(process.env.ASI_ONE_API_KEY);

// opts: { tools, schema: { name, schema }, search: "low" | "medium" | "high", maxTokens }
// Returns the assistant message: { content, tool_calls }.
export async function asiChat(messages, opts = {}) {
  const body = {
    model: process.env.ASI_ONE_MODEL || "asi1",
    messages,
    max_tokens: opts.maxTokens ?? 900,
  };
  if (opts.tools) body.tools = opts.tools;
  if (opts.search) body.web_search_options = { search_context_size: opts.search };
  if (opts.schema) {
    body.response_format = {
      type: "json_schema",
      json_schema: { name: opts.schema.name, strict: true, schema: opts.schema.schema },
    };
  }
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.ASI_ONE_API_KEY}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(90_000),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`ASI:One ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = await res.json();
  return json.choices?.[0]?.message ?? { content: "" };
}
