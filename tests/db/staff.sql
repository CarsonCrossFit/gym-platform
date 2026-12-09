-- Phase 6 staff hours / payroll / dashboard tests. Runs inside a transaction that is rolled back.
-- Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/staff.sql
begin;
set local client_min_messages = warning;
do $$
declare
  g uuid; owner uuid := gen_random_uuid(); cuser uuid := gen_random_uuid(); duser uuid := gen_random_uuid();
  tz text := 'America/Los_Angeles'; today date; d date; b record;
  alex uuid; bea uuid; desk uuid; s uuid; sr uuid; r jsonb; e uuid; ok boolean; n int; plan uuid; m uuid;
begin
  g := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Test Gym', owner, 'o@test.local', 'O', 'Wner');
  today := (now() at time zone tz)::date;
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);

  -- 1. pay periods: biweekly from an anchor, semi-monthly halves
  update public.gym_settings set rules = rules || jsonb_build_object('pay_frequency', 'biweekly', 'pay_period_anchor', '2026-01-05') where gym_id = g;
  select * into b from app.period_bounds(g, date '2026-01-20');
  assert b.starts_on = date '2026-01-19' and b.ends_on = date '2026-02-01', 'biweekly bounds ' || b::text;
  update public.gym_settings set rules = rules || '{"pay_frequency":"semimonthly"}' where gym_id = g;
  select * into b from app.period_bounds(g, date '2026-02-20');
  assert b.starts_on = date '2026-02-16' and b.ends_on = date '2026-02-28', 'second half of Feb ' || b::text;
  update public.gym_settings set rules = rules || '{"pay_frequency":"weekly","pay_period_anchor":"2026-01-05"}' where gym_id = g;

  -- staff: two coaches (Alex has a login), one front desk login
  insert into public.people (gym_id, first_name, last_name, status, tags) values (g, 'Alex', 'Coach', 'active', array['staff','coach']) returning id into alex;
  insert into public.people (gym_id, first_name, last_name, status, tags) values (g, 'Bea', 'Sub', 'active', array['staff','coach']) returning id into bea;
  insert into public.people (gym_id, first_name, last_name, status, tags) values (g, 'Dee', 'Desk', 'active', array['staff']) returning id into desk;
  insert into public.gym_users (gym_id, user_id, role, person_id) values (g, cuser, 'coach', alex), (g, duser, 'front_desk', desk);
  update public.people set user_id = cuser where id = alex;
  update public.people set user_id = duser where id = desk;
  insert into public.pay_rates (gym_id, person_id, work_type, unit, rate_cents, effective_from) values
    (g, alex, 'class', 'per_class', 3000, today - 60), (g, bea, 'class', 'per_class', 2500, today - 60),
    (g, alex, 'admin', 'per_hour', 2000, today - 60), (g, alex, 'management', 'per_period', 30000, today - 60);

  -- 2. a sub gets paid for the class, not the original coach (class in last week's period)
  d := (select starts_on from app.period_bounds(g, today - 7)) + 1;
  insert into public.class_sessions (gym_id, local_date, program_key, name, starts_at, ends_at, capacity, coach_ids)
  values (g, d, 'crossfit', 'CrossFit', (d + time '06:00') at time zone tz, (d + time '07:00') at time zone tz, 12, array[alex]) returning id into s;
  insert into public.sub_requests (gym_id, session_id, coach_person_id) values (g, s, alex) returning id into sr;
  perform public.cover_sub_request(sr, bea);
  r := public.payroll_summary(g, d);
  assert jsonb_path_exists(r, '$.staff[*] ? (@.name == "Bea Sub") .lines[*] ? (@.work_type == "class" && @.amount_cents == 2500)'), 'Bea paid for the class: ' || r::text;
  assert not jsonb_path_exists(r, '$.staff[*] ? (@.name == "Alex Coach") .lines[*] ? (@.work_type == "class")'), 'Alex not paid for it: ' || r::text;
  assert (select count(*) from public.time_entries where session_id = s) = 1, 'one class entry';
  -- the sub is swapped back: entries follow the schedule
  update public.class_sessions set coach_ids = array[alex] where id = s;
  perform app.sync_hours(g, d, d);
  assert (select person_id from public.time_entries where session_id = s) = alex, 'entry moved back to Alex';
  update public.class_sessions set coach_ids = array[bea] where id = s;
  perform app.sync_hours(g, d, d);

  -- 3. flat amount per period + hourly admin
  insert into public.time_entries (gym_id, person_id, work_type, source, work_date, started_at, ended_at, status)
  values (g, alex, 'admin', 'manual', d, (d + time '13:00') at time zone tz, (d + time '14:30') at time zone tz, 'approved');
  r := public.payroll_summary(g, d);
  assert jsonb_path_exists(r, '$.staff[*] ? (@.name == "Alex Coach") .lines[*] ? (@.work_type == "admin" && @.minutes == 90 && @.amount_cents == 3000)'), 'hourly admin: ' || r::text;
  assert jsonb_path_exists(r, '$.staff[*] ? (@.name == "Alex Coach") .lines[*] ? (@.work_type == "management" && @.amount_cents == 30000)'), 'flat management: ' || r::text;
  assert (r ->> 'total_cents')::int = 2500 + 3000 + 30000, 'total ' || r::text;

  -- 4. a coach's own hours wait for approval, and they only see their own pay
  perform set_config('request.jwt.claims', json_build_object('sub', cuser, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);   -- row security applies from here, like a real app request
  insert into public.time_entries (gym_id, person_id, work_type, source, work_date, started_at, ended_at, status)
  values (g, alex, 'admin', 'manual', d + 1, (d + 1 + time '09:00') at time zone tz, (d + 1 + time '10:00') at time zone tz, 'approved') returning id into e;
  assert (select status from public.time_entries where id = e) = 'pending', 'coach can''t self-approve';
  begin
    insert into public.time_entries (gym_id, person_id, work_type, source, work_date, minutes, status) values (g, bea, 'admin', 'manual', d, 60, 'pending');
    ok := false;
  exception when others then ok := true; end;
  assert ok, 'coach can''t log hours for someone else';
  r := public.payroll_summary(g, d);
  assert not (r ->> 'sees_all')::boolean and jsonb_array_length(r -> 'staff') = 1 and r #>> '{staff,0,name}' = 'Alex Coach', 'coach sees only own pay: ' || r::text;
  assert (select count(*) from public.pay_rates) = 3, 'coach reads only own rates';
  r := public.clock(g, true, 'admin', null);
  assert (r ->> 'ok')::boolean, r::text;
  r := public.clock(g, true, 'admin', null);
  assert r ->> 'code' = 'open', 'double clock-in blocked';
  r := public.clock(g, false, null, 'Done');
  assert (r ->> 'ok')::boolean and (select status from public.time_entries where person_id = alex and source = 'clock') = 'pending', 'clock out -> pending';
  begin perform public.approve_period(g, d); ok := false; exception when others then ok := true; end;
  assert ok, 'coach can''t approve payroll';
  r := public.coach_metrics(g);
  assert r ? 'members' and r ? 'fill_rate_14d', r::text;
  assert not (r::text ~ '(cents|mrr|collected|revenue)'), 'coach dashboard has no money: ' || r::text;
  begin perform public.owner_metrics(g); ok := false; exception when others then ok := true; end;
  assert ok, 'coach can''t open the owner dashboard';
  begin perform public.report(g, 'revenue', today - 30, today, '{}'); ok := false; exception when others then ok := true; end;
  assert ok, 'coach can''t open revenue';

  -- front desk: dashboard without money, no revenue / hours reports
  perform set_config('request.jwt.claims', json_build_object('sub', duser, 'role', 'authenticated')::text, true);
  r := public.owner_metrics(g);
  assert r ? 'paying' and not (r ? 'mrr') and not (r ? 'collected_mtd'), 'desk sees no money: ' || r::text;
  begin perform public.report(g, 'revenue', today - 30, today, '{}'); ok := false; exception when others then ok := true; end;
  assert ok, 'desk can''t open revenue';
  begin perform public.report(g, 'hours', today - 30, today, '{}'); ok := false; exception when others then ok := true; end;
  assert ok, 'desk can''t open hours';
  assert public.report(g, 'attendance', today - 30, today, '{}') ? 'tables', 'desk can open attendance';

  -- 5. approve: blocked while hours wait, then frozen and locked, reopen unlocks
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  r := public.approve_period(g, d);
  assert r ->> 'code' = 'pending', 'pending hours block approval: ' || r::text;
  r := public.approve_period(g, today);
  assert r ->> 'code' = 'not_ended', 'current period can''t be approved';
  n := public.review_time(array(select id from public.time_entries where gym_id = g and status = 'pending'), true);
  assert n = 2, 'last week''s added hours + this week''s clock-in approved: ' || n;
  r := public.approve_period(g, d);
  assert (r ->> 'ok')::boolean, r::text;
  assert (select sum(amount_cents) from public.payroll_lines where period_id = (r ->> 'period_id')::uuid) = 2500 + 3000 + 2000 + 30000, 'frozen lines';
  begin update public.time_entries set minutes = 999 where id = e; ok := false; exception when others then ok := true; end;
  assert ok, 'approved period is locked';
  update public.pay_rates set rate_cents = 9999 where person_id = bea;
  r := public.payroll_summary(g, d);
  assert r ->> 'status' = 'approved' and (r ->> 'total_cents')::int = 37500, 'approved summary uses frozen lines: ' || r::text;
  perform public.mark_period_exported(g, d);
  assert (public.payroll_summary(g, d) ->> 'status') = 'exported', 'exported';
  r := public.reopen_period(g, d);
  update public.time_entries set minutes = 30 where id = e;
  assert (public.payroll_summary(g, d) ->> 'status') = 'open', 'reopened';

  -- 6. certification reminders: 30 days ahead, then on expiry
  perform set_config('role', 'postgres', true);
  insert into public.certifications (gym_id, person_id, name, expires_on) values (g, alex, 'CPR', today + 10), (g, bea, 'L1', today - 1);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  n := app.staff_daily(g);
  assert n = 2, 'two reminders: ' || n;
  assert exists (select 1 from public.notifications where person_id = alex and kind = 'cert' and title like 'Your CPR expires%'), 'Alex reminded';
  assert exists (select 1 from public.notifications where person_id = bea and kind = 'cert' and title like '%expired'), 'Bea told it expired';
  assert app.staff_daily(g) = 0, 'not reminded twice';

  -- 7. dashboard numbers match reports
  insert into public.plans (gym_id, name, kind, price_cents) values (g, 'Unl', 'recurring', 17900) returning id into plan;
  insert into public.people (gym_id, first_name, status) values (g, 'Mia', 'active') returning id into m;
  insert into public.memberships (gym_id, person_id, plan_id, status, start_date) values (g, m, plan, 'active', today - 5);
  insert into public.payments (gym_id, person_id, amount_cents, status, method, description) values (g, m, 17900, 'succeeded', 'cash', 'Unl');
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  r := public.owner_metrics(g);
  assert (r #>> '{paying,now}')::int = 1 and (r ->> 'mrr')::int = 17900, 'paying + MRR: ' || r::text;
  assert (r ->> 'collected_mtd')::int = (public.report(g, 'revenue', app.month_start(g, 0), today, '{}') #>> '{summary,0,value}')::int, 'collected matches revenue report';
  assert (public.report(g, 'memberships', today, today, '{}') #>> '{summary,0,value}')::int = 1, 'memberships report paying';
end $$;
rollback;
