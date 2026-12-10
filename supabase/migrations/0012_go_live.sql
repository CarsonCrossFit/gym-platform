-- =====================================================================
-- Phase 8: go-live and switching from Kilo.
--   golive_items    checklist ticks, switch date, $1 test result, Kilo's own totals
--   billing_switch  one row per Kilo-billed membership moving to card billing here
--   import_jobs     + source_counts (what the Kilo file held, for the reconciliation)
--   app_errors      server errors, grouped, with alert-email rate limiting
--   cron_runs       last run of each nightly job (status page)
--   health_reports  the weekly "how the gym is doing" email
-- Re-runnable.
-- =====================================================================

create table if not exists public.golive_items (
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  key        text not null,
  done_at    timestamptz,
  done_by    uuid,
  note       text,
  detail     jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (gym_id, key)
);
alter table public.golive_items enable row level security;
drop policy if exists gli_read on public.golive_items;
create policy gli_read on public.golive_items for select using (app.is_admin(gym_id));
drop policy if exists gli_write on public.golive_items;
create policy gli_write on public.golive_items for all using (app.is_owner(gym_id)) with check (app.is_owner(gym_id));
grant select, insert, update, delete on public.golive_items to authenticated;
grant all on public.golive_items to service_role;

create table if not exists public.billing_switch (
  membership_id          uuid primary key references public.memberships(id) on delete cascade,
  gym_id                 uuid not null references public.gyms(id) on delete cascade,
  payer_id               uuid not null references public.people(id) on delete cascade,
  token                  text not null unique,
  status                 text not null default 'waiting'
                           check (status in ('waiting','invited','scheduled','failed','skipped')),
  method                 text check (method in ('link','copied','desk')),
  invited_at             timestamptz,
  reminders              int not null default 0,
  last_reminder_at       timestamptz,
  card_saved_at          timestamptz,
  first_charge_date      date,
  stripe_subscription_id text,
  error                  text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index if not exists billing_switch_gym_status on public.billing_switch (gym_id, status);
create index if not exists billing_switch_payer on public.billing_switch (payer_id);
alter table public.billing_switch enable row level security;
drop policy if exists bsw_read on public.billing_switch;
create policy bsw_read on public.billing_switch for select using (app.is_admin(gym_id));
-- Writes happen on the server (service role) after a role check; members use a secure link.
grant select on public.billing_switch to authenticated;
grant all on public.billing_switch to service_role;

alter table public.import_jobs add column if not exists source_counts jsonb;
-- When this person was last in a Kilo members file (the reconciliation counts exactly those people).
alter table public.people add column if not exists kilo_seen_at timestamptz;

create table if not exists public.app_errors (
  id          bigserial primary key,
  fingerprint text not null unique,
  kind        text not null default 'request',     -- request | action | route | cron
  message     text not null,
  path        text,
  route       text,
  digest      text,
  count       int not null default 1,
  first_at    timestamptz not null default now(),
  last_at     timestamptz not null default now(),
  emailed_at  timestamptz
);
create index if not exists app_errors_last on public.app_errors (last_at desc);
alter table public.app_errors enable row level security;
revoke all on public.app_errors from anon, authenticated;
grant all on public.app_errors to service_role;
grant usage, select on sequence public.app_errors_id_seq to service_role;

create table if not exists public.cron_runs (
  job         text primary key,
  started_at  timestamptz not null,
  finished_at timestamptz,
  ok          boolean,
  detail      jsonb
);
alter table public.cron_runs enable row level security;
revoke all on public.cron_runs from anon, authenticated;
grant all on public.cron_runs to service_role;

create table if not exists public.health_reports (
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  week_start date not null,
  sent_at    timestamptz,
  recipients text[] not null default '{}',
  metrics    jsonb not null default '{}'::jsonb,
  error      text,
  is_test    boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (gym_id, week_start, is_test)
);
alter table public.health_reports enable row level security;
drop policy if exists hr_read on public.health_reports;
create policy hr_read on public.health_reports for select using (app.is_owner(gym_id));
grant select on public.health_reports to authenticated;
grant all on public.health_reports to service_role;

-- ---------------------------------------------------------------------
-- Error log: one row per kind of error. Returns true when an alert email
-- should go out (first time, or an hour since the last email for it, and
-- no more than 10 alert emails in any hour overall).
-- ---------------------------------------------------------------------
create or replace function public.log_app_error(p_fp text, p_kind text, p_msg text, p_path text, p_route text, p_digest text)
returns boolean language plpgsql security definer set search_path = public as $$
declare r public.app_errors; recent int;
begin
  if not app.is_system() then raise exception 'Not allowed'; end if;
  insert into public.app_errors as e (fingerprint, kind, message, path, route, digest)
  values (p_fp, coalesce(p_kind, 'request'), left(coalesce(p_msg, ''), 2000), left(p_path, 500), left(p_route, 300), p_digest)
  on conflict (fingerprint) do update set count = e.count + 1, last_at = now(), path = excluded.path, digest = coalesce(excluded.digest, e.digest)
  returning * into r;
  if r.emailed_at is not null and r.emailed_at > now() - interval '1 hour' then return false; end if;
  select count(*) into recent from public.app_errors where emailed_at > now() - interval '1 hour';
  if recent >= 10 then return false; end if;
  update public.app_errors set emailed_at = now() where id = r.id;
  return true;
end $$;
revoke execute on function public.log_app_error(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.log_app_error(text, text, text, text, text, text) to service_role;

-- ---------------------------------------------------------------------
-- Reconciliation: what's here now, by plan and status (Kilo memberships only)
-- and members by status. Compared on the page with the Kilo file's counts.
-- ---------------------------------------------------------------------
drop function if exists public.golive_counts(uuid);
create or replace function public.golive_counts(p_gym uuid, p_since timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (app.is_system() or app.is_admin(p_gym)) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'memberships', (select coalesce(jsonb_agg(jsonb_build_object('plan', plan, 'status', status, 'n', n) order by plan, status), '[]'::jsonb) from (
        select pl.name plan, m.status, count(*)::int n
        from public.memberships m join public.plans pl on pl.id = m.plan_id
        where m.gym_id = p_gym and not m.is_sample and m.status <> 'pending' and (m.source = 'kilo' or m.kilo_id is not null)
        group by 1, 2) q),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('status', status, 'n', n) order by status), '[]'::jsonb) from (
        select status, count(*)::int n from public.people
        where gym_id = p_gym and not is_sample and archived_at is null and kilo_seen_at is not null
          and (p_since is null or kilo_seen_at >= p_since)
        group by 1) q),
    'attendance', (select count(*)::int from public.check_ins where gym_id = p_gym and method = 'import'),
    'leads', (select count(*)::int from public.leads l join public.people p on p.id = l.person_id where l.gym_id = p_gym and not p.is_sample),
    'paying', app.paying_count(p_gym, (now() at time zone app.gym_tz(p_gym))::date),
    'kilo_billed', (select count(*)::int from public.memberships where gym_id = p_gym and not is_sample and billing = 'external' and status in ('active','past_due','frozen'))
  );
