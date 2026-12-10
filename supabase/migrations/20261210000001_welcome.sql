-- First-visit welcome on the client dashboard: the client tells us their name, then sees a short tour.
-- welcomed_at is set when they finish or skip it, so it shows once per person (on any device).
alter table public.profiles add column if not exists welcomed_at timestamptz;

-- Clients can't edit their profile directly (staff manage profiles), so this does only these two things, only for the caller.
create or replace function public.finish_welcome(p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.profiles
     set full_name = coalesce(nullif(left(trim(p_name), 120), ''), full_name),
         welcomed_at = coalesce(welcomed_at, now())
   where id = auth.uid();
end $$;

revoke all on function public.finish_welcome(text) from public, anon;
grant execute on function public.finish_welcome(text) to authenticated;
