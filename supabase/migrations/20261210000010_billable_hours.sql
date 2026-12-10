-- Hours to invoice: when a finished edit goes past the client's monthly hours (or they have no care plan),
-- that part is billable. It's kept on the work log until it's put on an invoice.
alter table public.worklog
  add column if not exists billable_hours numeric(6,2) not null default 0,
  add column if not exists invoice_id bigint references public.invoices (id) on delete set null;
notify pgrst, 'reload schema';
