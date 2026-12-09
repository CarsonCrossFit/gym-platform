-- =====================================================================
-- Phase 1: Foundation
-- Multi-gym (tenant) ready: every table has gym_id and every policy is
-- scoped by gym_id. Run once in Supabase > SQL Editor (or via CLI).
-- =====================================================================

create extension if not exists pgcrypto;

create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Gyms (tenants) and settings
-- ---------------------------------------------------------------------
create table public.gyms (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name        text not null,
  created_at  timestamptz not null default now()
);

create table public.gym_settings (
  gym_id      uuid primary key references public.gyms(id) on delete cascade,
  brand       jsonb not null default '{}'::jsonb,   -- name, short_name, logo_url, accent_color, tagline
  contact     jsonb not null default '{}'::jsonb,   -- website, address, city, state, postal_code, phone, email, timezone, lift_check_url, google_review_url
  hours       jsonb not null default '{}'::jsonb,   -- { mon: {open:"05:00", close:"20:00", closed:false}, ... }
  rules       jsonb not null default '{}'::jsonb,   -- booking/cancel/waitlist/freeze/dunning numbers (Master brief section 5)
  programs    jsonb not null default '[]'::jsonb,   -- [{ key, name, enabled, coming_soon }]
  updated_at  timestamptz not null default now()
);

-- Staff and member logins that belong to a gym
create table public.gym_users (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  user_id     uuid not null,                         -- auth.users.id
  role        text not null check (role in ('owner','manager','front_desk','coach','member')),
  person_id   uuid,                                  -- set after people exists (fk below)
  email       text,
  invited_at  timestamptz default now(),
  created_at  timestamptz not null default now(),
  unique (gym_id, user_id)
);
create index on public.gym_users (user_id);

-- ---------------------------------------------------------------------
-- People and households
-- ---------------------------------------------------------------------
create table public.households (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms(id) on delete cascade,
  name             text not null,
  payer_person_id  uuid,
  is_sample        boolean not null default false,
  created_at       timestamptz not null default now()
);
create index on public.households (gym_id);

