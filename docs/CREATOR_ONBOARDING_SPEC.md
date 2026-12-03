# Creator onboarding: the spec every client follows

**Read this before building or changing creator registration on any platform:** the website (`join.html` + `assets/js/join.js`), the mobile app, or anything else.

The database (`submit_creator()` and the `instagram` Edge Function) is the single source of truth. Every client sends the same data, follows the same rules and shows the same words. If you change something here, change the website and the app in the same release, and update this file.

Last updated: 3 Dec 2026 (form v2: Instagram first, 3 steps).

---

## 1. Principles

1. **Instagram first.** The handle is the first thing asked. We look it up, then fill in what Instagram already knows (name, followers), so the creator types less and the data is right.
2. **About 2 minutes.** Only 11 things are required (section 3). Everything else is optional and folded away under "Stand out to brands".
3. **The lookup helps; it never blocks.** If Instagram can't be reached, or the account is personal, the creator can still register by typing their follower count.
4. **Say why, not just "not found".** The check only sees **Creator** and **Business** accounts. Every "not found" message must say it means a misspelt handle *or* a personal account, and show how to switch.
5. **Private stays private.** Phone, email, WhatsApp, date of birth, gender, rates, screenshots and "anything else" never appear on the public site, and are never kept on the device as a draft.
6. **Same words everywhere.** Use the copy in section 5 exactly. If you translate it, translate the same sentences.

## 2. Flow

```
Step 1  Your Instagram       handle → lookup → (followers if not found) → name → photo
Step 2  Your content         city → languages → niche (max 3) → [Stand out to brands: optional, folded]
Step 3  Contact & rate       mobile → email → "WhatsApp on this number" → date of birth → gender (opt.)
                             → rate per reel (+ other formats, folded) → anything else (opt.) → consent
Done    "You're in the queue": we review within 3 working days, reply on WhatsApp or email
```

- **Continue** validates only the current step and moves focus to the first problem. If that problem is inside a folded section, unfold it first.
- **Back** never loses answers.
- The progress list shows three labels: *Your Instagram*, *Your content*, *Contact & rate*.

## 3. Fields

The **Key** column is the JSON key sent to `submit_creator` (section 6). R = required. **Public** = can appear on the site after approval.

### Step 1: Your Instagram
| Key | Label | R | Rules | Public |
|---|---|---|---|---|
| `handle` | Instagram handle | ✅ | Normalise (section 4). After that it must match `^[a-z0-9._]{1,30}$` and not already be registered. | ✅ |
| `ig_followers` | Instagram followers | ✅ *only if the lookup didn't find the account* | A whole number. Accept `12500`, `12,500`, `12.5K`, `1.2L`, `1.5M` (section 4.2). Hide the field when the lookup found the account, and send Instagram's number. | ✅ |
| `name` | Your name (hint: "As brands should see it") | ✅ | 2–80 characters. Prefill from Instagram's name if the field is empty. | ✅ |
| `photo_path` | Profile photo | ✅ | Section 7. | ✅ (after the team crops it) |

### Step 2: Your content
| Key | Label | R | Rules | Public |
|---|---|---|---|---|
| `city` | City | ✅ | 2–60 characters | ✅ |
| `langs` | Languages you create in | ✅ | At least 1, from list `langs`. "Other" requires a text value, which is sent in place of "Other". | ✅ |
| `niches` | Your niche (hint: "Pick up to 3") | ✅ | 1–3 from list `niches`. If "Other" is picked, `niche_other` is required (max 60). | ✅ |

**Stand out to brands** (folded, all optional):

| Key | Label | Rules | Public |
|---|---|---|---|
| `bio` | About you | ≤600 | ✅ |
| `best_posts` | Links to your 3 best reels or posts | Up to 3 URLs, each starting `https://` | ✅ |
| `platforms` | Where else are you active? | From list `platforms`. Always send `"Instagram"` first. | ✅ |
| `yt_link`, `yt_subscribers` | YouTube channel link, subscribers | URL; count as for followers | ✅ |
| `avg_views` | Average views per reel | List `views` | ✅ |
| `posts_consistently` | How often do you post? | List `posts` | ✅ |
| `state` | State | ≤60 | ✅ |
| `audience_in` | Cities a brand would reach through you | ≤60 | ✅ |
| `roles` | What do you make? | List `roles` | ✅ |
| `style` | Your content style in 2–3 lines | ≤600 | ✅ |
| `collabs` | Collaborations you're open to | List `collabs` | ✅ |
| `setup` | Shooting & editing setup | List `setup` | ✅ |
| `open_to_travel` | Open to outstation campaigns? | `true` / `false` / `null` | ✅ |
| `worked_with_brands`, `brands` | Have you worked with brands before? Which brands? | Bool or null; brands ≤300, and sent empty when the answer is "Not yet" | ✅ |
| `portfolio_link`, `other_link` | Portfolio link, Other profile link | URL | ✅ |
| `insights_paths` | Instagram insights screenshots | Up to 3 images (section 7) | 🔒 |
| `yt_insights_paths` | YouTube Studio analytics screenshots | Up to 2 images | 🔒 |

