-- =====================================================================
-- Phase 6: staff profiles, certifications, pay rates, hours, pay periods,
-- payroll summaries, owner / coach dashboards and reports.
-- Re-runnable. Money never leaves the database for people who may not see it:
-- the summary and report functions check the caller's role.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
alter table public.payments add column if not exists fee_cents int;   -- Stripe processing fee (accounting export)

create table if not exists public.staff_profiles (
  person_id     uuid primary key references public.people(id) on delete cascade,
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  title         text,
  employment    text not null default 'w2' check (employment in ('w2','1099')),
  payroll_id    text,                                  -- employee / file number in Gusto, ADP or QuickBooks
  availability  jsonb not null default '{}'::jsonb,    -- {"mon":"5-9am, 4-7pm", ...}
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.certifications (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  person_id     uuid not null references public.people(id) on delete cascade,
  name          text not null,
  issued_on     date,
  expires_on    date,
  note          text,
  reminded      text,                                  -- null, 'soon', 'expired'
  created_at    timestamptz not null default now()
);
create index if not exists certifications_person on public.certifications (person_id);

create table if not exists public.pay_rates (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  person_id       uuid not null references public.people(id) on delete cascade,
  work_type       text not null check (work_type in ('class','pt','intro','admin','management','sales','other')),
  unit            text not null check (unit in ('per_class','per_session','per_hour','per_period','per_sale')),
  rate_cents      int not null check (rate_cents >= 0),
  effective_from  date not null default current_date,
  note            text,
  created_at      timestamptz not null default now(),
  unique (person_id, work_type, effective_from)
);

create table if not exists public.time_entries (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  person_id       uuid not null references public.people(id) on delete cascade,
  work_type       text not null check (work_type in ('class','pt','intro','admin','management','sales','other')),
  source          text not null check (source in ('class','appointment','clock','manual')),
  session_id      uuid references public.class_sessions(id) on delete cascade,
  appointment_id  uuid references public.appointments(id) on delete cascade,
  work_date       date not null,
  started_at      timestamptz,
  ended_at        timestamptz,
  minutes         int not null default 0 check (minutes >= 0),
  units           numeric not null default 1,
  status          text not null default 'pending' check (status in ('auto','pending','approved','rejected')),
  note            text,
  created_by      uuid,
  reviewed_by     uuid,
  reviewed_at     timestamptz,
  is_sample       boolean not null default false,
  created_at      timestamptz not null default now()
);
create unique index if not exists time_entries_session on public.time_entries (session_id, person_id) where session_id is not null;
create unique index if not exists time_entries_appt on public.time_entries (appointment_id, person_id) where appointment_id is not null;
create index if not exists time_entries_gym_date on public.time_entries (gym_id, work_date);
create index if not exists time_entries_person on public.time_entries (person_id, work_date);

create table if not exists public.pay_periods (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null references public.gyms(id) on delete cascade,
  starts_on    date not null,
  ends_on      date not null,
  status       text not null default 'open' check (status in ('open','approved','exported')),
  approved_by  uuid,
  approved_at  timestamptz,
  exported_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (gym_id, starts_on)
);

-- Frozen copy of an approved period's pay lines (only people allowed to see pay can read it)
create table if not exists public.payroll_lines (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null references public.gyms(id) on delete cascade,
  period_id    uuid not null references public.pay_periods(id) on delete cascade,
  person_id    uuid not null references public.people(id) on delete cascade,
  work_type    text not null,
  unit         text,
  units        numeric not null default 0,
  minutes      int not null default 0,
  rate_cents   int,
  amount_cents int
);
create index if not exists payroll_lines_period on public.payroll_lines (period_id);

-- When a member turns yellow / red (for the at-risk outcomes report)
create table if not exists public.risk_events (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  person_id   uuid not null references public.people(id) on delete cascade,
  risk        text not null,
  flagged_at  timestamptz not null default now()
);
create index if not exists risk_events_gym on public.risk_events (gym_id, flagged_at);

-- ---------------------------------------------------------------------
-- Who can see pay. Owner always; managers only if the owner allows it.
-- ---------------------------------------------------------------------
create or replace function app.sees_pay(p_gym uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_owner(p_gym) or (app.role_in(p_gym) = 'manager' and app.rule_bool(p_gym, 'manager_sees_pay', false)) or app.is_system()
$$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.staff_profiles enable row level security;
alter table public.certifications enable row level security;
alter table public.pay_rates      enable row level security;
alter table public.time_entries   enable row level security;
alter table public.pay_periods    enable row level security;
alter table public.payroll_lines  enable row level security;
alter table public.risk_events    enable row level security;

drop policy if exists sp_read on public.staff_profiles;
drop policy if exists sp_write on public.staff_profiles;
create policy sp_read on public.staff_profiles for select using (app.is_staff(gym_id));
create policy sp_write on public.staff_profiles for all using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));

drop policy if exists cert_read on public.certifications;
drop policy if exists cert_write on public.certifications;
create policy cert_read on public.certifications for select using (app.is_admin(gym_id) or person_id in (select app.my_person_ids()));
create policy cert_write on public.certifications for all
  using (app.is_admin(gym_id) or (app.is_staff(gym_id) and person_id in (select app.my_person_ids())))
  with check (app.is_admin(gym_id) or (app.is_staff(gym_id) and person_id in (select app.my_person_ids())));

drop policy if exists rate_read on public.pay_rates;
drop policy if exists rate_write on public.pay_rates;
create policy rate_read on public.pay_rates for select using (app.sees_pay(gym_id) or person_id in (select app.my_person_ids()));
create policy rate_write on public.pay_rates for all using (app.sees_pay(gym_id)) with check (app.sees_pay(gym_id));

drop policy if exists te_read on public.time_entries;
drop policy if exists te_insert on public.time_entries;
drop policy if exists te_update on public.time_entries;
drop policy if exists te_delete on public.time_entries;
create policy te_read on public.time_entries for select using (app.is_admin(gym_id) or person_id in (select app.my_person_ids()));
create policy te_insert on public.time_entries for insert with check (app.is_admin(gym_id) or (app.is_staff(gym_id) and person_id in (select app.my_person_ids())));
create policy te_update on public.time_entries for update
  using (app.is_admin(gym_id) or (person_id in (select app.my_person_ids()) and status = 'pending'))
  with check (app.is_admin(gym_id) or (person_id in (select app.my_person_ids()) and status = 'pending'));
create policy te_delete on public.time_entries for delete
  using ((app.is_admin(gym_id) and source in ('clock','manual')) or (person_id in (select app.my_person_ids()) and status = 'pending'));

drop policy if exists pp_read on public.pay_periods;
create policy pp_read on public.pay_periods for select using (app.is_staff(gym_id));

drop policy if exists pl_read on public.payroll_lines;
create policy pl_read on public.payroll_lines for select using (app.sees_pay(gym_id) or person_id in (select app.my_person_ids()));

drop policy if exists re_read on public.risk_events;
create policy re_read on public.risk_events for select using (app.is_desk(gym_id));

do $$
declare t text;
begin
  foreach t in array array['staff_profiles','certifications','pay_rates','time_entries','pay_periods'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function app.audit()', t, t);
  end loop;
end $$;
drop trigger if exists staff_profiles_touch on public.staff_profiles;
create trigger staff_profiles_touch before update on public.staff_profiles for each row execute function app.touch();

-- "Me" also covers the person a staff login is linked to (gym_users.person_id), not only people.user_id,
-- so staff whose profile was linked at invite time can log their own hours and certifications.
create or replace function app.my_person_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  with me as (
    select p.id, p.household_id, p.household_role
    from public.people p
    where p.archived_at is null
      and (p.user_id = app.uid() or p.id in (select gu.person_id from public.gym_users gu where gu.user_id = app.uid() and gu.person_id is not null))
  )
  select id from me
  union
  select p.id from public.people p join me on p.household_id = me.household_id
  where me.household_id is not null and me.household_role = 'adult' and p.archived_at is null
$$;

-- Only the owner decides whether managers see pay
create or replace function app.guard_pay_rule() returns trigger
language plpgsql as $$
begin
  if (old.rules ->> 'manager_sees_pay') is distinct from (new.rules ->> 'manager_sees_pay') and not (app.is_owner(new.gym_id) or app.is_system()) then
    raise exception 'Only the owner can change who sees pay.';
  end if;
  return new;
end $$;
drop trigger if exists gym_settings_pay_rule on public.gym_settings;
create trigger gym_settings_pay_rule before update on public.gym_settings for each row execute function app.guard_pay_rule();

-- ---------------------------------------------------------------------
-- Pay periods
-- ---------------------------------------------------------------------
-- The pay period that contains a day. Rules: pay_frequency (weekly, biweekly, semimonthly, monthly)
-- and pay_period_anchor (any day a period starts on).
create or replace function app.period_bounds(p_gym uuid, p_day date, out starts_on date, out ends_on date)
language plpgsql stable security definer set search_path = public as $$
declare f text; a date; n int;
begin
  select coalesce(rules ->> 'pay_frequency', 'biweekly'), coalesce(nullif(rules ->> 'pay_period_anchor', '')::date, date '2026-01-05')
    into f, a from public.gym_settings where gym_id = p_gym;
  f := coalesce(f, 'biweekly'); a := coalesce(a, date '2026-01-05');
  if f in ('weekly', 'biweekly') then
    n := case when f = 'weekly' then 7 else 14 end;
    starts_on := a + (floor((p_day - a)::numeric / n) * n)::int;
    ends_on := starts_on + n - 1;
  elsif f = 'semimonthly' then
    if extract(day from p_day) <= 15 then
      starts_on := date_trunc('month', p_day)::date; ends_on := starts_on + 14;
    else
      starts_on := date_trunc('month', p_day)::date + 15; ends_on := (date_trunc('month', p_day) + interval '1 month')::date - 1;
    end if;
  else
    starts_on := date_trunc('month', p_day)::date; ends_on := (date_trunc('month', p_day) + interval '1 month')::date - 1;
  end if;
end $$;

create or replace function app.day_locked(p_gym uuid, p_day date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pay_periods where gym_id = p_gym and status <> 'open' and p_day between starts_on and ends_on)
$$;

-- time entry rules: minutes from start/end, staff entries wait for approval, approved periods are locked
create or replace function app.time_entry_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE','DELETE') and not (tg_op = 'DELETE' and old.is_sample) and app.day_locked(old.gym_id, old.work_date) and not app.is_system() and coalesce(current_setting('app.payroll_unlock', true), '') <> 'on' then
    raise exception 'That pay period is approved. Reopen it first.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if app.day_locked(new.gym_id, new.work_date) and not app.is_system() and coalesce(current_setting('app.payroll_unlock', true), '') <> 'on' then
    raise exception 'That pay period is approved. Reopen it first.';
  end if;
  if new.started_at is not null and new.ended_at is not null then
    if new.ended_at <= new.started_at then raise exception 'The end time has to be after the start time.'; end if;
    new.minutes := round(extract(epoch from (new.ended_at - new.started_at)) / 60);
  end if;
  if new.source in ('clock','manual') and not (app.is_admin(new.gym_id) or app.is_system()) then
    new.status := 'pending';           -- staff can't approve their own hours
    new.reviewed_by := null; new.reviewed_at := null;
  end if;
  if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, app.uid()); end if;
  return new;
