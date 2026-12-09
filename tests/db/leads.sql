-- Lead / CRM tests. Runs inside a transaction that is rolled back.
-- Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/leads.sql
begin;
set local client_min_messages = warning;
do $$
declare
  g uuid; owner uuid := gen_random_uuid(); tz text := 'America/Los_Angeles';
  res uuid; slot timestamptz; r jsonb; pid uuid; lid uuid; friend uuid; mem uuid; plan uuid; n int; code text; st text;
begin
  g := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Test Gym', owner, 'o@test.local', 'O', 'Wner');
  assert (select count(*) from public.pipeline_stages where gym_id = g) = 8, 'default stages created';
  assert (select count(*) from public.message_templates where gym_id = g and key = 'intro_confirm') = 2, 'default templates created';
  insert into public.resources (gym_id, kind, name, slot_minutes, buffer_minutes, min_notice_minutes, hours)
  values (g, 'intro', 'Intro', 30, 0, 60, '{"mon":[["06:00","20:00"]],"tue":[["06:00","20:00"]],"wed":[["06:00","20:00"]],"thu":[["06:00","20:00"]],"fri":[["06:00","20:00"]],"sat":[["06:00","20:00"]],"sun":[["06:00","20:00"]]}')
  returning id into res;
  insert into public.plans (gym_id, name, kind, price_cents) values (g, 'Unl', 'recurring', 17900) returning id into plan;

  -- 1. a website lead: person + lead, owner assigned, welcome queued
  r := public.submit_lead(g, '{"name":"Lana Lead","email":"Lana@Example.com","phone":"(424) 555-0101","interest":"CrossFit","goal":"Get strong","sms_opt_in":true,"utm":{"source":"instagram","campaign":"dec"}}');
  assert (r ->> 'ok')::boolean and (r ->> 'created')::boolean, r::text;
  pid := (r ->> 'person_id')::uuid; lid := (r ->> 'lead_id')::uuid;
  assert (select owner_user_id from public.leads where id = lid) = owner, 'round robin picks the only desk user';
  assert (select sms_opt_in and sms_opt_in_at is not null and sms_opt_in_source = 'Website form' from public.people where id = pid), 'sms consent recorded with time + source';
  assert (select utm ->> 'campaign' from public.leads where id = lid) = 'dec', 'utm saved';
  assert exists (select 1 from public.scheduled_messages where person_id = pid and template_key = 'lead_welcome' and sent_at is null), 'welcome queued';

  -- 2. same person again by phone only: no duplicate
  r := public.submit_lead(g, '{"first_name":"Lana","phone":"424-555-0101","source":"Instagram"}');
  assert (r ->> 'person_id')::uuid = pid and not (r ->> 'created')::boolean, 'dedupe by phone: ' || r::text;
  assert (select count(*) from public.leads where gym_id = g) = 1, 'still one lead';
  -- by email, different case
  r := public.submit_lead(g, '{"first_name":"L","email":"lana@example.com"}');
  assert (r ->> 'person_id')::uuid = pid, 'dedupe by email';

  -- 3. first outbound call moves New -> Contacted
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  perform public.log_contact(pid, 'call', 'Talked', 'reached');
  assert (select stage from public.leads where id = lid) = 'contacted', 'call moves to contacted';
  assert (select last_contact_at is not null from public.leads where id = lid), 'last contact set';
  -- lost needs a reason
  r := public.move_lead(lid, 'lost', null);
  assert r ->> 'code' = 'reason', 'lost needs a reason';

  -- 4. booking an intro: stage, confirmation + reminders, welcome cancelled
  select x.starts_at into slot from public.appointment_slots(res, (now() at time zone tz)::date + 2) x where x.available order by x.starts_at desc limit 1;
  r := public.book_appointment(res, pid, slot, 'desk');
  assert r ->> 'status' = 'booked', r::text;
  assert (select stage from public.leads where id = lid) = 'intro_booked', 'intro booked stage';
  assert (select count(*) from public.scheduled_messages where person_id = pid and template_key in ('intro_confirm','intro_reminder_24h','intro_reminder_2h') and cancelled_at is null) = 3, 'confirm + 2 reminders';
  assert exists (select 1 from public.scheduled_messages where person_id = pid and template_key = 'lead_welcome' and cancelled_at is not null), 'welcome cancelled once booked';

  -- 5. intro no-show (auto an hour after it ends): stage, follow-up message + task, reminders cancelled
  update public.appointments set starts_at = now() - interval '3 hours', ends_at = now() - interval '150 minutes', blocked_until = now() - interval '150 minutes'
  where person_id = pid;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  n := public.mark_intro_no_shows(g);
  assert n = 1, 'one intro no-show';
  assert (select stage from public.leads where id = lid) = 'no_show', 'no-show stage';
  assert exists (select 1 from public.scheduled_messages where person_id = pid and template_key = 'intro_noshow' and cancelled_at is null), 'no-show text queued';
  assert not exists (select 1 from public.scheduled_messages where person_id = pid and template_key like 'intro_reminder%' and cancelled_at is null), 'reminders cancelled';
  assert exists (select 1 from public.activities where person_id = pid and kind = 'task' and task_type = 'follow_up' and done_at is null), 'follow-up task';
  -- staff corrects it: they did show
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  perform public.mark_intro((select id from public.appointments where person_id = pid), 'booked');
  perform public.mark_intro((select id from public.appointments where person_id = pid), 'attended');
  assert (select stage from public.leads where id = lid) = 'intro_showed', 'showed stage';
  r := public.record_offer(lid, plan, 'thinking', 'wants to talk to spouse');
  assert (select stage from public.leads where id = lid) = 'offer_made', 'offer made';
  assert (select next_follow_up from public.leads where id = lid) = (now() at time zone tz)::date + 2, 'follow up in 2 days';

  -- 6. referral: friend comes in through Lana's... no, through a member's link; joins; reward queued
  insert into public.people (gym_id, first_name, status) values (g, 'Mia', 'active') returning id into mem;
  select referral_code into code from public.people where id = mem;
  assert public.referrer_name(g, lower(code)) = 'Mia', 'referrer name by code';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  r := public.submit_lead(g, json_build_object('first_name', 'Fred', 'email', 'fred@example.com', 'ref', code)::jsonb);
  friend := (r ->> 'person_id')::uuid;
  assert (r ->> 'referrer_id')::uuid = mem, 'referrer credited';
  assert (select source from public.leads where person_id = friend) = 'Referral', 'source is Referral';
  insert into public.memberships (gym_id, person_id, plan_id, status, price_cents, source) values (g, friend, plan, 'pending', 17900, 'online') returning id into lid;
  update public.memberships set status = 'active' where id = lid;
  assert (select stage from public.leads where person_id = friend) = 'won', 'joined -> won';
  assert (select converted_at is not null and membership_id = lid from public.leads where person_id = friend), 'converted';
  assert (select amount_cents from public.referral_rewards where referred_id = friend and status = 'pending') = 5000, 'reward queued ($50 default)';
  update public.memberships set status = 'past_due' where id = lid;
  update public.memberships set status = 'active' where id = lid;
  assert (select count(*) from public.referral_rewards where referred_id = friend) = 1, 'reward only once';

  -- 7. an existing member filling the form does not become a lead
  update public.people set email = 'mia@example.com' where id = mem;
  r := public.submit_lead(g, '{"first_name":"Mia","email":"mia@example.com"}');
  assert (r ->> 'existing_member')::boolean, 'member is not turned into a lead';

  -- 8. lifecycle (the app sets people.status from memberships)
  update public.people set status = 'active', joined_on = current_date where id = friend;
  assert (select lifecycle from public.people where id = friend) = 'onboarding', 'new member is onboarding';
  update public.people set joined_on = current_date - 60, risk = 'red' where id = mem;
  assert (select lifecycle from public.people where id = mem) = 'at_risk', 'red = at risk';
  update public.people set status = 'cancelled' where id = mem;
  assert (select lifecycle from public.people where id = mem) = 'cancelled', 'cancelled';

  -- 9. a webhook lead sent twice (same external id) is created once
  r := public.submit_lead(g, '{"first_name":"Zed","email":"zed@example.com","external_id":"fb-123","source":"Facebook lead ad"}');
  r := public.submit_lead(g, '{"first_name":"Zed","email":"zed2@example.com","external_id":"fb-123","source":"Facebook lead ad"}');
  assert (r ->> 'duplicate')::boolean, 'external id dedupe';

  -- 10. anonymous callers can't submit
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    execute 'set local role anon';
    r := public.submit_lead(g, '{"first_name":"Hack","email":"h@x.y"}');
    raise exception 'anon was allowed';
  exception when others then
    assert sqlerrm not like '%anon was allowed%', 'anon must not submit';
  end;
  execute 'reset role';
  raise warning 'ALL LEAD TESTS PASSED';
end $$;
rollback;
