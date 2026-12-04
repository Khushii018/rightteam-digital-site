/* Feature flags + event log for the website (the mobile app does the same with the same two calls).
     POST /rest/v1/rpc/client_config  { p_platform, p_version, p_install_id }  -> { flags, update }
     POST /rest/v1/rpc/log_events     { p_events: [{name, level, props}], p_source, p_session, p_install, p_version }
   See supabase/migrations/20261205000000_observability.sql and docs/PLATFORM_PLAN.md.

   Never send personal data in props: no names, handles, emails, phone numbers or free text the
   visitor typed. The server drops unknown keys and anything that looks like an email or a phone
   number, but don't rely on that.

   Usage:  RTCore.flags.then((f) => f.join_open)      // resolves within ~1.5 s, defaults if offline
           RTCore.log("form.step.view", { step: 1 })  // batched, sent every few seconds and on leave */
(() => {
  const VERSION = "2026.12.5"; // bump with the ?v= of this file; flags can target versions
  const TIMEOUT_MS = 1500;     // the form must not wait longer than this for flags
  const BATCH = 20, EVERY_MS = 4000; // the server takes at most 25 events per call
  const DEFAULTS = { join_open: true, join_ig_lookup: true, client_events: true, join_requires_login: false, join_ig_autofill: false };

  const CFG = (window.RT && RT.site && RT.site.onboarding) || {};
  const API = (CFG.supabaseUrl || "").replace(/\/$/, "");
  const KEY = CFG.supabaseAnonKey || "";
  const READY = !!(API && KEY);
  const rid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now());
  const stored = (store, k) => { try { let v = store.getItem(k); if (!v) { v = rid(); store.setItem(k, v); } return v; } catch { return rid(); } };
  const install = stored(localStorage, "rt-iid");  // random per device, only used for gradual rollouts
  const session = stored(sessionStorage, "rt-sid"); // random per tab
  const post = (fn, body, keepalive = false, signal) => fetch(`${API}/rest/v1/rpc/${fn}`, {
    method: "POST", keepalive, signal,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  /* ---------- flags ---------- */
  const flags = !READY ? Promise.resolve({ ...DEFAULTS }) : (async () => {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const r = await post("client_config", { p_platform: "web", p_version: VERSION, p_install_id: install }, false, ctl.signal);
      const j = r.ok ? await r.json() : null;
      return { ...DEFAULTS, ...((j && j.flags) || {}) };
    } catch { return { ...DEFAULTS }; } finally { clearTimeout(t); }
  })();

  /* ---------- events ---------- */
  let queue = [], timer = 0, on = READY;
  flags.then((f) => { on = READY && f.client_events !== false; if (!on) queue = []; });
  const flush = (leaving = false) => {
    clearTimeout(timer); timer = 0;
    if (!on || !queue.length) return;
    const batch = queue.splice(0, BATCH);
    post("log_events", { p_events: batch, p_source: "web", p_session: session, p_install: install, p_version: VERSION }, leaving)
      .catch(() => { /* logging never breaks the page */ });
    if (queue.length) flush(leaving);
  };
  const log = (name, props = {}, level = "info") => {
    if (!on) return;
    queue.push({ name, level, props });
    if (queue.length >= BATCH) flush(); else if (!timer) timer = setTimeout(flush, EVERY_MS);
  };
  addEventListener("pagehide", () => flush(true));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(true); });

  // our own script errors only (not extensions or third-party scripts), at most 5 per page
  let errs = 0;
  addEventListener("error", (e) => {
    if (errs >= 5 || !e.filename || !e.filename.startsWith(location.origin)) return;
    errs++;
    log("js.error", { message: String(e.message || "").slice(0, 120), line: e.lineno || 0, page: location.pathname }, "error");
  });
  addEventListener("unhandledrejection", (e) => {
    if (errs >= 5) return;
    errs++;
    log("js.unhandled", { message: String((e.reason && e.reason.message) || e.reason || "").slice(0, 120), page: location.pathname }, "error");
  });

  window.RTCore = { flags, log, flush, version: VERSION };
})();
