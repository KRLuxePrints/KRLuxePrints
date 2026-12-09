-- Client portal: every table a client dashboard reads, with row-level security.
-- Clients only ever see rows for their own client_id. Staff see and edit everything.

create extension if not exists pgcrypto;

-- ---------- core ----------
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact_name text not null default '',
  email text not null,
  project text not null default '',
  platform text not null default 'Shopify',
  site text not null default '',
  phase text not null default 'build' check (phase in ('build', 'live')),
  started date,
  launch date,
  preview_url text not null default '',
  -- kept in step with Stripe by the stripe-webhook function
  plan_name text,
  plan_price numeric(10,2),
  plan_hours numeric(5,2),
  plan_since date,
  cycle_start date,
  renews date,
  cancel_at date,
  stripe_customer_id text unique,
  stripe_subscription_id text,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'client' check (role in ('client', 'staff')),
  full_name text not null default '',
  client_id uuid references public.clients (id) on delete set null,
  created_at timestamptz not null default now()
);

-- A profile is made for every new login. Who it belongs to is set by staff (the admin function), never by the user.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'staff')
$$;

create function public.my_client() returns uuid
language sql stable security definer set search_path = public as $$
  select client_id from public.profiles where id = auth.uid()
$$;

-- ---------- build tracking ----------
create table public.stages (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  position int not null default 0,
  name text not null,
  when_text text not null default '',
  status text not null default 'upcoming' check (status in ('done', 'current', 'upcoming'))
);

create table public.tasks (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  grp text not null default 'Pages',
  title text not null,
  status text not null default 'not started' check (status in ('done', 'in progress', 'waiting on you', 'not started')),
  position int not null default 0
);

create table public.waiting (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  task text not null,
  due date,
  done boolean not null default false
);

create table public.approvals (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  title text not null,
  status text not null default 'ready for review' check (status in ('ready for review', 'approved', 'change requested')),
  date date not null default current_date,
  url text not null default ''
);

create table public.updates (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  date date not null default current_date,
  body text not null
);

-- ---------- conversation and requests ----------
create table public.messages (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  sender uuid references auth.users (id) on delete set null default auth.uid(),
  sender_name text not null default '',
  from_role text not null check (from_role in ('client', 'staff')),
  body text not null check (length(body) between 1 and 5000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.requests (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  type text not null check (type in ('glitch', 'edit')),
  title text not null check (length(title) between 1 and 200),
  detail text not null default '' check (length(detail) <= 5000),
  urgency text not null default '' check (urgency in ('', 'orders', 'broken', 'minor')),
  status text not null default 'new' check (status in ('new', 'in progress', 'waiting on you', 'done')),
  hours numeric(5,2),
  file_path text,
  created_at timestamptz not null default now()
);

create table public.worklog (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  date date not null default current_date,
  title text not null,
  kind text not null check (kind in ('fix', 'edit', 'care')),
  hours numeric(5,2) not null default 0,
  counted boolean not null default false,
  request_id bigint references public.requests (id) on delete set null
);

-- ---------- billing ----------
create table public.invoices (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  stripe_invoice_id text unique,
  number text not null default '',
  label text not null default '',
  amount numeric(10,2) not null default 0,
  status text not null default 'due' check (status in ('due', 'paid', 'void')),
  due date,
  hosted_url text not null default '',
  pdf_url text not null default '',
  date date not null default current_date
);

-- Third-party services the client pays for directly (Shopify, apps, domain...). Our own plan comes from clients.plan_*.
create table public.services (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  name text not null,
  provider text not null default '',
  price numeric(10,2),
  cycle text not null default 'month' check (cycle in ('month', 'year')),
  note text not null default ''
);

-- ---------- site ----------
create table public.health (
  client_id uuid primary key references public.clients (id) on delete cascade,
  uptime numeric(6,3),
  speed_mobile int,
  speed_desktop int,
  last_backup timestamptz,
  checked_at timestamptz not null default now()
);

create table public.incidents (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  date date not null default current_date,
  body text not null,
  minutes int not null default 0
);

create table public.reports (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  label text not null,
  url text not null default '',
  date date not null default current_date
);

create table public.access (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  account text not null,
  who text not null default '',
  since date not null default current_date
);

create table public.links (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  label text not null,
  url text not null default '',
  position int not null default 0
);

create index on public.messages (client_id, created_at);
create index on public.requests (client_id, created_at);
create index on public.worklog (client_id, date);
create index on public.invoices (client_id, date);

-- ---------- row-level security ----------
alter table public.clients enable row level security;
alter table public.profiles enable row level security;

create policy "client reads own client" on public.clients for select using (id = public.my_client() or public.is_staff());
create policy "staff manage clients" on public.clients for all using (public.is_staff()) with check (public.is_staff());

create policy "read own profile" on public.profiles for select using (id = auth.uid() or public.is_staff());
create policy "staff manage profiles" on public.profiles for all using (public.is_staff()) with check (public.is_staff());

do $$
declare t text;
begin
  foreach t in array array['stages','tasks','waiting','approvals','updates','messages','requests','worklog','invoices','services','health','incidents','reports','access','links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "client reads own rows" on public.%I for select using (client_id = public.my_client() or public.is_staff())', t);
    execute format('create policy "staff manage rows" on public.%I for all using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
end $$;

-- Clients may only add messages and requests for themselves, as themselves.
create policy "client sends messages" on public.messages for insert
  with check (client_id = public.my_client() and from_role = 'client' and sender = auth.uid() and read_at is null);
create policy "client sends requests" on public.requests for insert
  with check (client_id = public.my_client() and created_by = auth.uid() and status = 'new' and hours is null);

-- Approving a design: the only change a client can make to an existing row.
create function public.approve_design(approval_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare a public.approvals;
begin
  select * into a from public.approvals where id = approval_id;
  if a.id is null or a.client_id is distinct from public.my_client() then
    raise exception 'not allowed';
  end if;
  if a.status = 'approved' then return; end if;
  update public.approvals set status = 'approved', date = current_date where id = approval_id;
  insert into public.messages (client_id, sender, sender_name, from_role, body)
  values (a.client_id, auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''), 'client', 'Approved: ' || a.title);
end $$;
revoke all on function public.approve_design(bigint) from public;
grant execute on function public.approve_design(bigint) to authenticated;
