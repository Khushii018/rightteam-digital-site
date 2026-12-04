/* Creator onboarding form (join.html)
   Writes to Supabase through two public endpoints only:
     POST /storage/v1/object/creator-uploads/pending/<uuid>.jpg   (photo, screenshots)
     POST /rest/v1/rpc/submit_creator                             (everything else)
   See supabase/migrations/*_creator_onboarding.sql and docs/ONBOARDING.md. */
(() => {
  const form = document.getElementById("joinForm");
  if (!form) return;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const CFG = (window.RT && RT.site && RT.site.onboarding) || {};
  const API = (CFG.supabaseUrl || "").replace(/\/$/, "");
  const KEY = CFG.supabaseAnonKey || "";
  const READY = !!(API && KEY);
  const DRAFT = "rt-join-draft-v1";
  const CONSENT_VERSION = "2026-11";
  // flags + event log (assets/js/rt-core.js). Events carry step numbers, field names and outcomes, never answers.
  const core = window.RTCore || { flags: Promise.resolve({}), log() {}, flush() {} };
  const t0 = Date.now();
  let stepT = t0, touched = false, finished = false;

  // option values are what the site shows, so publishing needs no mapping
  const OPT = {
    langs: ["Gujarati", "Hindi", "English", "Marathi", "Punjabi", "Sindhi", "Rajasthani", "Bengali", "Tamil", "Telugu", "Kannada", "Malayalam", "Urdu", "Other"],
    platforms: ["YouTube", "Facebook", "Snapchat", "X", "LinkedIn", "Podcasts"], // Instagram is always added
    niches: ["Fashion & Beauty", "Lifestyle", "Food", "Travel", "Health & Fitness", "Tech", "Business", "Finance & Education", "Parenting", "Comedy", "Gaming", "City & Local", "Other"],
    roles: ["Influencer / content creator", "YouTube videos", "UGC", "Shoots & edits", "Podcasts", "AI content", "Blogging", "Aspiring creator"],
    collabs: ["Paid collabs", "Long-term partnerships", "Influencer campaigns", "Events", "UGC without posting", "Podcasts", "Barter", "Affiliate"],
    views: ["Below 1K", "1K–5K", "5K–10K", "10K–50K", "50K–100K", "100K+", "New creator"],
    posts: ["Daily", "3–4 times a week", "Weekly", "Occasionally"],
    setup: ["Shoots on phone", "Own shoot & edit setup", "Needs production support"],
  };
  // which step each server-side validation hint belongs to
  const HINT_STEP = { name: 1, handle: 1, photo: 1, ig_followers: 1, city: 2, insights: 2, email: 3, phone: 3, whatsapp: 3, date_of_birth: 3, rates: 3, consent: 3 };

  /* ---------- build chip groups + selects ---------- */
  $$("[data-chips]", form).forEach((box) => {
    const key = box.dataset.chips;
    box.innerHTML = OPT[key].map((v, i) => `<input type="checkbox" name="${key}" id="c-${key}-${i}" value="${v}"><label for="c-${key}-${i}">${v}</label>`).join("");
    const max = +box.dataset.max || 0;
    if (max) box.addEventListener("change", () => {
      const on = $$("input:checked", box).length;
      $$("input", box).forEach((x) => { x.disabled = !x.checked && on >= max; });
    });
  });
  $$("select[data-options]", form).forEach((sel) => {
    sel.innerHTML = `<option value="">Choose…</option>` + OPT[sel.dataset.options].map((v) => `<option>${v}</option>`).join("");
  });

  /* ---------- "Other" chips reveal a text box; "Not yet" hides the brands box ---------- */
  const syncExtras = () => {
    $$("[data-other-for]", form).forEach((box) => {
      const on = !!$(`input[name=${box.dataset.otherFor}][value="Other"]:checked`, form);
      box.hidden = !on;
      if (!on) box.value = "";
    });
    $("#brandsField").hidden = form.elements.worked_with_brands.value === "false";
  };
  form.addEventListener("change", syncExtras);

  /* ---------- counts: 12500 / 12.5k / 1.2L / 1.5M ---------- */
  const parseCount = (s) => {
    s = String(s || "").toLowerCase().replace(/[,\s+]/g, "");
    if (!s) return 0;
    const m = s.match(/^(\d+(?:\.\d+)?)(k|l|lakh|m)?$/);
    if (!m) return NaN;
    return Math.round(parseFloat(m[1]) * ({ k: 1e3, l: 1e5, lakh: 1e5, m: 1e6 }[m[2]] || 1));
  };
  $$("[data-count]", form).forEach((el) => el.addEventListener("input", () => {
    const n = parseCount(el.value), out = el.parentElement.querySelector(".join__num");
    out.textContent = el.value && !isNaN(n) && /[a-z]/i.test(el.value) ? `= ${n.toLocaleString("en-IN")}` : "";
  }));

  /* ---------- steps ---------- */
  const steps = $$(".join-step", form), last = steps.length;
  const back = $("#joinBack"), next = $("#joinNext"), status = $("#joinStatus");
  let step = 1;
  const show = (n, focus = true) => {
    step = n;
    steps.forEach((s) => { s.hidden = +s.dataset.step !== n; });
    $$("#joinProgress li").forEach((li) => {
      const k = +li.dataset.for;
      li.classList.toggle("is-done", k < n);
      if (k === n) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    });
    back.hidden = n === 1;
    core.log("form.step.view", { step: n }); stepT = Date.now();
    next.firstChild.textContent = n === last ? "Submit registration " : "Continue ";
    if (focus) {
      const h = $(`.join-step[data-step="${n}"] .join-step__title`);
      h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true });
      form.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    }
  };
  back.addEventListener("click", () => { clearStatus(); show(step - 1); });

  /* ---------- validation ---------- */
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
  const phoneOk = (v) => /^\+?\d{7,15}$/.test(v.replace(/[\s()-]/g, ""));
  const setErr = (field, bad, msg) => {
    if (!field) return;
    field.classList.toggle("has-error", bad);
    const e = field.querySelector(".form-error");
    if (e && msg) e.textContent = msg; else if (e && e.dataset.msg) e.textContent = e.dataset.msg;
    $$("input,textarea,select", field).forEach((x) => x.setAttribute("aria-invalid", bad));
  };
  let handleTaken = false, photoBlob = null, insightBlobs = [];
  const visible = (el) => !el.closest("[hidden]");
  const checks = {
    1: () => [
      ["handle", (f) => /^[a-z0-9._]{1,30}$/.test(normHandle(f.handle.value)) && !handleTaken],
      // hidden once Instagram has told us the number
      ["ig_followers", (f) => !visible(f.ig_followers) || (f.ig_followers.value.trim() !== "" && !isNaN(parseCount(f.ig_followers.value)))],
      ["name", (f) => f.name.value.trim().length >= 2],
      ["[data-required=photo]", () => !!photoBlob],
    ],
    2: () => [
      ["city", (f) => f.city.value.trim().length >= 2],
      ["[data-required=langs]", (f) => $$("input[name=langs]:checked", form).length > 0 && (f.lang_other.hidden || f.lang_other.value.trim() !== "")],
      ["[data-required=niches]", (f) => $$("input[name=niches]:checked", form).length > 0 && (f.niche_other.hidden || f.niche_other.value.trim() !== "")],
      ["best_post_1", (f) => ["best_post_1", "best_post_2", "best_post_3"].every((n) => isUrl(f[n].value.trim()))],
      ["yt_link", (f) => isUrl(f.yt_link.value.trim())],
      ["yt_subscribers", (f) => !isNaN(parseCount(f.yt_subscribers.value))],
      ["portfolio_link", (f) => isUrl(f.portfolio_link.value.trim())],
      ["other_link", (f) => isUrl(f.other_link.value.trim())],
    ],
    3: () => [
      ["phone", (f) => phoneOk(f.phone.value)],
      ["email", (f) => /^[a-z0-9][^@\s]*@[^@\s]+\.[^@\s]+$/i.test(f.email.value.trim())],
      ["whatsapp", (f) => !visible(f.whatsapp) || phoneOk(f.whatsapp.value)],
      ["date_of_birth", (f) => dobMsg(f.date_of_birth.value) === ""],
      ["[data-required=rates]", () => rateMsg() === ""],
      ["[data-required=consent]", (f) => f.consent.checked],
    ],
  };
  // date of birth: required, a real date, age 13–100 (the server checks the same)
  const dobMsg = (val) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val || "");
    if (!m) return "Enter your date of birth.";
    const t = new Date();
    let age = t.getFullYear() - +m[1];
    if (t.getMonth() + 1 < +m[2] || (t.getMonth() + 1 === +m[2] && t.getDate() < +m[3])) age--;
    if (age < 13) return "You need to be at least 13 to register.";
    if (age > 100) return "Check the year of your date of birth.";
    return "";
  };
  // rates: at least one format, as a number (5000, 5,000, 5K or 1.2L)
  const RATE_KEYS = ["reel", "story", "post", "collab", "yt_short", "yt_long"];
  const rateVal = (k) => parseCount(form.elements[`rate_${k}`].value.replace(/₹/g, ""));
  const rateMsg = () => {
    const vals = RATE_KEYS.map(rateVal);
    if (vals.some((n) => isNaN(n))) return "Enter rates as numbers, e.g. 5000 or 5K.";
    if (!vals.some((n) => n > 0)) return "Enter your rate for at least one format.";
    return "";
  };
  const fieldOf = (key) => (key.startsWith("[") ? $(key, form) : form.elements[key].closest(".field"));
  const validate = (n) => {
    let first = null;
    const badKeys = [];
    checks[n]().forEach(([key, ok]) => {
      const f = fieldOf(key), bad = !ok(form.elements);
      if (bad) badKeys.push(key.replace(/^\[data-required=|\]$/g, ""));
      const otherMissing = bad && /langs|niches/.test(key) && $$("input[type=checkbox]:checked", f).length > 0;
      setErr(f, bad, key === "handle" && handleTaken ? "This handle is already registered. Email us to update your profile."
        : bad && key === "handle" && isPostLink(form.elements.handle.value) ? "That's a link to a post. Paste your profile link, or type your handle."
        : otherMissing ? "Type what \u201cOther\u201d means."
        : bad && key === "date_of_birth" ? dobMsg(form.elements.date_of_birth.value)
        : bad && key === "[data-required=rates]" ? rateMsg() : null);
      if (bad && !first) first = f;
    });
    if (badKeys.length) core.log("form.step.invalid", { step: n, fields: badKeys });
    if (first) {
      const d = first.closest("details"); if (d) d.open = true;
      const el = $("input:not([type=checkbox]):not(.sr-only),textarea,select,input", first) || first; el.focus();
    }
    return !first;
  };

  /* ---------- handle: clean it up, check it's free, then look it up on Instagram ----------
     Runs when the handle box loses focus, on "Check", and for a restored draft.
     found      -> show the account, fill in name + followers, hide the followers box
     not_found  -> explain: wrong spelling OR a personal account (the check only sees
                   Creator / Business accounts); keep the followers box so they can carry on
     anything else (not set up, offline, busy) -> say nothing; the form works as before */
  const handleOk = $("#handleOk"), handleIg = $("#handleIg"), igField = $("#igFollowersField"), acct = $(".join__acct details");
  const igSay = (cls, html) => { handleIg.className = `join__ig ${cls}`; handleIg.innerHTML = html; handleIg.hidden = !html; };
  const nfmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e3 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, "") + "K" : String(n));
  const escT = (t) => String(t || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  let igSeq = 0, igPrefill = null, namePrefill = null; // what we filled in, so a later handle can replace it
  const prefill = (el, val, prev) => (el && val && (!el.value.trim() || el.value === prev) ? ((el.value = val), val) : prev);
  const unfill = (el, prev) => { if (el && prev !== null && el.value === prev) el.value = ""; return null; };
  async function lookupHandle() {
    const raw = form.handle.value, h = normHandle(raw), seq = ++igSeq, field = $("#handleField");
    handleTaken = false; handleOk.hidden = true; igSay("", ""); igField.hidden = false;
    if (!/^[a-z0-9._]{1,30}$/.test(h)) { if (raw.trim()) setErr(field, true, isPostLink(raw) ? "That's a link to a post. Paste your profile link, or type your handle." : null); return; }
    if (raw.trim() !== "@" + h) form.handle.value = "@" + h; // show exactly what we'll use
    setErr(field, false, null);
    if (!READY) return;
    try {
      const r = await rpc("handle_available", { p_handle: h });
      if (seq !== igSeq) return;
      handleTaken = r === false;
      setErr(field, handleTaken, handleTaken ? "This handle is already registered. Email us to update your profile." : null);
      if (handleTaken) { core.log("ig.handle.taken"); return; }
    } catch { /* offline: the server re-checks on submit */ }
    handleOk.hidden = false;
    if ((await core.flags).join_ig_lookup === false || seq !== igSeq) return; // switched off: the form works as before
    igSay("is-wait", "Looking you up on Instagram…");
    let j = null;
    const igT = Date.now();
    try {
      const res = await fetch(`${API}/functions/v1/instagram`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ action: "check", handle: h }) });
      j = await res.json().catch(() => null);
    } catch { /* the check is a help, never a blocker */ }
    if (seq !== igSeq) return;
    core.log("ig.lookup.result", { status: (j && j.status) || "error", ms: Date.now() - igT });
    if (j && j.status === "found") {
      handleOk.hidden = true;
      igSay("is-found", `<span class="join__ig-tick" aria-hidden="true">✓</span><div><b>Found you on Instagram</b><br>@${escT(j.username || h)}${j.name ? ` · ${escT(j.name)}` : ""}${typeof j.followers === "number" ? ` · ${nfmt(j.followers)} followers` : ""}${typeof j.media_count === "number" ? ` · ${j.media_count} posts` : ""}<br><span class="join__ig-sub">Not you? Change the handle above.</span></div>`);
      if (typeof j.followers === "number") { igPrefill = prefill(form.elements.ig_followers, String(j.followers), igPrefill); igField.hidden = true; }
      namePrefill = prefill(form.elements.name, j.name || "", namePrefill);
      setErr(igField, false);
    } else if (j && j.status === "not_found") {
      handleOk.hidden = true;
      igPrefill = unfill(form.elements.ig_followers, igPrefill);
      namePrefill = unfill(form.elements.name, namePrefill);
      igSay("is-warn", `<div><b>We couldn't find @${escT(h)} on Instagram.</b> That means one of two things:
        <ul><li>the handle is <b>spelt differently</b> (check it against your Instagram profile), or</li>
        <li>it's a <b>personal account</b>. We can only see Creator and Business accounts. <button type="button" class="join__link" data-show-switch>How to switch (free)</button></li></ul>
        Fix it and press <b>Check</b>, or carry on and type your follower count below.</div>`);
    } else {
      igSay("", "");
    }
  }
  form.handle.addEventListener("blur", lookupHandle);
  $("#handleCheck").addEventListener("click", lookupHandle);
  form.handle.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); lookupHandle(); } });
  handleIg.addEventListener("click", (e) => {
    if (!e.target.closest("[data-show-switch]")) return;
    acct.open = true; acct.scrollIntoView({ block: "nearest" }); $("summary", acct).focus();
  });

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
  // images still being resized; Continue / Submit wait for these so nothing is silently dropped
  const pending = new Set();
  const track = (fn) => () => { const p = fn(); pending.add(p); p.finally(() => pending.delete(p)); };
  const settle = () => Promise.allSettled([...pending]);
  const photoIn = $("#j-photo"), preview = $("#photoPreview"), photoLabel = $("#photoLabel");
  photoIn.addEventListener("change", track(async () => {
    const f = photoIn.files[0], field = photoIn.closest(".field");
    if (!f) return;
    try {
      const r = await shrink(f);
      if (Math.min(r.w, r.h) < 300) throw new Error("small");
      photoBlob = r.blob;
      preview.src = URL.createObjectURL(r.blob); preview.hidden = false;
      photoLabel.textContent = "Change photo";
      setErr(field, false);
    } catch (e) {
      core.log("upload.photo.reject", { kind: e.message });
      photoBlob = null; preview.hidden = true; photoLabel.textContent = "Choose a photo";
      setErr(field, true, e.message === "small" ? "That photo is too small. Use one at least 300 px wide."
        : e.message === "huge" ? "That file is too large. Choose a normal photo from your gallery."
        : "We couldn't open that photo. Use a JPG or PNG. On iPhone, a screenshot of the photo works.");
    }
  }));
  const insIn = $("#j-ins"), insCount = $("#insCount");
  let ytInsightBlobs = [];
  const ytIn = $("#j-ytins"), ytCount = $("#ytInsCount");
  ytIn.addEventListener("change", track(async () => {
    const out = [];
    for (const f of [...ytIn.files].slice(0, 2)) { try { out.push((await shrink(f, 2000)).blob); } catch { /* skip unreadable */ } }
    ytInsightBlobs = out;
    ytCount.textContent = out.length ? `${out.length} screenshot${out.length > 1 ? "s" : ""} ready${ytIn.files.length > 2 ? " (first 2 kept)" : ""}` : "";
  }));
  insIn.addEventListener("change", track(async () => {
    const out = [];
    for (const f of [...insIn.files].slice(0, 3)) { try { out.push((await shrink(f, 2000)).blob); } catch { /* skip unreadable */ } }
    insightBlobs = out;
    insCount.textContent = out.length ? `${out.length} screenshot${out.length > 1 ? "s" : ""} ready${insIn.files.length > 3 ? " (first 3 kept)" : ""}` : "";
  }));

  /* ---------- WhatsApp: same number unless they say otherwise ---------- */
  const waSame = $("#waSame"), waField = $("#waField");
  const syncWa = () => { waField.hidden = waSame.checked; if (waSame.checked) form.elements.whatsapp.value = ""; };
  waSame.addEventListener("change", syncWa);

  /* ---------- draft: survives a refresh or a dropped connection ---------- */
  // private answers are never kept on the device (shared phones, cyber cafés)
  const SKIP = new Set(["website", "consent", "email", "phone", "whatsapp", "date_of_birth", "gender", "anything_else",
    "rate_reel", "rate_story", "rate_post", "rate_collab", "rate_yt_short", "rate_yt_long"]);
  const saveDraft = () => {
    const d = {};
    for (const el of form.elements) {
      if (!el.name || SKIP.has(el.name) || el.type === "file") continue;
      if (el.type === "checkbox") { (d[el.name] = d[el.name] || []); if (el.checked) d[el.name].push(el.value); }
      else d[el.name] = el.value;
    }
    try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch { /* private mode */ }
  };
  const loadDraft = () => {
    let d; try { d = JSON.parse(localStorage.getItem(DRAFT) || "null"); } catch { d = null; }
    if (!d) return;
    for (const el of form.elements) {
      if (!el.name || !(el.name in d) || el.type === "file") continue;
      if (el.type === "checkbox") el.checked = d[el.name].includes(el.value); else el.value = d[el.name];
    }
    $$("[data-chips][data-max]", form).forEach((b) => b.dispatchEvent(new Event("change")));
    $$("[data-count]", form).forEach((el) => el.dispatchEvent(new Event("input")));
  };
  form.addEventListener("input", saveDraft);
  form.addEventListener("change", saveDraft);
  form.addEventListener("input", () => { touched = true; }, { once: true });
  core.log("form.view", { restored: (() => { try { return !!localStorage.getItem(DRAFT); } catch { return false; } })() });
  loadDraft();
  syncExtras();
  syncWa();
  if (form.handle.value.trim()) lookupHandle(); // a restored draft: show what Instagram says again

  /* ---------- API ---------- */
  const headers = (extra) => ({ apikey: KEY, Authorization: `Bearer ${KEY}`, ...extra });
  async function rpc(fn, body) {
    const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: "POST", headers: headers({ "Content-Type": "application/json" }), body: JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error((j && j.message) || "Request failed"); e.hint = j && j.hint; throw e; }
    return j;
  }
  async function upload(blob) {
    const path = `pending/${crypto.randomUUID()}.jpg`;
    const r = await fetch(`${API}/storage/v1/object/creator-uploads/${path}`, { method: "POST", headers: headers({ "Content-Type": "image/jpeg", "x-upsert": "false" }), body: blob });
    if (!r.ok) throw Object.assign(new Error("Upload failed"), { hint: "photo", kind: `upload_${r.status}` });
    return path;
  }
  const payload = (photoPath, insights, ytInsights) => {
    const f = form.elements, v = (n) => f[n].value.trim(), on = (n) => $$(`input[name=${n}]:checked`, form).map((x) => x.value);
    const rates = {};
    RATE_KEYS.forEach((k) => { const n = rateVal(k); if (n > 0) rates[k] = String(n); });
    return {
      website: v("website"),
      handle: normHandle(v("handle")), name: v("name"), city: v("city"), state: v("state"),
      langs: on("langs").map((x) => (x === "Other" ? v("lang_other") : x)).filter(Boolean), platforms: ["Instagram", ...on("platforms")], niches: on("niches"), roles: on("roles"), collabs: on("collabs"),
      ig_followers: parseCount(v("ig_followers")), yt_subscribers: parseCount(v("yt_subscribers")) || 0,
      yt_link: v("yt_link"), other_link: v("other_link"), avg_views: v("avg_views"), audience_in: v("audience_in"),
      posts_consistently: v("posts_consistently"), setup: v("setup"),
      open_to_travel: v("open_to_travel") === "" ? null : v("open_to_travel") === "true",
      best_posts: ["best_post_1", "best_post_2", "best_post_3"].map(v).filter(Boolean),
      niche_other: on("niches").includes("Other") ? v("niche_other") : "", style: v("style"),
      worked_with_brands: v("worked_with_brands") === "" ? null : v("worked_with_brands") === "true",
      brands: v("worked_with_brands") === "false" ? "" : v("brands"), portfolio_link: v("portfolio_link"), bio: v("bio"),
      photo_path: photoPath, insights_paths: insights, yt_insights_paths: ytInsights,
      email: v("email"), phone: v("phone"), whatsapp: waSame.checked ? "" : v("whatsapp"), date_of_birth: v("date_of_birth"), gender: v("gender"),
      rates, anything_else: v("anything_else"), consent: f.consent.checked, consent_version: CONSENT_VERSION,
    };
  };

  /* ---------- status ---------- */
  function clearStatus() { status.classList.remove("is-shown"); status.textContent = ""; }
  const say = (msg) => { status.textContent = msg; status.classList.add("is-shown"); };
  const email = (window.RT && RT.site && RT.site.email) || "";

  if (!READY) {
    const box = $("#joinSetup");
    box.hidden = false; box.classList.add("is-shown");
    box.innerHTML = CFG.fallbackForm
      ? `Online registration opens soon. For now, please <a href="${CFG.fallbackForm}" target="_blank" rel="noopener">register using our Google Form</a>.`
      : `Online registration opens soon. Fill in your details and we'll save them on this device until it's ready.`;
  }

  /* ---------- kill switch: registrations paused (flag join_open) ---------- */
  core.flags.then((f) => {
    if (f.join_open !== false) return;
    const box = $("#joinSetup");
    box.hidden = false; box.classList.add("is-shown");
    box.textContent = `New registrations are paused for a short while. Your answers are saved on this device; please come back later${email ? " or email us at " + email : ""}.`;
    next.disabled = true;
    core.log("form.closed.view");
  });
  addEventListener("pagehide", () => {
    if (touched && !finished) { core.log("form.abandon", { step, ms: Date.now() - t0 }); core.flush(true); }
  });

  /* ---------- submit / next ---------- */
  let busy = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    clearStatus();
    if (pending.size) { busy = true; say("Getting your photos ready…"); await settle(); busy = false; clearStatus(); }
    if (!validate(step)) return;
    if (step < last) { core.log("form.step.ok", { step, ms: Date.now() - stepT }); show(step + 1); return; }
    if (!READY) { say(`Registration isn't connected yet. Your answers are saved on this device. ${email ? "Or email us at " + email + "." : ""}`); return; }
    busy = true; next.disabled = true; say("Uploading your photo…");
    core.log("form.submit.start", { count: insightBlobs.length + ytInsightBlobs.length });
    try {
      const photoPath = await upload(photoBlob);
      const insights = [];
      for (const b of insightBlobs) insights.push(await upload(b));
      const ytInsights = [];
      for (const b of ytInsightBlobs) ytInsights.push(await upload(b));
      say("Saving your registration…");
      await rpc("submit_creator", { p: payload(photoPath, insights, ytInsights) });
      try { localStorage.removeItem(DRAFT); } catch { /* ignore */ }
      finished = true;
      core.log("form.submit.ok", { ms: Date.now() - t0 }); core.flush();
      form.hidden = true;
      const done = $("#joinDone"); done.hidden = false; done.focus();
      $$("#joinProgress li").forEach((li) => { li.classList.add("is-done"); li.removeAttribute("aria-current"); });
    } catch (err) {
      const s = HINT_STEP[err.hint];
      core.log("form.submit.fail", { hint: err.hint || (navigator.onLine === false ? "offline" : "network"), kind: err.kind || "", step: s || step },
        err.hint && err.hint !== "rate" && !err.kind ? "warn" : "error");
      if (s) {
        show(s);
        const field = err.hint === "insights" ? $("#j-ins").closest(".field") : fieldOf(["photo", "consent", "rates"].includes(err.hint) ? `[data-required=${err.hint}]` : err.hint);
        if (err.hint === "handle") handleTaken = /already/.test(err.message);
        setErr(field, true, err.message);
        say(err.message);
      } else if (err.hint) {
        say(err.message); // e.g. rate limit: the server's own wording is the clearest
      } else {
        say(navigator.onLine === false
          ? "You seem to be offline. Your answers are saved; press Submit again when you're back online."
          : `Something went wrong on our side. Your answers are saved; please try again in a minute${email ? " or email " + email : ""}.`);
      }
    } finally { busy = false; next.disabled = false; }
  });

  show(1, false);
})();
