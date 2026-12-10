-- =====================================================================
-- Phase 9, part 3: gyms pay the platform for the software (Stripe Billing on the platform's own account).
--   platform_plans.stripe_product_id / stripe_prices   Stripe product per plan, price ids by "month:17900"
--   gym_accounts.cancel_at_period_end / card_label / trial_reminded_at / paused_at
--   platform_settings.grace_days    days a failed software payment can stay unpaid before staff screens go look-only
-- Re-runnable.
-- =====================================================================
alter table public.platform_plans add column if not exists stripe_product_id text;
alter table public.platform_plans add column if not exists stripe_prices jsonb not null default '{}'::jsonb;

alter table public.gym_accounts add column if not exists cancel_at_period_end boolean not null default false;
alter table public.gym_accounts add column if not exists card_label text;
alter table public.gym_accounts add column if not exists trial_reminded_at timestamptz;
alter table public.gym_accounts add column if not exists paused_at timestamptz;
create unique index if not exists gym_accounts_sub on public.gym_accounts (stripe_subscription_id) where stripe_subscription_id is not null;
create unique index if not exists gym_accounts_customer on public.gym_accounts (stripe_customer_id) where stripe_customer_id is not null;

alter table public.platform_settings add column if not exists grace_days int not null default 14;
do $$ begin
  alter table public.platform_settings add constraint platform_settings_grace check (grace_days between 0 and 60);
exception when duplicate_object then null; end $$;

-- the console's money numbers count gyms that actually pay (a card on file), not trials
create or replace function public.platform_metrics() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not app.is_platform_admin() then raise exception 'Not allowed'; end if;
  with acc as (
    select a.*, pl.price_month_cents, pl.price_year_cents from public.gym_accounts a join public.platform_plans pl on pl.key = a.plan_key
  )
  select jsonb_build_object(
    'mrr_cents', coalesce(sum(case when status in ('active','past_due') then case billing_interval when 'year' then round(price_year_cents / 12.0) else price_month_cents end end), 0),
    'gyms', count(*),
    'paying', count(*) filter (where status in ('active','past_due')),
    'trials', count(*) filter (where status = 'trial'),
    'trials_with_card', count(*) filter (where status = 'trial' and stripe_subscription_id is not null),
    'trials_ending_7d', count(*) filter (where status = 'trial' and trial_ends_at < now() + interval '7 days'),
    'past_due', count(*) filter (where status in ('past_due','read_only')),
    'comped', count(*) filter (where status = 'comped'),
    'new_30d', count(*) filter (where created_at > now() - interval '30 days'),
    'cancelled_30d', count(*) filter (where status = 'cancelled' and cancelled_at > now() - interval '30 days'),
    'cancelling', count(*) filter (where cancel_at_period_end and status in ('active','past_due','trial')),
    'converted', count(*) filter (where status in ('active','past_due') and signup_source = 'signup'),
    'signed_up', count(*) filter (where signup_source = 'signup'))
  into out from acc;
  return out;
end $$;
grant execute on function public.platform_metrics() to authenticated;
