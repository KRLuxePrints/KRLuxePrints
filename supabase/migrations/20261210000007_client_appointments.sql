-- Appointments booked from inside the client dashboard (Messages tab), with priority for current clients.
-- Website visitors still book through the public form (site-forms function); these rows carry the client's id.
alter table public.bookings
  add column if not exists client_id uuid references public.clients (id) on delete cascade,
  add column if not exists created_by uuid references auth.users (id) on delete set null,
  add column if not exists topic text not null default '' check (length(topic) <= 100),
  add column if not exists asap boolean not null default false,     -- "as soon as you can" instead of a set time
  add column if not exists priority boolean not null default false; -- current client: confirmed first
create index if not exists bookings_client_idx on public.bookings (client_id);

-- A signed-in client books for their own business only, as themselves, and can't set the studio's fields.
drop policy if exists "client books own appointment" on public.bookings;
create policy "client books own appointment" on public.bookings for insert
  with check (client_id = public.my_client() and created_by = auth.uid() and status = 'new' and notes = '' and priority);
drop policy if exists "client reads own appointments" on public.bookings;
create policy "client reads own appointments" on public.bookings for select
  using (client_id is not null and client_id = public.my_client());
