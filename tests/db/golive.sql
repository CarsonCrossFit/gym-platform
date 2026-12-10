-- Phase 8 go-live rules. Runs inside a transaction that is rolled back.
-- Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/golive.sql
begin;
set local client_min_messages = warning;
do $$
declare
  g uuid; owner uuid := gen_random_uuid(); muser uuid := gen_random_uuid(); duser uuid := gen_random_uuid();
  tz text := 'America/Los_Angeles'; today date; r jsonb; ok boolean; n int;
  unl uuid; old uuid; a uuid; b uuid; c uuid; s uuid; mgr uuid; desk uuid; m uuid; o uuid;
begin
  g := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Test Gym', owner, 'o@test.local', 'O', 'Wner');
  today := (now() at time zone tz)::date;
  insert into public.people (gym_id, first_name, last_name, status, tags) values (g, 'Mia', 'Manager', 'active', array['staff']) returning id into mgr;
  insert into public.people (gym_id, first_name, last_name, status, tags) values (g, 'Dee', 'Desk', 'active', array['staff']) returning id into desk;
  insert into public.gym_users (gym_id, user_id, role, person_id) values (g, muser, 'manager', mgr), (g, duser, 'front_desk', desk);

  insert into public.plans (gym_id, name, kind, price_cents, interval) values (g, 'Unlimited', 'recurring', 18900, 'month') returning id into unl;
  insert into public.plans (gym_id, name, kind, price_cents, interval) values (g, 'Old 3x', 'recurring', 14900, 'month') returning id into old;
  insert into public.people (gym_id, first_name, last_name, status, risk, kilo_seen_at) values (g, 'Ann', 'Active', 'active', 'red', now()) returning id into a;
  insert into public.people (gym_id, first_name, last_name, status, kilo_seen_at) values (g, 'Ben', 'Behind', 'past_due', now()) returning id into b;
  insert into public.people (gym_id, first_name, last_name, status, kilo_seen_at) values (g, 'Cat', 'Cancelled', 'cancelled', now() - interval '30 days') returning id into c;
  insert into public.people (gym_id, first_name, last_name, status, is_sample, risk, kilo_seen_at) values (g, 'Sam', 'Sample', 'active', true, 'red', now()) returning id into s;

  -- 1. reconciliation counts: Kilo memberships by plan and status; sample, pending and non-Kilo ones left out
  insert into public.memberships (gym_id, person_id, plan_id, status, source, start_date, billing, next_bill_date) values
    (g, a, unl, 'active', 'kilo', today - 100, 'external', today + 5),
    (g, b, unl, 'past_due', 'kilo', today - 100, 'external', today - 2),
    (g, c, old, 'cancelled', 'kilo', today - 300, 'external', null);
  insert into public.memberships (gym_id, person_id, plan_id, status, kilo_id, start_date) values (g, a, old, 'expired', 'k-77', today - 400);
  insert into public.memberships (gym_id, person_id, plan_id, status, source, start_date) values (g, a, unl, 'pending', 'online', today);
  insert into public.memberships (gym_id, person_id, plan_id, status, source, is_sample) values (g, s, unl, 'active', 'kilo', true);
  insert into public.memberships (gym_id, person_id, plan_id, status, source, start_date, billing) values (g, c, unl, 'active', 'front_desk', today - 10, 'stripe');
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  r := public.golive_counts(g);
  assert jsonb_array_length(r->'memberships') = 4, r::text;
  assert exists (select 1 from jsonb_array_elements(r->'memberships') x where x->>'plan' = 'Unlimited' and x->>'status' = 'active' and (x->>'n')::int = 1), r::text;
  assert exists (select 1 from jsonb_array_elements(r->'memberships') x where x->>'plan' = 'Old 3x' and x->>'status' = 'expired' and (x->>'n')::int = 1), 'kilo_id rows count as Kilo: ' || r::text;
  assert (r->>'kilo_billed')::int = 2, 'active + past due billed in Kilo: ' || r::text;
  assert not exists (select 1 from jsonb_array_elements(r->'people') x where x->>'status' = 'lead'), r::text;
  assert (select (x->>'n')::int from jsonb_array_elements(r->'people') x where x->>'status' = 'active') = 1, 'only Ann: staff and the owner were never in a Kilo file, sample Sam left out: ' || r::text;
  assert jsonb_array_length(r->'people') = 3, r::text;
  r := public.golive_counts(g, now() - interval '1 day');
  assert jsonb_array_length(r->'people') = 2, 'Cat was only in an older file: ' || r::text;

  -- 2. weekly health: last 7 full days vs the 7 before; sample money and sample at-risk people left out
  insert into public.payments (gym_id, person_id, amount_cents, refunded_cents, status, method, created_at) values
    (g, a, 18900, 0, 'succeeded', 'card', (today - 2 + time '10:00') at time zone tz),
    (g, b, 18900, 3000, 'partially_refunded', 'card', (today - 6 + time '10:00') at time zone tz),
    (g, a, 10000, 0, 'succeeded', 'card', (today - 9 + time '10:00') at time zone tz),
    (g, b, 18900, 0, 'failed', 'card', (today - 1 + time '10:00') at time zone tz),
    (g, a, 50000, 0, 'succeeded', 'card', (today + time '00:30') at time zone tz);
  insert into public.payments (gym_id, amount_cents, status, method, is_sample, created_at) values (g, 99900, 'succeeded', 'card', true, (today - 3 + time '10:00') at time zone tz);
  insert into public.leads (gym_id, person_id, stage, created_at) values (g, c, 'new', (today - 1 + time '12:00') at time zone tz);
  r := public.health_metrics(g);
  assert (r->>'revenue')::int = 34800, 'revenue last 7 days (today left out, refunds netted): ' || r::text;
  assert (r->>'revenue_prev')::int = 10000, r::text;
  assert (r->'failed'->>'count')::int = 1 and (r->'failed'->>'cents')::int = 18900, r::text;
  assert (r->>'at_risk')::int = 1, 'Ann only, sample Sam left out: ' || r::text;
  assert (r->>'new_leads')::int = 1 and (r->>'kilo_billed')::int = 2, r::text;
  assert (r->>'from')::date = today - 7 and (r->>'to')::date = today - 1, r::text;

  -- 3. only the owner (or the server) gets health numbers; managers can read counts but not health
  perform set_config('request.jwt.claims', json_build_object('sub', muser, 'role', 'authenticated')::text, true);
  ok := true;
  begin perform public.health_metrics(g); exception when others then ok := false; end;
  assert not ok, 'manager could read health_metrics';
  r := public.golive_counts(g);
  assert r ? 'memberships', 'manager can see reconciliation';
  perform set_config('request.jwt.claims', json_build_object('sub', duser, 'role', 'authenticated')::text, true);
  ok := true;
  begin perform public.golive_counts(g); exception when others then ok := false; end;
  assert not ok, 'front desk could read golive_counts';

  -- 4. retail report: paid, tab and picked-up orders count; refunded and cancelled don't; front desk can't see it (money)
  insert into public.orders (gym_id, number, status, method, total_cents, paid_at, source) values (g, 1, 'paid', 'cash', 3000, now() - interval '1 day', 'pos') returning id into o;
  insert into public.order_items (gym_id, order_id, name, qty, unit_cents) values (g, o, 'Tee', 1, 3000);
  insert into public.orders (gym_id, number, status, method, total_cents, source) values (g, 2, 'tab', 'account', 700, 'app') returning id into o;
  insert into public.order_items (gym_id, order_id, name, qty, unit_cents) values (g, o, 'Drink', 2, 350);
  insert into public.orders (gym_id, number, status, method, total_cents, paid_at, refunded_at) values (g, 3, 'refunded', 'cash', 9999, now(), now()) returning id into o;
  insert into public.order_items (gym_id, order_id, name, qty, unit_cents) values (g, o, 'Shoes', 1, 9999);
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  r := public.report(g, 'retail', today - 7, today, '{}');
  assert (r->'summary'->1->>'value')::int = 3700 and (r->'summary'->2->>'value')::int = 3 and (r->'summary'->3->>'value')::int = 700, r::text;
  assert exists (select 1 from jsonb_array_elements(r->'tables'->1->'rows') x where x->>'who' = 'Member app (self-serve)'), r::text;
  perform set_config('request.jwt.claims', json_build_object('sub', duser, 'role', 'authenticated')::text, true);
  ok := true;
  begin perform public.report(g, 'retail', today - 7, today, '{}'); exception when others then ok := false; end;
  assert not ok, 'front desk could see retail money';

  -- 5. error log: grouped, emails at most once an hour per error; only the server can use it
  r := null;
  assert not has_function_privilege('authenticated', 'public.log_app_error(text, text, text, text, text, text)', 'execute'), 'authenticated can log errors';
  assert not has_table_privilege('authenticated', 'public.app_errors', 'select'), 'authenticated can read errors';
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  delete from public.app_errors where fingerprint like 'test-%';
  assert public.log_app_error('test-1', 'request', 'boom', '/x', '/x', null), 'first error should email';
  assert not public.log_app_error('test-1', 'request', 'boom', '/x', '/x', null), 'repeat within the hour should not email';
  assert (select count from public.app_errors where fingerprint = 'test-1') = 2, 'count goes up';
  update public.app_errors set emailed_at = now() - interval '2 hours' where fingerprint = 'test-1';
  assert public.log_app_error('test-1', 'request', 'boom', '/x', '/x', null), 'emails again after an hour';
  -- no more than 10 alert emails in any hour
  for n in 1..12 loop perform public.log_app_error('test-burst-' || n, 'request', 'burst', null, null, null); end loop;
  assert (select count(*) from public.app_errors where emailed_at > now() - interval '1 hour') <= 10, 'burst limit';

  -- 6. row security: managers read go-live ticks but only the owner ticks; switch rows are read-only to staff; health log owner-only
  insert into public.golive_items (gym_id, key, done_at) values (g, 'backups', now());
  insert into public.billing_switch (membership_id, gym_id, payer_id, token) select id, g, person_id, 'tok-' || id from public.memberships where gym_id = g and person_id = a and status = 'active';
  insert into public.health_reports (gym_id, week_start, sent_at) values (g, today - 7, now());
  perform set_config('request.jwt.claims', json_build_object('sub', muser, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert (select count(*) from public.golive_items where gym_id = g) = 1, 'manager reads ticks';
  update public.golive_items set note = 'x' where gym_id = g;
  get diagnostics n = row_count;
  assert n = 0, 'manager changed a tick';
  assert (select count(*) from public.billing_switch where gym_id = g) = 1, 'manager reads switch rows';
  assert (select count(*) from public.health_reports where gym_id = g) = 0, 'manager read health reports';
  ok := true;
  begin insert into public.billing_switch (membership_id, gym_id, payer_id, token) values (gen_random_uuid(), g, a, 'x'); exception when others then ok := false; end;
  assert not ok, 'staff inserted a switch row';
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.golive_items set note = 'ok' where gym_id = g;
  get diagnostics n = row_count;
  assert n = 1, 'owner could not tick';
  assert (select count(*) from public.health_reports where gym_id = g) = 1, 'owner reads health reports';
  reset role;
end $$;
rollback;