end $$;
drop trigger if exists time_entries_guard on public.time_entries;
create trigger time_entries_guard before insert or update or delete on public.time_entries for each row execute function app.time_entry_guard();

-- Classes coached (after subs) and PT / intro sessions become time entries automatically.
create or replace function app.sync_hours(p_gym uuid, p_from date, p_to date) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; k int;
begin
  -- classes that have finished, one entry per coach on the class (a sub replaces the original coach)
  insert into public.time_entries (gym_id, person_id, work_type, source, session_id, work_date, started_at, ended_at, units, status, is_sample)
  select s.gym_id, c, 'class', 'class', s.id, s.local_date, s.starts_at, s.ends_at, 1, 'auto', s.is_sample
  from public.class_sessions s cross join lateral unnest(s.coach_ids) c
  where s.gym_id = p_gym and s.status = 'scheduled' and s.ends_at <= now() and s.local_date between p_from and p_to
    and not app.day_locked(p_gym, s.local_date)
    and exists (select 1 from public.people p where p.id = c)
  on conflict (session_id, person_id) where session_id is not null do nothing;
  get diagnostics k = row_count; n := n + k;
  -- remove class entries that no longer match (class cancelled, or another coach took it)
  delete from public.time_entries te using public.class_sessions s
  where te.gym_id = p_gym and te.source = 'class' and te.session_id = s.id and te.work_date between p_from and p_to
    and not app.day_locked(p_gym, te.work_date)
    and (s.status <> 'scheduled' or not (te.person_id = any(s.coach_ids)));
  -- PT and intro sessions the client showed up to
  insert into public.time_entries (gym_id, person_id, work_type, source, appointment_id, work_date, started_at, ended_at, units, status, is_sample)
  select a.gym_id, r.staff_person_id, r.kind, 'appointment', a.id, (a.starts_at at time zone app.gym_tz(p_gym))::date, a.starts_at, a.ends_at, 1, 'auto', a.is_sample
  from public.appointments a join public.resources r on r.id = a.resource_id
  where a.gym_id = p_gym and r.kind in ('pt','intro') and r.staff_person_id is not null and a.status = 'attended'
    and (a.starts_at at time zone app.gym_tz(p_gym))::date between p_from and p_to
    and not app.day_locked(p_gym, (a.starts_at at time zone app.gym_tz(p_gym))::date)
  on conflict (appointment_id, person_id) where appointment_id is not null do nothing;
  get diagnostics k = row_count; n := n + k;
  delete from public.time_entries te using public.appointments a
  where te.gym_id = p_gym and te.source = 'appointment' and te.appointment_id = a.id and te.work_date between p_from and p_to
    and not app.day_locked(p_gym, te.work_date) and a.status <> 'attended';
  return n;
end $$;

-- The pay rate in force on a day
create or replace function app.rate_for(p_person uuid, p_type text, p_day date) returns public.pay_rates
language sql stable security definer set search_path = public as $$
  select * from public.pay_rates where person_id = p_person and work_type = p_type and effective_from <= p_day
  order by effective_from desc limit 1
$$;

-- Live pay lines for a period (not checked: callers check permissions)
create or replace function app.period_lines(p_gym uuid, p_start date, p_end date)
returns table (person_id uuid, work_type text, unit text, units numeric, minutes int, rate_cents int, amount_cents int, entries int)
language sql stable security definer set search_path = public as $$
  with e as (
    select te.person_id, te.work_type, te.units, te.minutes, r.unit, r.rate_cents
    from public.time_entries te
    left join lateral (select * from app.rate_for(te.person_id, te.work_type, te.work_date)) r on true
    where te.gym_id = p_gym and te.work_date between p_start and p_end and te.status in ('auto','approved')
  ), hourly as (
    select e.person_id, e.work_type, max(e.unit) unit, sum(e.units) units, sum(e.minutes)::int minutes, max(e.rate_cents) rate_cents,
      sum(case when e.rate_cents is null then null
               when e.unit = 'per_hour' then round(e.minutes * e.rate_cents / 60.0)
               when e.unit = 'per_period' then 0
               else round(e.units * e.rate_cents) end)::int amount_cents,
      count(*)::int entries
    from e group by e.person_id, e.work_type
  ), flat as (
    -- flat amounts per pay period (e.g. management), for staff whose rate is in force at the period's end
    select distinct on (pr.person_id, pr.work_type) pr.person_id, pr.work_type, pr.unit, 1::numeric units, 0 minutes, pr.rate_cents, pr.rate_cents amount_cents, 0 entries
    from public.pay_rates pr
    where pr.gym_id = p_gym and pr.effective_from <= p_end
    order by pr.person_id, pr.work_type, pr.effective_from desc
  )
  select h.person_id, h.work_type, h.unit, h.units, h.minutes, h.rate_cents, h.amount_cents, h.entries from hourly h
  where not exists (select 1 from flat f where f.person_id = h.person_id and f.work_type = h.work_type and f.unit = 'per_period')
  union all
  select f.person_id, f.work_type, f.unit, f.units, f.minutes, f.rate_cents, f.amount_cents, f.entries from flat f
  where f.unit = 'per_period' and f.rate_cents > 0
    and exists (select 1 from public.people p where p.id = f.person_id and p.archived_at is null)
    and not exists (select 1 from public.staff_profiles sp where sp.person_id = f.person_id and not sp.is_active)
$$;