create table public.people (
  id                   uuid primary key default gen_random_uuid(),
  gym_id               uuid not null references public.gyms(id) on delete cascade,
  household_id         uuid references public.households(id) on delete set null,
  household_role       text not null default 'adult' check (household_role in ('adult','child')),
  user_id              uuid,                          -- login, if this person has one
  first_name           text not null,
  last_name            text not null default '',
  preferred_name       text,
  email                text,
  phone                text,
  birthday             date,
  gender               text,
  photo_url            text,
  address_line1        text,
  city                 text,
  state                text,
  postal_code          text,
  emergency_name       text,
  emergency_phone      text,
  emergency_relation   text,
  email_opt_in         boolean not null default false,
  email_opt_in_at      timestamptz,
  email_opt_in_source  text,
  sms_opt_in           boolean not null default false,
  sms_opt_in_at        timestamptz,
  sms_opt_in_source    text,
  tags                 text[] not null default '{}',
  status               text not null default 'lead'
                         check (status in ('lead','trial','active','frozen','past_due','cancelled','former')),
  risk                 text not null default 'green' check (risk in ('green','yellow','red')),
  joined_on            date,
  last_visit_at        timestamptz,
  injury_note          text,
  source               text,
  kilo_id              text,
  is_sample            boolean not null default false,
  archived_at          timestamptz,
  merged_into          uuid references public.people(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index on public.people (gym_id, status);
create index on public.people (gym_id, lower(email));
create index on public.people (gym_id, phone);
create index on public.people (household_id);
create index on public.people (user_id);
create unique index people_gym_kilo_id on public.people (gym_id, kilo_id) where kilo_id is not null;

alter table public.households
  add constraint households_payer_fk foreign key (payer_person_id) references public.people(id) on delete set null;
alter table public.gym_users
  add constraint gym_users_person_fk foreign key (person_id) references public.people(id) on delete set null;

-- Notes, tasks, calls (Phase 4 adds texts/emails here too)
create table public.activities (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null references public.gyms(id) on delete cascade,
  person_id    uuid not null references public.people(id) on delete cascade,
  kind         text not null check (kind in ('note','task','call','text','email','system')),
  body         text not null,
  due_at       timestamptz,
  assigned_to  uuid,
  done_at      timestamptz,
  created_by   uuid,
  is_sample    boolean not null default false,
  created_at   timestamptz not null default now()
);
create index on public.activities (gym_id, person_id, created_at desc);

-- ---------------------------------------------------------------------
-- Waivers (versioned)
-- ---------------------------------------------------------------------
create table public.waiver_templates (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  version     int not null,
  title       text not null,
  body        text not null,
  is_current  boolean not null default false,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  unique (gym_id, version)
);
create unique index waiver_one_current on public.waiver_templates (gym_id) where is_current;

create table public.waiver_signatures (
  id                   uuid primary key default gen_random_uuid(),
  gym_id               uuid not null references public.gyms(id) on delete cascade,
  template_id          uuid not null references public.waiver_templates(id) on delete restrict,
  template_version     int not null,
  person_id            uuid not null references public.people(id) on delete cascade,  -- who is covered
  signed_by_person_id  uuid references public.people(id) on delete set null,          -- who signed
  signer_name          text not null,
  signer_relation      text not null default 'self' check (signer_relation in ('self','guardian','staff_witness')),
  signature_png        text not null,           -- data:image/png;base64,...
  signed_at            timestamptz not null default now(),
  ip                   text,
  user_agent           text,
  is_sample            boolean not null default false
);
create index on public.waiver_signatures (gym_id, person_id, signed_at desc);

-- ---------------------------------------------------------------------
-- Minimal plans / memberships / attendance / leads so Kilo history can be
-- imported now. Phase 2-4 extend these tables.
-- ---------------------------------------------------------------------
create table public.plans (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  name            text not null,
  kind            text not null default 'recurring'
                    check (kind in ('recurring','per_week','pack','drop_in','intro','trial','youth','addon')),
  price_cents     int not null default 0,
  interval        text default 'month' check (interval in ('week','month','year','once')),
  sessions_per_week int,
  pack_size       int,
  is_active       boolean not null default true,
  visible_online  boolean not null default false,
  is_sample       boolean not null default false,
  created_at      timestamptz not null default now(),
  unique (gym_id, name)
);

create table public.memberships (
  id                 uuid primary key default gen_random_uuid(),
  gym_id             uuid not null references public.gyms(id) on delete cascade,
  person_id          uuid not null references public.people(id) on delete cascade,
  plan_id            uuid references public.plans(id) on delete set null,
  status             text not null default 'active'
                       check (status in ('active','frozen','past_due','cancelled','expired','pending')),
  start_date         date,
  end_date           date,
  next_bill_date     date,
  classes_remaining  int,
  cancel_reason      text,
  kilo_id            text,
  is_sample          boolean not null default false,
  created_at         timestamptz not null default now()
);
create index on public.memberships (gym_id, person_id);
create unique index memberships_gym_kilo on public.memberships (gym_id, kilo_id) where kilo_id is not null;

create table public.check_ins (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  person_id      uuid not null references public.people(id) on delete cascade,
  checked_in_at  timestamptz not null default now(),
  method         text not null default 'front_desk' check (method in ('kiosk','coach','front_desk','qr','import')),
  class_name     text,
  dedupe_key     text,
  is_sample      boolean not null default false
);
create index on public.check_ins (gym_id, person_id, checked_in_at desc);
create unique index check_ins_dedupe on public.check_ins (gym_id, dedupe_key) where dedupe_key is not null;

create table public.leads (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  person_id       uuid not null references public.people(id) on delete cascade,
  source          text,
  interest        text,
  stage           text not null default 'new',
  owner_user_id   uuid,
  next_follow_up  date,
  lost_reason     text,
  utm             jsonb not null default '{}'::jsonb,
  referrer_person_id uuid references public.people(id) on delete set null,
  kilo_id         text,
  is_sample       boolean not null default false,
  created_at      timestamptz not null default now()
);
create index on public.leads (gym_id, stage);
create unique index leads_person on public.leads (person_id);

create table public.import_jobs (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  kind           text not null check (kind in ('members','memberships','attendance','leads')),
  file_name      text,
  row_count      int not null default 0,
  created_count  int not null default 0,
  updated_count  int not null default 0,
  skipped_count  int not null default 0,
  problems       jsonb not null default '[]'::jsonb,
  mapping        jsonb not null default '{}'::jsonb,
  created_by     uuid,
  created_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------
create table public.audit_log (
  id          bigserial primary key,
  gym_id      uuid,
  actor       uuid,
  table_name  text not null,
  record_id   text,
  action      text not null,
  before      jsonb,
  after       jsonb,
  at          timestamptz not null default now()
);
create index on public.audit_log (gym_id, at desc);

-- =====================================================================
-- Helper functions used by Row Level Security
-- =====================================================================
create or replace function app.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;

create or replace function app.role_in(gym uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.gym_users where gym_id = gym and user_id = app.uid()
$$;

create or replace function app.is_staff(gym uuid) returns boolean
language sql stable as $$ select coalesce(app.role_in(gym) in ('owner','manager','front_desk','coach'), false) $$;

create or replace function app.is_admin(gym uuid) returns boolean
language sql stable as $$ select coalesce(app.role_in(gym) in ('owner','manager'), false) $$;

create or replace function app.is_owner(gym uuid) returns boolean
language sql stable as $$ select coalesce(app.role_in(gym) = 'owner', false) $$;

create or replace function app.is_desk(gym uuid) returns boolean   -- owner, manager, front desk
language sql stable as $$ select coalesce(app.role_in(gym) in ('owner','manager','front_desk'), false) $$;

create or replace function app.in_gym(gym uuid) returns boolean
language sql stable as $$ select app.role_in(gym) is not null $$;

-- People the signed-in member may act for: themselves, plus everyone in
-- their household when they are an adult (parent / guardian).
create or replace function app.my_person_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  with me as (
    select p.id, p.household_id, p.household_role
    from public.people p where p.user_id = app.uid() and p.archived_at is null
  )
  select id from me
  union
  select p.id from public.people p join me on p.household_id = me.household_id
  where me.household_id is not null and me.household_role = 'adult' and p.archived_at is null
$$;

grant execute on all functions in schema app to anon, authenticated, service_role;

-- =====================================================================
-- Triggers: updated_at and audit
-- =====================================================================
create or replace function app.touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger people_touch before update on public.people for each row execute function app.touch();
create trigger settings_touch before update on public.gym_settings for each row execute function app.touch();

create or replace function app.audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  g uuid; rid text;
begin
  if coalesce(current_setting('app.skip_audit', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    g := (to_jsonb(old) ->> 'gym_id')::uuid; rid := to_jsonb(old) ->> 'id';
  else
    g := (to_jsonb(new) ->> 'gym_id')::uuid; rid := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'gym_id');
  end if;
  if tg_op = 'UPDATE' and to_jsonb(old) - 'updated_at' = to_jsonb(new) - 'updated_at' then
    return new;  -- nothing really changed
  end if;
  insert into public.audit_log (gym_id, actor, table_name, record_id, action, before, after)
  values (g, app.uid(), tg_table_name, rid, lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['people','households','gym_settings','gym_users','waiver_templates','plans','memberships'] loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function app.audit()', t, t);
  end loop;
end $$;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.gyms              enable row level security;
alter table public.gym_settings      enable row level security;
alter table public.gym_users         enable row level security;
alter table public.households        enable row level security;
alter table public.people            enable row level security;
alter table public.activities        enable row level security;
alter table public.waiver_templates  enable row level security;
alter table public.waiver_signatures enable row level security;
alter table public.plans             enable row level security;
alter table public.memberships       enable row level security;
alter table public.check_ins         enable row level security;
alter table public.leads             enable row level security;
alter table public.import_jobs       enable row level security;
alter table public.audit_log         enable row level security;

-- gyms
create policy gyms_read   on public.gyms for select using (app.in_gym(id));
create policy gyms_update on public.gyms for update using (app.is_owner(id)) with check (app.is_owner(id));

-- settings: everyone in the gym can read (branding); owner + manager edit
create policy settings_read  on public.gym_settings for select using (app.in_gym(gym_id));
create policy settings_write on public.gym_settings for update using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));

-- gym_users: staff see the team; members see only themselves.
create policy gu_read on public.gym_users for select
  using (app.is_staff(gym_id) or user_id = app.uid());
create policy gu_owner_all on public.gym_users for all
  using (app.is_owner(gym_id)) with check (app.is_owner(gym_id));
create policy gu_manager_insert on public.gym_users for insert
  with check (app.role_in(gym_id) = 'manager' and role <> 'owner');
create policy gu_manager_update on public.gym_users for update
  using (app.role_in(gym_id) = 'manager' and role <> 'owner')
  with check (app.role_in(gym_id) = 'manager' and role <> 'owner');

-- households
create policy hh_read on public.households for select
  using (app.is_staff(gym_id) or id in (select household_id from public.people where id in (select app.my_person_ids())));
create policy hh_write on public.households for insert with check (app.is_desk(gym_id));
create policy hh_update on public.households for update using (app.is_desk(gym_id)) with check (app.is_desk(gym_id));
create policy hh_delete on public.households for delete using (app.is_owner(gym_id));

-- people
create policy people_read on public.people for select
  using (app.is_staff(gym_id) or id in (select app.my_person_ids()));
create policy people_insert on public.people for insert with check (app.is_desk(gym_id));
create policy people_update on public.people for update using (app.is_desk(gym_id)) with check (app.is_desk(gym_id));
create policy people_delete on public.people for delete using (app.is_owner(gym_id));

-- activities: staff only (members never see staff notes)
create policy act_read   on public.activities for select using (app.is_staff(gym_id));
create policy act_insert on public.activities for insert with check (app.is_staff(gym_id) and created_by = app.uid());
create policy act_update on public.activities for update
  using (app.is_admin(gym_id) or created_by = app.uid() or assigned_to = app.uid())
  with check (app.is_staff(gym_id));
create policy act_delete on public.activities for delete using (app.is_admin(gym_id) or created_by = app.uid());

-- waiver templates: whole gym reads; owner/manager edit
create policy wt_read  on public.waiver_templates for select using (app.in_gym(gym_id));
create policy wt_write on public.waiver_templates for insert with check (app.is_admin(gym_id));
create policy wt_update on public.waiver_templates for update using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));

-- waiver signatures: staff read all; members read/sign for themselves and their kids
create policy ws_read on public.waiver_signatures for select
  using (app.is_staff(gym_id) or person_id in (select app.my_person_ids()));
create policy ws_insert on public.waiver_signatures for insert
  with check (app.is_staff(gym_id) or (app.in_gym(gym_id) and person_id in (select app.my_person_ids())));
create policy ws_delete on public.waiver_signatures for delete using (app.is_owner(gym_id));

-- plans: prices are money, so coaches can't read this table
create policy plans_read  on public.plans for select using (app.is_desk(gym_id) or (visible_online and app.in_gym(gym_id)));
create policy plans_write on public.plans for all using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));

