-- Client emails for progress: every step change, stage change and piece of finished work is queued here by
-- database triggers (so nothing is missed, whichever screen it was done from). The client-email function sends
-- the queue every minute, one email per client per batch, each kind with its own template.
create table if not exists public.email_outbox (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  kind text not null check (kind in ('stage', 'phase', 'work', 'completed')),
  payload jsonb not null default '{}',
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  note text not null default ''
);
create index if not exists email_outbox_unsent on public.email_outbox (created_at) where sent_at is null;
alter table public.email_outbox enable row level security;
drop policy if exists "staff read outbox" on public.email_outbox;
create policy "staff read outbox" on public.email_outbox for select using (public.is_staff());

-- Only clients with an email address get anything.
create or replace function public.queue_client_email(cid uuid, k text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.clients where id = cid and coalesce(email, '') <> '') then
    insert into public.email_outbox (client_id, kind, payload) values (cid, k, p);
  end if;
end $$;

-- A new stage starting (Discovery, Design, Build, Final checks, Launch). One email per stage, not per step
-- inside it; the finished site gets its own email from complete_order.
create or replace function public.email_on_stage() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status = 'current' then
    perform public.queue_client_email(new.client_id, 'stage', jsonb_build_object('stage', new.name, 'status', new.status));
  end if;
  return new;
end $$;
drop trigger if exists stages_email on public.stages;
create trigger stages_email after update of status on public.stages for each row execute function public.email_on_stage();

drop trigger if exists clients_email_phase on public.clients;
drop function if exists public.email_on_phase();

-- Finished work logged on their site. Work done for one of their requests is announced by the request's own
-- message instead, so it isn't emailed twice.
create or replace function public.email_on_work() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.request_id is null then
    perform public.queue_client_email(new.client_id, 'work', jsonb_build_object('title', new.title, 'kind', new.kind, 'hours', new.hours, 'counted', new.counted, 'date', new.date));
  end if;
  return new;
end $$;
drop trigger if exists worklog_email on public.worklog;
create trigger worklog_email after insert on public.worklog for each row execute function public.email_on_work();