### Step 3: Contact & rate (🔒 all private. Show "🔒 Everything on this step stays private with our team.")
| Key | Label | R | Rules |
|---|---|---|---|
| `phone` | Mobile number | ✅ | Remove spaces, `(`, `)` and `-`, then it must match `^\+?\d{7,15}$` |
| `email` | Email | ✅ | `^[a-z0-9][^@\s]*@[^@\s]+\.[^@\s]+$` (case-insensitive), ≤254. It must start with a letter or digit. |
| `whatsapp` | WhatsApp number | — | The checkbox "I use WhatsApp on this number" is ticked by default, and then `whatsapp` is sent as `""`. Unticked, the field appears and uses the same rule as `phone`. |
| `date_of_birth` | Date of birth | ✅ | `YYYY-MM-DD`; age 13–100. Under 18 is allowed: the server notes that a guardian's consent is needed. |
| `gender` | Gender | — | `Female`, `Male`, `Non-binary`, `Prefer not to say` or `""` |
| `rates` | Your usual rate (₹): Per reel, plus "Add rates for other formats" | ✅ at least one | An object with keys `reel`, `story`, `post`, `collab`, `yt_short`, `yt_long`. Values are whole rupees as strings (`"5000"`). Accept `5K` / `1.2L` and leave out empty formats. |
| `anything_else` | Anything else brands should know? | — | ≤1000 |
| `consent` | Consent statement (section 5.6) | ✅ | Must be `true`. Also send `consent_version`. |

Always send `website: ""`. It's the honeypot: a real person never fills it in. On the web it's an off-screen field. An app sends it empty.

### Option lists (send the values exactly as written)
```
langs     Gujarati, Hindi, English, Marathi, Punjabi, Sindhi, Rajasthani, Bengali, Tamil, Telugu, Kannada, Malayalam, Urdu, Other
niches    Fashion & Beauty, Lifestyle, Food, Travel, Health & Fitness, Tech, Business, Finance & Education, Parenting, Comedy, Gaming, City & Local, Other
platforms YouTube, Facebook, Snapchat, X, LinkedIn, Podcasts          (Instagram is added automatically)
roles     Influencer / content creator, YouTube videos, UGC, Shoots & edits, Podcasts, AI content, Blogging, Aspiring creator
collabs   Paid collabs, Long-term partnerships, Influencer campaigns, Events, UGC without posting, Podcasts, Barter, Affiliate
views     Below 1K, 1K–5K, 5K–10K, 10K–50K, 50K–100K, 100K+, New creator
posts     Daily, 3–4 times a week, Weekly, Occasionally
setup     Shoots on phone, Own shoot & edit setup, Needs production support
```
The website's source for these lists is `OPT` in `assets/js/join.js`. The directory filters on these exact strings, so a new value needs a matching change in `creators.html`.

## 4. Shared algorithms

### 4.1 Handle normalisation
```
input  → remove all whitespace
       → if it contains instagram.com/ or instagr.am/ (optionally followed by stories/):
            take the next path segment
            if that segment is p, reel, reels, tv, explore or accounts → INVALID (it's a post link)
       → strip leading @ (any number)
       → cut at the first / ? or #
       → lowercase
valid if  ^[a-z0-9._]{1,30}$
```
Show the result back in the box as `@handle`, so the creator sees exactly what we'll use.

| Input | Result |
|---|---|
| `@Riya.Eats` | `riya.eats` |
| `https://www.instagram.com/Riya.Eats/?igsh=MWx0` | `riya.eats` |
| `instagram.com/riya.eats` | `riya.eats` |
| `https://instagram.com/stories/riya.eats/3312` | `riya.eats` |
| `https://www.instagram.com/reel/Cabc123/` | INVALID, show the post-link message |
| `riya eats` | `riyaeats` (spaces removed; the lookup will likely say not found) |

