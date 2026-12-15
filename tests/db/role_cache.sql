-- 0031 role cache: the per-request "my role in each gym" answer matches the rules every time the
-- signed-in person, their sign-in level, their gyms or a support grant changes, even mid-transaction.
-- Runs inside a transaction that is rolled back.  Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/role_cache.sql
begin;
set local client_min_messages = warning;

create function pg_temp.as_user(u uuid, aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', aal)::text, true)
$$;

do $$
declare
  ga uuid; gb uuid; ownerA uuid := gen_random_uuid(); ownerB uuid := gen_random_uuid(); x uuid := gen_random_uuid(); padm uuid := gen_random_uuid(); n int;
begin
  ga := app.create_gym('rc-a-' || left(replace(gen_random_uuid()::text,'-',''), 8), 'RC A', ownerA, 'rca@test.local', 'Ann', 'A');
  gb := app.create_gym('rc-b-' || left(replace(gen_random_uuid()::text,'-',''), 8), 'RC B', ownerB, 'rcb@test.local', 'Bo', 'B');
  insert into public.platform_admins (user_id, email) values (padm, 'rc-platform@test.local');

  -- 1. switching who is signed in within one transaction
  perform pg_temp.as_user(ownerA);
  assert app.role_in(ga) = 'owner' and app.role_in(gb) is null, '1a owner A';
  perform pg_temp.as_user(ownerB);
  assert app.role_in(gb) = 'owner' and app.role_in(ga) is null, '1b owner B after switching';
  perform set_config('request.jwt.claims', '', true);
  assert app.role_in(ga) is null and app.role_in(gb) is null, '1c nobody signed in';

  -- 2. gym_users changes mid-transaction are seen at once
  perform pg_temp.as_user(x);
  assert app.role_in(gb) is null, '2a stranger';
  insert into public.gym_users (gym_id, user_id, role) values (gb, x, 'coach');
  assert app.role_in(gb) = 'coach' and app.is_staff(gb), '2b added as coach';
  update public.gym_users set role = 'manager' where gym_id = gb and user_id = x;
  assert app.role_in(gb) = 'manager' and app.is_admin(gb), '2c promoted';
  delete from public.gym_users where gym_id = gb and user_id = x;
  assert app.role_in(gb) is null and not app.is_staff(gb), '2d removed';

  -- 3. RLS follows the cache: owner A sees A's people, none of B's
  perform pg_temp.as_user(ownerA);
  set local role authenticated;
  select count(*) into n from public.people where gym_id = gb;
  assert n = 0, '3a owner A read gym B people';
  select count(*) into n from public.people where gym_id = ga;
  assert n >= 1, '3b owner A sees own people';
  reset role;

  -- 4. two-step: a verified authenticator needs the code (aal2)
  insert into auth.users (id, email, aud, role, created_at, updated_at) values (ownerA, 'rca-' || left(ownerA::text, 8) || '@test.local', 'authenticated', 'authenticated', now(), now());
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
    values (gen_random_uuid(), ownerA, 'phone', 'totp', 'verified', now(), now());
  -- (turning two-step on happens in its own request, so the next request starts with no cache)
  perform set_config('app.role_key', '', true);
  perform pg_temp.as_user(ownerA, 'aal1');
  assert app.role_in(ga) is null, '4a two-step on, code skipped: no role';
  perform pg_temp.as_user(ownerA, 'aal2');
  assert app.role_in(ga) = 'owner', '4b code entered: owner';

  -- 5. support visits: only with an open grant, never for a gym you belong to
  perform pg_temp.as_user(padm);
  assert app.role_in(gb) is null, '5a platform admin without a grant';
  insert into public.support_grants (gym_id, granted_by, expires_at) values (gb, ownerB, now() + interval '1 hour');
  assert app.role_in(gb) = 'owner' and app.support_view(gb), '5b grant opens a look-only visit';
  -- (the owner and the platform change things in their own sign-ins; the visitor's next check sees it)
  perform pg_temp.as_user(ownerB, 'aal2');
  update public.support_grants set revoked_at = now() where gym_id = gb;
  perform pg_temp.as_user(padm);
  assert app.role_in(gb) is null, '5c revoked grant closes it';
  perform pg_temp.as_user(ownerB, 'aal2');
  insert into public.support_grants (gym_id, granted_by, expires_at) values (gb, ownerB, now() + interval '1 hour');
  perform set_config('request.jwt.claims', '{}', true);
  delete from public.platform_admins where user_id = padm;
  perform pg_temp.as_user(padm);
  assert app.role_in(gb) is null, '5d no longer a platform admin';
  raise notice 'role cache: all checks passed';
end $$;
rollback;
