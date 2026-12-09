-- =====================================================================
-- Phase 7: Store (retail + merch), youth program, workouts and results,
--          Olympic lifting PRs, nutrition placeholder, member shout-outs,
--          public schedule widget / pricing / programs pages.
-- Re-runnable.
-- =====================================================================

-- ---------------------------------------------------------------------
-- STORE
-- ---------------------------------------------------------------------
create table if not exists public.products (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms(id) on delete cascade,
  name             text not null,
  category         text not null default 'apparel' check (category in ('apparel','drinks','snacks','supplements','gear','other')),
  description      text,
  photo_url        text,
  price_cents      int not null check (price_cents >= 0),
  sale_price_cents int check (sale_price_cents is null or sale_price_cents >= 0),
  sale_ends_on     date,
  low_stock_at     int not null default 3 check (low_stock_at >= 0),
  track_stock      boolean not null default true,
  preorder         boolean not null default false,          -- new drops: sell before stock arrives
  preorder_note    text,                                    -- e.g. "Ships the week of Jan 12"
  visible_in_app   boolean not null default true,
  tab_ok           boolean not null default false,          -- members may "charge to my account"
  is_active        boolean not null default true,
  sort_order       int not null default 0,
  is_sample        boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists products_gym on public.products (gym_id, is_active, sort_order);

create table if not exists public.product_variants (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms(id) on delete cascade,
  product_id       uuid not null references public.products(id) on delete cascade,
  label            text not null default 'One size',        -- "M", "M / Black", "12 oz"
  size             text,
  color            text,
  sku              text,
  stock            int not null default 0,
  price_cents      int check (price_cents is null or price_cents >= 0),   -- overrides the product price
  sort_order       int not null default 0,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  unique (product_id, label)
);
create index if not exists product_variants_product on public.product_variants (product_id, sort_order);

create table if not exists public.orders (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms(id) on delete cascade,
  number           int not null,
  person_id        uuid references public.people(id) on delete set null,   -- null = walk-in
  source           text not null default 'pos' check (source in ('pos','app')),
  status           text not null check (status in ('awaiting_payment','paid','tab','billed','pickup','preorder','picked_up','refunded','cancelled')),
  method           text check (method in ('cash','card_on_file','new_card','terminal','account','pay_at_pickup','comp')),
  total_cents      int not null default 0,
  payment_id       uuid references public.payments(id) on delete set null,
  stripe_session_id text,
  note             text,
  created_by       uuid,
  paid_at          timestamptz,
  picked_up_at     timestamptz,
  billed_at        timestamptz,
  refunded_at      timestamptz,
  is_sample        boolean not null default false,
  created_at       timestamptz not null default now()
);
create unique index if not exists orders_number on public.orders (gym_id, number);
create index if not exists orders_gym_created on public.orders (gym_id, created_at desc);
create index if not exists orders_person on public.orders (person_id, created_at desc);

create table if not exists public.order_items (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms(id) on delete cascade,
  order_id         uuid not null references public.orders(id) on delete cascade,
  product_id       uuid references public.products(id) on delete set null,
  variant_id       uuid references public.product_variants(id) on delete set null,
  name             text not null,
  qty              int not null check (qty > 0),
  unit_cents       int not null,
  preorder         boolean not null default false
);
create index if not exists order_items_order on public.order_items (order_id);

create table if not exists public.stock_moves (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms(id) on delete cascade,
  variant_id       uuid not null references public.product_variants(id) on delete cascade,
  delta            int not null,
  reason           text not null check (reason in ('sale','restock','adjust','refund','cancel','count')),
  order_id         uuid references public.orders(id) on delete set null,
  note             text,
  created_by       uuid,
  created_at       timestamptz not null default now()
);
create index if not exists stock_moves_variant on public.stock_moves (variant_id, created_at desc);

alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.stock_moves enable row level security;

drop policy if exists products_read on public.products;
create policy products_read on public.products for select using (app.in_gym(gym_id));
drop policy if exists products_write on public.products;
create policy products_write on public.products for all using (app.is_desk(gym_id)) with check (app.is_desk(gym_id));
drop policy if exists variants_read on public.product_variants;
create policy variants_read on public.product_variants for select using (app.in_gym(gym_id));
drop policy if exists variants_write on public.product_variants;
create policy variants_write on public.product_variants for all using (app.is_desk(gym_id)) with check (app.is_desk(gym_id));
-- orders are written only through the functions below
drop policy if exists orders_read on public.orders;
create policy orders_read on public.orders for select using (app.is_desk(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists order_items_read on public.order_items;
create policy order_items_read on public.order_items for select
  using (app.is_desk(gym_id) or order_id in (select id from public.orders o where o.person_id in (select app.my_person_ids())));
drop policy if exists stock_moves_read on public.stock_moves;
create policy stock_moves_read on public.stock_moves for select using (app.is_desk(gym_id));

drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products for each row execute function app.touch();
do $$
declare t text;
begin
  foreach t in array array['products','product_variants'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function app.audit()', t, t);
  end loop;
end $$;

-- price a product sells for today (sale price while the sale runs)
create or replace function app.product_price(p public.products, v public.product_variants, p_day date) returns int
language sql stable as $$
  select case when p.sale_price_cents is not null and (p.sale_ends_on is null or p_day <= p.sale_ends_on)
              then p.sale_price_cents else coalesce(v.price_cents, p.price_cents) end
$$;

-- staff who get store alerts (owner + managers with a person record)
create or replace function app.alert_staff(p_gym uuid, p_kind text, p_title text, p_body text, p_url text) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select distinct gu.person_id from public.gym_users gu
           where gu.gym_id = p_gym and gu.role in ('owner','manager') and gu.person_id is not null loop
    perform app.notify(p_gym, r.person_id, p_kind, p_title, p_body, p_url, array['app']);
    n := n + 1;
  end loop;
  return n;
end $$;

/*
 * One checkout for the front desk and the member app.
 *   p_items  [{ "variant": uuid, "qty": int }]
 *   p_method cash | card_on_file | new_card | terminal | account | pay_at_pickup | comp
 * Stock goes down right away (also for card payments, so two people can't buy the last
 * shirt); a card payment that fails calls store_cancel_order, which puts it back.
 * Pre-order products may go below zero: that's the count to order from the printer.
 */
create or replace function public.store_checkout(p_gym uuid, p_person uuid, p_items jsonb, p_method text, p_source text default 'pos', p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare it jsonb; v public.product_variants; pr public.products; q int; price int; total int := 0; oid uuid; num int;
        st text; any_pre boolean := false; all_pre boolean := true; desk boolean; day date; low record; tz text; nm text; payid uuid;
begin
  desk := app.is_desk(p_gym) or app.is_system();
  if p_source = 'pos' and not desk then raise exception 'Not allowed'; end if;
  if p_source = 'app' then
    if p_person is null or not app.can_act_for(p_gym, p_person) then raise exception 'Not allowed'; end if;
    if p_method not in ('account','pay_at_pickup') then return app.blocked('method', 'Pick "Charge to my account" or "Pay at pickup".', null, null); end if;
  end if;
  if p_method not in ('cash','card_on_file','new_card','terminal','account','pay_at_pickup','comp') then
    return app.blocked('method', 'Pick how they are paying.', null, null);
  end if;
  if p_method = 'comp' and not app.is_admin(p_gym) then return app.blocked('method', 'Only an owner or manager can give items away.', null, null); end if;
  if p_method in ('account','card_on_file') and p_person is null then
    return app.blocked('person', 'Pick who is buying so it goes on the right account.', null, null);
  end if;
  if p_method = 'account' and not app.rule_bool(p_gym, 'store_tab_enabled', true) then
    return app.blocked('tab', 'Charging to accounts is turned off in Store settings.', null, null);
  end if;
  if p_person is not null and not exists (select 1 from public.people where id = p_person and gym_id = p_gym and archived_at is null) then
    raise exception 'Not allowed';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return app.blocked('empty', 'Add something to the cart first.', null, null);
  end if;
  tz := app.gym_tz(p_gym);
  day := (now() at time zone tz)::date;

  -- lock and check every line first
  for it in select * from jsonb_array_elements(p_items) loop
    q := coalesce((it ->> 'qty')::int, 1);
    if q < 1 or q > 99 then return app.blocked('qty', 'Quantities go from 1 to 99.', null, null); end if;
    select * into v from public.product_variants where id = (it ->> 'variant')::uuid and gym_id = p_gym for update;
    select * into pr from public.products where id = v.product_id;
    if v.id is null or pr.id is null or not pr.is_active or not v.is_active then
      return app.blocked('gone', 'One of those items is no longer for sale. Refresh and try again.', null, null);
    end if;
    if p_source = 'app' and not pr.visible_in_app then return app.blocked('gone', pr.name || ' is sold at the front desk only.', null, null); end if;
    if p_method = 'account' and p_source = 'app' and not pr.tab_ok then
      return app.blocked('tab', pr.name || ' can''t go on your account. Pick "Pay at pickup" for it.', null, null);
    end if;
    nm := pr.name || case when v.label <> 'One size' then ' (' || v.label || ')' else '' end;
    if pr.track_stock and not pr.preorder and v.stock < q then
      return app.blocked('stock', case when v.stock <= 0 then nm || ' is sold out.' else 'Only ' || v.stock || ' left of ' || nm || '.' end, null, null);
    end if;
    any_pre := any_pre or pr.preorder;
    all_pre := all_pre and pr.preorder;
  end loop;

  st := case
    when p_method in ('card_on_file','new_card') then 'awaiting_payment'
    when p_method = 'account' then 'tab'
    when p_method = 'pay_at_pickup' then 'pickup'
    when any_pre then 'preorder'
    else 'paid' end;
  select coalesce(max(number), 1000) + 1 into num from public.orders where gym_id = p_gym;
  insert into public.orders (gym_id, number, person_id, source, status, method, note, created_by, paid_at)
  values (p_gym, num, p_person, p_source, st, p_method, nullif(trim(coalesce(p_note, '')), ''), app.uid(),
          case when p_method in ('cash','terminal','comp') then now() end)
  returning id into oid;

  for it in select * from jsonb_array_elements(p_items) loop
    q := coalesce((it ->> 'qty')::int, 1);
    select * into v from public.product_variants where id = (it ->> 'variant')::uuid;
    select * into pr from public.products where id = v.product_id;
    price := case when p_method = 'comp' then 0 else app.product_price(pr, v, day) end;
    insert into public.order_items (gym_id, order_id, product_id, variant_id, name, qty, unit_cents, preorder)
    values (p_gym, oid, pr.id, v.id, pr.name || case when v.label <> 'One size' then ' (' || v.label || ')' else '' end, q, price, pr.preorder);
    total := total + price * q;
    if pr.track_stock then
      update public.product_variants set stock = stock - q where id = v.id;
      insert into public.stock_moves (gym_id, variant_id, delta, reason, order_id, created_by) values (p_gym, v.id, -q, 'sale', oid, app.uid());
    end if;
  end loop;
  update public.orders set total_cents = total where id = oid;

  -- cash / card reader / free: the payment is recorded now (card payments are recorded by the app once Stripe confirms)
  if p_method in ('cash','terminal') and total > 0 then
    insert into public.payments (gym_id, person_id, amount_cents, status, method, description, recorded_by)
    values (p_gym, p_person, total, 'succeeded', case p_method when 'cash' then 'cash' else 'terminal' end, 'Store order #' || num, app.uid())
    returning id into payid;
    update public.orders set payment_id = payid where id = oid;
  end if;

  -- low-stock alerts (only when this sale crossed the line)
  for low in
    select pr2.name, pv.label, pv.stock, pr2.low_stock_at
    from public.order_items oi join public.product_variants pv on pv.id = oi.variant_id join public.products pr2 on pr2.id = pv.product_id
    where oi.order_id = oid and pr2.track_stock and not pr2.preorder and pv.stock <= pr2.low_stock_at and pv.stock + oi.qty > pr2.low_stock_at
  loop
    perform app.alert_staff(p_gym, 'low_stock', 'Low stock: ' || low.name || case when low.label <> 'One size' then ' (' || low.label || ')' else '' end,
      case when low.stock <= 0 then 'Sold out.' else low.stock || ' left.' end, '/admin/store?tab=products');
  end loop;

  if p_person is not null then
    perform app.log_activity(p_gym, p_person, 'system', 'Store order #' || num || ': ' || (select string_agg(qty || ' × ' || name, ', ') from public.order_items where order_id = oid)
      || ' · $' || to_char(total / 100.0, 'FM999990.00') || ' · ' || case st when 'tab' then 'on account' when 'pickup' then 'pay at pickup' when 'preorder' then 'pre-order' when 'awaiting_payment' then 'card' else 'paid' end);
  end if;
  return jsonb_build_object('ok', true, 'order_id', oid, 'number', num, 'total_cents', total, 'status', st);
end $$;

-- card payment confirmed by Stripe (called by the app with the service role)
create or replace function public.store_mark_paid(p_order uuid, p_payment uuid, p_session text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; pre boolean;
begin
  if not app.is_system() then raise exception 'Not allowed'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null then return jsonb_build_object('ok', false); end if;
  if o.status <> 'awaiting_payment' then return jsonb_build_object('ok', true, 'already', true); end if;
  select bool_or(preorder) into pre from public.order_items where order_id = o.id;
  update public.orders set status = case when pre then 'preorder' else 'paid' end, payment_id = p_payment, paid_at = now(),
    stripe_session_id = coalesce(p_session, stripe_session_id) where id = o.id;
  return jsonb_build_object('ok', true);
end $$;

-- put stock back (card declined, order cancelled, or refunded)
create or replace function public.store_cancel_order(p_order uuid, p_refund boolean default false, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; it record;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then return app.blocked('missing', 'That order no longer exists.', null, null); end if;
  if not (app.is_desk(o.gym_id) or app.is_system()) then raise exception 'Not allowed'; end if;
  if o.status in ('refunded','cancelled') then return jsonb_build_object('ok', true, 'already', true); end if;
  if p_refund and o.status not in ('paid','tab','billed','picked_up','preorder','pickup') then
    return app.blocked('state', 'Only paid or charged orders can be refunded.', null, null);
  end if;
  if o.status = 'billed' and p_refund then
    return app.blocked('billed', 'This order was already billed on a monthly store tab. Refund that payment in Billing.', null, null);
  end if;
  for it in select oi.variant_id, oi.qty from public.order_items oi join public.products p on p.id = oi.product_id
            where oi.order_id = o.id and oi.variant_id is not null and p.track_stock loop
    update public.product_variants set stock = stock + it.qty where id = it.variant_id;
    insert into public.stock_moves (gym_id, variant_id, delta, reason, order_id, note, created_by)
    values (o.gym_id, it.variant_id, it.qty, case when p_refund then 'refund' else 'cancel' end, o.id, p_reason, app.uid());
  end loop;
  update public.orders set status = case when p_refund then 'refunded' else 'cancelled' end,
    refunded_at = case when p_refund then now() end, note = coalesce(note || ' · ', '') || coalesce(p_reason, '') where id = o.id;
  return jsonb_build_object('ok', true);
end $$;

-- member picked the order up at the desk (and paid, if it was "pay at pickup")
create or replace function public.store_pickup(p_order uuid, p_method text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; pid uuid;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then return app.blocked('missing', 'That order no longer exists.', null, null); end if;
  if not app.is_desk(o.gym_id) then raise exception 'Not allowed'; end if;
  if o.status = 'pickup' then
    if coalesce(p_method, '') not in ('cash','terminal','account') then
      return app.blocked('method', 'This order is "pay at pickup". Pick how they paid.', null, null);
    end if;
    if p_method = 'account' then
      update public.orders set status = 'tab', method = 'account', picked_up_at = now() where id = o.id;
      return jsonb_build_object('ok', true);
    end if;
    insert into public.payments (gym_id, person_id, amount_cents, status, method, description, recorded_by)
    values (o.gym_id, o.person_id, o.total_cents, 'succeeded', p_method, 'Store order #' || o.number, app.uid()) returning id into pid;
    update public.orders set status = 'picked_up', method = p_method, payment_id = pid, paid_at = now(), picked_up_at = now() where id = o.id;
    return jsonb_build_object('ok', true);
  end if;
  if o.status in ('paid','preorder','tab','billed') then
    update public.orders set picked_up_at = now(), status = case when o.status in ('paid','preorder') then 'picked_up' else o.status end where id = o.id;
    return jsonb_build_object('ok', true);
  end if;
  return app.blocked('state', 'This order can''t be marked picked up.', null, null);
end $$;

-- count / restock a variant
create or replace function public.store_adjust_stock(p_variant uuid, p_delta int, p_reason text default 'restock', p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.product_variants;
begin
  select * into v from public.product_variants where id = p_variant for update;
  if v.id is null or not app.is_desk(v.gym_id) then raise exception 'Not allowed'; end if;
  if p_reason not in ('restock','adjust','count') then p_reason := 'adjust'; end if;
  if p_reason = 'count' then p_delta := p_delta - v.stock; end if;   -- p_delta is the counted number
  if p_delta = 0 then return jsonb_build_object('ok', true, 'stock', v.stock); end if;
  update public.product_variants set stock = stock + p_delta where id = v.id returning stock into v.stock;
  insert into public.stock_moves (gym_id, variant_id, delta, reason, note, created_by) values (v.gym_id, v.id, p_delta, p_reason, p_note, app.uid());
  return jsonb_build_object('ok', true, 'stock', v.stock);
end $$;

/*
 * Monthly store tabs: everything "charged to my account" last month becomes one pending
 * payment per payer (the household payer for kids). The app charges it to the card on
 * file when Stripe is connected; until then it shows as pending in Billing.
 */
create or replace function public.bill_store_tabs(p_gym uuid, p_through date default null)
returns int language plpgsql security definer set search_path = public as $$
declare r record; pid uuid; n int := 0; tz text; cutoff timestamptz;
begin
  if not (app.is_admin(p_gym) or app.is_system()) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(p_gym);
  cutoff := (coalesce(p_through, date_trunc('month', (now() at time zone tz))::date - 1) + 1)::timestamp at time zone tz;
  for r in
    select coalesce(h.payer_person_id, o.person_id) as payer, sum(o.total_cents)::int as cents, array_agg(o.id) as ids, count(*) as cnt
    from public.orders o join public.people p on p.id = o.person_id left join public.households h on h.id = p.household_id
    where o.gym_id = p_gym and o.status = 'tab' and o.created_at < cutoff
    group by 1
  loop
    if r.cents > 0 then
      insert into public.payments (gym_id, person_id, amount_cents, status, method, description, recorded_by)
      values (p_gym, r.payer, r.cents, 'pending', 'card', 'Store tab (' || r.cnt || ' order' || case when r.cnt = 1 then '' else 's' end || ')', app.uid())
      returning id into pid;
    else pid := null; end if;
    update public.orders set status = 'billed', billed_at = now(), payment_id = pid where id = any(r.ids);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- YOUTH PROGRAM: age-track classes, assessments, progress reports
-- ---------------------------------------------------------------------
alter table public.class_templates add column if not exists min_age int check (min_age is null or min_age between 1 and 99);
alter table public.class_templates add column if not exists max_age int check (max_age is null or max_age between 1 and 99);
alter table public.class_sessions  add column if not exists min_age int check (min_age is null or min_age between 1 and 99);
alter table public.class_sessions  add column if not exists max_age int check (max_age is null or max_age between 1 and 99);

-- sessions take their ages from the template (on create, and when the template changes)
create or replace function app.session_ages() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.template_id is not null and new.min_age is null and new.max_age is null then
    select t.min_age, t.max_age into new.min_age, new.max_age from public.class_templates t where t.id = new.template_id;
  end if;
  return new;
end $$;
drop trigger if exists class_sessions_ages on public.class_sessions;
create trigger class_sessions_ages before insert on public.class_sessions for each row execute function app.session_ages();

create or replace function app.template_ages() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.min_age is distinct from old.min_age or new.max_age is distinct from old.max_age then
    update public.class_sessions set min_age = new.min_age, max_age = new.max_age
     where template_id = new.id and starts_at > now() and not is_modified;
  end if;
  return new;
end $$;
drop trigger if exists class_templates_ages on public.class_templates;
create trigger class_templates_ages after update on public.class_templates for each row execute function app.template_ages();

create or replace function app.age_on(p_birthday date, p_day date) returns int
language sql immutable as $$ select extract(year from age(p_day, p_birthday))::int $$;

create or replace function app.age_label(p_min int, p_max int) returns text
language sql immutable as $$
  select case when p_min is not null and p_max is not null then 'ages ' || p_min || '–' || p_max
              when p_min is not null then 'ages ' || p_min || '+'
              when p_max is not null then 'ages ' || p_max || ' and under' end
$$;

-- the age rule on its own, so the schedule can grey out classes a kid can't take
create or replace function app.age_block(s public.class_sessions, p public.people) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a int; who text;
begin
  if s.min_age is null and s.max_age is null then return null; end if;
  who := case when p.user_id = app.uid() then 'You' else coalesce(p.preferred_name, p.first_name) end;
  if p.birthday is null then
    return app.blocked('age_unknown', case when who = 'You' then 'This class is for ' || app.age_label(s.min_age, s.max_age) || '. Add your birthday in Account first.'
      else 'This class is for ' || app.age_label(s.min_age, s.max_age) || '. Add ' || who || '''s birthday first (Account > Family).' end,
      'Add birthday', '/app/account');
  end if;
  a := app.age_on(p.birthday, s.local_date);
  if (s.min_age is not null and a < s.min_age) or (s.max_age is not null and a > s.max_age) then
    return app.blocked('age', case when who = 'You' then 'This class is for ' || app.age_label(s.min_age, s.max_age) || '.'
      else who || ' is ' || a || '. This class is for ' || app.age_label(s.min_age, s.max_age) || '.' end,
      'See youth classes', '/app/schedule?program=youth');
  end if;
  return null;
end $$;

-- assessments are booked like other appointments
alter table public.resources drop constraint if exists resources_kind_check;
alter table public.resources add constraint resources_kind_check check (kind in ('recovery','pt','intro','assessment'));

-- athlete test results (sprint, jumps, ...) per test day
create table if not exists public.athlete_tests (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  person_id   uuid not null references public.people(id) on delete cascade,
  tested_on   date not null,
  block       text,                                  -- e.g. "Winter block 1"
  results     jsonb not null default '{}'::jsonb,    -- { "sprint_10yd": 2.05, "vertical_in": 14.5, ... }
  notes       text,
  entered_by  uuid,
  is_sample   boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (person_id, tested_on)
);
create index if not exists athlete_tests_person on public.athlete_tests (person_id, tested_on);
alter table public.athlete_tests enable row level security;
drop policy if exists at_staff on public.athlete_tests;
create policy at_staff on public.athlete_tests for all using (app.is_staff(gym_id)) with check (app.is_staff(gym_id));
drop policy if exists at_family on public.athlete_tests;
create policy at_family on public.athlete_tests for select using (person_id in (select app.my_person_ids()));

alter table public.people add column if not exists report_token text;
create unique index if not exists people_report_token on public.people (report_token) where report_token is not null;

-- shareable parent report link (anyone with the link can view; the token can be reset)
create or replace function public.athlete_report_link(p_person uuid, p_reset boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare p public.people; t text;
begin
  select * into p from public.people where id = p_person;
  if p.id is null or not (app.is_staff(p.gym_id) or p.id in (select app.my_person_ids())) then raise exception 'Not allowed'; end if;
  t := p.report_token;
  if t is null or p_reset then
    t := left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 32);
    update public.people set report_token = t where id = p.id;
  end if;
  return t;
end $$;

create or replace function public.athlete_report(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name,
    'first_name', coalesce(p.preferred_name, p.first_name),
    'age', case when p.birthday is not null then app.age_on(p.birthday, current_date) end,
    'gym', coalesce(s.brand ->> 'name', g.name), 'logo', s.brand ->> 'logo_url', 'accent', s.brand ->> 'accent_color',
    'tests', coalesce((select jsonb_agg(jsonb_build_object('tested_on', t.tested_on, 'block', t.block, 'results', t.results, 'notes', t.notes) order by t.tested_on)
                       from public.athlete_tests t where t.person_id = p.id), '[]'::jsonb),
    'attended_8wk', (select count(*) from public.bookings b join public.class_sessions cs on cs.id = b.session_id
                      where b.person_id = p.id and b.status = 'attended' and cs.starts_at > now() - interval '56 days'),
    'tests_config', coalesce(s.rules -> 'youth_tests', 'null'::jsonb))
  from public.people p join public.gyms g on g.id = p.gym_id join public.gym_settings s on s.gym_id = p.gym_id
  where p.report_token = p_token and p_token is not null and length(p_token) >= 16 and p.archived_at is null
$$;

-- ---------------------------------------------------------------------
-- WORKOUTS: programming, scores, leaderboards, PRs, benchmarks, lifts
-- ---------------------------------------------------------------------
create table if not exists public.workouts (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  program_key   text not null,
  day           date not null,
  title         text,
  -- [{ "kind": "warmup|strength|skill|wod|cooldown|other", "title": "", "body": "", "score": "none|time|rounds_reps|load|reps",
  --    "lift": "back_squat", "reps": 5, "cap_min": 12, "scaling": "" }]
  sections      jsonb not null default '[]'::jsonb,
  benchmark     text,                         -- e.g. "Fran", "Foundations 7-min": scores compare across dates
  is_published  boolean not null default true,
  visible_from  timestamptz,                  -- null = the evening before (rule workout_release_hour)
  created_by    uuid,
  is_sample     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (gym_id, program_key, day)
);
create index if not exists workouts_gym_day on public.workouts (gym_id, day);

create table if not exists public.workout_notes (       -- coach-only notes, kept apart so members can't read them
  workout_id  uuid primary key references public.workouts(id) on delete cascade,
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  notes       text not null default ''
);

create table if not exists public.workout_scores (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null references public.gyms(id) on delete cascade,
  workout_id   uuid not null references public.workouts(id) on delete cascade,
  section      int not null default 0,
  person_id    uuid not null references public.people(id) on delete cascade,
  score_type   text not null check (score_type in ('time','rounds_reps','load','reps')),
  value        numeric not null,              -- seconds | rounds*1000+reps | lb | reps
  display      text not null,
  division     text not null default 'rx' check (division in ('rx','scaled','foundations')),
  note         text,
  is_pr        boolean not null default false,
  prev_display text,
  is_sample    boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (workout_id, section, person_id)
);
create index if not exists workout_scores_person on public.workout_scores (person_id, created_at desc);

create table if not exists public.lift_logs (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null references public.gyms(id) on delete cascade,
  person_id    uuid not null references public.people(id) on delete cascade,
  lift         text not null,                 -- snatch, clean_and_jerk, clean, jerk, front_squat, back_squat, deadlift, ...
  reps         int not null default 1 check (reps between 1 and 20),
  weight_lb    numeric not null check (weight_lb > 0 and weight_lb < 2000),
  on_date      date not null,
  note         text,
  is_pr        boolean not null default false,
  score_id     uuid references public.workout_scores(id) on delete cascade,
  is_sample    boolean not null default false,
  created_at   timestamptz not null default now()
);
create index if not exists lift_logs_person on public.lift_logs (person_id, lift, reps, weight_lb desc);

alter table public.workouts enable row level security;
alter table public.workout_notes enable row level security;
alter table public.workout_scores enable row level security;
alter table public.lift_logs enable row level security;

create or replace function app.workout_visible(w public.workouts) returns boolean
language sql stable security definer set search_path = public as $$
  select w.is_published and now() >= coalesce(w.visible_from,
    ((w.day - 1)::timestamp + make_interval(hours => app.rule_num(w.gym_id, 'workout_release_hour', 18)::int)) at time zone app.gym_tz(w.gym_id))
$$;

drop policy if exists workouts_staff on public.workouts;
create policy workouts_staff on public.workouts for all using (app.is_staff(gym_id)) with check (app.is_staff(gym_id));
drop policy if exists workouts_members on public.workouts;
create policy workouts_members on public.workouts for select using (app.in_gym(gym_id) and app.workout_visible(workouts));
drop policy if exists wnotes_staff on public.workout_notes;
create policy wnotes_staff on public.workout_notes for all using (app.is_staff(gym_id)) with check (app.is_staff(gym_id));
drop policy if exists wscores_read on public.workout_scores;
create policy wscores_read on public.workout_scores for select using (app.is_staff(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists wscores_delete on public.workout_scores;
create policy wscores_delete on public.workout_scores for delete using (app.is_staff(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists lifts_read on public.lift_logs;
create policy lifts_read on public.lift_logs for select using (app.is_staff(gym_id) or person_id in (select app.my_person_ids()));
drop policy if exists lifts_delete on public.lift_logs;
create policy lifts_delete on public.lift_logs for delete using (app.is_staff(gym_id) or person_id in (select app.my_person_ids()));

drop trigger if exists workouts_touch on public.workouts;
create trigger workouts_touch before update on public.workouts for each row execute function app.touch();

-- best earlier lift for (person, lift, reps), ignoring one log
create or replace function app.best_lift(p_person uuid, p_lift text, p_reps int, p_skip uuid default null) returns numeric
language sql stable security definer set search_path = public as $$
  select max(weight_lb) from public.lift_logs where person_id = p_person and lift = p_lift and reps = p_reps and id is distinct from p_skip
$$;

create or replace function public.log_lift(p_person uuid, p_lift text, p_reps int, p_weight numeric, p_date date default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.people; prev numeric; lid uuid; pr boolean;
begin
  select * into p from public.people where id = p_person;
  if p.id is null or not app.can_act_for(p.gym_id, p_person) then raise exception 'Not allowed'; end if;
  if coalesce(p_weight, 0) <= 0 or p_weight >= 2000 then return app.blocked('weight', 'Enter the weight in pounds.', null, null); end if;
  if coalesce(p_reps, 0) not between 1 and 20 then return app.blocked('reps', 'Reps go from 1 to 20.', null, null); end if;
  prev := app.best_lift(p_person, p_lift, p_reps);
  pr := prev is null or p_weight > prev;
  insert into public.lift_logs (gym_id, person_id, lift, reps, weight_lb, on_date, note, is_pr)
  values (p.gym_id, p_person, p_lift, p_reps, p_weight, coalesce(p_date, (now() at time zone app.gym_tz(p.gym_id))::date), nullif(trim(coalesce(p_note, '')), ''), pr and prev is not null)
  returning id into lid;
  return jsonb_build_object('ok', true, 'id', lid, 'is_pr', pr and prev is not null, 'first', prev is null, 'previous', prev);
end $$;

/*
 * Log (or change) a score. PRs:
 *  - a section with "lift" (load): best earlier lift at the same reps
 *  - a benchmark workout: best earlier score on the same benchmark, same division
 *  - time: lower is better; everything else: higher is better
 */
create or replace function public.log_score(p_workout uuid, p_section int, p_person uuid, p_value numeric, p_display text,
                                            p_division text default 'rx', p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w public.workouts; p public.people; sec jsonb; st text; v_lift text; v_reps int; prev numeric; prev_disp text; better boolean;
        sid uuid; first boolean := false; pr boolean := false; today date;
begin
  select * into w from public.workouts where id = p_workout;
  if w.id is null then return app.blocked('missing', 'That workout is gone.', null, null); end if;
  select * into p from public.people where id = p_person and gym_id = w.gym_id;
  if p.id is null or not app.can_act_for(w.gym_id, p_person) then raise exception 'Not allowed'; end if;
  if not app.is_staff(w.gym_id) and not app.workout_visible(w) then return app.blocked('hidden', 'This workout isn''t posted yet.', null, null); end if;
  today := (now() at time zone app.gym_tz(w.gym_id))::date;
  if w.day > today + 1 then return app.blocked('future', 'You can log this on the day.', null, null); end if;
  sec := w.sections -> p_section;
  st := sec ->> 'score';
  if sec is null or coalesce(st, 'none') not in ('time','rounds_reps','load','reps') then return app.blocked('noscore', 'That part isn''t scored.', null, null); end if;
  if p_value is null or p_value < 0 then return app.blocked('value', 'Enter your score.', null, null); end if;
  if p_division not in ('rx','scaled','foundations') then p_division := 'rx'; end if;
  v_lift := nullif(sec ->> 'lift', '');
  v_reps := coalesce(nullif(sec ->> 'reps', '')::int, 1);

  if v_lift is not null and st = 'load' then
    select ll.weight_lb into prev from public.lift_logs ll
      where ll.person_id = p_person and ll.lift = v_lift and ll.reps = v_reps
        and ll.score_id is distinct from coalesce((select id from public.workout_scores where workout_id = w.id and section = p_section and person_id = p_person), '00000000-0000-0000-0000-000000000000'::uuid)
      order by ll.weight_lb desc limit 1;
    prev_disp := case when prev is not null then trim(to_char(prev, 'FM9990.##')) || ' lb' end;
  elsif w.benchmark is not null then
    select ws.value, ws.display into prev, prev_disp from public.workout_scores ws join public.workouts w2 on w2.id = ws.workout_id
      where ws.person_id = p_person and w2.gym_id = w.gym_id and lower(w2.benchmark) = lower(w.benchmark) and w2.id <> w.id
        and ws.score_type = st and ws.division = p_division
      order by case when st = 'time' then ws.value end asc nulls last, case when st <> 'time' then ws.value end desc nulls last limit 1;
  end if;
  if v_lift is not null or w.benchmark is not null then
    first := prev is null;
    better := prev is not null and case when st = 'time' then p_value < prev else p_value > prev end;
    pr := coalesce(better, false);
  end if;

  insert into public.workout_scores (gym_id, workout_id, section, person_id, score_type, value, display, division, note, is_pr, prev_display)
  values (w.gym_id, w.id, p_section, p_person, st, p_value, p_display, p_division, nullif(trim(coalesce(p_note, '')), ''), pr, prev_disp)
  on conflict (workout_id, section, person_id) do update set value = excluded.value, display = excluded.display, division = excluded.division,
    note = excluded.note, is_pr = excluded.is_pr, prev_display = excluded.prev_display, updated_at = now()
  returning id into sid;

  if v_lift is not null and st = 'load' then
    delete from public.lift_logs where score_id = sid;
    insert into public.lift_logs (gym_id, person_id, lift, reps, weight_lb, on_date, is_pr, score_id, note)
    values (w.gym_id, p_person, v_lift, v_reps, p_value, least(w.day, today), pr, sid, 'From ' || coalesce(w.title, 'the workout'));
  end if;
  return jsonb_build_object('ok', true, 'id', sid, 'is_pr', pr, 'first', first, 'previous', prev_disp);
end $$;

-- class / day leaderboard: first name + last initial only
create or replace function public.workout_leaderboard(p_workout uuid, p_section int, p_session uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare w public.workouts; st text; out jsonb;
begin
  select * into w from public.workouts where id = p_workout;
  if w.id is null or not app.in_gym(w.gym_id) then raise exception 'Not allowed'; end if;
  if not app.is_staff(w.gym_id) and not app.workout_visible(w) then return '[]'::jsonb; end if;
  st := w.sections -> p_section ->> 'score';
  select coalesce(jsonb_agg(x.r order by x.div_rank, x.sort_val), '[]'::jsonb) into out from (
    select jsonb_build_object('person_id', ws.person_id, 'name', coalesce(p.preferred_name, p.first_name) || ' ' || left(p.last_name, 1) || '.',
             'photo', case when p.roster_photo then p.photo_url end, 'display', ws.display, 'division', ws.division, 'is_pr', ws.is_pr,
             'note', ws.note, 'me', ws.person_id in (select app.my_person_ids())) as r,
           case ws.division when 'rx' then 0 when 'scaled' then 1 else 2 end as div_rank,
           case when st = 'time' then ws.value else -ws.value end as sort_val
    from public.workout_scores ws join public.people p on p.id = ws.person_id
    where ws.workout_id = w.id and ws.section = p_section and p.archived_at is null
      and (p_session is null or ws.person_id in (select b.person_id from public.bookings b where b.session_id = p_session and b.status in ('booked','attended')))
  ) x;
  return out;
end $$;

-- ---------------------------------------------------------------------
-- COMMUNITY: birthday / milestone shout-outs (opt-in), roster photos
-- ---------------------------------------------------------------------
alter table public.people add column if not exists shoutouts_opt_in boolean not null default false;
alter table public.people add column if not exists roster_photo boolean not null default true;

create or replace function public.member_shoutouts(p_gym uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tz text; today date; out jsonb;
begin
  if not app.in_gym(p_gym) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(p_gym);
  today := (now() at time zone tz)::date;
  with opted as (
    select p.* from public.people p
    where p.gym_id = p_gym and p.shoutouts_opt_in and p.archived_at is null and p.status in ('active','trial','frozen','past_due')
  ), bdays as (
    select o.id, coalesce(o.preferred_name, o.first_name) || ' ' || left(o.last_name, 1) || '.' as name, o.photo_url, d::date as next_bday
    from opted o cross join generate_series(today - 1, today + 6, interval '1 day') d
    where o.birthday is not null and extract(month from o.birthday) = extract(month from d) and extract(day from o.birthday) = extract(day from d)
  ), visits as (
    select o.id, coalesce(o.preferred_name, o.first_name) || ' ' || left(o.last_name, 1) || '.' as name, o.photo_url,
      (select count(*) from public.check_ins c where c.person_id = o.id) as total,
      (select count(*) from public.check_ins c where c.person_id = o.id and c.checked_in_at < now() - interval '7 days') as before
    from opted o
  )
  select coalesce(jsonb_agg(x order by x ->> 'sort'), '[]'::jsonb) into out from (
    select jsonb_build_object('kind', 'birthday', 'name', b.name, 'photo', b.photo_url,
      'text', case when b.next_bday = today then 'Happy birthday, ' || b.name || '!' else 'Birthday ' || to_char(b.next_bday, 'FMDay') || ': ' || b.name end,
      'sort', '0' || to_char(b.next_bday, 'YYYYMMDD')) as x
    from bdays b
    union all
    select jsonb_build_object('kind', 'milestone', 'name', v.name, 'photo', v.photo_url,
      'text', v.name || ' hit ' || m.n || ' classes!', 'sort', '1' || lpad((10000 - m.n)::text, 5, '0'))
    from visits v cross join (values (25), (50), (100), (250), (500), (750), (1000), (1500), (2000)) m(n)
    where v.before < m.n and v.total >= m.n
  ) s;
  return out;
end $$;

-- ---------------------------------------------------------------------
-- PUBLIC PAGES: schedule widget, pricing, programs (no sign-in)
-- ---------------------------------------------------------------------
create or replace function public.public_schedule(p_slug text, p_from date default null, p_days int default 7)
returns jsonb language sql stable security definer set search_path = public as $$
  with g as (select g.id, g.slug, coalesce(s.brand ->> 'name', g.name) as name, s.brand, s.programs, coalesce(s.contact ->> 'timezone', 'America/Los_Angeles') as tz
             from public.gyms g join public.gym_settings s on s.gym_id = g.id where g.slug = p_slug),
       d as (select coalesce(p_from, (now() at time zone g.tz)::date) as d0, least(greatest(coalesce(p_days, 7), 1), 14) as n from g)
  select jsonb_build_object(
    'gym', jsonb_build_object('name', g.name, 'slug', g.slug, 'accent', g.brand ->> 'accent_color', 'logo', g.brand ->> 'logo_url', 'tz', g.tz),
    'from', d.d0, 'days', d.n,
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object('id', cs.id, 'name', cs.name, 'program', cs.program_key, 'day', cs.local_date,
               'starts_at', cs.starts_at, 'ends_at', cs.ends_at, 'room', cs.room,
               'coach', (select string_agg(coalesce(p.preferred_name, p.first_name), ' & ') from public.people p where p.id = any(cs.coach_ids)),
               'spots_left', greatest(cs.capacity - cs.booked_count, 0), 'ages', app.age_label(cs.min_age, cs.max_age))
             order by cs.starts_at)
      from public.class_sessions cs
      where cs.gym_id = g.id and cs.status = 'scheduled' and cs.local_date >= d.d0 and cs.local_date < d.d0 + d.n
        and cs.program_key not in ('pt','recovery')
        and coalesce((select (e ->> 'enabled')::boolean from jsonb_array_elements(g.programs) e where e ->> 'key' = cs.program_key limit 1), true)
    ), '[]'::jsonb))
  from g, d
$$;

create or replace function public.public_offer(p_slug text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'gym', jsonb_build_object('name', coalesce(s.brand ->> 'name', g.name), 'slug', g.slug, 'accent', s.brand ->> 'accent_color', 'logo', s.brand ->> 'logo_url',
                              'phone', s.contact ->> 'phone', 'address', s.contact ->> 'address', 'city', s.contact ->> 'city'),
    'programs', coalesce((select jsonb_agg(e) from jsonb_array_elements(s.programs) e where coalesce((e ->> 'enabled')::boolean, true) or coalesce((e ->> 'coming_soon')::boolean, false)), '[]'::jsonb),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('name', pl.name, 'kind', pl.kind, 'price_cents', pl.price_cents, 'interval', pl.interval,
                        'sessions_per_week', pl.sessions_per_week, 'pack_size', pl.pack_size, 'description', pl.description,
                        'signup_fee_cents', pl.signup_fee_cents, 'contract_months', pl.contract_months, 'programs', pl.allowed_programs) order by pl.sort_order, pl.price_cents)
                       from public.plans pl where pl.gym_id = g.id and pl.is_active and pl.visible_online), '[]'::jsonb))
  from public.gyms g join public.gym_settings s on s.gym_id = g.id where g.slug = p_slug
$$;

-- ---------------------------------------------------------------------
-- NUTRITION placeholder add-on (hidden until the owner turns the program on)
-- ---------------------------------------------------------------------
create or replace function app.ensure_nutrition_plan(p_gym uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.plans (gym_id, name, kind, price_cents, interval, is_active, visible_online, description, allowed_programs)
  values (p_gym, 'Nutrition coaching (add-on)', 'addon', 0, 'month', false, false,
          'Coming soon. Set the price and turn it on when the new nutrition program launches.', array['nutrition'])
  on conflict (gym_id, name) do nothing
$$;
select app.ensure_nutrition_plan(id) from public.gyms;

-- ---------------------------------------------------------------------
-- SAMPLE DATA for Phase 7 (marked is_sample; "Wipe sample data" removes it)
-- ---------------------------------------------------------------------
create or replace function public.seed_sample_phase7(p_gym uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare tz text; today date; pid uuid; coaches uuid[]; adults uuid[]; kids record; w uuid; d int; i int; a uuid; n int := 0;
        bench uuid; lifts text[] := array['back_squat','deadlift','clean','snatch','front_squat','clean_and_jerk']; base numeric;
begin
  if not (app.is_owner(p_gym) or app.is_system()) then raise exception 'Not allowed'; end if;
  if exists (select 1 from public.products where gym_id = p_gym and is_sample) then return jsonb_build_object('skipped', true); end if;
  tz := app.gym_tz(p_gym);
  today := (now() at time zone tz)::date;
  select array_agg(id order by first_name) into coaches from public.people where gym_id = p_gym and is_sample and 'coach' = any(tags);
  select array_agg(id order by first_name) into adults from public.people
    where gym_id = p_gym and is_sample and household_role = 'adult' and status = 'active' and not ('coach' = any(tags));

  -- store ------------------------------------------------------------
  insert into public.products (gym_id, name, category, description, price_cents, low_stock_at, sort_order, is_sample)
  values (p_gym, 'Gym tee', 'apparel', 'Soft tri-blend tee with the gym name on the front.', 2800, 3, 1, true) returning id into pid;
  insert into public.product_variants (gym_id, product_id, label, size, stock, sort_order) values
    (p_gym, pid, 'S', 'S', 6, 1), (p_gym, pid, 'M', 'M', 8, 2), (p_gym, pid, 'L', 'L', 8, 3), (p_gym, pid, 'XL', 'XL', 4, 4);
  insert into public.products (gym_id, name, category, description, price_cents, preorder, preorder_note, sort_order, is_sample)
  values (p_gym, 'New year hoodie (pre-order)', 'apparel', 'Heavyweight hoodie from the new drop.', 5500, true, 'Ships the week of Jan 12', 2, true) returning id into pid;
  insert into public.product_variants (gym_id, product_id, label, size, stock, sort_order) values
    (p_gym, pid, 'S', 'S', 0, 1), (p_gym, pid, 'M', 'M', 0, 2), (p_gym, pid, 'L', 'L', 0, 3), (p_gym, pid, 'XL', 'XL', 0, 4);
  insert into public.products (gym_id, name, category, price_cents, tab_ok, low_stock_at, sort_order, is_sample)
  values (p_gym, 'Electrolyte drink', 'drinks', 350, true, 6, 3, true) returning id into pid;
  insert into public.product_variants (gym_id, product_id, stock) values (p_gym, pid, 24);
  insert into public.products (gym_id, name, category, price_cents, tab_ok, low_stock_at, sort_order, is_sample)
  values (p_gym, 'Protein bar', 'snacks', 300, true, 4, 4, true) returning id into pid;
  insert into public.product_variants (gym_id, product_id, stock) values (p_gym, pid, 3);
  insert into public.products (gym_id, name, category, price_cents, sale_price_cents, sale_ends_on, sort_order, is_sample)
  values (p_gym, 'Lifting straps', 'gear', 1800, 1500, today + 14, 5, true) returning id into pid;
  insert into public.product_variants (gym_id, product_id, stock) values (p_gym, pid, 5);

  -- youth: age tracks + assessment ----------------------------------
  update public.class_templates set min_age = 12, max_age = 14 where gym_id = p_gym and is_sample and program_key = 'youth' and name like '%12%14%';
  update public.class_sessions  set min_age = 12, max_age = 14 where gym_id = p_gym and is_sample and program_key = 'youth' and name like '%12%14%';
  insert into public.class_templates (gym_id, program_key, name, weekday, start_time, duration_min, capacity, room, coach_ids, starts_on, min_age, max_age, is_sample)
  select p_gym, 'youth', x.n, x.wd, x.t::time, 45, 12, 'Turf', case when coaches[4] is not null then array[coaches[4]] else '{}'::uuid[] end, today - 21, x.lo, x.hi, true
  from (values ('Youth Athletes 7–11', 2, '15:45', 7, 11), ('Youth Athletes 7–11', 4, '15:45', 7, 11),
               ('Youth Athletes 15–18', 2, '17:00', 15, 18), ('Youth Athletes 15–18', 4, '17:00', 15, 18)) x(n, wd, t, lo, hi);
  perform public.generate_sessions(p_gym);
  insert into public.resources (gym_id, kind, name, description, staff_person_id, slot_minutes, min_notice_minutes, max_per_day, hours, sort_order, is_sample)
  values (p_gym, 'assessment', 'Youth athlete assessment', '30 minutes: sprint, jumps and movement screen. Results go on the parent report.',
          coaches[4], 30, 120, 1, '{"tue":[["15:00","15:45"]],"thu":[["15:00","15:45"]],"sat":[["10:00","12:00"]]}'::jsonb, 9, true);

  for kids in select id, row_number() over (order by birthday desc) as k from public.people
              where gym_id = p_gym and is_sample and household_role = 'child' and birthday is not null loop
    insert into public.athlete_tests (gym_id, person_id, tested_on, block, results, notes, is_sample) values
      (p_gym, kids.id, today - 56, 'Fall block', jsonb_build_object('sprint_10yd', 2.35 - kids.k * 0.08, 'sprint_40yd', 6.9 - kids.k * 0.3,
         'vertical_in', 11 + kids.k * 2, 'broad_jump_in', 58 + kids.k * 8, 'pro_agility', 5.9 - kids.k * 0.15, 'pushups', 12 + kids.k * 4),
       'Baseline. Good effort; work on arm drive in the sprint.', true),
      (p_gym, kids.id, today - 4, 'Fall block', jsonb_build_object('sprint_10yd', 2.24 - kids.k * 0.08, 'sprint_40yd', 6.6 - kids.k * 0.3,
         'vertical_in', 12.5 + kids.k * 2, 'broad_jump_in', 63 + kids.k * 8, 'pro_agility', 5.6 - kids.k * 0.15, 'pushups', 16 + kids.k * 4),
       'Faster off the line and much better landings. Next block: single-leg strength.', true);
  end loop;

  -- workouts: last 12 days, today and tomorrow for CrossFit, plus a benchmark history
  for d in -12..1 loop
    insert into public.workouts (gym_id, program_key, day, title, sections, benchmark, is_sample, visible_from)
    values (p_gym, 'crossfit', today + d,
      case when d = -9 then 'Benchmark: Fran' when d = 1 then 'Back squat + short metcon' else 'Strength + conditioning' end,
      case when d = -9 then jsonb_build_array(
             jsonb_build_object('kind','warmup','title','Warm-up','body','3 rounds: 10 air squats, 5 inchworms, 10 ring rows, 200 m jog','score','none'),
             jsonb_build_object('kind','wod','title','Fran','body','21-15-9: thrusters (95/65 lb), pull-ups','score','time','cap_min',10,
                                'scaling','Scaled: 65/45 lb, jumping or banded pull-ups'))
           when d % 3 = 0 then jsonb_build_array(
             jsonb_build_object('kind','warmup','title','Warm-up','body','Row 500 m, then hip and ankle mobility','score','none'),
             jsonb_build_object('kind','strength','title','Back squat 5RM','body','Build to a heavy set of 5','score','load','lift','back_squat','reps',5),
             jsonb_build_object('kind','wod','title','Metcon','body','AMRAP 12: 10 wall balls, 10 box jumps, 10 KB swings','score','rounds_reps',
                                'scaling','Scaled: lighter ball, step-ups, lighter bell'),
             jsonb_build_object('kind','cooldown','title','Cool-down','body','Easy bike 5 min + stretch','score','none'))
           when d % 3 = 1 or d % 3 = -2 then jsonb_build_array(
             jsonb_build_object('kind','warmup','title','Warm-up','body','PVC pass-throughs, burgener warm-up','score','none'),
             jsonb_build_object('kind','strength','title','Power clean 1RM','body','Work up to a heavy single','score','load','lift','clean','reps',1),
             jsonb_build_object('kind','wod','title','For time','body','5 rounds: 400 m run, 15 burpees','score','time','cap_min',25,'scaling','Scaled: 200 m run, 10 burpees'))
           else jsonb_build_array(
             jsonb_build_object('kind','warmup','title','Warm-up','body','2 rounds: 10 lunges, 10 push-ups, 10 sit-ups','score','none'),
             jsonb_build_object('kind','strength','title','Deadlift 3RM','body','Build to a heavy triple','score','load','lift','deadlift','reps',3),
             jsonb_build_object('kind','wod','title','Max reps','body','3 min max double-unders, rest 1, 3 min max cal row','score','reps','scaling','Single-unders count 1 for 2'))
      end,
      case when d = -9 then 'Fran' end, true, case when d = 1 then now() end)
    returning id into w;
    insert into public.workout_notes (workout_id, gym_id, notes) values (w, p_gym, 'Coach notes: brace cues, watch knees on the squats, keep the 6 AM class on time.');
    if d < 0 and adults is not null then
      for i in 1..least(array_length(adults, 1), 9) loop
        a := adults[i];
        if (i + d) % 4 = 0 then continue; end if;
        insert into public.workout_scores (gym_id, workout_id, section, person_id, score_type, value, display, division, is_sample, created_at)
        select p_gym, w, sx.idx - 1, a, sx.sc ->> 'score',
               v.val, v.disp, case when i % 3 = 0 then 'scaled' else 'rx' end, true, (today + d)::timestamp + time '19:00'
        from public.workouts wk cross join lateral jsonb_array_elements(wk.sections) with ordinality sx(sc, idx)
        cross join lateral (select case sx.sc ->> 'score'
                    when 'time' then 300 + i * 41 + abs(d) * 3
                    when 'load' then 135 + i * 20 + (case sx.sc ->> 'lift' when 'deadlift' then 80 when 'clean' then -40 else 0 end)
                    when 'rounds_reps' then (5 + i % 4) * 1000 + (i * 7) % 30
                    else 120 + i * 9 end as val) v0
        cross join lateral (select v0.val as val, case sx.sc ->> 'score'
                    when 'time' then (v0.val::int / 60) || ':' || lpad((v0.val::int % 60)::text, 2, '0')
                    when 'load' then v0.val::int || ' lb'
                    when 'rounds_reps' then (v0.val::int / 1000) || ' + ' || (v0.val::int % 1000)
                    else v0.val::int || ' reps' end as disp) v
        where wk.id = w and coalesce(sx.sc ->> 'score', 'none') <> 'none';
        insert into public.lift_logs (gym_id, person_id, lift, reps, weight_lb, on_date, score_id, is_sample)
        select p_gym, a, ws_sec.lift, ws_sec.reps, s2.value, today + d, s2.id, true
        from public.workout_scores s2
        cross join lateral (select (select sections from public.workouts where id = w) -> s2.section ->> 'lift' as lift,
                                   coalesce(((select sections from public.workouts where id = w) -> s2.section ->> 'reps')::int, 1) as reps) ws_sec
        where s2.workout_id = w and s2.person_id = a and s2.score_type = 'load' and ws_sec.lift is not null;
        n := n + 1;
      end loop;
    end if;
  end loop;

  -- older Fran results (60 days ago) so retests show progress, and Foundations 7-min benchmark history
  insert into public.workouts (gym_id, program_key, day, title, sections, benchmark, is_sample)
  values (p_gym, 'crossfit', today - 60, 'Benchmark: Fran',
    jsonb_build_array(jsonb_build_object('kind','wod','title','Fran','body','21-15-9: thrusters (95/65 lb), pull-ups','score','time','cap_min',10)), 'Fran', true)
  returning id into bench;
  if adults is not null then
    insert into public.workout_scores (gym_id, workout_id, section, person_id, score_type, value, display, division, is_sample, created_at)
    select p_gym, bench, 0, adults[gi], 'time', 360 + gi * 47, ((360 + gi * 47) / 60) || ':' || lpad(((360 + gi * 47) % 60)::text, 2, '0'),
           case when gi % 3 = 0 then 'scaled' else 'rx' end, true, (today - 60)::timestamp + time '19:00'
    from generate_series(1, least(array_length(adults, 1), 9)) gi;
  end if;
  insert into public.workouts (gym_id, program_key, day, title, sections, benchmark, is_sample)
  values (p_gym, 'foundations', today - 100, 'Foundations benchmark',
    jsonb_build_array(jsonb_build_object('kind','wod','title','7-minute benchmark','body','AMRAP 7: 5 air squats, 5 push-ups, 5 sit-ups, 5 med-ball cleans','score','rounds_reps',
      'scaling','Knee push-ups or incline push-ups')), 'Foundations 7-min', true)
  returning id into bench;
  if adults is not null then
    insert into public.workout_scores (gym_id, workout_id, section, person_id, score_type, value, display, division, is_sample, created_at)
    select p_gym, bench, 0, adults[gi], 'rounds_reps', (4 + gi % 3) * 1000 + gi * 3, (4 + gi % 3) || ' + ' || (gi * 3), 'foundations', true, (today - 100)::timestamp + time '18:00'
    from generate_series(1, least(array_length(adults, 1), 6)) gi;
  end if;

  -- Olympic lifting PRs for a few members
  if adults is not null then
    for i in 1..least(array_length(adults, 1), 6) loop
      base := 95 + i * 15;
      insert into public.lift_logs (gym_id, person_id, lift, reps, weight_lb, on_date, is_sample) values
        (p_gym, adults[i], 'snatch', 1, base, today - 40, true), (p_gym, adults[i], 'snatch', 1, base + 10, today - 12, true),
        (p_gym, adults[i], 'clean_and_jerk', 1, base + 40, today - 30, true), (p_gym, adults[i], 'front_squat', 1, base + 75, today - 20, true),
        (p_gym, adults[i], 'back_squat', 1, base + 110, today - 25, true), (p_gym, adults[i], 'jerk', 1, base + 45, today - 15, true);
    end loop;
    -- shout-outs: a few members opted in, one birthday this week
    update public.people set shoutouts_opt_in = true where id = any(adults[1:5]);
    update public.people set birthday = make_date(1990, extract(month from today + 2)::int, extract(day from today + 2)::int)
     where id = adults[2] and not (extract(month from today + 2) = 2 and extract(day from today + 2) = 29);
  end if;
  return jsonb_build_object('ok', true, 'scored', n);
end $$;

-- ---------------------------------------------------------------------
-- Booking: add the age check (redefined from 0006; only the age block is new)
-- ---------------------------------------------------------------------
create or replace function public.book_class(p_session uuid, p_person uuid, p_source text default 'app', p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.class_sessions; p public.people; e record; existing public.bookings; bid uuid; st text; pos int; tz text;
begin
  select * into s from public.class_sessions where id = p_session for update;   -- serialises bookings per class
  if s.id is null then return app.blocked('missing', 'That class no longer exists.', null, null); end if;
  select * into p from public.people where id = p_person and gym_id = s.gym_id and archived_at is null;
  if p.id is null or not app.can_act_for(s.gym_id, p_person) then raise exception 'Not allowed'; end if;
  if p_force and not (app.is_staff(s.gym_id) or app.is_system()) then p_force := false; end if;
  tz := app.gym_tz(s.gym_id);

  select * into existing from public.bookings where session_id = s.id and person_id = p.id;
  if existing.id is not null and existing.status in ('booked','attended') then
    return jsonb_build_object('ok', true, 'status', 'already', 'booking_id', existing.id);
  end if;
  if existing.id is not null and existing.status = 'waitlisted' and not p_force then
    select count(*) + 1 into pos from public.bookings where session_id = s.id and status = 'waitlisted' and waitlisted_at < existing.waitlisted_at;
    return jsonb_build_object('ok', true, 'status', 'waitlisted', 'booking_id', existing.id, 'position', pos);
  end if;

  -- youth age tracks (staff can override at the desk)
  if not p_force then
    if app.age_block(s, p) is not null then return app.age_block(s, p); end if;
  end if;

  select * into e from app.check_eligibility(s, p, p_force);
  if e.o_block is not null then return e.o_block; end if;

  st := case when s.booked_count < s.capacity or p_force then 'booked' else 'waitlisted' end;

  insert into public.bookings (gym_id, session_id, person_id, status, source, membership_id, credit_used, waitlisted_at, booked_by)
  values (s.gym_id, s.id, p.id, st, p_source, e.o_membership, st = 'booked' and e.o_pack,
          case when st = 'waitlisted' then now() end, app.uid())
  on conflict (session_id, person_id) do update set
    status = excluded.status, source = excluded.source, membership_id = excluded.membership_id,
    credit_used = excluded.credit_used, waitlisted_at = excluded.waitlisted_at, cancelled_at = null,
    promoted_at = null, checked_in_at = null, booked_by = excluded.booked_by
  returning id into bid;

  if st = 'booked' and e.o_pack then
    update public.memberships set classes_remaining = classes_remaining - 1 where id = e.o_membership;
  end if;

  if st = 'waitlisted' then
    select count(*) into pos from public.bookings where session_id = s.id and status = 'waitlisted';
    return jsonb_build_object('ok', true, 'status', 'waitlisted', 'booking_id', bid, 'position', pos);
  end if;
  return jsonb_build_object('ok', true, 'status', 'booked', 'booking_id', bid,
    'credits_left', case when e.o_pack then (select classes_remaining from public.memberships where id = e.o_membership) end);
end $$;

-- wipe_sample_data: also clear Phase 7 sample rows (redefined from 0007)
create or replace function public.wipe_sample_data(p_gym uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not app.is_owner(p_gym) then raise exception 'Only the owner can wipe sample data'; end if;
  perform set_config('app.skip_audit', 'on', true);
  delete from public.orders where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.products where gym_id = p_gym and is_sample;
  delete from public.workouts where gym_id = p_gym and is_sample;
  delete from public.athlete_tests where gym_id = p_gym and is_sample;
  delete from public.lift_logs where gym_id = p_gym and is_sample;
  delete from public.referral_rewards where gym_id = p_gym and (is_sample or referred_id in (select id from public.people where gym_id = p_gym and is_sample) or referrer_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.scheduled_messages where gym_id = p_gym and person_id in (select id from public.people where gym_id = p_gym and is_sample);
  delete from public.bookings where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.appointments where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.class_sessions where gym_id = p_gym and is_sample;
  delete from public.class_templates where gym_id = p_gym and is_sample;
  delete from public.resources where gym_id = p_gym and is_sample;
  update public.class_sessions set coach_ids = (select coalesce(array_agg(c), '{}') from unnest(coach_ids) c where c not in (select id from public.people where gym_id = p_gym and is_sample)) where gym_id = p_gym;
  update public.class_templates set coach_ids = (select coalesce(array_agg(c), '{}') from unnest(coach_ids) c where c not in (select id from public.people where gym_id = p_gym and is_sample)) where gym_id = p_gym;
  update public.leads set referrer_person_id = null where gym_id = p_gym and referrer_person_id in (select id from public.people where gym_id = p_gym and is_sample);
  delete from public.activities where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.waiver_signatures where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.check_ins where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.memberships where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.leads where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  update public.households set payer_person_id = null where gym_id = p_gym and payer_person_id in (select id from public.people where gym_id = p_gym and is_sample);
  update public.people set household_id = null where gym_id = p_gym and not is_sample and household_id in (select id from public.households where gym_id = p_gym and is_sample);
  delete from public.people where gym_id = p_gym and is_sample;
  get diagnostics n = row_count;
  delete from public.households where gym_id = p_gym and is_sample;
  delete from public.plans where gym_id = p_gym and is_sample and id not in (select plan_id from public.memberships where plan_id is not null);
  insert into public.audit_log (gym_id, actor, table_name, action, after)
  values (p_gym, app.uid(), 'sample_data', 'wipe', jsonb_build_object('people_removed', n));
  return jsonb_build_object('people_removed', n);
end $$;

-- ---------------------------------------------------------------------
-- Member profile: birthday (only when missing; staff fix mistakes), shout-outs, roster photo
-- ---------------------------------------------------------------------
create or replace function public.update_my_profile(p_person uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_person not in (select app.my_person_ids()) then raise exception 'Not allowed'; end if;
  update public.people set
    preferred_name     = coalesce(p_patch->>'preferred_name', preferred_name),
    phone              = coalesce(p_patch->>'phone', phone),
    address_line1      = coalesce(p_patch->>'address_line1', address_line1),
    city               = coalesce(p_patch->>'city', city),
    state              = coalesce(p_patch->>'state', state),
    postal_code        = coalesce(p_patch->>'postal_code', postal_code),
    emergency_name     = coalesce(p_patch->>'emergency_name', emergency_name),
    emergency_phone    = coalesce(p_patch->>'emergency_phone', emergency_phone),
    emergency_relation = coalesce(p_patch->>'emergency_relation', emergency_relation),
    email_opt_in       = coalesce((p_patch->>'email_opt_in')::boolean, email_opt_in),
    email_opt_in_at    = case when p_patch ? 'email_opt_in' then now() else email_opt_in_at end,
    email_opt_in_source= case when p_patch ? 'email_opt_in' then 'member_app' else email_opt_in_source end,
    sms_opt_in         = coalesce((p_patch->>'sms_opt_in')::boolean, sms_opt_in),
    sms_opt_in_at      = case when p_patch ? 'sms_opt_in' then now() else sms_opt_in_at end,
    sms_opt_in_source  = case when p_patch ? 'sms_opt_in' then 'member_app' else sms_opt_in_source end,
    birthday           = case when birthday is null and nullif(p_patch->>'birthday', '') is not null
                              and (p_patch->>'birthday')::date between date '1900-01-01' and current_date
                              then (p_patch->>'birthday')::date else birthday end,
    shoutouts_opt_in   = coalesce((p_patch->>'shoutouts_opt_in')::boolean, shoutouts_opt_in),
    roster_photo       = coalesce((p_patch->>'roster_photo')::boolean, roster_photo)
  where id = p_person;
end $$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
revoke all on public.app_keys from authenticated, anon;
grant execute on all functions in schema app to anon, authenticated, service_role;
do $$
declare f text;
begin
  foreach f in array array[
    'store_checkout(uuid, uuid, jsonb, text, text, text)', 'store_cancel_order(uuid, boolean, text)', 'store_pickup(uuid, text)',
    'store_adjust_stock(uuid, int, text, text)', 'bill_store_tabs(uuid, date)', 'athlete_report_link(uuid, boolean)',
    'log_lift(uuid, text, int, numeric, date, text)', 'log_score(uuid, int, uuid, numeric, text, text, text)',
    'workout_leaderboard(uuid, int, uuid)', 'update_my_profile(uuid, jsonb)', 'member_shoutouts(uuid)', 'seed_sample_phase7(uuid)', 'book_class(uuid, uuid, text, boolean)', 'wipe_sample_data(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;
revoke execute on function public.store_mark_paid(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.store_mark_paid(uuid, uuid, text) to service_role;
grant execute on function public.athlete_report(text) to anon, authenticated, service_role;
grant execute on function public.public_schedule(text, date, int) to anon, authenticated, service_role;
grant execute on function public.public_offer(text) to anon, authenticated, service_role;

-- sample data for gyms that already have sample people
do $$
declare g uuid;
begin
  for g in select distinct gym_id from public.people where is_sample loop
    perform public.seed_sample_phase7(g);
  end loop;
end $$;

notify pgrst, 'reload schema';
