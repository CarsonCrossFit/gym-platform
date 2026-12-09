-- =====================================================================
-- 0006: Phase 3. Class schedule, booking, waitlists, check-in,
-- appointments (Recovery Room, PT, intros), Foundations gating and
-- in-app / push / text notifications.
--
-- All booking rules run inside the database (one place, safe when two
-- people grab the last spot at the same moment). Re-runnable.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------
create or replace function app.gym_tz(p_gym uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(contact ->> 'timezone', ''), 'America/Los_Angeles') from public.gym_settings where gym_id = p_gym
$$;

create or replace function app.rule_num(p_gym uuid, p_key text, p_default numeric) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select case when jsonb_typeof(rules -> p_key) = 'number' then (rules ->> p_key)::numeric
                               when rules ->> p_key ~ '^-?[0-9.]+$' then (rules ->> p_key)::numeric end
                   from public.gym_settings where gym_id = p_gym), p_default)
$$;

create or replace function app.rule_bool(p_gym uuid, p_key text, p_default boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select case when rules ->> p_key in ('true','false') then (rules ->> p_key)::boolean end
                   from public.gym_settings where gym_id = p_gym), p_default)
$$;

-- True when the caller is the server (service role) or a database admin.
create or replace function app.is_system() returns boolean
language sql stable as $$
  select coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role'
      or current_user in ('postgres', 'supabase_admin')
$$;

-- "6:00 AM" style label in the gym's time zone
create or replace function app.time_label(p_at timestamptz, p_tz text) returns text
language sql immutable as $$
  select ltrim(to_char(p_at at time zone p_tz, 'FMHH12:MI AM'), '0')
$$;
create or replace function app.day_label(p_at timestamptz, p_tz text) returns text
language sql immutable as $$
  select to_char(p_at at time zone p_tz, 'FMDy Mon FMDD')
$$;

-- ---------------------------------------------------------------------
-- People: Foundations status and a private check-in code for the QR
-- ---------------------------------------------------------------------
alter table public.people
  add column if not exists foundations_status  text not null default 'not_required',
  add column if not exists foundations_done_at timestamptz,
  add column if not exists checkin_code        text;
do $$ begin
  alter table public.people add constraint people_foundations_chk
    check (foundations_status in ('not_required','required','complete','exempt'));
exception when duplicate_object then null; end $$;
update public.people set checkin_code = left(replace(gen_random_uuid()::text, '-', ''), 16) where checkin_code is null;
alter table public.people alter column checkin_code set default left(replace(gen_random_uuid()::text, '-', ''), 16);
create unique index if not exists people_checkin_code on public.people (checkin_code);

-- ---------------------------------------------------------------------
-- Weekly class templates and dated sessions
-- ---------------------------------------------------------------------
create table if not exists public.class_templates (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  program_key   text not null,
  name          text not null,
  weekday       int  not null check (weekday between 1 and 7),          -- 1 = Monday
  start_time    time not null,
  duration_min  int  not null default 60 check (duration_min between 5 and 600),
  capacity      int  not null default 16 check (capacity between 1 and 500),
  room          text,
  coach_ids     uuid[] not null default '{}',
  starts_on     date not null default current_date,
  ends_on       date,
  is_active     boolean not null default true,
  is_sample     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists class_templates_gym on public.class_templates (gym_id, weekday, start_time);

create table if not exists public.class_sessions (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  template_id     uuid references public.class_templates(id) on delete set null,
  local_date      date not null,
  program_key     text not null,
  name            text not null,
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  capacity        int not null check (capacity between 1 and 500),
  room            text,
  coach_ids       uuid[] not null default '{}',
  status          text not null default 'scheduled' check (status in ('scheduled','cancelled')),
  cancel_reason   text,
  cancelled_at    timestamptz,
  is_modified     boolean not null default false,   -- edited by hand: template changes leave it alone
  note            text,
  booked_count    int not null default 0,
  waitlist_count  int not null default 0,
  attended_count  int not null default 0,
  is_sample       boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists class_sessions_gym_start on public.class_sessions (gym_id, starts_at);
create unique index if not exists class_sessions_tpl_day on public.class_sessions (template_id, local_date) where template_id is not null;
create index if not exists class_sessions_coaches on public.class_sessions using gin (coach_ids);

create table if not exists public.closures (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  day         date not null,
  reason      text not null,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  unique (gym_id, day)
);

create table if not exists public.sub_requests (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms(id) on delete cascade,
  session_id       uuid not null references public.class_sessions(id) on delete cascade,
  coach_person_id  uuid references public.people(id) on delete set null,
  note             text,
  status           text not null default 'open' check (status in ('open','covered','withdrawn')),
  covered_by       uuid references public.people(id) on delete set null,
  created_at       timestamptz not null default now(),
  resolved_at      timestamptz
);
create index if not exists sub_requests_gym on public.sub_requests (gym_id, status);

-- ---------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------
create table if not exists public.bookings (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  session_id     uuid not null references public.class_sessions(id) on delete cascade,
  person_id      uuid not null references public.people(id) on delete cascade,
  status         text not null check (status in ('booked','waitlisted','cancelled','late_cancelled','no_show','attended')),
  source         text not null default 'app' check (source in ('app','desk','kiosk','coach','import')),
  membership_id  uuid references public.memberships(id) on delete set null,
  credit_used    boolean not null default false,
  waitlisted_at  timestamptz,
  promoted_at    timestamptz,
  cancelled_at   timestamptz,
  checked_in_at  timestamptz,
  booked_by      uuid,
  is_sample      boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (session_id, person_id)
);
create index if not exists bookings_person on public.bookings (gym_id, person_id, created_at desc);
create index if not exists bookings_session on public.bookings (session_id, status);

alter table public.check_ins
  add column if not exists session_id uuid references public.class_sessions(id) on delete set null,
  add column if not exists booking_id uuid references public.bookings(id) on delete set null;

-- Session counters (so members can see spots left without seeing who booked)
create or replace function app.refresh_session_counts(p_session uuid) returns void
language sql security definer set search_path = public as $$
  update public.class_sessions s set
    booked_count   = (select count(*) from public.bookings b where b.session_id = s.id and b.status in ('booked','attended')),
    waitlist_count = (select count(*) from public.bookings b where b.session_id = s.id and b.status = 'waitlisted'),
    attended_count = (select count(*) from public.bookings b where b.session_id = s.id and b.status = 'attended')
  where s.id = p_session
$$;
create or replace function app.bookings_counts_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('INSERT','UPDATE') then perform app.refresh_session_counts(new.session_id); end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.session_id <> new.session_id) then perform app.refresh_session_counts(old.session_id); end if;
  return null;
end $$;
drop trigger if exists bookings_counts on public.bookings;
create trigger bookings_counts after insert or update or delete on public.bookings for each row execute function app.bookings_counts_trg();
drop trigger if exists bookings_touch on public.bookings;
create trigger bookings_touch before update on public.bookings for each row execute function app.touch();
drop trigger if exists templates_touch on public.class_templates;
create trigger templates_touch before update on public.class_templates for each row execute function app.touch();

-- ---------------------------------------------------------------------
-- Appointments: Recovery Room, Personal Training, Intro sessions
-- ---------------------------------------------------------------------
create table if not exists public.resources (
  id                  uuid primary key default gen_random_uuid(),
  gym_id              uuid not null references public.gyms(id) on delete cascade,
  kind                text not null check (kind in ('recovery','pt','intro')),
  name                text not null,
  description         text,
  staff_person_id     uuid references public.people(id) on delete set null,
  slot_minutes        int not null default 30 check (slot_minutes between 5 and 240),
  buffer_minutes      int not null default 0 check (buffer_minutes between 0 and 120),
  min_notice_minutes  int not null default 60,
  max_per_day         int not null default 1,     -- per person
  hours               jsonb,                      -- {"mon":[["06:00","10:00"]],...}; null = gym hours
  is_active           boolean not null default true,
  sort_order          int not null default 0,
  is_sample           boolean not null default false,
  created_at          timestamptz not null default now()
);

create table if not exists public.appointments (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  resource_id    uuid not null references public.resources(id) on delete cascade,
  person_id      uuid not null references public.people(id) on delete cascade,
  kind           text not null,
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  blocked_until  timestamptz not null,           -- ends_at + buffer (no one else can start before this)
  status         text not null default 'booked' check (status in ('booked','cancelled','attended','no_show')),
  source         text not null default 'app',
  note           text,
  booked_by      uuid,
  cancelled_at   timestamptz,
  is_sample      boolean not null default false,
  created_at     timestamptz not null default now()
);
create index if not exists appointments_resource on public.appointments (resource_id, starts_at);
create index if not exists appointments_person on public.appointments (person_id, starts_at);

-- ---------------------------------------------------------------------
-- Notifications (in-app inbox + outbox for push / text / email) and
-- web push subscriptions. Keys the server needs live in app_keys, which
-- only the server can read.
-- ---------------------------------------------------------------------
create table if not exists public.notifications (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null references public.gyms(id) on delete cascade,
  person_id    uuid not null references public.people(id) on delete cascade,
  kind         text not null,
  title        text not null,
  body         text not null,
  url          text,
  channels     text[] not null default '{push}',
  sent_at      timestamptz,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists notifications_person on public.notifications (person_id, created_at desc);
create index if not exists notifications_unsent on public.notifications (created_at) where sent_at is null;

create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  user_id     uuid not null,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);

create table if not exists public.app_keys (
  name   text primary key,
  value  text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.class_templates    enable row level security;
alter table public.class_sessions     enable row level security;
alter table public.closures           enable row level security;
alter table public.sub_requests       enable row level security;
alter table public.bookings           enable row level security;
alter table public.resources          enable row level security;
alter table public.appointments       enable row level security;
alter table public.notifications      enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.app_keys           enable row level security;   -- no policies: server only

drop policy if exists ct_read on public.class_templates;
create policy ct_read on public.class_templates for select using (app.in_gym(gym_id));
drop policy if exists ct_write on public.class_templates;
create policy ct_write on public.class_templates for all using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));

