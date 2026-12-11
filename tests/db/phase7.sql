-- Phase 7 store / youth / workouts / public pages tests. Runs inside a transaction that is rolled back.
-- Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/phase7.sql
begin;
set local client_min_messages = warning;
do $$
declare
  g uuid; owner uuid := gen_random_uuid(); muser uuid := gen_random_uuid(); tz text := 'America/Los_Angeles'; today date;
  tee uuid; tm uuid; ts uuid; hood uuid; hm uuid; bar uuid; barv uuid; r jsonb; o uuid; n int; tmpl public.waiver_templates;
  parent uuid; kid9 uuid; kid16 uuid; hh uuid; plan uuid; t711 uuid; t1518 uuid; s711 uuid; s1518 uuid;
  w uuid; wb uuid; ann uuid; bo uuid; lb jsonb; tok text; d date;
begin
  g := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Test Gym', owner, 'o@test.local', 'O', 'Wner');
  today := (now() at time zone tz)::date;
  -- plan-based workout visibility has its own test (program_access.sql)
  update public.gym_settings set rules = rules || '{"booking_window_days": 30, "programming_by_plan": false}'::jsonb where gym_id = g;
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);

  -- ===== STORE =====
  insert into public.products (gym_id, name, price_cents, low_stock_at) values (g, 'Tee', 2800, 6) returning id into tee;
  insert into public.product_variants (gym_id, product_id, label, size, stock) values (g, tee, 'M', 'M', 8) returning id into tm;
  insert into public.product_variants (gym_id, product_id, label, size, stock) values (g, tee, 'S', 'S', 1) returning id into ts;
  insert into public.products (gym_id, name, price_cents, preorder) values (g, 'Hoodie', 5500, true) returning id into hood;
  insert into public.product_variants (gym_id, product_id, label, stock) values (g, hood, 'M', 0) returning id into hm;
  insert into public.products (gym_id, name, category, price_cents, tab_ok) values (g, 'Bar', 'snacks', 300, true) returning id into bar;
  insert into public.product_variants (gym_id, product_id, stock) values (g, bar, 10) returning id into barv;

  -- 1. sell a size M tee for cash: stock 8 -> 7, payment recorded
  r := public.store_checkout(g, null, jsonb_build_array(jsonb_build_object('variant', tm, 'qty', 1)), 'cash');
  assert (r ->> 'ok')::boolean and r ->> 'status' = 'paid' and (r ->> 'total_cents')::int = 2800, r::text;
  assert (select stock from public.product_variants where id = tm) = 7, 'stock after sale';
  assert exists (select 1 from public.payments where gym_id = g and amount_cents = 2800 and method = 'cash' and status = 'succeeded'), 'cash payment';
  -- 2. can't sell more than in stock; sold-out message
  r := public.store_checkout(g, null, jsonb_build_array(jsonb_build_object('variant', ts, 'qty', 2)), 'cash');
  assert r ->> 'code' = 'stock' and r ->> 'message' like 'Only 1 left%', r::text;
  -- 3. low-stock alert fires once when crossing the line (owner person gets a notification)
  select count(*) into n from public.notifications where gym_id = g and kind = 'low_stock';
  r := public.store_checkout(g, null, jsonb_build_array(jsonb_build_object('variant', tm, 'qty', 1)), 'cash');   -- 7 -> 6 (= low line)
  assert (select count(*) from public.notifications where gym_id = g and kind = 'low_stock') = n + 1, 'low stock alert';
  r := public.store_checkout(g, null, jsonb_build_array(jsonb_build_object('variant', tm, 'qty', 1)), 'cash');   -- 6 -> 5: no second alert
  assert (select count(*) from public.notifications where gym_id = g and kind = 'low_stock') = n + 1, 'no repeat alert';
  -- 4. pre-orders sell past zero
  r := public.store_checkout(g, null, jsonb_build_array(jsonb_build_object('variant', hm, 'qty', 2)), 'cash');
  assert r ->> 'status' = 'preorder' and (select stock from public.product_variants where id = hm) = -2, r::text;
  -- 5. charging to an account needs a person; cancelling puts stock back
  r := public.store_checkout(g, null, jsonb_build_array(jsonb_build_object('variant', barv, 'qty', 1)), 'account');
  assert r ->> 'code' = 'person', r::text;
  r := public.store_checkout(g, null, jsonb_build_array(jsonb_build_object('variant', tm, 'qty', 1)), 'card_on_file');
  assert r ->> 'code' = 'person', r::text;

  -- ===== YOUTH =====
  select * into tmpl from public.waiver_templates where gym_id = g and is_current;
  insert into public.households (gym_id, name) values (g, 'Rivera') returning id into hh;
  insert into public.people (gym_id, first_name, last_name, status, household_id, household_role, user_id) values (g, 'Pat', 'Rivera', 'active', hh, 'adult', muser) returning id into parent;
  insert into public.people (gym_id, first_name, last_name, status, household_id, household_role, birthday) values (g, 'Mia', 'Rivera', 'active', hh, 'child', today - interval '9 years 2 months') returning id into kid9;
  insert into public.people (gym_id, first_name, last_name, status, household_id, household_role) values (g, 'Leo', 'Rivera', 'active', hh, 'child') returning id into kid16;
  update public.households set payer_person_id = parent where id = hh;
  insert into public.gym_users (gym_id, user_id, role, person_id) values (g, muser, 'member', parent);
  insert into public.waiver_signatures (gym_id, template_id, template_version, person_id, signer_name, signature_png)
    select g, tmpl.id, tmpl.version, x, 'sig', 'data:' from unnest(array[parent, kid9, kid16]) x;
  insert into public.plans (gym_id, name, kind, price_cents, allowed_programs) values (g, 'Youth', 'youth', 15900, array['youth']) returning id into plan;
  insert into public.memberships (gym_id, person_id, plan_id, status) values (g, kid9, plan, 'active'), (g, kid16, plan, 'active');
  d := today + 3;
  insert into public.class_templates (gym_id, program_key, name, weekday, start_time, min_age, max_age, starts_on)
    values (g, 'youth', 'Youth 7–11', extract(isodow from d)::int, '15:45', 7, 11, today) returning id into t711;
  insert into public.class_templates (gym_id, program_key, name, weekday, start_time, min_age, max_age, starts_on)
    values (g, 'youth', 'Youth 15–18', extract(isodow from d)::int, '17:00', 15, 18, today) returning id into t1518;
  perform public.generate_sessions(g);
  select id into s711 from public.class_sessions where template_id = t711 and local_date = d;
  select id into s1518 from public.class_sessions where template_id = t1518 and local_date = d;
  assert (select min_age from public.class_sessions where id = s711) = 7, 'session took the template ages';

  -- 6. the parent books their 9-year-old into 7–11, but not 15–18
  perform set_config('request.jwt.claims', json_build_object('sub', muser, 'role', 'authenticated')::text, true);
  r := public.book_class(s711, kid9, 'app');
  assert r ->> 'status' = 'booked', '9yo into 7-11: ' || r::text;
  r := public.book_class(s1518, kid9, 'app');
  assert r ->> 'code' = 'age' and r ->> 'message' = 'Mia is 9. This class is for ages 15–18.', r::text;
  -- 7. no birthday on file -> asks for it
  r := public.book_class(s1518, kid16, 'app');
  assert r ->> 'code' = 'age_unknown' and r ->> 'fix_href' = '/app/account', r::text;
  -- 8. members can't change workouts or see coach notes; parent can charge to account in the app (tab_ok item only)
  r := public.store_checkout(g, kid9, jsonb_build_array(jsonb_build_object('variant', barv, 'qty', 2)), 'account', 'app');
  assert r ->> 'status' = 'tab', r::text;
  r := public.store_checkout(g, kid9, jsonb_build_array(jsonb_build_object('variant', tm, 'qty', 1)), 'account', 'app');
  assert r ->> 'code' = 'tab', 'tee not allowed on account: ' || r::text;
  r := public.store_checkout(g, kid9, jsonb_build_array(jsonb_build_object('variant', tm, 'qty', 1)), 'cash', 'app');
  assert r ->> 'code' = 'method', r::text;
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  -- staff can override the age rule at the desk
  r := public.book_class(s1518, kid9, 'desk', true);
  assert r ->> 'status' = 'booked', 'staff override: ' || r::text;
  -- template age change flows to future sessions
  update public.class_templates set min_age = 14 where id = t1518;
  assert (select min_age from public.class_sessions where id = s1518) = 14, 'template ages propagate';

  -- 9. monthly tab: the kid's snack goes on the parent's bill
  update public.orders set created_at = created_at - interval '40 days' where gym_id = g and status = 'tab';
  n := public.bill_store_tabs(g);
  assert n = 1 and exists (select 1 from public.payments where gym_id = g and person_id = parent and amount_cents = 600 and status = 'pending'), 'tab billed to payer';
  assert not exists (select 1 from public.orders where gym_id = g and status = 'tab'), 'tab orders billed';

  -- 10. refund puts stock back
  select id into o from public.orders where gym_id = g and status = 'paid' order by created_at limit 1;
  r := public.store_cancel_order(o, true, 'wrong size');
  assert (r ->> 'ok')::boolean and (select status from public.orders where id = o) = 'refunded', r::text;
  assert (select stock from public.product_variants where id = tm) = 6, 'refund restocked';

  -- 11. athlete tests + shareable report
  insert into public.athlete_tests (gym_id, person_id, tested_on, results) values (g, kid9, today - 50, '{"sprint_10yd": 2.4, "vertical_in": 11}'),
    (g, kid9, today - 2, '{"sprint_10yd": 2.2, "vertical_in": 13}');
  tok := public.athlete_report_link(kid9);
  assert length(tok) = 32 and jsonb_array_length(public.athlete_report(tok) -> 'tests') = 2, 'report';
  assert public.athlete_report('nope-not-a-real-token-at-all') is null, 'bad token';

  -- ===== WORKOUTS =====
  insert into public.people (gym_id, first_name, last_name, status) values (g, 'Ann', 'Lee', 'active') returning id into ann;
  insert into public.people (gym_id, first_name, last_name, status) values (g, 'Bo', 'Kim', 'active') returning id into bo;
  insert into public.workouts (gym_id, program_key, day, title, sections, benchmark) values (g, 'crossfit', today - 30, 'Fran',
    '[{"kind":"wod","title":"Fran","score":"time"}]', 'Fran') returning id into wb;
  r := public.log_score(wb, 0, ann, 300, '5:00', 'rx');
  assert (r ->> 'first')::boolean and not (r ->> 'is_pr')::boolean, 'first benchmark = baseline ' || r::text;
  -- 12. coach posts tomorrow's workout; member logs a score and gets a PR
  insert into public.workouts (gym_id, program_key, day, title, sections, benchmark, visible_from) values (g, 'crossfit', today + 1, 'Fran retest',
    '[{"kind":"warmup","title":"Warm-up","score":"none"},{"kind":"wod","title":"Fran","score":"time"},{"kind":"strength","title":"Back squat 5RM","score":"load","lift":"back_squat","reps":5}]',
    'Fran', now() - interval '1 minute') returning id into w;
  insert into public.workout_notes (workout_id, gym_id, notes) values (w, g, 'secret coach note');
  r := public.log_score(w, 1, ann, 280, '4:40', 'rx');
  assert (r ->> 'is_pr')::boolean and r ->> 'previous' = '5:00', 'faster Fran is a PR ' || r::text;
  r := public.log_score(w, 1, bo, 260, '4:20', 'scaled');
  r := public.log_score(w, 0, ann, 1, '1', 'rx');
  assert r ->> 'code' = 'noscore', r::text;
  perform public.log_lift(ann, 'back_squat', 5, 185, today - 10);
  r := public.log_score(w, 2, ann, 195, '195 lb', 'rx');
  assert (r ->> 'is_pr')::boolean and exists (select 1 from public.lift_logs where person_id = ann and lift = 'back_squat' and weight_lb = 195 and is_pr), 'lift PR ' || r::text;
  r := public.log_score(w, 2, ann, 180, '180 lb', 'rx');   -- fixed a typo: below the old best, not a PR; old log replaced
  assert not (r ->> 'is_pr')::boolean and (select count(*) from public.lift_logs where person_id = ann and lift = 'back_squat') = 2, 'relog ' || r::text;
  -- 13. leaderboard: Rx before scaled even when scaled is faster
  lb := public.workout_leaderboard(w, 1);
  assert lb -> 0 ->> 'name' = 'Ann L.' and lb -> 1 ->> 'division' = 'scaled', lb::text;
  r := public.log_lift(ann, 'snatch', 1, 0);
  assert r ->> 'code' = 'weight', r::text;

  -- 14. members don't see a workout before it is released, and never see coach notes
  insert into public.workouts (gym_id, program_key, day, title, sections) values (g, 'crossfit', today + 2, 'Later', '[]');
  perform set_config('request.jwt.claims', json_build_object('sub', muser, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  assert exists (select 1 from public.workouts where id = w), 'released workout visible';
  assert not exists (select 1 from public.workouts where gym_id = g and day = today + 2), 'unreleased hidden';
  assert not exists (select 1 from public.workout_notes where workout_id = w), 'coach notes hidden';
  assert not exists (select 1 from public.stock_moves where gym_id = g), 'stock history hidden from members';
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);

  -- ===== PUBLIC + COMMUNITY =====
  r := public.public_schedule((select slug from public.gyms where id = g), today, 7);
  assert jsonb_array_length(r -> 'sessions') >= 2 and r -> 'sessions' -> 0 ? 'ages', r::text;
  update public.plans set visible_online = true where id = plan;
  r := public.public_offer((select slug from public.gyms where id = g));
  assert jsonb_array_length(r -> 'plans') = 1 and r -> 'plans' -> 0 ->> 'name' = 'Youth', r::text;
  update public.people set birthday = make_date(2000, extract(month from today)::int, extract(day from today)::int), shoutouts_opt_in = true where id = ann;
  update public.people set birthday = make_date(2000, extract(month from today)::int, extract(day from today)::int) where id = bo;   -- not opted in
  r := public.member_shoutouts(g);
  assert jsonb_array_length(r) = 1 and r -> 0 ->> 'text' = 'Happy birthday, Ann L.!', r::text;
end $$;
rollback;
