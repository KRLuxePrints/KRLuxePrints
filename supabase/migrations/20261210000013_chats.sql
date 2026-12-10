-- Messages become chats. The client starts a "New chat" from their dashboard; both sides talk in it until
-- the studio closes it; then the client starts a new one. Each client has at most one open chat.
-- Closed chats stay readable for 90 days after closing, then the nightly health check deletes them
-- (and their messages).
create table if not exists public.chats (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  title text not null default '' check (length(title) <= 120),
  status text not null default 'open' check (status in ('open', 'closed')),
  started_by text not null default 'client' check (started_by in ('client', 'staff', 'system')),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references auth.users (id) on delete set null
);
create unique index if not exists chats_one_open on public.chats (client_id) where status = 'open';
create index if not exists chats_client on public.chats (client_id, created_at desc);
alter table public.chats enable row level security;
drop policy if exists "client reads own chats" on public.chats;
drop policy if exists "client starts a chat" on public.chats;
drop policy if exists "staff manage chats" on public.chats;
create policy "client reads own chats" on public.chats for select using (client_id = public.my_client() or public.is_staff());
create policy "client starts a chat" on public.chats for insert
  with check (client_id = public.my_client() and status = 'open' and closed_at is null and started_by = 'client');
create policy "staff manage chats" on public.chats for all using (public.is_staff()) with check (public.is_staff());

alter table public.messages add column if not exists chat_id bigint references public.chats (id) on delete cascade;
create index if not exists messages_chat on public.messages (chat_id);

-- Messages from before chats: one open "Earlier messages" chat per client, so nothing goes missing.
insert into public.chats (client_id, title, status, started_by, created_at)
select client_id, 'Earlier messages', 'open', 'system', min(created_at) from public.messages where chat_id is null group by client_id
on conflict do nothing;
update public.messages m set chat_id = c.id from public.chats c
where m.chat_id is null and c.client_id = m.client_id and c.status = 'open';

-- Every message lands in a chat. Without a chat id (automatic notes: approvals, access given, plan changes,
-- outage reports, "Done: …" replies) it joins the open chat, or starts one. Clients can't write into a closed chat.
create or replace function public.message_chat() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.chats;
begin
  if new.chat_id is not null then
    select * into c from public.chats where id = new.chat_id;
    if c.id is null or c.client_id <> new.client_id then raise exception 'chat not found'; end if;
    if c.status = 'open' then return new; end if;
    if new.from_role = 'client' then raise exception 'This chat is closed. Start a new chat to message us.'; end if;
    new.chat_id := null; -- staff writing to a closed chat: goes to the open one instead
  end if;
  select * into c from public.chats where client_id = new.client_id and status = 'open';
  if c.id is null then
    begin
      insert into public.chats (client_id, title, started_by)
      values (new.client_id, left(regexp_replace(new.body, '\s+', ' ', 'g'), 60), case when new.from_role = 'client' then 'client' else 'staff' end)
      returning * into c;
    exception when unique_violation then -- another message opened one at the same moment
      select * into c from public.chats where client_id = new.client_id and status = 'open';
    end;
  end if;
  new.chat_id := c.id;
  return new;
end $$;
drop trigger if exists messages_chat on public.messages;
create trigger messages_chat before insert on public.messages for each row execute function public.message_chat();

-- Staff close a chat, with a last message to the client. Returns that message's id (to email it).
create or replace function public.close_chat(chat bigint, note text default '') returns bigint
language plpgsql security definer set search_path = public as $$
declare c public.chats; mid bigint;
begin
  if not public.is_staff() then raise exception 'not allowed'; end if;
  select * into c from public.chats where id = chat;
  if c.id is null or c.status = 'closed' then return null; end if;
  insert into public.messages (client_id, chat_id, sender, sender_name, from_role, body)
  values (c.client_id, c.id, auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''), 'staff',
          coalesce(nullif(trim(note), ''), 'We''ve closed this chat. Need anything else? Start a new chat any time.'))
  returning id into mid;
  update public.chats set status = 'closed', closed_at = now(), closed_by = auth.uid() where id = chat;
  return mid;
end $$;
revoke all on function public.close_chat(bigint, text) from public;
grant execute on function public.close_chat(bigint, text) to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'chats') then
    alter publication supabase_realtime add table public.chats;
  end if;
end $$;
notify pgrst, 'reload schema';
