-- =====================================================================
-- 0029: Appointment types each gym sets up (Settings > Class &
-- appointment types). Additive and re-runnable.
--
--   resources.booking  who can book it in the app:
--                        anyone  = new people too (intro, free consult)
--                        members = any member
--                        plan    = members whose plan includes plan_key
--                        staff   = the front desk books it for them
--   resources.plan_key which plan line (a service in gym_settings.programs)
--                      covers it when booking = 'plan'
--   resources.color    calendar color
--   resources.kind     now also 'other' for the gym's own types
-- =====================================================================

alter table public.resources drop constraint if exists resources_kind_check;
alter table public.resources add constraint resources_kind_check check (kind in ('recovery','pt','intro','assessment','other'));

alter table public.resources
  add column if not exists color    text,
  add column if not exists booking  text,
  add column if not exists plan_key text;

-- Existing types keep exactly how they worked before.
update public.resources set booking = case kind when 'intro' then 'anyone'
                                                when 'recovery' then 'plan'
                                                when 'pt' then 'plan'
                                                else 'members' end
where booking is null;
update public.resources set plan_key = kind where booking = 'plan' and plan_key is null and kind in ('recovery','pt');

-- New rows that don't say (sample data, sign-up seeds) get the same defaults from their kind.
alter table public.resources alter column booking drop default;
create or replace function app.resources_defaults() returns trigger
language plpgsql as $$
begin
  if new.booking is null then
    new.booking := case new.kind when 'intro' then 'anyone' when 'recovery' then 'plan' when 'pt' then 'plan' else 'members' end;
  end if;
  if new.booking = 'plan' and coalesce(new.plan_key, '') = '' and new.kind in ('recovery','pt') then new.plan_key := new.kind; end if;
  return new;
end $$;
drop trigger if exists resources_defaults on public.resources;
create trigger resources_defaults before insert or update on public.resources for each row execute function app.resources_defaults();
alter table public.resources alter column booking set not null;
do $$ begin
  alter table public.resources add constraint resources_booking_chk check (booking in ('anyone','members','plan','staff'));
exception when duplicate_object then null; end $$;

create or replace function public.book_appointment(p_resource uuid, p_person uuid, p_starts_at timestamptz, p_source text default 'app')
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.resources; p public.people; tz text; waiver text; ok boolean; ends timestamptz; aid uuid; n int; slot record; staff boolean; k text;
begin
  select * into r from public.resources where id = p_resource and is_active for update;   -- one booking at a time per resource
  if r.id is null then return app.blocked('missing', 'That isn''t available any more.', null, null); end if;
  select * into p from public.people where id = p_person and gym_id = r.gym_id and archived_at is null;
  if p.id is null or not app.can_act_for(r.gym_id, p_person) then raise exception 'Not allowed'; end if;
  tz := app.gym_tz(r.gym_id);
  staff := app.is_desk(r.gym_id);

  -- must be one of the offered slots, and free
  select * into slot from public.appointment_slots(r.id, (p_starts_at at time zone tz)::date) x where x.starts_at = p_starts_at;
  if slot.starts_at is null then return app.blocked('bad_slot', 'That time isn''t offered. Pick another slot.', null, null); end if;
  if not slot.available and not (staff and slot.reason = 'past') then
    return app.blocked('taken', case slot.reason when 'past' then 'That time is too soon to book. Pick a later slot.'
                                                  else 'Someone just took that slot. Pick another time.' end, null, null);
  end if;

  if r.kind <> 'intro' then
    select waiver_status into waiver from public.people_waiver_status where person_id = p.id;
    if coalesce(waiver, 'missing') <> 'current' then
      return app.blocked('waiver', 'Please sign the waiver first. It takes about a minute.', 'Sign the waiver', '/sign/' || p.id || '?back=/app/book');
    end if;
  end if;
  if not staff then
    if coalesce(r.booking, 'members') = 'staff' then
      return app.blocked('staff_only', r.name || ' is booked by the front desk. Ask us and we''ll set it up.', null, null);
    end if;
    if coalesce(r.booking, case when r.kind in ('recovery','pt') then 'plan' else 'members' end) = 'plan' then
      k := coalesce(nullif(r.plan_key, ''), r.kind);
      select exists (select 1 from public.memberships ms join public.plans pl on pl.id = ms.plan_id
                     where ms.person_id = p.id and ms.status = 'active' and k = any(pl.allowed_programs)
                       and not ms.booking_locked) into ok;
      if not ok then
        return app.blocked('not_included', case r.kind when 'recovery' then 'The Recovery Room isn''t part of your plan yet. Ask the front desk about adding it.'
                                                      when 'pt' then 'Personal training is booked through the front desk. Ask us and we''ll set you up.'
                                                      else r.name || ' isn''t part of your plan yet. Ask the front desk about adding it.' end,
                           'See membership', '/app/membership');
      end if;
    end if;
  end if;
  select count(*) into n from public.appointments a where a.person_id = p.id and a.resource_id = r.id and a.status = 'booked'
    and (a.starts_at at time zone tz)::date = (p_starts_at at time zone tz)::date;
  if n >= r.max_per_day and not staff then
    return app.blocked('daily_limit', 'You already have ' || r.name || ' booked that day. One per day keeps it fair for everyone.', null, null);
  end if;

  ends := p_starts_at + make_interval(mins => r.slot_minutes);
  insert into public.appointments (gym_id, resource_id, person_id, kind, starts_at, ends_at, blocked_until, source, booked_by)
  values (r.gym_id, r.id, p.id, r.kind, p_starts_at, ends, ends + make_interval(mins => r.buffer_minutes), p_source, app.uid())
  returning id into aid;
  if r.staff_person_id is not null then
    perform app.notify(r.gym_id, r.staff_person_id, 'appointment_booked', 'New ' || r.name || ' booking',
      p.first_name || ' ' || p.last_name || ' booked ' || app.day_label(p_starts_at, tz) || ' at ' || app.time_label(p_starts_at, tz) || '.',
      '/coach', array['push']);
  end if;
  return jsonb_build_object('ok', true, 'status', 'booked', 'appointment_id', aid);
end $$;

notify pgrst, 'reload schema';