The server applies the same rule (`normHandle` in `supabase/functions/instagram/index.ts`). Keep all three copies identical.

### 4.2 Counts (`12.5K`)
Lowercase, remove `,`, spaces and `+`, then match `^(\d+(\.\d+)?)(k|l|lakh|m)?$`. Multiply by k = 1,000, l/lakh = 100,000, m = 1,000,000, and round. Empty = 0. Anything else is invalid. When the input used a letter, show the parsed value under the box (`= 12,500`).

### 4.3 Display of counts
`fmt(n)`: ≥1M → `1.2M`, ≥1K → `12.5K` (one decimal under 10K, none above), otherwise the number. A trailing `.0` is dropped.

## 5. Copy (use these words)

### 5.1 Account-type note (top of step 1, always visible)
> **We look up your profile on Instagram**, so you don't have to type your numbers. This works for **Creator** and **Business** accounts.
>
> ▸ **Personal account? Switch for free in 1 minute**
> 1. Open Instagram and go to your profile.
> 2. Tap ☰ (top right), then **Account type and tools**.
> 3. Tap **Switch to professional account** and choose **Creator**.
>
> You keep all your followers and posts, and you get free insights about your audience. Then come back and type your handle.

### 5.2 Lookup states (under the handle box)
| State | When | Show | Then |
|---|---|---|---|
| *checking* | request in flight | "Looking you up on Instagram…" | |
| **found** | `status: "found"` | ✓ **Found you on Instagram** · `@username · Name · 24K followers · 212 posts` · "Not you? Change the handle above." | Hide followers and set it to Instagram's count. Prefill the name if it's empty, or if it holds a value we prefilled earlier. |
| **not_found** | `status: "not_found"` | **We couldn't find @handle on Instagram.** That means one of two things: the handle is **spelt differently** (check it against your Instagram profile), or it's a **personal account**. We can only see Creator and Business accounts. [How to switch (free)] · Fix it and press **Check**, or carry on and type your follower count below. | Show the followers field. Clear any name or count we prefilled. "How to switch" opens 5.1. |
| *taken* | `handle_available` returned `false` | "This handle is already registered. Email us to update your profile." | Blocks Continue |
| *post link* | normalisation INVALID because of a post link | "That's a link to a post. Paste your profile link, or type your handle." | Blocks Continue |
| *anything else* | `unavailable`, `busy`, offline, 5xx | nothing | Show the followers field; the form works without the lookup |

The lookup runs when the handle box loses focus, when the creator presses **Check**, when they press Enter in the box, and on a restored draft. A newer lookup replaces an older one that hasn't answered yet.

### 5.3 Errors
| Field | Message |
|---|---|
| handle | Enter your Instagram handle, e.g. @yourname. |
| ig_followers | Enter your follower count. |
| name | Enter your name. |
| photo | Add a profile photo (JPG or PNG). · That photo is too small. Use one at least 300 px wide. · That file is too large. Choose a normal photo from your gallery. · We couldn't open that photo. Use a JPG or PNG. On iPhone, a screenshot of the photo works. |
| city | Enter your city. |
| langs / niches | Pick at least one language. / Pick at least one niche. · "Other" ticked without text: Type what "Other" means. |
| links | Paste the full link, starting with https:// |
| phone / whatsapp / email | Enter a valid mobile number. / Enter a valid WhatsApp number. / Enter a valid email address. |
| date_of_birth | Enter your date of birth. · You need to be at least 13 to register. · Check the year of your date of birth. |
| rates | Enter your rate for at least one format. · Enter rates as numbers, e.g. 5000 or 5K. |
| consent | Please tick this box to register. |
| server | Show the server's `message` (section 6.3). Offline: "You seem to be offline. Your answers are saved; press Submit again when you're back online." |

### 5.4 Buttons
**Check** · **Continue** · **Back** · **Submit registration**. While submitting, say "Uploading your photo…" and then "Saving your registration…".

### 5.5 Done
> **You're in the queue 🎉** Thanks for registering. Our team reviews new profiles within 3 working days and will message you on WhatsApp or email.

### 5.6 Consent (`consent_version: "2026-11"`)
> The information above is accurate. Right Team Private Limited may contact me on WhatsApp, email or phone about creator opportunities, and may show my public profile (name, handle, city, niche, audience size, photo) on its website after review. Registration doesn't guarantee a paid collaboration. See the privacy policy.

If you change these words, bump `consent_version` (e.g. `2027-01`) on every platform at the same time.

## 6. API

