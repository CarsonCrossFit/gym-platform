-- 0005: Phase 2 billing. Plans and memberships gain Stripe fields; payments,
-- invoices, refunds, credits, freezes, promo codes and a Stripe event log are
-- added. Stripe is the source of truth for payment status; webhooks mirror it here.

-- ---------------------------------------------------------------------
-- Plans
-- ---------------------------------------------------------------------
alter table public.plans
  add column if not exists description          text,
  add column if not exists signup_fee_cents     int not null default 0,
  add column if not exists contract_months      int,
  add column if not exists allowed_programs     text[] not null default '{}',
  add column if not exists sibling_discount_pct int not null default 0,
  add column if not exists pack_expires_days    int,
  add column if not exists sort_order           int not null default 0,
  add column if not exists stripe_product_id    text,
  add column if not exists stripe_price_id      text,
  add column if not exists stripe_synced_at     timestamptz,
  add column if not exists updated_at           timestamptz not null default now();
drop trigger if exists plans_touch on public.plans;
create trigger plans_touch before update on public.plans for each row execute function app.touch();

-- Coaches never see prices: only desk staff and members/guests (non-staff) see online plans.
drop policy if exists plans_read on public.plans;
create policy plans_read on public.plans for select
  using (app.is_desk(gym_id) or (visible_online and is_active and app.in_gym(gym_id) and not app.is_staff(gym_id)));

-- ---------------------------------------------------------------------
-- People: one Stripe customer per person per gym
-- ---------------------------------------------------------------------
alter table public.people add column if not exists stripe_customer_id text;
create unique index if not exists people_stripe_customer on public.people (gym_id, stripe_customer_id) where stripe_customer_id is not null;

-- ---------------------------------------------------------------------
-- Memberships
-- ---------------------------------------------------------------------
alter table public.memberships
  add column if not exists price_cents            int,
  add column if not exists billing                text not null default 'external'
                                                    check (billing in ('stripe','external','cash','comp')),
  add column if not exists payer_person_id        uuid references public.people(id) on delete set null,
  add column if not exists stripe_subscription_id text,
  add column if not exists stripe_checkout_id     text,
  add column if not exists source                 text,          -- online, front_desk, import
  add column if not exists cancel_comment         text,
  add column if not exists cancel_requested_at    timestamptz,
  add column if not exists cancel_effective_date  date,
  add column if not exists frozen_until           date,
  add column if not exists dunning_started_at     timestamptz,
  add column if not exists dunning_step           int not null default 0,
  add column if not exists booking_locked         boolean not null default false,
  add column if not exists update_card_token      text,
  add column if not exists updated_at             timestamptz not null default now();
drop trigger if exists memberships_touch on public.memberships;
create trigger memberships_touch before update on public.memberships for each row execute function app.touch();
create unique index if not exists memberships_stripe_sub on public.memberships (stripe_subscription_id) where stripe_subscription_id is not null;
create unique index if not exists memberships_card_token on public.memberships (update_card_token) where update_card_token is not null;
create index if not exists memberships_next_bill on public.memberships (gym_id, next_bill_date);

-- ---------------------------------------------------------------------
-- Payments (one row per money movement we know about)
-- ---------------------------------------------------------------------
create table if not exists public.payments (
  id                       uuid primary key default gen_random_uuid(),
  gym_id                   uuid not null references public.gyms(id) on delete cascade,
  person_id                uuid references public.people(id) on delete cascade,
  membership_id            uuid references public.memberships(id) on delete set null,
  amount_cents             int not null,
  refunded_cents           int not null default 0,
  status                   text not null check (status in ('succeeded','failed','pending','refunded','partially_refunded','disputed')),
  method                   text not null default 'card' check (method in ('card','ach','cash','check','credit','terminal','other')),
  description              text,
  failure_message          text,
  receipt_url              text,
  stripe_payment_intent_id text,
  stripe_invoice_id        text,
  stripe_charge_id         text,
  recorded_by              uuid,
  is_sample                boolean not null default false,
  created_at               timestamptz not null default now()
);
create index if not exists payments_gym_created on public.payments (gym_id, created_at desc);
create index if not exists payments_person on public.payments (person_id, created_at desc);
create unique index if not exists payments_pi on public.payments (stripe_payment_intent_id) where stripe_payment_intent_id is not null;
create unique index if not exists payments_invoice_failed on public.payments (stripe_invoice_id, status) where stripe_invoice_id is not null and status = 'failed';

