-- Phone calls through each gym's own Twilio (the same account and number it texts from).
--   * calls: one row per call (click to call from the app, or an incoming call to the gym number)
--   * call_phones: each staff member's own phone (rung for click to call, and for incoming calls if they opt in)
--   * calls show on the person's conversation; missed calls and voicemails open it as unread
--   * "calls" becomes a plan feature (Growth and Pro; the platform's own gym has everything)
-- Re-runnable. Adds tables and replaces two functions; no existing rows are changed except the plan feature lists.

create table if not exists public.calls (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  person_id      uuid references public.people(id) on delete set null,
  direction      text not null check (direction in ('in','out')),
  from_number    text,
  to_number      text,
  staff_user_id  uuid,            -- who placed it (out) or who picked up (in)
  staff_phone    text,            -- the staff phone that rang
  status         text not null default 'queued',
  outcome        text check (outcome in ('answered','missed','voicemail','no_answer','failed')),
  call_sid       text,
  member_sid     text,
  answered_at    timestamptz,
  ended_at       timestamptz,
  duration_sec   int,
  recording_sid  text,
  recording_sec  int,
  is_voicemail   boolean not null default false,
  transcript     text,
  texted_back_at timestamptz,
  activity_id    uuid,
  finished_at    timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists calls_list on public.calls (gym_id, created_at desc);
create unique index if not exists calls_sid on public.calls (call_sid) where call_sid is not null;
create index if not exists calls_person on public.calls (person_id, created_at desc) where person_id is not null;
alter table public.calls enable row level security;
drop policy if exists calls_read on public.calls;
-- the front desk sees every call; a coach sees the calls they placed
create policy calls_read on public.calls for select using (app.is_desk(gym_id) or staff_user_id = app.uid());

create table if not exists public.call_phones (
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  user_id        uuid not null,
  phone          text,
  ring_incoming  boolean not null default false,
  updated_at     timestamptz not null default now(),
  primary key (gym_id, user_id)
);
alter table public.call_phones enable row level security;
drop policy if exists call_phones_read on public.call_phones;
create policy call_phones_read on public.call_phones for select using (user_id = app.uid() or app.is_desk(gym_id));

grant select on public.calls, public.call_phones to authenticated;
grant all on public.calls, public.call_phones to service_role;

-- ---------- who is calling: the person with this number (members first), or a new lead ----------
create or replace function public.find_caller(p_gym uuid, p_phone text, p_create boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare digits text; pid uuid;
begin
  if not app.is_system() then raise exception 'Not allowed'; end if;
  digits := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  if length(digits) < 10 then return null; end if;
  select id into pid from public.people
   where gym_id = p_gym and archived_at is null and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = digits
   order by (status in ('active','trial','past_due','frozen')) desc, (household_role = 'adult') desc, created_at limit 1;
  if pid is null and p_create then
    insert into public.people (gym_id, first_name, last_name, phone, status, source, tags)
    values (p_gym, 'New caller', '(' || substr(digits, 1, 3) || ') ' || substr(digits, 4, 3) || '-' || substr(digits, 7), p_phone, 'lead', 'Phone call', array['called in'])
    returning id into pid;
    -- into the lead pipeline, like a website form: New, follow up today, next owner in the rotation
    insert into public.leads (gym_id, person_id, source, stage, owner_user_id, next_follow_up)
    values (p_gym, pid, 'Phone call', 'new', app.next_lead_owner(p_gym), (now() at time zone app.gym_tz(p_gym))::date);
    perform app.log_activity(p_gym, pid, 'system', 'New lead from a phone call', jsonb_build_object('type', 'lead_created', 'source', 'Phone call'));
  end if;
  return pid;
end $$;
revoke all on function public.find_caller(uuid, text, boolean) from public;
grant execute on function public.find_caller(uuid, text, boolean) to service_role;

-- ---------- conversations: calls placed or taken through the app keep the conversation current ----------
create or replace function app.activity_conversation() returns trigger
language plpgsql security definer set search_path = public as $$
declare is_call boolean := new.kind = 'call' and coalesce(new.meta ->> 'voice', '') = 'true';
begin
  if new.kind not in ('text','email','app') and not is_call then return null; end if;
  if new.campaign_id is not null or new.automation_id is not null or coalesce(new.meta ->> 'auto', '') = 'true' then return null; end if;
  if new.direction = 'in' and not (is_call and coalesce(new.meta ->> 'outcome', '') = 'answered') then
    -- a message, a missed call or a voicemail: open and unread
    insert into public.conversations as c (gym_id, person_id, status, unread, last_at, last_preview, last_direction, last_channel)
    values (new.gym_id, new.person_id, 'open', 1, new.created_at, left(new.body, 160), 'in', new.kind)
    on conflict (person_id) do update set status = 'open', unread = c.unread + 1, last_at = excluded.last_at,
      last_preview = excluded.last_preview, last_direction = 'in', last_channel = excluded.last_channel;
  elsif new.direction = 'in' then
    -- an incoming call someone picked up: on the list, nothing to read
    insert into public.conversations as c (gym_id, person_id, status, unread, last_at, last_preview, last_direction, last_channel)
    values (new.gym_id, new.person_id, 'open', 0, new.created_at, left(new.body, 160), 'in', new.kind)
    on conflict (person_id) do update set last_at = excluded.last_at,
      last_preview = excluded.last_preview, last_direction = 'in', last_channel = excluded.last_channel;
  elsif new.direction = 'out' and new.created_by is not null then
    insert into public.conversations as c (gym_id, person_id, status, unread, last_at, last_preview, last_direction, last_channel)
    values (new.gym_id, new.person_id, 'open', 0, new.created_at, left(new.body, 160), 'out', new.kind)
    on conflict (person_id) do update set unread = 0, last_at = excluded.last_at,
      last_preview = excluded.last_preview, last_direction = 'out', last_channel = excluded.last_channel;
  end if;
  return null;
end $$;

-- ---------- plan feature: calls ----------
update public.platform_plans set features = array_append(features, 'calls')
 where key in ('growth', 'pro') and not ('calls' = any(features));

create or replace function public.gym_features(p_gym uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('plan', a.plan_key, 'plan_name', pl.name, 'status', a.status, 'trial_ends_at', a.trial_ends_at,
      'features', (select coalesce(jsonb_agg(distinct f order by f), '[]'::jsonb) from (
          select unnest(pl.features) as f
          union select key from jsonb_each_text(a.flags) where value = 'true'
          union select unnest(array['workouts','community','automations','marketing','store','youth','payroll','reports_plus','xero','custom_domain','api','calls']) where a.status = 'comped'
        ) x where f not in (select key from jsonb_each_text(a.flags) where value = 'false')),
      'read_only', a.status in ('read_only','cancelled'))
  from public.gym_accounts a join public.platform_plans pl on pl.key = a.plan_key
  where a.gym_id = p_gym and (app.in_gym(p_gym) or app.is_platform_admin())
$$;
grant execute on function public.gym_features(uuid) to authenticated;

notify pgrst, 'reload schema';
