-- Membership types: members only see workouts (and leaderboards / score logging) for programs their plan covers.
-- Runs inside a transaction that is rolled back. Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/program_access.sql
begin;
set local client_min_messages = warning;
do $$
declare
  g uuid; owner uuid := gen_random_uuid(); u_boot uuid := gen_random_uuid(); u_all uuid := gen_random_uuid(); u_none uuid := gen_random_uuid();
  u_parent uuid := gen_random_uuid(); u_coach uuid := gen_random_uuid();
  p_boot uuid; p_all uuid; p_none uuid; p_parent uuid; p_kid uuid; p_coach uuid; hh uuid;
  pl_boot uuid; pl_all uuid; pl_youth uuid; wcf uuid; wbc uuid; wy uuid; today date; r jsonb; n int;
begin
  g := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Test Gym', owner, 'o@test.local', 'O', 'Wner');
  today := (now() at time zone 'America/Los_Angeles')::date;
  insert into public.plans (gym_id, name, price_cents, interval, kind, allowed_programs) values (g, 'Bootcamp', 9900, 'month', 'recurring', array['bootcamp']) returning id into pl_boot;
  insert into public.plans (gym_id, name, price_cents, interval, kind, allowed_programs) values (g, 'Everything', 17900, 'month', 'recurring', '{}') returning id into pl_all;
  insert into public.plans (gym_id, name, price_cents, interval, kind, allowed_programs) values (g, 'Youth', 15900, 'month', 'youth', array['youth']) returning id into pl_youth;
  insert into public.people (gym_id, first_name, last_name, status, user_id) values (g, 'Bea', 'Boot', 'active', u_boot) returning id into p_boot;
  insert into public.people (gym_id, first_name, last_name, status, user_id) values (g, 'Al', 'All', 'active', u_all) returning id into p_all;
  insert into public.people (gym_id, first_name, last_name, status, user_id) values (g, 'No', 'Plan', 'lead', u_none) returning id into p_none;
  insert into public.households (gym_id, name) values (g, 'Fam') returning id into hh;
  insert into public.people (gym_id, first_name, last_name, status, user_id, household_id, household_role) values (g, 'Pat', 'Parent', 'lead', u_parent, hh, 'adult') returning id into p_parent;
  insert into public.people (gym_id, first_name, last_name, status, household_id, household_role) values (g, 'Kid', 'Parent', 'active', hh, 'child') returning id into p_kid;
  insert into public.people (gym_id, first_name, last_name, status, user_id) values (g, 'Cody', 'Coach', 'active', u_coach) returning id into p_coach;
  insert into public.gym_users (gym_id, user_id, role, person_id) values (g, u_boot, 'member', p_boot), (g, u_all, 'member', p_all), (g, u_none, 'member', p_none), (g, u_parent, 'member', p_parent), (g, u_coach, 'coach', p_coach);
  insert into public.memberships (gym_id, person_id, plan_id, status, billing, price_cents, start_date) values
    (g, p_boot, pl_boot, 'active', 'cash', 9900, today - 10), (g, p_all, pl_all, 'active', 'cash', 17900, today - 10), (g, p_kid, pl_youth, 'active', 'cash', 15900, today - 10);
  insert into public.workouts (gym_id, program_key, day, sections, visible_from) values (g, 'crossfit', today, '[{"kind":"wod","body":"Fran","score":"time"}]', now() - interval '1 hour') returning id into wcf;
  insert into public.workouts (gym_id, program_key, day, sections, visible_from) values (g, 'bootcamp', today, '[{"kind":"wod","body":"Sleds","score":"reps"}]', now() - interval '1 hour') returning id into wbc;
  insert into public.workouts (gym_id, program_key, day, sections, visible_from) values (g, 'youth', today, '[{"kind":"wod","body":"Sprints","score":"time"}]', now() - interval '1 hour') returning id into wy;

  perform set_config('role', 'authenticated', true);
  -- Bootcamp-only member: bootcamp yes, crossfit no (table, leaderboard, logging)
  perform set_config('request.jwt.claims', json_build_object('sub', u_boot, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.workouts where gym_id = g) = 1 and exists (select 1 from public.workouts where id = wbc), 'bootcamp member sees only bootcamp';
  assert public.workout_leaderboard(wcf, 0) = '[]'::jsonb, 'crossfit leaderboard hidden from bootcamp member';
  r := public.log_score(wcf, 0, p_boot, 100, '1:40');
  assert r ->> 'code' = 'hidden', 'bootcamp member logged a crossfit score: ' || r::text;
  -- "every program" plan (nothing ticked): crossfit + bootcamp, not youth? (youth isn't recovery/pt, so yes)
  perform set_config('request.jwt.claims', json_build_object('sub', u_all, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.workouts where gym_id = g) = 3, 'all-programs member sees all';
  -- no membership: nothing
  perform set_config('request.jwt.claims', json_build_object('sub', u_none, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.workouts where gym_id = g) = 0, 'member without a plan sees workouts';
  -- parent with no plan of their own sees their kid's youth programming
  perform set_config('request.jwt.claims', json_build_object('sub', u_parent, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.workouts where gym_id = g) = 1 and exists (select 1 from public.workouts where id = wy), 'parent should see the kid''s program only';
  -- staff see everything
  perform set_config('request.jwt.claims', json_build_object('sub', u_coach, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.workouts where gym_id = g) = 3, 'coach sees all';
  -- frozen still sees; cancelled doesn't
  perform set_config('role', 'postgres', true);
  update public.memberships set status = 'frozen' where person_id = p_boot;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_boot, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.workouts where gym_id = g) = 1, 'frozen member keeps their programming';
  perform set_config('role', 'postgres', true);
  update public.memberships set status = 'cancelled' where person_id = p_boot;
  perform set_config('role', 'authenticated', true);
  assert (select count(*) from public.workouts where gym_id = g) = 0, 'cancelled member still sees programming';
  -- gym switch off: everyone in the gym sees released workouts again
  perform set_config('role', 'postgres', true);
  update public.gym_settings set rules = rules || '{"programming_by_plan": false}'::jsonb where gym_id = g;
  perform set_config('role', 'authenticated', true);
  assert (select count(*) from public.workouts where gym_id = g) = 3, 'switch off should show all';
  raise warning 'ALL PROGRAM ACCESS TESTS PASSED';
end $$;
rollback;
