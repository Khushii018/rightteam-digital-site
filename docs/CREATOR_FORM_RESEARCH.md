# Creator form: research plan (goal: 10,000 creators)

What we changed, why, and how to tell whether it worked. The rules every platform follows are in `CREATOR_ONBOARDING_SPEC.md`.

## What we knew (Dec 2026)
- **Wrong Instagram handles were common.** One cause was found in the code: the handle box allowed only 31 characters, so a pasted profile link (`https://www.instagram.com/name/?igsh=…`) was cut off before it was cleaned. Others are typos, and display names typed in place of handles.
- **The form was long:** 4 steps and about 36 boxes on screen, although the database only requires 11 things.
- **Follower counts were typed by hand and unchecked.** The review team had to open every profile.
- **Personal accounts are invisible to Meta's lookup**, so "not found" alone would confuse people.

## What v2 does (3 Dec 2026)
| Problem | Change |
|---|---|
| Wrong handles | Pasted links are cleaned, post links are refused, the handle is shown back as `@handle`, and Instagram lookup confirms it: "Found you: @x · Name · 24K followers" |
| "Not found" is ambiguous | The message says it's *misspelt or a personal account*, with free switch-to-Creator steps |
| Too many boxes | 4 → 3 steps. 11 required inputs on screen. 20+ optional ones folded under "Stand out to brands". Followers and name are filled in by Instagram. WhatsApp defaults to "same number". Rates ask for the reel rate only, with other formats folded. |
| Unchecked numbers | Followers come from Instagram when found, and are refreshed weekly |

## Hypotheses to test
1. Completion rate rises (fewer boxes, under 2 minutes).
2. At least 95% of new handles are valid and found, or are knowingly personal.
3. Review time per creator drops, because the team doesn't have to open each profile to verify it.
4. Some "not found" creators switch to a Creator account and come back.

## Measure (no new tracking needed to start)
| Metric | How | Target |
|---|---|---|
| Registrations per day | `select date(submitted_at), count(*) from creators where source='website' group by 1` | trend up |
| Handle found rate | Join `creators` to `ig_lookups`: `found ÷ all` | ≥ 85% |
| Personal / wrong rate | `not_found ÷ all`, then sample 20 by hand to split misspelt from personal | falling |
| Lookups vs registrations | `ig_check_log` rows ÷ registrations (people who started vs finished) | finish ≥ 60% of starters |
| Time to review | `reviewed_at − submitted_at` | < 3 working days at 10k scale |

For per-step drop-off, add privacy-friendly page events later (step reached, lookup result; no personal data). That's a separate decision, since the site currently has no analytics.

## Usability test (5–8 creators, 1 week)
Recruit a mix: 3 small (<10K) and 3 mid-size (10K–100K) creators, at least 2 using a personal account, at least 2 on low-end Android, Gujarati/Hindi speakers.

**Session (30 min, on their own phone):**
1. *Warm-up (5 min):* how do brands usually find you? Which forms have you filled before?
2. *Task (10 min):* "Register on rightteam.in/join." Observe; don't help.
   - Do they paste a link or type the handle?
   - Do they read the account-type note?
   - What do they do when told "not found"?
3. *Probe (10 min):* what was unclear? Would you switch to a Creator account? Why or why not? What would you want brands to see?
4. *Wrap-up (5 min):* would you send this link to a creator friend?

**Watch for:** hesitation at photo upload, date-of-birth pickers on Android, understanding of "Creator account", trust in sharing a phone number.

## Next decisions this research feeds
- **Instagram Login ("Continue with Instagram")**: removes handle typing entirely and replaces insights screenshots with real audience data. Worth the Meta app review if the not-found rate stays above 10%.
- **Photo from Instagram** instead of an upload, if photo upload is the biggest drop-off point.
- Whether to require a Creator account at all, or keep accepting personal accounts with typed numbers.
