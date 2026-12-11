-- Case numbers: every problem under Site health gets its own number, per site (AFA0003, ST0015, KR0002).
-- The prefix is the client's case_prefix if set, otherwise the first word of its name when that is
-- in capitals (AFA Biosciences -> AFA, RIVA Nutrition -> RIVA), otherwise its first two letters
-- (StatPeptides -> ST, Vyal Cases -> VY). Our own site is KR. Numbers count up per prefix and are
-- never reused. The bell alert and the agent's report for a problem carry the same number, so the
-- whole story of a case (found, alerted, handed to the agent, fixed) can be looked up by it.

alter table public.clients add column if not exists case_prefix text;          -- optional override, letters only
alter table public.site_events add column if not exists case_no text;
alter table public.notifications add column if not exists case_no text;
create unique index if not exists site_events_case_no on public.site_events (case_no) where case_no is not null;
create index if not exists notifications_case_no on public.notifications (case_no) where case_no is not null;

create table if not exists public.case_counters (prefix text primary key, n int not null default 0);
alter table public.case_counters enable row level security; -- no policies: only the functions below write it

create or replace function public.case_prefix_for(cid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select coalesce(
       nullif(upper(regexp_replace(coalesce(c.case_prefix, ''), '[^A-Za-z]', '', 'g')), ''),
       case when split_part(c.name, ' ', 1) ~ '^[A-Z]{2,5}$' then split_part(c.name, ' ', 1)
            else nullif(upper(left(regexp_replace(c.name, '[^A-Za-z]', '', 'g'), 2)), '') end)
     from public.clients c where c.id = cid),
    'KR')
$$;

create or replace function public.next_case_no(cid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare p text := case when cid is null then 'KR' else public.case_prefix_for(cid) end; k int;
begin
  insert into public.case_counters (prefix, n) values (p, 1)
    on conflict (prefix) do update set n = public.case_counters.n + 1
    returning n into k;
  return p || lpad(k::text, 4, '0');
end $$;
revoke execute on function public.next_case_no(uuid) from public, anon, authenticated;

create or replace function public.site_event_case() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.case_no is null then new.case_no := public.next_case_no(new.client_id); end if;
  return new;
end $$;
drop trigger if exists site_events_case on public.site_events;
create trigger site_events_case before insert on public.site_events for each row execute function public.site_event_case();

-- Number the problems already recorded, oldest first.
do $$ declare r record; begin
  for r in select id, client_id from public.site_events where case_no is null order by first_at, id loop
    update public.site_events set case_no = public.next_case_no(r.client_id) where id = r.id;
  end loop;
end $$;
