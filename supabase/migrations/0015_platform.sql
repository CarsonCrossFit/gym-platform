-- =====================================================================
-- Phase 9, part 1: the platform layer for selling the app to other gyms.
--   platform_admins        who runs the product (Preston); seeded with the owner of the first gym
--   platform_settings      one row: sign-ups open?, trial length, banner, platform fee
--   platform_plans         software tiers (limits + features), editable in the owner console
--   gym_accounts           each gym's software plan, status (trial / active / past_due / read_only / cancelled / comped)
--   support_grants         a gym owner lets the platform team look at their gym, read-only, for a while
--   platform_audit         every platform action and support visit
--   app.role_in            platform admins with a live support grant read a gym as its owner ...
--   zz_support_ro triggers ... but can never write to it
--   app.create_gym         takes time zone / city / state, opens the software account (first gym = comped)
--   gym_setup_progress     the "Getting started" checklist
--   platform_gyms / platform_metrics / gym_plan_usage   console + limit prompts
-- Re-runnable.
-- =====================================================================

-- ---------- who runs the platform ----------
create table if not exists public.platform_admins (
  user_id  uuid primary key,
  email    text,
  added_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
grant all on public.platform_admins to service_role;

create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = app.uid())
$$;
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$ select app.is_platform_admin() $$;
grant execute on function public.is_platform_admin() to authenticated;

-- the owner of the first gym runs the platform
insert into public.platform_admins (user_id, email)
select gu.user_id, gu.email from public.gym_users gu join public.gyms g on g.id = gu.gym_id
where gu.role = 'owner' and gu.user_id is not null
order by g.created_at, gu.created_at limit 1
on conflict do nothing;

-- the platform team can see every gym's name (console, activity log); everything inside a gym stays private
drop policy if exists gyms_platform_read on public.gyms;
create policy gyms_platform_read on public.gyms for select using (app.is_platform_admin());

-- ---------- platform settings (one row) ----------
create table if not exists public.platform_settings (
  id               boolean primary key default true check (id),
  signups_open     boolean not null default false,       -- the public "Start your free trial" form
  trial_days       int not null default 14 check (trial_days between 0 and 90),
  trial_needs_card boolean not null default false,
  default_plan     text not null default 'growth',
  platform_fee_bps int not null default 0 check (platform_fee_bps between 0 and 1000),   -- 100 = 1% of member payments
  banner           text check (length(banner) <= 280),
  banner_until     timestamptz,
  support_email    text,
  updated_at       timestamptz not null default now()
);
insert into public.platform_settings (id) values (true) on conflict do nothing;
alter table public.platform_settings enable row level security;
grant all on public.platform_settings to service_role;

-- what anyone may know about the platform (sign-up page, banner)
create or replace function public.platform_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('signups_open', s.signups_open, 'trial_days', s.trial_days, 'trial_needs_card', s.trial_needs_card,
    'banner', case when s.banner is not null and (s.banner_until is null or s.banner_until > now()) then s.banner end,
    'support_email', s.support_email)
  from public.platform_settings s where s.id
$$;
grant execute on function public.platform_public() to anon, authenticated;

-- ---------- software plans ----------
create table if not exists public.platform_plans (
  key               text primary key check (key ~ '^[a-z0-9_]{2,30}$'),
  name              text not null check (length(trim(name)) between 1 and 40),
  tagline           text not null default '',
  price_month_cents int not null default 0 check (price_month_cents >= 0),
  price_year_cents  int not null default 0 check (price_year_cents >= 0),
  member_limit      int check (member_limit > 0),          -- null = unlimited
  staff_limit       int check (staff_limit > 0),           -- null = unlimited
  location_limit    int not null default 1 check (location_limit > 0),
  sms_included      int not null default 0 check (sms_included >= 0),
  features          text[] not null default '{}',
  is_public         boolean not null default true,
  sort              int not null default 0,
  stripe_price_month text,
  stripe_price_year  text,
  updated_at        timestamptz not null default now()
);
alter table public.platform_plans enable row level security;
drop policy if exists pp_read on public.platform_plans;
create policy pp_read on public.platform_plans for select using (is_public or app.is_platform_admin());
grant select on public.platform_plans to anon, authenticated;
grant all on public.platform_plans to service_role;