-- Payroll summary for the period that contains p_day. Owner (and managers if allowed) see everyone;
-- other staff see only their own lines.
create or replace function public.payroll_summary(p_gym uuid, p_day date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b record; pp public.pay_periods; all_ boolean; me uuid[]; lines jsonb; tz text;
begin
  if not (app.is_staff(p_gym) or app.is_system()) then raise exception 'Not allowed'; end if;
  all_ := app.sees_pay(p_gym);
  me := array(select app.my_person_ids());
  select * into b from app.period_bounds(p_gym, p_day);
  select * into pp from public.pay_periods where gym_id = p_gym and starts_on = b.starts_on;
  if pp.id is null or pp.status = 'open' then
    perform app.sync_hours(p_gym, b.starts_on, least(b.ends_on, (now() at time zone app.gym_tz(p_gym))::date));
  end if;
  with l as (
    select x.person_id, x.work_type, x.unit, x.units, x.minutes, x.rate_cents, x.amount_cents from public.payroll_lines x where pp.id is not null and pp.status <> 'open' and x.period_id = pp.id
    union all
    select y.person_id, y.work_type, y.unit, y.units, y.minutes, y.rate_cents, y.amount_cents from app.period_lines(p_gym, b.starts_on, b.ends_on) y where pp.id is null or pp.status = 'open'
  ), v as (select * from l where all_ or l.person_id = any(me))
  select coalesce(jsonb_agg(s order by s ->> 'name'), '[]'::jsonb) into lines from (
    select jsonb_build_object(
      'person_id', p.id, 'name', p.first_name || ' ' || p.last_name, 'payroll_id', sp.payroll_id, 'employment', coalesce(sp.employment, 'w2'),
      'lines', jsonb_agg(jsonb_build_object('work_type', v.work_type, 'unit', v.unit, 'units', v.units, 'minutes', v.minutes, 'rate_cents', v.rate_cents, 'amount_cents', v.amount_cents) order by v.work_type),
      'minutes', sum(v.minutes), 'amount_cents', sum(v.amount_cents), 'missing_rate', bool_or(v.rate_cents is null),
      'pending', (select count(*) from public.time_entries t where t.person_id = p.id and t.status = 'pending' and t.work_date between b.starts_on and b.ends_on)) s
    from v join public.people p on p.id = v.person_id left join public.staff_profiles sp on sp.person_id = p.id
    group by p.id, sp.payroll_id, sp.employment
  ) q(s);
  return jsonb_build_object('starts_on', b.starts_on, 'ends_on', b.ends_on, 'status', coalesce(pp.status, 'open'), 'approved_at', pp.approved_at,
    'exported_at', pp.exported_at, 'sees_all', all_, 'staff', lines,
    'pending', (select count(*) from public.time_entries t where t.gym_id = p_gym and t.status = 'pending' and t.work_date between b.starts_on and b.ends_on
                 and (all_ or app.is_admin(p_gym) or t.person_id = any(me))),
    'total_cents', (select sum((s ->> 'amount_cents')::bigint) from jsonb_array_elements(lines) s),
    'total_minutes', (select sum((s ->> 'minutes')::bigint) from jsonb_array_elements(lines) s));
end $$;

create or replace function public.approve_period(p_gym uuid, p_day date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b record; pid uuid; pend int;
begin
  if not app.sees_pay(p_gym) then raise exception 'Only the owner (or a manager allowed to see pay) can approve payroll.'; end if;
  select * into b from app.period_bounds(p_gym, p_day);
  if b.ends_on >= (now() at time zone app.gym_tz(p_gym))::date then
    return app.blocked('not_ended', 'This pay period hasn''t ended yet.', null, null);
  end if;
  perform app.sync_hours(p_gym, b.starts_on, b.ends_on);
  select count(*) into pend from public.time_entries where gym_id = p_gym and status = 'pending' and work_date between b.starts_on and b.ends_on;
  if pend > 0 then
    return app.blocked('pending', pend || ' hour ' || case when pend = 1 then 'entry is' else 'entries are' end || ' still waiting for approval.', 'Review hours', '/admin/staff?tab=hours');
  end if;
  insert into public.pay_periods (gym_id, starts_on, ends_on) values (p_gym, b.starts_on, b.ends_on)
  on conflict (gym_id, starts_on) do update set ends_on = excluded.ends_on returning id into pid;
  delete from public.payroll_lines where period_id = pid;
  insert into public.payroll_lines (gym_id, period_id, person_id, work_type, unit, units, minutes, rate_cents, amount_cents)
  select p_gym, pid, l.person_id, l.work_type, l.unit, l.units, l.minutes, l.rate_cents, l.amount_cents from app.period_lines(p_gym, b.starts_on, b.ends_on) l;
  update public.pay_periods set status = 'approved', approved_by = app.uid(), approved_at = now() where id = pid;
  return jsonb_build_object('ok', true, 'period_id', pid);
end $$;

create or replace function public.reopen_period(p_gym uuid, p_day date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b record;
begin
  if not app.sees_pay(p_gym) then raise exception 'Not allowed'; end if;
  select * into b from app.period_bounds(p_gym, p_day);
  update public.pay_periods set status = 'open', approved_by = null, approved_at = null, exported_at = null where gym_id = p_gym and starts_on = b.starts_on;
  delete from public.payroll_lines where period_id in (select id from public.pay_periods where gym_id = p_gym and starts_on = b.starts_on);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.mark_period_exported(p_gym uuid, p_day date) returns void
language plpgsql security definer set search_path = public as $$
declare b record;
begin
  if not app.sees_pay(p_gym) then raise exception 'Not allowed'; end if;
  select * into b from app.period_bounds(p_gym, p_day);
  update public.pay_periods set status = 'exported', exported_at = now() where gym_id = p_gym and starts_on = b.starts_on and status <> 'open';
end $$;

-- Clock in / out for the signed-in staff member
create or replace function public.clock(p_gym uuid, p_in boolean, p_work_type text default 'admin', p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid; open_e public.time_entries; tz text;
begin
  if not app.is_staff(p_gym) then raise exception 'Not allowed'; end if;
  select coalesce(gu.person_id, (select id from public.people where gym_id = p_gym and user_id = app.uid() and archived_at is null limit 1))
    into me from public.gym_users gu where gu.gym_id = p_gym and gu.user_id = app.uid();
  if me is null then return app.blocked('no_profile', 'Your login isn''t linked to a staff profile yet. Ask the owner.', null, null); end if;
  tz := app.gym_tz(p_gym);
  select * into open_e from public.time_entries where person_id = me and source = 'clock' and ended_at is null order by started_at desc limit 1;
  if p_in then
    if open_e.id is not null then return app.blocked('open', 'You''re already clocked in.', null, null); end if;
    insert into public.time_entries (gym_id, person_id, work_type, source, work_date, started_at, status, note, created_by)
    values (p_gym, me, coalesce(p_work_type, 'admin'), 'clock', (now() at time zone tz)::date, date_trunc('minute', now()), 'pending', p_note, app.uid());
    return jsonb_build_object('ok', true, 'clocked_in', true);
  end if;
  if open_e.id is null then return app.blocked('closed', 'You''re not clocked in.', null, null); end if;
  update public.time_entries set ended_at = greatest(date_trunc('minute', now()), started_at + interval '1 minute'), note = coalesce(p_note, note) where id = open_e.id;
  return jsonb_build_object('ok', true, 'clocked_in', false, 'minutes', (select minutes from public.time_entries where id = open_e.id));
end $$;

create or replace function public.review_time(p_ids uuid[], p_approve boolean) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.time_entries set status = case when p_approve then 'approved' else 'rejected' end, reviewed_by = app.uid(), reviewed_at = now()
  where id = any(p_ids) and app.is_admin(gym_id) and source in ('clock','manual')
    and (started_at is null or ended_at is not null);   -- an open clock-in can't be approved yet
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Certifications: remind 30 days ahead and on expiry. Risk history.
-- ---------------------------------------------------------------------
create or replace function app.staff_daily(p_gym uuid) returns int
language plpgsql security definer set search_path = public as $$
declare c record; n int := 0; owner uuid; today date;
begin
  today := (now() at time zone app.gym_tz(p_gym))::date;
  select person_id into owner from public.gym_users where gym_id = p_gym and role = 'owner' order by created_at limit 1;
  for c in select ce.*, p.first_name, p.last_name from public.certifications ce join public.people p on p.id = ce.person_id
           where ce.gym_id = p_gym and ce.expires_on is not null and p.archived_at is null
             and ((ce.expires_on < today and coalesce(ce.reminded, '') <> 'expired')
               or (ce.expires_on >= today and ce.expires_on <= today + 30 and ce.reminded is null)) loop
    perform app.notify(p_gym, c.person_id, 'cert',
      case when c.expires_on < today then 'Your ' || c.name || ' has expired' else 'Your ' || c.name || ' expires ' || to_char(c.expires_on, 'FMMon FMDD') end,
      'Renew it and update your profile.', '/coach/hours', array['app','push']);
    if owner is not null and owner <> c.person_id then
      perform app.notify(p_gym, owner, 'cert',
        c.first_name || ' ' || c.last_name || ': ' || c.name || case when c.expires_on < today then ' expired' else ' expires ' || to_char(c.expires_on, 'FMMon FMDD') end,
        'Open their staff profile to update it.', '/admin/staff/' || c.person_id, array['app']);
    end if;
    update public.certifications set reminded = case when c.expires_on < today then 'expired' else 'soon' end where id = c.id;
    n := n + 1;
  end loop;
  perform app.sync_hours(p_gym, today - 14, today);
  return n;
end $$;

create or replace function app.people_risk_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.risk in ('yellow','red') and old.risk is distinct from new.risk and new.status in ('active','past_due','trial') then
    insert into public.risk_events (gym_id, person_id, risk) values (new.gym_id, new.id, new.risk);
  end if;
  return null;
end $$;
drop trigger if exists people_risk_event on public.people;
create trigger people_risk_event after update of risk on public.people for each row execute function app.people_risk_event();

-- daily jobs ride on the 5-minute CRM tick
create or replace function public.crm_tick(p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; m int; c record; camp int := 0; runs int; daily int; certs int := 0;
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
  if extract(minute from now()) < 5 then certs := app.staff_daily(p_gym); end if;   -- once an hour is plenty
  return jsonb_build_object('intro_no_shows', n, 'lifecycle_changed', m, 'campaigns', camp, 'enrolled_daily', daily, 'runs', runs, 'cert_reminders', certs);
end $$;

-- ---------------------------------------------------------------------
-- Metric building blocks. Every dashboard number and its report use these,
-- so they always agree.
-- ---------------------------------------------------------------------
-- Paying member on a day: a membership on a recurring plan (monthly / weekly / yearly, not packs,
-- drop-ins, intros or trials) that has started and not ended, and isn't frozen. Staff don't count.
create or replace function app.paying_ids(p_gym uuid, p_day date) returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct m.person_id
  from public.memberships m join public.plans pl on pl.id = m.plan_id join public.people p on p.id = m.person_id
  where m.gym_id = p_gym and pl.kind in ('recurring','per_week','youth') and m.status <> 'pending'
    and coalesce(m.start_date, m.created_at::date) <= p_day
    and (m.end_date is null or m.end_date > p_day)
    and (m.status not in ('cancelled','expired') or m.end_date is not null)
    and not exists (select 1 from public.freezes f where f.membership_id = m.id and f.status <> 'cancelled' and p_day >= f.start_date and p_day < f.end_date)
    and not ('staff' = any(p.tags)) and p.archived_at is null
$$;
create or replace function app.paying_count(p_gym uuid, p_day date) returns int
language sql stable security definer set search_path = public as $$ select count(*)::int from app.paying_ids(p_gym, p_day) $$;

-- Joined: first day of a person's first paid membership falls in the range
create or replace function app.joined_ids(p_gym uuid, p_from date, p_to date) returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.person_id from public.memberships m join public.plans pl on pl.id = m.plan_id join public.people p on p.id = m.person_id
  where m.gym_id = p_gym and pl.kind in ('recurring','per_week','youth') and m.status <> 'pending' and not ('staff' = any(p.tags))
  group by m.person_id having min(coalesce(m.start_date, m.created_at::date)) between p_from and p_to
$$;

-- Cancelled: last paid day falls in the range and they had no other paid membership the next day
create or replace function app.cancelled_ids(p_gym uuid, p_from date, p_to date) returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct m.person_id from public.memberships m join public.plans pl on pl.id = m.plan_id join public.people p on p.id = m.person_id
  where m.gym_id = p_gym and pl.kind in ('recurring','per_week','youth') and m.status in ('cancelled','expired')
    and m.end_date between p_from + 1 and p_to + 1 and not ('staff' = any(p.tags))
    and m.person_id not in (select app.paying_ids(p_gym, m.end_date))
$$;

-- Money in: payments that succeeded, less refunds, by when they were paid (gym time)
create or replace function app.net_collected(p_gym uuid, p_from date, p_to date) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount_cents - refunded_cents), 0)::bigint from public.payments
  where gym_id = p_gym and status in ('succeeded','partially_refunded','refunded')
    and created_at >= (p_from::timestamp at time zone app.gym_tz(p_gym)) and created_at < ((p_to + 1)::timestamp at time zone app.gym_tz(p_gym))
$$;

-- Monthly recurring revenue: today's paying memberships at their monthly price
create or replace function app.mrr(p_gym uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(round(coalesce(m.price_cents, pl.price_cents) * case pl.interval when 'week' then 52.0 / 12 when 'year' then 1.0 / 12 else 1 end)), 0)::bigint
  from public.memberships m join public.plans pl on pl.id = m.plan_id
  where m.gym_id = p_gym and m.status in ('active','past_due') and pl.kind in ('recurring','per_week','youth')
    and m.person_id in (select app.paying_ids(p_gym, (now() at time zone app.gym_tz(p_gym))::date))
$$;

create or replace function app.month_start(p_gym uuid, p_back int) returns date
language sql stable security definer set search_path = public as $$
  select (date_trunc('month', (now() at time zone app.gym_tz(p_gym))::date) - make_interval(months => p_back))::date
$$;

-- Churn for one month: cancelled during the month / paying on the 1st
create or replace function app.churn_month(p_gym uuid, p_month date) returns jsonb
language sql stable security definer set search_path = public as $$
  with x as (select app.paying_count(p_gym, p_month) s, (select count(*) from app.cancelled_ids(p_gym, p_month, (p_month + interval '1 month')::date - 1)) c,
                    (select count(*) from app.joined_ids(p_gym, p_month, (p_month + interval '1 month')::date - 1)) j)
  select jsonb_build_object('month', p_month, 'start', s, 'cancelled', c, 'joined', j, 'pct', case when s > 0 then round(100.0 * c / s, 1) end) from x
$$;

create or replace function app.lead_funnel(p_gym uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  with l as (
    select coalesce(nullif(l.source, ''), 'Unknown') source,
      (l.intro_appointment_id is not null or l.stage in ('intro_booked','intro_showed','offer_made','won','no_show')) booked,
      (l.stage in ('intro_showed','offer_made','won') or exists (select 1 from public.appointments a where a.id = l.intro_appointment_id and a.status = 'attended')) showed,
      (l.stage = 'won' or l.converted_at is not null) joined
    from public.leads l
    where l.gym_id = p_gym and l.created_at >= (p_from::timestamp at time zone app.gym_tz(p_gym)) and l.created_at < ((p_to + 1)::timestamp at time zone app.gym_tz(p_gym))
  ), t as (
    select source, count(*) leads, count(*) filter (where booked) booked, count(*) filter (where showed) showed, count(*) filter (where joined) joined from l group by source
  )
  select jsonb_build_object(
    'leads', coalesce(sum(leads), 0), 'booked', coalesce(sum(booked), 0), 'showed', coalesce(sum(showed), 0), 'joined', coalesce(sum(joined), 0),
    'by_source', coalesce(jsonb_agg(jsonb_build_object('source', source, 'leads', leads, 'booked', booked, 'showed', showed, 'joined', joined,
       'pct', case when leads > 0 then round(100.0 * joined / leads, 1) end) order by leads desc), '[]'::jsonb))
  from t
$$;

-- ---------------------------------------------------------------------
-- Owner / manager / front desk dashboard. Front desk gets no money.
-- ---------------------------------------------------------------------
create or replace function public.owner_metrics(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date; ms date; lm date; money boolean; churn jsonb; ch6 numeric; arpm numeric; life numeric; r jsonb; paying_now int; d30 int;
begin
  if not app.is_desk(p_gym) then raise exception 'Not allowed'; end if;
  money := app.is_admin(p_gym);
  today := (now() at time zone app.gym_tz(p_gym))::date;
  ms := app.month_start(p_gym, 0); lm := app.month_start(p_gym, 1);
  paying_now := app.paying_count(p_gym, today);
  d30 := app.paying_count(p_gym, today - 30);
  churn := (select jsonb_agg(app.churn_month(p_gym, app.month_start(p_gym, k)) order by k desc) from generate_series(1, 6) k);
  select avg((x ->> 'pct')::numeric) into ch6 from jsonb_array_elements(churn) x where x ->> 'pct' is not null;
  life := case when ch6 > 0 then round(100 / ch6, 1) end;
  r := jsonb_build_object(
    'today', today, 'month_start', ms,
    'paying', jsonb_build_object('now', paying_now, 'd30', d30, 'change', paying_now - d30, 'goal', app.rule_num(p_gym, 'paying_member_goal', 0),
       'series', (select jsonb_agg(jsonb_build_object('start', today - k * 7, 'n', app.paying_count(p_gym, today - k * 7)) order by k desc) from generate_series(0, 11) k)),
    'joins_mtd', (select count(*) from app.joined_ids(p_gym, ms, today)),
    'cancels_mtd', (select count(*) from app.cancelled_ids(p_gym, ms, today)),
    'net_mtd', (select count(*) from app.joined_ids(p_gym, ms, today)) - (select count(*) from app.cancelled_ids(p_gym, ms, today)),
    'churn', churn, 'churn_avg6', round(ch6, 1), 'lifetime_months', life,
    'funnel', app.lead_funnel(p_gym, today - 29, today));
  if money then
    select avg(app.net_collected(p_gym, app.month_start(p_gym, k), (app.month_start(p_gym, k - 1)) - 1)::numeric / nullif(app.paying_count(p_gym, app.month_start(p_gym, k)), 0))
      into arpm from generate_series(1, 3) k;
    r := r || jsonb_build_object(
      'collected_mtd', app.net_collected(p_gym, ms, today),
      'collected_last_same_point', app.net_collected(p_gym, lm, least(lm + (today - ms), ms - 1)),
      'collected_last_month', app.net_collected(p_gym, lm, ms - 1),
      'collected_series', (select jsonb_agg(jsonb_build_object('start', app.month_start(p_gym, k), 'n',
          app.net_collected(p_gym, app.month_start(p_gym, k), case when k = 0 then today else app.month_start(p_gym, k - 1) - 1 end)) order by k desc) from generate_series(0, 11) k),
      'mrr', app.mrr(p_gym),
      'failed_mtd', (select jsonb_build_object('count', count(*), 'cents', coalesce(sum(amount_cents), 0)) from public.payments
          where gym_id = p_gym and status = 'failed' and created_at >= (ms::timestamp at time zone app.gym_tz(p_gym))),
      'by_plan', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'cents', cents) order by cents desc), '[]'::jsonb) from (
          select coalesce(pl.name, 'Other') name, sum(x.amount_cents - x.refunded_cents) cents
          from public.payments x left join public.memberships m on m.id = x.membership_id left join public.plans pl on pl.id = m.plan_id
          where x.gym_id = p_gym and x.status in ('succeeded','partially_refunded','refunded') and x.created_at >= (ms::timestamp at time zone app.gym_tz(p_gym))
          group by 1) q),
      'arpm_cents', round(arpm), 'ltv_cents', round(arpm * life));
  end if;
  return r;
end $$;

-- Coach-safe pulse: counts and percentages only
create or replace function public.coach_metrics(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date; wk date; paying_now int; d30 int; tz text;
begin
  if not app.is_staff(p_gym) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(p_gym);
  today := (now() at time zone tz)::date;
  wk := date_trunc('week', today)::date;
  paying_now := app.paying_count(p_gym, today); d30 := app.paying_count(p_gym, today - 30);
  return jsonb_build_object(
    'members', paying_now, 'members_change', paying_now - d30, 'members_change_pct', case when d30 > 0 then round(100.0 * (paying_now - d30) / d30, 1) end,
    'visits_week', (select count(*) from public.check_ins where gym_id = p_gym and checked_in_at >= (wk::timestamp at time zone tz)),
    'visits_last_week_same_point', (select count(*) from public.check_ins where gym_id = p_gym and checked_in_at >= ((wk - 7)::timestamp at time zone tz) and checked_in_at < now() - interval '7 days'),
    'visits_series', (select jsonb_agg(jsonb_build_object('start', wk - k * 7, 'n', (select count(*) from public.check_ins c where c.gym_id = p_gym
          and c.checked_in_at >= ((wk - k * 7)::timestamp at time zone tz) and c.checked_in_at < ((wk - k * 7 + 7)::timestamp at time zone tz))) order by k desc) from generate_series(0, 11) k),
    'fill_rate_14d', (select round(100.0 * sum(least(attended_count, capacity)) / nullif(sum(capacity), 0), 1) from public.class_sessions
          where gym_id = p_gym and status = 'scheduled' and ends_at < now() and starts_at >= now() - interval '14 days'),
    'booked_rate_14d', (select round(100.0 * sum(least(booked_count, capacity)) / nullif(sum(capacity), 0), 1) from public.class_sessions
          where gym_id = p_gym and status = 'scheduled' and ends_at < now() and starts_at >= now() - interval '14 days'),
    'yellow', (select count(*) from public.people where gym_id = p_gym and risk = 'yellow' and status in ('active','past_due','trial') and archived_at is null),
    'red', (select count(*) from public.people where gym_id = p_gym and risk = 'red' and status in ('active','past_due','trial') and archived_at is null),
    'joins_30', (select count(*) from app.joined_ids(p_gym, today - 29, today)),
    'cancels_30', (select count(*) from app.cancelled_ids(p_gym, today - 29, today)),
    'churn_last_month', app.churn_month(p_gym, app.month_start(p_gym, 1)) -> 'pct',
    'at_risk', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'first_name', first_name, 'last_name', last_name, 'risk', risk, 'last_visit_at', last_visit_at) order by risk desc, last_visit_at nulls first), '[]'::jsonb)
          from (select * from public.people where gym_id = p_gym and risk in ('yellow','red') and status in ('active','past_due','trial') and archived_at is null order by risk desc, last_visit_at nulls first limit 12) q));
