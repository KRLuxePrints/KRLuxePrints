-- The auto-fix agent reports back on each problem it was given: what it found and whether you're needed.
alter table public.notifications
  add column if not exists agent_at timestamptz,
  add column if not exists agent_url text,
  add column if not exists agent_key text,               -- one-time key the agent uses to report back on this problem
  add column if not exists agent_status text,            -- working | fixed | no_problem | needs_you | not_fixed
  add column if not exists agent_summary text,
  add column if not exists agent_code boolean not null default false, -- it pushed a code change
  add column if not exists agent_done_at timestamptz;
notify pgrst, 'reload schema';
