-- Which payment methods a client may use for a quote's payments (chosen per quote in the control center).
-- Stripe payment method types: card (includes Apple Pay and Google Pay), us_bank_account (ACH), affirm, klarna, cashapp.
alter table public.quotes add column if not exists pay_methods text[] not null default '{card,us_bank_account}'
  check (pay_methods <@ array['card', 'us_bank_account', 'affirm', 'klarna', 'cashapp']::text[] and cardinality(pay_methods) >= 1);