end $$;
revoke execute on function public.golive_counts(uuid, timestamptz) from public, anon;
grant execute on function public.golive_counts(uuid, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Weekly health numbers: the last 7 full days vs the 7 before.
-- ---------------------------------------------------------------------
create or replace function public.health_metrics(p_gym uuid, p_today date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tz text; today date; f timestamptz; t timestamptz; pf timestamptz;
begin
  if not (app.is_system() or app.is_owner(p_gym)) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(p_gym);
  today := coalesce(p_today, (now() at time zone tz)::date);
  f  := ((today - 7)::timestamp at time zone tz);
  t  := (today::timestamp at time zone tz);
  pf := ((today - 14)::timestamp at time zone tz);
  return jsonb_build_object(
    'from', today - 7, 'to', today - 1,
    'paying', app.paying_count(p_gym, today),
    'paying_week_ago', app.paying_count(p_gym, today - 7),
    'revenue', (select coalesce(sum(amount_cents - refunded_cents), 0)::bigint from public.payments
        where gym_id = p_gym and not is_sample and status in ('succeeded','partially_refunded','refunded') and created_at >= f and created_at < t),
    'revenue_prev', (select coalesce(sum(amount_cents - refunded_cents), 0)::bigint from public.payments
        where gym_id = p_gym and not is_sample and status in ('succeeded','partially_refunded','refunded') and created_at >= pf and created_at < f),
    'failed', (select jsonb_build_object('count', count(*), 'cents', coalesce(sum(amount_cents), 0)) from public.payments
        where gym_id = p_gym and not is_sample and status = 'failed' and created_at >= f and created_at < t),
    'at_risk', (select count(*)::int from public.people where gym_id = p_gym and not is_sample and archived_at is null
        and risk in ('yellow','red') and status in ('active','past_due','trial')),
    'new_leads', (select count(*)::int from public.leads l join public.people p on p.id = l.person_id
        where l.gym_id = p_gym and not p.is_sample and l.created_at >= f and l.created_at < t),
    'joined', (select count(*)::int from app.joined_ids(p_gym, today - 7, today - 1)),
    'cancelled', (select count(*)::int from app.cancelled_ids(p_gym, today - 7, today - 1)),
    'kilo_billed', (select count(*)::int from public.memberships where gym_id = p_gym and not is_sample and billing = 'external' and status in ('active','past_due','frozen'))
  );
end $$;
revoke execute on function public.health_metrics(uuid, date) from public, anon;
grant execute on function public.health_metrics(uuid, date) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Retail sales report (the store went live in Phase 7; the report was a placeholder).
-- Counts paid, tab, billed and picked-up orders; refunded and cancelled ones are left out.
-- ---------------------------------------------------------------------
create or replace function app.rpt_retail(g uuid, f date, t date, x jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with o as (
    select o.*, coalesce(o.paid_at, o.created_at) at_ from orders o
    where o.gym_id = g and o.status in ('paid','tab','billed','pickup','picked_up','preorder')
      and coalesce(o.paid_at, o.created_at) >= (f::timestamp at time zone app.gym_tz(g)) and coalesce(o.paid_at, o.created_at) < ((t + 1)::timestamp at time zone app.gym_tz(g))
      and (coalesce(x ->> 'method', '') = '' or o.method = x ->> 'method')),
  i as (select oi.name, oi.qty, oi.unit_cents, oi.product_id from order_items oi join o on o.id = oi.order_id),
  byp as (select coalesce(pr.name, i.name) product, sum(i.qty) qty, sum(i.qty * i.unit_cents) cents from i left join products pr on pr.id = i.product_id group by 1),
  bys as (select case when o.source = 'app' then 'Member app (self-serve)' else coalesce(nullif(trim(pe.first_name || ' ' || pe.last_name), ''), 'Staff') end who, count(*) n, sum(o.total_cents) cents
          from o left join gym_users gu on gu.user_id = o.created_by and gu.gym_id = g left join people pe on pe.id = gu.person_id group by 1)
  select jsonb_build_object(
    'summary', jsonb_build_array(app.stat('Orders', (select count(*) from o)), app.stat('Sales', (select coalesce(sum(total_cents), 0) from o), 'money'),
      app.stat('Items sold', (select coalesce(sum(qty), 0) from i)), app.stat('On member tabs', (select coalesce(sum(total_cents), 0) from o where status in ('tab','billed')), 'money')),
    'filters', jsonb_build_array(jsonb_build_object('key', 'method', 'label', 'Paid by', 'options', jsonb_build_array('cash','card_on_file','new_card','terminal','account','pay_at_pickup','comp'))),
    'tables', jsonb_build_array(
      jsonb_build_object('title', 'By product', 'columns', jsonb_build_array(app.col('product', 'Product'), app.col('qty', 'Sold', 'int'), app.col('cents', 'Sales', 'money')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('product', product, 'qty', qty, 'cents', cents) order by cents desc), '[]') from byp)),
      jsonb_build_object('title', 'By staff member', 'columns', jsonb_build_array(app.col('who', 'Sold by'), app.col('n', 'Orders', 'int'), app.col('cents', 'Sales', 'money')),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('who', who, 'n', n, 'cents', cents) order by cents desc), '[]') from bys))),
    'note', 'Paid, pre-ordered and on-account orders by the day they were paid (or placed). Refunded and cancelled orders are left out.')