drop policy if exists cs_read on public.class_sessions;
create policy cs_read on public.class_sessions for select using (app.in_gym(gym_id));
drop policy if exists cs_write on public.class_sessions;
create policy cs_write on public.class_sessions for all using (app.is_desk(gym_id)) with check (app.is_desk(gym_id));

drop policy if exists cl_read on public.closures;
create policy cl_read on public.closures for select using (app.in_gym(gym_id));
drop policy if exists cl_write on public.closures;
create policy cl_write on public.closures for all using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));

drop policy if exists sr_read on public.sub_requests;
create policy sr_read on public.sub_requests for select using (app.is_staff(gym_id));
drop policy if exists sr_insert on public.sub_requests;
create policy sr_insert on public.sub_requests for insert with check (app.is_staff(gym_id));
drop policy if exists sr_update on public.sub_requests;
create policy sr_update on public.sub_requests for update using (app.is_staff(gym_id)) with check (app.is_staff(gym_id));

drop policy if exists bk_read on public.bookings;
create policy bk_read on public.bookings for select
  using (app.is_staff(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists bk_write on public.bookings;
create policy bk_write on public.bookings for all using (app.is_desk(gym_id)) with check (app.is_desk(gym_id));

drop policy if exists rs_read on public.resources;
create policy rs_read on public.resources for select using (app.in_gym(gym_id));
drop policy if exists rs_write on public.resources;
create policy rs_write on public.resources for all using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));

