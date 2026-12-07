-- Short join form (Instagram-first). Run once in the SQL Editor, after
-- 20261202000000_instagram_check.sql and 20261205000000_observability.sql. Safe to run again.
--
-- Stage 1, join_creator(p): Instagram handle, WhatsApp, state + city/town, niches, rate band,
--   date of birth, consent. If Instagram found the handle, its name, followers, bio, profile
--   picture and top posts are used (anything typed is ignored). A handle Instagram reported as
--   not found is refused. If the lookup never happened (Instagram or our server was down),
--   typed name + followers + an uploaded photo are accepted and the creator is marked
--   ig_verified = false for the reviewers.
--   Returns { id, token }. The token is a one-time secret the page keeps in memory.
-- Stage 2, add_creator_details(id, token, p): optional details on the thank-you screen.
--   Works for 2 hours, only with the token, only while the profile is still waiting for review.
--
-- submit_creator() (the old form) is left as it is, so pages already open keep working.

do $$ begin
  if to_regclass('public.ig_lookups') is null then
    raise exception 'Run 20261202000000_instagram_check.sql first. Nothing was changed.';
  end if;
  if to_regclass('public.events') is null then
    raise exception 'Run 20261205000000_observability.sql first. Nothing was changed.';
  end if;
  if to_regprocedure('public._upload_ok(text)') is null then
    raise exception 'Run 20261119100000_hardening.sql first. Nothing was changed.';
  end if;
end $$;

-- ---------------------------------------------------------------- columns
-- What Instagram tells us besides the counts (public data, filled by the "instagram" Edge Function)
alter table public.ig_lookups
  add column if not exists bio            text,
  add column if not exists website        text,
  add column if not exists pic_url        text,         -- Meta's link; expires after a few days
  add column if not exists pic_path       text,         -- our copy in creator-uploads/pending/
  add column if not exists pic_at         timestamptz,  -- when the copy was made (cleanup deletes unused copies after 24 h)
  add column if not exists avg_likes      integer,
  add column if not exists avg_comments   integer,
  add column if not exists engagement     numeric(6,2), -- (likes + comments) per post, as % of followers
  add column if not exists posts_per_week numeric(5,1),
  add column if not exists top_posts      jsonb not null default '[]'::jsonb;

alter table public.creators
  add column if not exists ig_verified boolean not null default false;

alter table public.creator_private
  add column if not exists rate_band       text,
  add column if not exists edit_token_hash text,
  add column if not exists edit_until      timestamptz;
alter table public.creator_private alter column email drop not null;   -- email moved to the optional stage

do $$ begin
  alter table public.creator_private add constraint creator_private_rate_band_check
    check (rate_band in ('under_2k', '2k_5k', '5k_10k', '10k_25k', '25k_50k', '50k_plus'));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- ig_record: store the new fields
