-- =====================================================================
-- Gym setup (first-run) and sample data
-- =====================================================================

create or replace function app.default_rules() returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'booking_window_days', 7,
    'booking_closes_minutes_before', 0,
    'cancel_cutoff_hours', 2,
    'no_show_after_minutes', 15,
    'late_cancel_fee_enabled', false,
    'late_cancel_fee_cents', 0,
    'no_show_fee_cents', 0,
    'waitlist_cutoff_minutes', 60,
    'past_due_lock_days', 7,
    'freeze_max_weeks', 8,
    'freeze_max_per_year', 2,
    'freeze_fee_cents', 0,
    'dunning_lock_day', 10,
    'dunning_cancel_day', 21,
    'foundations_required', true,
    'quiet_hours_start', '20:00',
    'quiet_hours_end', '08:00',
    'paying_member_goal', 160
  )
$$;

create or replace function app.default_programs() returns jsonb language sql immutable as $$
  select '[
    {"key":"crossfit","name":"CrossFit","enabled":true},
    {"key":"open_gym","name":"Open Gym","enabled":true},
    {"key":"oly","name":"Olympic Lifting","enabled":true,"coming_soon":true},
    {"key":"bootcamp","name":"Bootcamp","enabled":true,"coming_soon":true},
    {"key":"youth","name":"Youth Athletes","enabled":true},
    {"key":"foundations","name":"Foundations","enabled":true},
    {"key":"pt","name":"Personal Training","enabled":true},
    {"key":"nutrition","name":"Nutrition Coaching","enabled":false,"coming_soon":true},
    {"key":"recovery","name":"Recovery Room","enabled":true}
  ]'::jsonb
$$;

create or replace function app.default_hours() returns jsonb language sql immutable as $$
  select '{
    "mon":{"open":"05:00","close":"20:00","closed":false},
    "tue":{"open":"05:00","close":"20:00","closed":false},
    "wed":{"open":"05:00","close":"20:00","closed":false},
    "thu":{"open":"05:00","close":"20:00","closed":false},
    "fri":{"open":"05:00","close":"19:00","closed":false},
    "sat":{"open":"07:00","close":"12:00","closed":false},
    "sun":{"open":"08:00","close":"11:00","closed":true}
  }'::jsonb
$$;

-- Creates a gym, its settings, a first waiver and the owner's login.
-- Called by the server (service role) during first-run setup, and later by
-- the platform's sign-up flow for new gyms (Phase 9).
create or replace function app.create_gym(p_slug text, p_name text, p_owner uuid, p_owner_email text,
                                          p_first text, p_last text)
returns uuid language plpgsql security definer set search_path = public as $$
declare g uuid; pid uuid;
begin
  insert into public.gyms (slug, name) values (p_slug, p_name) returning id into g;
  insert into public.gym_settings (gym_id, brand, contact, hours, rules, programs) values (
    g,
    jsonb_build_object('name', p_name, 'short_name', p_name, 'accent_color', '#E4572E', 'tagline', 'Stronger together'),
    jsonb_build_object('timezone', 'America/Los_Angeles', 'city', 'Carson', 'state', 'CA', 'email', p_owner_email),
    app.default_hours(), app.default_rules(), app.default_programs());
  insert into public.waiver_templates (gym_id, version, title, body, is_current) values (g, 1,
    'Liability waiver and release',
    'I understand that fitness training, including CrossFit, weightlifting, running, gymnastics and conditioning, involves risk of injury. I confirm that I am in good health and have no condition that would prevent me from exercising safely, or that I have my doctor''s approval to train.' || E'\n\n' ||
    'In exchange for being allowed to train at ' || p_name || ', I voluntarily accept these risks and release the gym, its owners, coaches and staff from liability for injury, illness or loss of property arising from my participation, except where caused by gross negligence or willful misconduct.' || E'\n\n' ||
    'I agree to follow coaches'' instructions, use equipment safely and tell a coach about any injury or health change. I consent to emergency medical treatment if needed. I allow photos and video of me taken at the gym to be used for the gym''s social media unless I tell the gym otherwise in writing.' || E'\n\n' ||
    '(Placeholder wording. Have your attorney review before going live.)',
    true);
  insert into public.people (gym_id, first_name, last_name, email, status, user_id, household_role, tags)
  values (g, coalesce(nullif(p_first,''),'Owner'), coalesce(p_last,''), p_owner_email, 'active', p_owner, 'adult', array['staff'])
  returning id into pid;
  insert into public.gym_users (gym_id, user_id, role, person_id, email) values (g, p_owner, 'owner', pid, p_owner_email);
  return g;
end $$;

