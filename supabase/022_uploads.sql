-- Shakewise: invoices and bottle lists over 4 MB (up to 20 MB).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.
-- Safe to run again.
--
-- The app's own server takes about 4.5 MB per request (Vercel's limit), so a bigger PDF goes
-- straight from the browser into this private Storage bucket, into the person's own folder
-- (<their user id>/<random>.pdf). The server reads it as that person, sends it to the AI, and
-- deletes it straight away; anything left over a day is removed on that person's next upload.
-- Nobody can read, list or delete anyone else's files.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uploads', 'uploads', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Uploads: add to own folder" on storage.objects;
create policy "Uploads: add to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Uploads: read own folder" on storage.objects;
create policy "Uploads: read own folder" on storage.objects
  for select to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Uploads: delete own folder" on storage.objects;
create policy "Uploads: delete own folder" on storage.objects
  for delete to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid())::text);