-- memberships: desk staff + the member themself (coaches use status flags on people)
create policy ms_read on public.memberships for select
  using (app.is_desk(gym_id) or person_id in (select app.my_person_ids()));
create policy ms_write on public.memberships for all using (app.is_desk(gym_id)) with check (app.is_desk(gym_id));

-- check-ins
create policy ci_read on public.check_ins for select
  using (app.is_staff(gym_id) or person_id in (select app.my_person_ids()));
create policy ci_insert on public.check_ins for insert with check (app.is_staff(gym_id));
create policy ci_delete on public.check_ins for delete using (app.is_admin(gym_id));

-- leads (sales staff)
create policy leads_all on public.leads for all using (app.is_desk(gym_id)) with check (app.is_desk(gym_id));

-- imports
create policy imports_all on public.import_jobs for all using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));

-- audit log: Owner only, read only (rows are written by the trigger)
create policy audit_read on public.audit_log for select using (app.is_owner(gym_id));

-- =====================================================================
-- Views and RPCs
-- =====================================================================

-- Waiver status per person: current / outdated / missing
create or replace view public.people_waiver_status with (security_invoker = true) as
select p.id as person_id, p.gym_id,
  t.version as current_version,
  s.template_version as signed_version,
  s.signed_at,
  case
    when t.id is null then 'current'
    when s.template_version is null then 'missing'
    when s.template_version < t.version then 'outdated'
    else 'current'
  end as waiver_status
