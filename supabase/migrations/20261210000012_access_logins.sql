-- Logins for accounts that can't add us as a user (some hosting, email and supplier accounts).
-- The studio asks with kind = 'login'; the client types the login on their dashboard.
-- The login itself never touches these tables in plain text: the vault edge function encrypts it
-- (AES-256-GCM, key in the VAULT_KEY secret) and stores only the scrambled result in access_secrets.
-- access_secrets has row-level security on and no policies, so nobody can read it through the API,
-- not even staff: only the vault function can, and it checks who is asking first.
alter table public.access_requests add column if not exists kind text not null default 'invite';
alter table public.access_requests drop constraint if exists access_requests_kind_check;
alter table public.access_requests add constraint access_requests_kind_check check (kind in ('invite', 'login'));
alter table public.access_requests add column if not exists login_saved_at timestamptz;   -- when the client sent it
alter table public.access_requests add column if not exists login_viewed_at timestamptz;  -- last time staff opened it
alter table public.access_requests add column if not exists login_deleted_at timestamptz; -- when it was deleted

create table if not exists public.access_secrets (
  request_id bigint primary key references public.access_requests (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  iv text not null,
  data text not null,
  created_at timestamptz not null default now()
);
alter table public.access_secrets enable row level security;
revoke all on public.access_secrets from anon, authenticated;
notify pgrst, 'reload schema';
