-- What the studio built for a client: picked in the control center (Details tab), shown on their dashboard.
-- A plain list of item names, e.g. ["Custom-built store", "Wholesale portal", "Control center"].
alter table public.clients add column if not exists built jsonb not null default '[]';
