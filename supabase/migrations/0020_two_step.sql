-- 0020: Two-step sign-in (an authenticator-app code after the password).
-- Safe to run more than once.
--
-- Anyone who has turned two-step sign-in on must finish it before the database
-- treats them as staff or as a platform admin. A stolen password alone (a sign-in
-- that skipped the code) can read nothing that needs a staff role.
-- People who have not turned it on are not affected.

-- true when this sign-in is good enough: the code was entered (aal2), or the person has no verified authenticator
create or replace function app.aal_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select app.uid() is null
      or coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = app.uid() and f.status = 'verified')
$$;

-- role_in runs for every row a policy checks, so the two-step test is written inline (calling app.aal_ok() here was 4x slower)
create or replace function app.role_in(gym uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select gu.role from public.gym_users gu where gu.gym_id = gym and gu.user_id = app.uid()),
    case when app.support_view(gym) then 'owner' end)
  where coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'aal', 'aal1') = 'aal2'
     or not exists (select 1 from auth.mfa_factors f where f.user_id = app.uid() and f.status = 'verified')
$$;

create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select app.aal_ok() and exists (select 1 from public.platform_admins where user_id = app.uid())
$$;

create or replace function app.support_view(gym uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.uid() is not null
     and app.aal_ok()
     and exists (select 1 from public.platform_admins pa where pa.user_id = app.uid())
     and exists (select 1 from public.support_grants s where s.gym_id = gym and s.revoked_at is null and s.expires_at > now())
     and not exists (select 1 from public.gym_users gu where gu.gym_id = gym and gu.user_id = app.uid())
$$;

-- Who in this gym has two-step sign-in on (owners and managers see it on the staff pages).
create or replace function public.gym_two_step(p_gym uuid) returns table (user_id uuid, factors int)
language sql stable security definer set search_path = public as $$
  select gu.user_id, (select count(*)::int from auth.mfa_factors f where f.user_id = gu.user_id and f.status = 'verified')
  from public.gym_users gu
  where gu.gym_id = p_gym and gu.user_id is not null and gu.role <> 'member'
    and (app.is_admin(p_gym) or app.is_platform_admin())
$$;
revoke all on function public.gym_two_step(uuid) from public, anon;
grant execute on function public.gym_two_step(uuid) to authenticated;
