-- Phase 1 of docs/PLATFORM_PLAN.md: feature flags, app versions, event log, quality score, form health.
-- Shared by the website and the mobile app. Safe to run more than once.
-- Needs 20261119100000_hardening.sql and 20261127000000_publish_creators.sql (already live).
--
--   feature_flags        kill switches and rollouts, edited in the SQL editor or NocoDB
--   app_versions         oldest app version that still works, per platform
--   events               funnel steps, field errors, lookups, failures (no personal data). Kept 90 days.
--   client_config()      anyone: flags for this client + whether it must update
--   log_events()         anyone: up to 25 events per call, filtered and rate limited
--   admin_form_health()  reviewers: funnel, errors, quality, pass/fail evals
--   admin_quality()      reviewers: quality score for given creators

do $$ begin
  if to_regprocedure('public._client_ip_hash()') is null or to_regprocedure('public._require_admin()') is null then
    raise exception 'Run 20261119100000_hardening.sql and 20261127000000_publish_creators.sql first. Nothing was changed.';
  end if;
end $$;

-- ---------------------------------------------------------------- feature flags
create table if not exists public.feature_flags (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  enabled     boolean not null default false,
  rollout     int not null default 100 check (rollout between 0 and 100),   -- % of installs, stable per install
  platforms   text[] not null default '{web,ios,android}',
  min_version text check (min_version ~ '^\d+(\.\d+){0,2}$'),                -- apps older than this get "off"
  payload     jsonb not null default '{}'::jsonb,                            -- optional settings sent with the flag
  note        text,
  updated_at  timestamptz not null default now()
);
alter table public.feature_flags enable row level security;

create table if not exists public.app_versions (
  platform      text primary key check (platform in ('web', 'ios', 'android')),
  min_supported text not null default '0' check (min_supported ~ '^\d+(\.\d+){0,2}$'),
  latest        text not null default '0' check (latest ~ '^\d+(\.\d+){0,2}$'),
  message       text,
  store_url     text
);
alter table public.app_versions enable row level security;

insert into public.app_versions (platform) values ('web'), ('ios'), ('android') on conflict do nothing;

insert into public.feature_flags (key, enabled, note) values
  ('join_open',        true,  'Join form accepts registrations. Off = form shows "paused" and points to email.'),
  ('join_ig_lookup',   true,  'Join form looks the handle up on Instagram.'),
  ('client_events',    true,  'Clients send events to log_events(). Off = clients stop logging.'),
  ('join_requires_login', false, 'Phase 2: creators sign in before registering.'),
  ('join_ig_autofill', false, 'Phase 3: bio, best posts and engagement come from Instagram.')
on conflict (key) do nothing;

-- '1.10.2' -> {1,10,2}; anything else -> {0}
create or replace function public._ver(v text)
returns int[] language sql immutable set search_path = '' as $$
  select case when v ~ '^\d+(\.\d+){0,2}$' then string_to_array(v, '.')::int[] else '{0}'::int[] end
$$;

