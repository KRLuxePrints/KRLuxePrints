-- Sales side: appointment bookings from the website, quotes clients accept and pay a deposit on,
-- reviews clients submit for the website, and the onboarding form clients fill in after booking.

-- ---------- bookings ----------
-- Written only by the site-forms function (service role), so there is no public insert policy.
create table public.bookings (
  id bigint generated always as identity primary key,
  name text not null check (length(name) between 1 and 200),
  email text not null check (length(email) between 3 and 320),
  phone text not null default '' check (length(phone) <= 50),
  meet text not null default '' check (length(meet) <= 60),
  slot timestamptz,                                   -- the time they picked, if any
  slot_text text not null default '' check (length(slot_text) <= 120),
  timezone text not null default '' check (length(timezone) <= 60),
  site text not null default '' check (length(site) <= 300),
  package text not null default '' check (length(package) <= 100),
  launch text not null default '' check (length(launch) <= 100),
  about text not null default '' check (length(about) <= 5000),
  status text not null default 'new' check (status in ('new', 'confirmed', 'done', 'not a fit')),
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index on public.bookings (created_at);

-- ---------- quotes ----------
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default encode(gen_random_bytes(18), 'hex'),  -- the secret part of the client's link
  business text not null default '',
  contact_name text not null default '',
  email text not null default '',
  title text not null default 'Website project',
  intro text not null default '',
  items jsonb not null default '[]',                 -- [{ "label": "...", "detail": "...", "amount": 1234 }]
  total numeric(10,2) not null default 0,            -- kept in step with items by a trigger
  deposit_pct int not null default 50 check (deposit_pct between 0 and 100),
  timeline text not null default '',
  valid_until date,
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'paid', 'declined')),
  accepted_at timestamptz,
  accepted_name text,
  paid_at timestamptz,
  deposit_paid numeric(10,2),
  stripe_session_id text,
  stripe_customer_id text,
  booking_id bigint references public.bookings (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  created_at timestamptz not null default now()
);

create function public.quote_total() returns trigger language plpgsql as $$
begin
  new.total := coalesce((select sum(coalesce((i ->> 'amount')::numeric, 0)) from jsonb_array_elements(new.items) i), 0);
  return new;
end $$;
create trigger quote_total before insert or update of items on public.quotes for each row execute function public.quote_total();

-- ---------- reviews ----------
-- Submitted through the site-forms function. Only approved reviews are public, and never the email address.
create table public.reviews (
  id bigint generated always as identity primary key,
  name text not null check (length(name) between 1 and 120),
  role text not null default '' check (length(role) <= 160),    -- e.g. "Founder, Vyal"
  project text not null default '' check (length(project) <= 160),
  body text not null check (length(body) between 10 and 1200),
  rating int check (rating between 1 and 5),
  email text not null default '',
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------- onboarding ----------
create table public.onboarding (
  client_id uuid primary key references public.clients (id) on delete cascade,
  data jsonb not null default '{}',
  files jsonb not null default '[]',                 -- [{ "path": "<client id>/onboarding/...", "name": "...", "kind": "logo" }]
  submitted_at timestamptz,
  updated_at timestamptz not null default now()
);

-- ---------- row-level security ----------
alter table public.bookings enable row level security;
alter table public.quotes enable row level security;
alter table public.reviews enable row level security;
alter table public.onboarding enable row level security;

create policy "staff manage bookings" on public.bookings for all using (public.is_staff()) with check (public.is_staff());
create policy "staff manage quotes" on public.quotes for all using (public.is_staff()) with check (public.is_staff());
create policy "staff manage reviews" on public.reviews for all using (public.is_staff()) with check (public.is_staff());
create policy "anyone reads approved reviews" on public.reviews for select using (approved);
-- The public may only read these columns (so a reviewer's email stays private).
revoke select on public.reviews from anon;
grant select (id, name, role, project, body, rating, created_at) on public.reviews to anon;

create policy "client reads own onboarding" on public.onboarding for select using (client_id = public.my_client() or public.is_staff());
create policy "client starts own onboarding" on public.onboarding for insert with check (client_id = public.my_client());
create policy "client updates own onboarding" on public.onboarding for update using (client_id = public.my_client()) with check (client_id = public.my_client());
create policy "staff manage onboarding" on public.onboarding for all using (public.is_staff()) with check (public.is_staff());

-- Staff see new bookings arrive live in admin.
alter publication supabase_realtime add table public.bookings;

-- Onboarding uploads also take product spreadsheets and zipped brand kits.
update storage.buckets set file_size_limit = 26214400, allowed_mime_types = array[
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf',
  'text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'application/zip', 'application/x-zip-compressed'
] where id = 'uploads';
