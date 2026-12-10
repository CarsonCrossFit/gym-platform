-- =====================================================================
-- 0019  Phase 9 part 5: product page, terms and privacy, a gym's data (export + delete)
--   platform_settings     product name and the company named in the terms / privacy pages
--   platform_public       now also returns those, for the public pages
--   gym_accounts          delete_requested_at / exported_at
--   gym_export_tables     which tables hold a gym's data (service role only)
--   gym_export_table      one table's rows for one gym, as one JSON value (service role only)
--   platform_delete_gym   removes a cancelled gym and everything in it (service role only;
--                         never the gym that runs on the platform's own Stripe, never a comped gym)
-- Re-runnable.
-- =====================================================================

alter table public.platform_settings
  add column if not exists product_name   text check (length(product_name) <= 40),
  add column if not exists legal_name     text check (length(legal_name) <= 120),
  add column if not exists legal_state    text not null default 'California' check (length(legal_state) <= 40),
  add column if not exists legal_reviewed boolean not null default false,
  add column if not exists legal_updated  date not null default current_date;

create or replace function public.platform_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('signups_open', s.signups_open, 'trial_days', s.trial_days, 'trial_needs_card', s.trial_needs_card,
    'banner', case when s.banner is not null and (s.banner_until is null or s.banner_until > now()) then s.banner end,
    'support_email', s.support_email,
    'product_name', s.product_name, 'legal_name', s.legal_name, 'legal_state', s.legal_state,
    'legal_reviewed', s.legal_reviewed, 'legal_updated', s.legal_updated)
  from public.platform_settings s where s.id
$$;
grant execute on function public.platform_public() to anon, authenticated;

alter table public.gym_accounts
  add column if not exists delete_requested_at timestamptz,
  add column if not exists exported_at         timestamptz;

-- ---------- export ----------
-- Tables that hold a gym's data. Left out: saved credentials and sign-in links to other services,
-- raw Stripe event payloads, browser push keys and the platform's own log.
create or replace function public.gym_export_tables() returns setof text
language sql stable security definer set search_path = public as $$
  select c.table_name::text
  from information_schema.columns c
  join pg_tables t on t.schemaname = 'public' and t.tablename = c.table_name
  where c.table_schema = 'public' and c.column_name = 'gym_id'
    and c.table_name not in ('gym_secrets', 'xero_connections', 'stripe_events', 'stripe_connect_states', 'push_subscriptions', 'platform_audit')
  order by 1
$$;
revoke all on function public.gym_export_tables() from public, anon, authenticated;
grant execute on function public.gym_export_tables() to service_role;

create or replace function public.gym_export_table(p_gym uuid, p_table text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if p_table = 'gyms' then
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) into out from public.gyms g where g.id = p_gym;
    return out;
  end if;
  if not exists (select 1 from public.gym_export_tables() x where x = p_table) then
    raise exception 'Not an export table: %', p_table;
  end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t where t.gym_id = $1', p_table) into out using p_gym;
  return out;
end $$;
revoke all on function public.gym_export_table(uuid, text) from public, anon, authenticated;
grant execute on function public.gym_export_table(uuid, text) to service_role;

-- ---------- delete ----------
create or replace function public.platform_delete_gym(p_gym uuid, p_actor uuid, p_actor_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.gym_accounts; g public.gyms; n_people int; n_users uuid[];
begin
  select * into g from public.gyms where id = p_gym;
  if g.id is null then raise exception 'No such gym.'; end if;
  select * into a from public.gym_accounts where gym_id = p_gym;
  if coalesce(a.uses_platform_stripe, false) then
    raise exception 'This gym runs on the platform''s own Stripe account and can''t be deleted here.';
  end if;
  -- a paying or comped gym can't be removed; a trial or paused gym only once nothing bills in Stripe
  if a.status is not null and not (a.status = 'cancelled' or (a.status in ('trial', 'read_only') and a.stripe_subscription_id is null)) then
    raise exception 'Only a cancelled gym (or a trial with no card) can be deleted. Cancel its plan first.';
  end if;
  -- members' cards bill in the gym's own Stripe account: those must be stopped there first, or they'd keep charging
  select count(*) into n_people from public.memberships
   where gym_id = p_gym and billing = 'stripe' and status in ('active', 'past_due', 'frozen', 'pending');
  if n_people > 0 then
    raise exception '% membership(s) still bill members'' cards through this gym''s Stripe. The gym has to cancel them first.', n_people;
  end if;
  select count(*) into n_people from public.people where gym_id = p_gym;
  select array_agg(distinct user_id) into n_users from public.gym_users where gym_id = p_gym;
  -- these don't follow the gym on their own
  delete from public.waiver_signatures where gym_id = p_gym;   -- points at waiver_templates with "restrict"
  delete from public.gyms where id = p_gym;                    -- everything else goes with the gym
  delete from public.audit_log where gym_id = p_gym;           -- no link to gyms, and the delete above writes to it
  insert into public.platform_audit (actor, actor_email, gym_id, action, detail)
    values (p_actor, p_actor_email, null, 'gym_deleted', jsonb_build_object('gym_id', p_gym, 'name', g.name, 'slug', g.slug, 'people', n_people));
  -- sign-ins that no longer belong to any gym (the app removes them from Auth)
  return jsonb_build_object('people', n_people, 'orphan_users',
    coalesce((select jsonb_agg(u) from unnest(coalesce(n_users, '{}'::uuid[])) u
              where not exists (select 1 from public.gym_users x where x.user_id = u)
                and not exists (select 1 from public.platform_admins p where p.user_id = u)), '[]'::jsonb));
end $$;
revoke all on function public.platform_delete_gym(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.platform_delete_gym(uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';
