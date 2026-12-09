-- Screenshots and files attached to requests. Private bucket; each client's files live under a folder named after their client id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uploads', 'uploads', false, 10485760, array['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy "client uploads to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = public.my_client()::text);
create policy "client reads own folder, staff read all" on storage.objects for select to authenticated
  using (bucket_id = 'uploads' and ((storage.foldername(name))[1] = public.my_client()::text or public.is_staff()));

-- Live updates for the chat and request lists (row-level security still applies).
alter publication supabase_realtime add table public.messages, public.requests;