end $$;

-- ---------------------------------------------------------------------
-- Reports. Each returns {summary, tables:[{title, columns, rows}], chart?, note}.
-- Column formats: text, int, money, pct, date, hours.
-- ---------------------------------------------------------------------
create or replace function app.col(p_key text, p_label text, p_fmt text default 'text') returns jsonb
language sql immutable as $$ select jsonb_build_object('key', p_key, 'label', p_label, 'fmt', p_fmt) $$;
create or replace function app.stat(p_label text, p_value anyelement, p_fmt text default 'int') returns jsonb
language sql immutable as $$ select jsonb_build_object('label', p_label, 'value', p_value, 'fmt', p_fmt) $$;

-- Buckets for a range: days if it's 62 days or less, else months
create or replace function app.buckets(p_from date, p_to date) returns table (b_start date, b_end date)
language sql immutable as $$
  select d::date, d::date from generate_series(p_from, p_to, interval '1 day') d where p_to - p_from <= 62
  union all
  select greatest(m::date, p_from), least((m + interval '1 month')::date - 1, p_to) from generate_series(date_trunc('month', p_from), p_to, interval '1 month') m where p_to - p_from > 62
$$;

create or replace function app.rpt_revenue(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with tz as (select app.gym_tz(g) tz),
  b as (select b_start, b_end, (b_start::timestamp at time zone (select tz from tz)) s, ((b_end + 1)::timestamp at time zone (select tz from tz)) e from app.buckets(f, t)),
  rows as (
    select b.b_start, b.b_end,
      (select coalesce(sum(amount_cents), 0) from payments p where p.gym_id = g and p.status in ('succeeded','partially_refunded','refunded') and p.created_at >= b.s and p.created_at < b.e) gross,
      (select coalesce(sum(refunded_cents), 0) from payments p where p.gym_id = g and p.status in ('succeeded','partially_refunded','refunded') and p.created_at >= b.s and p.created_at < b.e) refunds,
      (select count(*) from payments p where p.gym_id = g and p.status = 'failed' and p.created_at >= b.s and p.created_at < b.e) failed_n,
      (select coalesce(sum(amount_cents), 0) from payments p where p.gym_id = g and p.status = 'failed' and p.created_at >= b.s and p.created_at < b.e) failed
    from b),
  plan as (
    select coalesce(pl.name, 'Other') plan, coalesce(nullif(pl.allowed_programs[1], ''), 'All programs') program, sum(x.amount_cents - x.refunded_cents) net, count(*) n
    from payments x left join memberships m on m.id = x.membership_id left join plans pl on pl.id = m.plan_id
    where x.gym_id = g and x.status in ('succeeded','partially_refunded','refunded')
      and x.created_at >= (f::timestamp at time zone (select tz from tz)) and x.created_at < ((t + 1)::timestamp at time zone (select tz from tz))
    group by 1, 2)
  select jsonb_build_object(
    'summary', jsonb_build_array(
      app.stat('Collected (net)', app.net_collected(g, f, t), 'money'),
      app.stat('Refunds', (select sum(refunds) from rows), 'money'),
      app.stat('Failed payments', (select sum(failed_n) from rows), 'int'),
      app.stat('MRR today', app.mrr(g), 'money')),
    'chart', jsonb_build_object('type', 'bar', 'table', 0, 'x', 'period', 'y', 'net', 'fmt', 'money'),
    'tables', jsonb_build_array(
      jsonb_build_object('title', 'By ' || case when t - f <= 62 then 'day' else 'month' end,
        'columns', jsonb_build_array(app.col('period', 'Period', 'date'), app.col('gross', 'Collected', 'money'), app.col('refunds', 'Refunds', 'money'),
                                     app.col('net', 'Net', 'money'), app.col('failed_n', 'Failed', 'int'), app.col('failed', 'Failed amount', 'money')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('period', b_start, 'gross', gross, 'refunds', refunds, 'net', gross - refunds, 'failed_n', failed_n, 'failed', failed) order by b_start), '[]') from rows)),
      jsonb_build_object('title', 'By plan', 'columns', jsonb_build_array(app.col('plan', 'Plan'), app.col('n', 'Payments', 'int'), app.col('net', 'Net', 'money')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('plan', plan, 'n', n, 'net', net) order by net desc), '[]') from (select plan, sum(n) n, sum(net) net from plan group by plan) q)),
      jsonb_build_object('title', 'By program', 'columns', jsonb_build_array(app.col('program', 'Program'), app.col('net', 'Net', 'money')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('program', program, 'net', net) order by net desc), '[]') from (select program, sum(net) net from plan group by program) q))),
    'note', 'Collected = payments that went through, by the day they were paid, less refunds. MRR = what today''s paying members pay per month (weekly plans × 52 ÷ 12, yearly ÷ 12). Program = the first program a plan allows.')
