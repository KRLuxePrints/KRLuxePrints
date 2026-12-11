-- Balances agreed but not payable yet, e.g. "$5,000 on completion". The client sees them as coming up (no Pay
-- button); staff turn one into a real Stripe invoice with "Invoice now" when it's due, which voids this row.
alter table public.invoices drop constraint if exists invoices_status_check;
alter table public.invoices add constraint invoices_status_check check (status in ('due', 'paid', 'void', 'upcoming'));
alter table public.invoices add column if not exists due_when text not null default '' check (length(due_when) <= 120);
