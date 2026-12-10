-- Access requests: the studio asks a client for access to an account (Shopify, domain, Google, Meta, Stripe…).
-- The request shows on the client's dashboard with a link, our email to add and step-by-step instructions.
-- The client marks it given; staff confirm it, and it moves to "Who has access" (the access table).
create table if not exists public.access_requests (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  account text not null,                         -- e.g. "Shopify store"
  why text not null default '',                  -- what we need it for
  steps text not null default '',                -- how to give it, one step per line
  url text not null default '',                  -- where they do it
  invite_email text not null default '',         -- the email to add
  level text not null default '',                -- e.g. "Collaborator", "Editor"
  status text not null default 'requested' check (status in ('requested', 'granted', 'confirmed')),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  granted_at timestamptz,
  confirmed_at timestamptz
);
create index if not exists access_requests_client on public.access_requests (client_id);
alter table public.access_requests enable row level security;
drop policy if exists "client reads own rows" on public.access_requests;
drop policy if exists "staff manage rows" on public.access_requests;
create policy "client reads own rows" on public.access_requests for select using (client_id = public.my_client() or public.is_staff());
create policy "staff manage rows" on public.access_requests for all using (public.is_staff()) with check (public.is_staff());

-- The client's "I've given access" button. Clients can't edit the row directly; this only flips the status
-- and leaves a note in the message thread.
create or replace function public.grant_access(request_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r public.access_requests;
begin
  select * into r from public.access_requests where id = request_id;
  if r.id is null or r.client_id is distinct from public.my_client() then
    raise exception 'not allowed';
  end if;
  if r.status <> 'requested' then return; end if;
  update public.access_requests set status = 'granted', granted_at = now() where id = request_id;
  insert into public.messages (client_id, sender, sender_name, from_role, body)
  values (r.client_id, auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''), 'client',
          'I''ve given you access: ' || r.account || '.');
end $$;
revoke all on function public.grant_access(bigint) from public;
grant execute on function public.grant_access(bigint) to authenticated;
