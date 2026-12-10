-- =====================================================================
-- Community and history (ideas taken from Fenyx Core).
--   score_bumps / score_comments  fist bumps and short comments on leaderboard scores
--   challenges (+ members, bonus)  gym challenges with points for check-ins, scores and PRs
--   wellness_checkins              "how are you feeling today" (energy, sleep, soreness)
--   imported_results               results history copied from another app (e.g. Fenyx)
--   lift_logs.source               'import' for PRs copied from another app
--   workout_leaderboard            now returns score id, fist bumps and comments
-- Re-runnable.
-- =====================================================================

-- ---------- fist bumps and comments ----------
create table if not exists public.score_bumps (
  score_id   uuid not null references public.workout_scores(id) on delete cascade,
  person_id  uuid not null references public.people(id) on delete cascade,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (score_id, person_id)
);
create table if not exists public.score_comments (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  score_id   uuid not null references public.workout_scores(id) on delete cascade,
  person_id  uuid not null references public.people(id) on delete cascade,
  body       text not null check (length(trim(body)) between 1 and 280),
  hidden_at  timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists score_comments_score on public.score_comments (score_id, created_at);
alter table public.score_bumps enable row level security;
alter table public.score_comments enable row level security;

-- The score must be in the same gym, and on a workout members can see.
create or replace function app.score_in_gym(p_score uuid, p_gym uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workout_scores s join public.workouts w on w.id = s.workout_id
                 where s.id = p_score and s.gym_id = p_gym and app.workout_visible(w))
$$;

-- Which gym a score belongs to, for someone in that gym who can see its workout (members can't read others' scores directly).
create or replace function public.score_gym(p_score uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select s.gym_id from public.workout_scores s join public.workouts w on w.id = s.workout_id
  where s.id = p_score and app.in_gym(s.gym_id) and (app.workout_visible(w) or app.is_staff(s.gym_id))
$$;
grant execute on function public.score_gym(uuid) to authenticated;

drop policy if exists bumps_read on public.score_bumps;
create policy bumps_read on public.score_bumps for select using (app.in_gym(gym_id));
drop policy if exists bumps_add on public.score_bumps;
create policy bumps_add on public.score_bumps for insert with check (person_id in (select app.my_person_ids()) and app.score_in_gym(score_id, gym_id)
  and exists (select 1 from public.people p where p.id = person_id and p.gym_id = score_bumps.gym_id));
drop policy if exists bumps_remove on public.score_bumps;
create policy bumps_remove on public.score_bumps for delete using (person_id in (select app.my_person_ids()) or app.is_staff(gym_id));
drop policy if exists comments_read on public.score_comments;
create policy comments_read on public.score_comments for select using (app.in_gym(gym_id) and (hidden_at is null or app.is_staff(gym_id)));
drop policy if exists comments_add on public.score_comments;
create policy comments_add on public.score_comments for insert with check (person_id in (select app.my_person_ids()) and app.score_in_gym(score_id, gym_id) and hidden_at is null
  and exists (select 1 from public.people p where p.id = person_id and p.gym_id = score_comments.gym_id));
drop policy if exists comments_remove on public.score_comments;
create policy comments_remove on public.score_comments for delete using (person_id in (select app.my_person_ids()) or app.is_staff(gym_id));
drop policy if exists comments_hide on public.score_comments;
create policy comments_hide on public.score_comments for update using (app.is_staff(gym_id)) with check (app.is_staff(gym_id));
grant select, insert, delete on public.score_bumps to authenticated;
grant select, insert, update, delete on public.score_comments to authenticated;
grant all on public.score_bumps, public.score_comments to service_role;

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
    select jsonb_build_object('id', ws.id, 'person_id', ws.person_id, 'name', coalesce(p.preferred_name, p.first_name) || coalesce(' ' || nullif(left(trim(p.last_name), 1), '') || '.', ''),
             'photo', case when p.roster_photo then p.photo_url end, 'display', ws.display, 'division', ws.division, 'is_pr', ws.is_pr,
             'note', ws.note, 'me', ws.person_id in (select app.my_person_ids()),
             'bumps', (select count(*) from public.score_bumps b where b.score_id = ws.id),
             'bumped', exists (select 1 from public.score_bumps b where b.score_id = ws.id and b.person_id in (select app.my_person_ids())),
             'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', coalesce(cp.preferred_name, cp.first_name) || coalesce(' ' || nullif(left(trim(cp.last_name), 1), '') || '.', ''),
                                   'body', c.body, 'mine', c.person_id in (select app.my_person_ids())) order by c.created_at)
                                   from public.score_comments c join public.people cp on cp.id = c.person_id
                                   where c.score_id = ws.id and c.hidden_at is null), '[]'::jsonb)) as r,
           case ws.division when 'rx' then 0 when 'scaled' then 1 else 2 end as div_rank,
           case when st = 'time' then ws.value else -ws.value end as sort_val
    from public.workout_scores ws join public.people p on p.id = ws.person_id
    where ws.workout_id = w.id and ws.section = p_section and p.archived_at is null
      and (p_session is null or ws.person_id in (select b.person_id from public.bookings b where b.session_id = p_session and b.status in ('booked','attended')))
  ) x;
  return out;