-- Placeholder prices (editable in the owner console). Gym software usually runs $99 to $250 a month.
insert into public.platform_plans (key, name, tagline, price_month_cents, price_year_cents, member_limit, staff_limit, location_limit, sms_included, features, sort) values
  ('starter', 'Starter', 'For new and small gyms', 9900, 99000, 75, 5, 1, 500,
     array['workouts','community'], 1),
  ('growth', 'Growth', 'Everything most gyms need', 17900, 179000, 200, 15, 1, 2000,
     array['workouts','community','automations','marketing','store','youth','payroll','reports_plus'], 2),
  ('pro', 'Pro', 'Bigger gyms and more than one location', 24900, 249000, null, null, 3, 5000,
     array['workouts','community','automations','marketing','store','youth','payroll','reports_plus','xero','custom_domain','api'], 3)
on conflict (key) do nothing;

-- ---------- each gym's software account ----------
create table if not exists public.gym_accounts (
  gym_id                 uuid primary key references public.gyms(id) on delete cascade,
  plan_key               text not null references public.platform_plans(key),
  status                 text not null default 'trial' check (status in ('trial','active','past_due','read_only','cancelled','comped')),
  billing_interval       text not null default 'month' check (billing_interval in ('month','year')),
  trial_ends_at          timestamptz,
  flags                  jsonb not null default '{}'::jsonb,    -- per-gym feature switches that override the plan: {"xero": true}
  stripe_customer_id     text,
  stripe_subscription_id text,
  current_period_end     timestamptz,
  past_due_since         timestamptz,
  cancelled_at           timestamptz,
  signup_source          text,
  note                   text check (length(note) <= 2000),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
alter table public.gym_accounts enable row level security;
drop policy if exists ga_read on public.gym_accounts;
create policy ga_read on public.gym_accounts for select using (app.is_admin(gym_id) or app.is_platform_admin());
grant select on public.gym_accounts to authenticated;          -- changes only through the platform (service role)
grant all on public.gym_accounts to service_role;
drop trigger if exists ga_touch on public.gym_accounts;
create trigger ga_touch before update on public.gym_accounts for each row execute function app.touch();

-- existing gyms: the first one is the platform owner's own gym (free, every feature); any others start a trial
insert into public.gym_accounts (gym_id, plan_key, status, trial_ends_at, signup_source)
select g.id,
       case when g.id = (select id from public.gyms order by created_at limit 1) then 'pro' else 'growth' end,
       case when g.id = (select id from public.gyms order by created_at limit 1) then 'comped' else 'trial' end,
       case when g.id = (select id from public.gyms order by created_at limit 1) then null else now() + interval '14 days' end,
       'existing'
from public.gyms g
on conflict (gym_id) do nothing;

-- ---------- support access (owner's permission) and the audit log ----------
create table if not exists public.support_grants (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  granted_by uuid,
  reason     text check (length(reason) <= 280),
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at > granted_at)
);
create index if not exists support_grants_gym on public.support_grants (gym_id, expires_at desc);
alter table public.support_grants enable row level security;
drop policy if exists sg_owner_read on public.support_grants;
create policy sg_owner_read on public.support_grants for select using (app.role_in(gym_id) = 'owner' or app.is_platform_admin());
grant select on public.support_grants to authenticated;
grant all on public.support_grants to service_role;

create table if not exists public.platform_audit (
  id          uuid primary key default gen_random_uuid(),
  at          timestamptz not null default now(),
  actor       uuid,
  actor_email text,
  gym_id      uuid references public.gyms(id) on delete set null,
  action      text not null,
  detail      jsonb not null default '{}'::jsonb
);
create index if not exists platform_audit_at on public.platform_audit (at desc);
create index if not exists platform_audit_gym on public.platform_audit (gym_id, at desc);
alter table public.platform_audit enable row level security;
drop policy if exists pa_read on public.platform_audit;
-- the platform sees everything; a gym owner sees what was done to their own gym
create policy pa_read on public.platform_audit for select using (app.is_platform_admin() or (gym_id is not null and app.role_in(gym_id) = 'owner'));
grant select on public.platform_audit to authenticated;
grant all on public.platform_audit to service_role;

-- A platform admin with a live grant, who isn't a member of that gym, may look at it.
create or replace function app.support_view(gym uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.uid() is not null
     and exists (select 1 from public.platform_admins pa where pa.user_id = app.uid())
     and exists (select 1 from public.support_grants s where s.gym_id = gym and s.revoked_at is null and s.expires_at > now())
     and not exists (select 1 from public.gym_users gu where gu.gym_id = gym and gu.user_id = app.uid())
$$;

-- Reads: a support visitor sees the gym the way its owner does ...
create or replace function app.role_in(gym uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.gym_users where gym_id = gym and user_id = app.uid()),
                  case when app.support_view(gym) then 'owner' end)
$$;

-- ... writes: never. Every table that belongs to a gym refuses changes from a support visitor.
create or replace function app.block_support_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  if app.uid() is null then return coalesce(new, old); end if;           -- server jobs, webhooks
  if tg_op = 'DELETE' then g := old.gym_id; else g := new.gym_id; end if;
  if g is not null and app.support_view(g) then
    raise exception 'Support mode is read-only' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'gym_id' and not a.attisdropped)
      and c.relname not in ('platform_audit')
  loop
    execute format('drop trigger if exists zz_support_ro on public.%I', t);
    execute format('create trigger zz_support_ro before insert or update or delete on public.%I for each row execute function app.block_support_write()', t);
  end loop;
