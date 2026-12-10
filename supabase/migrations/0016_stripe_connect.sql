-- =====================================================================
-- Phase 9, part 2: each gym takes card payments into its OWN Stripe account (Stripe Connect,
-- direct charges: the gym is the seller, Stripe bills its fees to the gym, payouts go to the gym's bank).
--   gym_accounts.uses_platform_stripe   the platform owner's own gym keeps using the main Stripe keys
--   gym_accounts.stripe_connect_*       the gym's connected Stripe account and whether it can take cards
--   stripe_connect_states               one-time codes for "connect my existing Stripe account"
-- Re-runnable.
-- =====================================================================
alter table public.gym_accounts add column if not exists uses_platform_stripe boolean not null default false;
alter table public.gym_accounts add column if not exists stripe_connect_id text;
alter table public.gym_accounts add column if not exists stripe_connect_via text;
alter table public.gym_accounts add column if not exists stripe_connect_ready boolean not null default false;
alter table public.gym_accounts add column if not exists stripe_connect_name text;
alter table public.gym_accounts add column if not exists stripe_connect_due text[] not null default '{}';
alter table public.gym_accounts add column if not exists stripe_connect_checked_at timestamptz;
do $$ begin
  alter table public.gym_accounts add constraint gym_accounts_connect_via check (stripe_connect_via in ('oauth','onboarding'));
exception when duplicate_object then null; end $$;
create unique index if not exists gym_accounts_connect_id on public.gym_accounts (stripe_connect_id) where stripe_connect_id is not null;

-- the gym the platform runs on keeps using the main Stripe account it already has
update public.gym_accounts a set uses_platform_stripe = true
where a.gym_id = (select id from public.gyms order by created_at limit 1) and not a.uses_platform_stripe
  and not exists (select 1 from public.gym_accounts x where x.uses_platform_stripe);

create table if not exists public.stripe_connect_states (
  state      text primary key,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  user_id    uuid not null,
  created_at timestamptz not null default now()
);
alter table public.stripe_connect_states enable row level security;
grant all on public.stripe_connect_states to service_role;

-- new gyms: only the very first one on an install uses the main Stripe account
create or replace function app.gym_account_defaults() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' and not exists (select 1 from public.gym_accounts where gym_id <> new.gym_id) then new.uses_platform_stripe := true; end if;
  return new;
end $$;
drop trigger if exists ga_defaults on public.gym_accounts;
create trigger ga_defaults before insert on public.gym_accounts for each row execute function app.gym_account_defaults();

-- "Getting started": payments are ready when the gym's own Stripe account can take cards
create or replace function public.gym_setup_progress(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare st public.gym_settings; items jsonb;
begin
  if not (app.is_staff(p_gym) or app.is_platform_admin()) then raise exception 'Not allowed'; end if;
  select * into st from public.gym_settings where gym_id = p_gym;
  items := jsonb_build_array(
    jsonb_build_object('key', 'brand', 'label', 'Add your logo and colors', 'href', '/admin/settings',
      'done', coalesce(st.brand ->> 'logo_url', '') <> '' or coalesce(st.brand ->> 'accent_color', '#E4572E') <> '#E4572E'),
    jsonb_build_object('key', 'schedule', 'label', 'Set up your class schedule', 'href', '/admin/schedule',
      'done', exists (select 1 from public.class_templates t where t.gym_id = p_gym and t.is_active and not t.is_sample)),
    jsonb_build_object('key', 'plans', 'label', 'Add your membership plans', 'href', '/admin/billing/plans',
      'done', exists (select 1 from public.plans x where x.gym_id = p_gym and not x.is_sample)),
    jsonb_build_object('key', 'waiver', 'label', 'Review your waiver', 'href', '/admin/settings/waivers',
      'done', exists (select 1 from public.waiver_templates w where w.gym_id = p_gym and w.version > 1)
              or exists (select 1 from public.waiver_templates w where w.gym_id = p_gym and w.body not like '%Placeholder wording%')),
    jsonb_build_object('key', 'staff', 'label', 'Invite your coaches', 'href', '/admin/staff',
      'done', (select count(*) from public.gym_users gu where gu.gym_id = p_gym and gu.role <> 'member') > 1),
    jsonb_build_object('key', 'members', 'label', 'Add or import your members', 'href', '/admin/settings/import',
      'done', app.active_members(p_gym) > 0),
    jsonb_build_object('key', 'stripe', 'label', 'Connect Stripe to take payments', 'href', '/admin/settings/connections',
      'done', exists (select 1 from public.gym_accounts a where a.gym_id = p_gym and (a.uses_platform_stripe or a.stripe_connect_ready)))
  );
  return items;
end $$;
grant execute on function public.gym_setup_progress(uuid) to authenticated;

notify pgrst, 'reload schema';
