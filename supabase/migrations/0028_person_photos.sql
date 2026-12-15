-- 0028: profile photos people add themselves (Me tab). A small square JPEG, kept here and served by /api/photo/<id>?v=<hash>;
-- people.photo_url points there. Only the server reads or writes this table. Re-runnable, adds only.
create table if not exists public.person_photos (
  person_id  uuid primary key references public.people(id) on delete cascade,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  hash       text not null,
  mime       text not null default 'image/jpeg',
  b64        text not null,
  updated_at timestamptz not null default now()
);
alter table public.person_photos enable row level security;
revoke all on public.person_photos from anon, authenticated;
grant all on public.person_photos to service_role;
notify pgrst, 'reload schema';