create table if not exists public.invoices (
  id                 uuid primary key default gen_random_uuid(),
  gym_id             uuid not null references public.gyms(id) on delete cascade,
  person_id          uuid references public.people(id) on delete cascade,
  membership_id      uuid references public.memberships(id) on delete set null,
  stripe_invoice_id  text not null unique,
  number             text,
  status             text not null,
  amount_due_cents   int not null default 0,
  amount_paid_cents  int not null default 0,
  hosted_url         text,
  pdf_url            text,
  period_start       timestamptz,
  period_end         timestamptz,
  attempt_count      int not null default 0,
  next_attempt_at    timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists invoices_person on public.invoices (person_id, created_at desc);

create table if not exists public.refunds (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms(id) on delete cascade,
  payment_id       uuid not null references public.payments(id) on delete cascade,
  person_id        uuid references public.people(id) on delete cascade,
  amount_cents     int not null check (amount_cents > 0),
  reason           text not null,
  stripe_refund_id text unique,
  created_by       uuid,
  created_at       timestamptz not null default now()
);

create table if not exists public.account_credits (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  person_id     uuid not null references public.people(id) on delete cascade,
  amount_cents  int not null,                      -- positive adds credit, negative uses it
  reason        text not null,
  stripe_txn_id text,
  created_by    uuid,
  created_at    timestamptz not null default now()
);
create index if not exists credits_person on public.account_credits (person_id);

create table if not exists public.freezes (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  membership_id  uuid not null references public.memberships(id) on delete cascade,
  person_id      uuid not null references public.people(id) on delete cascade,
  start_date     date not null,
  end_date       date not null check (end_date > start_date),
  reason         text,
  fee_cents      int not null default 0,
  status         text not null default 'scheduled' check (status in ('scheduled','active','ended','cancelled')),
  requested_by   uuid,
  created_at     timestamptz not null default now()
);
create index if not exists freezes_membership on public.freezes (membership_id, start_date desc);

create table if not exists public.promo_codes (
  id                  uuid primary key default gen_random_uuid(),
  gym_id              uuid not null references public.gyms(id) on delete cascade,
  code                text not null,
  percent_off         int check (percent_off between 1 and 100),
  amount_off_cents    int check (amount_off_cents > 0),
  duration            text not null default 'once' check (duration in ('once','forever','repeating')),
  duration_months     int,
  max_redemptions     int,
  expires_at          timestamptz,
  is_active           boolean not null default true,
  stripe_coupon_id    text,
  stripe_promo_id     text,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  unique (gym_id, code),
  check ((percent_off is null) <> (amount_off_cents is null))
);

-- Every Stripe webhook event, so each is processed exactly once.
create table if not exists public.stripe_events (
  id            text primary key,
  gym_id        uuid references public.gyms(id) on delete cascade,
  type          text not null,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz,
  error         text
);

-- Billing events on a member's timeline (freeze, plan change, cancel, dunning steps...)
create table if not exists public.billing_events (
  id             bigserial primary key,
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  person_id      uuid references public.people(id) on delete cascade,
  membership_id  uuid references public.memberships(id) on delete set null,
  kind           text not null,
  detail         jsonb not null default '{}'::jsonb,
  actor          uuid,
  created_at     timestamptz not null default now()
);
create index if not exists billing_events_person on public.billing_events (person_id, created_at desc);

-- ---------------------------------------------------------------------
-- RLS: money is owner/manager; front desk can see a member's payments
-- (to sell and answer questions) but not gym-wide reports (enforced in
-- the app: reports pages are admin-only). Coaches see none of it.
-- ---------------------------------------------------------------------
alter table public.payments        enable row level security;
alter table public.invoices        enable row level security;
alter table public.refunds         enable row level security;
alter table public.account_credits enable row level security;
alter table public.freezes         enable row level security;
alter table public.promo_codes     enable row level security;
alter table public.stripe_events   enable row level security;
alter table public.billing_events  enable row level security;

drop policy if exists pay_read on public.payments;
create policy pay_read on public.payments for select
  using (app.is_desk(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists pay_write on public.payments;
create policy pay_write on public.payments for insert with check (app.is_desk(gym_id));
drop policy if exists pay_update on public.payments;
create policy pay_update on public.payments for update using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));

drop policy if exists inv_read on public.invoices;
create policy inv_read on public.invoices for select
  using (app.is_desk(gym_id) or person_id in (select app.my_person_ids()));

drop policy if exists ref_read on public.refunds;
create policy ref_read on public.refunds for select
  using (app.is_admin(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists ref_write on public.refunds;
create policy ref_write on public.refunds for insert with check (app.is_admin(gym_id));

drop policy if exists cred_read on public.account_credits;
create policy cred_read on public.account_credits for select
  using (app.is_desk(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists cred_write on public.account_credits;
create policy cred_write on public.account_credits for insert with check (app.is_admin(gym_id));

drop policy if exists frz_read on public.freezes;
create policy frz_read on public.freezes for select
  using (app.is_desk(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists frz_write on public.freezes;
create policy frz_write on public.freezes for all using (app.is_desk(gym_id)) with check (app.is_desk(gym_id));

drop policy if exists promo_read on public.promo_codes;
create policy promo_read on public.promo_codes for select using (app.is_desk(gym_id));
drop policy if exists promo_write on public.promo_codes;
create policy promo_write on public.promo_codes for all using (app.is_admin(gym_id)) with check (app.is_admin(gym_id));

drop policy if exists be_read on public.billing_events;
create policy be_read on public.billing_events for select
  using (app.is_desk(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists be_write on public.billing_events;
create policy be_write on public.billing_events for insert with check (app.is_desk(gym_id));
-- stripe_events: no policies, so only the server (service role) can touch it.

do $$
declare t text;
begin
  foreach t in array array['payments','refunds','account_credits','freezes','promo_codes'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function app.audit()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Sample billing history (a few months of payments, one failed, one freeze)
-- ---------------------------------------------------------------------
create or replace function public.seed_sample_billing(p_gym uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m record; k int; n int := 0;
begin
  if not app.is_owner(p_gym)
     and coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') <> 'service_role'
     and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'Only the owner can load sample data';
  end if;
  perform set_config('app.skip_audit', 'on', true);
  update public.memberships ms set price_cents = p.price_cents
    from public.plans p where ms.plan_id = p.id and ms.gym_id = p_gym and ms.is_sample and ms.price_cents is null;
  for m in select ms.*, p.name as plan_name, p.interval as plan_interval from public.memberships ms
           join public.plans p on p.id = ms.plan_id
           where ms.gym_id = p_gym and ms.is_sample
             and not exists (select 1 from public.payments x where x.membership_id = ms.id) loop
    if m.plan_interval = 'once' then
      insert into public.payments (gym_id, person_id, membership_id, amount_cents, status, method, description, created_at, is_sample)
      values (p_gym, m.person_id, m.id, m.price_cents, 'succeeded', 'card', m.plan_name, greatest(m.start_date, current_date - 60)::timestamptz + interval '10 hours', true);
      n := n + 1;
    else
      for k in 0..least(5, greatest(0, (current_date - m.start_date) / 30)) loop
        exit when m.status = 'cancelled' and k > 1;
        insert into public.payments (gym_id, person_id, membership_id, amount_cents, status, method, description, created_at, is_sample)
        values (p_gym, m.person_id, m.id, m.price_cents, 'succeeded', case when k % 7 = 3 then 'ach' else 'card' end,
                m.plan_name, (coalesce(m.next_bill_date, current_date) - (k + 1) * 30)::timestamptz + interval '9 hours', true);
        n := n + 1;
      end loop;
    end if;
    if m.status = 'past_due' then
      insert into public.payments (gym_id, person_id, membership_id, amount_cents, status, method, description, failure_message, created_at, is_sample)
      values (p_gym, m.person_id, m.id, m.price_cents, 'failed', 'card', m.plan_name, 'Your card was declined.', now() - interval '4 days', true);
      update public.memberships set dunning_started_at = now() - interval '4 days', dunning_step = 1 where id = m.id;
    end if;
    if m.status = 'frozen' then
      insert into public.freezes (gym_id, membership_id, person_id, start_date, end_date, reason, status)
      values (p_gym, m.id, m.person_id, current_date - 5, current_date + 9, 'Travel', 'active');
      update public.memberships set frozen_until = current_date + 9 where id = m.id;
    end if;
  end loop;
  return jsonb_build_object('payments', n);
end $$;
revoke execute on function public.seed_sample_billing(uuid) from public, anon;
grant execute on function public.seed_sample_billing(uuid) to authenticated, service_role;

-- Sample payments/freezes go when sample people go (FK cascade); billing rows
-- attached to a real person are never sample.

grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Load sample billing for gyms that already have sample members.
do $$
declare g uuid;
begin
  for g in select distinct gym_id from public.memberships where is_sample loop
    perform public.seed_sample_billing(g);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- Dashboard trend lines (12 points each). Money only for owner/manager.
-- ---------------------------------------------------------------------
create or replace function public.dashboard_series(p_gym uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not app.is_desk(p_gym) then raise exception 'Not allowed'; end if;
  select jsonb_build_object(
    'visits_weekly', (select jsonb_agg(jsonb_build_object('start', w::date, 'n',
        (select count(*) from check_ins c where c.gym_id = p_gym and c.checked_in_at >= w and c.checked_in_at < w + interval '7 days')) order by w)
      from generate_series(date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()), interval '1 week') w),
    'leads_weekly', (select jsonb_agg(jsonb_build_object('start', w::date, 'n',
        (select count(*) from leads l where l.gym_id = p_gym and l.created_at >= w and l.created_at < w + interval '7 days')) order by w)
      from generate_series(date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()), interval '1 week') w),
    'joins_monthly', (select jsonb_agg(jsonb_build_object('start', m::date, 'n',
        (select count(*) from people p where p.gym_id = p_gym and p.joined_on >= m::date and p.joined_on < (m + interval '1 month')::date and p.status <> 'lead')) order by m)
      from generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') m),
    'revenue_monthly', case when app.is_admin(p_gym) then (select jsonb_agg(jsonb_build_object('start', m::date, 'n',
        (select coalesce(sum(amount_cents - refunded_cents), 0) from payments x where x.gym_id = p_gym and x.status in ('succeeded','partially_refunded') and x.created_at >= m and x.created_at < m + interval '1 month')) order by m)
      from generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') m) end
  ) into r;
  return r;
end $$;
revoke execute on function public.dashboard_series(uuid) from public, anon;
grant execute on function public.dashboard_series(uuid) to authenticated;
notify pgrst, 'reload schema';