create or replace function public.ig_record(p_handle text, p_status text, p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.ig_lookups;
begin
  insert into public.ig_lookups as l (handle, status, username, name, followers, follows, media_count,
      bio, website, pic_url, pic_path, pic_at, avg_likes, avg_comments, engagement, posts_per_week, top_posts, checked_at)
  values (lower(p_handle), p_status,
          left(p->>'username', 30), left(p->>'name', 120),
          nullif(p->>'followers', '')::int, nullif(p->>'follows', '')::int, nullif(p->>'media_count', '')::int,
          left(p->>'bio', 600), left(p->>'website', 300), left(p->>'pic_url', 1000),
          case when p->>'pic_path' ~ '^pending/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$' then p->>'pic_path' end,
          case when p->>'pic_path' is not null then now() end,
          nullif(p->>'avg_likes', '')::int, nullif(p->>'avg_comments', '')::int,
          nullif(p->>'engagement', '')::numeric, nullif(p->>'posts_per_week', '')::numeric,
          case when jsonb_typeof(p->'top_posts') = 'array' then p->'top_posts' else '[]'::jsonb end,
          now())
  on conflict (handle) do update set
    status = excluded.status, username = excluded.username, name = excluded.name,
    followers = excluded.followers, follows = excluded.follows, media_count = excluded.media_count,
    bio = excluded.bio, website = excluded.website, pic_url = excluded.pic_url,
    -- keep the previous copy if this lookup couldn't make a new one
    pic_path = coalesce(excluded.pic_path, l.pic_path), pic_at = coalesce(excluded.pic_at, l.pic_at),
    avg_likes = excluded.avg_likes, avg_comments = excluded.avg_comments, engagement = excluded.engagement,
    posts_per_week = excluded.posts_per_week, top_posts = excluded.top_posts,
    checked_at = now()
  returning * into v;
  return to_jsonb(v);
end $$;

-- ---------------------------------------------------------------- website rule: DOB + a rate (a band counts)
create or replace function public._require_dob_rates()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_role text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
begin
  if v_role not in ('anon', 'authenticated') then
    return new;   -- SQL Editor, service role, NocoDB
  end if;
  if new.date_of_birth is null then
    raise exception 'Enter your date of birth' using errcode = '22023', hint = 'date_of_birth';
  end if;
  if new.rate_band is null and not exists (
    select 1 from jsonb_each_text(coalesce(new.rates, '{}'::jsonb)) e(k, v)
    where v ~ '^\d{1,9}(\.\d+)?$' and v::numeric > 0
  ) then
    raise exception 'Choose your usual rate' using errcode = '22023', hint = 'rates';
  end if;
  return new;
end $$;
revoke all on function public._require_dob_rates() from public, anon, authenticated;
drop trigger if exists require_dob_rates on public.creator_private;
create trigger require_dob_rates before insert on public.creator_private
  for each row execute function public._require_dob_rates();

-- ---------------------------------------------------------------- lists the server accepts
create or replace function public._indian_states()
returns text[] language sql immutable set search_path = '' as $$
  select array['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
    'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra',
    'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
    'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
    'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
    'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry']
$$;

-- ---------------------------------------------------------------- stage 1
create or replace function public.join_creator(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_handle text := lower(ltrim(btrim(coalesce(p->>'handle', '')), '@'));
  v_wa     text := regexp_replace(coalesce(p->>'whatsapp', ''), '[\s()-]', '', 'g');
  v_state  text := btrim(coalesce(p->>'state', ''));
  v_city   text := public._clean_text(p->>'city', 60);
  v_niches text[] := public._clean_list(p->'niches', 3);
  v_band   text := p->>'rate_band';
  v_ip     text := public._client_ip_hash();
  ig       public.ig_lookups;
  v_name   text; v_followers int; v_photo text; v_bio text; v_posts text[] := '{}';
  v_verified boolean := false;
  v_dob date; v_age int; v_note text; v_id uuid; v_token text;
begin
  -- bots fill the hidden field; pretend success so they don't retry
  if coalesce(p->>'website', '') <> '' then
    return jsonb_build_object('id', gen_random_uuid(), 'token', '');
  end if;
  -- same limits as submit_creator: 20 per network per hour, 120 across the site per 10 minutes
  if (select count(*) from public.submission_log where ip_hash = v_ip and at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many registrations from your network. Please try again in an hour.' using errcode = 'P0001', hint = 'rate';
  end if;
  if (select count(*) from public.submission_log where at > now() - interval '10 minutes') >= 120 then
    raise exception 'We''re getting a lot of registrations right now. Please try again in 10 minutes.' using errcode = 'P0001', hint = 'rate';
  end if;

  if v_handle !~ '^[a-z0-9._]{1,30}$' then
    raise exception 'Enter your Instagram handle, e.g. @yourname' using errcode = '22023', hint = 'handle';
  end if;
  if exists (select 1 from public.creators where handle = v_handle) then
    raise exception 'This Instagram handle is already registered. Message us on Instagram to update your profile.' using errcode = '23505', hint = 'handle';
  end if;

  select * into ig from public.ig_lookups where handle = v_handle;
  if ig.status = 'not_found' then
    raise exception 'We couldn''t find @% on Instagram. Check the spelling, or switch to a Creator account.', v_handle
      using errcode = '22023', hint = 'handle';
  end if;

  if ig.status = 'found' then
    -- Instagram's own numbers win over anything typed
    v_verified  := true;
    v_name      := coalesce(public._clean_text(ig.name, 80), public._clean_text(p->>'name', 80), v_handle);
    if char_length(v_name) < 2 then v_name := v_handle; end if;   -- names must be 2+ characters
    v_followers := coalesce(ig.followers, 0);
    v_bio       := public._clean_text(ig.bio, 600);
    v_posts     := array(select x->>'url' from jsonb_array_elements(ig.top_posts) x
                         where x->>'url' ~ '^https://www\.instagram\.com/' limit 3);
    -- our copy of their profile picture, if it's still there (cleanup removes unused copies after 24 h)
    if ig.pic_path is not null and public._upload_ok(ig.pic_path)
       and not exists (select 1 from public.creators where photo_path = ig.pic_path) then
      v_photo := ig.pic_path;
    end if;
  else
    -- no lookup result: Instagram or our server was down, so the creator typed these
    v_name      := public._clean_text(p->>'name', 80);
    v_followers := public._clean_count(p->'ig_followers');
    if char_length(coalesce(v_name, '')) < 2 then
      raise exception 'Enter your name' using errcode = '22023', hint = 'name';
    end if;
    if v_followers is null or v_followers <= 0 then
      raise exception 'Enter your follower count' using errcode = '22023', hint = 'ig_followers';
    end if;
  end if;

  if v_photo is null then
    v_photo := nullif(p->>'photo_path', '');
    if v_photo is null or not public._upload_ok(v_photo)
       or exists (select 1 from public.creators where photo_path = v_photo) then
      raise exception 'Add a profile photo' using errcode = '22023', hint = 'photo';
    end if;
  end if;

  if v_wa !~ '^\+?[0-9]{10,15}$' then
    raise exception 'Enter your WhatsApp number' using errcode = '22023', hint = 'whatsapp';
  end if;
  if not (v_state = any(public._indian_states())) then
    raise exception 'Choose your state' using errcode = '22023', hint = 'state';
  end if;
  if char_length(coalesce(v_city, '')) < 2 then
    raise exception 'Enter your city or town' using errcode = '22023', hint = 'city';
  end if;
  if cardinality(v_niches) = 0 then
    raise exception 'Pick at least one niche' using errcode = '22023', hint = 'niches';
  end if;
  if v_band is null or v_band not in ('under_2k', '2k_5k', '5k_10k', '10k_25k', '25k_50k', '50k_plus') then
    raise exception 'Choose your usual rate' using errcode = '22023', hint = 'rates';
  end if;
  begin
    if coalesce(p->>'date_of_birth', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'bad'; end if;
    v_dob := (p->>'date_of_birth')::date;
  exception when others then
    raise exception 'Enter your date of birth' using errcode = '22023', hint = 'date_of_birth';
  end;
  v_age := extract(year from age(current_date, v_dob));
  if v_age < 13 or v_age > 100 then
    raise exception 'Check your date of birth' using errcode = '22023', hint = 'date_of_birth';
  end if;
  if v_age < 18 then v_note := 'Under 18: get a parent/guardian''s consent before any collaboration'; end if;
  if public._bool(p->>'consent') is not true then
    raise exception 'Please accept the consent statement' using errcode = '22023', hint = 'consent';
  end if;

  begin
    insert into public.creators (handle, name, city, state, niches, platforms, ig_followers, bio, best_posts,
                                 photo_path, source, ig_verified, ops_notes)
    values (v_handle, v_name, v_city, v_state, v_niches, '{Instagram}', v_followers, v_bio, v_posts,
            v_photo, 'website', v_verified, v_note)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'This Instagram handle is already registered. Message us on Instagram to update your profile.'
      using errcode = '23505', hint = 'handle';
  end;

  -- 64 random hex characters; only its hash is stored
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.creator_private (creator_id, email, phone, whatsapp, date_of_birth, rates, rate_band,
                                      consent_at, consent_version, edit_token_hash, edit_until)
  values (v_id, null, v_wa, v_wa, v_dob, '{}'::jsonb, v_band,
          now(), coalesce(public._clean_text(p->>'consent_version', 20), 'v2'),
          encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), now() + interval '2 hours');

  insert into public.submission_log (ip_hash) values (v_ip);
  delete from public.submission_log where at < now() - interval '2 days';
  return jsonb_build_object('id', v_id, 'token', v_token, 'verified', v_verified);
end $$;

-- ---------------------------------------------------------------- stage 2 (thank-you screen)
-- Only keys present in p change. Lists replace the old list. Returns how many fields were saved.
create or replace function public.add_creator_details(p_id uuid, p_token text, p jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  pr public.creator_private;
  v_email text; v_ins text[]; v_yt_ins text[]; v_rates jsonb; v_n int;
begin
  select * into pr from public.creator_private where creator_id = p_id;
  if pr.creator_id is null or pr.edit_token_hash is null or pr.edit_until < now()
     or pr.edit_token_hash <> encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
     or not exists (select 1 from public.creators where id = p_id and status = 'submitted') then
    raise exception 'This page has expired. Message us on Instagram to add more details.' using errcode = '42501', hint = 'token';
  end if;
  if jsonb_typeof(p) <> 'object' then return 0; end if;

  if p ? 'email' and coalesce(btrim(p->>'email'), '') <> '' then
    v_email := lower(btrim(p->>'email'));
    if v_email !~* '^[a-z0-9][^@\s]*@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
      raise exception 'Enter a valid email address' using errcode = '22023', hint = 'email';
    end if;
  end if;
  v_ins    := array(select jsonb_array_elements_text(case when jsonb_typeof(p->'insights_paths') = 'array' then p->'insights_paths' else '[]' end) limit 3);
  v_yt_ins := array(select jsonb_array_elements_text(case when jsonb_typeof(p->'yt_insights_paths') = 'array' then p->'yt_insights_paths' else '[]' end) limit 2);
  if exists (select 1 from unnest(v_ins || v_yt_ins) x where not public._upload_ok(x)) then
    raise exception 'One of the screenshots didn''t upload. Please choose it again.' using errcode = '22023', hint = 'insights';
  end if;
  v_rates := (select jsonb_object_agg(k, v) from jsonb_each_text(
      case when jsonb_typeof(p->'rates') = 'object' then p->'rates' else '{}'::jsonb end) e(k, v)
    where k in ('story', 'reel', 'post', 'yt_short', 'yt_long', 'collab') and v ~ '^\d{1,9}$' and v::bigint > 0);
  if (select public._clean_count(p->'yt_subscribers')) is null then
    raise exception 'YouTube subscribers must be a whole number' using errcode = '22023', hint = 'yt_subscribers';
  end if;

  update public.creator_private set
    email             = case when p ? 'email' then v_email else email end,
    gender            = case when p ? 'gender' then public._clean_text(p->>'gender', 30) else gender end,
    rates             = case when v_rates is not null then v_rates else rates end,
    insights_paths    = case when p ? 'insights_paths' then v_ins else insights_paths end,
    yt_insights_paths = case when p ? 'yt_insights_paths' then v_yt_ins else yt_insights_paths end
  where creator_id = p_id;

  update public.creators set
    langs              = case when p ? 'langs' then public._clean_list(p->'langs') else langs end,
    platforms          = case when p ? 'platforms' then array(select distinct x from unnest('{Instagram}'::text[] || public._clean_list(p->'platforms')) x) else platforms end,
    roles              = case when p ? 'roles' then public._clean_list(p->'roles') else roles end,
    collabs            = case when p ? 'collabs' then public._clean_list(p->'collabs') else collabs end,
    yt_link            = case when p ? 'yt_link' then public._clean_url(p->>'yt_link') else yt_link end,
    yt_subscribers     = case when p ? 'yt_subscribers' then coalesce(public._clean_count(p->'yt_subscribers'), 0) else yt_subscribers end,
    portfolio_link     = case when p ? 'portfolio_link' then public._clean_url(p->>'portfolio_link') else portfolio_link end,
    other_link         = case when p ? 'other_link' then public._clean_url(p->>'other_link') else other_link end,
    open_to_travel     = case when p ? 'open_to_travel' then public._bool(p->>'open_to_travel') else open_to_travel end,
    worked_with_brands = case when p ? 'worked_with_brands' then public._bool(p->>'worked_with_brands') else worked_with_brands end,
    brands             = case when p ? 'brands' then public._clean_text(p->>'brands', 300) else brands end,
    style              = case when p ? 'style' then public._clean_text(p->>'style', 600) else style end,
    audience_in        = case when p ? 'audience_in' then public._clean_text(p->>'audience_in', 60) else audience_in end
  where id = p_id;

  v_n := (select count(*) from jsonb_object_keys(p) k
          where k in ('email', 'gender', 'rates', 'insights_paths', 'yt_insights_paths', 'langs', 'platforms', 'roles',
                      'collabs', 'yt_link', 'yt_subscribers', 'portfolio_link', 'other_link', 'open_to_travel',
                      'worked_with_brands', 'brands', 'style', 'audience_in'));
  insert into public.events (source, name, props)
  values ('server', 'server.creator.details', jsonb_build_object('count', v_n, 'score', (public._creator_quality(p_id) ->> 'score')::int));
  return v_n;
end $$;

-- ---------------------------------------------------------------- quality: the photo now usually comes from Instagram
-- (best_posts are filled from Instagram's top posts, so the existing checks keep working)

-- ---------------------------------------------------------------- grants
revoke all on function public._indian_states(), public.join_creator(jsonb), public.add_creator_details(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.join_creator(jsonb), public.add_creator_details(uuid, text, jsonb) to anon, authenticated;
-- ig_record stays service-role only (granted in 20261202000000_instagram_check.sql)
revoke all on function public.ig_record(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.ig_record(text, text, jsonb) to service_role;

-- check: what you should see
select to_regprocedure('public.join_creator(jsonb)') is not null as join_ready,
       to_regprocedure('public.add_creator_details(uuid,text,jsonb)') is not null as details_ready,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'ig_lookups' and column_name in ('bio', 'pic_path', 'top_posts')) as new_ig_columns;
