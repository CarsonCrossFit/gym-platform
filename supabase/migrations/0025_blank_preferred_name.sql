-- 0025: a blank "preferred name" (saved as '' from a profile form) made names show as just " L." on
-- leaderboards, rosters and comments, because coalesce('' , first_name) keeps the blank. Blank now means
-- "no preferred name" (null) everywhere: fix the rows that have it and stop it coming back. Re-runnable.
create or replace function app.people_blank_names() returns trigger language plpgsql as $$
begin
  new.preferred_name := nullif(trim(new.preferred_name), '');
  return new;
end $$;
drop trigger if exists people_blank_names on public.people;
create trigger people_blank_names before insert or update of preferred_name on public.people
  for each row execute function app.people_blank_names();
update public.people set preferred_name = null where preferred_name is not null and trim(preferred_name) = '';
