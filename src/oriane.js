// Oriane: real creator data (Instagram, TikTok, YouTube) for the Scout.
// One small search per category: verified, public accounts with the biggest
// audiences whose bio matches the category. "basic" projection only (name,
// handle, picture, followers), which is the cheapest tier.
const BASE = process.env.ORIANE_BASE_URL || "https://connect.oriane.xyz";

export const orianeEnabled = () => Boolean(process.env.ORIANE_API_KEY);

const GROUP_QUERY = {
  Creators: { words: ["creator", "youtuber", "vlogger"], min: 1_000_000 },
  Athletes: { words: ["athlete", "footballer", "olympian", "nba"], min: 1_000_000 },
  Musicians: { words: ["singer", "musician", "songwriter", "rapper"], min: 1_000_000 },
  Actors: { words: ["actor", "actress"], min: 1_000_000 },
  Founders: { words: ["founder", "ceo", "entrepreneur"], min: 200_000 },
};

export const ORIANE_GROUPS = Object.keys(GROUP_QUERY);

// Display names often carry emoji and taglines; keep the name part.
function cleanName(s) {
  return String(s ?? "")
    .replace(/[^\p{L}\p{M}\p{N} .'’&-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
}

export function compactFollowers(n) {
  if (!Number.isFinite(n)) return "";
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M followers`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K followers`;
  return `${n} followers`;
}

// Returns [{ name, handle, platform, followers, picture }] for one category.
export async function findCreators(group, count = 6) {
  const q = GROUP_QUERY[group];
  if (!q) throw new Error(`unknown group ${group}`);
  const n = Math.max(1, Math.min(12, Number(count) || 6));
  // Ask for a few extra rows: some are dropped as duplicates or unusable names.
  const url = `${BASE}/rest/profiles/search?limit=${n + 4}&projection=basic&sort=followersCount:desc`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.ORIANE_API_KEY}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({
      operator: "and",
      filters: {
        isVerified: true,
        isPrivate: false,
        followersCount: { min: q.min },
        bio: { includesFuzzy: { values: q.words, operator: "or" } },
      },
    }),
  });
  if (!res.ok) throw new Error(`Oriane ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();
  const seen = new Set();
  const out = [];
  for (const r of body.data?.results ?? []) {
    const name = cleanName(r.displayName) || cleanName(r.handle);
    const key = name.toLowerCase();
    if (name.length < 3 || seen.has(key)) continue;
    seen.add(key);
    const picture = typeof r.profilePictureUrl === "string" && r.profilePictureUrl.startsWith("https://") ? r.profilePictureUrl : null;
    out.push({
      name,
      handle: String(r.handle ?? "").slice(0, 40),
      platform: String(r.platform ?? ""),
      followers: Number(r.followersCount) || 0,
      picture,
    });
    if (out.length === n) break;
  }
  return { people: out, credits: body.metadata?.creditsConsumed ?? null };
}

// Look one person up by name: the biggest verified account whose display name matches.
export async function lookupCreator(name) {
  const res = await fetch(`${BASE}/rest/profiles/search?limit=1&projection=basic&sort=followersCount:desc`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.ORIANE_API_KEY}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(6000),
    body: JSON.stringify({
      operator: "and",
      filters: { isVerified: true, isPrivate: false, displayName: { includesFuzzy: { values: [name] } } },
    }),
  });
  if (!res.ok) throw new Error(`Oriane ${res.status}`);
  const r = (await res.json()).data?.results?.[0];
  if (!r) return null;
  return {
    name: cleanName(r.displayName) || name,
    handle: String(r.handle ?? "").slice(0, 40),
    platform: String(r.platform ?? ""),
    followers: Number(r.followersCount) || 0,
    picture: typeof r.profilePictureUrl === "string" && r.profilePictureUrl.startsWith("https://") ? r.profilePictureUrl : null,
  };
}
