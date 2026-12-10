-- 0021: Each gym's own web address.
--   carson.<APP_DOMAIN> works for every gym with no setup (the address comes from the gym's slug).
--   A gym on a plan with "Your own web address" can also connect its own domain (app.mygym.com).
-- Safe to run more than once.

create table if not exists public.gym_domains (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  domain          text not null,
  status          text not null default 'pending' check (status in ('pending', 'active', 'failed')),
  -- what the gym must add at its domain company, as the hosting service reported it: [{type, name, value}]
  records         jsonb not null default '[]'::jsonb,
  hosting_added   boolean not null default false,   -- added to the hosting project (Vercel)
  last_error      text,
  last_checked_at timestamptz,
  verified_at     timestamptz,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  constraint gym_domains_lower check (domain = lower(domain))
);
create unique index if not exists gym_domains_domain_key on public.gym_domains (domain);
create index if not exists gym_domains_gym on public.gym_domains (gym_id);

alter table public.gym_domains enable row level security;
drop policy if exists gym_domains_read on public.gym_domains;
create policy gym_domains_read on public.gym_domains for select using (app.is_admin(gym_id) or app.is_platform_admin());
grant select on public.gym_domains to authenticated;
grant all on public.gym_domains to service_role;
-- adding, checking and removing go through the server (it also talks to the hosting service), never straight from the browser

drop trigger if exists gym_domains_support on public.gym_domains;
create trigger gym_domains_support before insert or update or delete on public.gym_domains
  for each row execute function app.block_support_write();

-- Which gym a web address belongs to (used on every visit to a custom domain, so it is public and returns only the slug).
create or replace function public.gym_by_host(p_host text) returns text
language sql stable security definer set search_path = public as $$
  select g.slug from public.gym_domains d join public.gyms g on g.id = d.gym_id
  where d.domain = lower(split_part(p_host, ':', 1)) and d.status = 'active'
  limit 1
$$;
revoke all on function public.gym_by_host(text) from public;
grant execute on function public.gym_by_host(text) to anon, authenticated;
