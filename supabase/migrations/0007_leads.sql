-- =====================================================================
-- Phase 4: Leads, "Book an intro" funnel and sales CRM
--   * pipeline stages (editable), lead fields (goal, best time, offer, owner)
--   * lead capture: public intro form, website embed, webhook, manual entry
--     all go through submit_lead(), which de-duplicates people
--   * speed to lead: messages queued in scheduled_messages and sent by the
--     app within seconds; intro confirmation + 24 h / 2 h reminders
--   * intro flow: showed / no-show (auto after 60 min), offer step, lost reasons
--   * referrals: every person gets a referral code; reward queued when the
--     friend joins (applied by the app as account credit)
--   * member lifecycle stage kept on people.lifecycle
-- Re-runnable.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------
alter table public.leads
  add column if not exists goal                 text,
  add column if not exists best_time            text,
  add column if not exists stage_changed_at     timestamptz not null default now(),
  add column if not exists last_contact_at      timestamptz,
  add column if not exists intro_appointment_id uuid references public.appointments(id) on delete set null,
  add column if not exists offer_plan_id        uuid references public.plans(id) on delete set null,
  add column if not exists offer_note           text,
  add column if not exists offer_at             timestamptz,
  add column if not exists converted_at         timestamptz,
  add column if not exists membership_id        uuid references public.memberships(id) on delete set null,
  add column if not exists external_id          text,
  add column if not exists updated_at           timestamptz not null default now();
create unique index if not exists leads_external on public.leads (gym_id, external_id) where external_id is not null;
create index if not exists leads_owner on public.leads (gym_id, owner_user_id, next_follow_up);

alter table public.people
  add column if not exists referral_code text,
  add column if not exists lifecycle     text not null default 'lead';
update public.people set referral_code = upper(left(replace(gen_random_uuid()::text, '-', ''), 7)) where referral_code is null;
alter table public.people alter column referral_code set default upper(left(replace(gen_random_uuid()::text, '-', ''), 7));
create unique index if not exists people_referral_code on public.people (referral_code);

alter table public.activities
  add column if not exists direction  text,                         -- out / in (texts, emails, calls)
  add column if not exists status     text,                         -- sent / not_sent / failed (messages); outcome for calls
  add column if not exists task_type  text,                         -- follow_up / intro / custom
  add column if not exists meta       jsonb not null default '{}'::jsonb;
create index if not exists activities_tasks on public.activities (gym_id, kind, done_at, due_at) where kind = 'task';

-- ---------------------------------------------------------------------
-- Pipeline stages (editable per gym)
-- ---------------------------------------------------------------------
create table if not exists public.pipeline_stages (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  key         text not null,
  name        text not null,
  kind        text not null default 'open' check (kind in ('open','won','lost')),
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  unique (gym_id, key)
);

-- ---------------------------------------------------------------------
-- Message templates (Phase 5 adds the full template library + inbox)
-- ---------------------------------------------------------------------
create table if not exists public.message_templates (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  key         text not null,
  channel     text not null check (channel in ('sms','email')),
  subject     text,
  body        text not null,
  is_active   boolean not null default true,
  updated_at  timestamptz not null default now(),
  unique (gym_id, key, channel)
);

-- Messages the app sends at a set time (speed-to-lead, intro reminders, no-show follow-up)
create table if not exists public.scheduled_messages (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  person_id       uuid not null references public.people(id) on delete cascade,
  template_key    text not null,
  appointment_id  uuid references public.appointments(id) on delete cascade,
  send_at         timestamptz not null default now(),
  sent_at         timestamptz,
  cancelled_at    timestamptz,
  result          jsonb,
  created_at      timestamptz not null default now()
);
create index if not exists scheduled_due on public.scheduled_messages (send_at) where sent_at is null and cancelled_at is null;
create index if not exists scheduled_person on public.scheduled_messages (person_id, send_at);

-- Referral rewards: queued here when the friend joins, applied by the app
create table if not exists public.referral_rewards (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms(id) on delete cascade,
  referrer_id      uuid not null references public.people(id) on delete cascade,
  referred_id      uuid not null references public.people(id) on delete cascade,
  lead_id          uuid references public.leads(id) on delete set null,
  kind             text not null check (kind in ('credit','free_month')),
  amount_cents     int not null default 0,
  status           text not null default 'pending' check (status in ('pending','applied','failed','skipped')),
  error            text,
  applied_at       timestamptz,
  is_sample        boolean not null default false,
  created_at       timestamptz not null default now(),
  unique (referred_id)
);

alter table public.pipeline_stages    enable row level security;
alter table public.message_templates  enable row level security;
alter table public.scheduled_messages enable row level security;
alter table public.referral_rewards   enable row level security;

drop policy if exists stages_read on public.pipeline_stages;
create policy stages_read on public.pipeline_stages for select using (app.is_staff(gym_id));
drop policy if exists stages_write on public.pipeline_stages;
create policy stages_write on public.pipeline_stages for all using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));
drop policy if exists tpl_read on public.message_templates;
create policy tpl_read on public.message_templates for select using (app.is_desk(gym_id));
drop policy if exists tpl_write on public.message_templates;
create policy tpl_write on public.message_templates for all using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));
drop policy if exists sched_read on public.scheduled_messages;
create policy sched_read on public.scheduled_messages for select using (app.is_desk(gym_id));
drop policy if exists sched_cancel on public.scheduled_messages;
create policy sched_cancel on public.scheduled_messages for update using (app.is_desk(gym_id)) with check (app.is_desk(gym_id));
drop policy if exists rr_read on public.referral_rewards;
create policy rr_read on public.referral_rewards for select
  using (app.is_desk(gym_id) or referrer_id in (select app.my_person_ids()));

