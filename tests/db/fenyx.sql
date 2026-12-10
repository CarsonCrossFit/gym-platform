-- Workout templates and announcements rules. Runs inside a transaction that is rolled back.
-- Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/fenyx.sql
begin;
set local client_min_messages = warning;
do $$
declare
  g uuid; g2 uuid; owner uuid := gen_random_uuid(); owner2 uuid := gen_random_uuid(); cuser uuid := gen_random_uuid(); muser uuid := gen_random_uuid();
  tz text := 'America/Los_Angeles'; today date; coach uuid; mem uuid; n int; failed boolean;
begin
  g := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Test Gym', owner, 'o@test.local', 'O', 'Wner');
  g2 := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Other Gym', owner2, 'o2@test.local', 'O', 'Two');
  today := (now() at time zone tz)::date;
  insert into public.people (gym_id, first_name, last_name, status, tags) values (g, 'Cody', 'Coach', 'active', array['staff']) returning id into coach;
  insert into public.people (gym_id, first_name, last_name, status) values (g, 'Mel', 'Member', 'active') returning id into mem;
  insert into public.gym_users (gym_id, user_id, role, person_id) values (g, cuser, 'coach', coach), (g, muser, 'member', mem);

  insert into public.announcements (gym_id, title, starts_on, ends_on) values (g, 'Now', today - 1, today + 1);
  insert into public.announcements (gym_id, title, starts_on) values (g, 'Open ended', today - 10);
  insert into public.announcements (gym_id, title, starts_on) values (g, 'Later', today + 3);
  insert into public.announcements (gym_id, title, starts_on, ends_on) values (g, 'Over', today - 10, today - 1);
  insert into public.announcements (gym_id, title, starts_on, is_visible) values (g, 'Hidden', today, false);
  insert into public.announcements (gym_id, title, starts_on, show_app) values (g, 'TV only', today, false);
  insert into public.announcements (gym_id, title, starts_on) values (g2, 'Other gym', today);
  insert into public.workout_templates (gym_id, kind, name, data) values (g, 'section', 'Barbell warm-up', '{"sections":[{"kind":"warmup","title":"","body":"PVC","score":"none"}]}');
  insert into public.workout_templates (gym_id, kind, name, data) values (g2, 'workout', 'Other', '{"sections":[]}');
  set local role authenticated;

  -- 1. a member sees only today's visible app announcements for their own gym
  perform set_config('request.jwt.claims', json_build_object('sub', muser, 'role', 'authenticated')::text, true);
  select count(*) into n from public.announcements;
  assert n = 2, 'member should see Now + Open ended, saw ' || n || ': ' || (select string_agg(title, ', ') from public.announcements);
  -- 2. members can't post, and can't see or touch templates
  failed := false;
  begin insert into public.announcements (gym_id, title, starts_on) values (g, 'Spam', today); exception when others then failed := true; end;
  assert failed, 'member could post an announcement';
  select count(*) into n from public.workout_templates;
  assert n = 0, 'member can see templates';

  -- 3. a coach sees every announcement of their gym (to manage them), none from another gym, and can post one
  perform set_config('request.jwt.claims', json_build_object('sub', cuser, 'role', 'authenticated')::text, true);
  select count(*) into n from public.announcements;
  assert n = 6, 'coach should see all 6 of their gym, saw ' || n;
  insert into public.announcements (gym_id, title, starts_on, created_by) values (g, 'Coach note', today, cuser);
  -- 4. coach templates: sees own gym's only, can save, names unique per kind
  select count(*) into n from public.workout_templates;
  assert n = 1, 'coach should see 1 template, saw ' || n;
  insert into public.workout_templates (gym_id, kind, name, data) values (g, 'workout', 'Barbell warm-up', '{"sections":[]}');
  failed := false;
  begin insert into public.workout_templates (gym_id, kind, name, data) values (g, 'section', 'Barbell warm-up', '{}'); exception when unique_violation then failed := true; end;
  assert failed, 'duplicate part template name allowed';
  failed := false;
  begin insert into public.workout_templates (gym_id, kind, name, data) values (g2, 'section', 'Sneaky', '{}'); exception when others then failed := true; end;
  assert failed, 'coach wrote a template into another gym';
  -- 5. dates must make sense
  failed := false;
  begin insert into public.announcements (gym_id, title, starts_on, ends_on) values (g, 'Backwards', today, today - 1); exception when check_violation then failed := true; end;
  assert failed, 'last day before first day allowed';
  reset role;
  raise notice 'fenyx rules: 5 scenarios passed';
end $$;
rollback;
