-- =====================================================================
-- Phase 5: Unified inbox, messaging, segments, campaigns, automations,
--          landing pages and events.
--   * every text / email / push / in-app message is a row in activities
--     (kind text|email|push|app) so it shows on the person's timeline;
--     outgoing rows start as status 'queued' and the app sends them
--   * conversations: one per person (assignee, unread, last message)
--   * consent: opt-in / opt-out history, STOP handling, unsubscribe tokens,
--     quiet hours for marketing
--   * segments: saved filters; campaigns: one-off broadcasts to a segment
--   * automations: trigger -> steps (wait / only-if / send / task / tag /
--     stage / notify staff); pre-built ones start OFF
--   * landing pages + events (Bring-a-Friend Week) with guest waivers
-- Re-runnable.
-- =====================================================================

-- Security fix: "system" means the server key (service role) or a database admin's own
-- session (SQL editor, scheduled jobs). It used to look at current_user, which is the
-- function owner inside security-definer functions, so it was true for everyone there.
-- session_user is the login role: "authenticator" for every app request.
create or replace function app.is_system() returns boolean
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role'
      or (session_user in ('postgres', 'supabase_admin')
          and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') not in ('authenticated', 'anon'))
$$;

-- ---------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------
alter table public.activities
  add column if not exists subject        text,
  add column if not exists send_at        timestamptz,
  add column if not exists provider_id    text,
  add column if not exists error          text,
  add column if not exists is_marketing   boolean not null default false,
  add column if not exists campaign_id    uuid,
  add column if not exists automation_id  uuid,
  add column if not exists run_id         uuid,
  add column if not exists delivered_at   timestamptz,
  add column if not exists opened_at      timestamptz,
  add column if not exists clicked_at     timestamptz;
alter table public.activities drop constraint if exists activities_kind_check;
alter table public.activities add constraint activities_kind_check
  check (kind in ('note','task','call','text','email','system','app','push'));
create index if not exists activities_outbox on public.activities (send_at) where status = 'queued';
create index if not exists activities_provider on public.activities (provider_id) where provider_id is not null;
create index if not exists activities_campaign on public.activities (campaign_id) where campaign_id is not null;
create index if not exists activities_msgs on public.activities (gym_id, person_id, created_at desc) where kind in ('text','email','app','push');

alter table public.people
  add column if not exists sms_opted_out_at       timestamptz,
  add column if not exists email_unsubscribed_at  timestamptz,
  add column if not exists unsub_token            text;
update public.people set unsub_token = replace(gen_random_uuid()::text, '-', '') where unsub_token is null;
alter table public.people alter column unsub_token set default replace(gen_random_uuid()::text, '-', '');
create unique index if not exists people_unsub_token on public.people (unsub_token);

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table if not exists public.conversations (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  person_id       uuid not null references public.people(id) on delete cascade,
  assigned_to     uuid,
  status          text not null default 'open' check (status in ('open','done')),
  unread          int not null default 0,
  last_at         timestamptz not null default now(),
  last_preview    text,
  last_direction  text,
  last_channel    text,
  created_at      timestamptz not null default now(),
  unique (person_id)
);
create index if not exists conversations_list on public.conversations (gym_id, status, last_at desc);

create table if not exists public.consent_events (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  person_id   uuid not null references public.people(id) on delete cascade,
  channel     text not null check (channel in ('sms','email')),
  action      text not null check (action in ('opt_in','opt_out')),
  source      text,
  created_by  uuid,
  created_at  timestamptz not null default now()
);
create index if not exists consent_person on public.consent_events (person_id, created_at desc);

create table if not exists public.saved_replies (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  title       text not null,
  body        text not null,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists public.segments (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  name        text not null,
  filter      jsonb not null default '{}'::jsonb,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.campaigns (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  name        text not null,
  channel     text not null check (channel in ('sms','email','push')),
  subject     text,
  body        text not null default '',
  segment_id  uuid references public.segments(id) on delete set null,
  filter      jsonb not null default '{}'::jsonb,
  status      text not null default 'draft' check (status in ('draft','scheduled','sent','cancelled')),
  send_at     timestamptz,
  sent_at     timestamptz,
  recipients  int,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists campaigns_due on public.campaigns (send_at) where status = 'scheduled';

create table if not exists public.automations (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  key             text,
  name            text not null,
  description     text,
  trigger         text not null,
  trigger_config  jsonb not null default '{}'::jsonb,
  steps           jsonb not null default '[]'::jsonb,
  enabled         boolean not null default false,
  is_marketing    boolean not null default false,
  sort_order      int not null default 100,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (gym_id, key)
);

create table if not exists public.automation_runs (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  automation_id uuid not null references public.automations(id) on delete cascade,
  person_id     uuid not null references public.people(id) on delete cascade,
  dedupe_key    text not null default '',
  status        text not null default 'active' check (status in ('active','done','stopped','failed')),
  step          int not null default 0,
  next_at       timestamptz not null default now(),
  context       jsonb not null default '{}'::jsonb,
  log           jsonb not null default '[]'::jsonb,
  is_test       boolean not null default false,
  sim_day       numeric not null default 0,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  unique (automation_id, person_id, dedupe_key)
);
create index if not exists runs_due on public.automation_runs (next_at) where status = 'active';

create table if not exists public.events (
  id                  uuid primary key default gen_random_uuid(),
  gym_id              uuid not null references public.gyms(id) on delete cascade,
  name                text not null,
  description         text,
  starts_on           date not null,
  ends_on             date not null,
  capacity            int,
  guest_passes        int not null default 2,
  tag                 text,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  check (ends_on >= starts_on)
);

create table if not exists public.landing_pages (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  slug            text not null,
  title           text not null,
  headline        text not null,
  subhead         text,
  bullets         text[] not null default '{}',
  details         text,
  image_url       text,
  cta_label       text not null default 'Save my spot',
  success_message text,
  interest        text,
  tag             text,
  event_id        uuid references public.events(id) on delete set null,
  ask_phone       boolean not null default true,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (gym_id, slug)
);

create table if not exists public.event_guests (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms(id) on delete cascade,
  event_id         uuid not null references public.events(id) on delete cascade,
  person_id        uuid not null references public.people(id) on delete cascade,
  invited_by       uuid references public.people(id) on delete set null,
  waiver_token     text not null default replace(gen_random_uuid()::text, '-', ''),
  waiver_signed_at timestamptz,
  attended_at      timestamptz,
  created_at       timestamptz not null default now(),
  unique (event_id, person_id)
);
create index if not exists event_guests_inviter on public.event_guests (event_id, invited_by);

-- ---------------------------------------------------------------------
-- Row level security (desk staff manage; members only via functions)
-- ---------------------------------------------------------------------
alter table public.conversations   enable row level security;
alter table public.consent_events  enable row level security;
alter table public.saved_replies   enable row level security;
alter table public.segments        enable row level security;
alter table public.campaigns       enable row level security;
alter table public.automations     enable row level security;
alter table public.automation_runs enable row level security;
alter table public.events          enable row level security;
alter table public.landing_pages   enable row level security;
alter table public.event_guests    enable row level security;

do $$
declare t text;
begin
  foreach t in array array['conversations','consent_events','saved_replies','segments','campaigns','automation_runs','event_guests'] loop
    execute format('drop policy if exists %1$s_desk on public.%1$s', t);
    execute format('create policy %1$s_desk on public.%1$s for all using (app.is_desk(gym_id)) with check (app.is_desk(gym_id))', t);
  end loop;
  foreach t in array array['automations','events','landing_pages'] loop
    execute format('drop policy if exists %1$s_read on public.%1$s', t);
    execute format('create policy %1$s_read on public.%1$s for select using (app.is_desk(gym_id))', t);
    execute format('drop policy if exists %1$s_write on public.%1$s', t);
    execute format('create policy %1$s_write on public.%1$s for all using (app.is_admin(gym_id)) with check (app.is_admin(gym_id))', t);
  end loop;
end $$;
-- members can see active events (to invite friends)
drop policy if exists events_member on public.events;
create policy events_member on public.events for select using (is_active and app.in_gym(gym_id));

-- ---------------------------------------------------------------------
-- Consent history: log every change of the opt-in flags
-- ---------------------------------------------------------------------
create or replace function app.people_consent() returns trigger
language plpgsql security definer set search_path = public as $$
declare src text := nullif(current_setting('app.consent_source', true), '');
begin
  if tg_op = 'INSERT' then
    if new.sms_opt_in then insert into public.consent_events (gym_id, person_id, channel, action, source, created_by)
      values (new.gym_id, new.id, 'sms', 'opt_in', coalesce(new.sms_opt_in_source, src, 'Added'), app.uid()); end if;
    if new.email_opt_in then insert into public.consent_events (gym_id, person_id, channel, action, source, created_by)
      values (new.gym_id, new.id, 'email', 'opt_in', coalesce(new.email_opt_in_source, src, 'Added'), app.uid()); end if;
    return null;
  end if;
  if new.sms_opt_in is distinct from old.sms_opt_in or new.sms_opted_out_at is distinct from old.sms_opted_out_at then
    insert into public.consent_events (gym_id, person_id, channel, action, source, created_by)
    values (new.gym_id, new.id, 'sms', case when new.sms_opt_in and new.sms_opted_out_at is null then 'opt_in' else 'opt_out' end,
            coalesce(src, case when new.sms_opt_in then new.sms_opt_in_source end, 'Staff edit'), app.uid());
  end if;
  if new.email_opt_in is distinct from old.email_opt_in or new.email_unsubscribed_at is distinct from old.email_unsubscribed_at then
    insert into public.consent_events (gym_id, person_id, channel, action, source, created_by)
    values (new.gym_id, new.id, 'email',
            case when new.email_unsubscribed_at is not null or not new.email_opt_in then 'opt_out' else 'opt_in' end,
            coalesce(src, case when new.email_opt_in then new.email_opt_in_source end, 'Staff edit'), app.uid());
  end if;
  return null;
end $$;
drop trigger if exists people_consent on public.people;
create trigger people_consent after insert or update of sms_opt_in, sms_opted_out_at, email_opt_in, email_unsubscribed_at on public.people
  for each row execute function app.people_consent();

-- ---------------------------------------------------------------------
-- Conversations: inbound messages and staff 1:1 messages keep them current
-- ---------------------------------------------------------------------
create or replace function app.activity_conversation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind not in ('text','email','app') then return null; end if;
  if new.campaign_id is not null or new.automation_id is not null or coalesce(new.meta ->> 'auto', '') = 'true' then return null; end if;
  if new.direction = 'in' then
    insert into public.conversations as c (gym_id, person_id, status, unread, last_at, last_preview, last_direction, last_channel)
    values (new.gym_id, new.person_id, 'open', 1, new.created_at, left(new.body, 160), 'in', new.kind)
    on conflict (person_id) do update set status = 'open', unread = c.unread + 1, last_at = excluded.last_at,
      last_preview = excluded.last_preview, last_direction = 'in', last_channel = excluded.last_channel;
  elsif new.direction = 'out' and new.created_by is not null then
    insert into public.conversations as c (gym_id, person_id, status, unread, last_at, last_preview, last_direction, last_channel)
    values (new.gym_id, new.person_id, 'open', 0, new.created_at, left(new.body, 160), 'out', new.kind)
    on conflict (person_id) do update set unread = 0, last_at = excluded.last_at,
      last_preview = excluded.last_preview, last_direction = 'out', last_channel = excluded.last_channel;
  end if;
  return null;
end $$;
drop trigger if exists activities_conversation on public.activities;
create trigger activities_conversation after insert on public.activities
  for each row execute function app.activity_conversation();

-- ---------------------------------------------------------------------
-- Sending rules
-- ---------------------------------------------------------------------
-- Why a message can't go out on a channel (null = OK to send)
create or replace function app.send_block(p public.people, p_channel text, p_marketing boolean, p_manual boolean default false)
returns text language plpgsql stable security definer set search_path = public as $$
begin
  if p.id is null or p.archived_at is not null then return 'archived'; end if;
  if p_channel = 'sms' then
    if length(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g')) < 10 then return 'no phone number'; end if;
    if p.sms_opted_out_at is not null then return 'replied STOP to texts'; end if;
    if not p.sms_opt_in and not p_manual then return 'hasn''t agreed to texts'; end if;
  elsif p_channel = 'email' then
    if p.email is null then return 'no email'; end if;
    if p.email_unsubscribed_at is not null and (p_marketing or not p_manual) then return 'unsubscribed from email'; end if;
  elsif p_channel = 'push' then
    if p.user_id is null and not exists (
      select 1 from public.people a where a.household_id = p.household_id and a.household_role = 'adult' and a.user_id is not null)
    then return 'doesn''t use the app'; end if;
  elsif p_channel = 'app' then
    null;
  else
    return 'unknown channel';
  end if;
  return null;
end $$;

-- Marketing texts and pushes wait until quiet hours end (gym time)
create or replace function app.after_quiet(p_gym uuid, p_at timestamptz) returns timestamptz
language plpgsql stable security definer set search_path = public as $$
declare tz text := app.gym_tz(p_gym); qs int := app.rule_num(p_gym, 'quiet_start_hour', 21)::int;
        qe int := app.rule_num(p_gym, 'quiet_end_hour', 8)::int; loc timestamp; h int;
begin
  loc := p_at at time zone tz; h := extract(hour from loc);
  if h >= qs then return ((loc::date + 1) + make_time(qe, 0, 0)) at time zone tz; end if;
  if h < qe then return (loc::date + make_time(qe, 0, 0)) at time zone tz; end if;
  return p_at;
end $$;

-- Queue one message. Returns the activity id. Messages that can't go out are
-- recorded as not_sent with the reason, so the timeline explains it.
create or replace function app.queue_message(p_gym uuid, p_person uuid, p_channel text, p_subject text, p_body text,
  p_marketing boolean default false, p_campaign uuid default null, p_automation uuid default null, p_run uuid default null,
  p_send_at timestamptz default null, p_meta jsonb default '{}'::jsonb, p_manual boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare p public.people; why text; at timestamptz; aid uuid;
begin
  select * into p from public.people where id = p_person and gym_id = p_gym;
  why := app.send_block(p, p_channel, p_marketing, p_manual);
  at := coalesce(p_send_at, now());
  if p_marketing and p_channel in ('sms','push') then at := app.after_quiet(p_gym, at); end if;
  insert into public.activities (gym_id, person_id, kind, subject, body, direction, status, error, send_at, is_marketing,
                                 campaign_id, automation_id, run_id, meta, created_by)
  values (p_gym, p_person, case p_channel when 'sms' then 'text' else p_channel end, p_subject, p_body, 'out',
          case when why is null then 'queued' else 'not_sent' end, why, at, p_marketing,
          p_campaign, p_automation, p_run, coalesce(p_meta, '{}'::jsonb), case when p_manual then app.uid() end)
  returning id into aid;
  return aid;
end $$;

-- Staff sends a message from the inbox / profile
create or replace function public.send_message(p_person uuid, p_channel text, p_body text, p_subject text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid; p public.people; why text; aid uuid;
begin
  select * into p from public.people where id = p_person;
  g := p.gym_id;
  if g is null or not app.is_desk(g) then raise exception 'Not allowed'; end if;
  if nullif(trim(coalesce(p_body, '')), '') is null then return app.blocked('body', 'Type a message first.', null, null); end if;
  if p_channel = 'email' and nullif(trim(coalesce(p_subject, '')), '') is null then p_subject := 'A note from ' || (select name from gyms where id = g); end if;
  why := app.send_block(p, p_channel, false, true);
  if why is not null then
    return app.blocked('channel', initcap(case p_channel when 'sms' then 'text' else p_channel end) || ' can''t go to ' || p.first_name || ': ' || why || '.', null, null);
  end if;
  aid := app.queue_message(g, p_person, p_channel, p_subject, p_body, false, null, null, null, null, '{}'::jsonb, true);
  update public.leads set last_contact_at = now(), updated_at = now() where person_id = p_person;
  if exists (select 1 from leads where person_id = p_person and stage = 'new') then
    perform app.set_lead_stage((select id from leads where person_id = p_person), 'contacted');
  end if;
  return jsonb_build_object('ok', true, 'id', aid);
end $$;

-- ---------------------------------------------------------------------
-- Inbound text (Twilio webhook, called by the app with the service role)
-- ---------------------------------------------------------------------
create or replace function public.receive_sms(p_to text, p_from text, p_body text, p_sid text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid; digits text; p public.people; kw text; aid uuid; action text;
begin
  if not app.is_system() then raise exception 'Not allowed'; end if;
  digits := right(regexp_replace(coalesce(p_from, ''), '\D', '', 'g'), 10);
  select gym_id into g from public.gym_settings
   where right(regexp_replace(coalesce(contact ->> 'sms_number', ''), '\D', '', 'g'), 10) = right(regexp_replace(coalesce(p_to, ''), '\D', '', 'g'), 10)
     and coalesce(contact ->> 'sms_number', '') <> '' limit 1;
  if g is null then
    if (select count(*) from public.gyms) = 1 then select id into g from public.gyms limit 1;
    else return jsonb_build_object('ok', false, 'error', 'unknown number'); end if;
  end if;
  if p_sid is not null and exists (select 1 from public.activities where provider_id = p_sid) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  -- the person: an adult with this number (members first, then leads)
  select * into p from public.people
   where gym_id = g and archived_at is null and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = digits
   order by (status in ('active','trial','past_due','frozen')) desc, (household_role = 'adult') desc, created_at limit 1;
  if p.id is null then
    insert into public.people (gym_id, first_name, last_name, phone, status, source, tags)
    values (g, 'New texter', '(' || substr(digits, 1, 3) || ') ' || substr(digits, 4, 3) || '-' || substr(digits, 7), p_from, 'lead', 'Text message', array['texted in'])
    returning * into p;
  end if;
  kw := upper(regexp_replace(trim(coalesce(p_body, '')), '[^A-Za-z]', '', 'g'));
  if kw in ('STOP','STOPALL','UNSUBSCRIBE','CANCEL','END','QUIT','OPTOUT','REVOKE') then
    perform set_config('app.consent_source', 'Replied ' || kw, true);
    update public.people set sms_opt_in = false, sms_opted_out_at = now() where gym_id = g
      and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = digits;
    action := 'opt_out';
  elsif kw in ('START','UNSTOP','YES','OPTIN') then
    perform set_config('app.consent_source', 'Replied ' || kw, true);
    update public.people set sms_opt_in = true, sms_opted_out_at = null, sms_opt_in_at = now(), sms_opt_in_source = 'Replied ' || kw
      where gym_id = g and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = digits;
    action := 'opt_in';
  elsif kw in ('HELP','INFO') then
    action := 'help';
  end if;
  insert into public.activities (gym_id, person_id, kind, body, direction, status, provider_id, meta)
  values (g, p.id, 'text', coalesce(p_body, ''), 'in', 'received', p_sid,
          case when action is not null then jsonb_build_object('keyword', kw, 'action', action) else '{}'::jsonb end)
  returning id into aid;
  return jsonb_build_object('ok', true, 'gym_id', g, 'person_id', p.id, 'id', aid, 'action', action);
end $$;

-- Delivery receipts from Twilio / Resend
create or replace function public.message_status(p_provider_id text, p_event text, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_system() then raise exception 'Not allowed'; end if;
  update public.activities set
    status = case when p_event in ('delivered') then 'delivered'
                  when p_event in ('failed','undelivered','bounced','complained') then 'failed'
                  else status end,
    delivered_at = case when p_event = 'delivered' then coalesce(delivered_at, now()) else delivered_at end,
    opened_at = case when p_event = 'opened' then coalesce(opened_at, now()) else opened_at end,
    clicked_at = case when p_event = 'clicked' then coalesce(clicked_at, now()) else clicked_at end,
    error = case when p_event in ('failed','undelivered','bounced','complained') then coalesce(p_error, p_event) else error end
  where provider_id = p_provider_id;
  if p_event in ('bounced','complained') then
    perform set_config('app.consent_source', 'Email ' || p_event, true);
    update public.people set email_unsubscribed_at = coalesce(email_unsubscribed_at, now()), email_opt_in = false
     where id in (select person_id from public.activities where provider_id = p_provider_id);
  end if;
end $$;

-- Email unsubscribe link (public page; app calls with the service role)
create or replace function public.unsubscribe(p_token text, p_resubscribe boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.people;
begin
  if not app.is_system() then raise exception 'Not allowed'; end if;
  select * into p from public.people where unsub_token = p_token;
  if p.id is null then return jsonb_build_object('ok', false); end if;
  perform set_config('app.consent_source', case when p_resubscribe then 'Resubscribed from email link' else 'Unsubscribe link' end, true);
  if p_resubscribe then
    update public.people set email_unsubscribed_at = null, email_opt_in = true, email_opt_in_at = now(), email_opt_in_source = 'Resubscribed from email link' where id = p.id;
  else
    update public.people set email_unsubscribed_at = coalesce(email_unsubscribed_at, now()), email_opt_in = false where id = p.id;
  end if;
  return jsonb_build_object('ok', true, 'first_name', p.first_name, 'gym_id', p.gym_id, 'email', p.email);
end $$;

-- ---------------------------------------------------------------------
-- Member app messages (in-app chat with the gym)
-- ---------------------------------------------------------------------
create or replace function public.member_messages(p_limit int default 100)
returns table (id uuid, kind text, direction text, subject text, body text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.kind, a.direction, a.subject, a.body, a.created_at
  from public.activities a
  where a.person_id in (select app.my_person_ids())
    and a.kind in ('text','email','app')
    and (a.direction = 'in' or a.status in ('sent','delivered'))
    and not coalesce((a.meta ->> 'test')::boolean, false)
  order by a.created_at desc limit least(p_limit, 300)
$$;

create or replace function public.member_send(p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.people;
begin
  select * into me from public.people where id in (select app.my_person_ids()) and household_role = 'adult' order by created_at limit 1;
  if me.id is null then raise exception 'Not allowed'; end if;
  if nullif(trim(coalesce(p_body, '')), '') is null then return app.blocked('body', 'Type a message first.', null, null); end if;
  insert into public.activities (gym_id, person_id, kind, body, direction, status)
  values (me.gym_id, me.id, 'app', left(trim(p_body), 2000), 'in', 'received');
  return jsonb_build_object('ok', true, 'gym_id', me.gym_id, 'person_id', me.id);
end $$;

-- ---------------------------------------------------------------------
-- Segments
-- filter keys: status[], lifecycle[], plan_ids[], program, tags_any[], tags_none[],
--   risk[], no_visit_days, visited_within_days, joined_within_days, joined_before_days,
--   birthday_month, lead_stage[], source[], has_kids, has_phone, has_email
-- ---------------------------------------------------------------------
create or replace function app.segment_people(p_gym uuid, f jsonb)
returns table (person_id uuid) language sql stable security definer set search_path = public as $$
  select p.id from public.people p
  left join public.leads l on l.person_id = p.id
  where p.gym_id = p_gym and p.archived_at is null and p.merged_into is null and p.household_role = 'adult'
    and (not f ? 'status'     or p.status    in (select jsonb_array_elements_text(f -> 'status')))
    and (not f ? 'lifecycle'  or p.lifecycle in (select jsonb_array_elements_text(f -> 'lifecycle')))
    and (not f ? 'risk'       or p.risk      in (select jsonb_array_elements_text(f -> 'risk')))
    and (not f ? 'lead_stage' or l.stage     in (select jsonb_array_elements_text(f -> 'lead_stage')))
    and (not f ? 'source'     or coalesce(l.source, p.source) in (select jsonb_array_elements_text(f -> 'source')))
    and (not f ? 'tags_any'   or p.tags && array(select jsonb_array_elements_text(f -> 'tags_any')))
    and (not f ? 'tags_none'  or not (p.tags && array(select jsonb_array_elements_text(f -> 'tags_none'))))
    and (not f ? 'plan_ids' or exists (select 1 from public.memberships m where m.person_id = p.id
           and m.status in ('active','trial','frozen','past_due') and m.plan_id::text in (select jsonb_array_elements_text(f -> 'plan_ids'))))
    and (not f ? 'program' or exists (select 1 from public.memberships m join public.plans pl on pl.id = m.plan_id
           where m.person_id = p.id and m.status in ('active','trial','frozen','past_due')
             and (f ->> 'program') = any(coalesce(pl.allowed_programs, '{}'))))
    and (not f ? 'no_visit_days' or p.last_visit_at is null or p.last_visit_at < now() - make_interval(days => (f ->> 'no_visit_days')::int))
    and (not f ? 'visited_within_days' or p.last_visit_at >= now() - make_interval(days => (f ->> 'visited_within_days')::int))
    and (not f ? 'joined_within_days' or p.joined_on >= current_date - (f ->> 'joined_within_days')::int)
    and (not f ? 'joined_before_days' or p.joined_on < current_date - (f ->> 'joined_before_days')::int)
    and (not f ? 'birthday_month' or extract(month from p.birthday) = (f ->> 'birthday_month')::int)
    and (not f ? 'has_kids' or (f ->> 'has_kids')::boolean = exists (select 1 from public.people k
           where k.household_id = p.household_id and p.household_id is not null and k.household_role = 'child' and k.archived_at is null))
    and (not f ? 'has_phone' or (f ->> 'has_phone')::boolean = (length(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g')) >= 10))
    and (not f ? 'has_email' or (f ->> 'has_email')::boolean = (p.email is not null))
$$;

create or replace function public.segment_preview(p_gym uuid, p_filter jsonb, p_channel text default null, p_limit int default 8)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare total int; reach int; sample jsonb;
begin
  if not app.is_desk(p_gym) then raise exception 'Not allowed'; end if;
  select count(*) into total from app.segment_people(p_gym, coalesce(p_filter, '{}'::jsonb));
  if p_channel is not null then
    select count(*) into reach from app.segment_people(p_gym, coalesce(p_filter, '{}'::jsonb)) s
      join public.people p on p.id = s.person_id where app.send_block(p, p_channel, true) is null;
  end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into sample from (
    select p.id, p.first_name, p.last_name, p.status, p.risk, p.photo_url from app.segment_people(p_gym, coalesce(p_filter, '{}'::jsonb)) s
    join public.people p on p.id = s.person_id order by p.first_name limit p_limit) x;
  return jsonb_build_object('total', total, 'reachable', reach, 'sample', sample);
end $$;

-- ---------------------------------------------------------------------
-- Campaigns
-- ---------------------------------------------------------------------
create or replace function app.enqueue_campaign(p_campaign uuid) returns int
language plpgsql security definer set search_path = public as $$
declare c public.campaigns; n int := 0; r record; f jsonb;
begin
  select * into c from public.campaigns where id = p_campaign for update;
  if c.id is null or c.status not in ('draft','scheduled') then return 0; end if;
  f := coalesce((select filter from public.segments where id = c.segment_id), c.filter, '{}'::jsonb);
  for r in select person_id from app.segment_people(c.gym_id, f) loop
    perform app.queue_message(c.gym_id, r.person_id, c.channel, c.subject, c.body, true, c.id, null, null, null, '{}'::jsonb, false);
    n := n + 1;
  end loop;
  update public.campaigns set status = 'sent', sent_at = now(), recipients = n, filter = f, updated_at = now() where id = c.id;
  return n;
end $$;

create or replace function public.launch_campaign(p_campaign uuid, p_send_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; n int;
begin
  select * into c from public.campaigns where id = p_campaign;
  if c.id is null or not app.is_desk(c.gym_id) then raise exception 'Not allowed'; end if;
  if c.status not in ('draft','scheduled') then return app.blocked('status', 'This campaign was already sent.', null, null); end if;
  if nullif(trim(c.body), '') is null then return app.blocked('body', 'Write the message first.', null, null); end if;
  if c.channel = 'email' and nullif(trim(coalesce(c.subject, '')), '') is null then return app.blocked('subject', 'Add an email subject.', null, null); end if;
  if c.segment_id is null and c.filter = '{}'::jsonb then return app.blocked('segment', 'Pick who it goes to.', null, null); end if;
  if p_send_at is not null and p_send_at > now() + interval '2 minutes' then
    update public.campaigns set status = 'scheduled', send_at = p_send_at, updated_at = now() where id = c.id;
    return jsonb_build_object('ok', true, 'scheduled', p_send_at);
  end if;
  n := app.enqueue_campaign(c.id);
  return jsonb_build_object('ok', true, 'recipients', n);
end $$;

create or replace function public.campaign_test(p_campaign uuid, p_person uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.campaigns; aid uuid; why text; p public.people;
begin
  select * into c from public.campaigns where id = p_campaign;
  if c.id is null or not app.is_desk(c.gym_id) then raise exception 'Not allowed'; end if;
  select * into p from public.people where id = p_person and gym_id = c.gym_id;
  why := app.send_block(p, c.channel, false, true);
  if why is not null then return app.blocked('test', 'Test can''t go to ' || coalesce(p.first_name, 'them') || ': ' || why || '.', null, null); end if;
  aid := app.queue_message(c.gym_id, p_person, c.channel, case when c.channel = 'email' then '[Test] ' || coalesce(c.subject, '') else c.subject end,
                           c.body, false, null, null, null, null, jsonb_build_object('test', true, 'campaign', c.id), true);
  return jsonb_build_object('ok', true, 'id', aid);
end $$;

create or replace function public.campaign_stats(p_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.campaigns; v_out jsonb;
begin
  select * into c from public.campaigns where id = p_campaign;
  if c.id is null or not app.is_desk(c.gym_id) then raise exception 'Not allowed'; end if;
  select jsonb_build_object(
    'recipients', count(*),
    'queued', count(*) filter (where a.status = 'queued'),
    'sent', count(*) filter (where a.status in ('sent','delivered')),
    'delivered', count(*) filter (where a.status = 'delivered' or a.delivered_at is not null),
    'failed', count(*) filter (where a.status = 'failed'),
    'not_sent', count(*) filter (where a.status = 'not_sent'),
    'opened', count(*) filter (where a.opened_at is not null),
    'clicked', count(*) filter (where a.clicked_at is not null),
    'replied', count(*) filter (where exists (select 1 from public.activities r where r.person_id = a.person_id and r.direction = 'in'
                 and r.kind in ('text','email','app') and r.created_at > a.created_at and r.created_at < a.created_at + interval '3 days')),
    'unsubscribed', count(*) filter (where exists (select 1 from public.consent_events e where e.person_id = a.person_id and e.action = 'opt_out'
                 and e.created_at > a.created_at and e.created_at < a.created_at + interval '7 days')),
    'not_sent_reasons', coalesce((select jsonb_object_agg(error, n) from (select error, count(*) n from public.activities
                 where campaign_id = c.id and status = 'not_sent' group by error) x), '{}'::jsonb))
  into v_out from public.activities a where a.campaign_id = c.id;
  return v_out;
end $$;

-- ---------------------------------------------------------------------
-- Automations
-- triggers: lead_created, intro_no_show, lead_lost, member_joined, risk_yellow, risk_red,
--   class_milestone, anniversary, birthday, payment_failed, pack_low, pack_expiring,
--   member_cancelled, tag_added (trigger_config.tag)
-- steps: {type:'wait', days|hours|minutes}
--        {type:'if', check, value?, days?, count?}   stops the run when false
--        {type:'send', channel:'sms'|'email'|'push'|'app', subject?, body}
--        {type:'task', title, assign:'owner'|'managers'|'coach'|'lead_owner', due_days?}
--        {type:'tag', add?|remove?}  {type:'stage', stage}  {type:'notify', to, body}
-- ---------------------------------------------------------------------
create or replace function app.enroll(p_gym uuid, p_trigger text, p_person uuid, p_dedupe text default '', p_ctx jsonb default '{}'::jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if exists (select 1 from public.people where id = p_person and (is_sample or archived_at is not null)) then return 0; end if;
  insert into public.automation_runs (gym_id, automation_id, person_id, dedupe_key, context, next_at)
  select p_gym, a.id, p_person, coalesce(p_dedupe, ''), coalesce(p_ctx, '{}'::jsonb), now()
  from public.automations a
  where a.gym_id = p_gym and a.enabled and a.trigger = p_trigger
    and (p_trigger <> 'tag_added' or a.trigger_config ->> 'tag' = p_ctx ->> 'tag')
    and (p_trigger <> 'class_milestone' or coalesce(a.trigger_config -> 'counts', '[10,50,100,250]'::jsonb) @> to_jsonb((p_ctx ->> 'milestone')::int))
  on conflict (automation_id, person_id, dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function app.automation_check(r public.automation_runs, s jsonb) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare p public.people; l public.leads; ok boolean; chk text := s ->> 'check';
begin
  select * into p from public.people where id = r.person_id;
  select * into l from public.leads where person_id = r.person_id;
  ok := case chk
    when 'no_intro_booked' then not exists (select 1 from public.appointments a where a.person_id = p.id and a.kind = 'intro'
           and a.status in ('booked','attended') and a.created_at >= r.started_at - interval '1 hour')
    when 'still_lead' then p.status in ('lead','trial') and coalesce(l.stage, 'new') not in ('won','lost')
    when 'still_lost' then l.stage = 'lost' and p.status in ('lead','former','cancelled')
    when 'still_member' then p.status in ('active','trial','frozen','past_due')
    when 'still_cancelled' then p.status in ('cancelled','former')
    when 'still_past_due' then p.status = 'past_due'
    when 'foundations_pending' then p.foundations_status = 'required'
    when 'visits_at_least' then (select count(*) from public.check_ins c where c.person_id = p.id
           and c.checked_in_at >= now() - make_interval(days => coalesce((s ->> 'days')::int, 30))) >= coalesce((s ->> 'count')::int, 8)
    when 'no_visit_days' then p.last_visit_at is null or p.last_visit_at < now() - make_interval(days => coalesce((s ->> 'days')::int, 7))
    when 'risk_is' then p.risk = coalesce(s ->> 'value', 'red')
    when 'has_tag' then (s ->> 'value') = any(p.tags)
    when 'not_tag' then not ((s ->> 'value') = any(p.tags))
    when 'pack_low' then exists (select 1 from public.memberships m where m.person_id = p.id and m.status = 'active' and m.classes_remaining <= 2)
    else true end;
  if r.is_test then
    -- fast-forward tests show the whole path: every check passes, and the log says it was assumed
    return true;
  end if;
  return coalesce(ok, false);
end $$;

create or replace function app.check_label(s jsonb) returns text language sql immutable as $$
  select case s ->> 'check'
    when 'no_intro_booked' then 'they still haven''t booked an intro'
    when 'still_lead' then 'they''re still a lead'
    when 'still_lost' then 'the lead is still lost'
    when 'still_member' then 'they''re still a member'
    when 'still_cancelled' then 'they haven''t come back'
    when 'still_past_due' then 'the payment is still failing'
    when 'foundations_pending' then 'Foundations isn''t done yet'
    when 'visits_at_least' then 'they came ' || coalesce(s ->> 'count', '8') || '+ times in ' || coalesce(s ->> 'days', '30') || ' days'
    when 'no_visit_days' then 'no visit in ' || coalesce(s ->> 'days', '7') || ' days'
    when 'risk_is' then 'their risk is still ' || coalesce(s ->> 'value', 'red')
    when 'has_tag' then 'they have the tag "' || coalesce(s ->> 'value', '') || '"'
    when 'not_tag' then 'they don''t have the tag "' || coalesce(s ->> 'value', '') || '"'
    when 'pack_low' then 'their pack is still low'
    else coalesce(s ->> 'check', 'condition') end
$$;

-- Staff user to give a task / alert to
create or replace function app.staff_for(p_gym uuid, p_person uuid, p_who text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare u uuid;
begin
  if p_who = 'lead_owner' then select owner_user_id into u from public.leads where person_id = p_person; end if;
  if p_who = 'coach' and u is null then
    select gu.user_id into u from public.check_ins c join public.class_sessions s on s.id = c.session_id
      join public.gym_users gu on gu.gym_id = p_gym and gu.person_id = any(s.coach_ids) and gu.role in ('coach','manager','owner')
      where c.person_id = p_person order by c.checked_in_at desc limit 1;
  end if;
  if u is null and p_who in ('managers','coach','lead_owner') then
    select user_id into u from public.gym_users where gym_id = p_gym and role = 'manager' order by created_at limit 1;
  end if;
  if u is null then select user_id into u from public.gym_users where gym_id = p_gym and role = 'owner' order by created_at limit 1; end if;
  return u;
end $$;

-- Advance one run as far as it can go now. Returns the new status.
create or replace function app.advance_run(p_run uuid) returns text
language plpgsql security definer set search_path = public as $$
declare r public.automation_runs; a public.automations; s jsonb; steps jsonb; n int; p public.people;
        mins numeric; did text; aid uuid; who uuid; guard int := 0; sp uuid; tz text;
begin
  select * into r from public.automation_runs where id = p_run for update skip locked;
  if r.id is null or r.status <> 'active' then return coalesce(r.status, 'missing'); end if;
  select * into a from public.automations where id = r.automation_id;
  select * into p from public.people where id = r.person_id;
  if (not a.enabled and not r.is_test) or p.archived_at is not null then
    update public.automation_runs set status = 'stopped', finished_at = now(),
      log = log || jsonb_build_object('at', now(), 'day', r.sim_day, 'did', case when p.archived_at is not null then 'Stopped: person archived' else 'Stopped: automation turned off' end)
    where id = r.id;
    return 'stopped';
  end if;
  steps := a.steps; n := jsonb_array_length(steps);
  tz := app.gym_tz(r.gym_id);
  loop
    guard := guard + 1;
    if r.step >= n or guard > 50 then
      update public.automation_runs set status = 'done', finished_at = now(), step = r.step, sim_day = r.sim_day, log = r.log || jsonb_build_object('at', now(), 'day', r.sim_day, 'did', 'Finished') where id = r.id;
      return 'done';
    end if;
    s := steps -> r.step;
    did := null;
    case s ->> 'type'
      when 'wait' then
        mins := coalesce((s ->> 'days')::numeric, 0) * 1440 + coalesce((s ->> 'hours')::numeric, 0) * 60 + coalesce((s ->> 'minutes')::numeric, 0);
        r.step := r.step + 1;
        r.sim_day := r.sim_day + mins / 1440;
        if r.is_test then
          r.log := r.log || jsonb_build_object('at', now(), 'day', r.sim_day, 'did', 'Waited ' || app.wait_label(s) || ' (skipped in test)');
          continue;
        end if;
        update public.automation_runs set step = r.step, sim_day = r.sim_day, next_at = now() + make_interval(mins => mins::int),
          log = r.log || jsonb_build_object('at', now(), 'day', r.sim_day - mins / 1440, 'did', 'Waiting ' || app.wait_label(s))
        where id = r.id;
        return 'active';
      when 'if' then
        if not app.automation_check(r, s) then
          update public.automation_runs set status = 'done', finished_at = now(), step = r.step, sim_day = r.sim_day,
            log = r.log || jsonb_build_object('at', now(), 'day', r.sim_day, 'did', 'Stopped: not true that ' || app.check_label(s)) where id = r.id;
          return 'done';
        end if;
        did := 'Checked: ' || app.check_label(s) || case when r.is_test then ' (assumed true in test)' else '' end;
      when 'send' then
        aid := app.queue_message(r.gym_id, r.person_id, s ->> 'channel', s ->> 'subject', s ->> 'body', a.is_marketing,
                 null, a.id, r.id, null, jsonb_build_object('auto', true, 'automation', a.name, 'ctx', r.context, 'test', r.is_test), false);
        did := 'Sent ' || case s ->> 'channel' when 'sms' then 'text' when 'email' then 'email' when 'push' then 'push' else 'app message' end
               || coalesce(': ' || nullif(s ->> 'subject', ''), '') || case when (select status from activities where id = aid) = 'not_sent'
               then ' (not sent: ' || (select error from activities where id = aid) || ')' else '' end;
      when 'task' then
        who := app.staff_for(r.gym_id, r.person_id, coalesce(s ->> 'assign', 'owner'));
        insert into public.activities (gym_id, person_id, kind, body, due_at, assigned_to, task_type, automation_id, run_id, meta)
        values (r.gym_id, r.person_id, 'task', coalesce(s ->> 'title', 'Follow up'),
                (((now() at time zone tz)::date + coalesce((s ->> 'due_days')::int, 0)) + time '09:00') at time zone tz,
                who, 'automation', a.id, r.id, jsonb_build_object('automation', a.name, 'test', r.is_test));
        did := 'Task: ' || coalesce(s ->> 'title', 'Follow up');
      when 'tag' then
        if nullif(s ->> 'add', '') is not null then
          update public.people set tags = array(select distinct unnest(tags || array[s ->> 'add'])) where id = r.person_id;
          did := 'Added tag "' || (s ->> 'add') || '"';
        end if;
        if nullif(s ->> 'remove', '') is not null then
          update public.people set tags = array_remove(tags, s ->> 'remove') where id = r.person_id;
          did := coalesce(did || '; ', '') || 'Removed tag "' || (s ->> 'remove') || '"';
        end if;
      when 'stage' then
        perform app.set_lead_stage((select id from leads where person_id = r.person_id), s ->> 'stage');
        did := 'Moved lead to ' || app.stage_name(r.gym_id, s ->> 'stage');
      when 'notify' then
        who := app.staff_for(r.gym_id, r.person_id, coalesce(s ->> 'to', 'owner'));
        select person_id into sp from public.gym_users where gym_id = r.gym_id and user_id = who;
        if sp is not null then
          perform app.notify(r.gym_id, sp, 'staff_alert', a.name || ': ' || p.first_name || ' ' || p.last_name,
                             coalesce(s ->> 'body', ''), '/admin/people/' || p.id, array['push']);
        end if;
        did := 'Alerted staff';
      else
        did := 'Skipped unknown step';
    end case;
    r.step := r.step + 1;
    r.log := r.log || jsonb_build_object('at', now(), 'day', r.sim_day, 'did', did);
    update public.automation_runs set step = r.step, log = r.log, sim_day = r.sim_day where id = r.id;
  end loop;
end $$;

create or replace function app.wait_label(s jsonb) returns text language sql immutable as $$
  select case
    when coalesce((s ->> 'days')::numeric, 0) > 0 then (s ->> 'days') || case when (s ->> 'days')::numeric = 1 then ' day' else ' days' end
    when coalesce((s ->> 'hours')::numeric, 0) > 0 then (s ->> 'hours') || case when (s ->> 'hours')::numeric = 1 then ' hour' else ' hours' end
    else coalesce(s ->> 'minutes', '0') || ' minutes' end
$$;

create or replace function public.automation_tick(p_gym uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not (app.is_system() or app.is_staff(p_gym)) then raise exception 'Not allowed'; end if;
  for r in select id from public.automation_runs where gym_id = p_gym and status = 'active' and next_at <= now() and not is_test
           order by next_at limit 500 loop
    perform app.advance_run(r.id); n := n + 1;
  end loop;
  return n;
end $$;

-- Fast-forward test: runs every step right now on one person, skipping waits.
create or replace function public.test_automation(p_automation uuid, p_person uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.automations; rid uuid; r public.automation_runs;
begin
  select * into a from public.automations where id = p_automation;
  if a.id is null or not app.is_admin(a.gym_id) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.people where id = p_person and gym_id = a.gym_id) then raise exception 'Unknown person'; end if;
  insert into public.automation_runs (gym_id, automation_id, person_id, dedupe_key, is_test, context)
  values (a.gym_id, a.id, p_person, 'test:' || gen_random_uuid(), true,
          jsonb_build_object('milestone', 50, 'years', 1, 'test', true))
  returning id into rid;
  perform app.advance_run(rid);
  select * into r from public.automation_runs where id = rid;
  return jsonb_build_object('ok', true, 'run_id', rid, 'status', r.status, 'log', r.log);
end $$;

-- ---------------------------------------------------------------------
-- Trigger hooks: life events enroll people in automations
-- ---------------------------------------------------------------------
create or replace function app.auto_people_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare t text; tz text := app.gym_tz(new.gym_id); d text := to_char(now() at time zone app.gym_tz(new.gym_id), 'YYYY-MM-DD');
begin
  if new.is_sample then return null; end if;
  if new.status is distinct from old.status then
    if new.status = 'active' and old.status in ('lead','trial') then perform app.enroll(new.gym_id, 'member_joined', new.id, 'joined:' || d); end if;
    if new.status = 'active' and old.status in ('cancelled','former') then perform app.enroll(new.gym_id, 'member_joined', new.id, 'rejoined:' || d); end if;
    if new.status = 'cancelled' then perform app.enroll(new.gym_id, 'member_cancelled', new.id, 'cancelled:' || d); end if;
    if new.status = 'past_due' then perform app.enroll(new.gym_id, 'payment_failed', new.id, 'past_due:' || d); end if;
  end if;
  if new.risk is distinct from old.risk and new.status in ('active','trial','past_due') then
    if new.risk = 'yellow' then perform app.enroll(new.gym_id, 'risk_yellow', new.id, 'yellow:' || d); end if;
    if new.risk = 'red' then perform app.enroll(new.gym_id, 'risk_red', new.id, 'red:' || d); end if;
  end if;
  if new.tags is distinct from old.tags then
    foreach t in array (select coalesce(array_agg(x), '{}') from unnest(new.tags) x where not (x = any(old.tags))) loop
      perform app.enroll(new.gym_id, 'tag_added', new.id, 'tag:' || t || ':' || d, jsonb_build_object('tag', t));
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists people_automations on public.people;
create trigger people_automations after update of status, risk, tags on public.people
  for each row execute function app.auto_people_changed();

create or replace function app.auto_lead_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_sample then return null; end if;
  if tg_op = 'INSERT' then
    perform app.enroll(new.gym_id, 'lead_created', new.person_id, 'lead:' || new.id);
  elsif new.stage = 'lost' and old.stage is distinct from 'lost' then
    perform app.enroll(new.gym_id, 'lead_lost', new.person_id, 'lost:' || to_char(now(), 'YYYY-MM-DD'));
  elsif new.stage = 'new' and old.stage in ('lost','no_show') then
    perform app.enroll(new.gym_id, 'lead_created', new.person_id, 'lead_again:' || to_char(now(), 'YYYY-MM-DD'));
  end if;
  return null;
end $$;
drop trigger if exists leads_automations on public.leads;
create trigger leads_automations after insert or update of stage on public.leads
  for each row execute function app.auto_lead_changed();

create or replace function app.auto_appointment_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'intro' and new.status = 'no_show' and old.status is distinct from 'no_show' and not new.is_sample then
    perform app.enroll(new.gym_id, 'intro_no_show', new.person_id, 'noshow:' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists appointments_automations on public.appointments;
create trigger appointments_automations after update of status on public.appointments
  for each row execute function app.auto_appointment_changed();

create or replace function app.auto_checkin() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if new.is_sample then return null; end if;
  select count(*) into n from public.check_ins where person_id = new.person_id;
  if n in (10, 25, 50, 100, 150, 200, 250, 300, 500, 750, 1000) then
    perform app.enroll(new.gym_id, 'class_milestone', new.person_id, 'classes:' || n, jsonb_build_object('milestone', n));
  end if;
  return null;
end $$;
drop trigger if exists checkins_automations on public.check_ins;
create trigger checkins_automations after insert on public.check_ins
  for each row execute function app.auto_checkin();

create or replace function app.auto_pack_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_sample then return null; end if;
  if new.classes_remaining = 2 and coalesce(old.classes_remaining, 99) > 2 and new.status = 'active' then
    perform app.enroll(new.gym_id, 'pack_low', new.person_id, 'pack_low:' || new.id, jsonb_build_object('membership_id', new.id, 'left', 2));
  end if;
  return null;
end $$;
drop trigger if exists memberships_automations on public.memberships;
create trigger memberships_automations after update of classes_remaining on public.memberships
  for each row execute function app.auto_pack_changed();

-- Daily scans (birthdays, anniversaries, packs expiring), from 9 AM gym time
create or replace function app.auto_daily(p_gym uuid) returns int
language plpgsql security definer set search_path = public as $$
declare tz text := app.gym_tz(p_gym); today date; n int := 0; r record;
begin
  today := (now() at time zone tz)::date;
  if extract(hour from now() at time zone tz) < 9 then return 0; end if;
  if not exists (select 1 from public.automations where gym_id = p_gym and enabled and trigger in ('birthday','anniversary','pack_expiring')) then return 0; end if;
  for r in select id from public.people where gym_id = p_gym and archived_at is null and not is_sample and birthday is not null
             and extract(month from birthday) = extract(month from today) and extract(day from birthday) = extract(day from today) loop
    n := n + app.enroll(p_gym, 'birthday', r.id, 'bday:' || extract(year from today));
  end loop;
  for r in select id, joined_on from public.people where gym_id = p_gym and archived_at is null and not is_sample
             and status in ('active','trial','frozen','past_due') and joined_on is not null and joined_on < today - 300
             and extract(month from joined_on) = extract(month from today) and extract(day from joined_on) = extract(day from today) loop
    n := n + app.enroll(p_gym, 'anniversary', r.id, 'anniv:' || extract(year from today),
                        jsonb_build_object('years', extract(year from today) - extract(year from r.joined_on)));
  end loop;
  for r in select m.id, m.person_id, m.end_date, m.classes_remaining from public.memberships m join public.plans pl on pl.id = m.plan_id
             where m.gym_id = p_gym and m.status = 'active' and pl.kind = 'pack' and not m.is_sample and m.end_date = today + 7 loop
    n := n + app.enroll(p_gym, 'pack_expiring', r.person_id, 'pack_exp:' || r.id,
                        jsonb_build_object('membership_id', r.id, 'left', r.classes_remaining, 'ends', r.end_date));
  end loop;
  return n;
end $$;

-- crm_tick (every 5 min): Phase 4 work + scheduled campaigns + automations
create or replace function public.crm_tick(p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; m int; c record; camp int := 0; runs int; daily int;
begin
  if not (app.is_staff(p_gym) or app.is_system()) then raise exception 'Not allowed'; end if;
  n := public.mark_intro_no_shows(p_gym);
  update public.people set lifecycle = app.lifecycle_of(status, risk, joined_on)
  where gym_id = p_gym and lifecycle is distinct from app.lifecycle_of(status, risk, joined_on);
  get diagnostics m = row_count;
  for c in select id from public.campaigns where gym_id = p_gym and status = 'scheduled' and send_at <= now() loop
    perform app.enqueue_campaign(c.id); camp := camp + 1;
  end loop;
  daily := app.auto_daily(p_gym);
  runs := public.automation_tick(p_gym);
  return jsonb_build_object('intro_no_shows', n, 'lifecycle_changed', m, 'campaigns', camp, 'enrolled_daily', daily, 'runs', runs);
end $$;

-- ---------------------------------------------------------------------
-- Landing pages + events
-- ---------------------------------------------------------------------
-- Public form on a landing page (the app calls it with the service role)
create or replace function public.submit_landing(p_page uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pg public.landing_pages; ev public.events; r jsonb; pid uuid; inviter uuid; used int; taken int; tok text; d jsonb;
begin
  if not app.is_system() then raise exception 'Not allowed'; end if;
  select * into pg from public.landing_pages where id = p_page and is_active;
  if pg.id is null then return app.blocked('page', 'This page isn''t taking sign-ups right now.', null, null); end if;
  if pg.event_id is not null then
    select * into ev from public.events where id = pg.event_id;
    if ev.id is null or not ev.is_active or ev.ends_on < (now() at time zone app.gym_tz(pg.gym_id))::date then
      return app.blocked('event', 'Sign-ups for this event are closed.', null, null);
    end if;
    select count(*) into taken from public.event_guests where event_id = ev.id;
    if ev.capacity is not null and taken >= ev.capacity then
      return app.blocked('full', 'Sorry, this event is full.', null, null);
    end if;
  end if;
  d := p_data || jsonb_build_object('source', coalesce(nullif(p_data ->> 'source', ''), pg.title),
                                    'interest', coalesce(nullif(p_data ->> 'interest', ''), pg.interest),
                                    'consent_source', 'Landing page: ' || pg.title);
  r := public.submit_lead(pg.gym_id, d);
  if r ? 'blocked' or not coalesce((r ->> 'ok')::boolean, false) then return r; end if;
  pid := (r ->> 'person_id')::uuid;
  if nullif(pg.tag, '') is not null or nullif(ev.tag, '') is not null then
    update public.people set tags = array(select distinct x from unnest(tags || array_remove(array[nullif(pg.tag, ''), nullif(ev.tag, '')], null)) x)
    where id = pid;
  end if;
  if ev.id is not null then
    inviter := (r ->> 'referrer_id')::uuid;
    if inviter is null and nullif(p_data ->> 'ref', '') is not null then
      select id into inviter from public.people where gym_id = pg.gym_id and referral_code = upper(trim(p_data ->> 'ref'));
    end if;
    if inviter is not null then
      select count(*) into used from public.event_guests where event_id = ev.id and invited_by = inviter;
      if used >= ev.guest_passes then inviter := null; end if;
    end if;
    insert into public.event_guests (gym_id, event_id, person_id, invited_by)
    values (pg.gym_id, ev.id, pid, inviter)
    on conflict (event_id, person_id) do update set invited_by = coalesce(event_guests.invited_by, excluded.invited_by)
    returning waiver_token into tok;
    if inviter is not null then
      update public.leads set referrer_person_id = coalesce(referrer_person_id, inviter) where person_id = pid;
    end if;
    perform app.log_activity(pg.gym_id, pid, 'system', 'Signed up for ' || ev.name
      || coalesce(' (invited by ' || (select first_name || ' ' || last_name from people where id = inviter) || ')', ''),
      jsonb_build_object('type', 'event', 'event_id', ev.id, 'invited_by', inviter));
  end if;
  return r || jsonb_build_object('waiver_token', tok, 'event_id', ev.id,
    'waiver_needed', tok is not null and not exists (select 1 from public.people_waiver_status w where w.person_id = pid and w.waiver_status = 'current'));
end $$;

-- Member app: events I can invite friends to
create or replace function public.member_events()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.people;
begin
  select * into me from public.people where id in (select app.my_person_ids()) and household_role = 'adult' order by created_at limit 1;
  if me.id is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'description', e.description, 'starts_on', e.starts_on, 'ends_on', e.ends_on,
      'guest_passes', e.guest_passes, 'page_slug', (select slug from landing_pages where event_id = e.id and is_active order by created_at limit 1),
      'used', (select count(*) from event_guests g where g.event_id = e.id and g.invited_by = me.id),
      'guests', coalesce((select jsonb_agg(jsonb_build_object('first_name', p.first_name, 'waiver', g.waiver_signed_at is not null, 'came', g.attended_at is not null))
                 from event_guests g join people p on p.id = g.person_id where g.event_id = e.id and g.invited_by = me.id), '[]'::jsonb),
      'referral_code', me.referral_code) order by e.starts_on)
    from public.events e where e.gym_id = me.gym_id and e.is_active and e.ends_on >= (now() at time zone app.gym_tz(e.gym_id))::date), '[]'::jsonb);
end $$;

create or replace function public.event_stats(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or not app.is_desk(e.gym_id) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'guests', (select count(*) from event_guests where event_id = e.id),
    'invited', (select count(*) from event_guests where event_id = e.id and invited_by is not null),
    'waivers', (select count(*) from event_guests where event_id = e.id and waiver_signed_at is not null),
    'came', (select count(*) from event_guests where event_id = e.id and attended_at is not null),
    'joined', (select count(*) from event_guests g join people p on p.id = g.person_id where g.event_id = e.id and p.status in ('active','trial')),
    'top_inviters', coalesce((select jsonb_agg(x) from (select p.id, p.first_name, p.last_name, count(*) n from event_guests g join people p on p.id = g.invited_by
        where g.event_id = e.id group by p.id order by n desc limit 5) x), '[]'::jsonb));
end $$;

-- mark guest waiver signed (public waiver page; service role)
create or replace function public.guest_for_token(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g public.event_guests; p public.people; e public.events;
begin
  if not app.is_system() then raise exception 'Not allowed'; end if;
  select * into g from public.event_guests where waiver_token = p_token;
  if g.id is null then return null; end if;
  select * into p from public.people where id = g.person_id;
  select * into e from public.events where id = g.event_id;
  return jsonb_build_object('guest_id', g.id, 'gym_id', g.gym_id, 'person_id', p.id, 'first_name', p.first_name, 'last_name', p.last_name,
    'birthday', p.birthday, 'event', e.name, 'signed', g.waiver_signed_at is not null);
end $$;

-- check-in of an event guest also marks attendance
create or replace function app.guest_attended() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.event_guests g set attended_at = coalesce(g.attended_at, new.checked_in_at)
  from public.events e where e.id = g.event_id and g.person_id = new.person_id
    and (new.checked_in_at at time zone app.gym_tz(e.gym_id))::date between e.starts_on and e.ends_on;
  return null;
end $$;
drop trigger if exists checkins_guest on public.check_ins;
create trigger checkins_guest after insert on public.check_ins for each row execute function app.guest_attended();

create or replace function app.guest_waiver_signed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.event_guests set waiver_signed_at = coalesce(waiver_signed_at, new.signed_at) where person_id = new.person_id;
  return null;
end $$;
drop trigger if exists waivers_guest on public.waiver_signatures;
create trigger waivers_guest after insert on public.waiver_signatures for each row execute function app.guest_waiver_signed();

-- ---------------------------------------------------------------------
-- Message stats for the Marketing dashboard (12 weeks)
-- ---------------------------------------------------------------------
create or replace function public.comms_series(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tz text; wk0 date;
begin
  if not app.is_desk(p_gym) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(p_gym);
  wk0 := date_trunc('week', (now() at time zone tz)::date)::date;
  return (
    select jsonb_agg(jsonb_build_object('start', w,
      'sent', (select count(*) from activities a where a.gym_id = p_gym and a.direction = 'out' and a.kind in ('text','email','push','app')
                 and a.status in ('sent','delivered') and (a.created_at at time zone tz)::date >= w and (a.created_at at time zone tz)::date < w + 7),
      'delivered', (select count(*) from activities a where a.gym_id = p_gym and a.direction = 'out' and a.status = 'delivered'
                 and (a.created_at at time zone tz)::date >= w and (a.created_at at time zone tz)::date < w + 7),
      'emails', (select count(*) from activities a where a.gym_id = p_gym and a.direction = 'out' and a.kind = 'email' and a.status in ('sent','delivered')
                 and (a.created_at at time zone tz)::date >= w and (a.created_at at time zone tz)::date < w + 7),
      'opened', (select count(*) from activities a where a.gym_id = p_gym and a.kind = 'email' and a.opened_at is not null
                 and (a.created_at at time zone tz)::date >= w and (a.created_at at time zone tz)::date < w + 7),
      'replies', (select count(*) from activities a where a.gym_id = p_gym and a.direction = 'in' and a.kind in ('text','email','app')
                 and (a.created_at at time zone tz)::date >= w and (a.created_at at time zone tz)::date < w + 7),
      'optouts', (select count(*) from consent_events e where e.gym_id = p_gym and e.action = 'opt_out'
                 and (e.created_at at time zone tz)::date >= w and (e.created_at at time zone tz)::date < w + 7)
    ) order by w)
    from (select (wk0 - 7 * g)::date as w from generate_series(0, 11) g) x
  );
end $$;

-- ---------------------------------------------------------------------
-- Defaults per gym: saved replies, segments, pre-built automations (OFF),
-- Bring-a-Friend Week event + page (inactive)
-- ---------------------------------------------------------------------
create or replace function app.ensure_comms_setup(p_gym uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ev uuid; tz text := app.gym_tz(p_gym); today date;
begin
  today := (now() at time zone tz)::date;
  if not exists (select 1 from public.saved_replies where gym_id = p_gym) then
    insert into public.saved_replies (gym_id, title, body, sort_order) values
      (p_gym, 'Book an intro', 'Hi {first_name}! The easiest way to start is a free intro with a coach. Pick a time here: {book_intro_link}', 1),
      (p_gym, 'Update card', 'Hi {first_name}, your last payment didn''t go through. You can update your card here: {update_card_link}', 2),
      (p_gym, 'Next class', 'You''re all set, {first_name}! Your next class: {next_class}. See you there!', 3),
      (p_gym, 'Bring a friend', 'Know someone who''d love it here? Send them your link: {referral_link}', 4),
      (p_gym, 'Thanks!', 'Thanks {first_name}! Let us know if there''s anything else we can help with.', 5);
  end if;
  if not exists (select 1 from public.segments where gym_id = p_gym) then
    insert into public.segments (gym_id, name, filter) values
      (p_gym, 'Active members who haven''t visited in 10 days', '{"status":["active"],"no_visit_days":10}'),
      (p_gym, 'All active members', '{"status":["active","trial"]}'),
      (p_gym, 'Open leads', '{"status":["lead"],"lead_stage":["new","contacted","intro_booked","intro_showed","offer_made","no_show"]}'),
      (p_gym, 'Former members', '{"status":["cancelled","former"]}'),
      (p_gym, 'Parents (kids in household)', '{"status":["active","trial"],"has_kids":true}');
  end if;

  insert into public.automations (gym_id, key, name, description, trigger, steps, is_marketing, sort_order) values
  (p_gym, 'lead_nurture', 'New lead nurture', 'Day 1, 3, 7 and 14 follow-ups for leads who haven''t booked an intro. Stops as soon as they book.', 'lead_created', $j$[
    {"type":"wait","days":1},{"type":"if","check":"no_intro_booked"},{"type":"if","check":"still_lead"},
    {"type":"send","channel":"sms","body":"Hi {first_name}, it's {staff_name} at {gym_name}. Still thinking about a free intro? Grab a time that works: {book_intro_link}"},
    {"type":"wait","days":2},{"type":"if","check":"no_intro_booked"},{"type":"if","check":"still_lead"},
    {"type":"send","channel":"email","subject":"What to expect at your first visit","body":"Hi {first_name},\n\nNew to CrossFit? Perfect. Your free intro is 30 minutes with a coach: we talk about your goals, move a little and find the right starting point. No experience needed.\n\nPick a time: {book_intro_link}\n\n{staff_name}\n{gym_name}"},
    {"type":"wait","days":4},{"type":"if","check":"no_intro_booked"},{"type":"if","check":"still_lead"},
    {"type":"send","channel":"sms","body":"Hey {first_name}, quick one: what's the main thing you want to work on? Reply here and I'll point you to the right class. - {staff_name}"},
    {"type":"wait","days":7},{"type":"if","check":"no_intro_booked"},{"type":"if","check":"still_lead"},
    {"type":"send","channel":"email","subject":"Still here when you're ready","body":"Hi {first_name},\n\nNo pressure at all. Whenever you're ready, your free intro is one click away: {book_intro_link}\n\n{gym_name}"},
    {"type":"task","title":"Last try: call this lead","assign":"lead_owner"}]$j$::jsonb, true, 10),
  (p_gym, 'intro_rebook', 'Intro no-show rebook', 'After a missed intro (the instant "sorry we missed you" text is under Leads > automatic messages): a rebook nudge on day 2 and a call task on day 5. Intro reminders also live there.', 'intro_no_show', $j$[
    {"type":"wait","days":2},{"type":"if","check":"no_intro_booked"},
    {"type":"send","channel":"sms","body":"Hi {first_name}, life gets busy! Want to pick a new time for your free intro? {book_intro_link}"},
    {"type":"wait","days":3},{"type":"if","check":"no_intro_booked"},
    {"type":"task","title":"Call to rebook their missed intro","assign":"lead_owner"}]$j$::jsonb, false, 20),
  (p_gym, 'onboarding', 'New member onboarding', 'Welcome, Foundations reminder, day 7 / 14 / 30 check-ins and a Google review ask at day 30 if they''re coming regularly.', 'member_joined', $j$[
    {"type":"send","channel":"email","subject":"Welcome to {gym_name}!","body":"Hi {first_name},\n\nWelcome to the family! A few things to know:\n\n- Book classes in the app: {app_link}\n- Your next class: {next_class}\n- Questions? Just reply to this email or text us.\n\nSee you soon!\n{gym_name}"},
    {"type":"wait","days":1},{"type":"if","check":"foundations_pending"},
    {"type":"send","channel":"sms","body":"Hi {first_name}! Your first step is Foundations. Book your sessions in the app: {app_link}"},
    {"type":"wait","days":6},{"type":"if","check":"still_member"},
    {"type":"send","channel":"sms","body":"Hey {first_name}, one week in! How are you feeling? Anything we can help with?"},
    {"type":"wait","days":7},{"type":"if","check":"still_member"},
    {"type":"send","channel":"app","body":"Two weeks in, {first_name}! Proud of you. Keep stacking those classes."},
    {"type":"wait","days":16},{"type":"if","check":"still_member"},{"type":"if","check":"visits_at_least","count":8,"days":30},
    {"type":"send","channel":"email","subject":"Quick favor?","body":"Hi {first_name},\n\nYou've had a strong first month! If you're enjoying it, would you leave us a quick Google review? It helps more people find us.\n\n{google_review_link}\n\nThank you!\n{gym_name}"}]$j$::jsonb, false, 30),
  (p_gym, 'risk_yellow', 'At-risk: yellow', 'A friendly text from a coach when someone starts slipping.', 'risk_yellow', $j$[
    {"type":"send","channel":"sms","body":"Hey {first_name}, we missed you this week! Everything good? Your next class is waiting: {app_link}"}]$j$::jsonb, false, 40),
  (p_gym, 'risk_red', 'At-risk: red', 'A task for their coach and a manager alert when someone is about to quit.', 'risk_red', $j$[
    {"type":"task","title":"At risk: personal call or text from their coach","assign":"coach"},
    {"type":"notify","to":"managers","body":"Marked red (likely to cancel). A coach task was created."}]$j$::jsonb, false, 41),
  (p_gym, 'milestones', 'Class milestones', 'Celebrates the 10th, 50th, 100th and 250th class.', 'class_milestone', $j$[
    {"type":"send","channel":"push","body":"🎉 Class #{milestone}! Huge work, {first_name}. Keep it up!"},
    {"type":"send","channel":"sms","body":"Congrats {first_name}! You just hit {milestone} classes at {gym_name}. 💪"}]$j$::jsonb, false, 50),
  (p_gym, 'anniversary', 'Membership anniversary', 'Celebrates each year with the gym.', 'anniversary', $j$[
    {"type":"send","channel":"sms","body":"Happy {years}-year anniversary at {gym_name}, {first_name}! Thanks for being part of the crew. 🎉"}]$j$::jsonb, false, 51),
  (p_gym, 'birthday', 'Birthday', 'Happy birthday text on the day.', 'birthday', $j$[
    {"type":"send","channel":"sms","body":"Happy birthday, {first_name}! 🎂 From all of us at {gym_name}."}]$j$::jsonb, false, 52),
  (p_gym, 'payment_failed', 'Failed payment follow-up', 'Adds a friendly text with the update-card link and a desk task on day 3 (the automatic retry emails from billing keep running).', 'payment_failed', $j$[
    {"type":"send","channel":"sms","body":"Hi {first_name}, your last payment to {gym_name} didn't go through. You can update your card here: {update_card_link}"},
    {"type":"wait","days":3},{"type":"if","check":"still_past_due"},
    {"type":"task","title":"Payment still failing: give them a call","assign":"managers"}]$j$::jsonb, false, 60),
  (p_gym, 'pack_low', 'Pack running low', 'Heads-up when a class pack has 2 classes left.', 'pack_low', $j$[
    {"type":"send","channel":"sms","body":"Heads up {first_name}: you have 2 classes left on your pack. Renew or switch to a membership anytime: {app_link}"}]$j$::jsonb, false, 70),
  (p_gym, 'pack_expiring', 'Pack expiring soon', 'Reminder a week before a class pack expires.', 'pack_expiring', $j$[
    {"type":"send","channel":"email","subject":"Your class pack expires next week","body":"Hi {first_name},\n\nYour class pack expires in 7 days. Book your remaining classes here: {app_link}\n\n{gym_name}"}]$j$::jsonb, false, 71),
  (p_gym, 'winback', 'Cancelled member: feedback and win-back', 'Feedback request the next day, then come-back offers at 30 and 90 days.', 'member_cancelled', $j$[
    {"type":"wait","days":1},
    {"type":"send","channel":"email","subject":"Can we ask you one thing?","body":"Hi {first_name},\n\nThanks for training with us. What's one thing we could have done better? Just reply to this email. We read every answer.\n\n{gym_name}"},
    {"type":"wait","days":29},{"type":"if","check":"still_cancelled"},
    {"type":"send","channel":"sms","body":"Hi {first_name}, we miss you at {gym_name}! Come back for a free week on us. Reply YES and we'll set it up."},
    {"type":"wait","days":60},{"type":"if","check":"still_cancelled"},
    {"type":"send","channel":"email","subject":"Your spot is still here","body":"Hi {first_name},\n\nIt's been a few months. If you're ready to get back at it, we'd love to have you. Reply and we'll waive the sign-up fee.\n\n{gym_name}"}]$j$::jsonb, true, 80),
  (p_gym, 'lost_lead', 'Lost lead re-engagement', 'One more try 60 days after a lead is marked lost.', 'lead_lost', $j$[
    {"type":"wait","days":60},{"type":"if","check":"still_lost"},
    {"type":"send","channel":"sms","body":"Hi {first_name}, it's {gym_name}. Still thinking about getting started? Your free intro is here when you're ready: {book_intro_link}"}]$j$::jsonb, true, 90)
  on conflict (gym_id, key) do nothing;

  if not exists (select 1 from public.events where gym_id = p_gym) then
    insert into public.events (gym_id, name, description, starts_on, ends_on, capacity, guest_passes, tag, is_active)
    values (p_gym, 'Bring-a-Friend Week', 'Bring a friend to any class all week, free.', today + 14, today + 20, 60, 2, 'bring-a-friend', false)
    returning id into ev;
    insert into public.landing_pages (gym_id, slug, title, headline, subhead, bullets, details, cta_label, success_message, interest, tag, event_id, is_active)
    values (p_gym, 'bring-a-friend', 'Bring-a-Friend Week', 'Train with a friend, free all week',
            'Your friend invited you to a week of classes on us.',
            array['Any class, all week','Coaches scale every workout to you','No experience needed'],
            'Sign up below, sign the waiver, and book a class. We''ll text you the schedule.',
            'Save my free week', 'Next step: sign the waiver so you can walk right in. We''ll text you the class times.', 'CrossFit', 'bring-a-friend', ev, false);
  end if;
end $$;

create or replace function app.comms_setup_on_settings() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform app.ensure_comms_setup(new.gym_id); return null; end $$;
drop trigger if exists gym_settings_comms on public.gym_settings;
create trigger gym_settings_comms after insert on public.gym_settings for each row execute function app.comms_setup_on_settings();

do $$ declare g record; begin
  for g in select gym_id from public.gym_settings loop perform app.ensure_comms_setup(g.gym_id); end loop;
end $$;

-- ---------------------------------------------------------------------
-- Sample inbox conversations (for the sample data set)
-- ---------------------------------------------------------------------
create or replace function public.seed_sample_comms(p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; i int := 0; owner uuid;
begin
  if not (app.is_owner(p_gym) or app.is_system()) then raise exception 'Not allowed'; end if;
  if exists (select 1 from public.activities where gym_id = p_gym and is_sample and meta ? 'comms_seed') then return jsonb_build_object('skipped', true); end if;
  select user_id into owner from public.gym_users where gym_id = p_gym and role = 'owner' order by created_at limit 1;
  for r in select id, first_name from public.people where gym_id = p_gym and is_sample and status in ('active','past_due') and household_role = 'adult'
           order by first_name limit 4 loop
    i := i + 1;
    insert into public.activities (gym_id, person_id, kind, body, direction, status, created_by, is_sample, meta, created_at) values
      (p_gym, r.id, case when i = 3 then 'app' else 'text' end,
       (array['Can I bring my sister to Saturday''s class?','Running late, save my spot at 6!','Is the sauna open this weekend?','Can you freeze me for 2 weeks? Traveling.'])[i],
       'in', 'received', null, true, '{"comms_seed":true}', now() - make_interval(hours => i * 5));
    if i = 2 then
      insert into public.activities (gym_id, person_id, kind, body, direction, status, created_by, is_sample, meta, created_at) values
        (p_gym, r.id, 'text', 'No problem, we''ve got you!', 'out', 'sent', owner, true, '{"comms_seed":true}', now() - make_interval(hours => i * 5 - 1));
    end if;
  end loop;
  return jsonb_build_object('conversations', i);
end $$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant execute on function public.send_message(uuid, text, text, text) to authenticated;
grant execute on function public.member_messages(int) to authenticated;
grant execute on function public.member_send(text) to authenticated;
grant execute on function public.segment_preview(uuid, jsonb, text, int) to authenticated;
grant execute on function public.launch_campaign(uuid, timestamptz) to authenticated;
grant execute on function public.campaign_test(uuid, uuid) to authenticated;
grant execute on function public.campaign_stats(uuid) to authenticated;
grant execute on function public.test_automation(uuid, uuid) to authenticated;
grant execute on function public.automation_tick(uuid) to authenticated;
grant execute on function public.member_events() to authenticated;
grant execute on function public.event_stats(uuid) to authenticated;
grant execute on function public.comms_series(uuid) to authenticated;
grant execute on function public.seed_sample_comms(uuid) to authenticated;
revoke execute on function public.receive_sms(text, text, text, text) from public, anon, authenticated;
revoke execute on function public.message_status(text, text, text) from public, anon, authenticated;
revoke execute on function public.unsubscribe(text, boolean) from public, anon, authenticated;
revoke execute on function public.submit_landing(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.guest_for_token(text) from public, anon, authenticated;

-- sample conversations for gyms that already have sample data
do $$
declare g uuid;
begin
  for g in select distinct gym_id from public.people where is_sample loop
    perform public.seed_sample_comms(g);
  end loop;
end $$;

-- webhooks and public pages call these with the server key only
grant execute on function public.receive_sms(text, text, text, text) to service_role;
grant execute on function public.message_status(text, text, text) to service_role;
grant execute on function public.unsubscribe(text, boolean) to service_role;
grant execute on function public.submit_landing(uuid, jsonb) to service_role;
grant execute on function public.guest_for_token(text) to service_role;
grant execute on function public.automation_tick(uuid) to service_role;
grant execute on function public.seed_sample_comms(uuid) to service_role;
