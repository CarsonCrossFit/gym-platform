-- 0023: the "how are you feeling" check-in is offered right after booking and every part is optional.
-- Adds pain / injury areas so coaches see "Pain: knee" on the class roster. Re-runnable.
alter table public.wellness_checkins add column if not exists pain text[] not null default '{}';
alter table public.wellness_checkins alter column energy drop not null;
alter table public.wellness_checkins alter column sleep drop not null;
alter table public.wellness_checkins alter column soreness drop not null;
alter table public.wellness_checkins drop constraint if exists wellness_pain_ok;
alter table public.wellness_checkins add constraint wellness_pain_ok check (cardinality(pain) <= 12 and pain <@ array['neck','shoulder','elbow','wrist','upper_back','lower_back','hip','knee','ankle','foot','other']::text[]);
notify pgrst, 'reload schema';