-- ---------------------------------------------------------------------
-- Defaults: stages + templates for every gym (new gyms via trigger)
-- ---------------------------------------------------------------------
create or replace function app.ensure_lead_setup(p_gym uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.pipeline_stages (gym_id, key, name, kind, sort_order) values
    (p_gym, 'new',          'New lead',     'open', 1),
    (p_gym, 'contacted',    'Contacted',    'open', 2),
    (p_gym, 'intro_booked', 'Intro booked', 'open', 3),
    (p_gym, 'intro_showed', 'Intro showed', 'open', 4),
    (p_gym, 'offer_made',   'Offer made',   'open', 5),
    (p_gym, 'no_show',      'No-show',      'open', 6),
    (p_gym, 'won',          'Won (joined)', 'won',  7),
    (p_gym, 'lost',         'Lost',         'lost', 8)
  on conflict (gym_id, key) do nothing;

  insert into public.message_templates (gym_id, key, channel, subject, body) values
    (p_gym, 'lead_welcome', 'sms', null,
     'Hi {first_name}, it''s {staff_name} from {gym_name}! Thanks for reaching out. When''s a good time for a free intro? You can pick a time here: {book_link}'),
    (p_gym, 'lead_welcome', 'email', 'Thanks for reaching out to {gym_name}',
     E'Hi {first_name},\n\nThanks for reaching out! I''m {staff_name}, and I''ll help you get started.\n\nThe best first step is a free intro: about 30 minutes to meet a coach, move a little and talk about your goals. No experience needed.\n\nPick a time that works for you: {book_link}\n\nOr just reply to this email with any questions.\n\nSee you soon,\n{staff_name}\n{gym_name}'),
    (p_gym, 'intro_confirm', 'sms', null,
     'You''re booked, {first_name}! Your free intro at {gym_name} is {intro_day} at {intro_time}. {gym_address}. Wear comfy clothes and bring water. Reply if you need to change it.'),
    (p_gym, 'intro_confirm', 'email', 'Your intro is booked: {intro_day} at {intro_time}',
     E'Hi {first_name},\n\nYou''re booked for a free intro at {gym_name}.\n\nWhen: {intro_day} at {intro_time}\nWhere: {gym_address}\n\nWhat to bring: comfy workout clothes, shoes you can move in, and water. Plan on about 30 minutes. A coach will meet you at the front desk.\n\nNeed a different time? Just reply to this email.\n\nSee you soon,\n{staff_name}\n{gym_name}'),
    (p_gym, 'intro_reminder_24h', 'sms', null,
     'Hi {first_name}, see you tomorrow at {intro_time} for your intro at {gym_name}! Reply if you need to move it.'),
    (p_gym, 'intro_reminder_24h', 'email', 'See you tomorrow at {intro_time}',
     E'Hi {first_name},\n\nQuick reminder: your free intro at {gym_name} is tomorrow ({intro_day}) at {intro_time}.\n\nWhere: {gym_address}\n\nNeed a different time? Just reply.\n\n{staff_name}'),
    (p_gym, 'intro_reminder_2h', 'sms', null,
     'See you at {intro_time}, {first_name}! {gym_name}, {gym_address}. Come a few minutes early.'),
    (p_gym, 'intro_noshow', 'sms', null,
     'Hi {first_name}, we missed you today! No worries, life happens. Want to pick a new time? {book_link}'),
    (p_gym, 'intro_noshow', 'email', 'We missed you today',
     E'Hi {first_name},\n\nWe missed you at your intro today. No worries, life happens!\n\nPick a new time here whenever you''re ready: {book_link}\n\n{staff_name}\n{gym_name}'),
    (p_gym, 'referral_reward', 'sms', null,
     'Thanks for the referral, {first_name}! {friend_name} just joined {gym_name}, so we added {reward} to your account.')
  on conflict (gym_id, key, channel) do nothing;
end $$;

create or replace function app.lead_setup_on_settings() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform app.ensure_lead_setup(new.gym_id);
  return null;
end $$;
drop trigger if exists gym_settings_lead_setup on public.gym_settings;
create trigger gym_settings_lead_setup after insert on public.gym_settings
  for each row execute function app.lead_setup_on_settings();

do $$ declare g uuid; begin
  for g in select id from public.gyms loop perform app.ensure_lead_setup(g); end loop;
end $$;

-- ---------------------------------------------------------------------
-- Member lifecycle: lead / onboarding (first 30 days) / active / at_risk /
-- frozen / cancelled / former
-- ---------------------------------------------------------------------
create or replace function app.lifecycle_of(p_status text, p_risk text, p_joined date) returns text
language sql stable as $$
  select case
    when p_status = 'lead' then 'lead'
    when p_status = 'frozen' then 'frozen'
    when p_status = 'cancelled' then 'cancelled'
    when p_status = 'former' then 'former'
    when p_joined is not null and p_joined > current_date - 30 then 'onboarding'
    when p_risk in ('yellow','red') or p_status = 'past_due' then 'at_risk'
    else 'active' end
$$;

create or replace function app.people_lifecycle() returns trigger
language plpgsql as $$
begin
  new.lifecycle := app.lifecycle_of(new.status, new.risk, new.joined_on);
  return new;
end $$;
drop trigger if exists people_lifecycle on public.people;
create trigger people_lifecycle before insert or update of status, risk, joined_on on public.people
  for each row execute function app.people_lifecycle();

update public.people set lifecycle = app.lifecycle_of(status, risk, joined_on)
where lifecycle is distinct from app.lifecycle_of(status, risk, joined_on);

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
-- Who gets the next lead: fixed person, or round robin across the front
-- desk team (owner, managers, front desk) by fewest leads in 30 days.
create or replace function app.next_lead_owner(p_gym uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare mode text; fixed uuid; pool uuid[]; pick uuid;
begin
  select rules ->> 'lead_owner_mode', nullif(rules ->> 'lead_owner_user_id', '')::uuid,
         (select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(rules -> 'lead_owner_pool', '[]'::jsonb)) x)
    into mode, fixed, pool from public.gym_settings where gym_id = p_gym;
  if coalesce(mode, 'round_robin') = 'fixed' and fixed is not null
     and exists (select 1 from public.gym_users where gym_id = p_gym and user_id = fixed) then
    return fixed;
  end if;
  select gu.user_id into pick
  from public.gym_users gu
  where gu.gym_id = p_gym and gu.role in ('owner','manager','front_desk')
    and (coalesce(array_length(pool, 1), 0) = 0 or gu.user_id = any(pool))
  order by (select count(*) from public.leads l where l.gym_id = p_gym and l.owner_user_id = gu.user_id and l.created_at > now() - interval '30 days'),
           (select max(l.created_at) from public.leads l where l.gym_id = p_gym and l.owner_user_id = gu.user_id) nulls first,
           gu.created_at
  limit 1;
  return pick;
end $$;

create or replace function app.log_activity(p_gym uuid, p_person uuid, p_kind text, p_body text, p_meta jsonb default '{}'::jsonb)
returns uuid language sql security definer set search_path = public as $$
  insert into public.activities (gym_id, person_id, kind, body, meta, created_by)
  values (p_gym, p_person, p_kind, p_body, coalesce(p_meta, '{}'::jsonb), app.uid()) returning id
$$;

create or replace function app.stage_name(p_gym uuid, p_key text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select name from public.pipeline_stages where gym_id = p_gym and key = p_key), initcap(replace(p_key, '_', ' ')))
$$;

