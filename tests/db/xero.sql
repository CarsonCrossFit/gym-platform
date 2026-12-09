-- Xero sync rules. Runs inside a transaction that is rolled back.
-- Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/xero.sql
begin;
set local client_min_messages = warning;
do $$
declare
  g uuid; owner uuid := gen_random_uuid(); tz text := 'America/Los_Angeles'; y date; r jsonb; p uuid; ok boolean;
begin
  g := app.create_gym('t-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Test Gym', owner, 'o@test.local', 'O', 'Wner');
  y := (now() at time zone tz)::date - 1;

  -- 1. real money per day: Stripe vs cash, store split, fees and refunds; sample money and account credit left out
  insert into public.payments (gym_id, amount_cents, fee_cents, refunded_cents, status, method, created_at)
    values (g, 15000, 465, 5000, 'partially_refunded', 'card', (y + time '09:00') at time zone tz);
  insert into public.payments (gym_id, amount_cents, status, method, created_at) values (g, 2800, 'succeeded', 'cash', (y + time '23:30') at time zone tz) returning id into p;
  insert into public.orders (gym_id, number, status, method, total_cents, payment_id) values (g, 1, 'paid', 'cash', 2800, p);
  insert into public.payments (gym_id, amount_cents, status, method, is_sample, created_at) values (g, 99900, 'succeeded', 'card', true, (y + time '10:00') at time zone tz);
  insert into public.payments (gym_id, amount_cents, status, method, created_at) values (g, 1000, 'succeeded', 'credit', (y + time '10:00') at time zone tz);
  insert into public.payments (gym_id, amount_cents, status, method, created_at) values (g, 7000, 'failed', 'card', (y + time '10:00') at time zone tz);
  r := public.xero_day_totals(g, y, y);
  assert jsonb_array_length(r) = 1, r::text;
  assert (r->0->>'stripe')::int = 15000 and (r->0->>'other')::int = 2800 and (r->0->>'store')::int = 2800
     and (r->0->>'fees')::int = 465 and (r->0->>'refunds')::int = 5000 and (r->0->>'day') = y::text, r::text;

  -- 2. a payment at 11:30 PM Pacific counts on that day, not the next (gym time zone)
  r := public.xero_day_totals(g, y + 1, y + 1);
  assert jsonb_array_length(r) = 0, r::text;

  -- 3. the report (which shows sample data) still includes the sample payment and now shows store sales
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  r := public.report(g, 'accounting', y, y, '{}');
  assert (r->'tables'->0->'rows'->0->>'stripe')::int = 114900 and (r->'tables'->0->'rows'->0->>'store')::int = 2800, r::text;

  -- 4. signed-in users can't call the sync function or read tokens; they can read the sync log for their own gym
  ok := has_function_privilege('authenticated', 'public.xero_day_totals(uuid, date, date)', 'execute');
  assert not ok, 'authenticated can run xero_day_totals';
  assert not has_table_privilege('authenticated', 'public.xero_connections', 'select'), 'authenticated can read xero_connections';
  insert into public.xero_sync_days (gym_id, day, status) values (g, y, 'synced');
  set local role authenticated;
  assert (select count(*) from public.xero_sync_days where gym_id = g) = 1, 'owner cannot see the sync log';
  reset role;
end $$;
rollback;
