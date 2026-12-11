-- Community rules: fist bumps, comments, challenges, how-are-you-feeling, imported history.
-- Runs inside a transaction that is rolled back.  Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/community.sql
begin;
set local client_min_messages = warning;
do $$
declare
  g uuid; g2 uuid; owner uuid := gen_random_uuid(); owner2 uuid := gen_random_uuid(); cuser uuid := gen_random_uuid();
  m1user uuid := gen_random_uuid(); m2user uuid := gen_random_uuid(); xuser uuid := gen_random_uuid();
  tz text := 'America/Los_Angeles'; today date; coach uuid; m1 uuid; m2 uuid; x uuid; adm uuid;
  w uuid; wdraft uuid; wx uuid; s2 uuid; sdraft uuid; sx uuid; cm uuid; ch uuid; chold uuid; chall uuid; n int; failed boolean; j jsonb; e jsonb;
begin
  g := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Test Gym', owner, 'o@test.local', 'O', 'Wner');
  g2 := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Other Gym', owner2, 'o2@test.local', 'O', 'Two');
  -- these members have no memberships; plan-based workout visibility has its own test (program_access.sql)
  update public.gym_settings set rules = rules || '{"programming_by_plan": false}'::jsonb where gym_id in (g, g2);
  today := (now() at time zone tz)::date;
  select person_id into adm from public.gym_users where gym_id = g and user_id = owner;
  insert into public.people (gym_id, first_name, last_name, status, tags) values (g, 'Cody', 'Coach', 'active', array['staff']) returning id into coach;
  insert into public.people (gym_id, first_name, last_name, status) values (g, 'Mia', 'One', 'active') returning id into m1;
  insert into public.people (gym_id, first_name, last_name, status) values (g, 'Max', 'Two', 'active') returning id into m2;
  insert into public.people (gym_id, first_name, last_name, status) values (g2, 'Xena', 'Other', 'active') returning id into x;
  insert into public.gym_users (gym_id, user_id, role, person_id) values (g, cuser, 'coach', coach), (g, m1user, 'member', m1), (g, m2user, 'member', m2), (g2, xuser, 'member', x);

  insert into public.workouts (gym_id, program_key, day, sections, visible_from) values (g, 'crossfit', today, '[{"kind":"wod","body":"Fran","score":"time"}]', now() - interval '1 hour') returning id into w;
  insert into public.workouts (gym_id, program_key, day, sections, is_published) values (g, 'crossfit', today + 1, '[{"kind":"wod","body":"Secret","score":"time"}]', false) returning id into wdraft;
  insert into public.workouts (gym_id, program_key, day, sections, visible_from) values (g2, 'crossfit', today, '[{"kind":"wod","body":"Other","score":"time"}]', now() - interval '1 hour') returning id into wx;
  insert into public.workout_scores (gym_id, workout_id, section, person_id, score_type, value, display, division) values (g, w, 0, m2, 'time', 240, '4:00', 'rx') returning id into s2;
  insert into public.workout_scores (gym_id, workout_id, section, person_id, score_type, value, display, division) values (g, wdraft, 0, m2, 'time', 250, '4:10', 'rx') returning id into sdraft;
  insert into public.workout_scores (gym_id, workout_id, section, person_id, score_type, value, display, division) values (g2, wx, 0, x, 'time', 200, '3:20', 'rx') returning id into sx;

  insert into public.challenges (gym_id, name, starts_on, ends_on, pts_checkin, pts_score, pts_pr) values (g, 'December', today - 5, today + 20, 1, 2, 5) returning id into ch;
  insert into public.challenges (gym_id, name, starts_on, ends_on) values (g, 'Old', today - 40, today - 10) returning id into chold;
  insert into public.challenges (gym_id, name, starts_on, ends_on, everyone) values (g, 'Everyone', today - 5, today + 5, true) returning id into chall;
  insert into public.check_ins (gym_id, person_id, checked_in_at, method) values (g, m1, now() - interval '1 day', 'coach'), (g, m1, now() - interval '2 days', 'coach'), (g, m1, now() - interval '60 days', 'coach');
  insert into public.workout_scores (gym_id, workout_id, section, person_id, score_type, value, display, division, is_pr) values (g, w, 0, m1, 'time', 230, '3:50', 'rx', true);
  insert into public.lift_logs (gym_id, person_id, lift, reps, weight_lb, on_date, is_pr) values (g, m1, 'deadlift', 1, 300, today - 1, true);
  insert into public.lift_logs (gym_id, person_id, lift, reps, weight_lb, on_date, is_pr, source) values (g, m1, 'deadlift', 1, 280, today - 2, true, 'import');

  set local role authenticated;

  -- 1. a member bumps and comments on another member's score in their gym; never as someone else, never on a hidden workout or another gym
  perform set_config('request.jwt.claims', json_build_object('sub', m1user, 'role', 'authenticated')::text, true);
  assert public.score_gym(s2) = g, 'score_gym should find the gym for a visible score';
  assert public.score_gym(sx) is null and public.score_gym(sdraft) is null, 'score_gym leaks another gym or a draft workout';
  insert into public.score_bumps (score_id, person_id, gym_id) values (s2, m1, g);
  insert into public.score_comments (gym_id, score_id, person_id, body) values (g, s2, m1, 'Nice work') returning id into cm;
  failed := false;
  begin insert into public.score_bumps (score_id, person_id, gym_id) values (s2, m2, g); exception when others then failed := true; end;
  assert failed, 'member bumped as someone else';
  failed := false;
  begin insert into public.score_bumps (score_id, person_id, gym_id) values (sdraft, m1, g); exception when others then failed := true; end;
  assert failed, 'member bumped a score on an unpublished workout';
  failed := false;
  begin insert into public.score_bumps (score_id, person_id, gym_id) values (sx, m1, g2); exception when others then failed := true; end;
  assert failed, 'member bumped a score in another gym';
  failed := false;
  begin insert into public.score_comments (gym_id, score_id, person_id, body) values (g, s2, m1, '   '); exception when others then failed := true; end;
  assert failed, 'blank comment allowed';
  failed := false;
  begin insert into public.score_comments (gym_id, score_id, person_id, body) values (g, s2, m1, repeat('a', 281)); exception when others then failed := true; end;
  assert failed, 'comment over 280 characters allowed';
  j := public.workout_leaderboard(w, 0);
  select e2 into e from jsonb_array_elements(j) e2 where e2->>'person_id' = m2::text;
  assert (e->>'bumps')::int = 1 and (e->>'bumped')::boolean and jsonb_array_length(e->'comments') = 1, 'leaderboard should show 1 bump (mine) and 1 comment: ' || e::text;

  -- 2. the other member can't delete my comment or my bump, and another gym sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', m2user, 'role', 'authenticated')::text, true);
  delete from public.score_comments where id = cm;
  get diagnostics n = row_count;
  assert n = 0, 'member deleted someone else''s comment';
  delete from public.score_bumps where score_id = s2 and person_id = m1;
  get diagnostics n = row_count;
  assert n = 0, 'member removed someone else''s bump';
  perform set_config('request.jwt.claims', json_build_object('sub', xuser, 'role', 'authenticated')::text, true);
  select count(*) into n from public.score_bumps;
  assert n = 0, 'other gym can read bumps';
  select count(*) into n from public.score_comments;
  assert n = 0, 'other gym can read comments';

  -- 3. a coach hides a comment: members stop seeing it, staff still do
  perform set_config('request.jwt.claims', json_build_object('sub', cuser, 'role', 'authenticated')::text, true);
  update public.score_comments set hidden_at = now() where id = cm;
  get diagnostics n = row_count;
  assert n = 1, 'coach could not hide a comment';
  perform set_config('request.jwt.claims', json_build_object('sub', m2user, 'role', 'authenticated')::text, true);
  select count(*) into n from public.score_comments;
  assert n = 0, 'hidden comment still visible to members';
  j := public.workout_leaderboard(w, 0);
  select e2 into e from jsonb_array_elements(j) e2 where e2->>'person_id' = m2::text;
  assert jsonb_array_length(e->'comments') = 0, 'hidden comment still on the leaderboard';

  -- 4. challenges: join self only, only while open; staff-only bonus; standings count classes, scores, PRs (not imported PRs) and bonus
  perform set_config('request.jwt.claims', json_build_object('sub', m1user, 'role', 'authenticated')::text, true);
  insert into public.challenge_members (challenge_id, person_id, gym_id) values (ch, m1, g);
  failed := false;
  begin insert into public.challenge_members (challenge_id, person_id, gym_id) values (ch, m2, g); exception when others then failed := true; end;
  assert failed, 'member joined someone else to a challenge';
  failed := false;
  begin insert into public.challenge_members (challenge_id, person_id, gym_id) values (chold, m1, g); exception when others then failed := true; end;
  assert failed, 'member joined a challenge that has ended';
  failed := false;
  begin insert into public.challenge_bonus (challenge_id, person_id, gym_id, points) values (ch, m1, g, 50); exception when others then failed := true; end;
  assert failed, 'member gave themselves bonus points';
  failed := false;
  begin insert into public.challenges (gym_id, name, starts_on, ends_on) values (g, 'Mine', today, today); exception when others then failed := true; end;
  assert failed, 'member created a challenge';
  perform set_config('request.jwt.claims', json_build_object('sub', cuser, 'role', 'authenticated')::text, true);
  insert into public.challenge_bonus (challenge_id, person_id, gym_id, points, reason) values (ch, m1, g, 3, 'Brought a friend');
  perform set_config('request.jwt.claims', json_build_object('sub', m1user, 'role', 'authenticated')::text, true);
  j := public.challenge_standings(ch);
  assert jsonb_array_length(j) = 1, 'only the member who joined should be listed: ' || j::text;
  e := j -> 0;
  -- 2 classes in range (the 60-day-old one is outside), 1 score, 2 PRs (score + logged deadlift; imported one ignored), +3 bonus
  assert (e->>'checkins')::int = 2 and (e->>'scores')::int = 1 and (e->>'prs')::int = 2 and (e->>'bonus')::int = 3, 'standings parts wrong: ' || e::text;
  assert (e->>'points')::int = 2 * 1 + 1 * 2 + 2 * 5 + 3 and (e->>'me')::boolean, 'points wrong: ' || e::text;
  j := public.challenge_standings(chall);
  assert jsonb_array_length(j) = 4, 'everyone challenge should list the 4 active people of this gym (owner, coach, 2 members), got ' || jsonb_array_length(j);
  perform set_config('request.jwt.claims', json_build_object('sub', xuser, 'role', 'authenticated')::text, true);
  failed := false;
  begin j := public.challenge_standings(ch); exception when others then failed := true; end;
  assert failed, 'another gym read the standings';

  -- 5. how are you feeling: own only; coaches read it; other members don't
  perform set_config('request.jwt.claims', json_build_object('sub', m1user, 'role', 'authenticated')::text, true);
  insert into public.wellness_checkins (gym_id, person_id, on_date, energy, sleep, soreness, note) values (g, m1, today, 2, 3, 5, 'Sore legs');
  failed := false;
  begin insert into public.wellness_checkins (gym_id, person_id, on_date, energy, sleep, soreness) values (g, m2, today, 5, 5, 1); exception when others then failed := true; end;
  assert failed, 'member logged a check-in for someone else';
  failed := false;
  begin insert into public.wellness_checkins (gym_id, person_id, on_date, energy, sleep, soreness) values (g, m1, today + 1, 6, 3, 3); exception when others then failed := true; end;
  assert failed, 'energy 6 allowed';
  perform set_config('request.jwt.claims', json_build_object('sub', m2user, 'role', 'authenticated')::text, true);
  select count(*) into n from public.wellness_checkins;
  assert n = 0, 'another member can read my check-in';
  perform set_config('request.jwt.claims', json_build_object('sub', cuser, 'role', 'authenticated')::text, true);
  select count(*) into n from public.wellness_checkins where person_id = m1;
  assert n = 1, 'coach can''t read the check-in';

  -- 6. imported history: admins only, only for their own gym's people, only marked as imported; members read their own
  failed := false;
  begin insert into public.lift_logs (gym_id, person_id, lift, reps, weight_lb, on_date, source) values (g, m1, 'snatch', 1, 100, today - 300, 'import'); exception when others then failed := true; end;
  assert failed, 'coach imported a lift';
  failed := false;
  begin insert into public.imported_results (gym_id, person_id, on_date, name, display) values (g, m1, today - 300, 'Cindy', '20+1'); exception when others then failed := true; end;
  assert failed, 'coach imported a result';
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  insert into public.lift_logs (gym_id, person_id, lift, reps, weight_lb, on_date, source) values (g, m1, 'snatch', 1, 100, today - 300, 'import');
  insert into public.imported_results (gym_id, person_id, on_date, name, display, division) values (g, m1, today - 300, 'Cindy', '20+1', 'rx');
  failed := false;
  begin insert into public.lift_logs (gym_id, person_id, lift, reps, weight_lb, on_date) values (g, m1, 'snatch', 1, 300, today); exception when others then failed := true; end;
  assert failed, 'admin added a non-imported lift straight to the table (must go through log_lift)';
  failed := false;
  begin insert into public.lift_logs (gym_id, person_id, lift, reps, weight_lb, on_date, source) values (g, x, 'snatch', 1, 100, today, 'import'); exception when others then failed := true; end;
  assert failed, 'admin imported a lift for another gym''s person';
  failed := false;
  begin insert into public.imported_results (gym_id, person_id, on_date, name, display) values (g, x, today, 'Grace', '3:00'); exception when others then failed := true; end;
  assert failed, 'admin imported a result for another gym''s person';
  failed := false;
  begin insert into public.imported_results (gym_id, person_id, on_date, name, display) values (g, m1, today - 300, 'Cindy', '21'); exception when unique_violation then failed := true; end;
  assert failed, 'same person, day and workout imported twice';
  perform set_config('request.jwt.claims', json_build_object('sub', m1user, 'role', 'authenticated')::text, true);
  select count(*) into n from public.imported_results;
  assert n = 1, 'member should see their own imported result';
  failed := false;
  begin insert into public.imported_results (gym_id, person_id, on_date, name, display) values (g, m1, today, 'Fake', '1:00'); exception when others then failed := true; end;
  assert failed, 'member added their own imported result';
  perform set_config('request.jwt.claims', json_build_object('sub', m2user, 'role', 'authenticated')::text, true);
  select count(*) into n from public.imported_results;
  assert n = 0, 'another member can read my imported results';
  reset role;
  raise notice 'community rules: 6 scenarios passed';
end $$;
rollback;