$$;

create or replace function app.rpt_payments(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with r as (
    select p.created_at, pe.first_name || ' ' || pe.last_name who, p.description, p.method, p.status, p.amount_cents, p.refunded_cents, p.fee_cents, p.failure_message
    from payments p left join people pe on pe.id = p.person_id
    where p.gym_id = g and p.created_at >= (f::timestamp at time zone app.gym_tz(g)) and p.created_at < ((t + 1)::timestamp at time zone app.gym_tz(g))
      and (coalesce(x ->> 'status', '') = '' or p.status = x ->> 'status')
      and (coalesce(x ->> 'method', '') = '' or p.method = x ->> 'method'))
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Payments', (select count(*) from r)), app.stat('Amount', (select coalesce(sum(amount_cents), 0) from r where status <> 'failed'), 'money'),
      app.stat('Refunded', (select coalesce(sum(refunded_cents), 0) from r), 'money'), app.stat('Stripe fees', (select coalesce(sum(fee_cents), 0) from r), 'money')),
    'filters', jsonb_build_array(
      jsonb_build_object('key', 'status', 'label', 'Status', 'options', jsonb_build_array('succeeded','failed','refunded','partially_refunded','pending','disputed')),
      jsonb_build_object('key', 'method', 'label', 'Method', 'options', jsonb_build_array('card','ach','cash','check','credit','terminal','other'))),
    'tables', jsonb_build_array(jsonb_build_object('title', 'Payments and refunds',
      'columns', jsonb_build_array(app.col('at', 'Date', 'datetime'), app.col('who', 'Person'), app.col('description', 'For'), app.col('method', 'Method'), app.col('status', 'Status'),
         app.col('amount', 'Amount', 'money'), app.col('refunded', 'Refunded', 'money'), app.col('fee', 'Fee', 'money'), app.col('failure', 'Why it failed')),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('at', created_at, 'who', who, 'description', description, 'method', method, 'status', replace(status, '_', ' '),
         'amount', amount_cents, 'refunded', refunded_cents, 'fee', fee_cents, 'failure', failure_message) order by created_at desc), '[]') from r))))
$$;

