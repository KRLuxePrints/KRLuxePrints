-- Unread count for clients: the dashboard shows a red number on the Messages tab
-- for messages from the studio the client hasn't opened yet. Opening the tab
-- calls this to mark them read. Clients can't update messages directly.
create or replace function public.mark_messages_read() returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_client() is null then return; end if;
  update public.messages set read_at = now()
   where client_id = public.my_client() and from_role = 'staff' and read_at is null;
end $$;

revoke all on function public.mark_messages_read() from public;
grant execute on function public.mark_messages_read() to authenticated;
