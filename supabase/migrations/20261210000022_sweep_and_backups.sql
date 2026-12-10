-- Every-45-minute site check: what each run found, so the team is only messaged about new or fixed problems.
create table if not exists public.site_checks (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  checked int not null default 0,
  issues jsonb not null default '{}',
  report jsonb not null default '{}'
);
create index if not exists site_checks_at on public.site_checks (at desc);
alter table public.site_checks enable row level security;
drop policy if exists "staff read site checks" on public.site_checks;
create policy "staff read site checks" on public.site_checks for select using (public.is_staff());

-- Nightly backups go to a private storage bucket; this lists the files so old ones can be removed after 30 days.
insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict (id) do nothing;
create table if not exists public.backup_files (
  id bigint generated always as identity primary key,
  day date not null,
  path text not null
);
create index if not exists backup_files_day on public.backup_files (day);
alter table public.backup_files enable row level security;