-- Moves a lead and records it on the timeline. Internal (no permission check).
create or replace function app.set_lead_stage(p_lead uuid, p_stage text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare l public.leads;
begin
  select * into l from public.leads where id = p_lead;
  if l.id is null or l.stage = p_stage then return; end if;
  update public.leads set stage = p_stage, stage_changed_at = now(), updated_at = now(),
    lost_reason = case when p_stage = 'lost' then coalesce(p_note, lost_reason) else null end,
    converted_at = case when p_stage = 'won' then coalesce(converted_at, now()) else converted_at end
  where id = l.id;
  perform app.log_activity(l.gym_id, l.person_id, 'system',
    'Moved from ' || app.stage_name(l.gym_id, l.stage) || ' to ' || app.stage_name(l.gym_id, p_stage)
      || case when p_stage = 'lost' and p_note is not null then ' (' || p_note || ')' else '' end,
    jsonb_build_object('type', 'stage', 'from', l.stage, 'to', p_stage));
end $$;

-- ---------------------------------------------------------------------
-- Capture: every lead source comes through here.
-- p_data keys: first_name, last_name, name, email, phone, interest, goal,
--   best_time, source, utm {source,medium,campaign,term,content}, ref (referral code),
--   referrer_person_id, sms_opt_in, email_opt_in, consent_source, note,
--   owner_user_id, external_id, intro_resource_id, intro_at, send_welcome (default true)
-- ---------------------------------------------------------------------
create or replace function public.submit_lead(p_gym uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_first text; v_last text; v_email text; v_phone text; digits text; pid uuid; p public.people; l public.leads;
  created boolean := false; reopened boolean := false; ref uuid; owner uuid; src text; appt jsonb; is_member boolean := false;
  sms_ok boolean; email_ok boolean; consent_src text; welcome boolean;
begin
  if not (app.is_system() or app.is_desk(p_gym)) then raise exception 'Not allowed'; end if;
  v_first := nullif(trim(coalesce(nullif(trim(p_data ->> 'first_name'), ''), split_part(trim(coalesce(p_data ->> 'name', '')), ' ', 1))), '');
  v_last  := trim(coalesce(nullif(trim(p_data ->> 'last_name'), ''),
             case when position(' ' in coalesce(p_data ->> 'name', '')) > 0
                  then substr(p_data ->> 'name', position(' ' in p_data ->> 'name') + 1) else '' end));
  v_email := nullif(lower(trim(coalesce(p_data ->> 'email', ''))), '');
  v_phone := nullif(trim(coalesce(p_data ->> 'phone', '')), '');
  digits := right(regexp_replace(coalesce(v_phone, ''), '\D', '', 'g'), 10);
  if v_first is null then return app.blocked('name', 'Please add a first name.', null, null); end if;
  if v_email is null and length(digits) < 10 then return app.blocked('contact', 'Please add a phone number or email so we can reach you.', null, null); end if;
  src := coalesce(nullif(p_data ->> 'source', ''), 'Website form');
  sms_ok := coalesce((p_data ->> 'sms_opt_in')::boolean, false);
  email_ok := coalesce((p_data ->> 'email_opt_in')::boolean, false);
  consent_src := coalesce(nullif(p_data ->> 'consent_source', ''), src);
  welcome := coalesce((p_data ->> 'send_welcome')::boolean, true);

  -- the same webhook lead twice: nothing to do
  if nullif(p_data ->> 'external_id', '') is not null then
    select * into l from public.leads where gym_id = p_gym and external_id = p_data ->> 'external_id';
    if l.id is not null then
      return jsonb_build_object('ok', true, 'duplicate', true, 'lead_id', l.id, 'person_id', l.person_id);
    end if;
  end if;

  -- de-duplicate by email, then by phone
  select * into p from public.people
  where gym_id = p_gym and archived_at is null and email is not null and lower(email) = v_email
  order by created_at limit 1;
  if p.id is null and length(digits) = 10 then
    select * into p from public.people
    where gym_id = p_gym and archived_at is null and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = digits
    order by created_at limit 1;
  end if;

  -- referrer: by code (from a member's link) or picked by staff
  if nullif(p_data ->> 'referrer_person_id', '') is not null then
    select id into ref from public.people where id = (p_data ->> 'referrer_person_id')::uuid and gym_id = p_gym;
  elsif nullif(p_data ->> 'ref', '') is not null then
    select id into ref from public.people where gym_id = p_gym and referral_code = upper(trim(p_data ->> 'ref')) and archived_at is null;
  end if;
  if ref is not null and src = 'Website form' then src := 'Referral'; end if;

  if p.id is null then
    insert into public.people (gym_id, first_name, last_name, email, phone, status, source,
      sms_opt_in, sms_opt_in_at, sms_opt_in_source, email_opt_in, email_opt_in_at, email_opt_in_source)
    values (p_gym, v_first, coalesce(v_last, ''), v_email, v_phone, 'lead', src,
      sms_ok, case when sms_ok then now() end, case when sms_ok then consent_src end,
      email_ok, case when email_ok then now() end, case when email_ok then consent_src end)
    returning * into p;
    created := true;
  else
    is_member := p.status not in ('lead','former','cancelled');
    update public.people set
      email = coalesce(people.email, v_email),
      phone = coalesce(people.phone, v_phone),
      last_name = case when people.last_name = '' then coalesce(v_last, '') else people.last_name end,
      sms_opt_in = people.sms_opt_in or sms_ok,
      sms_opt_in_at = case when sms_ok and not people.sms_opt_in then now() else people.sms_opt_in_at end,
      sms_opt_in_source = case when sms_ok and not people.sms_opt_in then consent_src else people.sms_opt_in_source end,
      email_opt_in = people.email_opt_in or email_ok,
      email_opt_in_at = case when email_ok and not people.email_opt_in then now() else people.email_opt_in_at end,
      email_opt_in_source = case when email_ok and not people.email_opt_in then consent_src else people.email_opt_in_source end
    where id = p.id returning * into p;
  end if;

  if is_member then
    perform app.log_activity(p_gym, p.id, 'note', 'Filled in the ' || src || ' form while already a member'
      || coalesce(': ' || nullif(p_data ->> 'goal', ''), ''), jsonb_build_object('type', 'form', 'data', p_data - 'utm'));
    return jsonb_build_object('ok', true, 'existing_member', true, 'person_id', p.id);
  end if;

  select * into l from public.leads where person_id = p.id;
  owner := coalesce(nullif(p_data ->> 'owner_user_id', '')::uuid, l.owner_user_id, app.next_lead_owner(p_gym));
  if l.id is null then
    insert into public.leads (gym_id, person_id, source, interest, goal, best_time, stage, owner_user_id, utm,
                              referrer_person_id, external_id, next_follow_up)
    values (p_gym, p.id, src, nullif(p_data ->> 'interest', ''), nullif(p_data ->> 'goal', ''), nullif(p_data ->> 'best_time', ''),
            'new', owner, coalesce(p_data -> 'utm', '{}'::jsonb), ref, nullif(p_data ->> 'external_id', ''),
            (now() at time zone app.gym_tz(p_gym))::date)
    returning * into l;
    perform app.log_activity(p_gym, p.id, 'system', 'New lead from ' || src
      || coalesce(' · interested in ' || nullif(p_data ->> 'interest', ''), ''),
      jsonb_build_object('type', 'lead_created', 'source', src, 'utm', coalesce(p_data -> 'utm', '{}'::jsonb), 'referrer', ref));
  else
    update public.leads set
      interest = coalesce(nullif(p_data ->> 'interest', ''), interest),
      goal = coalesce(nullif(p_data ->> 'goal', ''), goal),
      best_time = coalesce(nullif(p_data ->> 'best_time', ''), best_time),
      referrer_person_id = coalesce(referrer_person_id, ref),
      owner_user_id = coalesce(owner_user_id, owner),
      external_id = coalesce(external_id, nullif(p_data ->> 'external_id', '')),
      next_follow_up = least(coalesce(next_follow_up, (now() at time zone app.gym_tz(p_gym))::date), (now() at time zone app.gym_tz(p_gym))::date),
      updated_at = now()
    where id = l.id returning * into l;
    perform app.log_activity(p_gym, p.id, 'system', 'Came back through ' || src, jsonb_build_object('type', 'lead_again', 'source', src));
    if l.stage in ('lost','no_show') then
      perform app.set_lead_stage(l.id, 'new', null);
      reopened := true;
    end if;
  end if;
  if nullif(p_data ->> 'note', '') is not null then
    perform app.log_activity(p_gym, p.id, 'note', p_data ->> 'note');
  end if;

  -- book the intro they picked (appointments trigger moves the stage + schedules reminders)
  if nullif(p_data ->> 'intro_resource_id', '') is not null and nullif(p_data ->> 'intro_at', '') is not null then
    appt := public.book_appointment((p_data ->> 'intro_resource_id')::uuid, p.id, (p_data ->> 'intro_at')::timestamptz,
                                    case when app.is_system() then 'web' else 'desk' end);
  end if;

  -- speed to lead: welcome message now unless they booked (the confirmation covers it)
  if welcome and not p.is_sample and (appt is null or not coalesce((appt ->> 'ok')::boolean, false)) then
    insert into public.scheduled_messages (gym_id, person_id, template_key, send_at) values (p_gym, p.id, 'lead_welcome', now());
  end if;

  return jsonb_build_object('ok', true, 'created', created, 'reopened', reopened, 'person_id', p.id, 'lead_id', l.id,
                            'owner_user_id', l.owner_user_id, 'referrer_id', l.referrer_person_id, 'appointment', appt);
end $$;

-- ---------------------------------------------------------------------
-- Pipeline actions
-- ---------------------------------------------------------------------
create or replace function public.move_lead(p_lead uuid, p_stage text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.leads;
begin
  select * into l from public.leads where id = p_lead;
  if l.id is null or not app.is_desk(l.gym_id) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.pipeline_stages where gym_id = l.gym_id and key = p_stage) then raise exception 'Unknown stage'; end if;
  if p_stage = 'lost' and nullif(trim(coalesce(p_reason, '')), '') is null then
    return app.blocked('reason', 'Pick a reason so you can spot patterns later.', null, null);
  end if;
  perform app.set_lead_stage(l.id, p_stage, nullif(trim(coalesce(p_reason, '')), ''));
  if p_stage in ('won','lost') then
    update public.leads set next_follow_up = null where id = l.id;
    update public.activities set done_at = now() where person_id = l.person_id and kind = 'task' and done_at is null and task_type = 'follow_up';
    update public.scheduled_messages set cancelled_at = now() where person_id = l.person_id and sent_at is null and cancelled_at is null
      and template_key in ('lead_welcome','intro_noshow');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Call / text / email / note from staff. Moves "New lead" to "Contacted" on the first outbound contact.
create or replace function public.log_contact(p_person uuid, p_kind text, p_body text, p_outcome text default null, p_direction text default 'out')
returns uuid language plpgsql security definer set search_path = public as $$
declare g uuid; aid uuid; l public.leads;
begin
  select gym_id into g from public.people where id = p_person;
  if g is null or not app.is_staff(g) then raise exception 'Not allowed'; end if;
  if p_kind not in ('call','text','email','note') then raise exception 'Bad kind'; end if;
  insert into public.activities (gym_id, person_id, kind, body, direction, status, created_by)
  values (g, p_person, p_kind, coalesce(nullif(trim(p_body), ''), initcap(p_kind)),
          case when p_kind = 'note' then null else p_direction end, p_outcome, app.uid())
  returning id into aid;
  if p_kind in ('call','text','email') then
    update public.leads set last_contact_at = now(), updated_at = now() where person_id = p_person returning * into l;
    if l.id is not null and l.stage = 'new' and p_direction = 'out' then perform app.set_lead_stage(l.id, 'contacted'); end if;
  end if;
  return aid;
end $$;

-- Post-intro offer: joined (sale happens through billing) / thinking / not now (lost)
create or replace function public.record_offer(p_lead uuid, p_plan uuid, p_outcome text, p_note text default null, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.leads; pn text; tz text;
begin
  select * into l from public.leads where id = p_lead;
  if l.id is null or not app.is_desk(l.gym_id) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(l.gym_id);
  select name into pn from public.plans where id = p_plan and gym_id = l.gym_id;
  update public.leads set offer_plan_id = coalesce(p_plan, offer_plan_id), offer_note = nullif(trim(coalesce(p_note, '')), ''),
    offer_at = now(), updated_at = now() where id = l.id;
  perform app.log_activity(l.gym_id, l.person_id, 'note',
    'Offer: ' || coalesce(pn, 'no plan picked') || ' · ' ||
    case p_outcome when 'joined' then 'said yes' when 'thinking' then 'thinking about it' else 'not now' end
    || coalesce(' · ' || nullif(trim(coalesce(p_note, '')), ''), ''),
    jsonb_build_object('type', 'offer', 'plan_id', p_plan, 'outcome', p_outcome));
  if p_outcome = 'not_now' then
    if nullif(trim(coalesce(p_reason, '')), '') is null then return app.blocked('reason', 'Pick a reason.', null, null); end if;
    perform public.move_lead(l.id, 'lost', p_reason);
  elsif l.stage not in ('won') then
    perform app.set_lead_stage(l.id, 'offer_made');
    if p_outcome = 'thinking' then
      perform public.set_follow_up(l.person_id, ((now() at time zone tz)::date + 2), 'Check in about the ' || coalesce(pn, 'offer'), null);
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Staff marks how the intro went
create or replace function public.mark_intro(p_appointment uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment;
  if a.id is null or not app.is_staff(a.gym_id) then raise exception 'Not allowed'; end if;
  if p_status not in ('attended','no_show','booked') then raise exception 'Bad status'; end if;
  update public.appointments set status = p_status where id = a.id;
end $$;

-- ---------------------------------------------------------------------
-- Intro appointments drive the pipeline + reminders
-- ---------------------------------------------------------------------
create or replace function app.intro_appointment_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare l public.leads; tz text; sample boolean;
begin
  if new.kind <> 'intro' then return null; end if;
  select * into l from public.leads where person_id = new.person_id;
  select is_sample into sample from public.people where id = new.person_id;
  tz := app.gym_tz(new.gym_id);

  if tg_op = 'INSERT' and new.status = 'booked' then
    if l.id is not null then
      update public.leads set intro_appointment_id = new.id, next_follow_up = null, updated_at = now() where id = l.id;
      update public.activities set done_at = now() where person_id = new.person_id and kind = 'task' and task_type = 'follow_up' and done_at is null;
      if l.stage in ('new','contacted','no_show','lost') then perform app.set_lead_stage(l.id, 'intro_booked'); end if;
      update public.scheduled_messages set cancelled_at = now()
        where person_id = new.person_id and sent_at is null and cancelled_at is null and template_key in ('lead_welcome','intro_noshow');
    end if;
    perform app.log_activity(new.gym_id, new.person_id, 'system',
      'Intro booked for ' || app.day_label(new.starts_at, tz) || ' at ' || app.time_label(new.starts_at, tz),
      jsonb_build_object('type', 'intro', 'appointment_id', new.id));
    if not coalesce(sample, false) then
      insert into public.scheduled_messages (gym_id, person_id, template_key, appointment_id, send_at) values
        (new.gym_id, new.person_id, 'intro_confirm', new.id, now());
      if new.starts_at - interval '24 hours' > now() + interval '3 hours' then
        insert into public.scheduled_messages (gym_id, person_id, template_key, appointment_id, send_at)
        values (new.gym_id, new.person_id, 'intro_reminder_24h', new.id, new.starts_at - interval '24 hours');
      end if;
      if new.starts_at - interval '2 hours' > now() + interval '30 minutes' then
        insert into public.scheduled_messages (gym_id, person_id, template_key, appointment_id, send_at)
        values (new.gym_id, new.person_id, 'intro_reminder_2h', new.id, new.starts_at - interval '2 hours');
      end if;
    end if;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status in ('cancelled','attended','no_show') then
      update public.scheduled_messages set cancelled_at = now()
        where appointment_id = new.id and sent_at is null and cancelled_at is null;
    end if;
    if new.status = 'cancelled' then
      perform app.log_activity(new.gym_id, new.person_id, 'system', 'Intro cancelled', jsonb_build_object('type', 'intro', 'appointment_id', new.id));
      if l.id is not null and l.stage = 'intro_booked' then
        perform app.set_lead_stage(l.id, 'contacted');
        perform public.set_follow_up(new.person_id, (now() at time zone tz)::date, 'Rebook their intro', l.owner_user_id);
      end if;
    elsif new.status = 'attended' then
      perform app.log_activity(new.gym_id, new.person_id, 'system', 'Showed up for their intro', jsonb_build_object('type', 'intro', 'appointment_id', new.id));
      if l.id is not null and l.stage in ('new','contacted','intro_booked','no_show') then perform app.set_lead_stage(l.id, 'intro_showed'); end if;
    elsif new.status = 'no_show' then
      perform app.log_activity(new.gym_id, new.person_id, 'system', 'Missed their intro', jsonb_build_object('type', 'intro', 'appointment_id', new.id));
      if l.id is not null and l.stage in ('intro_booked','intro_showed') then
        perform app.set_lead_stage(l.id, 'no_show');
        perform public.set_follow_up(new.person_id, (now() at time zone tz)::date, 'Missed intro: call to rebook', l.owner_user_id);
        if not coalesce(sample, false) then
          insert into public.scheduled_messages (gym_id, person_id, template_key, appointment_id, send_at)
          values (new.gym_id, new.person_id, 'intro_noshow', new.id, now());
        end if;
      end if;
    elsif new.status = 'booked' and old.status in ('attended','no_show') and l.id is not null and l.stage in ('intro_showed','no_show') then
      perform app.set_lead_stage(l.id, 'intro_booked');
    end if;
  end if;
  return null;
end $$;
drop trigger if exists appointments_intro on public.appointments;
create trigger appointments_intro after insert or update of status on public.appointments
  for each row execute function app.intro_appointment_changed();

-- set_follow_up checks app.is_staff; inside the trigger (system / desk) that is fine,
-- but public bookings run as the service role, so allow the system too.
create or replace function public.set_follow_up(p_person uuid, p_due date, p_note text default null, p_assignee uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare g uuid; aid uuid; tz text;
begin
  select gym_id into g from public.people where id = p_person;
  if g is null or not (app.is_staff(g) or app.is_system()) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(g);
  update public.activities set done_at = now() where person_id = p_person and kind = 'task' and task_type = 'follow_up' and done_at is null;
  if p_due is null then
    update public.leads set next_follow_up = null where person_id = p_person;
    return null;
  end if;
  insert into public.activities (gym_id, person_id, kind, body, due_at, assigned_to, task_type, created_by)
  values (g, p_person, 'task', coalesce(nullif(trim(p_note), ''), 'Follow up'), ((p_due + time '09:00') at time zone tz),
          coalesce(p_assignee, (select owner_user_id from public.leads where person_id = p_person), app.uid()), 'follow_up', app.uid())
  returning id into aid;
  update public.leads set next_follow_up = p_due, updated_at = now() where person_id = p_person;
  return aid;
end $$;

-- Intros still "booked" an hour after they ended count as no-shows
create or replace function public.mark_intro_no_shows(p_gym uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not (app.is_staff(p_gym) or app.is_system()) then raise exception 'Not allowed'; end if;
  update public.appointments set status = 'no_show'
  where gym_id = p_gym and kind = 'intro' and status = 'booked' and ends_at < now() - interval '60 minutes'
    and ends_at > now() - interval '7 days';
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Joining: lead -> won, referral reward queued
-- ---------------------------------------------------------------------
create or replace function app.lead_won_on_join() returns trigger
language plpgsql security definer set search_path = public as $$
declare l public.leads; v_kind text; amt int; r jsonb; plan_price int;
begin
  if new.status <> 'active' or (tg_op = 'UPDATE' and old.status = 'active') then return null; end if;
  if coalesce(new.source, '') = 'import' or new.is_sample then return null; end if;
  select * into l from public.leads where person_id = new.person_id;
  if l.id is null then return null; end if;
  if l.stage <> 'won' then
    update public.leads set membership_id = new.id where id = l.id;
    perform app.set_lead_stage(l.id, 'won');
    update public.leads set next_follow_up = null where id = l.id;
    update public.activities set done_at = now() where person_id = l.person_id and kind = 'task' and done_at is null and task_type = 'follow_up';
    update public.scheduled_messages set cancelled_at = now() where person_id = l.person_id and sent_at is null and cancelled_at is null;
  end if;
  if l.referrer_person_id is not null and l.referrer_person_id <> l.person_id then
    select rules into r from public.gym_settings where gym_id = new.gym_id;
    v_kind := coalesce(r ->> 'referral_reward_kind', 'credit');
    if v_kind = 'none' then return null; end if;
    if v_kind = 'free_month' then
      select coalesce(m.price_cents, 0) into plan_price from public.memberships m
      where m.person_id = l.referrer_person_id and m.status in ('active','frozen','past_due') order by m.created_at desc limit 1;
      amt := coalesce(plan_price, 0);
    else
      amt := coalesce((r ->> 'referral_reward_cents')::int, 5000);
    end if;
    insert into public.referral_rewards (gym_id, referrer_id, referred_id, lead_id, kind, amount_cents, status)
    values (new.gym_id, l.referrer_person_id, l.person_id, l.id, v_kind, amt, case when amt > 0 then 'pending' else 'skipped' end)
    on conflict (referred_id) do nothing;
  end if;
  return null;
end $$;
drop trigger if exists memberships_lead_won on public.memberships;
create trigger memberships_lead_won after insert or update of status on public.memberships
  for each row execute function app.lead_won_on_join();

-- Public: first name of the member who shared a referral link
create or replace function public.referrer_name(p_gym uuid, p_code text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(preferred_name, first_name) from public.people
  where gym_id = p_gym and referral_code = upper(trim(p_code)) and archived_at is null and status <> 'lead' limit 1
$$;

-- ---------------------------------------------------------------------
-- Reporting: 12 weeks of new leads / intros booked / showed / won
-- ---------------------------------------------------------------------
create or replace function public.lead_series(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tz text; wk0 date;
begin
  if not app.is_desk(p_gym) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(p_gym);
  wk0 := date_trunc('week', (now() at time zone tz)::date)::date;
  return (
    select jsonb_agg(jsonb_build_object('start', w,
      'leads',  (select count(*) from leads l where l.gym_id = p_gym and (l.created_at at time zone tz)::date >= w and (l.created_at at time zone tz)::date < w + 7),
      'booked', (select count(*) from appointments a where a.gym_id = p_gym and a.kind = 'intro' and (a.created_at at time zone tz)::date >= w and (a.created_at at time zone tz)::date < w + 7),
      'intros', (select count(*) from appointments a where a.gym_id = p_gym and a.kind = 'intro' and a.status in ('attended','no_show') and (a.starts_at at time zone tz)::date >= w and (a.starts_at at time zone tz)::date < w + 7),
      'showed', (select count(*) from appointments a where a.gym_id = p_gym and a.kind = 'intro' and a.status = 'attended' and (a.starts_at at time zone tz)::date >= w and (a.starts_at at time zone tz)::date < w + 7),
      'won',    (select count(*) from leads l where l.gym_id = p_gym and l.converted_at is not null and (l.converted_at at time zone tz)::date >= w and (l.converted_at at time zone tz)::date < w + 7)
    ) order by w)
    from (select (wk0 - 7 * g)::date as w from generate_series(0, 11) g) x
  );
end $$;

-- ---------------------------------------------------------------------
-- Every few minutes: intro no-shows + lifecycle stages (30-day onboarding ends)
-- ---------------------------------------------------------------------
create or replace function public.crm_tick(p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; m int;
begin
  if not (app.is_staff(p_gym) or app.is_system()) then raise exception 'Not allowed'; end if;
  n := public.mark_intro_no_shows(p_gym);
  update public.people set lifecycle = app.lifecycle_of(status, risk, joined_on)
  where gym_id = p_gym and lifecycle is distinct from app.lifecycle_of(status, risk, joined_on);
  get diagnostics m = row_count;
  return jsonb_build_object('intro_no_shows', n, 'lifecycle_changed', m);
end $$;

-- ---------------------------------------------------------------------
-- Sample data for the CRM (owners, history, intros, a referral, tasks)
-- ---------------------------------------------------------------------
create or replace function public.seed_sample_leads(p_gym uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare owner uuid; intro_res uuid; tz text; today date; l record; i int := 0; ref uuid; t timestamptz; aid uuid; n int := 0;
begin
  if not (app.is_owner(p_gym) or app.is_system()) then raise exception 'Only the owner can load sample data'; end if;
  if exists (select 1 from public.activities where gym_id = p_gym and is_sample and meta ? 'lead_seed') then
    return jsonb_build_object('skipped', true);
  end if;
  perform set_config('app.skip_audit', 'on', true);
  perform app.ensure_lead_setup(p_gym);
  tz := app.gym_tz(p_gym);
  today := (now() at time zone tz)::date;
  select user_id into owner from public.gym_users where gym_id = p_gym and role = 'owner' order by created_at limit 1;
  select id into intro_res from public.resources where gym_id = p_gym and kind = 'intro' and is_active order by sort_order limit 1;
  select id into ref from public.people where gym_id = p_gym and is_sample and status = 'active' and household_role = 'adult'
    and not ('coach' = any(tags)) order by first_name limit 1;

  for l in select le.*, p.first_name from public.leads le join public.people p on p.id = le.person_id
           where le.gym_id = p_gym and le.is_sample order by le.created_at desc loop
    i := i + 1;
    update public.leads set owner_user_id = coalesce(owner_user_id, owner),
      stage_changed_at = created_at + make_interval(hours => 6 + i),
      goal = (array['Lose 20 lb before summer','Get stronger and move better','Train for a Spartan race','Something fun with my partner','Back in shape after a baby','Learn to lift safely'])[1 + i % 6],
      best_time = (array['Mornings','Lunchtime','Evenings','Weekends'])[1 + i % 4],
      utm = case when l.source in ('Instagram','Facebook lead ad','Google')
                 then jsonb_build_object('source', lower(split_part(l.source, ' ', 1)), 'medium', 'paid', 'campaign', 'dec-intro-offer') else '{}'::jsonb end,
      referrer_person_id = case when l.source = 'Referral' then ref else null end,
      next_follow_up = case when l.stage in ('lost','won') then null else today + (i % 4) - 1 end
    where id = l.id;
    insert into public.activities (gym_id, person_id, kind, body, direction, status, is_sample, meta, created_at)
    values (p_gym, l.person_id, 'system', 'New lead from ' || l.source, null, null, true, '{"type":"lead_created","lead_seed":true}', l.created_at),
           (p_gym, l.person_id, 'text', 'Hi ' || l.first_name || ', thanks for reaching out! When''s a good time for a free intro?', 'out', 'sent', true, '{"auto":true,"lead_seed":true}', l.created_at + interval '1 minute');
    if l.stage <> 'new' then
      t := l.created_at + make_interval(hours => 3 + i);
      update public.leads set last_contact_at = t where id = l.id;
      insert into public.activities (gym_id, person_id, kind, body, direction, status, created_by, is_sample, meta, created_at)
      values (p_gym, l.person_id, 'call', (array['Talked about goals, wants to try an intro','Left a voicemail','Quick chat, sending times'])[1 + i % 3],
              'out', (array['reached','voicemail','reached'])[1 + i % 3], owner, true, '{"lead_seed":true}', t);
    end if;
    if l.stage in ('intro_booked','intro_showed','offer_made') and intro_res is not null then
      t := case when l.stage = 'intro_booked'
                then (((today + 1 + i % 3) + time '07:00') at time zone tz)
                else (((today - 2 - i % 3) + time '07:30') at time zone tz) end;
      insert into public.appointments (gym_id, resource_id, person_id, kind, starts_at, ends_at, blocked_until, status, source, is_sample)
      values (p_gym, intro_res, l.person_id, 'intro', t, t + interval '30 minutes', t + interval '30 minutes',
              case when l.stage = 'intro_booked' then 'booked' else 'attended' end, 'web', true)
      returning id into aid;
      update public.leads set intro_appointment_id = aid where id = l.id;
      -- the trigger moved the stage; put the sample stage back
      update public.leads set stage = l.stage where id = l.id;
    end if;
    if l.stage = 'lost' then
      update public.leads set lost_reason = (array['Price','Schedule / time','Not ready'])[1 + i % 3] where id = l.id;
    end if;
    if l.stage not in ('lost','won') then
      insert into public.activities (gym_id, person_id, kind, body, due_at, assigned_to, task_type, is_sample, meta)
      values (p_gym, l.person_id, 'task',
              case l.stage when 'new' then 'Call: new lead' when 'offer_made' then 'Check in about the offer'
                           when 'intro_showed' then 'Make the offer' else 'Follow up' end,
              (((today + (i % 4) - 1) + time '09:00') at time zone tz), owner, 'follow_up', true, '{"lead_seed":true}');
    end if;
    n := n + 1;
  end loop;
  -- tidy: the seeding trigger logged stage moves we don't want in the sample history
  delete from public.activities where gym_id = p_gym and is_sample = false and kind = 'system'
    and person_id in (select id from public.people where gym_id = p_gym and is_sample);
  return jsonb_build_object('leads', n);
end $$;

-- wipe_sample_data: also clear CRM rows (redefined from 0006 with the new tables)
create or replace function public.wipe_sample_data(p_gym uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not app.is_owner(p_gym) then raise exception 'Only the owner can wipe sample data'; end if;
  perform set_config('app.skip_audit', 'on', true);
  delete from public.referral_rewards where gym_id = p_gym and (is_sample or referred_id in (select id from public.people where gym_id = p_gym and is_sample) or referrer_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.scheduled_messages where gym_id = p_gym and person_id in (select id from public.people where gym_id = p_gym and is_sample);
  delete from public.bookings where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.appointments where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.class_sessions where gym_id = p_gym and is_sample;
  delete from public.class_templates where gym_id = p_gym and is_sample;
  delete from public.resources where gym_id = p_gym and is_sample;
  update public.class_sessions set coach_ids = (select coalesce(array_agg(c), '{}') from unnest(coach_ids) c where c not in (select id from public.people where gym_id = p_gym and is_sample)) where gym_id = p_gym;
  update public.class_templates set coach_ids = (select coalesce(array_agg(c), '{}') from unnest(coach_ids) c where c not in (select id from public.people where gym_id = p_gym and is_sample)) where gym_id = p_gym;
  update public.leads set referrer_person_id = null where gym_id = p_gym and referrer_person_id in (select id from public.people where gym_id = p_gym and is_sample);
  delete from public.activities where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.waiver_signatures where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.check_ins where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.memberships where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.leads where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  update public.households set payer_person_id = null where gym_id = p_gym and payer_person_id in (select id from public.people where gym_id = p_gym and is_sample);
  update public.people set household_id = null where gym_id = p_gym and not is_sample and household_id in (select id from public.households where gym_id = p_gym and is_sample);
  delete from public.people where gym_id = p_gym and is_sample;
  get diagnostics n = row_count;
  delete from public.households where gym_id = p_gym and is_sample;
  delete from public.plans where gym_id = p_gym and is_sample and id not in (select plan_id from public.memberships where plan_id is not null);
  insert into public.audit_log (gym_id, actor, table_name, action, after)
  values (p_gym, app.uid(), 'sample_data', 'wipe', jsonb_build_object('people_removed', n));
  return jsonb_build_object('people_removed', n);
end $$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
revoke all on public.app_keys from authenticated, anon;
grant execute on all functions in schema app to anon, authenticated, service_role;
do $$
declare f text;
begin
  foreach f in array array[
    'submit_lead(uuid, jsonb)', 'move_lead(uuid, text, text)', 'log_contact(uuid, text, text, text, text)',
    'set_follow_up(uuid, date, text, uuid)', 'record_offer(uuid, uuid, text, text, text)', 'mark_intro(uuid, text)',
    'mark_intro_no_shows(uuid)', 'referrer_name(uuid, text)', 'lead_series(uuid)', 'crm_tick(uuid)',
    'seed_sample_leads(uuid)', 'wipe_sample_data(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- sample CRM history for gyms that already have sample data
do $$
declare g uuid;
begin
  for g in select distinct gym_id from public.leads where is_sample loop
    perform public.seed_sample_leads(g);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Every 5 minutes: ask the app to send due messages (reminders) and run
-- crm_tick. Needs pg_cron + pg_net (hosted Supabase); the app's own daily
-- job and every lead/booking action also send what's due.
-- ---------------------------------------------------------------------
insert into public.app_keys (name, value)
values ('tick_key', encode(gen_random_bytes(24), 'hex'))
on conflict (name) do nothing;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
exception when others then
  raise notice 'pg_net not enabled: %', sqlerrm;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('crm-tick', '*/5 * * * *', $c$
      select public.crm_tick(id) from public.gyms;
      select net.http_post(
        url := coalesce((select value from public.app_keys where name = 'site_url'), 'https://gym-platform-flax.vercel.app') || '/api/cron/tick',
        headers := jsonb_build_object('x-tick-key', (select value from public.app_keys where name = 'tick_key'), 'content-type', 'application/json'),
        body := '{}'::jsonb)
      where exists (select 1 from pg_extension where extname = 'pg_net');
    $c$);
  end if;
exception when others then
  raise notice 'crm-tick not scheduled: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
