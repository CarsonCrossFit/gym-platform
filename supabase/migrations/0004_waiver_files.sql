-- 0004: keep a saved PDF copy of every signed waiver in Supabase Storage.
alter table public.waiver_signatures
  add column if not exists pdf_path   text,
  add column if not exists pdf_sha256 text;

-- Private bucket; files are only ever read through the app (server checks the
-- viewer can see the signature row first, then streams the file).
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('waivers', 'waivers', false, 5242880, array['application/pdf'])
    on conflict (id) do nothing;
  end if;
end $$;
