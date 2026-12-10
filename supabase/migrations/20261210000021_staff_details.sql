-- Team member details shown and edited on the control center's Team page.
alter table public.profiles add column if not exists title text not null default '' check (length(title) <= 80);
alter table public.profiles add column if not exists phone text not null default '' check (length(phone) <= 40);
