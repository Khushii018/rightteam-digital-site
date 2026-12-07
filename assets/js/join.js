/* Creator join form (join.html), short version.
   Stage 1 (one screen): Instagram handle, WhatsApp, state + city/town, niches, rate band, date of birth, consent.
     The handle is looked up on Instagram first (Edge Function "instagram"):
       found      -> "Is this you?" card; name, followers and photo come from Instagram
       not_found  -> one message for misspelt handles and personal accounts; joining is blocked
       anything else (Instagram or our server down, or the lookup switched off) -> a server message,
                     and the creator types name + followers and uploads a photo instead
   Stage 2 (thank-you screen, optional): more details, saved with a secret that join_creator()
     returned. The secret lives only in this page's memory, for 2 hours: closing the tab ends it.
   Supabase calls (see supabase/migrations/20261208000000_short_form.sql):
     POST /rest/v1/rpc/handle_available, /rpc/join_creator, /rpc/add_creator_details
     POST /storage/v1/object/creator-uploads/pending/<uuid>.jpg   (photo / screenshots)
   Events go through assets/js/rt-core.js: step numbers, field names and outcomes only, never answers. */
(() => {
  const form = document.getElementById("joinForm");
  if (!form) return;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const CFG = (window.RT && RT.site && RT.site.onboarding) || {};
  const API = (CFG.supabaseUrl || "").replace(/\/$/, "");
  const KEY = CFG.supabaseAnonKey || "";
  const READY = !!(API && KEY);
  const DRAFT = "rt-join-draft-v2";
  const CONSENT_VERSION = "2026-12";
  const VARIANT = "short";
  const core = window.RTCore || { flags: Promise.resolve({}), log() {}, flush() {} };
  const t0 = Date.now();
  let touched = false, finished = false;
  try { localStorage.removeItem("rt-join-draft-v1"); } catch { /* the old form's draft */ }

  // option values are what the site shows, so publishing needs no mapping
  const OPT = {
    states: ["Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh",
      "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha",
      "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
      "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir",
      "Ladakh", "Lakshadweep", "Puducherry"],
    niches: ["Fashion & Beauty", "Lifestyle", "Food", "Travel", "Health & Fitness", "Tech", "Business", "Finance & Education", "Parenting", "Comedy", "Gaming", "City & Local"],
    bands: [["under_2k", "Under ₹2K"], ["2k_5k", "₹2K–5K"], ["5k_10k", "₹5K–10K"], ["10k_25k", "₹10K–25K"], ["25k_50k", "₹25K–50K"], ["50k_plus", "₹50K+"]],
    langs: ["Gujarati", "Hindi", "English", "Marathi", "Punjabi", "Sindhi", "Rajasthani", "Bengali", "Tamil", "Telugu", "Kannada", "Malayalam", "Urdu"],
    platforms: ["YouTube", "Facebook", "Snapchat", "X", "LinkedIn", "Podcasts"],
    roles: ["Influencer / content creator", "YouTube videos", "UGC", "Shoots & edits", "Podcasts", "AI content", "Blogging"],
    collabs: ["Paid collabs", "Long-term partnerships", "Influencer campaigns", "Events", "UGC without posting", "Podcasts", "Barter", "Affiliate"],
  };
  // which field each server-side hint belongs to
  const HINT_FIELD = { handle: "#handleField", name: "#nameField", ig_followers: "#igFollowersField", photo: "#photoField",
    whatsapp: "#waField", state: "#j-state", city: "#j-city", niches: "[data-required=niches]", rates: "[data-required=rates]",
    date_of_birth: "#dobField", consent: "[data-required=consent]", email: "#emailField", yt_subscribers: "#ytSubsField", insights: "#m-ins" };

  /* ---------- build chips, radios, selects ---------- */
  $$("[data-chips]").forEach((box) => {
    const key = box.dataset.chips, pre = box.closest("#moreForm") ? "m" : "c";
    box.innerHTML = OPT[key].map((v, i) => `<input type="checkbox" name="${key}" id="${pre}-${key}-${i}" value="${v}"><label for="${pre}-${key}-${i}">${v}</label>`).join("");
    const max = +box.dataset.max || 0;
    if (max) box.addEventListener("change", () => {
      const on = $$("input:checked", box).length;
      $$("input", box).forEach((x) => { x.disabled = !x.checked && on >= max; });
    });
  });
  $$("[data-radios]").forEach((box) => {
    const key = box.dataset.radios;
    box.innerHTML = OPT[key].map(([v, t], i) => `<input type="radio" name="rate_band" id="r-${key}-${i}" value="${v}"><label for="r-${key}-${i}">${t}</label>`).join("");
  });
  $$("select[data-options]").forEach((sel) => {
    sel.innerHTML = `<option value="">Choose…</option>` + OPT[sel.dataset.options].map((v) => `<option>${v}</option>`).join("");
  });

  /* ---------- small helpers ---------- */
  // counts: 12500 / 12.5k / 1.2L / 1.5M
  const parseCount = (s) => {
    s = String(s || "").toLowerCase().replace(/[,\s+₹]/g, "");
    if (!s) return 0;
    const m = s.match(/^(\d+(?:\.\d+)?)(k|l|lakh|m)?$/);
    if (!m) return NaN;
    return Math.round(parseFloat(m[1]) * ({ k: 1e3, l: 1e5, lakh: 1e5, m: 1e6 }[m[2]] || 1));
  };
  $$("[data-count]").forEach((el) => el.addEventListener("input", () => {
    const n = parseCount(el.value), out = el.parentElement.querySelector(".join__num");
    out.textContent = el.value && !isNaN(n) && /[a-z]/i.test(el.value) ? `= ${n.toLocaleString("en-IN")}` : "";
  }));
  const isUrl = (v) => !v || /^https?:\/\/\S{3,}$/i.test(v);
  // "@Name", "instagram.com/name/?igsh=..", "https://www.instagram.com/stories/name/123" -> "name".
  // A link to a post or reel has no handle in it, so it gives "" (and an error).
  const isPostLink = (v) => /(?:instagram\.com|instagr\.am)\/(p|reels?|tv|explore)\//i.test(v);
  const normHandle = (v) => {
    let s = String(v || "").trim().replace(/\s+/g, "");
    const m = s.match(/(?:instagram\.com|instagr\.am)\/(?:stories\/)?([^/?#]+)/i);
    if (m) s = /^(p|reel|reels|tv|explore|accounts)$/i.test(m[1]) ? "" : m[1];
    return s.replace(/^@+/, "").replace(/[/?#].*$/, "").toLowerCase();
  };
  const waDigits = (v) => String(v || "").replace(/[\s()-]/g, "");
  const waOk = (v) => /^\+?\d{10,15}$/.test(waDigits(v));
  const escT = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const nfmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e3 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, "") + "K" : String(n));
  const fieldOf = (sel) => { const el = $(sel); return el && (el.classList.contains("field") ? el : el.closest(".field")); };
  const setErr = (field, bad, msg) => {
    if (!field) return;
    field.classList.toggle("has-error", bad);
    const e = field.querySelector(".form-error");
    if (e && msg) e.textContent = msg; else if (e && e.dataset.msg) e.textContent = e.dataset.msg;
    $$("input,textarea,select", field).forEach((x) => x.setAttribute("aria-invalid", bad));
  };
  const visible = (el) => !el.closest("[hidden]");

  /* ---------- API ---------- */
  const headers = (extra) => ({ apikey: KEY, Authorization: `Bearer ${KEY}`, ...extra });
  async function rpc(fn, body) {
    const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: "POST", headers: headers({ "Content-Type": "application/json" }), body: JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error((j && j.message) || "Request failed"); e.hint = j && j.hint; throw e; }
    return j;
  }
  async function upload(blob, hint = "photo") {
    const path = `pending/${crypto.randomUUID()}.jpg`;
    const r = await fetch(`${API}/storage/v1/object/creator-uploads/${path}`, { method: "POST", headers: headers({ "Content-Type": "image/jpeg", "x-upsert": "false" }), body: blob });
    if (!r.ok) throw Object.assign(new Error("A photo didn't upload. Please try again."), { hint, kind: `upload_${r.status}` });
    return path;
  }

  /* ---------- images: downscale + re-encode (drops EXIF / GPS) ---------- */
  const shrink = (file, max = 1600) => new Promise((res, rej) => {
    // some Android pickers report no type at all: let the browser try to decode it instead of refusing
    if (file.type && !file.type.startsWith("image/")) return rej(new Error("type"));
    if (file.size > 30 * 1024 * 1024) return rej(new Error("huge"));
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? res({ blob: b, w: img.naturalWidth, h: img.naturalHeight }) : rej(new Error("encode"))), "image/jpeg", 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("decode")); };
    img.src = url;
  });
  // images still being resized; Join / Save wait for these so nothing is silently dropped
  const pending = new Set();
  const track = (fn) => () => { const p = fn(); pending.add(p); p.finally(() => pending.delete(p)); };
  const settle = () => Promise.allSettled([...pending]);

  /* ---------- Instagram lookup ---------- */
  const handleField = $("#handleField"), handleIg = $("#handleIg"), manual = $("#igManual"), photoField = $("#photoField");
  const acct = $(".join__acct details");
  // ig.state: "" (not checked) | "found" | "not_found" | "error" | "taken"
  let ig = { state: "", handle: "", data: null }, igSeq = 0, photoBlob = null;
  const igSay = (cls, html) => { handleIg.className = `join__ig ${cls}`; handleIg.innerHTML = html; handleIg.hidden = !html; };
  const syncManual = () => {
    manual.hidden = ig.state !== "error";
    photoField.hidden = !(ig.state === "error" || (ig.state === "found" && !(ig.data && ig.data.pic_ready)));
  };
  const NOT_FOUND = (h) => `<div><b>We couldn't find @${escT(h)} on Instagram.</b> That means one of two things:
    <ul><li>the handle is <b>spelt differently</b> (check it against your Instagram profile), or</li>
    <li>it's a <b>personal account</b>. We can only see Creator and Business accounts. <button type="button" class="join__link" data-show-switch>How to switch (free)</button></li></ul>
    Fix it and press <b>Check</b>. You can join once we find your account.</div>`;
  const SERVER_DOWN = `<div><b>Instagram isn't responding right now</b>, so we can't fill in your details. Add your name, follower count and a photo below, and carry on.</div>`;

  async function lookupHandle() {
    const raw = form.handle.value, h = normHandle(raw), seq = ++igSeq;
    ig = { state: "", handle: h, data: null }; igSay("", ""); syncManual();
    if (!/^[a-z0-9._]{1,30}$/.test(h)) {
      if (raw.trim()) setErr(handleField, true, isPostLink(raw) ? "That's a link to a post. Paste your profile link, or type your handle." : null);
      return;
    }
    if (raw.trim() !== "@" + h) form.handle.value = "@" + h; // show exactly what we'll use
    setErr(handleField, false, null);
    if (!READY) { ig.state = "error"; syncManual(); return; }
    try {
      const free = await rpc("handle_available", { p_handle: h });
      if (seq !== igSeq) return;
      if (free === false) {
        ig.state = "taken"; core.log("ig.handle.taken", { variant: VARIANT });
        setErr(handleField, true, "This handle is already registered. Message us on Instagram to update your profile.");
        return;
      }
    } catch { /* offline: the server re-checks on join */ }

    let j = null;
    if ((await core.flags).join_ig_lookup !== false) {
      igSay("is-wait", "Looking you up on Instagram…");
      const igT = Date.now();
      try {
        const res = await fetch(`${API}/functions/v1/instagram`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ action: "check", handle: h }) });
        j = await res.json().catch(() => null);
      } catch { /* network: handled as "Instagram isn't responding" */ }
      if (seq !== igSeq) return;
      core.log("ig.lookup.result", { status: (j && j.status) || "error", ms: Date.now() - igT, variant: VARIANT });
    }

    if (j && j.status === "found") {
      ig = { state: "found", handle: h, data: j };
      // no inline onerror: the site's CSP blocks inline handlers. A broken picture is removed below.
      const pic = /^https:\/\//.test(j.picture || "") ? `<img class="join__me-pic" src="${escT(j.picture)}" alt="" referrerpolicy="no-referrer">` : "";
      igSay("is-found", `${pic}<div><b>Is this you?</b><br>@${escT(j.username || h)}${j.name ? ` · ${escT(j.name)}` : ""}${typeof j.followers === "number" ? ` · ${nfmt(j.followers)} followers` : ""}${typeof j.media_count === "number" ? ` · ${j.media_count} posts` : ""}<br><span class="join__ig-sub">We'll use your name, followers and profile picture from Instagram. Not you? Change the handle above.</span></div>`);
      const img = $(".join__me-pic", handleIg);
      if (img) img.addEventListener("error", () => img.remove(), { once: true });
    } else if (j && j.status === "not_found") {
      ig = { state: "not_found", handle: h, data: null };
      igSay("is-warn", NOT_FOUND(h));
      setErr(handleField, true, "We couldn't find this account on Instagram.");
    } else {
      ig = { state: "error", handle: h, data: null };
      igSay("is-warn", SERVER_DOWN);
    }
    syncManual();
  }
  form.handle.addEventListener("blur", () => { if (normHandle(form.handle.value) !== ig.handle || !ig.state) lookupHandle(); });
  $("#handleCheck").addEventListener("click", lookupHandle);
  form.handle.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); lookupHandle(); } });
  form.handle.addEventListener("input", () => { if (normHandle(form.handle.value) !== ig.handle) { ig = { state: "", handle: "", data: null }; igSay("", ""); syncManual(); } });
  handleIg.addEventListener("click", (e) => {
    if (!e.target.closest("[data-show-switch]")) return;
    acct.open = true; acct.scrollIntoView({ block: "nearest" }); $("summary", acct).focus();
  });

  /* ---------- photo (only when Instagram couldn't give us one) ---------- */
  const photoIn = $("#j-photo"), preview = $("#photoPreview"), photoLabel = $("#photoLabel");
  photoIn.addEventListener("change", track(async () => {
    const f = photoIn.files[0];
    if (!f) return;
    try {
      const r = await shrink(f);
      if (Math.min(r.w, r.h) < 300) throw new Error("small");
      photoBlob = r.blob;
      preview.src = URL.createObjectURL(r.blob); preview.hidden = false;
      photoLabel.textContent = "Change photo";
      setErr(photoField, false);
    } catch (e) {
      core.log("upload.photo.reject", { kind: e.message });
      photoBlob = null; preview.hidden = true; photoLabel.textContent = "Choose a photo";
      setErr(photoField, true, e.message === "small" ? "That photo is too small. Use one at least 300 px wide."
        : e.message === "huge" ? "That file is too large. Choose a normal photo from your gallery."
        : "We couldn't open that photo. Use a JPG or PNG. On iPhone, a screenshot of the photo works.");
    }
  }));

  /* ---------- draft: survives a refresh (never the private answers) ---------- */
  const KEEP = ["handle", "state", "city", "niches"];
  const saveDraft = () => {
    const d = {};
    KEEP.forEach((n) => { d[n] = n === "niches" ? $$("input[name=niches]:checked", form).map((x) => x.value) : form.elements[n].value; });
    try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch { /* private mode */ }
  };
  let restored = false;
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) || "null");
    if (d) {
      restored = true;
      ["handle", "state", "city"].forEach((n) => { if (typeof d[n] === "string") form.elements[n].value = d[n]; });
      $$("input[name=niches]", form).forEach((x) => { x.checked = (d.niches || []).includes(x.value); });
      $$("[data-chips][data-max]", form).forEach((b) => b.dispatchEvent(new Event("change")));
    }
  } catch { /* ignore a broken draft */ }
  // a field's error goes away as soon as it's being fixed (the handle's is managed by the lookup)
  const clearOnEdit = (e) => {
    const field = e.target.closest(".field");
    if (field && field.classList.contains("has-error") && field.id !== "handleField") setErr(field, false);
  };
  form.addEventListener("input", clearOnEdit);
  form.addEventListener("change", clearOnEdit);
  $("#moreForm").addEventListener("input", clearOnEdit);
  form.addEventListener("input", saveDraft);
  form.addEventListener("change", saveDraft);
  form.addEventListener("input", () => { touched = true; }, { once: true });
  core.log("form.view", { restored, variant: VARIANT });
  core.log("form.step.view", { step: 1, variant: VARIANT });
  if (form.handle.value.trim()) lookupHandle(); // a restored draft: show what Instagram says again

  /* ---------- validation ---------- */
  const dobMsg = (val) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val || "");
    if (!m) return "Enter your date of birth.";
    const t = new Date();
    let age = t.getFullYear() - +m[1];
    if (t.getMonth() + 1 < +m[2] || (t.getMonth() + 1 === +m[2] && t.getDate() < +m[3])) age--;
    if (age < 13) return "You need to be at least 13 to join.";
    if (age > 100) return "Check the year of your date of birth.";
    return "";
  };
  const checks = () => {
    const f = form.elements;
    return [
      ["handle", "#handleField", () => /^[a-z0-9._]{1,30}$/.test(normHandle(f.handle.value)) && ig.state !== "not_found" && ig.state !== "taken",
        () => (ig.state === "not_found" ? "We couldn't find this account on Instagram." : ig.state === "taken" ? "This handle is already registered. Message us on Instagram to update your profile." : null)],
      ["name", "#nameField", () => !visible(f.name) || f.name.value.trim().length >= 2],
      ["ig_followers", "#igFollowersField", () => !visible(f.ig_followers) || parseCount(f.ig_followers.value) > 0],
      ["photo", "#photoField", () => !visible(photoIn) || !!photoBlob],
      ["whatsapp", "#waField", () => waOk(f.whatsapp.value)],
      ["state", "#j-state", () => OPT.states.includes(f.state.value)],
      ["city", "#j-city", () => f.city.value.trim().length >= 2],
      ["niches", "[data-required=niches]", () => $$("input[name=niches]:checked", form).length > 0],
      ["rates", "[data-required=rates]", () => !!$("input[name=rate_band]:checked", form)],
      ["date_of_birth", "#dobField", () => dobMsg(f.date_of_birth.value) === "", () => dobMsg(f.date_of_birth.value)],
      ["consent", "[data-required=consent]", () => f.consent.checked],
    ];
  };
  const validate = () => {
    let first = null; const bad = [];
    checks().forEach(([key, sel, ok, msg]) => {
      const field = fieldOf(sel), isBad = !ok();
      setErr(field, isBad, isBad && msg ? msg() : null);
      if (isBad) { bad.push(key); if (!first) first = field; }
    });
    if (bad.length) core.log("form.step.invalid", { step: 1, fields: bad, variant: VARIANT });
    if (first) ($("input:not([type=checkbox]):not([type=radio]):not(.sr-only),select,textarea,input", first) || first).focus();
    return !first;
  };

  /* ---------- status ---------- */
  const status = $("#joinStatus"), next = $("#joinNext");
  const say = (el, msg) => { el.textContent = msg; el.classList.toggle("is-shown", !!msg); };
  const email = (window.RT && RT.site && RT.site.email) || "";
  if (!READY) {
    const box = $("#joinSetup");
    box.hidden = false; box.classList.add("is-shown");
    box.textContent = "Online registration opens soon. Your answers are saved on this device until then.";
  }
  // kill switch: registrations paused (flag join_open)
  core.flags.then((f) => {
    if (f.join_open !== false) return;
    const box = $("#joinSetup");
    box.hidden = false; box.classList.add("is-shown");
    box.textContent = `New registrations are paused for a short while. Your answers are saved on this device; please come back later${email ? " or email us at " + email : ""}.`;
    next.disabled = true;
    core.log("form.closed.view");
  });
  addEventListener("pagehide", () => {
    if (touched && !finished) { core.log("form.abandon", { step: 1, ms: Date.now() - t0, variant: VARIANT }); core.flush(true); }
  });

  /* ---------- join ---------- */
  let busy = false, joined = null; // joined = { id, token } from join_creator, kept in memory only
  const payload = (photoPath) => {
    const f = form.elements, v = (n) => f[n].value.trim();
    const p = {
      website: v("website"), handle: normHandle(v("handle")), whatsapp: waDigits(v("whatsapp")), state: v("state"), city: v("city"),
      niches: $$("input[name=niches]:checked", form).map((x) => x.value),
      rate_band: ($("input[name=rate_band]:checked", form) || {}).value || "",
      date_of_birth: v("date_of_birth"), consent: f.consent.checked, consent_version: CONSENT_VERSION,
    };
    if (ig.state !== "found") { p.name = v("name"); p.ig_followers = parseCount(v("ig_followers")); }
    if (photoPath) p.photo_path = photoPath;
    return p;
  };
  const showServerError = (err, statusEl, stage) => {
    const sel = HINT_FIELD[err.hint];
    core.log(stage === 1 ? "form.submit.fail" : "form.details.fail",
      { hint: err.hint || (navigator.onLine === false ? "offline" : "network"), kind: err.kind || "", variant: VARIANT },
      err.hint && err.hint !== "rate" && !err.kind ? "warn" : "error");
    if (sel && $(sel)) {
      const field = fieldOf(sel);
      if (err.hint === "handle" && /couldn't find/.test(err.message)) { ig.state = "not_found"; igSay("is-warn", NOT_FOUND(ig.handle)); syncManual(); }
      if (err.hint === "handle" && /already/.test(err.message)) ig.state = "taken";
      if (err.hint === "photo") { photoField.hidden = false; }
      setErr(field, true, err.message);
      say(statusEl, err.message);
      ($("input,select,textarea", field) || field).focus();
    } else if (err.hint) {
      say(statusEl, err.message); // e.g. rate limit or an expired page: the server's own wording is the clearest
    } else {
      say(statusEl, navigator.onLine === false
        ? "You seem to be offline. Your answers are saved; press the button again when you're back online."
        : `Something went wrong on our side. Please try again in a minute${email ? " or email " + email : ""}.`);
    }
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    say(status, "");
    busy = true; next.disabled = true;
    try {
      if (pending.size) { say(status, "Getting your photo ready…"); await settle(); }
      // make sure the handle has been looked up before deciding what's required
      if (normHandle(form.handle.value) !== ig.handle || !ig.state) { say(status, "Checking your Instagram…"); await lookupHandle(); }
      say(status, "");
      if (!validate()) return;
      if (!READY) { say(status, `Registration isn't connected yet. Your answers are saved on this device.`); return; }
      core.log("form.submit.start", { variant: VARIANT, status: ig.state });
      let photoPath = null;
      if (visible(photoIn) && photoBlob) { say(status, "Uploading your photo…"); photoPath = await upload(photoBlob); }
      say(status, "Saving…");
      joined = await rpc("join_creator", { p: payload(photoPath) });
      finished = true;
      try { localStorage.removeItem(DRAFT); } catch { /* ignore */ }
      core.log("form.submit.ok", { ms: Date.now() - t0, variant: VARIANT, status: ig.state });
      core.log("form.step.view", { step: 2, variant: VARIANT });
      core.flush();
      form.hidden = true;
      const done = $("#joinDone"); done.hidden = false; done.focus();
      done.scrollIntoView({ block: "start" });
    } catch (err) {
      showServerError(err, status, 1);
    } finally { busy = false; next.disabled = false; }
  });

  /* ---------- stage 2: "Stand out to brands" ---------- */
  const more = $("#moreForm"), moreStatus = $("#moreStatus"), moreSave = $("#moreSave");
  const RATE_KEYS = ["reel", "story", "post", "collab", "yt_short", "yt_long"];
  let insBlobs = [], ytInsBlobs = [];
  const shots = (input, max, countEl, set) => input.addEventListener("change", track(async () => {
    const out = [];
    for (const f of [...input.files].slice(0, max)) { try { out.push((await shrink(f, 2000)).blob); } catch { /* skip unreadable */ } }
    set(out);
    countEl.textContent = out.length ? `${out.length} screenshot${out.length > 1 ? "s" : ""} ready${input.files.length > max ? ` (first ${max} kept)` : ""}` : "";
  }));
  shots($("#m-ins"), 3, $("#insCount"), (b) => { insBlobs = b; });
  shots($("#m-ytins"), 2, $("#ytInsCount"), (b) => { ytInsBlobs = b; });
  const syncBrands = () => { $("#brandsField").hidden = more.elements.worked_with_brands.value === "false"; };
  more.addEventListener("change", syncBrands); syncBrands();

  // only what the creator filled in is sent, so blank boxes never wipe anything
  const morePayload = () => {
    const f = more.elements, v = (n) => f[n].value.trim(), on = (n) => $$(`input[name=${n}]:checked`, more).map((x) => x.value);
    const p = {};
    if (v("email")) p.email = v("email");
    ["langs", "platforms", "roles", "collabs"].forEach((n) => { if (on(n).length) p[n] = on(n); });
    const rates = {};
    RATE_KEYS.forEach((k) => { const n = parseCount(v(`rate_${k}`)); if (n > 0) rates[k] = String(n); });
    if (Object.keys(rates).length) p.rates = rates;
    ["yt_link", "portfolio_link", "other_link", "brands", "style", "audience_in", "gender", "open_to_travel", "worked_with_brands"]
      .forEach((n) => { if (v(n)) p[n] = v(n); });
    if (v("yt_subscribers")) p.yt_subscribers = parseCount(v("yt_subscribers"));
    if (p.worked_with_brands === "false") delete p.brands;
    return p;
  };
  const validateMore = () => {
    const f = more.elements, v = (n) => f[n].value.trim();
    const rules = [
      ["#emailField", !v("email") || /^[a-z0-9][^@\s]*@[^@\s]+\.[^@\s]+$/i.test(v("email"))],
      ["#ratesField", RATE_KEYS.every((k) => !isNaN(parseCount(v(`rate_${k}`))))],
      ["#ytLinkField", isUrl(v("yt_link"))],
      ["#ytSubsField", !isNaN(parseCount(v("yt_subscribers")))],
      ["#portField", isUrl(v("portfolio_link"))],
      ["#otherField", isUrl(v("other_link"))],
    ];
    let first = null;
    rules.forEach(([sel, ok]) => { setErr($(sel), !ok); if (!ok && !first) first = $(sel); });
    if (first) ($("input", first) || first).focus();
    return !first;
  };
  more.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy || !joined) return;
    say(moreStatus, "");
    if (!validateMore()) return;
    busy = true; moreSave.disabled = true;
    try {
      if (pending.size) { say(moreStatus, "Getting your screenshots ready…"); await settle(); }
      const p = morePayload();
      if (insBlobs.length) { say(moreStatus, "Uploading screenshots…"); p.insights_paths = []; for (const b of insBlobs) p.insights_paths.push(await upload(b, "insights")); }
      if (ytInsBlobs.length) { p.yt_insights_paths = []; for (const b of ytInsBlobs) p.yt_insights_paths.push(await upload(b, "insights")); }
      if (!Object.keys(p).length) { say(moreStatus, "Add something first, or just close this page: you're already registered."); return; }
      say(moreStatus, "Saving…");
      const n = await rpc("add_creator_details", { p_id: joined.id, p_token: joined.token, p });
      insBlobs = []; ytInsBlobs = []; $("#m-ins").value = ""; $("#m-ytins").value = ""; $("#insCount").textContent = ""; $("#ytInsCount").textContent = "";
      core.log("form.details.ok", { count: n, variant: VARIANT });
      say(moreStatus, "Saved ✓ Your profile now has more for brands to see. You can add more or close this page.");
    } catch (err) {
      showServerError(err, moreStatus, 2);
    } finally { busy = false; moreSave.disabled = false; }
  });
})();