-- ---------------------------------------------------------------------
-- Sample data: 60 members, 20 leads, 4 coaches, families, plans,
-- memberships, 60 days of check-ins, waivers, notes. All rows are flagged
-- is_sample so "Wipe sample data" removes exactly these.
-- ---------------------------------------------------------------------
create or replace function public.seed_sample_data(p_gym uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  firsts text[] := array['Valentin','Paul','Derek','Steph','Maria','Jordan','Alexis','Chris','Danielle','Marcus','Priya','Kenji','Sofia','Andre','Tiana','Luis','Hannah','Omar','Jasmine','Tyler','Rosa','Kevin','Mia','Isaiah','Leilani','Brandon','Carmen','Elijah','Grace','Diego','Nina','Malik','Ava','Gabriel','Keiko','Rachel','Xavier','Bianca','Trevor','Imani','Nate','Yesenia','Ryan','Monica','Darius','Elena','Sam','Tasha','Victor','Lauren','Jamal','Noemi','Cody','Ariana','Felix','Brianna','Hector','Olivia','Terrence','Megan'];
  lasts  text[] := array['Urgiles','Garrison','Tani','Lopez','Nguyen','Reyes','Kim','Johnson','Martinez','Brown','Patel','Tanaka','Garcia','Williams','Davis','Hernandez','Miller','Hassan','Lee','Wilson','Flores','Chen','Rodriguez','Thomas','Kahale','Moore','Ortiz','Jackson','Park','Ramirez','Sato','Robinson','Clark','Torres','Yamamoto','Lewis','Cruz','Rivera','Walker','Okafor','Hall','Morales','Young','Castillo','King','Vargas','Wright','Green','Mendoza','Scott','Adams','Aguilar','Baker','Santos','Nelson','Gomez','Carter','Diaz','Mitchell','Perez'];
  plan_names text[] := array['Unlimited','3x per week','2x per week','10 class pack'];
  plan_prices int[] := array[17900,15900,13900,18000];
  plan_ids uuid[] := '{}';
  pid uuid; hid uuid; tmpl public.waiver_templates; i int; d int; st text; rk text; v int;
  sig text := 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  plan_id uuid; owner uuid;
begin
  if not app.is_owner(p_gym) and coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') <> 'service_role' then
    raise exception 'Only the owner can load sample data';
  end if;
  perform set_config('app.skip_audit', 'on', true);
  select * into tmpl from public.waiver_templates where gym_id = p_gym and is_current;
  select user_id into owner from public.gym_users where gym_id = p_gym and role = 'owner' limit 1;

  -- plans
  for i in 1..4 loop
    insert into public.plans (gym_id, name, kind, price_cents, interval, sessions_per_week, pack_size, visible_online, is_sample)
    values (p_gym, plan_names[i] || ' (sample)', case when i = 4 then 'pack' when i in (2,3) then 'per_week' else 'recurring' end,
            plan_prices[i], case when i = 4 then 'once' else 'month' end,
            case i when 2 then 3 when 3 then 2 end, case when i = 4 then 10 end, true, true)
    on conflict (gym_id, name) do update set is_sample = true
    returning id into plan_id;
    plan_ids := plan_ids || plan_id;
  end loop;

  -- coaches (people tagged coach; real staff logins are invited separately)
  for i in 1..4 loop
    insert into public.people (gym_id, first_name, last_name, email, phone, status, tags, is_sample, joined_on, household_role)
    values (p_gym, (array['Frank','Alicia','Marco','Jess'])[i], (array['Delgado','Brooks','Silva','Okoro'])[i] || ' (sample)',
            lower((array['frank','alicia','marco','jess'])[i]) || '.coach@example.com', '310-555-01' || lpad(i::text, 2, '0'),
            'active', array['staff','coach'], true, current_date - 400, 'adult');
  end loop;

  -- 60 members
  for i in 1..60 loop
    st := case when i <= 46 then 'active' when i <= 49 then 'frozen' when i <= 52 then 'past_due' when i <= 55 then 'trial' else 'cancelled' end;
    d  := case when i % 9 = 0 then 12 + (i % 6) when i % 5 = 0 then 7 + (i % 3) else i % 5 end;  -- days since last visit
    rk := case when st not in ('active','past_due') then 'green'
               when st = 'past_due' or d >= 10 then 'red'
               when d >= 7 then 'yellow' else 'green' end;
    insert into public.people (gym_id, first_name, last_name, email, phone, birthday, status, risk, joined_on,
                               last_visit_at, email_opt_in, email_opt_in_at, email_opt_in_source, sms_opt_in, sms_opt_in_at,
                               sms_opt_in_source, tags, is_sample, household_role, emergency_name, emergency_phone, injury_note, source)
    values (p_gym, firsts[i], lasts[i], lower(firsts[i] || '.' || lasts[i]) || '@example.com',
            '310-555-' || lpad((1000 + i)::text, 4, '0'),
            make_date(1975 + (i % 30), 1 + (i % 12), 1 + (i % 27)),
            st, rk, current_date - (20 + i * 17), now() - make_interval(days => d, hours => i % 7),
            true, now() - interval '200 days', 'sample', i % 4 <> 0, now() - interval '200 days', 'sample',
            case when i % 7 = 0 then array['competitor'] when i % 11 = 0 then array['early_bird'] else '{}' end,
            true, 'adult', 'Emergency contact', '310-555-9' || lpad(i::text, 3, '0'),
            case when i % 13 = 0 then 'Left shoulder: avoid kipping' end,
            (array['Referral','Google','Instagram','Walk-in','Website'])[1 + i % 5])
    returning id into pid;

    insert into public.memberships (gym_id, person_id, plan_id, status, start_date, next_bill_date, classes_remaining, is_sample, cancel_reason)
    values (p_gym, pid, plan_ids[1 + i % 4],
            case st when 'frozen' then 'frozen' when 'past_due' then 'past_due' when 'cancelled' then 'cancelled' when 'trial' then 'active' else 'active' end,
            current_date - (20 + i * 17),
            case when st in ('active','past_due') then current_date + (i % 28) end,
            case when 1 + i % 4 = 4 then 1 + i % 9 end, true,
            case when st = 'cancelled' then (array['Moving away','Cost','Schedule conflict','Injury','Not enough time'])[1 + i % 5] end);

    -- check-ins over the last 60 days (fewer for at-risk people)
    if st in ('active','past_due','frozen','trial') then
      for v in 0..(case when rk = 'red' then 6 when rk = 'yellow' then 12 else 22 end) loop
        insert into public.check_ins (gym_id, person_id, checked_in_at, method, class_name, is_sample)
        values (p_gym, pid, now() - make_interval(days => d + v * 2 + (v % 3), hours => 0) - interval '1 hour',
                (array['kiosk','coach','front_desk'])[1 + v % 3],
                (array['CrossFit 6:00 AM','CrossFit 12:00 PM','CrossFit 5:30 PM','Open Gym'])[1 + (i + v) % 4], true);
      end loop;
    end if;

    -- waivers: most current, some outdated (signed old version), a few missing
    if i % 10 <> 0 then
      insert into public.waiver_signatures (gym_id, template_id, template_version, person_id, signed_by_person_id, signer_name,
                                            signer_relation, signature_png, signed_at, is_sample)
      values (p_gym, tmpl.id, case when i % 8 = 0 then 0 else tmpl.version end, pid, pid,
              firsts[i] || ' ' || lasts[i], 'self', sig, now() - make_interval(days => 20 + i), true);
    end if;

    if i % 6 = 0 then
      insert into public.activities (gym_id, person_id, kind, body, created_by, is_sample, created_at)
      values (p_gym, pid, 'note', (array['Working toward first muscle-up.','Prefers the 6 AM class.','Asked about the Olympic lifting program.','Training for a half marathon in spring.'])[1 + i % 4], owner, true, now() - make_interval(days => i % 20));
    end if;
    if rk in ('yellow','red') and st = 'active' then
      insert into public.activities (gym_id, person_id, kind, body, due_at, assigned_to, created_by, is_sample)
      values (p_gym, pid, 'task', 'Check in: no visit in ' || d || ' days', now(), owner, owner, true);
    end if;
  end loop;

  -- two families: parent + 2 kids, and parent + 1 teen
  insert into public.households (gym_id, name, is_sample) values (p_gym, 'Reyes family (sample)', true) returning id into hid;
  update public.people set household_id = hid where gym_id = p_gym and is_sample and first_name = 'Jordan' and last_name = 'Reyes';
  update public.households set payer_person_id = (select id from public.people where household_id = hid limit 1) where id = hid;
  insert into public.people (gym_id, household_id, household_role, first_name, last_name, birthday, status, is_sample, joined_on, tags)
  values (p_gym, hid, 'child', 'Mateo', 'Reyes', current_date - interval '9 years', 'active', true, current_date - 90, array['youth']),
         (p_gym, hid, 'child', 'Lucia', 'Reyes', current_date - interval '13 years', 'active', true, current_date - 90, array['youth']);

  insert into public.households (gym_id, name, is_sample) values (p_gym, 'Kim family (sample)', true) returning id into hid;
  update public.people set household_id = hid where gym_id = p_gym and is_sample and first_name = 'Alexis' and last_name = 'Kim';
  update public.households set payer_person_id = (select id from public.people where household_id = hid limit 1) where id = hid;
  insert into public.people (gym_id, household_id, household_role, first_name, last_name, birthday, status, is_sample, joined_on, tags)
  values (p_gym, hid, 'child', 'Ethan', 'Kim', current_date - interval '16 years', 'active', true, current_date - 60, array['youth']);

  -- 20 leads
  for i in 1..20 loop
    insert into public.people (gym_id, first_name, last_name, email, phone, status, is_sample, source, email_opt_in, sms_opt_in,
                               email_opt_in_at, sms_opt_in_at, email_opt_in_source, sms_opt_in_source, household_role, created_at)
    values (p_gym, (array['Ana','Ben','Cara','Dev','Eli','Fay','Gus','Ivy','Jay','Kai','Lea','Max','Ned','Ora','Pia','Quin','Rex','Sia','Tom','Uma'])[i],
            (array['Lead','Prospect','Walker','Stone','Rivers','Hill','Banks','Cole','Frost','Lane'])[1 + i % 10] || ' (sample)',
            'lead' || i || '@example.com', '424-555-' || lpad((2000 + i)::text, 4, '0'), 'lead', true,
            (array['Website form','Instagram','Facebook lead ad','Google','Walk-in','Referral'])[1 + i % 6],
            true, true, now(), now(), 'intro form', 'intro form', 'adult', now() - make_interval(days => i))
    returning id into pid;
    insert into public.leads (gym_id, person_id, source, interest, stage, next_follow_up, is_sample, created_at)
    values (p_gym, pid, (array['Website form','Instagram','Facebook lead ad','Google','Walk-in','Referral'])[1 + i % 6],
            (array['CrossFit','Bootcamp','Olympic lifting','Youth','Personal training','Nutrition'])[1 + i % 6],
            (array['new','contacted','intro_booked','intro_showed','offer_made','lost'])[1 + i % 6],
            current_date + (i % 5), true, now() - make_interval(days => i));
  end loop;

  return jsonb_build_object('members', 60, 'leads', 20, 'coaches', 4, 'families', 2);
end $$;

create or replace function public.wipe_sample_data(p_gym uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not app.is_owner(p_gym) then raise exception 'Only the owner can wipe sample data'; end if;
  perform set_config('app.skip_audit', 'on', true);
  delete from public.activities        where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.waiver_signatures where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.check_ins         where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.memberships       where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  delete from public.leads             where gym_id = p_gym and (is_sample or person_id in (select id from public.people where gym_id = p_gym and is_sample));
  update public.households set payer_person_id = null where gym_id = p_gym and payer_person_id in (select id from public.people where gym_id = p_gym and is_sample);
  update public.people set household_id = null where gym_id = p_gym and not is_sample and household_id in (select id from public.households where gym_id = p_gym and is_sample);
  delete from public.people            where gym_id = p_gym and is_sample;
  get diagnostics n = row_count;
  delete from public.households        where gym_id = p_gym and is_sample;
  delete from public.plans             where gym_id = p_gym and is_sample and id not in (select plan_id from public.memberships where plan_id is not null);
  insert into public.audit_log (gym_id, actor, table_name, action, after)
  values (p_gym, app.uid(), 'sample_data', 'wipe', jsonb_build_object('people_removed', n));
  return jsonb_build_object('people_removed', n);
end $$;

revoke execute on function public.seed_sample_data(uuid) from public, anon;
revoke execute on function public.wipe_sample_data(uuid) from public, anon;
revoke execute on function app.create_gym(text, text, uuid, text, text, text) from public;
grant execute on function public.seed_sample_data(uuid) to authenticated, service_role;
grant execute on function public.wipe_sample_data(uuid) to authenticated;

-- Server-only entry point (service role) for creating a gym during setup.
create or replace function public.create_gym(p_slug text, p_name text, p_owner uuid, p_owner_email text,
                                             p_first text, p_last text)
returns uuid language sql security definer set search_path = public as $$
  select app.create_gym(p_slug, p_name, p_owner, p_owner_email, p_first, p_last)
$$;
revoke execute on function public.create_gym(text, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.create_gym(text, text, uuid, text, text, text) to service_role;
grant execute on function app.create_gym(text, text, uuid, text, text, text) to service_role;
grant execute on function public.wipe_sample_data(uuid) to authenticated;

notify pgrst, 'reload schema';

-- Public branding for sign-in / public pages (name, colors, logo only).
create or replace function public.public_brand(p_slug text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('slug', g.slug, 'name', coalesce(s.brand->>'name', g.name), 'brand', s.brand)
  from public.gyms g join public.gym_settings s on s.gym_id = g.id
  where p_slug is null or g.slug = p_slug
  order by g.created_at limit 1
$$;
grant execute on function public.public_brand(text) to anon, authenticated;
notify pgrst, 'reload schema';

-- Table privileges (Supabase grants these by default; explicit so a fresh database matches).
-- Row Level Security still decides which rows each person can see or change.
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
