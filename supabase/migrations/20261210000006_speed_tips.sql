-- Google's top speed suggestions for each site, saved by the nightly check (site-health).
-- A list of { title, ms, note }, biggest time saving first.
alter table public.health add column if not exists speed_tips jsonb not null default '[]'::jsonb;
