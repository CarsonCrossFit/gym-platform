-- 0022: members only see the programming their membership covers.
-- A bootcamp-only member no longer sees CrossFit workouts (screens, leaderboards, score logging), the same rule booking already uses.
-- Gym switch: rules.programming_by_plan (default on). Staff always see everything (their own policy).

-- Programs the signed-in person (and the kids they look after) can see: from active / past-due / frozen memberships.
create or replace function app.can_see_program(p_gym uuid, p_program text) returns boolean
language sql stable security definer set search_path = public as $$
  select app.uid() is null   -- server jobs
      or coalesce((select (rules ->> 'programming_by_plan')::boolean from public.gym_settings where gym_id = p_gym), true) = false
      or app.is_staff(p_gym)
      or exists (
        select 1 from public.memberships ms join public.plans pl on pl.id = ms.plan_id
        where ms.gym_id = p_gym and ms.person_id in (select app.my_person_ids())
          and ms.status in ('active', 'past_due', 'frozen') and pl.kind <> 'addon'
          and app.plan_allows(pl.allowed_programs, p_program))
$$;

-- Posted + released + covered by your plan. Used by the member read policy, log_score, the leaderboard and fist bumps.
create or replace function app.workout_visible(w public.workouts) returns boolean
language sql stable security definer set search_path = public as $$
  select w.is_published and now() >= coalesce(w.visible_from,
    ((w.day - 1)::timestamp + make_interval(hours => app.rule_num(w.gym_id, 'workout_release_hour', 18)::int)) at time zone app.gym_tz(w.gym_id))
    and app.can_see_program(w.gym_id, w.program_key)
$$;

grant execute on function app.can_see_program(uuid, text) to authenticated, service_role;
