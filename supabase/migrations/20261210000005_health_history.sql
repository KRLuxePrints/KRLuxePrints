-- Health history for the client's Health pages, kept for 90 days:
--   uptime_days    uptime % and minutes down for each day (filled by the nightly site check from UptimeRobot)
--   speed_checks   every Google speed score (nightly, and when a client opens Health and the last check is over a day old)
--   backups        every backup the site's backup job reports, or that staff record by hand
-- Outages get the time they started, the cause and the fix. Work log entries get the time they were logged.
-- The nightly check removes rows older than 90 days from these three tables.

create table public.uptime_days (
  client_id uuid not null references public.clients (id) on delete cascade,
  day date not null,
  uptime numeric(6,3),
  down_minutes int not null default 0,
  primary key (client_id, day)
);

create table public.speed_checks (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  checked_at timestamptz not null default now(),
  mobile int,
  desktop int
);
create index on public.speed_checks (client_id, checked_at desc);

create table public.backups (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  at timestamptz not null default now(),
  source text not null default 'automatic' check (source in ('automatic', 'manual')),
  note text not null default ''
);
create index on public.backups (client_id, at desc);

do $$
declare t text;
begin
  foreach t in array array['uptime_days','speed_checks','backups'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "client reads own rows" on public.%I for select using (client_id = public.my_client() or public.is_staff())', t);
    execute format('create policy "staff manage rows" on public.%I for all using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
end $$;

-- Outages: when it started, what caused it and how it was fixed
alter table public.incidents add column if not exists started_at timestamptz;
alter table public.incidents add column if not exists cause text not null default '';
alter table public.incidents add column if not exists fix text not null default '';

-- Work log: the time each entry was logged (older entries keep just their date)
alter table public.worklog add column if not exists created_at timestamptz;
alter table public.worklog alter column created_at set default now();

-- When the speed scores were last checked (clients can trigger a fresh check at most once a day)
alter table public.health add column if not exists speed_checked_at timestamptz;

-- The last backup already on record starts the backup history
insert into public.backups (client_id, at, source)
select client_id, last_backup, 'automatic' from public.health where last_backup is not null;

-- Requests: what we did, and when we started and finished (shown when the client opens a request)
alter table public.requests add column if not exists resolution text not null default '' check (length(resolution) <= 5000);
alter table public.requests add column if not exists started_at timestamptz;
alter table public.requests add column if not exists done_at timestamptz;
