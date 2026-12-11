-- "Notify Agent" on an error in the control center: when the auto-fix agent was asked to look at it, and its session link.
alter table public.notifications
  add column if not exists agent_at timestamptz,
  add column if not exists agent_url text;
notify pgrst, 'reload schema';
