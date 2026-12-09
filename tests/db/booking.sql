-- Booking-rule tests. Runs inside a transaction that is rolled back.
-- Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/booking.sql
begin;
set local client_min_messages = warning;
do $$
declare
  g uuid; owner uuid := gen_random_uuid(); tz text := 'America/Los_Angeles';
  wk date; pa uuid; pb uuid; pc uuid; pk uuid; pn uuid; plan3 uuid; planp uuid; planu uuid; s uuid[] := '{}'; sx uuid; r jsonb; b uuid; i int;
  tmpl public.waiver_templates; res uuid; slot timestamptz; nid int;
begin
  g := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Test Gym', owner, 'o@test.local', 'O', 'Wner');
  update public.gym_settings set rules = rules || '{"booking_window_days": 30}'::jsonb where gym_id = g;
  select * into tmpl from public.waiver_templates where gym_id = g and is_current;
  insert into public.plans (gym_id, name, kind, price_cents, sessions_per_week) values (g, '3x', 'per_week', 15900, 3) returning id into plan3;
  insert into public.plans (gym_id, name, kind, price_cents, interval, pack_size) values (g, 'Pack', 'pack', 18000, 'once', 10) returning id into planp;
  insert into public.plans (gym_id, name, kind, price_cents, allowed_programs) values (g, 'Unl', 'recurring', 17900, array['crossfit','recovery']) returning id into planu;
  insert into public.people (gym_id, first_name, status) values (g, 'Ann', 'active') returning id into pa;
  insert into public.people (gym_id, first_name, status) values (g, 'Bo', 'active') returning id into pb;
  insert into public.people (gym_id, first_name, status) values (g, 'Cy', 'active') returning id into pc;
  insert into public.people (gym_id, first_name, status) values (g, 'Kat', 'active') returning id into pk;
  insert into public.people (gym_id, first_name, status) values (g, 'Nowaiver', 'active') returning id into pn;
  insert into public.waiver_signatures (gym_id, template_id, template_version, person_id, signer_name, signature_png)
    select g, tmpl.id, tmpl.version, x, 'sig', 'data:' from unnest(array[pa,pb,pc,pk]) x;
  insert into public.memberships (gym_id, person_id, plan_id, status) values (g, pa, plan3, 'active'), (g, pb, planu, 'active'), (g, pc, planu, 'active'), (g, pn, planu, 'active');
  insert into public.memberships (gym_id, person_id, plan_id, status, classes_remaining) values (g, pk, planp, 'active', 2);

  -- next week's Mon-Fri 6 AM CrossFit, capacity 2
  wk := date_trunc('week', (now() at time zone tz)::date + 7)::date;
  for i in 0..4 loop
    insert into public.class_sessions (gym_id, local_date, program_key, name, starts_at, ends_at, capacity)
    values (g, wk + i, 'crossfit', 'CrossFit', ((wk + i) + time '06:00') at time zone tz, ((wk + i) + time '07:00') at time zone tz, 2)
    returning id into sx;
    s := s || sx;
  end loop;

  -- 1. plan limit: 3x per week, 4th is blocked
  for i in 1..3 loop
    r := public.book_class(s[i], pa);
    assert r ->> 'status' = 'booked', 'booking ' || i || ' should succeed: ' || r::text;
  end loop;
  r := public.book_class(s[4], pa);
  assert r ->> 'code' = 'weekly_limit', '4th booking should hit the weekly limit: ' || r::text;
  assert r ->> 'message' like '%covers 3 classes a week%', 'clear message: ' || r::text;

  -- 2. waitlist + auto-promotion (s[1] has Ann; capacity 2)
  r := public.book_class(s[1], pb); assert r ->> 'status' = 'booked', r::text;
  r := public.book_class(s[1], pc); assert r ->> 'status' = 'waitlisted' and (r ->> 'position')::int = 1, 'should be waitlisted #1: ' || r::text;
  select id into b from public.bookings where session_id = s[1] and person_id = pb;
  r := public.cancel_booking(b);
  assert r ->> 'status' = 'cancelled' and (r ->> 'promoted')::int = 1, 'on-time cancel promotes the waitlist: ' || r::text;
  assert (select status from public.bookings where session_id = s[1] and person_id = pc) = 'booked', 'Cy promoted';
  assert exists (select 1 from public.notifications where person_id = pc and kind = 'waitlist_promoted' and 'sms' = any(channels) and 'push' = any(channels)), 'Cy notified by push + text';
  assert (select booked_count from public.class_sessions where id = s[1]) = 2, 'counter updated';

  -- 3. pack credits: deduct on booking, refund on on-time cancel
  r := public.book_class(s[5], pk); assert r ->> 'status' = 'booked' and (r ->> 'credits_left')::int = 1, r::text;
  select id into b from public.bookings where session_id = s[5] and person_id = pk;
  r := public.cancel_booking(b); assert (r ->> 'credit_back')::boolean, r::text;
  assert (select classes_remaining from public.memberships where person_id = pk) = 2, 'credit refunded';

  -- 4. waiver required
  r := public.book_class(s[5], pn); assert r ->> 'code' = 'waiver' and r ->> 'fix_href' like '/sign/%', r::text;

  -- 5. Foundations gate
  update public.people set foundations_status = 'required' where id = pb;
  r := public.book_class(s[5], pb); assert r ->> 'code' = 'foundations', r::text;
  update public.people set foundations_status = 'exempt' where id = pb;
  r := public.book_class(s[5], pb); assert r ->> 'status' = 'booked', r::text;

  -- 6. late cancel inside 2 hours, then no-show 15 min after start
  insert into public.class_sessions (gym_id, local_date, program_key, name, starts_at, ends_at, capacity)
  values (g, (now() at time zone tz)::date, 'crossfit', 'Soon', now() + interval '60 minutes', now() + interval '120 minutes', 10) returning id into sx;
  r := public.book_class(sx, pb); assert r ->> 'status' = 'booked', r::text;
  select id into b from public.bookings where session_id = sx and person_id = pb;
  r := public.cancel_booking(b); assert r ->> 'status' = 'late_cancelled', 'inside cutoff = late cancel: ' || r::text;
  insert into public.class_sessions (gym_id, local_date, program_key, name, starts_at, ends_at, capacity)
  values (g, (now() at time zone tz)::date, 'crossfit', 'Started', now() - interval '20 minutes', now() + interval '40 minutes', 10) returning id into sx;
  insert into public.bookings (gym_id, session_id, person_id, status) values (g, sx, pc, 'booked');
  perform public.mark_no_shows(g);
  assert (select status from public.bookings where session_id = sx and person_id = pc) = 'no_show', 'no-show marked';

  -- 7. check-in by QR code turns a no-show into attended
  r := public.check_in(public.person_by_checkin_code(g, (select checkin_code from public.people where id = pc)), sx, 'qr');
  assert r ->> 'status' = 'checked_in', r::text;
  assert (select status from public.bookings where session_id = sx and person_id = pc) = 'attended', 'attended after check-in';
  assert exists (select 1 from public.check_ins where person_id = pc and session_id = sx), 'check-in row';

  -- 8. sauna: no double booking
  insert into public.resources (gym_id, kind, name, slot_minutes, buffer_minutes, min_notice_minutes, hours)
  values (g, 'recovery', 'Sauna', 30, 15, 0, '{"mon":[["06:00","20:00"]],"tue":[["06:00","20:00"]],"wed":[["06:00","20:00"]],"thu":[["06:00","20:00"]],"fri":[["06:00","20:00"]],"sat":[["06:00","20:00"]],"sun":[["06:00","20:00"]]}')
  returning id into res;
  select x.starts_at into slot from public.appointment_slots(res, (now() at time zone tz)::date + 1) x where x.available limit 1;
  r := public.book_appointment(res, pb, slot); assert r ->> 'status' = 'booked', r::text;
  r := public.book_appointment(res, pc, slot); assert r ->> 'code' = 'taken', 'double booking blocked: ' || r::text;
  r := public.book_appointment(res, pc, slot + interval '30 minutes'); assert r ->> 'code' = 'bad_slot', 'slots are spaced by the reset time: ' || r::text;
  r := public.book_appointment(res, pc, slot + interval '45 minutes'); assert r ->> 'status' = 'booked', 'next slot after the reset is free: ' || r::text;
  assert not (select available from public.appointment_slots(res, (now() at time zone tz)::date + 1) x where x.starts_at = slot), 'slot shows taken';
  r := public.book_appointment(res, pa, slot + interval '90 minutes'); assert r ->> 'code' = 'not_included', '3x plan has no Recovery Room: ' || r::text;

  raise warning 'ALL BOOKING TESTS PASSED';
end $$;
rollback;