create or replace function public.client_config(p_platform text, p_version text default null, p_install_id text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (
    select case when p_platform in ('web', 'ios', 'android') then p_platform else 'web' end as platform,
           left(coalesce(p_install_id, ''), 64) as install
  )
  select jsonb_build_object(
    'flags', coalesce((
      select jsonb_object_agg(f.key, case
        when f.enabled
         and c.platform = any(f.platforms)
         and (f.min_version is null or public._ver(p_version) >= public._ver(f.min_version))
         and (f.rollout >= 100 or (c.install <> '' and (hashtext(f.key || ':' || c.install)::bigint % 100 + 100) % 100 < f.rollout))
        then (case when f.payload = '{}'::jsonb then 'true'::jsonb else f.payload end)
        else 'false'::jsonb end)
      from public.feature_flags f), '{}'::jsonb),
    'update', (select jsonb_build_object(
        'required', public._ver(p_version) < public._ver(v.min_supported) and c.platform <> 'web',
        'latest', v.latest, 'message', v.message, 'store_url', v.store_url)
      from public.app_versions v where v.platform = c.platform),
    'server_time', now())
  from c
$$;

-- ---------------------------------------------------------------- events
create table if not exists public.events (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  source      text not null check (source in ('web', 'ios', 'android', 'server', 'edge')),
  name        text not null check (name ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+){1,3}$'),
  level       text not null default 'info' check (level in ('debug', 'info', 'warn', 'error')),
  session_id  text check (char_length(session_id) <= 64),   -- random per form visit, not a person
  install_id  text check (char_length(install_id) <= 64),   -- random per device, for rollouts
  app_version text check (char_length(app_version) <= 20),
  user_id     uuid,
  ip_hash     text,
  props       jsonb not null default '{}'::jsonb
);
create index if not exists events_at_idx on public.events (at);
create index if not exists events_name_at_idx on public.events (name, at);
create index if not exists events_ip_at_idx on public.events (ip_hash, at);
alter table public.events enable row level security;
revoke all on public.events, public.feature_flags, public.app_versions from anon, authenticated;

-- Keeps only short, non-personal properties: known keys, scalar values or short lists of scalars.
create or replace function public._clean_props(p jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from (
    select e.key as k,
           case jsonb_typeof(e.value)
             when 'string' then to_jsonb(left(e.value #>> '{}', 120))
             when 'array' then (select coalesce(jsonb_agg(left(x #>> '{}', 40)), '[]'::jsonb)
                                 from (select x from jsonb_array_elements(e.value) x
                                       where jsonb_typeof(x) in ('string', 'number', 'boolean') limit 12) a)
             else e.value end as v
    from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e
    where e.key in ('step', 'field', 'fields', 'hint', 'status', 'ms', 'code', 'kind', 'count', 'flag',
                    'variant', 'message', 'line', 'from', 'to', 'score', 'restored', 'online', 'page', 'reason')
      and jsonb_typeof(e.value) in ('string', 'number', 'boolean', 'array')
    limit 16
  ) s
  -- a value that looks like an email or a phone number is dropped
  where not (v::text ~* '[^@\s"]+@[^@\s"]+\.[a-z]{2,}' or v::text ~ '\+?\d[\d\s-]{8,}\d')
$$;

-- Batch of events from a client. Returns how many were stored. Never raises for bad input:
-- logging must not break the app. Allowed names start with form. ig. upload. app. auth. js. perf.
create or replace function public.log_events(p_events jsonb, p_source text default 'web',
                                             p_session text default null, p_install text default null,
                                             p_version text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare v_ip text := public._client_ip_hash(); v_n int;
begin
  if (select f.enabled from public.feature_flags f where f.key = 'client_events') is not true then return 0; end if;
  if jsonb_typeof(p_events) <> 'array' then return 0; end if;
  if p_source not in ('web', 'ios', 'android') then p_source := 'web'; end if;
  -- 600 events per network per 10 minutes, 30 000 across the site
  if (select count(*) from public.events where ip_hash = v_ip and at > now() - interval '10 minutes') >= 600
     or (select count(*) from public.events where at > now() - interval '10 minutes') >= 30000 then
    return 0;
  end if;

  insert into public.events (source, name, level, session_id, install_id, app_version, user_id, ip_hash, props)
  select p_source, e->>'name',
         case when e->>'level' in ('debug', 'info', 'warn', 'error') then e->>'level' else 'info' end,
         left(p_session, 64), left(p_install, 64), left(p_version, 20), auth.uid(), v_ip,
         public._clean_props(e->'props')
  from (select e from jsonb_array_elements(p_events) e limit 25) a
  where jsonb_typeof(e) = 'object'
    and coalesce(e->>'name', '') ~ '^(form|ig|upload|app|auth|js|perf)(\.[a-z0-9_]+){1,3}$'
    and char_length(e->>'name') <= 64;
  get diagnostics v_n = row_count;

  -- retention, a little at a time: about 1 call in 100 deletes up to 5 000 rows older than 90 days
  if random() < 0.01 then
    delete from public.events where id in (
      select id from public.events where at < now() - interval '90 days' order by id limit 5000);
  end if;
  return v_n;
end $$;

-- ---------------------------------------------------------------- server truth
-- The browser can be blocked, closed or offline; these rows always happen.
-- "submitted" fires on the creator_private insert: submit_creator writes it last, so the score sees everything.
create or replace function public._log_creator_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'creator_private' then
    insert into public.events (source, name, props)
    select 'server', 'server.creator.submitted',
           jsonb_build_object('kind', c.source, 'score', (public._creator_quality(c.id) ->> 'score')::int)
    from public.creators c where c.id = new.creator_id;
  elsif new.status is distinct from old.status then
    insert into public.events (source, name, user_id, props)
    values ('server', 'server.creator.status', auth.uid(),
            jsonb_build_object('from', old.status, 'to', new.status,
                               'score', (public._creator_quality(new.id) ->> 'score')::int,
                               'ms', (extract(epoch from now() - old.submitted_at) * 1000)::bigint));
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------- quality score
-- 0-100 from things we can check. Weights add up to 100. If high scores aren't approved more
-- often than low ones (see admin_form_health -> approval_by_quality), change the weights here.
create or replace function public._creator_quality(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (select * from public.creators where id = p_id),
       pr as (select * from public.creator_private where creator_id = p_id),
       ig as (select l.* from public.ig_lookups l join c on l.handle = c.handle),
       checks as (
    select jsonb_build_object(
      'ig_found',        coalesce((select status = 'found' from ig), false),
      'followers_match', coalesce((select abs(c.ig_followers - ig.followers) <= greatest(ig.followers * 0.15, 50)
                                   from c, ig where ig.status = 'found' and ig.followers is not null), false),
      'photo',           coalesce((select photo_path is not null from c), false),
      'bio',             coalesce((select char_length(coalesce(bio, '')) >= 60 from c), false),
      'best_posts',      coalesce((select cardinality(best_posts) >= 2 from c), false),
      'insights',        coalesce((select cardinality(insights_paths) >= 1 from pr), false),
      'niches',          coalesce((select cardinality(niches) between 1 and 3 from c), false),
      'langs',           coalesce((select cardinality(langs) >= 1 from c), false),
      'location',        coalesce((select state is not null and city is not null from c), false),
      'links',           coalesce((select coalesce(portfolio_link, yt_link, other_link) is not null from c), false)
    ) as j)
  select jsonb_build_object('score',
      (case when (j->>'ig_found')::boolean then 25 else 0 end)
    + (case when (j->>'followers_match')::boolean then 15 else 0 end)
    + (case when (j->>'photo')::boolean then 10 else 0 end)
    + (case when (j->>'bio')::boolean then 10 else 0 end)
    + (case when (j->>'best_posts')::boolean then 10 else 0 end)
    + (case when (j->>'insights')::boolean then 10 else 0 end)
    + (case when (j->>'niches')::boolean then 5 else 0 end)
    + (case when (j->>'langs')::boolean then 5 else 0 end)
    + (case when (j->>'location')::boolean then 5 else 0 end)
    + (case when (j->>'links')::boolean then 5 else 0 end),
    'checks', j)
  from checks
  where exists (select 1 from c)
$$;

drop trigger if exists creators_events on public.creators;
create trigger creators_events after update of status on public.creators
  for each row execute function public._log_creator_change();
drop trigger if exists creator_private_events on public.creator_private;
create trigger creator_private_events after insert on public.creator_private
  for each row execute function public._log_creator_change();

create or replace function public.admin_quality(p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_admin();
  return coalesce((select jsonb_object_agg(i, public._creator_quality(i))
                   from unnest(p_ids[1:500]) i where public._creator_quality(i) is not null), '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------- form health + evals
create or replace function public.admin_form_health(p_days int default 14)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 14), 1), 90));
  v_views int; v_submitted int; v_attempts int; v_ok int; v_ig_all int; v_ig_good int; v_js int;
  r jsonb;
begin
  perform public._require_admin();

  select count(distinct session_id) filter (where name = 'form.step.view' and props->>'step' = '1'),
         count(*) filter (where name = 'form.submit.start'),
         count(*) filter (where name = 'form.submit.ok'),
         count(*) filter (where name = 'ig.lookup.result'),
         count(*) filter (where name = 'ig.lookup.result' and props->>'status' in ('found', 'not_found')),
         count(*) filter (where name like 'js.%')
    into v_views, v_attempts, v_ok, v_ig_all, v_ig_good, v_js
  from public.events where at >= v_since and source <> 'server';
  select count(*) into v_submitted from public.events
   where at >= v_since and name = 'server.creator.submitted' and props->>'kind' = 'website';

  r := jsonb_build_object(
    'since', v_since,
    'sessions', v_views,
    'submitted', v_submitted,
    'funnel', (select coalesce(jsonb_agg(jsonb_build_object('step', s, 'sessions', n) order by s), '[]'::jsonb) from (
        select (props->>'step')::int as s, count(distinct session_id) as n from public.events
        where at >= v_since and name = 'form.step.view' and props->>'step' ~ '^\d$' group by 1) f),
    'field_errors', (select coalesce(jsonb_agg(jsonb_build_object('field', fld, 'count', n) order by n desc), '[]'::jsonb) from (
        select fld, count(*) as n from public.events, jsonb_array_elements_text(case when jsonb_typeof(props->'fields') = 'array' then props->'fields' else '[]'::jsonb end) fld
        where at >= v_since and name = 'form.step.invalid' group by 1 order by 2 desc limit 15) f),
    'ig_lookups', (select coalesce(jsonb_object_agg(st, n), '{}'::jsonb) from (
        select coalesce(props->>'status', 'unknown') as st, count(*) as n from public.events
        where at >= v_since and name = 'ig.lookup.result' group by 1) f),
    'submit_failures', (select coalesce(jsonb_object_agg(h, n), '{}'::jsonb) from (
        select coalesce(props->>'hint', 'network') as h, count(*) as n from public.events
        where at >= v_since and name = 'form.submit.fail' group by 1) f),
    'median_ms_to_submit', (select percentile_cont(0.5) within group (order by (props->>'ms')::numeric)
        from public.events where at >= v_since and name = 'form.submit.ok' and props->>'ms' ~ '^\d+$'),
    'recent_errors', (select coalesce(jsonb_agg(jsonb_build_object('at', at, 'name', name, 'props', props) order by at desc), '[]'::jsonb) from (
        select at, name, props from public.events
        where at >= v_since and level = 'error' order by at desc limit 20) f),
    'quality', (select jsonb_build_object(
          'average', round(avg((props->>'score')::numeric), 1),
          'count', count(*))
        from public.events where at >= v_since and name = 'server.creator.submitted' and props->>'score' ~ '^\d+$'),
    'approval_by_quality', (select coalesce(jsonb_agg(jsonb_build_object('band', band, 'reviewed', n, 'approved', a) order by band), '[]'::jsonb) from (
        select case when q < 50 then '0-49' when q < 75 then '50-74' else '75-100' end as band,
               count(*) as n, count(*) filter (where st in ('approved', 'live')) as a
        from (select (public._creator_quality(c.id) ->> 'score')::int as q, c.status::text as st
              from public.creators c
              where c.source = 'website' and c.status in ('approved', 'live', 'rejected', 'paused')
                and c.reviewed_at >= v_since) x
        where q is not null group by 1) f)
  );

  -- evals: weights and thresholds from docs/PLATFORM_PLAN.md. "ok": null = not enough data yet.
  r := r || jsonb_build_object('evals', jsonb_build_array(
    jsonb_build_object('name', 'submit_success', 'weight', 0.35, 'threshold', 0.95,
      'value', case when v_attempts > 0 then round(v_ok::numeric / v_attempts, 3) end,
      'ok', case when v_attempts >= 5 then v_ok::numeric / v_attempts >= 0.95 end),
    jsonb_build_object('name', 'funnel_completion', 'weight', 0.25, 'threshold', 0.35,
      'value', case when v_views > 0 then round(v_submitted::numeric / v_views, 3) end,
      'ok', case when v_views >= 20 then v_submitted::numeric / v_views >= 0.35 end),
    jsonb_build_object('name', 'ig_lookup_health', 'weight', 0.20, 'threshold', 0.90,
      'value', case when v_ig_all > 0 then round(v_ig_good::numeric / v_ig_all, 3) end,
      'ok', case when v_ig_all >= 5 then v_ig_good::numeric / v_ig_all >= 0.90 end),
    jsonb_build_object('name', 'client_errors_per_100', 'weight', 0.20, 'threshold', 2,
      'value', case when v_views > 0 then round(v_js * 100.0 / v_views, 2) end,
      'ok', case when v_views >= 20 then v_js * 100.0 / v_views <= 2 end)));

  -- weighted score over the evals that have enough data; passes at 0.7
  r := r || jsonb_build_object('eval_score', (
    select case when sum((e->>'weight')::numeric) > 0
                then round(sum(case when (e->>'ok')::boolean then (e->>'weight')::numeric else 0 end)
                           / sum((e->>'weight')::numeric), 2) end
    from jsonb_array_elements(r->'evals') e where e->>'ok' is not null));
  return r;
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function public._ver(text), public._clean_props(jsonb), public._log_creator_change(),
  public._creator_quality(uuid), public.client_config(text, text, text),
  public.log_events(jsonb, text, text, text, text), public.admin_quality(uuid[]), public.admin_form_health(int)
  from public, anon, authenticated;
grant execute on function public.client_config(text, text, text), public.log_events(jsonb, text, text, text, text)
  to anon, authenticated;
grant execute on function public.admin_quality(uuid[]), public.admin_form_health(int) to authenticated;

-- check: what you should see
select (select count(*) from public.feature_flags) as flags,
       (select count(*) from public.app_versions) as platforms,
       to_regclass('public.events') is not null as events_ready,
       public.client_config('web') -> 'flags' as web_flags;
