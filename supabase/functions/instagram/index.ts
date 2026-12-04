// Instagram check (Supabase Edge Function "instagram").
// Looks up Instagram handles with Meta's Business Discovery API and stores the result
// in public.ig_lookups (see migration 20261202000000_instagram_check.sql).
//
// POST { action: "check", handle }        anyone (join form). Cached 24 h, rate limited.
// POST { action: "refresh", handles: [] } reviewers only (Authorization: their login). Max 25.
// POST { action: "cron" }                  header x-cron-key = IG_CRON_SECRET. Refreshes 15 stale handles.
//
// Secrets (Supabase dashboard -> Edge Functions -> Secrets), never in the repo:
//   META_ACCESS_TOKEN   token with instagram_basic + instagram_manage_insights + pages_show_list + pages_read_engagement
//   META_IG_USER_ID     the ID of OUR Instagram professional account (not the creators')
//   META_GRAPH_VERSION  optional, e.g. v24.0
//   IG_CRON_SECRET      optional, any long random string, for the scheduled refresh
// Deploy with JWT verification OFF (the site uses a publishable key, not a JWT):
//   supabase functions deploy instagram --no-verify-jwt

const GRAPH = Deno.env.get("META_GRAPH_VERSION") || "v24.0";
const IG_ID = Deno.env.get("META_IG_USER_ID") || "";
const TOKEN = Deno.env.get("META_ACCESS_TOKEN") || "";
const CRON = Deno.env.get("IG_CRON_SECRET") || "";
const SB = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
const SERVICE = Deno.env.get("RT_SERVICE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const ORIGINS = ["https://rightteam.in", "https://www.rightteam.in", "http://localhost:5510"];
const HANDLE = /^[a-z0-9._]{1,30}$/;
const FRESH_MS = 24 * 3600 * 1000;

type Result = { handle: string; status: string; username?: string; name?: string; followers?: number; media_count?: number };

const cors = (req: Request) => {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
};
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });

const keyHeaders = (key: string, bearer?: string): Record<string, string> => {
  const h: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (bearer) h.Authorization = `Bearer ${bearer}`;
  else if (!key.startsWith("sb_")) h.Authorization = `Bearer ${key}`; // legacy JWT keys
  return h;
};
async function rpc(fn: string, body: unknown, key = SERVICE, bearer?: string) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: keyHeaders(key, bearer), body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${(j && j.message) || ""}`);
  return j;
}

export const normHandle = (v: unknown) => {
  let s = String(v ?? "").trim().replace(/\s+/g, "");
  const m = s.match(/(?:instagram\.com|instagr\.am)\/(?:stories\/)?([^/?#]+)/i);
  if (m) s = /^(p|reel|reels|tv|explore|accounts)$/i.test(m[1]) ? "" : m[1]; // a post link has no handle in it
  return s.replace(/^@+/, "").replace(/[/?#].*$/, "").toLowerCase();
};

async function hashIp(req: Request) {
  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`rt-ig:${CRON}:${ip}`));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

// one Business Discovery call. Returns found / not_found, or throws for anything else.
async function lookup(handle: string): Promise<Result> {
  const u = new URL(`https://graph.facebook.com/${GRAPH}/${IG_ID}`);
  u.searchParams.set("fields", `business_discovery.username(${handle}){username,name,followers_count,follows_count,media_count}`);
  u.searchParams.set("access_token", TOKEN);
  const r = await fetch(u);
  const j = await r.json().catch(() => ({}));
  const bd = j && j.business_discovery;
  if (r.ok && bd) {
    const rec = { username: bd.username, name: bd.name || "", followers: bd.followers_count ?? null, follows: bd.follows_count ?? null, media_count: bd.media_count ?? null };
    await rpc("ig_record", { p_handle: handle, p_status: "found", p: rec });
    return { handle, status: "found", username: bd.username, name: bd.name || "", followers: bd.followers_count, media_count: bd.media_count };
  }
  const e = (j && j.error) || {};
  // 110 / 2207013 = no Business or Creator account with that username (wrong handle, or a personal account)
  if (e.code === 110 || e.error_subcode === 2207013 || /cannot find|invalid user|does not exist/i.test(e.message || "")) {
    await rpc("ig_record", { p_handle: handle, p_status: "not_found", p: {} });
    return { handle, status: "not_found" };
  }
  if ([4, 17, 32, 613, 80002].includes(e.code)) throw Object.assign(new Error("Meta rate limit"), { kind: "busy" });
  if (e.code === 190) throw Object.assign(new Error("Meta token expired or invalid"), { kind: "config" });
  throw Object.assign(new Error(`Meta error ${e.code || r.status}: ${e.message || ""}`), { kind: "meta" });
}

const pub = (row: Record<string, unknown> | null, handle: string): Result =>
  row ? { handle, status: String(row.status), username: row.username as string, name: row.name as string,
          followers: row.followers as number, media_count: row.media_count as number } : { handle, status: "unknown" };

// several handles in a row, stopping politely at Meta's limits
async function refreshMany(handles: string[], who: string) {
  const out: Result[] = [];
  for (const h of handles) {
    if (!HANDLE.test(h)) { out.push({ handle: h, status: "invalid" }); continue; }
    if ((await rpc("ig_gate", { p_ip_hash: who, p_public: false })) !== "ok") { out.push({ handle: h, status: "busy" }); break; }
    try { out.push(await lookup(h)); }
    catch (err) {
      const kind = (err as { kind?: string }).kind || "error";
      out.push({ handle: h, status: kind });
      if (kind === "busy" || kind === "config") break;
    }
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "POST only" }, 405);
  if (!IG_ID || !TOKEN || !SB || !SERVICE) return json(req, { status: "unavailable" }, 503);
  const body = await req.json().catch(() => ({}));

  try {
    if (body.action === "check") {
      const handle = normHandle(body.handle);
      if (!HANDLE.test(handle)) return json(req, { handle, status: "invalid" }, 400);
      const cached = await rpc("ig_get", { p_handle: handle });
      if (cached && Date.now() - Date.parse(cached.checked_at) < FRESH_MS) return json(req, pub(cached, handle));
      const gate = await rpc("ig_gate", { p_ip_hash: await hashIp(req), p_public: true });
      if (gate !== "ok") return json(req, { handle, status: "busy" }, 429);
      try { return json(req, await lookup(handle)); }
      catch (err) { console.error(err); return json(req, { handle, status: "unavailable" }, 503); }
    }

    if (body.action === "refresh") {
      const auth = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const key = req.headers.get("apikey") || ANON;
      const ok = auth && key ? await rpc("is_admin", {}, key, auth).catch(() => false) : false;
      if (ok !== true) return json(req, { error: "Reviewers only" }, 403);
      const list = (Array.isArray(body.handles) ? body.handles : []).map(normHandle).slice(0, 25);
      return json(req, { results: await refreshMany(list, "admin") });
    }

    if (body.action === "cron") {
      if (!CRON || req.headers.get("x-cron-key") !== CRON) return json(req, { error: "Forbidden" }, 403);
      const stale: string[] = await rpc("ig_stale", { p_limit: 15 });
      return json(req, { results: await refreshMany(stale, "cron") });
    }

    return json(req, { error: "Unknown action" }, 400);
  } catch (err) {
    console.error(err);
    return json(req, { error: "Something went wrong" }, 500);
  }
});
