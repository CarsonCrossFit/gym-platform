-- 0030 Flexible workout levels: each gym picks how many levels it has (1 to 6) and what they're called.
-- Settings keep the list in gym_settings.rules->'levels' = [{key, name, retired?}], top first.
-- Gyms that never edited it keep the three defaults (rx / scaled / foundations).
-- Safe to run more than once.

-- Keys members can pick today, top first.
create or replace function app.level_keys(gym uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select array_agg(l->>'key' order by n)
       from public.gym_settings s, jsonb_array_elements(case when jsonb_typeof(s.rules->'levels') = 'array' then s.rules->'levels' else '[]'::jsonb end) with ordinality as t(l, n)
      where s.gym_id = gym and coalesce((l->>'retired')::boolean, false) = false and (l->>'key') ~ '^[a-z0-9_]{1,24}$'),
    array['rx','scaled','foundations'])
$$;

-- Where a level sorts on leaderboards: its place in the gym's list (retired ones included), unknown last.
create or replace function app.level_rank(gym uuid, division text) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select (n - 1)::int
       from public.gym_settings s, jsonb_array_elements(case when jsonb_typeof(s.rules->'levels') = 'array' then s.rules->'levels' else '[]'::jsonb end) with ordinality as t(l, n)
      where s.gym_id = gym and l->>'key' = division limit 1),
    case when not exists (select 1 from public.gym_settings s where s.gym_id = gym and jsonb_typeof(s.rules->'levels') = 'array')
         then case division when 'rx' then 0 when 'scaled' then 1 when 'foundations' then 2 end end,
    99)
$$;

-- Level keys are any short slug now, not just the three defaults.
alter table public.workout_scores drop constraint if exists workout_scores_division_check;
alter table public.workout_scores drop constraint if exists workout_scores_division_key_chk;
alter table public.workout_scores add constraint workout_scores_division_key_chk check (division ~ '^[a-z0-9_]{1,24}$');
alter table public.imported_results drop constraint if exists imported_results_division_check;
alter table public.imported_results drop constraint if exists imported_results_division_key_chk;
alter table public.imported_results add constraint imported_results_division_key_chk check (division is null or division ~ '^[a-z0-9_]{1,24}$');

