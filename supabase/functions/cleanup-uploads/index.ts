// Cleanup of unused uploads (Supabase Edge Function "cleanup-uploads").
// The join form uploads photos and screenshots into creator-uploads/pending/ before it
// submits. Uploads that never became part of a registration (abandoned forms, abuse) are
// deleted here once they are 24 hours old. public.stale_pending_uploads() picks them
// (migration 20261204000000_security_fixes.sql); deleting goes through the Storage API.
//
// POST, header x-cron-key = IG_CRON_SECRET (the same secret as the Instagram refresh).
// Run it daily with pg_cron (docs/ONBOARDING.md, "Housekeeping").
// Deploy with JWT verification OFF; the secret header is the check:
//   supabase functions deploy cleanup-uploads --no-verify-jwt

const CRON = Deno.env.get("CRON_SECRET") || Deno.env.get("IG_CRON_SECRET") || "";
const SB = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
const SERVICE = Deno.env.get("RT_SERVICE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const PATH = /^pending\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/;

const headers = (): Record<string, string> => {
  const h: Record<string, string> = { apikey: SERVICE, "Content-Type": "application/json" };
  if (!SERVICE.startsWith("sb_")) h.Authorization = `Bearer ${SERVICE}`; // legacy JWT keys
  return h;
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!CRON || req.headers.get("x-cron-key") !== CRON) return json({ error: "Forbidden" }, 403);
  if (!SB || !SERVICE) return json({ error: "Not configured" }, 503);

  const r = await fetch(`${SB}/rest/v1/rpc/stale_pending_uploads`, { method: "POST", headers: headers(), body: JSON.stringify({ p_limit: 500 }) });
  if (!r.ok) { console.error("stale_pending_uploads", r.status, await r.text()); return json({ error: "Lookup failed" }, 500); }
  const names = ((await r.json()) as string[] || []).filter((n) => PATH.test(n)); // never anything outside pending/

  let deleted = 0;
  for (let i = 0; i < names.length; i += 100) {
    const batch = names.slice(i, i + 100);
    const d = await fetch(`${SB}/storage/v1/object/creator-uploads`, { method: "DELETE", headers: headers(), body: JSON.stringify({ prefixes: batch }) });
    if (!d.ok) { console.error("delete", d.status, await d.text()); return json({ deleted, error: "Delete failed" }, 500); }
    const out = await d.json().catch(() => []);
    deleted += Array.isArray(out) ? out.length : 0;
  }
  return json({ found: names.length, deleted });
});