from public.people p
left join public.waiver_templates t on t.gym_id = p.gym_id and t.is_current
left join lateral (
  select template_version, signed_at from public.waiver_signatures ws
  where ws.person_id = p.id order by template_version desc, signed_at desc limit 1
) s on true;

-- Publish a new waiver version (keeps old versions + their signatures)
create or replace function public.publish_waiver(p_gym uuid, p_title text, p_body text)
returns public.waiver_templates
language plpgsql security definer set search_path = public as $$
declare v int; r public.waiver_templates;
begin
  if not app.is_admin(p_gym) then raise exception 'Only the owner or a manager can edit the waiver'; end if;
  select coalesce(max(version), 0) + 1 into v from public.waiver_templates where gym_id = p_gym;
  update public.waiver_templates set is_current = false where gym_id = p_gym and is_current;
  insert into public.waiver_templates (gym_id, version, title, body, is_current, created_by)
  values (p_gym, v, p_title, p_body, true, app.uid()) returning * into r;
  return r;
end $$;

-- Members update the safe parts of their own (or their kids') profile
create or replace function public.update_my_profile(p_person uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_person not in (select app.my_person_ids()) then raise exception 'Not allowed'; end if;
  update public.people set
    preferred_name     = coalesce(p_patch->>'preferred_name', preferred_name),
    phone              = coalesce(p_patch->>'phone', phone),
    address_line1      = coalesce(p_patch->>'address_line1', address_line1),
    city               = coalesce(p_patch->>'city', city),
    state              = coalesce(p_patch->>'state', state),
    postal_code        = coalesce(p_patch->>'postal_code', postal_code),
    emergency_name     = coalesce(p_patch->>'emergency_name', emergency_name),
    emergency_phone    = coalesce(p_patch->>'emergency_phone', emergency_phone),
    emergency_relation = coalesce(p_patch->>'emergency_relation', emergency_relation),
    email_opt_in       = coalesce((p_patch->>'email_opt_in')::boolean, email_opt_in),
    email_opt_in_at    = case when p_patch ? 'email_opt_in' then now() else email_opt_in_at end,
    email_opt_in_source= case when p_patch ? 'email_opt_in' then 'member_app' else email_opt_in_source end,
    sms_opt_in         = coalesce((p_patch->>'sms_opt_in')::boolean, sms_opt_in),
    sms_opt_in_at      = case when p_patch ? 'sms_opt_in' then now() else sms_opt_in_at end,
    sms_opt_in_source  = case when p_patch ? 'sms_opt_in' then 'member_app' else sms_opt_in_source end
  where id = p_person;
end $$;

-- Merge a duplicate person into another (moves history, archives the duplicate)
create or replace function public.merge_people(p_keep uuid, p_dupe uuid)
returns void language plpgsql security definer set search_path = public as $$
declare g uuid; k public.people; d public.people;
begin
  select * into k from public.people where id = p_keep;
  select * into d from public.people where id = p_dupe;
  if k.id is null or d.id is null or k.gym_id <> d.gym_id or k.id = d.id then raise exception 'Pick two different people'; end if;
  g := k.gym_id;
  if not app.is_admin(g) then raise exception 'Only the owner or a manager can merge'; end if;
  update public.activities        set person_id = p_keep where person_id = p_dupe;
  update public.waiver_signatures set person_id = p_keep where person_id = p_dupe;
  update public.waiver_signatures set signed_by_person_id = p_keep where signed_by_person_id = p_dupe;
  update public.memberships       set person_id = p_keep where person_id = p_dupe;
  update public.check_ins         set person_id = p_keep where person_id = p_dupe;
  delete from public.leads where person_id = p_dupe and exists (select 1 from public.leads where person_id = p_keep);
  update public.leads             set person_id = p_keep where person_id = p_dupe;
  update public.gym_users         set person_id = p_keep where person_id = p_dupe;
  update public.people set
    email = coalesce(k.email, d.email), phone = coalesce(k.phone, d.phone),
    birthday = coalesce(k.birthday, d.birthday), household_id = coalesce(k.household_id, d.household_id),
    user_id = coalesce(k.user_id, d.user_id), kilo_id = coalesce(k.kilo_id, d.kilo_id),
    emergency_name = coalesce(k.emergency_name, d.emergency_name), emergency_phone = coalesce(k.emergency_phone, d.emergency_phone),
    tags = (select array(select distinct unnest(k.tags || d.tags))),
    joined_on = least(k.joined_on, d.joined_on),
    last_visit_at = greatest(k.last_visit_at, d.last_visit_at)
  where id = p_keep;
  update public.people set archived_at = now(), merged_into = p_keep, kilo_id = null, user_id = null where id = p_dupe;
  insert into public.activities (gym_id, person_id, kind, body, created_by)
  values (g, p_keep, 'system', 'Merged duplicate record "' || d.first_name || ' ' || d.last_name || '" into this profile.', app.uid());
end $$;

revoke execute on function public.publish_waiver(uuid, text, text) from public, anon;
revoke execute on function public.update_my_profile(uuid, jsonb) from public, anon;
revoke execute on function public.merge_people(uuid, uuid) from public, anon;
grant execute on function public.publish_waiver(uuid, text, text) to authenticated;
grant execute on function public.update_my_profile(uuid, jsonb) to authenticated;
grant execute on function public.merge_people(uuid, uuid) to authenticated;
grant select on public.people_waiver_status to authenticated;
