-- =====================================================================
-- Xero live sync: one manual journal per day of money in, pushed nightly.
-- Tokens live in xero_connections, which only the server (service role) can read.
-- Re-runnable.
-- =====================================================================

create table if not exists public.xero_connections (
  gym_id        uuid primary key references public.gyms(id) on delete cascade,
  tenant_id     text not null,
  tenant_name   text,
  connection_id text,
  token_enc     text not null,              -- AES-256-GCM encrypted {access_token, refresh_token}
  expires_at    timestamptz not null,       -- access token expiry
  scopes        text,
  status        text not null default 'connected' check (status in ('connected','needs_reconnect')),
  last_error    text,
  last_sync_at  timestamptz,
  accounts      jsonb not null default '[]'::jsonb,   -- cached chart of accounts: [{code,name,type,class}]
  accounts_at   timestamptz,
  connected_by  uuid,
  connected_at  timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.xero_connections enable row level security;
-- No policies on purpose: signed-in users can't read tokens. The server uses the service role.
revoke all on public.xero_connections from anon, authenticated;
grant all on public.xero_connections to service_role;

create table if not exists public.xero_sync_days (
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  day         date not null,
  status      text not null check (status in ('synced','failed','empty','voided')),
  journal_id  text,
  total_cents bigint not null default 0,    -- money in that day
  fingerprint text,                         -- what was last sent, to spot later changes
  lines       jsonb,
  error       text,
  attempts    int not null default 0,
  synced_at   timestamptz not null default now(),
  primary key (gym_id, day)
);
alter table public.xero_sync_days enable row level security;
drop policy if exists xsd_read on public.xero_sync_days;
create policy xsd_read on public.xero_sync_days for select using (app.is_admin(gym_id));
grant select on public.xero_sync_days to authenticated;
grant all on public.xero_sync_days to service_role;

-- Money in per day, split into Stripe vs cash/other and store vs everything else.
-- Sample payments are left out when p_real_only (the Xero sync never sends sample money).
create or replace function app.accounting_days(g uuid, f date, t date, p_real_only boolean default false)
returns table (day date, n bigint, stripe bigint, other bigint, refunds bigint, fees bigint, store bigint)
language sql stable security definer set search_path = public as $$
  with tz as (select app.gym_tz(g) tz)
  select (p.created_at at time zone (select tz from tz))::date as day, count(*) n,
    coalesce(sum(p.amount_cents) filter (where p.method in ('card','ach','terminal')), 0) stripe,
    coalesce(sum(p.amount_cents) filter (where p.method not in ('card','ach','terminal')), 0) other,
    coalesce(sum(p.refunded_cents), 0) refunds, coalesce(sum(coalesce(p.fee_cents, 0)), 0) fees,
    coalesce(sum(p.amount_cents) filter (where exists (select 1 from orders o where o.payment_id = p.id)), 0) store
  from payments p
  where p.gym_id = g and p.status in ('succeeded','partially_refunded','refunded') and p.method <> 'credit'
    and (not p_real_only or not p.is_sample)
    and p.created_at >= (f::timestamp at time zone (select tz from tz)) and p.created_at < ((t + 1)::timestamp at time zone (select tz from tz))
  group by 1
$$;

-- The accounting report (Reports > Daily summary for Xero) now also shows store sales.
create or replace function app.rpt_accounting(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with d as (select * from app.accounting_days(g, f, t, false))
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Collected', (select coalesce(sum(stripe + other), 0) from d), 'money'), app.stat('Refunds', (select coalesce(sum(refunds), 0) from d), 'money'),
      app.stat('Stripe fees', (select coalesce(sum(fees), 0) from d), 'money'), app.stat('Net', (select coalesce(sum(stripe + other - refunds - fees), 0) from d), 'money')),
    'tables', jsonb_build_array(jsonb_build_object('title', 'Daily summary',
      'columns', jsonb_build_array(app.col('day', 'Day', 'date'), app.col('n', 'Payments', 'int'), app.col('stripe', 'Card & bank (Stripe)', 'money'), app.col('other', 'Cash & other', 'money'),
         app.col('store', 'Store sales', 'money'), app.col('refunds', 'Refunds', 'money'), app.col('fees', 'Stripe fees', 'money'), app.col('net', 'Net', 'money')),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'n', n, 'stripe', stripe, 'other', other, 'store', store, 'refunds', refunds, 'fees', fees, 'net', stripe + other - refunds - fees) order by day), '[]') from d))),
    'note', 'One line per day of money that came in: card and bank payments through Stripe, plus cash, check and other payments you recorded. Store sales are part of those totals. Account credit isn''t money in, so it''s left out. Fees are Stripe''s processing fees, recorded from new payments on. "Xero journal" downloads a file Xero imports as one manual journal per day (Accounting > Manual journals > Import), or turn on the live sync in Settings > Xero.')
$$;

-- For the server's nightly sync only (service role): real money per day, no sample data.
create or replace function public.xero_day_totals(p_gym uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', day, 'n', n, 'stripe', stripe, 'other', other, 'store', store, 'refunds', refunds, 'fees', fees) order by day), '[]')
  from app.accounting_days(p_gym, p_from, p_to, true)
$$;
revoke all on function public.xero_day_totals(uuid, date, date) from public, anon, authenticated;
grant execute on function public.xero_day_totals(uuid, date, date) to service_role;

notify pgrst, 'reload schema';
