-- Four project stages instead of two: pre-build, building, final checks, live.
-- Anything that isn't 'live' still counts as "in build" for the client dashboard and site checks.
alter table public.clients drop constraint if exists clients_phase_check;
alter table public.clients add constraint clients_phase_check check (phase in ('pre', 'build', 'final', 'live'));
alter table public.clients alter column phase set default 'pre';

-- The launch date first agreed with the client. When the launch date moves, the dashboards
-- compare against this to show "Ahead of schedule" (earlier) or "A little behind" (later).
alter table public.clients add column if not exists launch_planned date;
update public.clients set launch_planned = launch where launch_planned is null and launch is not null;
