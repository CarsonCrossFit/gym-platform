-- 0024: members keep a favorites list of people they invite to class, so they don't have to search each time.
-- One row per (member, favorite). Members see and change only their own list. Re-runnable.
create table if not exists public.invite_favorites (
  gym_id uuid not null references public.gyms(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  favorite_id uuid not null references public.people(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (person_id, favorite_id),
  constraint invite_fav_not_self check (person_id <> favorite_id)
);
create index if not exists invite_favorites_gym on public.invite_favorites (gym_id);
alter table public.invite_favorites enable row level security;
drop policy if exists invite_fav_own on public.invite_favorites;
create policy invite_fav_own on public.invite_favorites for all
  using (person_id in (select app.my_person_ids()))
  with check (person_id in (select app.my_person_ids()) and app.in_gym(gym_id));
grant select, insert, delete on public.invite_favorites to authenticated;
grant all on public.invite_favorites to service_role;
notify pgrst, 'reload schema';
