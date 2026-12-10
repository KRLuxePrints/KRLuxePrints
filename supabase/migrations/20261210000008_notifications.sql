-- The bell in the control center: one list of everything that happened, for staff.
-- Rows are added by database triggers, so every way something arrives (dashboard, website form, Stripe, the site checks)
-- lands here without each page having to remember to send one.
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  kind text not null,                       -- message, request, booking, review, quote, invoice, approval, access, outage, onboarding
  title text not null,
  body text not null default '',
  client_id uuid references public.clients (id) on delete cascade,
  tab text not null default '',             -- where clicking it goes: a client tab (messages, requests, …) or a studio view (bookings, quotes/<id>, reviews)
  urgent boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_created on public.notifications (created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "staff manage notifications" on public.notifications;
create policy "staff manage notifications" on public.notifications for all using (public.is_staff()) with check (public.is_staff());
do $$ begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end $$;

-- Reads columns through jsonb so one function serves every table, and never blocks the original save if something goes wrong.
create or replace function public.notify_staff() returns trigger language plpgsql security definer set search_path = public as $$
declare
  j jsonb := to_jsonb(NEW);
  o jsonb := case when TG_OP = 'UPDATE' then to_jsonb(OLD) else '{}'::jsonb end;
  cid uuid := nullif(j->>'client_id', '')::uuid;
  cname text;
  k text; t text; b text := ''; tb text := ''; urg boolean := false;
  changed boolean := (j->>'status') is distinct from (o->>'status');
begin
  cname := coalesce((select name from clients where id = cid), 'A client');

  if TG_TABLE_NAME = 'messages' and TG_OP = 'INSERT' and j->>'from_role' = 'client'
     and j->>'body' not like 'Approved: %' and j->>'body' not like 'Changes requested on %' then -- approvals get their own notification
    k := 'message'; t := 'Message from ' || cname; b := j->>'body'; tb := 'messages';
  elsif TG_TABLE_NAME = 'requests' and TG_OP = 'INSERT' then
    urg := j->>'urgency' = 'orders';
    k := 'request'; t := case when urg then 'URGENT: ' else '' end || case when j->>'type' = 'glitch' then 'Glitch' else 'Edit request' end || ' from ' || cname; b := j->>'title'; tb := 'requests';
  elsif TG_TABLE_NAME = 'bookings' and TG_OP = 'INSERT' then
    k := 'booking'; tb := 'bookings';
    if cid is not null then
      urg := true; t := 'Priority appointment: ' || cname;
      b := coalesce(nullif(j->>'topic', ''), 'Appointment') || ' · ' || case when (j->>'asap')::boolean then 'as soon as possible' else coalesce(nullif(j->>'slot_text', ''), 'no time picked') end;
    else
      t := 'Appointment request: ' || (j->>'name'); b := coalesce(nullif(j->>'slot_text', ''), 'no time picked') || coalesce(' · ' || nullif(j->>'package', ''), '');
    end if;
  elsif TG_TABLE_NAME = 'reviews' and TG_OP = 'INSERT' then
    k := 'review'; t := 'New review from ' || (j->>'name'); b := j->>'body'; tb := 'reviews';
  elsif TG_TABLE_NAME = 'quotes' and TG_OP = 'UPDATE' and changed and j->>'status' in ('accepted', 'paid', 'declined') then
    k := 'quote'; t := case j->>'status' when 'accepted' then 'Quote accepted: ' when 'paid' then 'Deposit paid: ' else 'Quote declined: ' end || coalesce(nullif(j->>'business', ''), nullif(j->>'contact_name', ''), 'a quote');
    b := j->>'title'; tb := 'quotes/' || (j->>'id');
  elsif TG_TABLE_NAME = 'invoices' and TG_OP = 'UPDATE' and changed and j->>'status' = 'paid' then
    k := 'invoice'; t := 'Invoice paid: ' || cname; b := '$' || (j->>'amount') || coalesce(' · ' || nullif(j->>'label', ''), ''); tb := 'billing';
  elsif TG_TABLE_NAME = 'approvals' and TG_OP = 'UPDATE' and changed and j->>'status' in ('approved', 'change requested') then
    k := 'approval'; t := cname || case when j->>'status' = 'approved' then ' approved: ' else ' asked for changes: ' end || (j->>'title'); tb := 'build';
  elsif TG_TABLE_NAME = 'access_requests' and TG_OP = 'UPDATE' and changed and j->>'status' = 'granted' then
    k := 'access'; t := cname || ' gave access: ' || (j->>'account'); b := 'Check it works, then confirm it.'; tb := 'site';
  elsif TG_TABLE_NAME = 'incidents' and TG_OP = 'INSERT' then
    urg := true; k := 'outage'; t := 'Outage: ' || cname || ' site went down'; b := coalesce(nullif(j->>'cause', ''), j->>'body'); tb := 'site';
  elsif TG_TABLE_NAME = 'onboarding' and j->>'submitted_at' is not null and o->>'submitted_at' is null then
    k := 'onboarding'; t := cname || ' sent their onboarding form'; tb := 'build';
  end if;

  if k is not null then
    insert into notifications (kind, title, body, client_id, tab, urgent) values (k, left(t, 200), left(coalesce(b, ''), 300), cid, tb, urg);
    delete from notifications where created_at < now() - interval '90 days'; -- keep 90 days, like the rest of the history
  end if;
  return NEW;
exception when others then
  return NEW;
end $$;

do $$ declare t text; begin
  foreach t in array array['messages', 'requests', 'bookings', 'reviews', 'quotes', 'invoices', 'approvals', 'access_requests', 'incidents', 'onboarding'] loop
    execute format('drop trigger if exists notify_staff on public.%I', t);
    execute format('create trigger notify_staff after insert or update on public.%I for each row execute function public.notify_staff()', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
