insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('generated-books', 'generated-books', false, 52428800, array['application/pdf'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Users can read their generated books"
on storage.objects for select
to authenticated
using (bucket_id = 'generated-books' and (storage.foldername(name))[1] = auth.uid()::text);