$$;

create or replace function public.report(p_gym uuid, p_key text, p_from date, p_to date, p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f jsonb := coalesce(p_filters, '{}'::jsonb);
begin
  if p_to < p_from then raise exception 'The end date is before the start date.'; end if;
  if p_to - p_from > 800 then raise exception 'Pick a range of two years or less.'; end if;
  if p_key in ('revenue','payments','memberships','accounting','retail') and not app.is_admin(p_gym) then raise exception 'Not allowed'; end if;
  if p_key = 'hours' and not app.is_admin(p_gym) then raise exception 'Not allowed'; end if;
  if not app.is_desk(p_gym) then raise exception 'Not allowed'; end if;
  return case p_key
    when 'revenue' then app.rpt_revenue(p_gym, p_from, p_to, f)
    when 'payments' then app.rpt_payments(p_gym, p_from, p_to, f)
    when 'memberships' then app.rpt_memberships(p_gym, p_from, p_to, f)
    when 'churn' then app.rpt_churn(p_gym, p_from, p_to, f)
    when 'attendance' then app.rpt_attendance(p_gym, p_from, p_to, f)
    when 'classes' then app.rpt_classes(p_gym, p_from, p_to, f)
    when 'leads' then app.rpt_leads(p_gym, p_from, p_to, f)
    when 'activation' then app.rpt_activation(p_gym, p_from, p_to, f)
    when 'retention' then app.rpt_retention(p_gym, p_from, p_to, f)
    when 'at_risk' then app.rpt_at_risk(p_gym, p_from, p_to, f)
    when 'hours' then app.rpt_hours(p_gym, p_from, p_to, f)
    when 'accounting' then app.rpt_accounting(p_gym, p_from, p_to, f)
    when 'retail' then app.rpt_retail(p_gym, p_from, p_to, f)
    else null end;
end $$;

notify pgrst, 'reload schema';
