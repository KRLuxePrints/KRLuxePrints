-- Outage reports: once an outage is over, the client gets a short report (start, how long, cause, fix)
-- in their dashboard messages and by email. reported_at makes sure it's sent once.
-- auto_outage_reports lets you turn the automatic ones off for a client and write them yourself.
alter table public.incidents add column if not exists reported_at timestamptz;
alter table public.monitoring add column if not exists auto_outage_reports boolean not null default true;
-- Outages already in the history count as reported, so turning this on doesn't send old news.
update public.incidents set reported_at = now() where reported_at is null;
notify pgrst, 'reload schema';
