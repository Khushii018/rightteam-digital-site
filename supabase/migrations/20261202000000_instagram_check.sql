-- Instagram check, step 1: look up creator handles with Meta's Business Discovery API.
--
-- The lookup itself runs in the Edge Function supabase/functions/instagram (it holds the
-- Meta token as a secret). This file only stores and serves the results:
--   ig_lookups           last result per handle: found / not_found, name, followers, posts
--   ig_watch             extra handles to keep fresh (the Google Form creators in creators-data.js)
--   ig_check_log         one row per call to Meta, for rate limits (Meta allows ~200 an hour)
--   ig_gate/get/record/stale   used ONLY by the Edge Function (service role)
--   public_ig_counts()   followers Meta reported, for creators who are on the public site
--   admin_ig_lookups(), admin_ig_watch(), admin_set_handle()   for admin.html
-- Safe to run more than once.

-- ---------------------------------------------------------------- tables
create table if not exists public.ig_lookups (
  handle      text primary key check (handle ~ '^[a-z0-9._]{1,30}$'),
  status      text not null check (status in ('found', 'not_found')),
  username    text,
  name        text,
  followers   integer check (followers >= 0),
  follows     integer check (follows >= 0),
  media_count integer check (media_count >= 0),
  checked_at  timestamptz not null default now()
);
alter table public.ig_lookups enable row level security;

create table if not exists public.ig_watch (
  handle   text primary key check (handle ~ '^[a-z0-9._]{1,30}$'),
  added_at timestamptz not null default now()
);
alter table public.ig_watch enable row level security;

create table if not exists public.ig_check_log (
  id      bigint generated always as identity primary key,
  ip_hash text not null,
  at      timestamptz not null default now()
);
create index if not exists ig_check_log_at_idx on public.ig_check_log (at);
alter table public.ig_check_log enable row level security;
-- (no policies on purpose: nobody reads these tables directly)

-- ---------------------------------------------------------------- Edge Function only
-- 'ok' = go ahead (and the call is counted), 'ip' = this visitor asked too often,
-- 'busy' = the site as a whole is near Meta's hourly limit.
create or replace function public.ig_gate(p_ip_hash text, p_public boolean)
returns text language plpgsql security definer set search_path = '' as $$
begin
  delete from public.ig_check_log where at < now() - interval '2 hours';
  if p_public and (select count(*) from public.ig_check_log
                    where ip_hash = p_ip_hash and at > now() - interval '1 hour') >= 30 then
    return 'ip';
  end if;
  if (select count(*) from public.ig_check_log where at > now() - interval '1 hour') >= 170 then
    return 'busy';
  end if;
  insert into public.ig_check_log (ip_hash) values (left(p_ip_hash, 80));
  return 'ok';
end $$;

create or replace function public.ig_get(p_handle text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(l) from public.ig_lookups l where l.handle = lower(p_handle)
$$;

create or replace function public.ig_record(p_handle text, p_status text, p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.ig_lookups;
begin
  insert into public.ig_lookups as l (handle, status, username, name, followers, follows, media_count, checked_at)
  values (lower(p_handle), p_status,
          left(p->>'username', 30), left(p->>'name', 120),
          nullif(p->>'followers', '')::int, nullif(p->>'follows', '')::int, nullif(p->>'media_count', '')::int,
          now())
  on conflict (handle) do update set
    status = excluded.status, username = excluded.username, name = excluded.name,
    followers = excluded.followers, follows = excluded.follows, media_count = excluded.media_count,
    checked_at = now()
  returning * into v;
  return to_jsonb(v);
end $$;

-- handles that have never been checked, or not for 6 days: creators (except rejected) + ig_watch
create or replace function public.ig_stale(p_limit int default 15)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(h.handle), '{}') from (
    select a.handle from (
      select c.handle from public.creators c where c.status <> 'rejected'
      union
      select w.handle from public.ig_watch w
    ) a
    left join public.ig_lookups l on l.handle = a.handle
    where l.handle is null or l.checked_at < now() - interval '6 days'
    order by l.checked_at nulls first
    limit least(greatest(p_limit, 1), 50)
  ) h
$$;

-- ---------------------------------------------------------------- public
-- Followers as Meta reports them, only for handles already shown on the public site
-- (live creators and the Google Form list), and only if checked in the last 30 days.
create or replace function public.public_ig_counts()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(l.handle, l.followers), '{}'::jsonb)
  from public.ig_lookups l
  where l.status = 'found' and l.followers is not null
    and l.checked_at > now() - interval '30 days'
    and (exists (select 1 from public.creators c where c.handle = l.handle and c.status in ('approved', 'live'))
         or exists (select 1 from public.ig_watch w where w.handle = l.handle))
$$;

-- ---------------------------------------------------------------- admin.html
create or replace function public.admin_ig_lookups()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_admin();
  return coalesce((select jsonb_object_agg(l.handle, to_jsonb(l) - 'handle') from public.ig_lookups l), '{}'::jsonb);
end $$;

-- keep these handles (the Google Form list) checked; returns how many are now watched
create or replace function public.admin_ig_watch(p_handles text[])
returns integer language plpgsql security definer set search_path = '' as $$
begin
  perform public._require_admin();
  insert into public.ig_watch (handle)
    select distinct lower(h) from unnest(coalesce(p_handles, '{}')) h
    where lower(h) ~ '^[a-z0-9._]{1,30}$'
    limit 500
  on conflict do nothing;
  return (select count(*) from public.ig_watch);
end $$;

-- correct a handle a creator typed wrong
create or replace function public.admin_set_handle(p_id uuid, p_handle text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_new text := lower(regexp_replace(coalesce(p_handle, ''), '^@+', ''));
        v_old text; v public.creators;
begin
  perform public._require_admin();
  if v_new !~ '^[a-z0-9._]{1,30}$' then
    raise exception 'A handle is 1-30 letters, numbers, dots or underscores' using errcode = '22023';
  end if;
  select handle into v_old from public.creators where id = p_id;
  if v_old is null then raise exception 'Creator not found' using errcode = 'P0002'; end if;
  if v_new = v_old then return (select to_jsonb(c) from public.creators c where c.id = p_id); end if;
  if exists (select 1 from public.creators where handle = v_new and id <> p_id) then
    raise exception 'Another creator already has @%', v_new using errcode = '23505';
  end if;
  update public.creators set
    handle = v_new,
    ops_notes = nullif(btrim(concat_ws(E'\n', ops_notes,
                  to_char(now() at time zone 'Asia/Kolkata', 'DD Mon') || ': handle changed from @' || v_old || ' to @' || v_new)), '')
  where id = p_id
  returning * into v;
  return to_jsonb(v);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function public.ig_gate(text, boolean), public.ig_get(text), public.ig_record(text, text, jsonb),
  public.ig_stale(int), public.public_ig_counts(), public.admin_ig_lookups(), public.admin_ig_watch(text[]),
  public.admin_set_handle(uuid, text) from public, anon, authenticated;
grant execute on function public.ig_gate(text, boolean), public.ig_get(text), public.ig_record(text, text, jsonb),
  public.ig_stale(int) to service_role;
grant execute on function public.public_ig_counts() to anon, authenticated;
grant execute on function public.admin_ig_lookups(), public.admin_ig_watch(text[]), public.admin_set_handle(uuid, text)
  to authenticated;
