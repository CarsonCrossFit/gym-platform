-- 0031 Faster pages: the "what's my role in this gym" check behind every row-level rule is worked out
-- once per request instead of once per row. Same answers as before (two-step sign-in and support
-- visits included); a change to gym_users / support_grants / platform_admins in the same transaction
-- clears the cache. Safe to run more than once.

-- per-transaction cache of "my role in each gym"
create or replace function app.role_in(gym uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  claims text := current_setting('request.jwt.claims', true);
  k text;
  roles jsonb;
  j jsonb;
  me uuid;
begin
  if gym is null then return null; end if;
  k := md5(coalesce(claims, ''));
  if current_setting('app.role_key', true) is not distinct from k then
    return (current_setting('app.role_map', true)::jsonb) ->> gym::text;
  end if;
  j := case when coalesce(claims, '') = '' then '{}'::jsonb else claims::jsonb end;
  me := nullif(j ->> 'sub', '')::uuid;  -- same as app.uid()
  if me is null then
    roles := '{}'::jsonb;
  elsif coalesce(j ->> 'aal', 'aal1') <> 'aal2'
        and exists (select 1 from auth.mfa_factors f where f.user_id = me and f.status = 'verified') then
    roles := '{}'::jsonb;  -- two-step is on but this sign-in skipped the code
  else
    select coalesce(jsonb_object_agg(gu.gym_id::text, gu.role), '{}'::jsonb) into roles
      from public.gym_users gu where gu.user_id = me;
    -- platform support visits (look-only, granted by the gym's owner) act as owner
    if exists (select 1 from public.platform_admins pa where pa.user_id = me) then
      select roles || coalesce(jsonb_object_agg(s.gym_id::text, 'owner'), '{}'::jsonb) into roles
        from (select distinct s.gym_id from public.support_grants s
               where s.revoked_at is null and s.expires_at > now() and not (roles ? s.gym_id::text)) s;
    end if;
  end if;
  perform set_config('app.role_map', roles::text, true);
  perform set_config('app.role_key', k, true);
  return roles ->> gym::text;
end $$;

-- a change to who works where (or a support visit) mid-transaction must not use the cached roles
create or replace function app.forget_roles() returns trigger language plpgsql as $$
begin
  perform set_config('app.role_key', '', true);
  return null;
end $$;
drop trigger if exists gym_users_forget_roles on public.gym_users;
create trigger gym_users_forget_roles after insert or update or delete on public.gym_users for each statement execute function app.forget_roles();
drop trigger if exists support_grants_forget_roles on public.support_grants;
create trigger support_grants_forget_roles after insert or update or delete on public.support_grants for each statement execute function app.forget_roles();
drop trigger if exists platform_admins_forget_roles on public.platform_admins;
create trigger platform_admins_forget_roles after insert or update or delete on public.platform_admins for each statement execute function app.forget_roles();

notify pgrst, 'reload schema';
