-- =====================================================================
-- Workout builder upgrades, TV options and announcements (ideas taken from Fenyx Core).
--   workout_templates  saved parts ("section") and whole workouts ("workout") coaches can reuse
--   announcements      short notes for the gym TV and the member app, with a date range
-- Workout parts are JSON, so the new part fields (format, levels) need no table change.
-- Re-runnable.
-- =====================================================================

create table if not exists public.workout_templates (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  kind        text not null check (kind in ('section','workout')),
  name        text not null check (length(trim(name)) between 1 and 80),
  data        jsonb not null,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (gym_id, kind, name)
);
alter table public.workout_templates enable row level security;
drop policy if exists wtpl_staff on public.workout_templates;
create policy wtpl_staff on public.workout_templates for all using (app.is_staff(gym_id)) with check (app.is_staff(gym_id));
grant select, insert, update, delete on public.workout_templates to authenticated;
grant all on public.workout_templates to service_role;
drop trigger if exists wtpl_touch on public.workout_templates;
create trigger wtpl_touch before update on public.workout_templates for each row execute function app.touch();

create table if not exists public.announcements (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  title       text not null check (length(trim(title)) between 1 and 120),
  body        text not null default '' check (length(body) <= 1000),
  starts_on   date not null,
  ends_on     date,
  show_tv     boolean not null default true,
  show_app    boolean not null default true,
  is_visible  boolean not null default true,
  created_by  uuid,
  is_sample   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index if not exists announcements_gym on public.announcements (gym_id, starts_on);
alter table public.announcements enable row level security;

-- Showing today, in the gym's own time zone.
create or replace function app.announcement_live(a public.announcements) returns boolean
language sql stable security definer set search_path = public as $$
  select a.is_visible and a.starts_on <= (now() at time zone app.gym_tz(a.gym_id))::date
     and (a.ends_on is null or a.ends_on >= (now() at time zone app.gym_tz(a.gym_id))::date)
$$;

drop policy if exists ann_staff on public.announcements;
create policy ann_staff on public.announcements for all using (app.is_staff(gym_id)) with check (app.is_staff(gym_id));
drop policy if exists ann_members on public.announcements;
create policy ann_members on public.announcements for select using (app.in_gym(gym_id) and show_app and app.announcement_live(announcements));
grant select, insert, update, delete on public.announcements to authenticated;
grant all on public.announcements to service_role;
drop trigger if exists ann_touch on public.announcements;
create trigger ann_touch before update on public.announcements for each row execute function app.touch();
