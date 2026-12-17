-- Phase 9 platform rules: one gym can never see or change another gym's data (every table, every
-- gym function), support visits are look-only and need the owner's OK, software plans and features.
-- Runs inside a transaction that is rolled back.  Run: psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/platform.sql
begin;
set local client_min_messages = warning;

-- fingerprint of everything one gym owns, to prove a call changed nothing
create function pg_temp.gym_print(g uuid) returns text language plpgsql as $$
declare t text; h text; out text := '';
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'
             and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'gym_id' and not a.attisdropped)
           order by 1 loop
    execute format('select md5(coalesce(string_agg(x::text, ''|'' order by x::text), '''')) from public.%I x where gym_id = $1', t) using g into h;
    out := out || t || ':' || h || ';';
  end loop;
  return md5(out);
end $$;

do $$
declare
  ga uuid; gb uuid; ownerA uuid := gen_random_uuid(); ownerB uuid := gen_random_uuid(); coachB uuid := gen_random_uuid(); memberB uuid := gen_random_uuid();
  padm uuid := gen_random_uuid(); stranger uuid := gen_random_uuid(); pidB uuid; t text; who uuid; n int; failed boolean; msg text; j jsonb;
  before text; after text; f record; args text; call text; res text; tables int := 0; checked int := 0; leaks text[] := '{}';
begin
  -- on an empty database the first gym becomes the platform's own (free) gym: make one so A and B are ordinary gyms
  if not exists (select 1 from public.gyms) then
    perform app.create_gym('pz-own-gym', 'Own Gym', gen_random_uuid(), 'own@test.local', 'Oz', 'O');
  end if;
  ga := app.create_gym('pa-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Gym A', ownerA, 'a@test.local', 'Ann', 'A', 'America/New_York', 'Boston', 'MA', 'starter', 'test');
  gb := app.create_gym('pb-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Gym B', ownerB, 'b@test.local', 'Bo', 'B');
  insert into public.people (gym_id, first_name, last_name, status, tags) values (gb, 'Cy', 'Coach', 'active', array['staff']) returning id into pidB;
  insert into public.gym_users (gym_id, user_id, role, person_id) values (gb, coachB, 'coach', pidB);
  insert into public.people (gym_id, first_name, last_name, status) values (gb, 'Mo', 'Member', 'active') returning id into pidB;
  insert into public.gym_users (gym_id, user_id, role, person_id) values (gb, memberB, 'member', pidB);
  insert into public.platform_admins (user_id, email) values (padm, 'platform@test.local');

  -- 1. new gyms: time zone and city kept, a trial on the plan asked for, nobody can call create_gym from the browser
  assert (select contact ->> 'timezone' from public.gym_settings where gym_id = ga) = 'America/New_York', 'time zone not saved';
  assert (select contact ->> 'city' from public.gym_settings where gym_id = ga) = 'Boston', 'city not saved';
  assert (select plan_key || '/' || status from public.gym_accounts where gym_id = ga) = 'starter/trial', 'new gym should start a starter trial';
  assert (select trial_ends_at between now() + interval '13 days' and now() + interval '91 days' from public.gym_accounts where gym_id = ga), 'trial end date wrong';
  assert not exists (select 1 from public.platform_admins where user_id = ownerA), 'a new gym owner became a platform admin';
  failed := false;
  begin perform app.create_gym('pz-' || left(replace(gen_random_uuid()::text,'-',''), 10), 'Bad TZ', gen_random_uuid(), 'z@test.local', 'Z', 'Z', 'Mars/Olympus'); exception when others then failed := true; end;
  assert failed, 'unknown time zone accepted';
  assert not has_function_privilege('authenticated', 'public.create_gym(text,text,uuid,text,text,text,text,text,text,text,text)', 'execute'), 'browser users can create gyms directly';
  assert not has_function_privilege('anon', 'public.create_gym(text,text,uuid,text,text,text,text,text,text,text,text)', 'execute'), 'anyone can create gyms directly';

  -- give Gym A data in as many tables as the sample seeders reach (run as its owner)
  perform set_config('request.jwt.claims', json_build_object('sub', ownerA, 'role', 'authenticated')::text, true);
  perform public.seed_sample_data(ga); perform public.seed_sample_billing(ga); perform public.seed_sample_schedule(ga);
  perform public.seed_sample_leads(ga); perform public.seed_sample_comms(ga); perform public.seed_sample_staff(ga); perform public.seed_sample_phase7(ga);
  perform set_config('request.jwt.claims', '', true);
  before := pg_temp.gym_print(ga);

  -- 2. every table with a gym_id: Gym B's owner, coach and member, a signed-in stranger and the public see none of Gym A's rows and can't change them
  set local role authenticated;
  foreach who in array array[ownerB, coachB, memberB, stranger, null::uuid] loop
    if who is null then reset role; set local role anon; perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    else perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true); end if;
    for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind in ('r','v')
               and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'gym_id' and not a.attisdropped)
             order by 1 loop
      tables := tables + 1;
      begin
        execute format('select count(*) from public.%I where gym_id = $1', t) using ga into n;
      exception when insufficient_privilege then n := 0;
      end;
      if n > 0 then leaks := leaks || format('%s reads %s (%s rows)', coalesce(who::text, 'anon'), t, n); end if;
      begin
        execute format('update public.%I set gym_id = gym_id where gym_id = $1', t) using ga;
        get diagnostics n = row_count;
        if n > 0 then leaks := leaks || format('%s updates %s', coalesce(who::text, 'anon'), t); end if;
      exception when others then null;
      end;
      begin
        execute format('delete from public.%I where gym_id = $1', t) using ga;
        get diagnostics n = row_count;
        if n > 0 then leaks := leaks || format('%s deletes %s', coalesce(who::text, 'anon'), t); end if;
      exception when others then null;
      end;
    end loop;
    if who is null then reset role; set local role authenticated; end if;
  end loop;
  assert cardinality(leaks) = 0, 'cross-gym leak: ' || array_to_string(leaks[1:10], '; ');
  assert tables > 200, 'too few tables checked: ' || tables;

  -- 3. every gym function a browser user may call, pointed at Gym A by Gym B's owner: refused or empty, and nothing in Gym A changes
  perform set_config('request.jwt.claims', json_build_object('sub', ownerB, 'role', 'authenticated')::text, true);
  for f in select p.oid, p.proname, p.proargtypes::regtype[] as types, p.proargnames as names
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' and p.proargnames[1] = 'p_gym' and p.proargtypes[0] = 'uuid'::regtype
             and has_function_privilege('authenticated', p.oid, 'execute')
             and p.proname not in ('submit_lead', 'referrer_name')     -- public on purpose: the lead form and the bring-a-friend page
           order by 1 loop
    select string_agg(case when i = 0 then quote_literal(ga) || '::uuid'
             else case f.types[i + 1]::text
               when 'date' then 'current_date' when 'text' then quote_literal('x') when 'jsonb' then '''{}''::jsonb'
               when 'boolean' then 'false' when 'integer' then '1' when 'numeric' then '1'
               when 'timestamp with time zone' then 'now()' else 'null::' || f.types[i + 1]::text end end, ', ' order by i)
      into args from generate_series(0, cardinality(f.types) - 1) i;
    call := format('select public.%I(%s)::text', f.proname, args);
    checked := checked + 1;
    begin
      execute call into res;
      if res is not null and res not in ('', '[]', '{}', '0', 'null') and res !~ '^\{"?\w*"?:?\s*(0|\[\]|null)?\}$' then
        leaks := leaks || format('%s returned %s', f.proname, left(res, 80));
      end if;
    exception when others then null;   -- refused: good
    end;
  end loop;
  assert checked > 30, 'too few gym functions checked: ' || checked;
  reset role;
  after := pg_temp.gym_print(ga);
  assert before = after, 'Gym B changed something in Gym A';
  assert cardinality(leaks) = 0, 'gym function leak: ' || array_to_string(leaks[1:10], '; ');
  set local role authenticated;

  -- 4. platform tables: a gym owner sees only their own account, never settings, admins, other gyms' grants or the console
  perform set_config('request.jwt.claims', json_build_object('sub', ownerB, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.gym_accounts) = 1 and (select gym_id from public.gym_accounts) = gb, 'owner sees other gyms'' accounts';
  failed := false; begin update public.gym_accounts set status = 'comped' where gym_id = gb; get diagnostics n = row_count; failed := n = 0; exception when others then failed := true; end;
  assert failed, 'a gym owner made their own gym free';
  -- refused outright, or (on Supabase, where tables are granted to signed-in users by default) no rows through row-level security
  failed := false; begin select count(*) = 0 into failed from public.platform_settings; exception when insufficient_privilege then failed := true; end;
  assert failed, 'platform settings readable by gyms';
  -- refused outright, or (on Supabase, where tables are granted to signed-in users by default) no rows through row-level security
  failed := false; begin select count(*) = 0 into failed from public.platform_admins; exception when insufficient_privilege then failed := true; end;
  assert failed, 'platform team list readable by gyms';
  failed := false; begin perform public.platform_gyms(); exception when others then failed := true; end;
  assert failed, 'owner console list open to a gym owner';
  failed := false; begin perform public.platform_metrics(); exception when others then failed := true; end;
  assert failed, 'owner console numbers open to a gym owner';
  assert public.gym_features(ga) is null, 'gym_features shows another gym''s plan';
  assert public.is_platform_admin() = false, 'gym owner counted as platform admin';
  failed := false; begin insert into public.support_grants (gym_id, expires_at) values (gb, now() + interval '1 day'); exception when others then failed := true; end;
  assert failed, 'support grants can be written from the browser';
  assert (select count(*) from public.platform_plans where not is_public) = 0, 'hidden plans visible to gyms';

  -- 5. support visits: nothing without the owner's OK; with it, read like the owner but never write; ends when revoked or expired
  perform set_config('request.jwt.claims', json_build_object('sub', padm, 'role', 'authenticated')::text, true);
  assert public.is_platform_admin(), 'platform admin not recognised';
  assert (select count(*) from public.people where gym_id = ga) = 0, 'platform admin reads a gym without permission';
  assert (select count(*) from public.gyms where id = ga) = 1, 'platform admin should see gym names';
  assert jsonb_array_length(public.platform_gyms()) >= 2, 'console should list every gym';
  assert (public.platform_metrics() ->> 'gyms')::int >= 2, 'console metrics missing gyms';
  reset role;
  insert into public.support_grants (gym_id, granted_by, expires_at) values (ga, ownerA, now() + interval '1 day');
  before := pg_temp.gym_print(ga);
  set local role authenticated;
  assert (select count(*) from public.people where gym_id = ga) > 10, 'support visitor can''t read the gym';
  assert app.role_in(ga) = 'owner', 'support visitor should read as owner';
  assert (select count(*) from public.people where gym_id = gb) = 0, 'a grant for Gym A opened Gym B';
  failed := false; msg := '';
  begin insert into public.people (gym_id, first_name, last_name, status) values (ga, 'Sneaky', 'Support', 'lead'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg like '%read-only%', 'support visitor added a person: ' || msg;
  failed := false;
  begin update public.people set first_name = 'Changed' where gym_id = ga; exception when others then failed := true; end;
  assert failed, 'support visitor changed people';
  failed := false;
  begin delete from public.check_ins where gym_id = ga; exception when others then failed := true; end;
  assert failed or not exists (select 1 from public.check_ins where gym_id = ga), 'support visitor deleted check-ins';
  failed := false;
  begin perform public.generate_sessions(ga, current_date, current_date + 30); exception when others then failed := true; end;
  reset role;
  assert before = pg_temp.gym_print(ga), 'support visit changed the gym';
  -- someone who isn't on the platform team gets nothing from a grant
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.people where gym_id = ga) = 0, 'a grant opened the gym to a non-admin';
  -- revoked / expired grants close it again
  reset role;
  update public.support_grants set revoked_at = now() where gym_id = ga;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', padm, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.people where gym_id = ga) = 0, 'revoked grant still open';
  reset role;
  insert into public.support_grants (gym_id, granted_by, granted_at, expires_at) values (ga, ownerA, now() - interval '3 days', now() - interval '1 hour');
  set local role authenticated;
  assert (select count(*) from public.people where gym_id = ga) = 0, 'expired grant still open';
  -- the owner sees support visits to their gym in their log, not other gyms'
  reset role;
  insert into public.platform_audit (actor, actor_email, gym_id, action) values (padm, 'platform@test.local', ga, 'support_start'), (padm, 'platform@test.local', gb, 'support_start');
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', ownerA, 'role', 'authenticated')::text, true);
  assert (select count(*) from public.platform_audit where action = 'support_start') = 1, 'owner sees the wrong support visits';
  assert (select count(*) from public.support_grants) = 2, 'owner should see their own grants';

  -- 6. features: plan + per-gym switches; a comped gym has everything; paused gyms are read-only
  j := public.gym_features(ga);
  assert j -> 'features' ? 'workouts' and not (j -> 'features' ? 'store'), 'starter plan features wrong: ' || j::text;
  reset role;
  update public.gym_accounts set flags = '{"store": true, "community": false}' where gym_id = ga;
  insert into public.people (gym_id, first_name, last_name, status) values (ga, 'Real', 'Member', 'active');
  set local role authenticated;
  j := public.gym_features(ga);
  assert j -> 'features' ? 'store' and not (j -> 'features' ? 'community'), 'feature switches ignored: ' || j::text;
  j := public.gym_plan_usage(ga);
  assert (j ->> 'member_limit')::int = 75 and (j ->> 'active_members')::int = 1, 'plan usage wrong: ' || j::text;
  assert jsonb_array_length(public.gym_setup_progress(ga)) = 7, 'setup checklist should have 7 items';
  reset role;
  update public.gym_accounts set status = 'comped', flags = '{}' where gym_id = ga;
  set local role authenticated;
  j := public.gym_features(ga);
  assert jsonb_array_length(j -> 'features') = 12 and (public.gym_plan_usage(ga) ->> 'member_limit') is null, 'comped gym should have everything, no limits';
  reset role;
  update public.gym_accounts set status = 'read_only' where gym_id = ga;
  set local role authenticated;
  assert (public.gym_features(ga) ->> 'read_only')::boolean, 'read-only status not reported';
  failed := false; begin perform public.gym_plan_usage(gb); exception when others then failed := true; end;
  assert failed, 'plan usage of another gym readable';

  -- 7. the public can read open plans and the sign-up switch, nothing private
  reset role; set local role anon;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  assert (select count(*) from public.platform_plans) >= 3, 'public plans hidden from the pricing page';
  j := public.platform_public();
  assert j ? 'signups_open' and not (j ? 'platform_fee_bps') and not (j ? 'default_plan'), 'platform_public leaks: ' || j::text;
  failed := false; begin perform count(*) from public.gym_accounts; exception when insufficient_privilege then failed := true; end;
  assert failed or (select count(*) from public.gym_accounts) = 0, 'gym accounts readable by the public';
end $$;
rollback;
