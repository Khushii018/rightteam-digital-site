/* ==========================================================================
   EDIT THIS FILE to put your own reels, work and contact details on the site.
   - Anything with `sample: true` shows a small "Sample" tag on the page.
     Replace it with your real item and delete `sample: true`.
   - Reels: see the `reels` list below (Instagram links + saved covers).
     If you ever export a reel as .mp4, put it in /assets/reels/ and set
     `video` — it then plays from your own site instead of Instagram.
   - Only publish numbers you can verify (views, leads, cost per lead).
   ========================================================================== */

const u = (id, w = 600, h = 1000) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&h=${h}&q=70`;

window.RT = {
  site: {
    name: "Right Team Digital",
    company: "Right Team Private Limited",
    email: "hello@rightteam.in",          // TODO confirm
    phone: "",                            // e.g. "+91 98000 00000"; shown on the footer "Call" button (tap-to-call). Empty hides it.
    whatsapp: "919314005000",                       // e.g. "919800000000" (country code, no +). Empty hides WhatsApp.
    instagram: "https://www.instagram.com/right.team/", // TODO your handle
    linkedin: "https://www.linkedin.com/",   // TODO
    mainSite: "",                         // separate parent-company site, if one exists again. Empty = footer links to about.html
    // Paste a Formspree / Getform / your API URL to receive briefs directly.
    // Left empty, "Send My Brief" opens the visitor's email app with the brief filled in.
    formEndpoint: "",
    // Creator registration (join.html). Paste from Supabase -> Project Settings -> API.
    // The anon key is safe to publish: it can only call submit_creator() and upload to pending/.
    // Until both are set, join.html shows a notice (and links fallbackForm if given).
    onboarding: { supabaseUrl: "https://yucjszatcjmobpyetqjg.supabase.co", supabaseAnonKey: "sb_publishable_p8iLZ2Lq8pNJOQ5BD-xsKg_uCY4DS0T", fallbackForm: "" },
    // Footer status ("At our desks" / "After hours"). India time, 24h clock,
    // days: 0 = Sunday … 6 = Saturday. TODO confirm your real office hours.
    hours: { tz: "Asia/Kolkata", open: 10, close: 19, days: [1, 2, 3, 4, 5, 6] },
  },

  /* Real reels. `ig` is the Instagram reel code (the part after /reel/ in the
     link): clicking a reel plays it in Instagram's official embed. `poster` is
     the cover saved in /assets/reels/. Order = order on the site; the first
     few fill the hero columns. Add `views: "1.2M"` only with a real number.
     To add one: save its cover as assets/reels/<code>.jpg and add a line. */
  reels: [
    { ig: "DfZdYdFuCL2", account: "smeexperts", title: "Dhanteras greeting", category: "Festive · Hindi" },
    { ig: "De9id8tuCez", account: "smeexperts", title: "Live from IIF 2026, Gandhinagar", category: "Event coverage" },
    { ig: "DeWoH46uf99", account: "smeexperts", title: "Navratri funding offer", category: "Festive · Gujarati" },
    { ig: "DPltXX-AGp7", account: "smeexperts", title: "Why register your trademark", category: "Explainer" },
    { ig: "DeBxOYdB4wh", account: "right.team", title: "Navratri, the corporate way", category: "Team culture" },
    { ig: "DPgg_gAABGO", account: "smeexperts", title: "Incorporation in one step", category: "Explainer" },
    { ig: "DXN4BkfzTP9", account: "udyammanch", title: "Webinar invite", category: "Event promo" },
    { ig: "DcToTLjxpWu", account: "right.team", title: "This office is nothing without us", category: "Office humour" },
    { ig: "CnACQiFAuJW", account: "farmingsolutionsindia", title: "Shade net & polyhouse setup", category: "Agri business" },
    { ig: "CmmF20-AAEY", account: "farmingsolutionsindia", title: "Tractor day on the farm", category: "Agri business" },
    { ig: "CPnsmDtHp_Q", account: "farmingsolutionsindia", title: "Seed to plant in 3 days", category: "Agri how-to" },
    { ig: "Cf1SkDtJx0G", account: "farmingsolutionsindia", title: "Veni, vidi, vici", category: "Trend reel" },
    { ig: "CNSZCalnIF7", account: "farmingsolutionsindia", title: "What is vermiwash?", category: "Agri explainer" },
  ].map((r) => ({
    poster: `assets/reels/${r.ig}.jpg`,
    link: `https://www.instagram.com/reel/${r.ig}/`,
    video: "",
    views: "",
    ...r,
  })),

  work: [
    {
      type: "leads", label: "Lead generation",
      title: "Enquiries for a home-interiors studio",
      image: u("1610014331379-f2a27bde2b66", 900, 760),
      brief: "Instagram brought likes but few site visits. The studio needed booked consultations.",
      role: "Meta lead ads, WhatsApp follow-up flow, landing page and weekly lead-quality report.",
      outcome: "", timeframe: "", sample: true,
    },
    {
      type: "reels", label: "Reels & video",
      title: "A reel series for a neighbourhood café",
      image: u("1695408246612-584543865997", 900, 760),
      brief: "Launch a new menu to people within 5 km without discounting.",
      role: "Scripts, shoot direction, editing and hooks for 12 reels over 6 weeks.",
      outcome: "", timeframe: "", sample: true,
    },
    {
      type: "creators", label: "Creators & media",
      title: "Regional creators for a D2C launch",
      image: u("1759393852314-59dc00faeed3", 900, 760),
      brief: "Reach Marathi- and Hindi-speaking buyers for a new home product.",
      role: "Creator shortlist, briefs, usage rights, approvals and reporting.",
      outcome: "", timeframe: "", sample: true,
    },
    {
      type: "leads", label: "Lead generation",
      title: "Google search for a clinic",
      image: u("1673214845662-5be3f64a4df1", 900, 760),
      brief: "Patients were searching, but the clinic wasn't showing up when they did.",
      role: "Search ads, Google Business Profile, call tracking and a booking page.",
      outcome: "", timeframe: "", sample: true,
    },
    {
      type: "creators", label: "Creators & media",
      title: "Founder minicast",
      image: u("1660631228116-b3643559f611", 900, 760),
      brief: "Make a founder easier to trust before a sales call.",
      role: "Topic plan, recording, edits and 3 short clips per episode.",
      outcome: "", timeframe: "", sample: true,
    },
    {
      type: "reels", label: "Reels & video",
      title: "Ad creatives cut from organic reels",
      image: u("1576948609819-638f90b85b1b", 900, 760),
      brief: "Turn reels that already performed into ads that bring enquiries.",
      role: "Re-edits with new hooks, captions and calls to action for Meta ads.",
      outcome: "", timeframe: "", sample: true,
    },
  ],

  creatorsAvatars: [
    u("1610014331379-f2a27bde2b66", 80, 80),
    u("1576948609819-638f90b85b1b", 80, 80),
    u("1759393852314-59dc00faeed3", 80, 80),
    u("1695391396401-5fbb4bedafc1", 80, 80),
  ],
};

