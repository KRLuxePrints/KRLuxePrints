-- 30 days of free revisions after delivery.
-- delivered_on is set automatically the day a client is first marked Live (staff can correct it).
-- For the 30 days after it, edits are free (they don't use care-plan hours), and a care plan bought in that
-- time starts, and is first charged, when the 30 days end (client-billing sets Stripe's trial_end).
alter table public.clients add column if not exists delivered_on date;
alter table public.clients add column if not exists free_until date generated always as (delivered_on + 30) stored;

create or replace function public.set_delivered_on() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.phase = 'live' and new.delivered_on is null
     and (tg_op = 'INSERT' or old.phase is distinct from 'live') then
    new.delivered_on := current_date;
  end if;
  return new;
end $$;

drop trigger if exists clients_delivered_on on public.clients;
create trigger clients_delivered_on before insert or update of phase on public.clients
  for each row execute function public.set_delivered_on();

-- Sites already live before this existed: their delivery was the launch date.
update public.clients set delivered_on = coalesce(launch, current_date)
 where phase = 'live' and delivered_on is null;

-- Edits logged before free_until (the 30 days after delivery) never use hours, whoever logs them.
create or replace function public.free_revision_edits() returns trigger
language plpgsql set search_path = public as $$
declare fu date;
begin
  if new.kind = 'edit' then
    select free_until into fu from public.clients where id = new.client_id;
    if fu is not null and new.date < fu then new.counted := false; end if;
  end if;
  return new;
end $$;

drop trigger if exists worklog_free_revisions on public.worklog;
create trigger worklog_free_revisions before insert or update of date, kind, counted on public.worklog
  for each row execute function public.free_revision_edits();
