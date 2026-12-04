# Instagram check (Meta API), step 1

Many creators typed their Instagram handle wrong. This feature looks every handle up on
Instagram through Meta's **Business Discovery** API and shows the result to the creator
and to the review team.

## What it does

| Where | What happens |
|---|---|
| `/join` | Step 1 is now "Your Instagram". Pasted profile links are cleaned and post links refused. The handle is looked up (on leaving the box, on **Check**, or on Enter). Found: "Found you on Instagram" with name, followers and posts; followers and name are filled in and the followers box is hidden. Not found: explains it's a misspelt handle **or** a personal account, with free switch-to-Creator steps; the creator can still continue by typing followers. Full rules and copy: `CREATOR_ONBOARDING_SPEC.md`. |
| `/admin`, each creator | **Found** (name, followers, posts, date checked) or **Not found**. Flags follower counts more than 25% away from what the creator typed. **Save handle** corrects a wrong handle (paste the profile link or type it) and re-checks it. Each change is noted in team notes. |
| `/admin`, top bar | **Check all on Instagram** checks every registered creator plus the 61 Google Form creators, then lists the handles that weren't found. |
| `/creators` | Follower counts come from Instagram (checked in the last 30 days) instead of what the creator typed. |
| Every hour (optional) | Refreshes 15 handles that haven't been checked for 6 days, so every count stays fresh every week. |

**What it can't see:** personal Instagram accounts. Business Discovery only finds Creator
and Business accounts, so "not found" means *wrong handle or personal account*. The form
tells creators how to switch to a free Creator account.

## How it's built

- `supabase/functions/instagram/index.ts`: the only code that talks to Meta. It holds the
  token as a Supabase secret, and the browser never sees it.
  - **check** (join form): results are cached for 24 h; limits are 30 checks per visitor per hour and 170 per hour across the site. Meta allows about 200 an hour.
  - **refresh** (reviewers only): checks up to 25 handles at a time.
  - **cron**: needs the secret header `x-cron-key`.
- `supabase/migrations/20261202000000_instagram_check.sql`: `ig_lookups` (one result per handle), `ig_watch` (Google Form handles), `ig_check_log` (rate limits). It also adds `public_ig_counts()`, `admin_ig_lookups()`, `admin_ig_watch()` and `admin_set_handle()`. The tables have RLS on and no policies, so only these functions can reach them.
- It stores only what Instagram shows publicly: username, display name, followers, following and post count. It doesn't store profile pictures.

## Setup (once). You do steps 1–4; they involve your Meta and Supabase logins.

### 1. Meta side
1. Make the agency's Instagram account **Professional** (Business or Creator). In Instagram, link it to the agency's **Facebook Page** (Settings → Accounts Center, or Page settings → Linked accounts).
2. At <https://developers.facebook.com/apps>, **Create app**, type **Business**, connected to your Meta Business portfolio.
3. In the app, add the **Instagram** product and choose the **API setup with Facebook login** flow. Business Discovery belongs to this flow, not "Instagram login".
4. Make a token that doesn't expire:
   1. In Meta Business Suite go to **Settings → Users → System users → Add**, role Admin.
   2. **Assign assets**: the app, the Facebook Page and the Instagram account.
   3. Click **Generate token** with these permissions: `instagram_basic`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement`, `business_management`.
      **Business Discovery needs `instagram_manage_insights`.** Without it, every lookup fails with `(#10) Application does not have permission for this action`, even for your own account. If it isn't offered, add it first under the app's **Use cases → Instagram (Facebook login) → Customise → + Add**.
   4. Copy the token. Don't paste it anywhere except Supabase (step 2).

   **If the system-user token is stuck waiting for a second admin's approval** (Business Settings → Requests), use a Page token instead. It also never expires:
   1. In the **Graph API Explorer**, pick the app, choose **Get User Access Token**, add the same 5 permissions, generate the token, and tick the business, Page and Instagram account.
   2. In the **Access Token Debugger**, click **Extend Access Token**. This gives a 60-day user token.
   3. Put the 60-day token in the Explorer and run `me/accounts?fields=name,access_token`. The Page's `access_token` is the token to use. The debugger should show **Expires: Never**.
   4. This token stops working if that person changes their Facebook password or loses access to the Page. When the system-user request is approved, switch to the system-user token.
5. Find your Instagram account's ID. In the **Graph API Explorer**, with that token, run
   `me/accounts?fields=name,instagram_business_account`.
   The `instagram_business_account.id` value (a long number) is `META_IG_USER_ID`.

The app can stay in **Development mode**: only your own system user calls Meta. If Meta asks for Advanced Access or App Review for `instagram_basic`, request it and say it's used to look up public creator profiles for a creator directory. Meta changes these rules often, so follow what the app dashboard asks for.

### 2. Supabase secrets
In the Supabase dashboard go to **Edge Functions → Secrets** and add:

| Name | Value |
|---|---|
| `META_ACCESS_TOKEN` | the token from 1.4 |
| `META_IG_USER_ID` | the ID from 1.5 |
| `IG_CRON_SECRET` | any long random string (only needed for step 5) |
| `META_GRAPH_VERSION` | optional. Default `v24.0`; set it to the newest version listed in the Meta app if v24 has been retired |

### 3. Database
In the SQL Editor, run `supabase/migrations/20261202000000_instagram_check.sql`. It's safe to run more than once.

### 4. Deploy the function
Either:
- **Dashboard:** Edge Functions → **Deploy a new function** → **Via editor**. Name it **`instagram`**, paste `supabase/functions/instagram/index.ts`, then in the function's settings turn **Verify JWT / Enforce JWT verification OFF**. The site uses a publishable key, and the function does its own checks.
- **CLI:** `supabase functions deploy instagram --no-verify-jwt --project-ref yucjszatcjmobpyetqjg`

Then open <https://rightteam.in/admin>, open a creator and click **Check on Instagram**. Then click **Check all on Instagram** once. Handles that aren't found:
- **Registered creators:** open the profile and fix the handle with **Save handle**.
- **Google Form creators:** the report says so. Send the list to the developer to fix in `creators-data.js`.

### 5. Hourly refresh (optional, recommended)
1. Enable the `pg_cron` and `pg_net` extensions (Database → Extensions).
2. Run this in the SQL Editor, with your `IG_CRON_SECRET` in place of the placeholder:

```sql
select cron.schedule('instagram-refresh', '17 * * * *', $$
  select net.http_post(
    url := 'https://yucjszatcjmobpyetqjg.supabase.co/functions/v1/instagram',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', 'PUT-IG_CRON_SECRET-HERE'),
    body := '{"action":"cron"}'::jsonb)
$$);
```

To stop it: `select cron.unschedule('instagram-refresh');`

## If something goes wrong

| You see | Meaning |
|---|---|
| "The Instagram check isn't set up yet" | A secret is missing or the function isn't deployed. Check steps 2 and 4. |
| "Meta rejected the token" | The token expired or lost permissions. Generate a new one (1.4) and update the secret. |
| "Meta's hourly limit is reached" | More than ~170 lookups this hour. Wait an hour; the hourly refresh finishes the rest. |
| Nothing appears under the handle on /join | That's by design when the check is unavailable: the form keeps working without it. |