/* Creators for creators.html live in assets/js/creators-data.js
   (generated from the registration form by tools/creators_from_form.py). */

/* International presence map (home page). Arcs fly from `origin` to each place
   in this order as you scroll. `confirm: true` = placeholder location: replace
   with where you really work (only list places you can stand behind). */
window.RT.presence = {
  origin: { city: "Ahmedabad", country: "India", lat: 23.02, lon: 72.57, note: "Head office" },
  places: [
    { city: "Dubai", country: "UAE", lat: 25.2, lon: 55.27 },
    { city: "Nairobi", country: "Kenya", lat: -1.29, lon: 36.82 },
    { city: "Lagos", country: "Nigeria", lat: 6.52, lon: 3.38, confirm: true },
    { city: "London", country: "UK", lat: 51.5, lon: -0.13, confirm: true },
    { city: "Singapore", country: "Singapore", lat: 1.35, lon: 103.82, confirm: true },
    { city: "New York", country: "USA", lat: 40.71, lon: -74.0, confirm: true },
  ],
};


/* Real results (work#results, and the short band on the home page). Every number is
   read from a client dashboard screenshot in assets/img/proof/ (names and campaign
   titles painted out). Only add numbers you can show a screenshot for.
   `home: true` = also shown in the home page band. */
window.RT.proof = {
  client: "SME Experts",
  site: "smeexperts.in",
  about: "SME Experts helps Indian businesses with company registration, licences and government funding schemes. We run their Meta lead ads, search and AI-search visibility, and reels.",
  items: [
    {
      value: "₹5.91", home: true,
      label: "Lowest cost per lead", thumb: "thumb-meta",
      text: "7,038 form leads from their top 8 Meta campaigns in 30 days, at ₹13.24 per lead on average.",
      source: "Meta Ads Manager", period: "17 Oct – 15 Nov 2026",
      shots: [{ src: "meta-ads-30-days", w: 1400, h: 559, alt: "Meta Ads Manager, last 30 days: top campaigns with 2,308, 1,124, 865, 697, 697, 479, 435 and 433 form leads at ₹5.91 to ₹24.38 per lead; ₹1,32,595.80 spent across 22 campaigns" }],
    },
    {
      value: "3,524", home: true,
      label: "Website enquiries", thumb: "thumb-enquiries",
      text: "Enquiry forms filled in on smeexperts.in, from pop-up offers, the contact page and service pages.",
      source: "Website form entries", period: "up to 25 Nov 2026",
      shots: [{ src: "website-enquiries", w: 1400, h: 614, alt: "Website form submissions list showing 3,524 entries, the latest on 25 November 2026" }],
    },
    {
      value: "115k+", home: true,
      label: "Appearances in Google search", thumb: "thumb-gsc",
      text: "Over 2,850 clicks from Google. In October their pages ranked 7.4 on average, which is page one.",
      source: "Google Search Console", period: "24 Jun – 31 Oct 2026",
      shots: [
        { src: "gsc-jun-jul", w: 1400, h: 644, alt: "Search Console, late June to July 2026: 750 clicks, 35.5k impressions" },
        { src: "gsc-aug-sep", w: 1400, h: 639, alt: "Search Console, August to September 2026: 1.45k clicks, 52.4k impressions, 2.8% click rate, average position 8.3" },
        { src: "gsc-oct", w: 1400, h: 643, alt: "Search Console, October 2026: 657 clicks, 27.9k impressions, 2.4% click rate, average position 7.4" },
      ],
    },
    {
      value: "17.7k",
      label: "Appearances in Google's AI answers", thumb: "thumb-gsc-ai",
      text: "Their pages were shown inside Google's AI-generated answers. The CMEGP scheme page alone appeared 5,021 times.",
      source: "Search Console, Generative AI report", period: "6 months to 24 Nov 2026",
      shots: [
        { src: "gsc-ai-impressions", w: 1400, h: 640, alt: "Search Console Generative AI features report, 6 months: 17.7k impressions" },
        { src: "gsc-ai-top-pages", w: 1400, h: 648, alt: "Top pages in AI features: CMEGP page 5,021 impressions, home page 3,256, NAIFF 1,993, ROF registration 1,355" },
      ],
    },
    {
      value: "12k",
      label: "Visitors in 90 days", thumb: "thumb-ga4",
      text: "24% more than the 90 days before. Visits from Google search grew 38.5%, and people stayed 1 min 42 s on average.",
      source: "Google Analytics", period: "27 Aug – 24 Nov 2026",
      shots: [
        { src: "ga4-90-days", w: 982, h: 702, alt: "Google Analytics, last 90 days: 12k active users up 24.0%, 62k events up 23.5%, average session 1 minute 42 seconds up 11.4%" },
        { src: "ga4-countries-pages-channels", w: 1400, h: 640, alt: "Google Analytics, last 90 days: 11k users from India; organic search sessions 2.8k up 38.5%; direct 6.3k; paid social 4.2k" },
      ],
    },
  ],
};
