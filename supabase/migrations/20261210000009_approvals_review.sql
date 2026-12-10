-- Send something to a client for approval: a screenshot (or PDF), a note on what to check and an optional link.
-- The client approves it or asks for changes with a note; both sides get told.
alter table public.approvals
  add column if not exists note text not null default '' check (length(note) <= 3000),        -- what we'd like them to check
  add column if not exists image_path text not null default '',                                -- file in the private uploads bucket: <client_id>/approvals/...
  add column if not exists feedback text not null default '' check (length(feedback) <= 3000), -- the client's requested changes
  add column if not exists responded_at timestamptz,
  add column if not exists created_at timestamptz not null default now();

-- Staff can put screenshots into any client's folder (clients can already upload to their own).
drop policy if exists "staff upload anywhere" on storage.objects;
create policy "staff upload anywhere" on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and public.is_staff());
drop policy if exists "staff delete uploads" on storage.objects;
create policy "staff delete uploads" on storage.objects for delete to authenticated
  using (bucket_id = 'uploads' and public.is_staff());

-- Approve (now also records when).
create or replace function public.approve_design(approval_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare a public.approvals;
begin
  select * into a from public.approvals where id = approval_id;
  if a.id is null or a.client_id is distinct from public.my_client() then raise exception 'not allowed'; end if;
  if a.status = 'approved' then return; end if;
  update public.approvals set status = 'approved', date = current_date, responded_at = now(), feedback = '' where id = approval_id;
  insert into public.messages (client_id, sender, sender_name, from_role, body)
  values (a.client_id, auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''), 'client', 'Approved: ' || a.title);
end $$;

-- Ask for changes, with what to change.
create or replace function public.request_changes(approval_id bigint, note text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.approvals;
begin
  select * into a from public.approvals where id = approval_id;
  if a.id is null or a.client_id is distinct from public.my_client() then raise exception 'not allowed'; end if;
  if a.status <> 'ready for review' then return; end if;
  if length(trim(coalesce(note, ''))) < 2 then raise exception 'Please say what you would like changed.'; end if;
  update public.approvals set status = 'change requested', feedback = left(trim(note), 3000), responded_at = now(), date = current_date where id = approval_id;
  insert into public.messages (client_id, sender, sender_name, from_role, body)
  values (a.client_id, auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''), 'client', 'Changes requested on ' || a.title || ': ' || left(trim(note), 3000));
end $$;
revoke all on function public.request_changes(bigint, text) from public;
grant execute on function public.request_changes(bigint, text) to authenticated;

-- Clients see their approvals update live.
do $$ begin alter publication supabase_realtime add table public.approvals; exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';

-- "What we're working on right now", shown to the client above their progress tracker.
alter table public.clients
  add column if not exists working_on text not null default '' check (length(working_on) <= 200),
  add column if not exists working_on_at timestamptz;
notify pgrst, 'reload schema';
