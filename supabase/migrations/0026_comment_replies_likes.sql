-- 0026: leaderboard comments get replies (one level, like Instagram) and likes. Re-runnable, adds only.
alter table public.score_comments add column if not exists parent_id uuid references public.score_comments(id) on delete cascade;
create index if not exists score_comments_parent on public.score_comments (parent_id) where parent_id is not null;

-- a reply must be on the same score and answer a top-level comment
create or replace function app.score_comment_parent_ok() returns trigger language plpgsql as $$
declare p public.score_comments;
begin
  if new.parent_id is null then return new; end if;
  select * into p from public.score_comments where id = new.parent_id;
  if p.id is null or p.score_id <> new.score_id then raise exception 'Reply must be on the same score'; end if;
  if p.parent_id is not null then new.parent_id := p.parent_id; end if;  -- replying to a reply joins the same thread
  return new;
end $$;
drop trigger if exists score_comment_parent_ok on public.score_comments;
create trigger score_comment_parent_ok before insert or update of parent_id on public.score_comments
  for each row execute function app.score_comment_parent_ok();

create table if not exists public.comment_likes (
  comment_id uuid not null references public.score_comments(id) on delete cascade,
  person_id  uuid not null references public.people(id) on delete cascade,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, person_id)
);
alter table public.comment_likes enable row level security;
drop policy if exists clikes_read on public.comment_likes;
create policy clikes_read on public.comment_likes for select using (app.in_gym(gym_id));
drop policy if exists clikes_add on public.comment_likes;
create policy clikes_add on public.comment_likes for insert with check (person_id in (select app.my_person_ids())
  and exists (select 1 from public.score_comments c where c.id = comment_id and c.gym_id = comment_likes.gym_id and c.hidden_at is null and app.score_in_gym(c.score_id, c.gym_id))
  and exists (select 1 from public.people p where p.id = person_id and p.gym_id = comment_likes.gym_id));
drop policy if exists clikes_remove on public.comment_likes;
create policy clikes_remove on public.comment_likes for delete using (person_id in (select app.my_person_ids()) or app.is_staff(gym_id));
grant select, insert, delete on public.comment_likes to authenticated;
grant all on public.comment_likes to service_role;

-- leaderboard now returns each comment's parent, like count and whether I liked it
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
           case ws.division when 'rx' then 0 when 'scaled' then 1 else 2 end as div_rank,
           case when st = 'time' then ws.value else -ws.value end as sort_val
    from public.workout_scores ws join public.people p on p.id = ws.person_id
    where ws.workout_id = w.id and ws.section = p_section and p.archived_at is null
      and (p_session is null or ws.person_id in (select b.person_id from public.bookings b where b.session_id = p_session and b.status in ('booked','attended')))
  ) x;
  return out;
end $$;
notify pgrst, 'reload schema';