create or replace function app.rpt_memberships(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with today as (select (now() at time zone app.gym_tz(g))::date d),
  pay as (select app.paying_ids(g, (select d from today)) id),
  r as (
    select pl.name, pl.kind, pl.price_cents, pl.interval,
      (select count(distinct m.person_id) from memberships m where m.plan_id = pl.id and m.status in ('active','past_due','frozen') and m.person_id in (select id from pay)) active,
      (select count(*) from memberships m where m.plan_id = pl.id and m.status = 'frozen') frozen,
      (select count(*) from memberships m where m.plan_id = pl.id and coalesce(m.start_date, m.created_at::date) between f and t) started,
      (select count(*) from memberships m where m.plan_id = pl.id and m.status in ('cancelled','expired') and m.end_date between f + 1 and t + 1) ended,
      (select coalesce(sum(round(coalesce(m.price_cents, pl.price_cents) * case pl.interval when 'week' then 52.0 / 12 when 'year' then 1.0 / 12 else 1 end)), 0)
         from memberships m where m.plan_id = pl.id and m.status in ('active','past_due') and pl.kind in ('recurring','per_week','youth') and m.person_id in (select id from pay)) mrr
    from plans pl where pl.gym_id = g)
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Paying members today', app.paying_count(g, (select d from today))), app.stat('MRR', app.mrr(g), 'money'),
       app.stat('Started in range', (select sum(started) from r)), app.stat('Ended in range', (select sum(ended) from r))),
    'chart', jsonb_build_object('type', 'bar', 'table', 0, 'x', 'plan', 'y', 'active', 'fmt', 'int'),
    'tables', jsonb_build_array(jsonb_build_object('title', 'By plan',
      'columns', jsonb_build_array(app.col('plan', 'Plan'), app.col('kind', 'Type'), app.col('active', 'Paying now', 'int'), app.col('frozen', 'Frozen', 'int'),
         app.col('started', 'Started', 'int'), app.col('ended', 'Ended', 'int'), app.col('mrr', 'MRR', 'money')),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('plan', name, 'kind', replace(kind, '_', ' '), 'active', active, 'frozen', frozen, 'started', started, 'ended', ended, 'mrr', mrr)
         order by active desc, name), '[]') from r where active + started + ended + frozen > 0))),
    'note', 'Paying now = people with a membership on a recurring plan that has started, hasn''t ended and isn''t frozen. Packs, drop-ins, intros and trials aren''t counted as paying members.')
$$;

create or replace function app.rpt_churn(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with months as (select generate_series(date_trunc('month', f), date_trunc('month', t), interval '1 month')::date m),
  c as (select app.churn_month(g, m) j from months),
  list as (
    select distinct on (m.person_id) m.person_id, m.end_date - 1 last_day, p.first_name || ' ' || p.last_name who, pl.name plan, m.cancel_reason, m.cancel_comment,
      (select max(checked_in_at) from check_ins ci where ci.person_id = m.person_id and ci.checked_in_at < m.end_date) last_visit
    from memberships m join plans pl on pl.id = m.plan_id join people p on p.id = m.person_id
    where m.gym_id = g and m.person_id in (select app.cancelled_ids(g, f, t)) and m.status in ('cancelled','expired') and m.end_date between f + 1 and t + 1
    order by m.person_id, m.end_date desc)
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Cancelled', (select count(*) from list)), app.stat('Joined', (select count(*) from app.joined_ids(g, f, t))),
       app.stat('Avg monthly churn', (select round(avg((j ->> 'pct')::numeric), 1) from c), 'pct'),
       app.stat('Stopped coming 2+ weeks before', (select count(*) from list where last_visit is null or last_visit < (last_day - 14)::timestamp), 'int')),
    'chart', jsonb_build_object('type', 'bar', 'table', 0, 'x', 'month', 'y', 'pct', 'fmt', 'pct'),
    'tables', jsonb_build_array(
      jsonb_build_object('title', 'By month', 'columns', jsonb_build_array(app.col('month', 'Month', 'month'), app.col('start', 'Paying on the 1st', 'int'), app.col('joined', 'Joined', 'int'),
         app.col('cancelled', 'Cancelled', 'int'), app.col('pct', 'Churn', 'pct')),
        'rows', (select coalesce(jsonb_agg(j order by j ->> 'month'), '[]') from c)),
      jsonb_build_object('title', 'Cancel reasons', 'columns', jsonb_build_array(app.col('reason', 'Reason'), app.col('n', 'People', 'int')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('reason', reason, 'n', n) order by n desc), '[]') from (select coalesce(nullif(cancel_reason, ''), 'Not given') reason, count(*) n from list group by 1) q)),
      jsonb_build_object('title', 'Who cancelled', 'columns', jsonb_build_array(app.col('last_day', 'Last day', 'date'), app.col('who', 'Person'), app.col('plan', 'Plan'),
         app.col('reason', 'Reason'), app.col('comment', 'Comment'), app.col('last_visit', 'Last visit', 'date')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('last_day', last_day, 'who', who, 'plan', plan, 'reason', cancel_reason, 'comment', cancel_comment, 'last_visit', last_visit, 'person_id', person_id) order by last_day desc), '[]') from list))),
    'note', 'Churn for a month = people whose paid membership ended that month (and who didn''t switch to another plan) ÷ paying members on the 1st. Joined = the first day of someone''s first paid membership.')
$$;

create or replace function app.rpt_attendance(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with tz as (select app.gym_tz(g) tz),
  ci as (
    select c.person_id, c.checked_in_at, (c.checked_in_at at time zone (select tz from tz)) lt, s.name class_name, s.program_key, s.coach_ids
    from check_ins c left join class_sessions s on s.id = c.session_id
    where c.gym_id = g and c.checked_in_at >= (f::timestamp at time zone (select tz from tz)) and c.checked_in_at < ((t + 1)::timestamp at time zone (select tz from tz))
      and (coalesce(x ->> 'program', '') = '' or s.program_key = x ->> 'program')),
  heat as (select extract(isodow from lt)::int dow, extract(hour from lt)::int hr, count(*) n from ci group by 1, 2)
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Visits', (select count(*) from ci)), app.stat('Different people', (select count(distinct person_id) from ci)),
      app.stat('Visits per person', (select round(count(*)::numeric / nullif(count(distinct person_id), 0), 1) from ci), 'num'),
      app.stat('Busiest hour', (select to_char(make_time(hr, 0, 0), 'FMHH12 AM') from heat order by n desc limit 1), 'text')),
    'heatmap', jsonb_build_object('cells', (select coalesce(jsonb_agg(jsonb_build_object('dow', dow, 'hour', hr, 'n', n)), '[]') from heat)),
    'filters', jsonb_build_array(jsonb_build_object('key', 'program', 'label', 'Program',
      'options', (select coalesce(jsonb_agg(distinct program_key), '[]') from class_sessions where gym_id = g))),
    'tables', jsonb_build_array(
      jsonb_build_object('title', 'By class', 'columns', jsonb_build_array(app.col('name', 'Class'), app.col('n', 'Visits', 'int')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'n', n) order by n desc), '[]') from (select coalesce(class_name, 'Open gym / no class') name, count(*) n from ci group by 1) q)),
      jsonb_build_object('title', 'By coach', 'columns', jsonb_build_array(app.col('name', 'Coach'), app.col('n', 'Visits', 'int')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', p.first_name || ' ' || p.last_name, 'n', q.n) order by q.n desc), '[]')
                 from (select c, count(*) n from ci cross join lateral unnest(ci.coach_ids) c group by c) q join people p on p.id = q.c)),
      jsonb_build_object('title', 'By day of week', 'columns', jsonb_build_array(app.col('day', 'Day'), app.col('n', 'Visits', 'int')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('day', (array['Mon','Tue','Wed','Thu','Fri','Sat','Sun'])[dow], 'n', n) order by dow), '[]') from (select dow, sum(n) n from heat group by dow) q)),
      jsonb_build_object('title', 'By time slot', 'columns', jsonb_build_array(app.col('slot', 'Starts'), app.col('n', 'Visits', 'int')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('slot', to_char(make_time(hr, 0, 0), 'FMHH12 AM'), 'n', n) order by hr), '[]') from (select hr, sum(n) n from heat group by hr) q))),
    'note', 'Every check-in counts as a visit (kiosk, coach, front desk or QR). The heat map shows when people check in, by day and hour.')
$$;

create or replace function app.rpt_classes(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select s.*, (select count(*) from bookings b where b.session_id = s.id and b.status = 'no_show') no_shows,
      (select count(*) from bookings b where b.session_id = s.id and b.status = 'late_cancelled') late
    from class_sessions s where s.gym_id = g and s.status = 'scheduled' and s.local_date between f and t and s.ends_at < now()
      and (coalesce(x ->> 'program', '') = '' or s.program_key = x ->> 'program'))
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Classes held', (select count(*) from s)),
      app.stat('Fill rate (came)', (select round(100.0 * sum(least(attended_count, capacity)) / nullif(sum(capacity), 0), 1) from s), 'pct'),
      app.stat('No-shows', (select sum(no_shows) from s)), app.stat('Late cancels', (select sum(late) from s))),
    'filters', jsonb_build_array(jsonb_build_object('key', 'program', 'label', 'Program', 'options', (select coalesce(jsonb_agg(distinct program_key), '[]') from class_sessions where gym_id = g))),
    'chart', jsonb_build_object('type', 'bar', 'table', 0, 'x', 'name', 'y', 'fill', 'fmt', 'pct'),
    'tables', jsonb_build_array(
      jsonb_build_object('title', 'By class and time', 'columns', jsonb_build_array(app.col('name', 'Class'), app.col('n', 'Held', 'int'), app.col('avg', 'Avg came', 'num'),
         app.col('fill', 'Fill rate', 'pct'), app.col('no_shows', 'No-shows', 'int'), app.col('late', 'Late cancels', 'int')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'n', n, 'avg', avg, 'fill', fill, 'no_shows', ns, 'late', late) order by fill desc nulls last), '[]') from (
          select name || ' ' || to_char(starts_at at time zone app.gym_tz(g), 'Dy FMHH12:MI AM') name, count(*) n, round(avg(attended_count), 1) avg,
            round(100.0 * sum(least(attended_count, capacity)) / nullif(sum(capacity), 0), 1) fill, sum(no_shows) ns, sum(late) late
          from s group by name, to_char(starts_at at time zone app.gym_tz(g), 'Dy FMHH12:MI AM')) q)),
      jsonb_build_object('title', 'Most no-shows and late cancels', 'columns', jsonb_build_array(app.col('who', 'Person'), app.col('no_shows', 'No-shows', 'int'), app.col('late', 'Late cancels', 'int')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('who', who, 'no_shows', ns, 'late', lc, 'person_id', pid) order by ns + lc desc), '[]') from (
          select p.id pid, p.first_name || ' ' || p.last_name who, count(*) filter (where b.status = 'no_show') ns, count(*) filter (where b.status = 'late_cancelled') lc
          from bookings b join s on s.id = b.session_id join people p on p.id = b.person_id where b.status in ('no_show','late_cancelled') group by p.id limit 25) q))),
    'note', 'Fill rate = people who came ÷ spots, for classes that have finished.')
