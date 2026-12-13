// Linq adapter: send a text, and read an inbound webhook.
// Send shape is from Linq's docs (POST /api/partner/v3/messages).
// Inbound shape follows the documented 2026-02-03 webhook version
// (event_type, data.sender_handle.handle, data.parts); older shapes are
// tolerated and the server logs the raw body.
const BASE = process.env.LINQ_BASE_URL || "https://api.linqapp.com/api/partner/v3";

export const linqEnabled = () => Boolean(process.env.LINQ_API_KEY);

export async function sendText(to, text) {
  const res = await fetch(`${BASE}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.LINQ_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      to: [to],
      message: { parts: [{ type: "text", value: text }] },
    }),
  });
  if (!res.ok) {
    throw new Error(`Linq send failed: ${res.status} ${await res.text()}`);
  }
}

export function parseInbound(body) {
  const type = body?.event_type ?? body?.type ?? body?.event;
  if (type && type !== "message.received") return null;
  const d = body?.data ?? body?.payload ?? body;
  const m = d?.message ?? d;
  // Never react to our own outbound messages.
  if (m?.direction === "outbound" || m?.sender_handle?.is_me || d?.chat?.is_group) return null;
  const from =
    m?.sender_handle?.handle ?? m?.from_handle?.handle ?? m?.from ?? m?.sender?.handle ?? d?.from;
  const parts = m?.parts ?? m?.message?.parts;
  const text = Array.isArray(parts)
    ? parts.filter((p) => p?.type === "text").map((p) => p.value).join(" ")
    : (m?.text ?? m?.body);
  if (typeof from !== "string" || typeof text !== "string" || !text.trim()) return null;
  return { from, text };
}