Base `https://yucjszatcjmobpyetqjg.supabase.co`. Every request sends the **publishable** key as `apikey`, the same one as `assets/js/content.js`. REST calls also send `Authorization: Bearer <publishable key>`. **Never** ship the service-role or secret key, or the Meta token, in an app.

### 6.1 Handle free?
`POST /rest/v1/rpc/handle_available` `{"p_handle":"riya.eats"}` → `true` / `false`

### 6.2 Instagram lookup
`POST /functions/v1/instagram` `{"action":"check","handle":"riya.eats"}`
```json
{ "handle":"riya.eats", "status":"found", "username":"riya.eats", "name":"Riya Shah", "followers":24310, "media_count":212 }
{ "handle":"wrong.name", "status":"not_found" }
{ "handle":"…", "status":"busy" }        // HTTP 429: too many lookups from this network (30/hour)
{ "status":"unavailable" }               // HTTP 503: not set up, or Meta is down
```
Results are cached for 24 h on the server, so repeat lookups are cheap. Don't add your own retry loop.

### 6.3 Uploads, then submit
1. Upload each image: `POST /storage/v1/object/creator-uploads/pending/<uuid-v4>.jpg`, `Content-Type: image/jpeg`, `x-upsert: false`, body = JPEG bytes. Send the photo first, then the screenshots.
2. `POST /rest/v1/rpc/submit_creator` `{"p": { …all keys from section 3…, "photo_path":"pending/<uuid>.jpg", "insights_paths":[], "yt_insights_paths":[], "consent":true, "consent_version":"2026-11", "website":"" }}` → returns the new creator id.
3. Errors are JSON with `message` (show it as is) and `hint`, the field it belongs to. Map the hint to its step, go there and mark the field:

| hint | step |
|---|---|
| `handle`, `ig_followers`, `name`, `photo` | 1 |
| `city`, `insights` | 2 |
| `phone`, `email`, `whatsapp`, `date_of_birth`, `rates`, `consent` | 3 |
| `rate` | no step: show the message. Rate limits are 20 registrations per network per hour and 120 site-wide per 10 minutes. |

## 7. Images
- **Photo:** required. Accept JPEG, PNG or WebP (HEIC: convert on the device). The original must be ≤30 MB and its shorter side ≥300 px. Resize so the longer side is ≤1600 px and re-encode as **JPEG quality 0.85**. Re-encoding removes EXIF and GPS data, so never upload the original file.
- **Screenshots:** the same, but the longer side is ≤2000 px. Up to 3 Instagram and 2 YouTube screenshots.
- The bucket refuses files over 6 MB and other types. An upload must be used by a registration and can't be reused.

## 8. Drafts on the device
Save answers as the creator types, so a refresh or a dropped connection loses nothing. **Never** save `phone`, `email`, `whatsapp`, `date_of_birth`, `gender`, `rates`, `anything_else`, `consent` or any image: phones and cyber-café PCs are shared. Clear the draft after a successful submit. (The web key is `rt-join-draft-v1`.)

## 9. Platform notes
- **Keyboards:** handle uses a URL keyboard with no autocapitalise or autocorrect. Counts and rates use a decimal keyboard. Phone uses `tel`, email uses `email`, date of birth uses a native date picker.
- **Mobile app extras that keep the same rules:**
  - A "Paste from Instagram" button that reads the clipboard and runs 4.1.
  - "Open Instagram" deep links: `instagram://user?username=<handle>` to check the profile, and `instagram://` for the switch steps.
  - Share-sheet intake of a profile link.
- **Coming next: Instagram Login.** "Continue with Instagram" will replace the handle box. The handle then can't be wrong, and insights (reach, audience city, age) replace the screenshots. It needs Meta app review. When it ships, it becomes step 1 on every platform, with the handle box kept as a fallback.

## 10. Before you ship a change (any platform)
- [ ] Section 4.1 table: every input gives the result shown
- [ ] found → followers hidden and filled; name prefilled; changing to a not-found handle clears both
- [ ] not_found shows both reasons and the switch help; followers become required
- [ ] Lookup unavailable or offline → the form still completes
- [ ] Taken handle blocks Continue with the message
- [ ] Each server hint returns the creator to the right step and field
- [ ] Private fields are absent from the saved draft
- [ ] Photo with GPS data → the uploaded file has no EXIF
- [ ] Submitted JSON matches section 6.3 (compare with a web submission)
- [ ] Copy matches section 5; any change to the consent text bumps `consent_version`