-- How many scores and workouts use each level (so Settings can keep a removed level that's in use as "retired").
create or replace function public.level_usage(p_gym uuid)
returns table(level text, scores bigint, workouts bigint)
language sql stable security definer set search_path = public as $$
  with s as (
    select division as level, count(*) as n from public.workout_scores where gym_id = p_gym group by division
    union all
    select division, count(*) from public.imported_results where gym_id = p_gym and division is not null group by division
  ), w as (
    select l.k as level, count(distinct wk.id) as n
      from public.workouts wk, jsonb_array_elements(case when jsonb_typeof(wk.sections) = 'array' then wk.sections else '[]'::jsonb end) e,
           jsonb_each_text(case when jsonb_typeof(e->'levels') = 'object' then e->'levels' else '{}'::jsonb end) as l(k, v)
     where wk.gym_id = p_gym and coalesce(trim(l.v), '') <> ''
     group by l.k
  ), keys as (select level from s union select level from w)
  select k.level, coalesce((select sum(n) from s where s.level = k.level), 0)::bigint, coalesce((select n from w where w.level = k.level), 0)::bigint
    from keys k
   where app.is_admin(p_gym)
$$;
revoke all on function public.level_usage(uuid) from public, anon;
grant execute on function public.level_usage(uuid) to authenticated, service_role;

-- Scores: any level the gym offers; anything else becomes the gym's top level.
create or replace function public.log_score(p_workout uuid, p_section int, p_person uuid, p_value numeric, p_display text,
                                            p_division text default 'rx', p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w public.workouts; p public.people; sec jsonb; st text; v_lift text; v_reps int; prev numeric; prev_disp text; better boolean;
        sid uuid; first boolean := false; pr boolean := false; today date;
begin
  select * into w from public.workouts where id = p_workout;
  if w.id is null then return app.blocked('missing', 'That workout is gone.', null, null); end if;
  select * into p from public.people where id = p_person and gym_id = w.gym_id;
  if p.id is null or not app.can_act_for(w.gym_id, p_person) then raise exception 'Not allowed'; end if;
  if not app.is_staff(w.gym_id) and not app.workout_visible(w) then return app.blocked('hidden', 'This workout isn''t posted yet.', null, null); end if;
  today := (now() at time zone app.gym_tz(w.gym_id))::date;
  if w.day > today + 1 then return app.blocked('future', 'You can log this on the day.', null, null); end if;
  sec := w.sections -> p_section;
  st := sec ->> 'score';
  if sec is null or coalesce(st, 'none') not in ('time','rounds_reps','load','reps') then return app.blocked('noscore', 'That part isn''t scored.', null, null); end if;
  if p_value is null or p_value < 0 then return app.blocked('value', 'Enter your score.', null, null); end if;
  if p_division is null or not (p_division = any (app.level_keys(w.gym_id))) then p_division := (app.level_keys(w.gym_id))[1]; end if;
  v_lift := nullif(sec ->> 'lift', '');
  v_reps := coalesce(nullif(sec ->> 'reps', '')::int, 1);

  if v_lift is not null and st = 'load' then
    select ll.weight_lb into prev from public.lift_logs ll
      where ll.person_id = p_person and ll.lift = v_lift and ll.reps = v_reps
        and ll.score_id is distinct from coalesce((select id from public.workout_scores where workout_id = w.id and section = p_section and person_id = p_person), '00000000-0000-0000-0000-000000000000'::uuid)
      order by ll.weight_lb desc limit 1;
    prev_disp := case when prev is not null then trim(to_char(prev, 'FM9990.##')) || ' lb' end;
  elsif w.benchmark is not null then
    select ws.value, ws.display into prev, prev_disp from public.workout_scores ws join public.workouts w2 on w2.id = ws.workout_id
      where ws.person_id = p_person and w2.gym_id = w.gym_id and lower(w2.benchmark) = lower(w.benchmark) and w2.id <> w.id
        and ws.score_type = st and ws.division = p_division
      order by case when st = 'time' then ws.value end asc nulls last, case when st <> 'time' then ws.value end desc nulls last limit 1;
  end if;
  if v_lift is not null or w.benchmark is not null then
    first := prev is null;
    better := prev is not null and case when st = 'time' then p_value < prev else p_value > prev end;
    pr := coalesce(better, false);
  end if;

  insert into public.workout_scores (gym_id, workout_id, section, person_id, score_type, value, display, division, note, is_pr, prev_display)
  values (w.gym_id, w.id, p_section, p_person, st, p_value, p_display, p_division, nullif(trim(coalesce(p_note, '')), ''), pr, prev_disp)
  on conflict (workout_id, section, person_id) do update set value = excluded.value, display = excluded.display, division = excluded.division,
    note = excluded.note, is_pr = excluded.is_pr, prev_display = excluded.prev_display, updated_at = now()
  returning id into sid;

  if v_lift is not null and st = 'load' then
    delete from public.lift_logs where score_id = sid;
    insert into public.lift_logs (gym_id, person_id, lift, reps, weight_lb, on_date, is_pr, score_id, note)
    values (w.gym_id, p_person, v_lift, v_reps, p_value, least(w.day, today), pr, sid, 'From ' || coalesce(w.title, 'the workout'));
  end if;
  return jsonb_build_object('ok', true, 'id', sid, 'is_pr', pr, 'first', first, 'previous', prev_disp);
end $$;

-- Leaderboards group by level in the gym's own order.
create or replace function public.workout_leaderboard(p_workout uuid, p_section int, p_session uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare w public.workouts; st text; out jsonb; staff boolean;
begin
  select * into w from public.workouts where id = p_workout;
  if w.id is null or not app.in_gym(w.gym_id) then raise exception 'Not allowed'; end if;
  staff := app.is_staff(w.gym_id);
  if not staff and not app.workout_visible(w) then return '[]'::jsonb; end if;
  st := w.sections -> p_section ->> 'score';
  select coalesce(jsonb_agg(x.r order by x.div_rank, x.sort_val), '[]'::jsonb) into out from (
    select jsonb_build_object('id', ws.id, 'person_id', ws.person_id, 'name', coalesce(nullif(trim(p.preferred_name), ''), p.first_name) || coalesce(' ' || nullif(left(trim(p.last_name), 1), '') || '.', ''),
             'photo', case when p.roster_photo then p.photo_url end, 'display', ws.display, 'division', ws.division, 'is_pr', ws.is_pr,
             'note', ws.note, 'me', ws.person_id in (select app.my_person_ids()),
             'bumps', (select count(*) from public.score_bumps b where b.score_id = ws.id),
             'bumped', exists (select 1 from public.score_bumps b where b.score_id = ws.id and b.person_id in (select app.my_person_ids())),
             'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'parent_id', c.parent_id,
                                   'name', coalesce(nullif(trim(cp.preferred_name), ''), cp.first_name) || coalesce(' ' || nullif(left(trim(cp.last_name), 1), '') || '.', ''),
                                   'body', c.body, 'mine', c.person_id in (select app.my_person_ids()),
                                   'likes', (select count(*) from public.comment_likes l where l.comment_id = c.id),
                                   'liked', exists (select 1 from public.comment_likes l where l.comment_id = c.id and l.person_id in (select app.my_person_ids())))
                                   order by c.created_at)
                                   from public.score_comments c join public.people cp on cp.id = c.person_id
                                   where c.score_id = ws.id and c.hidden_at is null), '[]'::jsonb)) as r,
           app.level_rank(w.gym_id, ws.division) as div_rank,
           case when st = 'time' then ws.value else -ws.value end as sort_val
    from public.workout_scores ws join public.people p on p.id = ws.person_id
    where ws.workout_id = w.id and ws.section = p_section and p.archived_at is null
      and (p_session is null or ws.person_id in (select b.person_id from public.bookings b where b.session_id = p_session and b.status in ('booked','attended')))
  ) x;
  return out;
end $$;

notify pgrst, 'reload schema';