end $$;

-- ---------- challenges ----------
create table if not exists public.challenges (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null references public.gyms(id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 80),
  description  text not null default '' check (length(description) <= 1000),
  starts_on    date not null,
  ends_on      date not null,
  pts_checkin  int not null default 1 check (pts_checkin between 0 and 100),
  pts_score    int not null default 1 check (pts_score between 0 and 100),
  pts_pr       int not null default 2 check (pts_pr between 0 and 100),
  everyone     boolean not null default false,   -- every member counts without joining
  is_visible   boolean not null default true,
  show_tv      boolean not null default true,
  created_by   uuid,
  is_sample    boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create table if not exists public.challenge_members (
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  person_id    uuid not null references public.people(id) on delete cascade,
  gym_id       uuid not null references public.gyms(id) on delete cascade,
  joined_at    timestamptz not null default now(),
  primary key (challenge_id, person_id)
);
create table if not exists public.challenge_bonus (
  id           uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  person_id    uuid not null references public.people(id) on delete cascade,
  gym_id       uuid not null references public.gyms(id) on delete cascade,
  points       int not null check (points between -100 and 100 and points <> 0),
  reason       text not null default '' check (length(reason) <= 120),
  created_by   uuid,
  created_at   timestamptz not null default now()
);
alter table public.challenges enable row level security;
alter table public.challenge_members enable row level security;
alter table public.challenge_bonus enable row level security;
drop policy if exists ch_staff on public.challenges;
create policy ch_staff on public.challenges for all using (app.is_staff(gym_id)) with check (app.is_staff(gym_id));
drop policy if exists ch_members on public.challenges;
create policy ch_members on public.challenges for select using (app.in_gym(gym_id) and is_visible);
drop policy if exists chm_read on public.challenge_members;
create policy chm_read on public.challenge_members for select using (app.in_gym(gym_id));
drop policy if exists chm_join on public.challenge_members;
create policy chm_join on public.challenge_members for insert with check (
  exists (select 1 from public.people p where p.id = person_id and p.gym_id = challenge_members.gym_id)
  and exists (select 1 from public.challenges c where c.id = challenge_id and c.gym_id = challenge_members.gym_id
              and (app.is_staff(c.gym_id)
                   or (person_id in (select app.my_person_ids()) and c.is_visible
                       and c.ends_on >= (now() at time zone app.gym_tz(c.gym_id))::date))));
drop policy if exists chm_leave on public.challenge_members;
create policy chm_leave on public.challenge_members for delete using (app.is_staff(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists chb_staff on public.challenge_bonus;
create policy chb_staff on public.challenge_bonus for all using (app.is_staff(gym_id))
  with check (app.is_staff(gym_id) and exists (select 1 from public.people p where p.id = person_id and p.gym_id = challenge_bonus.gym_id)
              and exists (select 1 from public.challenges c where c.id = challenge_id and c.gym_id = challenge_bonus.gym_id));
grant select, insert, update, delete on public.challenges, public.challenge_members, public.challenge_bonus to authenticated;
grant all on public.challenges, public.challenge_members, public.challenge_bonus to service_role;
drop trigger if exists ch_touch on public.challenges;
create trigger ch_touch before update on public.challenges for each row execute function app.touch();

-- Standings: points for check-ins, logged scores and PRs between the challenge dates, plus bonus points.
create or replace function public.challenge_standings(p_challenge uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.challenges; tz text; out jsonb;
begin
  select * into c from public.challenges where id = p_challenge;
  if c.id is null or not app.in_gym(c.gym_id) or (not c.is_visible and not app.is_staff(c.gym_id)) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(c.gym_id);
  with who as (
    select p.id, coalesce(p.preferred_name, p.first_name) || coalesce(' ' || nullif(left(trim(p.last_name), 1), '') || '.', '') as name, case when p.roster_photo then p.photo_url end as photo
    from public.people p
    where p.gym_id = c.gym_id and p.archived_at is null and p.is_sample = c.is_sample
      and (p.id in (select person_id from public.challenge_members m where m.challenge_id = c.id)
           or (c.everyone and p.status in ('active','trial','past_due','frozen')))
  ), pts as (
    select w.id, w.name, w.photo,
      (select count(distinct (ci.checked_in_at at time zone tz)::date) from public.check_ins ci
         where ci.person_id = w.id and (ci.checked_in_at at time zone tz)::date between c.starts_on and c.ends_on) as checkins,
      (select count(*) from public.workout_scores s join public.workouts wo on wo.id = s.workout_id
         where s.person_id = w.id and wo.day between c.starts_on and c.ends_on) as scores,
      (select count(*) from public.workout_scores s join public.workouts wo on wo.id = s.workout_id
         where s.person_id = w.id and s.is_pr and wo.day between c.starts_on and c.ends_on)
      + (select count(*) from public.lift_logs l where l.person_id = w.id and l.is_pr and l.score_id is null and coalesce(l.source, '') <> 'import'
         and l.on_date between c.starts_on and c.ends_on) as prs,
      (select coalesce(sum(b.points), 0) from public.challenge_bonus b where b.challenge_id = c.id and b.person_id = w.id) as bonus
    from who w
  )
  select coalesce(jsonb_agg(jsonb_build_object('person_id', id, 'name', name, 'photo', photo, 'checkins', checkins, 'scores', scores, 'prs', prs, 'bonus', bonus,
           'points', checkins * c.pts_checkin + scores * c.pts_score + prs * c.pts_pr + bonus, 'me', id in (select app.my_person_ids()))
           order by checkins * c.pts_checkin + scores * c.pts_score + prs * c.pts_pr + bonus desc, name), '[]'::jsonb)
  into out from pts;
  return out;
end $$;
grant execute on function public.challenge_standings(uuid) to authenticated;

-- ---------- how are you feeling ----------
create table if not exists public.wellness_checkins (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  person_id  uuid not null references public.people(id) on delete cascade,
  on_date    date not null,
  energy     int not null check (energy between 1 and 5),
  sleep      int not null check (sleep between 1 and 5),
  soreness   int not null check (soreness between 1 and 5),   -- 5 = very sore
  note       text check (length(note) <= 280),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (person_id, on_date)
);
alter table public.wellness_checkins enable row level security;
drop policy if exists well_own on public.wellness_checkins;
create policy well_own on public.wellness_checkins for all using (person_id in (select app.my_person_ids()))
  with check (person_id in (select app.my_person_ids()) and exists (select 1 from public.people p where p.id = person_id and p.gym_id = wellness_checkins.gym_id));
drop policy if exists well_staff on public.wellness_checkins;
create policy well_staff on public.wellness_checkins for select using (app.is_staff(gym_id));
grant select, insert, update, delete on public.wellness_checkins to authenticated;
grant all on public.wellness_checkins to service_role;
drop trigger if exists well_touch on public.wellness_checkins;
create trigger well_touch before update on public.wellness_checkins for each row execute function app.touch();

-- ---------- history from another app ----------
alter table public.lift_logs add column if not exists source text;
create table if not exists public.imported_results (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  person_id  uuid not null references public.people(id) on delete cascade,
  on_date    date not null,
  name       text not null check (length(trim(name)) between 1 and 120),
  display    text not null check (length(display) <= 120),
  division   text check (division in ('rx','scaled','foundations')),
  note       text,
  source     text not null default 'import',
  created_at timestamptz not null default now(),
  unique (person_id, on_date, name)
);
alter table public.imported_results enable row level security;
drop policy if exists ir_read on public.imported_results;
create policy ir_read on public.imported_results for select using (app.is_staff(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists ir_staff on public.imported_results;
create policy ir_staff on public.imported_results for all using (app.is_admin(gym_id))
  with check (app.is_admin(gym_id) and exists (select 1 from public.people p where p.id = person_id and p.gym_id = imported_results.gym_id));
grant select, insert, update, delete on public.imported_results to authenticated;
grant all on public.imported_results to service_role;

-- PRs copied from another app: only an admin, only marked as imported, only for a person in their gym.
drop policy if exists lifts_import on public.lift_logs;
create policy lifts_import on public.lift_logs for insert
  with check (app.is_admin(gym_id) and source = 'import' and score_id is null
              and exists (select 1 from public.people p where p.id = person_id and p.gym_id = lift_logs.gym_id));
create index if not exists imported_results_person on public.imported_results (person_id, name, on_date desc);

-- the import screen can now take PR and results files
alter table public.import_jobs drop constraint if exists import_jobs_kind_check;
alter table public.import_jobs add constraint import_jobs_kind_check
  check (kind in ('members','memberships','attendance','leads','prs','results'));