end $$;

-- ---------- new gyms ----------
drop function if exists public.create_gym(text, text, uuid, text, text, text);
drop function if exists app.create_gym(text, text, uuid, text, text, text);
create or replace function app.create_gym(p_slug text, p_name text, p_owner uuid, p_owner_email text, p_first text, p_last text,
                                          p_timezone text default 'America/Los_Angeles', p_city text default null, p_state text default null,
                                          p_plan text default null, p_source text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare g uuid; pid uuid; first_gym boolean; s public.platform_settings; tz text;
begin
  select not exists (select 1 from public.gyms) into first_gym;
  select * into s from public.platform_settings where id;
  tz := coalesce(nullif(trim(p_timezone), ''), 'America/Los_Angeles');
  if not exists (select 1 from pg_timezone_names where name = tz) then raise exception 'Unknown time zone %', tz; end if;
  insert into public.gyms (slug, name) values (p_slug, p_name) returning id into g;
  insert into public.gym_settings (gym_id, brand, contact, hours, rules, programs) values (
    g,
    jsonb_build_object('name', p_name, 'short_name', left(p_name, 24), 'accent_color', '#E4572E', 'tagline', 'Stronger together'),
    jsonb_strip_nulls(jsonb_build_object('timezone', tz, 'city', nullif(trim(p_city), ''), 'state', nullif(trim(p_state), ''), 'email', p_owner_email)),
    app.default_hours(), app.default_rules(), app.default_programs());
  insert into public.waiver_templates (gym_id, version, title, body, is_current) values (g, 1,
    'Liability waiver and release',
    'I understand that fitness training, including CrossFit, weightlifting, running, gymnastics and conditioning, involves risk of injury. I confirm that I am in good health and have no condition that would prevent me from exercising safely, or that I have my doctor''s approval to train.' || E'\n\n' ||
    'In exchange for being allowed to train at ' || p_name || ', I voluntarily accept these risks and release the gym, its owners, coaches and staff from liability for injury, illness or loss of property arising from my participation, except where caused by gross negligence or willful misconduct.' || E'\n\n' ||
    'I agree to follow coaches'' instructions, use equipment safely and tell a coach about any injury or health change. I consent to emergency medical treatment if needed. I allow photos and video of me taken at the gym to be used for the gym''s social media unless I tell the gym otherwise in writing.' || E'\n\n' ||
    '(Placeholder wording. Have your attorney review before going live.)',
    true);
  insert into public.people (gym_id, first_name, last_name, email, status, user_id, household_role, tags)
  values (g, coalesce(nullif(p_first,''),'Owner'), coalesce(p_last,''), p_owner_email, 'active', p_owner, 'adult', array['staff'])
  returning id into pid;
  insert into public.gym_users (gym_id, user_id, role, person_id, email) values (g, p_owner, 'owner', pid, p_owner_email);
  -- the very first gym on a new install belongs to whoever runs the platform: free, every feature
  insert into public.gym_accounts (gym_id, plan_key, status, trial_ends_at, signup_source)
  values (g,
          case when first_gym then 'pro' else coalesce((select key from public.platform_plans where key = p_plan), s.default_plan, 'growth') end,
          case when first_gym then 'comped' else 'trial' end,
          case when first_gym then null else now() + make_interval(days => coalesce(s.trial_days, 14)) end,
          coalesce(p_source, case when first_gym then 'install' else 'signup' end));
  if first_gym then insert into public.platform_admins (user_id, email) values (p_owner, p_owner_email) on conflict do nothing; end if;
  return g;
end $$;
create or replace function public.create_gym(p_slug text, p_name text, p_owner uuid, p_owner_email text, p_first text, p_last text,
                                             p_timezone text default 'America/Los_Angeles', p_city text default null, p_state text default null,
                                             p_plan text default null, p_source text default null)
returns uuid language sql security definer set search_path = public as $$
  select app.create_gym(p_slug, p_name, p_owner, p_owner_email, p_first, p_last, p_timezone, p_city, p_state, p_plan, p_source)
$$;
revoke execute on function public.create_gym(text, text, uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function app.create_gym(text, text, uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_gym(text, text, uuid, text, text, text, text, text, text, text, text) to service_role;
grant execute on function app.create_gym(text, text, uuid, text, text, text, text, text, text, text, text) to service_role;

-- ---------- what the gym is using vs its plan ----------
create or replace function app.active_members(p_gym uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.people p
  where p.gym_id = p_gym and p.archived_at is null and not p.is_sample and p.status in ('active','trial','past_due','frozen')
    and not ('staff' = any(coalesce(p.tags, '{}')))
$$;

create or replace function public.gym_plan_usage(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a public.gym_accounts; pl public.platform_plans; out jsonb;
begin
  if not (app.is_admin(p_gym) or app.is_platform_admin()) then raise exception 'Not allowed'; end if;
  select * into a from public.gym_accounts where gym_id = p_gym;
  select * into pl from public.platform_plans where key = a.plan_key;
  out := jsonb_build_object(
    'plan', a.plan_key, 'plan_name', pl.name, 'status', a.status, 'trial_ends_at', a.trial_ends_at,
    'active_members', app.active_members(p_gym), 'member_limit', case when a.status = 'comped' then null else pl.member_limit end,
    'staff', (select count(*) from public.gym_users gu where gu.gym_id = p_gym and gu.role in ('owner','manager','front_desk','coach')),
    'staff_limit', case when a.status = 'comped' then null else pl.staff_limit end,
    'features', to_jsonb(pl.features), 'flags', a.flags);
  return out;
end $$;
grant execute on function public.gym_plan_usage(uuid) to authenticated;

-- ---------- "Getting started" checklist for a new gym ----------
create or replace function public.gym_setup_progress(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare st public.gym_settings; items jsonb;
begin
  if not (app.is_staff(p_gym) or app.is_platform_admin()) then raise exception 'Not allowed'; end if;
  select * into st from public.gym_settings where gym_id = p_gym;
  items := jsonb_build_array(
    jsonb_build_object('key', 'brand', 'label', 'Add your logo and colors', 'href', '/admin/settings',
      'done', coalesce(st.brand ->> 'logo_url', '') <> '' or coalesce(st.brand ->> 'accent_color', '#E4572E') <> '#E4572E'),
    jsonb_build_object('key', 'schedule', 'label', 'Set up your class schedule', 'href', '/admin/schedule',
      'done', exists (select 1 from public.class_templates t where t.gym_id = p_gym and t.is_active and not t.is_sample)),
    jsonb_build_object('key', 'plans', 'label', 'Add your membership plans', 'href', '/admin/billing/plans',
      'done', exists (select 1 from public.plans x where x.gym_id = p_gym and not x.is_sample)),
    jsonb_build_object('key', 'waiver', 'label', 'Review your waiver', 'href', '/admin/settings/waivers',
      'done', exists (select 1 from public.waiver_templates w where w.gym_id = p_gym and w.version > 1)
              or exists (select 1 from public.waiver_templates w where w.gym_id = p_gym and w.body not like '%Placeholder wording%')),
    jsonb_build_object('key', 'staff', 'label', 'Invite your coaches', 'href', '/admin/staff',
      'done', (select count(*) from public.gym_users gu where gu.gym_id = p_gym and gu.role <> 'member') > 1),
    jsonb_build_object('key', 'members', 'label', 'Add or import your members', 'href', '/admin/settings/import',
      'done', app.active_members(p_gym) > 0),
    jsonb_build_object('key', 'stripe', 'label', 'Connect Stripe to take payments', 'href', '/admin/settings/connections',
      'done', coalesce(st.rules ->> 'stripe_account_id', '') <> '' or exists (select 1 from public.gym_accounts a where a.gym_id = p_gym and a.status = 'comped'))
  );
  return items;
end $$;
grant execute on function public.gym_setup_progress(uuid) to authenticated;

-- ---------- owner console ----------
create or replace function public.platform_gyms() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare out jsonb;
begin
  if not app.is_platform_admin() then raise exception 'Not allowed'; end if;
  select coalesce(jsonb_agg(r order by r.created_at desc), '[]'::jsonb) into out from (
    select g.id, g.name, g.slug, g.created_at, a.plan_key, pl.name as plan_name, a.status, a.billing_interval, a.trial_ends_at, a.flags, a.note,
      a.past_due_since, a.cancelled_at, a.signup_source,
      app.active_members(g.id) as active_members, pl.member_limit,
      case when a.status in ('active','past_due') then case a.billing_interval when 'year' then round(pl.price_year_cents / 12.0) else pl.price_month_cents end else 0 end as mrr_cents,
      (select max(u.last_sign_in_at) from public.gym_users gu join auth.users u on u.id = gu.user_id where gu.gym_id = g.id and gu.role <> 'member') as last_staff_login,
      (select count(*) from public.check_ins c where c.gym_id = g.id and c.checked_in_at > now() - interval '14 days') as checkins_14,
      (select count(*) from public.check_ins c where c.gym_id = g.id and c.checked_in_at > now() - interval '28 days' and c.checked_in_at <= now() - interval '14 days') as checkins_prev_14,
      (select o.email from public.gym_users o where o.gym_id = g.id and o.role = 'owner' order by o.created_at limit 1) as owner_email,
      exists (select 1 from public.support_grants s where s.gym_id = g.id and s.revoked_at is null and s.expires_at > now()) as support_open,
      (select count(*) filter (where (i ->> 'done')::boolean) from jsonb_array_elements(public.gym_setup_progress(g.id)) i) as setup_done,
      jsonb_array_length(public.gym_setup_progress(g.id)) as setup_total
    from public.gyms g
    join public.gym_accounts a on a.gym_id = g.id
    join public.platform_plans pl on pl.key = a.plan_key
  ) r;
  return out;
end $$;
grant execute on function public.platform_gyms() to authenticated;

create or replace function public.platform_metrics() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not app.is_platform_admin() then raise exception 'Not allowed'; end if;
  with acc as (
    select a.*, pl.price_month_cents, pl.price_year_cents from public.gym_accounts a join public.platform_plans pl on pl.key = a.plan_key
  )
  select jsonb_build_object(
    'mrr_cents', coalesce(sum(case when status in ('active','past_due') then case billing_interval when 'year' then round(price_year_cents / 12.0) else price_month_cents end end), 0),
    'gyms', count(*),
    'paying', count(*) filter (where status in ('active','past_due')),
    'trials', count(*) filter (where status = 'trial'),
    'trials_ending_7d', count(*) filter (where status = 'trial' and trial_ends_at < now() + interval '7 days'),
    'past_due', count(*) filter (where status in ('past_due','read_only')),
    'comped', count(*) filter (where status = 'comped'),
    'new_30d', count(*) filter (where created_at > now() - interval '30 days'),
    'cancelled_30d', count(*) filter (where status = 'cancelled' and cancelled_at > now() - interval '30 days'),
    'converted', count(*) filter (where status in ('active','past_due') and signup_source = 'signup'),
    'signed_up', count(*) filter (where signup_source = 'signup'))
  into out from acc;
  return out;
end $$;
grant execute on function public.platform_metrics() to authenticated;

-- ---------- which features a gym has (plan + per-gym switches; the platform owner's gym has everything) ----------
create or replace function public.gym_features(p_gym uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('plan', a.plan_key, 'plan_name', pl.name, 'status', a.status, 'trial_ends_at', a.trial_ends_at,
      'features', (select coalesce(jsonb_agg(distinct f order by f), '[]'::jsonb) from (
          select unnest(pl.features) as f
          union select key from jsonb_each_text(a.flags) where value = 'true'
          union select unnest(array['workouts','community','automations','marketing','store','youth','payroll','reports_plus','xero','custom_domain','api']) where a.status = 'comped'
        ) x where f not in (select key from jsonb_each_text(a.flags) where value = 'false')),
      'read_only', a.status in ('read_only','cancelled'))
  from public.gym_accounts a join public.platform_plans pl on pl.key = a.plan_key
  where a.gym_id = p_gym and (app.in_gym(p_gym) or app.is_platform_admin())
$$;
grant execute on function public.gym_features(uuid) to authenticated;

-- ---------- sign-up throttle (bots) ----------
create table if not exists public.signup_attempts (
  id      bigint generated always as identity primary key,
  ip_hash text not null,
  at      timestamptz not null default now(),
  ok      boolean not null default false
);
create index if not exists signup_attempts_ip on public.signup_attempts (ip_hash, at desc);
alter table public.signup_attempts enable row level security;
grant all on public.signup_attempts to service_role;

notify pgrst, 'reload schema';