$$;

create or replace function app.rpt_leads(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with fn as (select app.lead_funnel(g, f, t) j)
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Leads', (select (j ->> 'leads')::int from fn)), app.stat('Booked an intro', (select (j ->> 'booked')::int from fn)),
      app.stat('Showed', (select (j ->> 'showed')::int from fn)), app.stat('Joined', (select (j ->> 'joined')::int from fn)),
      app.stat('Lead to member', (select round(100.0 * (j ->> 'joined')::numeric / nullif((j ->> 'leads')::numeric, 0), 1) from fn), 'pct')),
    'funnel', (select jsonb_build_array(jsonb_build_object('label', 'Leads', 'n', j -> 'leads'), jsonb_build_object('label', 'Booked an intro', 'n', j -> 'booked'),
       jsonb_build_object('label', 'Showed up', 'n', j -> 'showed'), jsonb_build_object('label', 'Joined', 'n', j -> 'joined')) from fn),
    'tables', jsonb_build_array(jsonb_build_object('title', 'By source',
      'columns', jsonb_build_array(app.col('source', 'Source'), app.col('leads', 'Leads', 'int'), app.col('booked', 'Booked', 'int'), app.col('showed', 'Showed', 'int'),
         app.col('joined', 'Joined', 'int'), app.col('pct', 'Lead to member', 'pct')),
      'rows', (select j -> 'by_source' from fn))),
    'note', 'Counts leads created in the date range and where they are now. Booked = they booked an intro at some point. Showed = they came to it. Joined = they became a member. Lead to member = joined ÷ leads.')
$$;

create or replace function app.rpt_activation(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with j as (
    select p.id, p.first_name || ' ' || p.last_name who, q.d joined,
      (select count(*) from check_ins c where c.person_id = p.id and c.checked_in_at >= q.d::timestamp at time zone app.gym_tz(g)
         and c.checked_in_at < (q.d + 30)::timestamp at time zone app.gym_tz(g)) visits,
      (q.d + 30 > (now() at time zone app.gym_tz(g))::date) still_new
    from (select m.person_id, min(coalesce(m.start_date, m.created_at::date)) d from memberships m join plans pl on pl.id = m.plan_id
          where m.gym_id = g and pl.kind in ('recurring','per_week','youth') and m.status <> 'pending' group by m.person_id) q
    join people p on p.id = q.person_id where q.d between f and t and not ('staff' = any(p.tags)))
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('New members', (select count(*) from j)), app.stat('Avg visits in first 30 days', (select round(avg(visits), 1) from j where not still_new), 'num'),
      app.stat('8+ visits in 30 days', (select round(100.0 * count(*) filter (where visits >= 8) / nullif(count(*), 0), 1) from j where not still_new), 'pct'),
      app.stat('3 or fewer', (select round(100.0 * count(*) filter (where visits <= 3) / nullif(count(*), 0), 1) from j where not still_new), 'pct')),
    'chart', jsonb_build_object('type', 'bar', 'table', 0, 'x', 'bucket', 'y', 'n', 'fmt', 'int'),
    'tables', jsonb_build_array(
      jsonb_build_object('title', 'Visits in the first 30 days', 'columns', jsonb_build_array(app.col('bucket', 'Visits'), app.col('n', 'People', 'int')),
        'rows', (select jsonb_agg(jsonb_build_object('bucket', b, 'n', (select count(*) from j where visits between lo and hi)) order by lo)
                 from (values ('0', 0, 0), ('1–3', 1, 3), ('4–7', 4, 7), ('8–11', 8, 11), ('12+', 12, 9999)) v(b, lo, hi))),
      jsonb_build_object('title', 'New members', 'columns', jsonb_build_array(app.col('joined', 'Joined', 'date'), app.col('who', 'Person'), app.col('visits', 'Visits, first 30 days', 'int'), app.col('note', '')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('joined', joined, 'who', who, 'visits', visits, 'note', case when still_new then 'Still in first 30 days' else '' end, 'person_id', id) order by joined desc), '[]') from j))),
    'note', 'New members = people whose first paid membership started in the date range. Visits are check-ins in the 30 days from that start. Averages leave out people still in their first 30 days.')
$$;

create or replace function app.rpt_retention(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with today as (select (now() at time zone app.gym_tz(g))::date d),
  j as (select m.person_id, date_trunc('month', min(coalesce(m.start_date, m.created_at::date)))::date cohort, min(coalesce(m.start_date, m.created_at::date)) d
        from memberships m join plans pl on pl.id = m.plan_id join people p on p.id = m.person_id
        where m.gym_id = g and pl.kind in ('recurring','per_week','youth') and m.status <> 'pending' and not ('staff' = any(p.tags)) group by m.person_id),
  c as (select cohort, array_agg(person_id) ids, count(*) n from j where cohort between date_trunc('month', f)::date and t group by cohort),
  r as (select c.cohort, c.n, k, case when (c.cohort + make_interval(months => k))::date <= (select d from today)
          then round(100.0 * (select count(*) from unnest(c.ids) i where i in (select app.paying_ids(g, (c.cohort + make_interval(months => k))::date))) / c.n) end pct
        from c cross join generate_series(1, 6) k)
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Cohorts', (select count(*) from c)), app.stat('Still paying after 3 months', (select round(avg(pct), 1) from r where k = 3), 'pct'),
      app.stat('Still paying after 6 months', (select round(avg(pct), 1) from r where k = 6), 'pct')),
    'tables', jsonb_build_array(jsonb_build_object('title', 'Still paying, by join month',
      'columns', jsonb_build_array(app.col('cohort', 'Joined in', 'month'), app.col('n', 'People', 'int'), app.col('m1', '1 mo', 'pct'), app.col('m2', '2 mo', 'pct'),
         app.col('m3', '3 mo', 'pct'), app.col('m4', '4 mo', 'pct'), app.col('m5', '5 mo', 'pct'), app.col('m6', '6 mo', 'pct')),
      'rows', (select coalesce(jsonb_agg(o order by o ->> 'cohort'), '[]') from (
         select jsonb_build_object('cohort', cohort, 'n', max(n)) || jsonb_object_agg('m' || k, pct) o from r group by cohort) q))),
    'note', 'Each row is the people whose first paid membership started that month. A cell is the share of them still paying 1 to 6 months after the 1st of that month. Blank = not reached yet.')
$$;

create or replace function app.rpt_at_risk(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with e as (
    select re.*, p.first_name || ' ' || p.last_name who,
      (select min(a.created_at) from activities a where a.person_id = re.person_id and a.created_at >= re.flagged_at and a.created_at < re.flagged_at + interval '14 days'
         and ((a.kind in ('text','email','app','call') and a.direction = 'out' and coalesce(a.status, 'sent') <> 'not_sent') or (a.kind = 'task' and a.done_at is not null))) contacted,
      (select min(c.checked_in_at) from check_ins c where c.person_id = re.person_id and c.checked_in_at > re.flagged_at and c.checked_in_at < re.flagged_at + interval '14 days') returned
    from risk_events re join people p on p.id = re.person_id
    where re.gym_id = g and re.flagged_at >= (f::timestamp at time zone app.gym_tz(g)) and re.flagged_at < ((t + 1)::timestamp at time zone app.gym_tz(g)))
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Flagged', (select count(*) from e)), app.stat('Contacted within 14 days', (select round(100.0 * count(contacted) / nullif(count(*), 0), 1) from e), 'pct'),
      app.stat('Came back (contacted)', (select round(100.0 * count(returned) filter (where contacted is not null) / nullif(count(contacted), 0), 1) from e), 'pct'),
      app.stat('Came back (not contacted)', (select round(100.0 * count(returned) filter (where contacted is null) / nullif(count(*) filter (where contacted is null), 0), 1) from e), 'pct')),
    'tables', jsonb_build_array(jsonb_build_object('title', 'Members flagged',
      'columns', jsonb_build_array(app.col('flagged', 'Flagged', 'date'), app.col('who', 'Person'), app.col('risk', 'Risk'), app.col('contacted', 'Contacted', 'date'), app.col('returned', 'Came back', 'date')),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('flagged', flagged_at, 'who', who, 'risk', initcap(risk), 'contacted', contacted, 'returned', returned, 'person_id', person_id) order by flagged_at desc), '[]') from e))),
    'note', 'A member is flagged when they turn yellow or red. Contacted = a text, email, app message or call sent, or their follow-up task done, within 14 days. Came back = checked in within 14 days.')
