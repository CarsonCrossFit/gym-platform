-- Phase 5 messaging / automation tests. Runs inside a transaction that is rolled back.
-- Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/comms.sql
begin;
set local client_min_messages = warning;
do $$
declare
  g uuid; owner uuid := gen_random_uuid(); muser uuid := gen_random_uuid(); tz text := 'America/Los_Angeles';
  r jsonb; pid uuid; a uuid; b uuid; c uuid; m uuid; plan uuid; camp uuid; seg jsonb; n int; aid uuid; run uuid; t timestamptz;
  ev uuid; page uuid; code text; res uuid; slot timestamptz; lid uuid;
begin
  g := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Test Gym', owner, 'o@test.local', 'O', 'Wner');
  update public.gym_settings set contact = contact || '{"timezone":"America/Los_Angeles","sms_number":"+13105550000"}' where gym_id = g;

  -- 1. defaults: pre-built automations (all OFF), segments, saved replies, Bring-a-Friend page
  assert (select count(*) from public.automations where gym_id = g) >= 13, 'pre-built automations';
  assert not exists (select 1 from public.automations where gym_id = g and enabled), 'all automations start off';
  assert (select count(*) from public.segments where gym_id = g) = 5, 'default segments';
  assert (select count(*) from public.saved_replies where gym_id = g) = 5, 'saved replies';
  assert exists (select 1 from public.landing_pages where gym_id = g and slug = 'bring-a-friend' and event_id is not null), 'bring-a-friend page';

  -- 2. a text from an unknown number lands in the inbox as a new person
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  r := public.receive_sms('+1 (310) 555-0000', '+14245550199', 'Hi, how much is a membership?', 'SM1');
  assert (r ->> 'ok')::boolean, r::text;
  pid := (r ->> 'person_id')::uuid;
  assert (select 'texted in' = any(tags) and status = 'lead' from public.people where id = pid), 'new texter created';
  assert (select unread from public.conversations where person_id = pid) = 1, 'conversation unread';
  r := public.receive_sms('+13105550000', '+14245550199', 'Hi, how much is a membership?', 'SM1');
  assert (r ->> 'duplicate')::boolean, 'same webhook twice is ignored';

  -- 3. staff reply (allowed: they texted us), conversation read
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  r := public.send_message(pid, 'sms', 'Hi! Memberships start at $119. Want to come try a free intro?');
  assert (r ->> 'ok')::boolean, r::text;
  assert (select status from public.activities where id = (r ->> 'id')::uuid) = 'queued', 'reply queued for sending';
  assert (select unread = 0 and last_direction = 'out' from public.conversations where person_id = pid), 'conversation marked read by reply';

  -- 4. STOP: opted out, shown in consent history, texts blocked; START opts back in
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  r := public.receive_sms('+13105550000', '+14245550199', 'Stop', 'SM2');
  assert r ->> 'action' = 'opt_out', r::text;
  assert (select not sms_opt_in and sms_opted_out_at is not null from public.people where id = pid), 'STOP opts out';
  assert exists (select 1 from public.consent_events where person_id = pid and action = 'opt_out' and source = 'Replied STOP'), 'consent history';
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  r := public.send_message(pid, 'sms', 'Still there?');
  assert r ->> 'code' = 'channel', 'texts blocked after STOP: ' || r::text;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  r := public.receive_sms('+13105550000', '+14245550199', 'START', 'SM3');
  assert (select sms_opt_in and sms_opted_out_at is null from public.people where id = pid), 'START opts back in';

  -- 5. segment: active members who haven't visited in 10 days
  insert into public.people (gym_id, first_name, last_name, status, joined_on, last_visit_at, phone, sms_opt_in, email)
  values (g, 'Amy', 'Active', 'active', current_date - 200, now() - interval '1 day', '4245550001', true, 'amy@x.com') returning id into a;
  insert into public.people (gym_id, first_name, last_name, status, joined_on, last_visit_at, phone, sms_opt_in, email)
  values (g, 'Ben', 'Away', 'active', current_date - 100, now() - interval '20 days', '4245550002', true, 'ben@x.com') returning id into b;
  insert into public.people (gym_id, first_name, last_name, status, joined_on, phone, sms_opt_in, email)
  values (g, 'Cal', 'Never', 'active', current_date - 30, '4245550003', false, 'cal@x.com') returning id into c;
  update public.people set last_visit_at = now() where gym_id = g and first_name = 'O';
  seg := (select filter from public.segments where gym_id = g and name like 'Active members who haven''t visited%');
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  r := public.segment_preview(g, seg, 'sms');
  assert (r ->> 'total')::int = 2 and (r ->> 'reachable')::int = 1, 'segment counts: ' || r::text;

  -- 6. campaign to that segment: Ben gets it, Cal is recorded as not sent (no text consent)
  insert into public.campaigns (gym_id, name, channel, body, segment_id, created_by)
  values (g, 'Miss you', 'sms', 'Hey {first_name}, we miss you!', (select id from segments where gym_id = g and filter = seg), owner) returning id into camp;
  r := public.campaign_test(camp, a);
  assert (r ->> 'ok')::boolean, 'test send';
  r := public.launch_campaign(camp);
  assert (r ->> 'recipients')::int = 2, r::text;
  assert (select count(*) from public.activities where campaign_id = camp and status = 'queued' and person_id = b) = 1, 'Ben queued';
  assert (select error from public.activities where campaign_id = camp and person_id = c) = 'hasn''t agreed to texts', 'Cal skipped with reason';
  r := public.campaign_stats(camp);
  assert (r ->> 'recipients')::int = 2 and (r ->> 'not_sent')::int = 1, r::text;
  r := public.launch_campaign(camp);
  assert r ->> 'code' = 'status', 'can''t send twice';
  -- quiet hours: 10 PM gym time moves to 8 AM next day
  t := app.after_quiet(g, ('2026-12-10 22:15'::timestamp at time zone tz));
  assert t = ('2026-12-11 08:00'::timestamp at time zone tz), 'quiet hours: ' || t::text;
  assert app.after_quiet(g, ('2026-12-10 12:00'::timestamp at time zone tz)) = ('2026-12-10 12:00'::timestamp at time zone tz), 'daytime unchanged';

  -- 7. new member onboarding: enrolled on join, first email queued, then waits a day
  update public.automations set enabled = true where gym_id = g and key in ('onboarding','lead_nurture','milestones');
  insert into public.people (gym_id, first_name, last_name, status, email, phone, sms_opt_in, foundations_status)
  values (g, 'Nia', 'New', 'lead', 'nia@x.com', '4245550004', true, 'required') returning id into m;
  update public.people set status = 'active', joined_on = current_date where id = m;
  select id into run from public.automation_runs where person_id = m;
  assert run is not null, 'enrolled on join';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  n := public.automation_tick(g);
  assert exists (select 1 from public.activities where person_id = m and kind = 'email' and automation_id is not null and status = 'queued'), 'welcome email queued';
  assert (select status = 'active' and next_at > now() + interval '23 hours' from public.automation_runs where id = run), 'waiting a day';
  -- a day later: Foundations still pending -> text
  update public.automation_runs set next_at = now() where id = run;
  n := public.automation_tick(g);
  assert exists (select 1 from public.activities where person_id = m and kind = 'text' and automation_id is not null and body like '%Foundations%'), 'foundations text';
  -- fast-forward test runs the whole thing now
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  r := public.test_automation((select id from automations where gym_id = g and key = 'onboarding'), m);
  assert r ->> 'status' = 'done', r::text;
  assert jsonb_array_length(r -> 'log') >= 12, 'test log has every step';
  assert (select max((x ->> 'day')::numeric) from jsonb_array_elements(r -> 'log') x) = 30, 'reaches day 30';

  -- 8. lead nurture stops once they book an intro
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  r := public.submit_lead(g, '{"name":"Leo Lead","phone":"4245550005","sms_opt_in":true}');
  lid := (r ->> 'lead_id')::uuid;
  select id into run from public.automation_runs where person_id = (r ->> 'person_id')::uuid and automation_id = (select id from automations where gym_id = g and key = 'lead_nurture');
  assert run is not null, 'lead enrolled in nurture';
  n := public.automation_tick(g);
  insert into public.resources (gym_id, kind, name, slot_minutes, buffer_minutes, min_notice_minutes, hours)
  values (g, 'intro', 'Intro', 30, 0, 60, '{"mon":[["06:00","20:00"]],"tue":[["06:00","20:00"]],"wed":[["06:00","20:00"]],"thu":[["06:00","20:00"]],"fri":[["06:00","20:00"]],"sat":[["06:00","20:00"]],"sun":[["06:00","20:00"]]}')
  returning id into res;
  select x.starts_at into slot from public.appointment_slots(res, (now() at time zone tz)::date + 2) x where x.available order by x.starts_at desc limit 1;
  perform public.book_appointment(res, (r ->> 'person_id')::uuid, slot, 'web');
  update public.automation_runs set next_at = now() where id = run;
  n := public.automation_tick(g);
  assert (select status from public.automation_runs where id = run) = 'done', 'nurture stopped';
  assert (select log -> -1 ->> 'did' from public.automation_runs where id = run) like 'Stopped: not true that they still haven''t booked%', 'says why';
  assert not exists (select 1 from public.activities where run_id = run and kind = 'text'), 'no nurture text sent';

  -- 9. Bring-a-Friend Week page: tagged lead credited to the inviting member, guest pass limit
  update public.events set is_active = true where gym_id = g returning id into ev;
  update public.landing_pages set is_active = true where gym_id = g and slug = 'bring-a-friend' returning id into page;
  select referral_code into code from public.people where id = a;
  r := public.submit_landing(page, jsonb_build_object('first_name', 'Fay', 'email', 'fay@x.com', 'ref', code));
  assert (r ->> 'ok')::boolean and r ->> 'waiver_token' is not null, r::text;
  assert (select 'bring-a-friend' = any(tags) from public.people where id = (r ->> 'person_id')::uuid), 'tagged';
  assert (select invited_by from public.event_guests where person_id = (r ->> 'person_id')::uuid) = a, 'credited to Amy';
  assert (select referrer_person_id from public.leads where person_id = (r ->> 'person_id')::uuid) = a, 'lead referrer is Amy';
  r := public.submit_landing(page, jsonb_build_object('first_name', 'Gus', 'email', 'gus@x.com', 'ref', code));
  r := public.submit_landing(page, jsonb_build_object('first_name', 'Hal', 'email', 'hal@x.com', 'ref', code));
  assert (select invited_by from public.event_guests where person_id = (r ->> 'person_id')::uuid) is null, 'third friend: passes used up';
  update public.events set capacity = 3 where id = ev;
  r := public.submit_landing(page, jsonb_build_object('first_name', 'Ivy', 'email', 'ivy@x.com'));
  assert r ->> 'code' = 'full', 'capacity enforced';
  r := public.guest_for_token((select waiver_token from event_guests where event_id = ev order by created_at limit 1));
  assert r ->> 'first_name' = 'Fay', 'guest found by waiver token';

  -- 10. class milestone: the 10th check-in enrolls
  insert into public.check_ins (gym_id, person_id, checked_in_at, method) select g, a, now() - make_interval(days => x), 'front_desk' from generate_series(1, 10) x;
  assert exists (select 1 from public.automation_runs where person_id = a and context ->> 'milestone' = '10'), 'milestone run';

  -- 11. email unsubscribe link + bounce handling
  r := public.unsubscribe((select unsub_token from people where id = b));
  assert (select email_unsubscribed_at is not null from public.people where id = b), 'unsubscribed';
  assert app.send_block((select p from people p where p.id = b), 'email', true) = 'unsubscribed from email', 'marketing email blocked';
  update public.activities set provider_id = 'em_1' where id = (select id from activities where person_id = a and kind = 'text' limit 1);
  perform public.message_status('em_1', 'delivered');
  assert (select status from public.activities where provider_id = 'em_1') = 'delivered', 'delivery receipt';

  -- 12. member app chat
  insert into public.gym_users (gym_id, user_id, role, person_id) values (g, muser, 'member', a);
  update public.people set user_id = muser where id = a;
  perform set_config('request.jwt.claims', json_build_object('sub', muser, 'role', 'authenticated')::text, true);
  r := public.member_send('Can I bring my kid to open gym?');
  assert (r ->> 'ok')::boolean, r::text;
  assert (select unread from public.conversations where person_id = a) = 1, 'member message in inbox';
  assert (select count(*) from public.member_messages(50) x where x.direction = 'in') = 1, 'member sees their thread';

  raise warning 'ALL COMMS TESTS PASSED';
end $$;
rollback;
