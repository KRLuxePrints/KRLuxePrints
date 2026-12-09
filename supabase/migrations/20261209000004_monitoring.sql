-- Automatic site health: uptime and outages from UptimeRobot, speed from Google PageSpeed,
-- and "last backup" pings from each site's backup job. Filled in nightly by the site-health function.

-- Staff-only settings per client. Clients never see this table (it holds the backup ping token).
create table public.monitoring (
  client_id uuid primary key references public.clients (id) on delete cascade,
  uptimerobot_id bigint,                                  -- found automatically by matching the site's domain; can be set by hand
  backup_token uuid not null default gen_random_uuid(),   -- secret the backup job sends with its "backup done" ping
  backup_alerted_at timestamptz,                          -- last time we emailed the studio about a late backup
  synced_at timestamptz,
  last_error text not null default ''
);
alter table public.monitoring enable row level security;
create policy "staff manage monitoring" on public.monitoring for all using (public.is_staff()) with check (public.is_staff());

-- Outages copied from UptimeRobot are keyed by their log id, so a nightly run never adds the same one twice.
alter table public.incidents add column source text;
create unique index incidents_source_key on public.incidents (source) where source is not null;