$$;

create or replace function app.rpt_hours(g uuid, f date, t date, x jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pay boolean; r jsonb;
begin
  pay := app.sees_pay(g);
  perform 1;
  with e as (select te.person_id, te.work_type, te.minutes, te.units from time_entries te where te.gym_id = g and te.work_date between f and t and te.status in ('auto','approved')),
  q as (select p.id, p.first_name || ' ' || p.last_name who,
          count(*) filter (where work_type = 'class') classes, count(*) filter (where work_type = 'pt') pt, count(*) filter (where work_type = 'intro') intros,
          round(sum(minutes) filter (where work_type not in ('class','pt','intro')) / 60.0, 2) other_hours, round(sum(minutes) / 60.0, 2) hours
        from e join people p on p.id = e.person_id group by p.id)
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Classes coached', (select sum(classes) from q)), app.stat('PT sessions', (select sum(pt) from q)), app.stat('Intros', (select sum(intros) from q)),
       app.stat('Total hours', (select sum(hours) from q), 'num')),
    'tables', jsonb_build_array(jsonb_build_object('title', 'By staff member',
      'columns', jsonb_build_array(app.col('who', 'Staff'), app.col('classes', 'Classes', 'int'), app.col('pt', 'PT', 'int'), app.col('intros', 'Intros', 'int'),
         app.col('other_hours', 'Other hours', 'num'), app.col('hours', 'Total hours', 'num')),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('who', who, 'classes', classes, 'pt', pt, 'intros', intros, 'other_hours', other_hours, 'hours', hours, 'person_id', id) order by hours desc nulls last), '[]') from q))),
    'note', 'From the schedule (classes after subs), PT and intro sessions marked as attended, and approved clock-in or added hours. Pay is on Staff > Payroll.')
  into r;
  return r;
end $$;

create or replace function app.rpt_accounting(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with tz as (select app.gym_tz(g) tz),
  d as (select (p.created_at at time zone (select tz from tz))::date as day, count(*) n,
          coalesce(sum(p.amount_cents) filter (where p.method in ('card','ach','terminal')), 0) stripe,
          coalesce(sum(p.amount_cents) filter (where p.method not in ('card','ach','terminal')), 0) other,
          sum(p.refunded_cents) refunds, sum(coalesce(p.fee_cents, 0)) fees
        from payments p where p.gym_id = g and p.status in ('succeeded','partially_refunded','refunded') and p.method <> 'credit'
          and p.created_at >= (f::timestamp at time zone (select tz from tz)) and p.created_at < ((t + 1)::timestamp at time zone (select tz from tz))
        group by 1)
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Collected', (select coalesce(sum(stripe + other), 0) from d), 'money'), app.stat('Refunds', (select coalesce(sum(refunds), 0) from d), 'money'),
      app.stat('Stripe fees', (select coalesce(sum(fees), 0) from d), 'money'), app.stat('Net', (select coalesce(sum(stripe + other - refunds - fees), 0) from d), 'money')),
    'tables', jsonb_build_array(jsonb_build_object('title', 'Daily summary',
      'columns', jsonb_build_array(app.col('day', 'Day', 'date'), app.col('n', 'Payments', 'int'), app.col('stripe', 'Card & bank (Stripe)', 'money'), app.col('other', 'Cash & other', 'money'),
         app.col('refunds', 'Refunds', 'money'), app.col('fees', 'Stripe fees', 'money'), app.col('net', 'Net', 'money')),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'n', n, 'stripe', stripe, 'other', other, 'refunds', refunds, 'fees', fees, 'net', stripe + other - refunds - fees) order by day), '[]') from d))),
    'note', 'One line per day of money that came in: card and bank payments through Stripe, plus cash, check and other payments you recorded. Account credit isn''t money in, so it''s left out. Fees are Stripe''s processing fees, recorded from new payments on. "Xero journal" downloads a file Xero imports as one manual journal per day (Accounting > Manual journals > Import).')
$$;

create or replace function public.report(p_gym uuid, p_key text, p_from date, p_to date, p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f jsonb := coalesce(p_filters, '{}'::jsonb);
begin
  if p_to < p_from then raise exception 'The end date is before the start date.'; end if;
  if p_to - p_from > 800 then raise exception 'Pick a range of two years or less.'; end if;
  if p_key in ('revenue','payments','memberships','accounting') and not app.is_admin(p_gym) then raise exception 'Not allowed'; end if;
  if p_key = 'hours' and not app.is_admin(p_gym) then raise exception 'Not allowed'; end if;
  if not app.is_desk(p_gym) then raise exception 'Not allowed'; end if;
  return case p_key
    when 'revenue' then app.rpt_revenue(p_gym, p_from, p_to, f)
    when 'payments' then app.rpt_payments(p_gym, p_from, p_to, f)
    when 'memberships' then app.rpt_memberships(p_gym, p_from, p_to, f)
    when 'churn' then app.rpt_churn(p_gym, p_from, p_to, f)
    when 'attendance' then app.rpt_attendance(p_gym, p_from, p_to, f)
    when 'classes' then app.rpt_classes(p_gym, p_from, p_to, f)
    when 'leads' then app.rpt_leads(p_gym, p_from, p_to, f)
    when 'activation' then app.rpt_activation(p_gym, p_from, p_to, f)
    when 'retention' then app.rpt_retention(p_gym, p_from, p_to, f)
    when 'at_risk' then app.rpt_at_risk(p_gym, p_from, p_to, f)
    when 'hours' then app.rpt_hours(p_gym, p_from, p_to, f)
    when 'accounting' then app.rpt_accounting(p_gym, p_from, p_to, f)
    else null end;
end $$;

-- ---------------------------------------------------------------------
-- Sample staff data: profiles, rates, certifications, a few hours
-- ---------------------------------------------------------------------
create or replace function public.seed_sample_staff(p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record; i int := 0; today date;
begin
  if not (app.is_owner(p_gym) or app.is_system()) then raise exception 'Not allowed'; end if;
  if exists (select 1 from public.pay_rates r join public.people p on p.id = r.person_id where r.gym_id = p_gym and p.is_sample) then return jsonb_build_object('skipped', true); end if;
  today := (now() at time zone app.gym_tz(p_gym))::date;
  for c in select id, first_name from public.people where gym_id = p_gym and is_sample and 'coach' = any(tags) order by first_name loop
    i := i + 1;
    insert into public.staff_profiles (person_id, gym_id, title, employment, payroll_id)
    values (c.id, p_gym, case when i = 1 then 'Head coach' else 'Coach' end, case when i = 4 then '1099' else 'w2' end, 'E' || lpad(i::text, 3, '0'))
    on conflict (person_id) do nothing;
    insert into public.pay_rates (gym_id, person_id, work_type, unit, rate_cents, effective_from) values
      (p_gym, c.id, 'class', 'per_class', 2500 + (i % 2) * 500, today - 90),
      (p_gym, c.id, 'pt', 'per_session', 4000, today - 90),
      (p_gym, c.id, 'intro', 'per_session', 2000, today - 90),
      (p_gym, c.id, 'admin', 'per_hour', 1800, today - 90)
    on conflict do nothing;
    if i = 1 then
      insert into public.pay_rates (gym_id, person_id, work_type, unit, rate_cents, effective_from) values (p_gym, c.id, 'management', 'per_period', 30000, today - 90) on conflict do nothing;
    end if;
    insert into public.certifications (gym_id, person_id, name, issued_on, expires_on) values
      (p_gym, c.id, 'CPR / First aid', today - 700 + i * 20, today - 700 + i * 20 + 730),
      (p_gym, c.id, 'CrossFit Level ' || case when i = 1 then '2' else '1' end, today - 900, today - 900 + 1825);
    insert into public.time_entries (gym_id, person_id, work_type, source, work_date, started_at, ended_at, status, note, is_sample) values
      (p_gym, c.id, 'admin', 'manual', today - 2 - i, ((today - 2 - i)::timestamp + time '13:00') at time zone app.gym_tz(p_gym),
        ((today - 2 - i)::timestamp + time '14:30') at time zone app.gym_tz(p_gym), case when i <= 2 then 'pending' else 'approved' end,
        case i when 1 then 'Programming next week' when 2 then 'Cleaned the rig and restocked chalk' else 'Front desk cover' end, true);
  end loop;
  perform app.sync_hours(p_gym, today - 35, today);
  return jsonb_build_object('coaches', i);
end $$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant execute on all functions in schema app to anon, authenticated, service_role;
do $$
declare f text;
begin
  foreach f in array array['payroll_summary(uuid, date)','approve_period(uuid, date)','reopen_period(uuid, date)','mark_period_exported(uuid, date)',
    'clock(uuid, boolean, text, text)','review_time(uuid[], boolean)','owner_metrics(uuid)','coach_metrics(uuid)','report(uuid, text, date, date, jsonb)','seed_sample_staff(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- sample staff data for gyms that already have sample coaches
do $$
declare g uuid;
begin
  for g in select distinct gym_id from public.people where is_sample and 'coach' = any(tags) loop
    perform public.seed_sample_staff(g);
  end loop;
end $$;

notify pgrst, 'reload schema';
