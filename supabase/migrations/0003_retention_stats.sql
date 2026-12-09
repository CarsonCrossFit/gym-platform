-- =====================================================================
-- Visit stats and attendance-risk colors (Master brief section 6)
-- Green normal; Yellow: no visit in 7 days or visits down 40%+ vs own
-- 4-week average; Red: no visit in 10+ days or payment issue.
-- (2+ no-shows this week joins the Red rule when bookings exist, Phase 3.)
-- =====================================================================
create or replace function public.refresh_member_stats(p_gym uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not (app.is_staff(p_gym) or coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role'
          or current_user in ('postgres', 'supabase_admin')) then
    raise exception 'Not allowed';
  end if;
  perform set_config('app.skip_audit', 'on', true);

  update public.people p set last_visit_at = s.last_visit
  from (select person_id, max(checked_in_at) last_visit from public.check_ins where gym_id = p_gym group by person_id) s
  where p.id = s.person_id and p.gym_id = p_gym and p.last_visit_at is distinct from s.last_visit;

  with v as (
    select p.id, p.status, p.last_visit_at,
      (select count(*) from public.check_ins c where c.person_id = p.id and c.checked_in_at >= now() - interval '7 days') as last7,
      (select count(*) from public.check_ins c where c.person_id = p.id and c.checked_in_at >= now() - interval '35 days' and c.checked_in_at < now() - interval '7 days') / 4.0 as avg_week
    from public.people p where p.gym_id = p_gym and p.archived_at is null
  ), r as (
    select id, case
      when status not in ('active', 'past_due', 'trial') then 'green'
      when status = 'past_due' then 'red'
      when last_visit_at is null or last_visit_at < now() - interval '10 days' then 'red'
      when last_visit_at < now() - interval '7 days' then 'yellow'
      when avg_week >= 1 and last7 <= avg_week * 0.6 then 'yellow'
      else 'green' end as risk
    from v
  )
  update public.people p set risk = r.risk from r where p.id = r.id and p.risk <> r.risk;
  get diagnostics n = row_count;
  return jsonb_build_object('risk_changed', n);
end $$;
revoke execute on function public.refresh_member_stats(uuid) from public, anon;
grant execute on function public.refresh_member_stats(uuid) to authenticated, service_role;

-- Nightly at 3:15 AM Pacific (11:15 UTC) when pg_cron is available (Supabase: Database > Extensions > pg_cron).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('nightly-member-stats', '15 11 * * *',
      $c$ select public.refresh_member_stats(id) from public.gyms $c$);
  end if;
exception when others then
  raise notice 'pg_cron not scheduled: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