drop policy if exists ap_read on public.appointments;
create policy ap_read on public.appointments for select
  using (app.is_staff(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists ap_write on public.appointments;
create policy ap_write on public.appointments for all using (app.is_desk(gym_id)) with check (app.is_desk(gym_id));

drop policy if exists nt_read on public.notifications;
create policy nt_read on public.notifications for select
  using (app.is_desk(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists nt_update on public.notifications;
create policy nt_update on public.notifications for update
  using (person_id in (select app.my_person_ids())) with check (person_id in (select app.my_person_ids()));

drop policy if exists ps_own on public.push_subscriptions;
create policy ps_own on public.push_subscriptions for all
  using (user_id = app.uid()) with check (user_id = app.uid() and app.in_gym(gym_id));

do $$
declare t text;
begin
  foreach t in array array['class_templates','closures','resources'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function app.audit()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Notifications helper: one row per person; channels decide delivery.
-- ---------------------------------------------------------------------
create or replace function app.notify(p_gym uuid, p_person uuid, p_kind text, p_title text, p_body text, p_url text, p_channels text[])
returns uuid language sql security definer set search_path = public as $$
  insert into public.notifications (gym_id, person_id, kind, title, body, url, channels)
  values (p_gym, p_person, p_kind, p_title, p_body, p_url, p_channels) returning id
$$;

-- ---------------------------------------------------------------------
-- Generate dated sessions from templates (idempotent). Skips closures.
-- ---------------------------------------------------------------------
create or replace function public.generate_sessions(p_gym uuid, p_from date default null, p_through date default null)
returns int language plpgsql security definer set search_path = public as $$
declare tz text; today date; n int;
begin
  if not (app.in_gym(p_gym) or app.is_system()) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(p_gym);
  today := (now() at time zone tz)::date;
  insert into public.class_sessions (gym_id, template_id, local_date, program_key, name, starts_at, ends_at, capacity, room, coach_ids, is_sample)
  select t.gym_id, t.id, d::date, t.program_key, t.name,
         ((d::date + t.start_time) at time zone tz),
         ((d::date + t.start_time) at time zone tz) + make_interval(mins => t.duration_min),
         t.capacity, t.room, t.coach_ids, t.is_sample
  from public.class_templates t
  cross join lateral generate_series(
    greatest(t.starts_on, coalesce(p_from, today)),
    least(coalesce(t.ends_on, 'infinity'::date), coalesce(p_through, today + app.rule_num(p_gym, 'booking_window_days', 7)::int + 14)),
    interval '1 day') d
  where t.gym_id = p_gym and t.is_active and extract(isodow from d) = t.weekday
    and not exists (select 1 from public.closures c where c.gym_id = p_gym and c.day = d::date)
  on conflict (template_id, local_date) where template_id is not null do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- After a template edit: carry the change to future sessions that weren't edited by hand.
create or replace function public.apply_template(p_template uuid)
returns int language plpgsql security definer set search_path = public as $$
declare t public.class_templates; tz text; n int; s record;
begin
  select * into t from public.class_templates where id = p_template;
  if t.id is null or not app.is_admin(t.gym_id) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(t.gym_id);
  update public.class_sessions s set
    name = t.name, program_key = t.program_key, capacity = t.capacity, room = t.room, coach_ids = t.coach_ids,
    starts_at = ((s.local_date + t.start_time) at time zone tz),
    ends_at   = ((s.local_date + t.start_time) at time zone tz) + make_interval(mins => t.duration_min)
  where s.template_id = t.id and s.starts_at > now() and s.status = 'scheduled' and not s.is_modified;
  get diagnostics n = row_count;
  -- more room may have opened up
  for s in select id from public.class_sessions where template_id = t.id and starts_at > now() and status = 'scheduled' and waitlist_count > 0 loop
    perform app.fill_from_waitlist(s.id);
  end loop;
  perform public.generate_sessions(t.gym_id);
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Cancel a whole class (closure, template ended, or by hand). Everyone
-- booked or waitlisted is cancelled (pack credits back) and notified.
-- ---------------------------------------------------------------------
create or replace function app.cancel_session_core(p_session uuid, p_reason text)
returns int language plpgsql security definer set search_path = public as $$
declare s public.class_sessions; b record; tz text; n int := 0;
begin
  select * into s from public.class_sessions where id = p_session for update;
  if s.id is null or s.status = 'cancelled' then return 0; end if;
  tz := app.gym_tz(s.gym_id);
  update public.class_sessions set status = 'cancelled', cancel_reason = p_reason, cancelled_at = now() where id = s.id;
  for b in select * from public.bookings where session_id = s.id and status in ('booked','waitlisted') loop
    update public.bookings set status = 'cancelled', cancelled_at = now() where id = b.id;
    if b.credit_used and b.membership_id is not null then
      update public.memberships set classes_remaining = coalesce(classes_remaining, 0) + 1 where id = b.membership_id;
    end if;
    if s.starts_at > now() then
      perform app.notify(s.gym_id, b.person_id, 'class_cancelled',
        s.name || ' on ' || app.day_label(s.starts_at, tz) || ' is cancelled',
        coalesce(nullif(p_reason, ''), 'This class won''t run.') || ' Your booking is cancelled' ||
          case when b.credit_used then ' and your class credit is back' else '' end || '. Sorry for the change!',
        '/app/schedule', array['push','sms','email']);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.cancel_session(p_session uuid, p_reason text)
returns int language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  select gym_id into g from public.class_sessions where id = p_session;
  if g is null or not app.is_desk(g) then raise exception 'Not allowed'; end if;
  return app.cancel_session_core(p_session, p_reason);
end $$;

create or replace function public.restore_session(p_session uuid)
returns void language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  select gym_id into g from public.class_sessions where id = p_session;
  if g is null or not app.is_desk(g) then raise exception 'Not allowed'; end if;
  update public.class_sessions set status = 'scheduled', cancel_reason = null, cancelled_at = null where id = p_session;
end $$;

create or replace function public.add_closure(p_gym uuid, p_day date, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s record; n int := 0; c int := 0;
begin
  if not app.is_admin(p_gym) then raise exception 'Not allowed'; end if;
  insert into public.closures (gym_id, day, reason, created_by) values (p_gym, p_day, p_reason, app.uid())
  on conflict (gym_id, day) do update set reason = excluded.reason;
  for s in select id from public.class_sessions where gym_id = p_gym and local_date = p_day and status = 'scheduled' loop
    n := n + app.cancel_session_core(s.id, 'Gym closed: ' || p_reason || '.');
    c := c + 1;
  end loop;
  return jsonb_build_object('classes', c, 'people', n);
end $$;

create or replace function public.remove_closure(p_gym uuid, p_day date)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not app.is_admin(p_gym) then raise exception 'Not allowed'; end if;
  delete from public.closures where gym_id = p_gym and day = p_day;
  -- classes that were cancelled only because of the closure come back (bookings stay cancelled)
  update public.class_sessions set status = 'scheduled', cancel_reason = null, cancelled_at = null
  where gym_id = p_gym and local_date = p_day and status = 'cancelled' and cancel_reason like 'Gym closed:%';
  get diagnostics n = row_count;
  perform public.generate_sessions(p_gym);
  return n;
end $$;

-- End a weekly class: no new dates; future dates are cancelled (people notified).
create or replace function public.end_template(p_template uuid)
returns int language plpgsql security definer set search_path = public as $$
declare t public.class_templates; s record; n int := 0; tz text;
begin
  select * into t from public.class_templates where id = p_template;
  if t.id is null or not app.is_admin(t.gym_id) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(t.gym_id);
  update public.class_templates set is_active = false, ends_on = (now() at time zone tz)::date where id = t.id;
  for s in select id, booked_count + waitlist_count as k from public.class_sessions
           where template_id = t.id and starts_at > now() and status = 'scheduled' loop
    if s.k = 0 then delete from public.class_sessions where id = s.id;
    else perform app.cancel_session_core(s.id, 'This class time has been retired.'); end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Booking engine
-- ---------------------------------------------------------------------
create or replace function app.can_act_for(p_gym uuid, p_person uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_staff(p_gym) or app.is_system() or p_person in (select app.my_person_ids())
$$;

-- Programs a plan covers. Empty list = every class program except the
-- Recovery Room and Personal Training, which must be picked explicitly.
create or replace function app.plan_allows(p_allowed text[], p_program text) returns boolean
language sql immutable as $$
  select case when coalesce(array_length(p_allowed, 1), 0) = 0 then p_program not in ('recovery','pt')
              else p_program = any(p_allowed) end
$$;

create or replace function app.blocked(p_code text, p_message text, p_fix_label text, p_fix_href text) returns jsonb
language sql immutable as $$
  select jsonb_build_object('ok', false, 'code', p_code, 'message', p_message, 'fix_label', p_fix_label, 'fix_href', p_fix_href)
$$;

-- Is this person allowed to take this class? Returns null when yes (and
-- sets the membership to use), otherwise a jsonb "blocked" reason.
create or replace function app.check_eligibility(p_session public.class_sessions, p_person public.people, p_force boolean, out o_block jsonb, out o_membership uuid, out o_pack boolean)
language plpgsql stable security definer set search_path = public as $$
declare tz text; waiver text; m record; wk_start date; used int; first_block jsonb; is_staff_person boolean; slug text;
        lock_days int; window_days int; closes int; who text;
begin
  o_block := null; o_membership := null; o_pack := false;
  tz := app.gym_tz(p_session.gym_id);
  who := case when p_person.id in (select id from public.people where user_id = app.uid()) then 'You' else p_person.first_name end;
  select g.slug into slug from public.gyms g where g.id = p_session.gym_id;

  if p_session.status <> 'scheduled' then
    o_block := app.blocked('cancelled', 'This class has been cancelled.', null, null); return;
  end if;

  -- booking window
  window_days := app.rule_num(p_session.gym_id, 'booking_window_days', 7)::int;
  closes := app.rule_num(p_session.gym_id, 'booking_closes_minutes_before', 0)::int;
  if not p_force and now() < p_session.starts_at - make_interval(days => window_days) then
    o_block := app.blocked('too_early', 'Booking for this class opens ' || app.day_label(p_session.starts_at - make_interval(days => window_days), tz) ||
      ' at ' || app.time_label(p_session.starts_at - make_interval(days => window_days), tz) || '.', null, null); return;
  end if;
  if not p_force and now() > p_session.starts_at - make_interval(mins => closes) then
    o_block := app.blocked('closed', 'Booking for this class has closed. Ask a coach at the gym if there''s room.', null, null); return;
  end if;

  -- waiver (always required, even for staff overrides)
  select waiver_status into waiver from public.people_waiver_status where person_id = p_person.id;
  if coalesce(waiver, 'missing') <> 'current' then
    o_block := app.blocked('waiver', case when who = 'You' then 'Please sign the waiver before booking. It takes about a minute.'
                                          else p_person.first_name || ' needs a signed waiver before booking.' end,
      'Sign the waiver', '/sign/' || p_person.id || '?back=/app/schedule'); return;
  end if;

  -- staff can always take a class
  is_staff_person := exists (select 1 from public.gym_users gu where gu.gym_id = p_session.gym_id and gu.person_id = p_person.id and gu.role <> 'member')
                     or 'staff' = any(p_person.tags);

  -- Foundations first
  if not p_force and p_session.program_key in ('crossfit','oly') and p_person.foundations_status = 'required'
     and app.rule_bool(p_session.gym_id, 'foundations_required', true) and not is_staff_person then
    o_block := app.blocked('foundations', who || ' need' || case when who = 'You' then '' else 's' end ||
      ' to finish the 4 Foundations sessions before regular classes. They teach the basics so the first WODs feel good.',
      'Book Foundations', '/app/schedule?program=foundations'); return;
  end if;

  if is_staff_person and not exists (select 1 from public.memberships where person_id = p_person.id and status in ('active','past_due')) then
    return;
  end if;
  if p_force then
    select ms.id into o_membership from public.memberships ms where ms.person_id = p_person.id and ms.status in ('active','past_due') order by ms.created_at desc limit 1;
    return;
  end if;

  lock_days := app.rule_num(p_session.gym_id, 'past_due_lock_days', 7)::int;
  wk_start := date_trunc('week', p_session.local_date)::date;

  for m in
    select ms.*, p.kind, p.name as plan_name, p.sessions_per_week, p.allowed_programs, p.interval as plan_interval
    from public.memberships ms join public.plans p on p.id = ms.plan_id
    where ms.person_id = p_person.id and ms.status in ('active','past_due','frozen','pending')
      and p.kind <> 'addon'
    order by case ms.status when 'active' then 0 when 'past_due' then 1 else 2 end,
             case p.kind when 'recurring' then 0 when 'youth' then 0 when 'per_week' then 1 when 'trial' then 2 when 'intro' then 2 else 3 end,
             ms.created_at
  loop
    if m.status = 'pending' then
      first_block := coalesce(first_block, app.blocked('pending', 'Your membership isn''t active yet. Finish checkout to start booking.', 'See membership', '/app/membership'));
      continue;
    end if;
    if m.status = 'frozen' and (m.frozen_until is null or p_session.local_date <= m.frozen_until) then
      first_block := coalesce(first_block, app.blocked('frozen', 'Your membership is on hold' ||
        coalesce(' until ' || to_char(m.frozen_until, 'FMMon FMDD'), '') || '. Unfreeze it to book.', 'Manage membership', '/app/membership'));
      continue;
    end if;
    if m.booking_locked or (m.status = 'past_due' and m.dunning_started_at is not null and m.dunning_started_at < now() - make_interval(days => lock_days)) then
      first_block := coalesce(first_block, app.blocked('billing', 'Booking is paused because a payment didn''t go through. Update your card and you can book right away.',
        'Update card', '/app/membership'));
      continue;
    end if;
    if m.cancel_effective_date is not null and p_session.local_date > m.cancel_effective_date then
      first_block := coalesce(first_block, app.blocked('ending', 'Your membership ends ' || to_char(m.cancel_effective_date, 'FMMon FMDD') || ', before this class.',
        'See membership', '/app/membership'));
      continue;
    end if;
    if m.end_date is not null and p_session.local_date > m.end_date then
      first_block := coalesce(first_block, app.blocked('expired', 'Your ' || m.plan_name || ' runs out ' || to_char(m.end_date, 'FMMon FMDD') || ', before this class.',
        'See plans', '/join/' || slug));
      continue;
    end if;
    if not app.plan_allows(m.allowed_programs, p_session.program_key) then
      first_block := coalesce(first_block, app.blocked('program', 'Your ' || m.plan_name || ' plan doesn''t include ' || p_session.name || '. Ask the front desk about adding it.',
        'See membership', '/app/membership'));
      continue;
    end if;
    if m.kind = 'pack' or m.plan_interval = 'once' and m.classes_remaining is not null then
      if coalesce(m.classes_remaining, 0) <= 0 then
        first_block := coalesce(first_block, app.blocked('pack_empty', 'Your ' || m.plan_name || ' is used up. Grab another pack to keep booking.',
          'Buy a pack', '/join/' || slug));
        continue;
      end if;
      o_membership := m.id; o_pack := true; return;
    end if;
    if m.sessions_per_week is not null and m.sessions_per_week > 0 then
      select count(*) into used from public.bookings b join public.class_sessions s on s.id = b.session_id
      where b.person_id = p_person.id and b.status in ('booked','waitlisted','attended','no_show','late_cancelled')
        and s.local_date >= wk_start and s.local_date < wk_start + 7 and s.program_key <> 'foundations' and s.id <> p_session.id;
      if used >= m.sessions_per_week then
        first_block := coalesce(first_block, app.blocked('weekly_limit',
          'Your ' || m.plan_name || ' plan covers ' || m.sessions_per_week || ' classes a week, and ' ||
          case when who = 'You' then 'you''ve' else p_person.first_name || ' has' end || ' already booked ' || used ||
          ' for ' || to_char(wk_start, 'FMMon FMDD') || '–' || to_char(wk_start + 6, 'FMMon FMDD') ||
          '. Cancel one of those or upgrade for more classes.', 'Upgrade plan', '/app/membership'));
        continue;
      end if;
    end if;
    o_membership := m.id; return;
  end loop;

  o_block := coalesce(first_block, app.blocked('no_membership',
    case when who = 'You' then 'You need a membership to book classes.' else p_person.first_name || ' needs a membership to book classes.' end,
    'See plans', '/join/' || slug));
end $$;

-- Book (or join the waitlist). p_force = front desk / coach override of
-- the window, plan limits, Foundations and class size (never the waiver).
create or replace function public.book_class(p_session uuid, p_person uuid, p_source text default 'app', p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.class_sessions; p public.people; e record; existing public.bookings; bid uuid; st text; pos int; tz text;
begin
  select * into s from public.class_sessions where id = p_session for update;   -- serialises bookings per class
  if s.id is null then return app.blocked('missing', 'That class no longer exists.', null, null); end if;
  select * into p from public.people where id = p_person and gym_id = s.gym_id and archived_at is null;
  if p.id is null or not app.can_act_for(s.gym_id, p_person) then raise exception 'Not allowed'; end if;
  if p_force and not (app.is_staff(s.gym_id) or app.is_system()) then p_force := false; end if;
  tz := app.gym_tz(s.gym_id);

  select * into existing from public.bookings where session_id = s.id and person_id = p.id;
  if existing.id is not null and existing.status in ('booked','attended') then
    return jsonb_build_object('ok', true, 'status', 'already', 'booking_id', existing.id);
  end if;
  if existing.id is not null and existing.status = 'waitlisted' and not p_force then
    select count(*) + 1 into pos from public.bookings where session_id = s.id and status = 'waitlisted' and waitlisted_at < existing.waitlisted_at;
    return jsonb_build_object('ok', true, 'status', 'waitlisted', 'booking_id', existing.id, 'position', pos);
  end if;

  select * into e from app.check_eligibility(s, p, p_force);
  if e.o_block is not null then return e.o_block; end if;

  st := case when s.booked_count < s.capacity or p_force then 'booked' else 'waitlisted' end;

  insert into public.bookings (gym_id, session_id, person_id, status, source, membership_id, credit_used, waitlisted_at, booked_by)
  values (s.gym_id, s.id, p.id, st, p_source, e.o_membership, st = 'booked' and e.o_pack,
          case when st = 'waitlisted' then now() end, app.uid())
  on conflict (session_id, person_id) do update set
    status = excluded.status, source = excluded.source, membership_id = excluded.membership_id,
    credit_used = excluded.credit_used, waitlisted_at = excluded.waitlisted_at, cancelled_at = null,
    promoted_at = null, checked_in_at = null, booked_by = excluded.booked_by
  returning id into bid;

  if st = 'booked' and e.o_pack then
    update public.memberships set classes_remaining = classes_remaining - 1 where id = e.o_membership;
  end if;

  if st = 'waitlisted' then
    select count(*) into pos from public.bookings where session_id = s.id and status = 'waitlisted';
    return jsonb_build_object('ok', true, 'status', 'waitlisted', 'booking_id', bid, 'position', pos);
  end if;
  return jsonb_build_object('ok', true, 'status', 'booked', 'booking_id', bid,
    'credits_left', case when e.o_pack then (select classes_remaining from public.memberships where id = e.o_membership) end);
end $$;

-- Move people up from the waitlist while there's room (stops N minutes before class).
create or replace function app.fill_from_waitlist(p_session uuid)
returns int language plpgsql security definer set search_path = public as $$
declare s public.class_sessions; w record; p public.people; e record; tz text; n int := 0; cutoff int;
begin
  select * into s from public.class_sessions where id = p_session for update;
  if s.id is null or s.status <> 'scheduled' then return 0; end if;
  cutoff := app.rule_num(s.gym_id, 'waitlist_cutoff_minutes', 60)::int;
  if now() > s.starts_at - make_interval(mins => cutoff) then return 0; end if;
  tz := app.gym_tz(s.gym_id);
  for w in select * from public.bookings where session_id = s.id and status = 'waitlisted' order by waitlisted_at, created_at loop
    exit when (select booked_count from public.class_sessions where id = s.id) >= s.capacity;
    select * into p from public.people where id = w.person_id;
    -- re-check (skip window/closing checks by treating as a promotion)
    select * into e from app.check_eligibility(s, p, false);
    if e.o_block is not null and (e.o_block ->> 'code') not in ('too_early') then
      update public.bookings set status = 'cancelled', cancelled_at = now() where id = w.id;
      perform app.notify(s.gym_id, w.person_id, 'waitlist_skipped', 'A spot opened, but we couldn''t book you',
        s.name || ' ' || app.day_label(s.starts_at, tz) || ' at ' || app.time_label(s.starts_at, tz) || ': ' || (e.o_block ->> 'message'),
        coalesce(e.o_block ->> 'fix_href', '/app/schedule'), array['push','sms']);
      continue;
    end if;
    update public.bookings set status = 'booked', promoted_at = now(), membership_id = e.o_membership, credit_used = e.o_pack where id = w.id;
    if e.o_pack then update public.memberships set classes_remaining = classes_remaining - 1 where id = e.o_membership; end if;
    perform app.notify(s.gym_id, w.person_id, 'waitlist_promoted', 'You''re in! 🎉',
      'A spot opened in ' || s.name || ' on ' || app.day_label(s.starts_at, tz) || ' at ' || app.time_label(s.starts_at, tz) ||
      '. You''re booked. Can''t make it? Cancel in the app so someone else can go.', '/app/schedule', array['push','sms']);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Cancel a booking. Inside the cutoff = late cancel (credit kept) unless
-- the front desk waives it. The first person on the waitlist moves up.
create or replace function public.cancel_booking(p_booking uuid, p_waive boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.bookings; s public.class_sessions; late boolean; was text; promoted int := 0; cutoff_h numeric;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not app.can_act_for(b.gym_id, b.person_id) then raise exception 'Not allowed'; end if;
  if b.status not in ('booked','waitlisted') then return jsonb_build_object('ok', true, 'status', b.status); end if;
  select * into s from public.class_sessions where id = b.session_id for update;
  if p_waive and not app.is_desk(b.gym_id) then p_waive := false; end if;
  cutoff_h := app.rule_num(b.gym_id, 'cancel_cutoff_hours', 2);
  was := b.status;
  late := was = 'booked' and not p_waive and now() > s.starts_at - make_interval(secs => (cutoff_h * 3600)::int);
  update public.bookings set status = case when late then 'late_cancelled' else 'cancelled' end, cancelled_at = now() where id = b.id;
  if not late and b.credit_used and b.membership_id is not null then
    update public.memberships set classes_remaining = coalesce(classes_remaining, 0) + 1 where id = b.membership_id;
    update public.bookings set credit_used = false where id = b.id;
  end if;
  if was = 'booked' then promoted := app.fill_from_waitlist(s.id); end if;
  return jsonb_build_object('ok', true, 'status', case when late then 'late_cancelled' else 'cancelled' end,
                            'late', late, 'promoted', promoted, 'credit_back', not late and b.credit_used);
end $$;

-- Desk: change class size, then fill from the waitlist.
create or replace function public.update_session(p_session uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.class_sessions; promoted int;
begin
  select * into s from public.class_sessions where id = p_session;
  if s.id is null or not app.is_desk(s.gym_id) then raise exception 'Not allowed'; end if;
  update public.class_sessions set
    capacity  = coalesce((p_patch ->> 'capacity')::int, capacity),
    coach_ids = coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(p_patch -> 'coach_ids') x), case when p_patch ? 'coach_ids' then '{}'::uuid[] else coach_ids end),
    room      = case when p_patch ? 'room' then nullif(p_patch ->> 'room', '') else room end,
    note      = case when p_patch ? 'note' then nullif(p_patch ->> 'note', '') else note end,
    name      = coalesce(nullif(p_patch ->> 'name', ''), name),
    starts_at = coalesce((p_patch ->> 'starts_at')::timestamptz, starts_at),
    ends_at   = coalesce((p_patch ->> 'ends_at')::timestamptz, ends_at),
    is_modified = true
  where id = s.id;
  promoted := app.fill_from_waitlist(s.id);
  return jsonb_build_object('ok', true, 'promoted', promoted);
end $$;

-- ---------------------------------------------------------------------
-- Check-in (kiosk, QR, coach roster, front desk)
-- ---------------------------------------------------------------------
create or replace function app.update_foundations(p_person uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from public.bookings b join public.class_sessions s on s.id = b.session_id
  where b.person_id = p_person and b.status = 'attended' and s.program_key = 'foundations';
  if n >= 4 then
    update public.people set foundations_status = 'complete', foundations_done_at = now()
    where id = p_person and foundations_status in ('required','not_required');
  end if;
end $$;

create or replace function public.check_in(p_person uuid, p_session uuid default null, p_method text default 'front_desk')
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.people; s public.class_sessions; b public.bookings; r jsonb; cid uuid; g uuid; tz text;
begin
  select * into p from public.people where id = p_person and archived_at is null;
  if p.id is null then raise exception 'Not found'; end if;
  g := p.gym_id;
  if not (app.is_staff(g) or app.is_system()) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(g);

  if p_session is null then
    -- their booking closest to now: from 60 min before start until the class ends
    select bk.* into b from public.bookings bk join public.class_sessions cs on cs.id = bk.session_id
    where bk.person_id = p.id and bk.status in ('booked','attended','no_show') and cs.status = 'scheduled'
      and now() between cs.starts_at - interval '60 minutes' and cs.ends_at
    order by abs(extract(epoch from cs.starts_at - now())) limit 1;
    if b.id is not null then p_session := b.session_id; end if;
  else
    select * into b from public.bookings where session_id = p_session and person_id = p.id;
  end if;

  if p_session is not null then
    select * into s from public.class_sessions where id = p_session;
    if b.id is null or b.status not in ('booked','attended','no_show') then
      -- walk-in: staff add them to the class (override size/window, never the waiver)
      r := public.book_class(p_session, p.id, case when p_method in ('kiosk','qr') then 'kiosk' when p_method = 'coach' then 'coach' else 'desk' end, true);
      if not coalesce((r ->> 'ok')::boolean, false) then return r; end if;
      select * into b from public.bookings where session_id = p_session and person_id = p.id;
    end if;
    if b.status = 'attended' then
      return jsonb_build_object('ok', true, 'status', 'already', 'first_name', coalesce(p.preferred_name, p.first_name),
        'class', s.name, 'time', app.time_label(s.starts_at, tz), 'booking_id', b.id);
    end if;
    update public.bookings set status = 'attended', checked_in_at = now() where id = b.id;
  end if;

  if not exists (select 1 from public.check_ins where person_id = p.id and checked_in_at > now() - interval '3 hours'
                 and (p_session is null or session_id = p_session or session_id is null)) then
    insert into public.check_ins (gym_id, person_id, checked_in_at, method, class_name, session_id, booking_id)
    values (g, p.id, now(), p_method,
            case when s.id is not null then s.name || ' ' || app.time_label(s.starts_at, tz) else 'Open gym' end, s.id, b.id)
    returning id into cid;
  else
    update public.check_ins set session_id = coalesce(session_id, s.id), booking_id = coalesce(booking_id, b.id),
      class_name = case when s.id is not null then s.name || ' ' || app.time_label(s.starts_at, tz) else class_name end
    where person_id = p.id and checked_in_at > now() - interval '3 hours';
  end if;
  update public.people set last_visit_at = now() where id = p.id;
  if s.program_key = 'foundations' then perform app.update_foundations(p.id); end if;

  return jsonb_build_object('ok', true, 'status', 'checked_in', 'first_name', coalesce(p.preferred_name, p.first_name),
    'class', s.name, 'time', case when s.id is not null then app.time_label(s.starts_at, tz) end, 'booking_id', b.id);
end $$;

create or replace function public.undo_check_in(p_booking uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b public.bookings; s public.class_sessions; nsm int;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not app.is_staff(b.gym_id) then raise exception 'Not allowed'; end if;
  select * into s from public.class_sessions where id = b.session_id;
  nsm := app.rule_num(b.gym_id, 'no_show_after_minutes', 15)::int;
  update public.bookings set status = case when now() > s.starts_at + make_interval(mins => nsm) then 'no_show' else 'booked' end,
    checked_in_at = null where id = b.id;
  delete from public.check_ins where booking_id = b.id;
end $$;

-- Mark everyone still "booked" 15 minutes after start as a no-show.
create or replace function public.mark_no_shows(p_gym uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not (app.in_gym(p_gym) or app.is_system()) then raise exception 'Not allowed'; end if;
  update public.bookings b set status = 'no_show'
  from public.class_sessions s
  where s.id = b.session_id and b.gym_id = p_gym and b.status = 'booked' and s.status = 'scheduled'
    and now() > s.starts_at + make_interval(mins => app.rule_num(p_gym, 'no_show_after_minutes', 15)::int);
  get diagnostics n = row_count;
  -- waitlisted people for a class that has started never got in
  update public.bookings b set status = 'cancelled', cancelled_at = now()
  from public.class_sessions s
  where s.id = b.session_id and b.gym_id = p_gym and b.status = 'waitlisted' and now() > s.starts_at;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Appointments
-- ---------------------------------------------------------------------
-- Slots for one day: start times and whether each is free.
create or replace function public.appointment_slots(p_resource uuid, p_day date)
returns table (starts_at timestamptz, ends_at timestamptz, available boolean, reason text)
language plpgsql stable security definer set search_path = public as $$
declare r public.resources; tz text; wins jsonb; w jsonb; k text; hrs jsonb; t0 timestamptz; t1 timestamptz; cur timestamptz; se timestamptz;
begin
  select * into r from public.resources where id = p_resource;
  if r.id is null or not (app.in_gym(r.gym_id) or app.is_system()) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(r.gym_id);
  k := (array['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow from p_day)::int];
  if exists (select 1 from public.closures c where c.gym_id = r.gym_id and c.day = p_day) then return; end if;
  if r.hours is not null then
    wins := coalesce(r.hours -> k, '[]'::jsonb);
  else
    select hours -> k into hrs from public.gym_settings where gym_id = r.gym_id;
    if hrs is null or coalesce((hrs ->> 'closed')::boolean, false) then return; end if;
    wins := jsonb_build_array(jsonb_build_array(hrs ->> 'open', hrs ->> 'close'));
  end if;
  for w in select * from jsonb_array_elements(wins) loop
    t0 := ((p_day + (w ->> 0)::time) at time zone tz);
    t1 := ((p_day + (w ->> 1)::time) at time zone tz);
    cur := t0;
    while cur + make_interval(mins => r.slot_minutes) <= t1 loop
      se := cur + make_interval(mins => r.slot_minutes);
      starts_at := cur; ends_at := se;
      if cur < now() + make_interval(mins => r.min_notice_minutes) then
        available := false; reason := 'past';
      elsif exists (select 1 from public.appointments a where a.resource_id = r.id and a.status = 'booked'
                     and a.starts_at < se + make_interval(mins => r.buffer_minutes) and a.blocked_until > cur) then
        available := false; reason := 'taken';
      elsif r.staff_person_id is not null and exists (select 1 from public.class_sessions s where s.gym_id = r.gym_id and s.status = 'scheduled'
                     and r.staff_person_id = any(s.coach_ids) and s.starts_at < se and s.ends_at > cur) then
        available := false; reason := 'coaching';
      else
        available := true; reason := null;
      end if;
      return next;
      cur := cur + make_interval(mins => r.slot_minutes + r.buffer_minutes);   -- next slot starts after the reset time
    end loop;
  end loop;
end $$;

create or replace function public.book_appointment(p_resource uuid, p_person uuid, p_starts_at timestamptz, p_source text default 'app')
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.resources; p public.people; tz text; waiver text; ok boolean; ends timestamptz; aid uuid; n int; slot record; staff boolean;
begin
  select * into r from public.resources where id = p_resource and is_active for update;   -- one booking at a time per resource
  if r.id is null then return app.blocked('missing', 'That isn''t available any more.', null, null); end if;
  select * into p from public.people where id = p_person and gym_id = r.gym_id and archived_at is null;
  if p.id is null or not app.can_act_for(r.gym_id, p_person) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(r.gym_id);
  staff := app.is_desk(r.gym_id);

  -- must be one of the offered slots, and free
  select * into slot from public.appointment_slots(r.id, (p_starts_at at time zone tz)::date) x where x.starts_at = p_starts_at;
  if slot.starts_at is null then return app.blocked('bad_slot', 'That time isn''t offered. Pick another slot.', null, null); end if;
  if not slot.available and not (staff and slot.reason = 'past') then
    return app.blocked('taken', case slot.reason when 'past' then 'That time is too soon to book. Pick a later slot.'
                                                  else 'Someone just took that slot. Pick another time.' end, null, null);
  end if;

  if r.kind <> 'intro' then
    select waiver_status into waiver from public.people_waiver_status where person_id = p.id;
    if coalesce(waiver, 'missing') <> 'current' then
      return app.blocked('waiver', 'Please sign the waiver first. It takes about a minute.', 'Sign the waiver', '/sign/' || p.id || '?back=/app/book');
    end if;
  end if;
  if r.kind in ('recovery','pt') and not staff then
    select exists (select 1 from public.memberships ms join public.plans pl on pl.id = ms.plan_id
                   where ms.person_id = p.id and ms.status = 'active' and r.kind = any(pl.allowed_programs)
                     and not ms.booking_locked) into ok;
    if not ok then
      return app.blocked('not_included', case r.kind when 'recovery' then 'The Recovery Room isn''t part of your plan yet. Ask the front desk about adding it.'
                                                    else 'Personal training is booked through the front desk. Ask us and we''ll set you up.' end,
                         'See membership', '/app/membership');
    end if;
  end if;
  select count(*) into n from public.appointments a where a.person_id = p.id and a.resource_id = r.id and a.status = 'booked'
    and (a.starts_at at time zone tz)::date = (p_starts_at at time zone tz)::date;
  if n >= r.max_per_day and not staff then
    return app.blocked('daily_limit', 'You already have ' || r.name || ' booked that day. One per day keeps it fair for everyone.', null, null);
  end if;

  ends := p_starts_at + make_interval(mins => r.slot_minutes);
  insert into public.appointments (gym_id, resource_id, person_id, kind, starts_at, ends_at, blocked_until, source, booked_by)
  values (r.gym_id, r.id, p.id, r.kind, p_starts_at, ends, ends + make_interval(mins => r.buffer_minutes), p_source, app.uid())
  returning id into aid;
  if r.staff_person_id is not null then
    perform app.notify(r.gym_id, r.staff_person_id, 'appointment_booked', 'New ' || r.name || ' booking',
      p.first_name || ' ' || p.last_name || ' booked ' || app.day_label(p_starts_at, tz) || ' at ' || app.time_label(p_starts_at, tz) || '.',
      '/coach', array['push']);
  end if;
  return jsonb_build_object('ok', true, 'status', 'booked', 'appointment_id', aid);
end $$;

create or replace function public.cancel_appointment(p_appointment uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment;
  if a.id is null or not app.can_act_for(a.gym_id, a.person_id) then raise exception 'Not allowed'; end if;
  update public.appointments set status = 'cancelled', cancelled_at = now() where id = a.id and status = 'booked';
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
-- Kiosk lookup by QR code (staff only)
-- ---------------------------------------------------------------------
create or replace function public.person_by_checkin_code(p_gym uuid, p_code text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.people where gym_id = p_gym and checkin_code = p_code and archived_at is null and (app.is_staff(p_gym) or app.is_system())
$$;

-- ---------------------------------------------------------------------
-- Foundations: new members who join (online or at the desk) need it,
-- unless they've trained here before.
-- ---------------------------------------------------------------------
create or replace function app.foundations_on_join() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.source, '') in ('online','front_desk') and not new.is_sample
     and app.rule_bool(new.gym_id, 'foundations_required', true) then
    update public.people p set foundations_status = 'required'
    where p.id = new.person_id and p.foundations_status = 'not_required' and p.household_role = 'adult'
      and not exists (select 1 from public.check_ins c where c.person_id = p.id);
  end if;
  return null;
end $$;
drop trigger if exists memberships_foundations on public.memberships;
create trigger memberships_foundations after insert on public.memberships for each row execute function app.foundations_on_join();

create or replace function public.set_foundations(p_person uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  select gym_id into g from public.people where id = p_person;
  if g is null or not app.is_staff(g) then raise exception 'Not allowed'; end if;
  if p_status not in ('not_required','required','complete','exempt') then raise exception 'Bad status'; end if;
  update public.people set foundations_status = p_status,
    foundations_done_at = case when p_status = 'complete' then now() else foundations_done_at end
  where id = p_person;
end $$;

-- ---------------------------------------------------------------------
-- Coach sub requests
-- ---------------------------------------------------------------------
create or replace function public.cover_sub_request(p_request uuid, p_coach uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.sub_requests; s public.class_sessions; tz text;
begin
  select * into r from public.sub_requests where id = p_request for update;
  if r.id is null or not app.is_staff(r.gym_id) then raise exception 'Not allowed'; end if;
  if r.status <> 'open' then raise exception 'Someone already covered this class'; end if;
  select * into s from public.class_sessions where id = r.session_id;
  tz := app.gym_tz(r.gym_id);
  update public.class_sessions set
    coach_ids = array_append(array_remove(coach_ids, r.coach_person_id), p_coach), is_modified = true
  where id = r.session_id;
  update public.sub_requests set status = 'covered', covered_by = p_coach, resolved_at = now() where id = r.id;
  if r.coach_person_id is not null then
    perform app.notify(r.gym_id, r.coach_person_id, 'sub_covered', 'Your class is covered',
      (select first_name from public.people where id = p_coach) || ' is taking ' || s.name || ' on ' || app.day_label(s.starts_at, tz) || ' at ' || app.time_label(s.starts_at, tz) || '.',
      '/coach', array['push']);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Risk colors: 2+ no-shows in the last 7 days also makes someone Red.
-- ---------------------------------------------------------------------
create or replace function public.refresh_member_stats(p_gym uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not (app.is_staff(p_gym) or app.is_system()) then raise exception 'Not allowed'; end if;
  perform set_config('app.skip_audit', 'on', true);
  perform public.mark_no_shows(p_gym);

  update public.people p set last_visit_at = s.last_visit
  from (select person_id, max(checked_in_at) last_visit from public.check_ins where gym_id = p_gym group by person_id) s
  where p.id = s.person_id and p.gym_id = p_gym and p.last_visit_at is distinct from s.last_visit;

  with v as (
    select p.id, p.status, p.last_visit_at,
      (select count(*) from public.check_ins c where c.person_id = p.id and c.checked_in_at >= now() - interval '7 days') as last7,
      (select count(*) from public.check_ins c where c.person_id = p.id and c.checked_in_at >= now() - interval '35 days' and c.checked_in_at < now() - interval '7 days') / 4.0 as avg_week,
      (select count(*) from public.bookings b join public.class_sessions s on s.id = b.session_id
        where b.person_id = p.id and b.status = 'no_show' and s.starts_at >= now() - interval '7 days') as no_shows
    from public.people p where p.gym_id = p_gym and p.archived_at is null
  ), r as (
    select id, case
      when status not in ('active', 'past_due', 'trial') then 'green'
      when status = 'past_due' then 'red'
      when no_shows >= 2 then 'red'
      when last_visit_at is null or last_visit_at < now() - interval '10 days' then 'red'
      when last_visit_at < now() - interval '7 days' then 'yellow'
      when avg_week >= 1 and last7 <= avg_week * 0.6 then 'yellow'
      else 'green' end as risk
    from v
  )
  update public.people p set risk = r.risk from r where p.id = r.id and p.risk <> r.risk;
  get diagnostics n = row_count;
  return jsonb_build_object('risk_changed', n);
end $$;

-- ---------------------------------------------------------------------
-- Sample schedule: a realistic week, Recovery Room, PT and intros,
-- bookings (some full with a waitlist), past no-shows and late cancels.
-- ---------------------------------------------------------------------
create or replace function public.seed_sample_schedule(p_gym uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare coaches uuid[]; members uuid[]; tz text; today date; d int; tm text; i int := 0; s record; k int; nb int := 0; st text;
        cf_times text[] := array['05:00','06:00','09:00','12:00','16:30','17:30','18:30'];
begin
  if not (app.is_owner(p_gym) or app.is_system()) then raise exception 'Only the owner can load sample data'; end if;
  if exists (select 1 from public.class_templates where gym_id = p_gym and is_sample) then
    return jsonb_build_object('skipped', true);
  end if;
  perform set_config('app.skip_audit', 'on', true);
  tz := app.gym_tz(p_gym);
  today := (now() at time zone tz)::date;
  select array_agg(id order by first_name) into coaches from public.people where gym_id = p_gym and is_sample and 'coach' = any(tags);
  select array_agg(id order by first_name) into members from public.people
    where gym_id = p_gym and is_sample and status in ('active','trial','past_due') and household_role = 'adult' and not ('coach' = any(tags));
  if coaches is null or members is null then return jsonb_build_object('skipped', true, 'reason', 'no sample people'); end if;

  -- CrossFit Mon-Fri, 7 times a day
  for d in 1..5 loop
    foreach tm in array cf_times loop
      i := i + 1;
      insert into public.class_templates (gym_id, program_key, name, weekday, start_time, duration_min, capacity, room, coach_ids, starts_on, is_sample)
      values (p_gym, 'crossfit', 'CrossFit', d, tm::time, 60, case when tm in ('06:00','17:30') then 14 else 16 end, 'Main floor',
              array[coaches[1 + (i % array_length(coaches, 1))]], today - 21, true);
    end loop;
  end loop;
  -- Saturday
  insert into public.class_templates (gym_id, program_key, name, weekday, start_time, duration_min, capacity, room, coach_ids, starts_on, is_sample) values
    (p_gym, 'crossfit', 'CrossFit', 6, '08:00', 60, 20, 'Main floor', array[coaches[1]], today - 21, true),
    (p_gym, 'crossfit', 'Partner WOD', 6, '09:00', 60, 20, 'Main floor', array[coaches[2]], today - 21, true),
    (p_gym, 'open_gym', 'Open Gym', 6, '10:00', 90, 12, 'Main floor', '{}', today - 21, true),
    (p_gym, 'open_gym', 'Open Gym', 3, '19:30', 60, 10, 'Main floor', '{}', today - 21, true),
    (p_gym, 'foundations', 'Foundations', 2, '19:30', 60, 6, 'Back room', array[coaches[3]], today - 21, true),
    (p_gym, 'foundations', 'Foundations', 4, '19:30', 60, 6, 'Back room', array[coaches[3]], today - 21, true),
    (p_gym, 'youth', 'Youth Athletes 12–14', 1, '15:45', 45, 12, 'Turf', array[coaches[4]], today - 21, true),
    (p_gym, 'youth', 'Youth Athletes 12–14', 3, '15:45', 45, 12, 'Turf', array[coaches[4]], today - 21, true);

  perform public.generate_sessions(p_gym, today - 14, today + app.rule_num(p_gym, 'booking_window_days', 7)::int + 14);

  -- bookings: past two weeks attended (a few no-shows / late cancels), next 3 days booked
  for s in select * from public.class_sessions where gym_id = p_gym and is_sample and program_key in ('crossfit','open_gym')
           and local_date between today - 14 and today + 3 order by starts_at loop
    for k in 1..least(array_length(members, 1), s.capacity, (s.capacity * (0.45 + ((extract(epoch from s.starts_at)::bigint / 60) % 7) / 10.0))::int) loop
      st := case
        when s.starts_at > now() then 'booked'
        when (k + s.local_date - today) % 17 = 0 then 'no_show'
        when (k + s.local_date - today) % 23 = 0 then 'late_cancelled'
        else 'attended' end;
      insert into public.bookings (gym_id, session_id, person_id, status, source, is_sample, checked_in_at, cancelled_at, created_at)
      values (p_gym, s.id, members[1 + ((k * 7 + extract(doy from s.local_date)::int + extract(hour from s.starts_at)::int) % array_length(members, 1))],
              st, 'app', true,
              case when st = 'attended' then s.starts_at - interval '5 minutes' end,
              case when st = 'late_cancelled' then s.starts_at - interval '40 minutes' end,
              s.starts_at - interval '2 days')
      on conflict (session_id, person_id) do nothing;
      nb := nb + 1;
    end loop;
  end loop;
  -- make an upcoming class full with a waitlist
  for s in select * from public.class_sessions where gym_id = p_gym and is_sample and program_key = 'crossfit'
           and starts_at > now() and status = 'scheduled' order by starts_at limit 1 offset 2 loop
    for k in 1..array_length(members, 1) loop
      exit when (select booked_count from public.class_sessions where id = s.id) >= s.capacity
                and (select waitlist_count from public.class_sessions where id = s.id) >= 2;
      insert into public.bookings (gym_id, session_id, person_id, status, source, is_sample, waitlisted_at)
      values (p_gym, s.id, members[k],
              case when (select booked_count from public.class_sessions where id = s.id) < s.capacity then 'booked' else 'waitlisted' end,
              'app', true, now() - make_interval(mins => 60 - k))
      on conflict (session_id, person_id) do nothing;
    end loop;
  end loop;

  -- a few new members still need Foundations
  update public.people set foundations_status = 'required'
  where id in (select id from public.people where gym_id = p_gym and is_sample and status = 'trial' limit 3);

  -- Recovery Room, PT and intros
  insert into public.resources (gym_id, kind, name, description, staff_person_id, slot_minutes, buffer_minutes, min_notice_minutes, max_per_day, hours, sort_order, is_sample) values
    (p_gym, 'recovery', 'Infrared sauna', '1 person. Bring a towel; shower after.', null, 30, 15, 60, 1, null, 1, true),
    (p_gym, 'recovery', 'Compression boots', 'Normatec-style legs. 30 minutes.', null, 30, 0, 30, 1, null, 2, true),
    (p_gym, 'pt', 'Personal training with ' || (select first_name from public.people where id = coaches[1]), '1-on-1 coaching, 60 minutes.', coaches[1], 60, 0, 720, 1,
       '{"mon":[["10:00","12:00"],["13:00","16:00"]],"wed":[["10:00","12:00"],["13:00","16:00"]],"fri":[["10:00","12:00"]]}'::jsonb, 3, true),
    (p_gym, 'intro', 'Intro session', 'Meet a coach, move a little, talk goals. Free.', coaches[2], 30, 0, 120, 1,
       '{"mon":[["07:00","09:00"],["13:00","16:00"]],"tue":[["07:00","09:00"],["13:00","16:00"]],"wed":[["07:00","09:00"],["13:00","16:00"]],"thu":[["07:00","09:00"],["13:00","16:00"]],"fri":[["07:00","09:00"]],"sat":[["10:00","11:30"]]}'::jsonb, 4, true);

  -- the sample Unlimited plan includes the Recovery Room
  update public.plans set allowed_programs = array['crossfit','open_gym','oly','bootcamp','foundations','recovery']
  where gym_id = p_gym and is_sample and name like 'Unlimited%' and coalesce(array_length(allowed_programs, 1), 0) = 0;

  return jsonb_build_object('templates', (select count(*) from public.class_templates where gym_id = p_gym and is_sample), 'bookings', nb);
end $$;


-- ---------------------------------------------------------------------
-- Schedule trend lines for the dashboard cards (12 weeks, Monday start)
-- ---------------------------------------------------------------------
create or replace function public.schedule_series(p_gym uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tz text; wk0 date;
begin
  if not app.is_desk(p_gym) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(p_gym);
  wk0 := date_trunc('week', (now() at time zone tz)::date)::date;
  return (
    select jsonb_agg(jsonb_build_object('start', w,
      'booked',   (select count(*) from bookings b join class_sessions s on s.id = b.session_id where s.gym_id = p_gym and s.local_date >= w and s.local_date < w + 7 and b.status in ('booked','attended','no_show','late_cancelled')),
      'attended', (select count(*) from bookings b join class_sessions s on s.id = b.session_id where s.gym_id = p_gym and s.local_date >= w and s.local_date < w + 7 and b.status = 'attended'),
      'no_show',  (select count(*) from bookings b join class_sessions s on s.id = b.session_id where s.gym_id = p_gym and s.local_date >= w and s.local_date < w + 7 and b.status = 'no_show'),
      'late',     (select count(*) from bookings b join class_sessions s on s.id = b.session_id where s.gym_id = p_gym and s.local_date >= w and s.local_date < w + 7 and b.status = 'late_cancelled'),
      'capacity', (select coalesce(sum(capacity), 0) from class_sessions s where s.gym_id = p_gym and s.status = 'scheduled' and s.local_date >= w and s.local_date < w + 7 and s.program_key not in ('open_gym'))
    ) order by w)
    from (select (wk0 - 7 * g)::date as w from generate_series(0, 11) g) x
  );
end $$;


create or replace function public.waitlist_position(p_booking uuid)
returns int language plpgsql stable security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_booking;
  if b.id is null or not app.can_act_for(b.gym_id, b.person_id) or b.status <> 'waitlisted' then return null; end if;
  return (select count(*) + 1 from public.bookings x where x.session_id = b.session_id and x.status = 'waitlisted' and x.waitlisted_at < b.waitlisted_at);
end $$;

-- Wipe sample data now also removes the sample schedule.
create or replace function public.wipe_sample_data(p_gym uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not app.is_owner(p_gym) then raise exception 'Only the owner can wipe sample data'; end if;
  perform set_config('app.skip_audit', 'on', true);
  delete from public.bookings          where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.appointments      where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.class_sessions    where gym_id = p_gym and is_sample;
  delete from public.class_templates   where gym_id = p_gym and is_sample;
  delete from public.resources         where gym_id = p_gym and is_sample;
  update public.class_sessions  set coach_ids = (select coalesce(array_agg(c), '{}') from unnest(coach_ids) c where c not in (select id from public.people where gym_id = p_gym and is_sample)) where gym_id = p_gym;
  update public.class_templates set coach_ids = (select coalesce(array_agg(c), '{}') from unnest(coach_ids) c where c not in (select id from public.people where gym_id = p_gym and is_sample)) where gym_id = p_gym;
  delete from public.activities        where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.waiver_signatures where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.check_ins         where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.memberships       where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.leads             where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  update public.households set payer_person_id = null where gym_id = p_gym and payer_person_id in (select id from public.people where gym_id = p_gym and is_sample);
  update public.people set household_id = null where gym_id = p_gym and not is_sample and household_id in (select id from public.households where gym_id = p_gym and is_sample);
  delete from public.people            where gym_id = p_gym and is_sample;
  get diagnostics n = row_count;
  delete from public.households        where gym_id = p_gym and is_sample;
  delete from public.plans             where gym_id = p_gym and is_sample and id not in (select plan_id from public.memberships where plan_id is not null);
  insert into public.audit_log (gym_id, actor, table_name, action, after)
  values (p_gym, app.uid(), 'sample_data', 'wipe', jsonb_build_object('people_removed', n));
  return jsonb_build_object('people_removed', n);
end $$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
revoke all on public.app_keys from authenticated, anon;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on all functions in schema app to anon, authenticated, service_role;

do $$
declare f text;
begin
  foreach f in array array[
    'generate_sessions(uuid, date, date)', 'apply_template(uuid)', 'cancel_session(uuid, text)', 'restore_session(uuid)',
    'add_closure(uuid, date, text)', 'remove_closure(uuid, date)', 'end_template(uuid)',
    'book_class(uuid, uuid, text, boolean)', 'cancel_booking(uuid, boolean)', 'update_session(uuid, jsonb)',
    'check_in(uuid, uuid, text)', 'undo_check_in(uuid)', 'mark_no_shows(uuid)',
    'appointment_slots(uuid, date)', 'book_appointment(uuid, uuid, timestamptz, text)', 'cancel_appointment(uuid)',
    'person_by_checkin_code(uuid, text)', 'set_foundations(uuid, text)', 'cover_sub_request(uuid, uuid)',
    'refresh_member_stats(uuid)', 'seed_sample_schedule(uuid)', 'schedule_series(uuid)', 'waitlist_position(uuid)', 'wipe_sample_data(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- Load the sample schedule for gyms that already have sample members.
do $$
declare g uuid;
begin
  for g in select distinct gym_id from public.people where is_sample and 'coach' = any(tags) loop
    perform public.seed_sample_schedule(g);
  end loop;
end $$;

-- No-shows every 10 minutes when pg_cron is available (the daily job and
-- page loads also catch them).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('mark-no-shows', '*/10 * * * *', $c$ select public.mark_no_shows(id) from public.gyms $c$);
  end if;
exception when others then
  raise notice 'pg_cron not scheduled: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
