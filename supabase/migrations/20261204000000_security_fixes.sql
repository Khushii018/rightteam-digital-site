-- Security fixes after the 2026-12-04 review. Run in Supabase -> SQL Editor. Safe to run twice.
--
--   1. Unused uploads are cleaned up. Anyone may upload a photo into creator-uploads/pending/
--      before submitting the join form, so uploads that never became part of a registration
--      (abandoned forms, abuse) used to stay forever. stale_pending_uploads() lists the ones
--      older than 24 hours that no creator uses; the Edge Function "cleanup-uploads" deletes
--      them through the Storage API (Supabase doesn't allow deleting storage rows in SQL).
--
--   2. Reviewers must use two-factor sign-in. is_admin() is now true only for a session that
--      passed an authenticator-app code (Supabase Auth "aal2"). Every admin_* function, the
--      storage policies for the private uploads and the published photos, and the Instagram
--      refresh all go through is_admin(), so all of them now need the second factor.
--      admin.html asks for the code (and sets it up the first time) before anything loads.
--      admin_mfa_needed() lets admin.html tell "on the team, but no code yet" apart from
--      "not on the team".

-- ---------------------------------------------------------------- 1. stale uploads
create or replace function public.stale_pending_uploads(p_limit int default 500)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s.name), '{}') from (
    select o.name from storage.objects o
    where o.bucket_id = 'creator-uploads'
      and o.name like 'pending/%'
      and o.created_at < now() - interval '24 hours'
      and not exists (select 1 from public.creators c where c.photo_path = o.name)
      and not exists (select 1 from public.creator_private p
                      where o.name = any (p.insights_paths) or o.name = any (p.yt_insights_paths))
    order by o.created_at
    limit least(greatest(p_limit, 1), 1000)
  ) s
$$;
revoke all on function public.stale_pending_uploads(int) from public, anon, authenticated;
grant execute on function public.stale_pending_uploads(int) to service_role;

-- ---------------------------------------------------------------- 2. two-factor for reviewers
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.admins where user_id = auth.uid())
$$;

-- true = this login is a reviewer but the session hasn't passed the authenticator code yet
create or replace function public.admin_mfa_needed()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and coalesce(auth.jwt() ->> 'aal', '') <> 'aal2'
     and exists (select 1 from public.admins where user_id = auth.uid())
$$;

revoke all on function public.is_admin(), public.admin_mfa_needed() from public, anon, authenticated;
grant execute on function public.is_admin(), public.admin_mfa_needed() to authenticated;

-- ---------------------------------------------------------------- check
select
  (select count(*) from public.admins) as reviewers,
  to_regprocedure('public.stale_pending_uploads(int)') is not null as cleanup_ready,
  to_regprocedure('public.admin_mfa_needed()') is not null as two_factor_ready;
