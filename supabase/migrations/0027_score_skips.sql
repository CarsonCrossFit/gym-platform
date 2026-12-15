-- 0027: coach kiosk "Do not score". A coach marks an athlete as having no score for one part of a workout
-- (no score, or left early) so the score walk skips them. Never shows on leaderboards. Re-runnable, adds only.
create table if not exists public.workout_score_skips (
  workout_id uuid not null references public.workouts(id) on delete cascade,
  section    int not null default 0,
  person_id  uuid not null references public.people(id) on delete cascade,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  reason     text not null default 'no_score' check (reason in ('no_score','left_early')),
  created_by uuid,
  created_at timestamptz not null default now(),
  primary key (workout_id, section, person_id)
);
alter table public.workout_score_skips enable row level security;
drop policy if exists wskips_staff on public.workout_score_skips;
create policy wskips_staff on public.workout_score_skips for all using (app.is_staff(gym_id))
  with check (app.is_staff(gym_id)
    and exists (select 1 from public.workouts w where w.id = workout_id and w.gym_id = workout_score_skips.gym_id)
    and exists (select 1 from public.people p where p.id = person_id and p.gym_id = workout_score_skips.gym_id));
grant select, insert, update, delete on public.workout_score_skips to authenticated;
grant all on public.workout_score_skips to service_role;

-- a real score (from the kiosk or the athlete's own phone) replaces the mark
create or replace function app.clear_score_skip() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.workout_score_skips where workout_id = new.workout_id and section = new.section and person_id = new.person_id;
  return new;
end $$;
drop trigger if exists clear_score_skip on public.workout_scores;
create trigger clear_score_skip after insert or update on public.workout_scores
  for each row execute function app.clear_score_skip();

notify pgrst, 'reload schema';
