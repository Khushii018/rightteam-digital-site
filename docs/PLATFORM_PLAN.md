# Creator platform plan: scale, creator accounts, Instagram-first form, logs, flags, evals

Written 2026-12-04. One Supabase project (`yucjszatcjmobpyetqjg`) serves the website and the mobile app. Each phase ships on its own, behind a feature flag, and has evals that say whether it worked.

## Decisions (defaults chosen; change them here before the phase starts)

| Question | Default | Why | Switch when |
|---|---|---|---|
| Creator login | **Email + 6-digit code** (Supabase Auth OTP), no passwords | Free, works the same on web and mobile, and proves the email the creator gave us | Add **Instagram Login** in Phase 5 once Meta App Review passes. WhatsApp OTP only if email codes fail (paid SMS provider) |
| How the mobile app talks to the backend | **Directly to Supabase** with the same publishable key, through versioned RPCs only (never raw tables) | One set of rules for both clients; RLS + security-definer functions already enforce everything | Put an Edge Function gateway in front only if we need request signing or a partner API |
| Logs, flags, evals tooling | **Built into Supabase** (tables + RPCs + the admin page) | Data stays in one place (DPDP), no new vendor, nothing to pay | Add Sentry for crash reports once the mobile app is in stores |
| Existing registrations | **Claimed automatically** when a creator signs in with the email they registered with | No support tickets; email is verified by the code | Manual claim for creators who lost access to that email |

## Architecture

```
web (rightteam.in)      mobile app (iOS / Android)
        \                    /
         publishable key + (optional) user JWT
                  |
     Supabase  ── PostgREST RPCs (versioned, security definer, validated)
               ── Auth (email OTP for creators; password + TOTP for reviewers)
               ── Storage (creator-uploads private, creator-photos public)
               ── Edge Functions: instagram, cleanup-uploads, (later) ig-login
                  |
     Postgres: creators, creator_private, ig_lookups, feature_flags, app_versions, events
```

Rules that keep it secure and controlled:
- Clients never touch tables. Every read/write is a function that validates input and checks who is calling.
- Every table has RLS on. Creators can read and change only their own row (`user_id = auth.uid()`); edits go back to review before they appear on the site.
- Reviewers need the `admins` table **and** a TOTP-verified session (`aal2`). Turning on creator sign-ups doesn't give anyone reviewer rights.
- Personal data (email, phone, DOB, gender, rates) stays in `creator_private`, is never logged, and is never returned by a public function.
- Every risky feature has a kill switch in `feature_flags`, so we can turn it off without a deploy (and without a mobile release).

## Update 2026-12-07: order changed by the team

- **Phase 3 (short form) comes first**, without creator accounts: `20261208000000_short_form.sql`, the extended `instagram` function and the one-screen `/join`. Registration is invite-only by Instagram DM, on trust.
- **Creator login will be Instagram Login** (was: email code), planned within about a week. It replaces Phase 2's email sign-in and is the ownership check the short form lacks. Earlier registrants are not claimed automatically; the team contacts them.
- The short form's design: the form is blocked only when Instagram answers "not found"; if Instagram doesn't answer, the creator types name and followers and uploads a photo, and the profile is marked not verified. Rate is a range (6 bands), not exact numbers. Optional details are saved on the thank-you screen with a 2-hour one-time secret.

## Phases

### Phase 1: control and visibility (this change)
- `feature_flags` with kill switches, percentage rollout, per-platform targeting and a minimum app version. `client_config(platform, version, install_id)` gives a client its flags and says whether it must update (`app_versions`).
- `events`: one log for funnel steps, field errors, Instagram lookups, upload failures, submit results and JS errors, from web, mobile and the server. `log_events()` takes batches of up to 25, keeps only allowed event names and property names, and drops anything that looks like personal data. Rate limited per network and site-wide. Deleted after 90 days.
- Server truth: a trigger logs every registration and status change, so the numbers don't depend on the browser.
- Per-registration quality score (0–100) from checks we can verify, shown to reviewers.
- `admin_form_health(days)`: the funnel, the fields people get wrong, Instagram lookup outcomes, submit failures, approval rate by quality band, and a list of pass/fail evals.
- Join form: reads flags (falls back to safe defaults in 1.5 s), sends events, respects `join_open` and `join_ig_lookup`.

### Phase 2: creator accounts
- `account.html` (and the same calls in the app): email → 6-digit code → signed in. Cloudflare Turnstile on the code request (Supabase Auth has it built in).
- `creators.user_id`; `claim_my_profile()` links existing registrations with the same verified email.
- `my_profile()`, `update_my_profile(p)`: edits are stored as pending changes and land in the review queue.
- Join form: sign in first (flag `join_requires_login`), so contact email is verified and drafts sync between web and app.
- Turn on "Allow new users to sign up" only after Turnstile and the rate limits are live.

### Phase 3: Instagram-first short form (built 2026-12-07, see the update above)
- Extend the Business Discovery call: biography, profile picture, website, and the last 12 posts (likes, comments, type, date).
- Fill in automatically and hide: name, followers, bio, best posts (top 3 by engagement), posting frequency, average engagement. The creator confirms instead of typing.
- Copy the profile picture into storage server-side as the photo option.
- Score engagement and posting regularity; flag follower counts that don't match.
- Target: a Creator or Business account finishes in under 60 seconds with 8 inputs or fewer.

### Phase 4: scale and mobile hardening
- Paginated, filterable `public_creators_page(cursor, filters)` with indexes; the static list goes once the database has everyone.
- Network rate limits based on the address Supabase sees, not the client-supplied first `x-forwarded-for` entry.
- A canary that submits a test registration every hour and alerts if it fails; nightly retention jobs.
- `docs/API.md` contract for the app: function names, inputs, errors (`hint` codes), version policy.

### Phase 5: Instagram Login (needs Meta App Review)
- Creators connect their Instagram account; reach, impressions and audience come from the API instead of screenshots. Ownership proven.

## Evals

Each phase has observable checks (from `admin_form_health`), scored with the weighted rubric from the production-grade-skills guide. A phase passes at 0.7.

| Eval | Measures | Threshold | Weight |
|---|---|---|---|
| submit_success | successful submits ÷ submit attempts | ≥ 95 % | 0.35 |
| funnel_completion | sessions that submit ÷ sessions that saw step 1 | ≥ 35 % (baseline first) | 0.25 |
| ig_lookup_health | Instagram lookups that return found / not found (not unavailable) | ≥ 90 % | 0.20 |
| client_errors | JS errors per 100 form sessions | ≤ 2 | 0.20 |

Quality of what we receive, tracked separately:
- Average quality score of new registrations (target +15 points after Phase 3).
- Approval rate by quality band: the score is only useful if high scores are approved more often. If not, reweight the checks.
- Share of registrations with an Instagram-verified follower count (target ≥ 70 % after Phase 3).

Review the evals weekly for the first month after each phase, then monthly. When an eval fails, find the event that explains it, fix the smallest thing, and note it under Failed attempts.

## Failed attempts

| Approach | Why it failed | Date |
|---|---|---|
| Public profile lookups for personal Instagram accounts | Business Discovery only sees Creator and Business accounts; the form now explains how to switch | 2026-12-02 |
