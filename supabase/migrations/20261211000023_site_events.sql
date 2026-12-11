-- Problems reported while sites are in use (page errors, failed prints, failed checkouts, server errors)
-- and by the automatic page crawl and browser walk-through. Same problem within an hour = one row, count goes up.
create table if not exists public.site_events (
  id bigint generated always as identity primary key,
  client_id uuid references public.clients(id) on delete cascade, -- null = our own site (krwebwork.com)
  source text not null default 'site',   -- site | crawl | journey
  kind text not null,                    -- js_error | server_error | print_failed | checkout_failed | page_broken | journey_failed
  message text not null,
  page text not null default '',
  count int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  resolved_at timestamptz,
  fp text not null                       -- client + kind + message, to group repeats
);
create index if not exists site_events_open on public.site_events (fp, last_at desc);
create index if not exists site_events_client on public.site_events (client_id, last_at desc);
alter table public.site_events enable row level security;
drop policy if exists "staff read site events" on public.site_events;
create policy "staff read site events" on public.site_events for select using (public.is_staff());
drop policy if exists "staff update site events" on public.site_events;
create policy "staff update site events" on public.site_events for update using (public.is_staff());

-- One row per browser walk-through run (every hour from GitHub Actions): what it did on each site.
create table if not exists public.journey_runs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  results jsonb not null default '[]'
);
alter table public.journey_runs enable row level security;
drop policy if exists "staff read journey runs" on public.journey_runs;
create policy "staff read journey runs" on public.journey_runs for select using (public.is_staff());
