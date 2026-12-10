-- Messages come in two kinds:
--   chat   : messages a person actually wrote (client or studio). These live in chats.
--   update : automatic notes about work: finished requests, approvals, access, outage reports, plan changes.
-- Updates are shown in their own box and are never part of a chat.
alter table public.messages add column if not exists kind text not null default 'chat';
do $$ begin
  alter table public.messages add constraint messages_kind_check check (kind in ('chat', 'update'));
exception when duplicate_object then null; end $$;

-- Notes written by the database's own functions (approve, ask for changes, grant access) are updates.
create or replace function public.message_is_update(b text) returns boolean
language sql immutable as $$
  select b ~ '^(Approved: |Changes requested on |I''ve given you access: |I''ve sent the login for |I deleted the stored login for )'
$$;

create or replace function public.message_chat() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.chats;
begin
  if new.kind = 'update' or public.message_is_update(new.body) then
    new.kind := 'update';
    new.chat_id := null;
    return new;
  end if;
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

-- Move the automatic notes already sent out of the chats.
update public.messages set kind = 'update', chat_id = null
where kind = 'chat' and (
  public.message_is_update(body)
  or body ~ '^(Done: |Outage report|Plan change: |Please remove your access to |Your appointment is confirmed|A friendly reminder|We''ve cancelled your |Your site is finished and fully handed over)'
);

-- Chats left with no messages after that (e.g. one that only held a "Done" note) are removed.
delete from public.chats c
where not exists (select 1 from public.messages m where m.chat_id = c.id);

notify pgrst, 'reload schema';
