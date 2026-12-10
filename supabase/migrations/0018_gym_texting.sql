-- =====================================================================
-- Phase 9, part 4: each gym texts from its OWN Twilio account (its own number and A2P registration),
-- never from the platform's number, so replies always come back to the right gym.
--   gym_secrets      a gym's own service credentials, encrypted by the app (service role only, no browser access)
--   receive_sms      takes the gym the webhook was verified for (p_gym), instead of guessing from the number
--   message_status   delivery receipts only update that gym's messages
-- Re-runnable.
-- =====================================================================
create table if not exists public.gym_secrets (
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  kind        text not null check (kind in ('twilio')),
  account_ref text,                 -- not secret: e.g. the Twilio Account SID, to find the gym for a webhook
  label       text,                 -- what the owner sees, e.g. "(310) 555-0100"
  data_enc    text not null,        -- AES-256-GCM sealed JSON (the app holds the key)
  updated_at  timestamptz not null default now(),
  primary key (gym_id, kind)
);
create index if not exists gym_secrets_ref on public.gym_secrets (kind, account_ref);
alter table public.gym_secrets enable row level security;
revoke all on public.gym_secrets from public, anon, authenticated;
grant all on public.gym_secrets to service_role;

drop function if exists public.receive_sms(text, text, text, text);
create or replace function public.receive_sms(p_to text, p_from text, p_body text, p_sid text default null, p_gym uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid; digits text; p public.people; kw text; aid uuid; action text;
begin
  if not app.is_system() then raise exception 'Not allowed'; end if;
  digits := right(regexp_replace(coalesce(p_from, ''), '\D', '', 'g'), 10);
  if p_gym is not null then
    g := p_gym;   -- the gym whose Twilio account signed this webhook
  else
    select gym_id into g from public.gym_settings
     where right(regexp_replace(coalesce(contact ->> 'sms_number', ''), '\D', '', 'g'), 10) = right(regexp_replace(coalesce(p_to, ''), '\D', '', 'g'), 10)
       and coalesce(contact ->> 'sms_number', '') <> '' limit 1;
    if g is null then
      if (select count(*) from public.gyms) = 1 then select id into g from public.gyms limit 1;
      else return jsonb_build_object('ok', false, 'error', 'unknown number'); end if;
    end if;
  end if;
  if p_sid is not null and exists (select 1 from public.activities where provider_id = p_sid) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  -- the person: an adult with this number (members first, then leads)
  select * into p from public.people
   where gym_id = g and archived_at is null and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = digits
   order by (status in ('active','trial','past_due','frozen')) desc, (household_role = 'adult') desc, created_at limit 1;
  if p.id is null then
    insert into public.people (gym_id, first_name, last_name, phone, status, source, tags)
    values (g, 'New texter', '(' || substr(digits, 1, 3) || ') ' || substr(digits, 4, 3) || '-' || substr(digits, 7), p_from, 'lead', 'Text message', array['texted in'])
    returning * into p;
  end if;
  kw := upper(regexp_replace(trim(coalesce(p_body, '')), '[^A-Za-z]', '', 'g'));
  if kw in ('STOP','STOPALL','UNSUBSCRIBE','CANCEL','END','QUIT','OPTOUT','REVOKE') then
    perform set_config('app.consent_source', 'Replied ' || kw, true);
    update public.people set sms_opt_in = false, sms_opted_out_at = now() where gym_id = g
      and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = digits;
    action := 'opt_out';
  elsif kw in ('START','UNSTOP','YES','OPTIN') then
    perform set_config('app.consent_source', 'Replied ' || kw, true);
    update public.people set sms_opt_in = true, sms_opted_out_at = null, sms_opt_in_at = now(), sms_opt_in_source = 'Replied ' || kw
      where gym_id = g and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = digits;
    action := 'opt_in';
  elsif kw in ('HELP','INFO') then
    action := 'help';
  end if;
  insert into public.activities (gym_id, person_id, kind, body, direction, status, provider_id, meta)
  values (g, p.id, 'text', coalesce(p_body, ''), 'in', 'received', p_sid,
          case when action is not null then jsonb_build_object('keyword', kw, 'action', action) else '{}'::jsonb end)
  returning id into aid;
  return jsonb_build_object('ok', true, 'gym_id', g, 'person_id', p.id, 'id', aid, 'action', action);
end $$;
revoke execute on function public.receive_sms(text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.receive_sms(text, text, text, text, uuid) to service_role;

drop function if exists public.message_status(text, text, text);
create or replace function public.message_status(p_provider_id text, p_event text, p_error text default null, p_gym uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_system() then raise exception 'Not allowed'; end if;
  update public.activities set
    status = case when p_event in ('delivered') then 'delivered'
                  when p_event in ('failed','undelivered','bounced','complained') then 'failed'
                  else status end,
    delivered_at = case when p_event = 'delivered' then coalesce(delivered_at, now()) else delivered_at end,
    opened_at = case when p_event = 'opened' then coalesce(opened_at, now()) else opened_at end,
    clicked_at = case when p_event = 'clicked' then coalesce(clicked_at, now()) else clicked_at end,
    error = case when p_event in ('failed','undelivered','bounced','complained') then coalesce(p_error, p_event) else error end
  where provider_id = p_provider_id and (p_gym is null or gym_id = p_gym);
  if p_event in ('bounced','complained') then
    perform set_config('app.consent_source', 'Email ' || p_event, true);
    update public.people set email_unsubscribed_at = coalesce(email_unsubscribed_at, now()), email_opt_in = false
     where id in (select person_id from public.activities where provider_id = p_provider_id and (p_gym is null or gym_id = p_gym));
  end if;
end $$;
revoke execute on function public.message_status(text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.message_status(text, text, text, uuid) to service_role;
