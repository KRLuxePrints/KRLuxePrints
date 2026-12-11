-- Inquiries: the business name (or "N/A") and what the visitor ticked in the price estimator.
alter table public.bookings add column if not exists business text not null default '' check (length(business) <= 200);
-- [{ "label": "Subscriptions", "amount": 600, "quoted": false }], plus a total. Shown to staff and copied into a new quote.
alter table public.bookings add column if not exists estimate jsonb;

-- Payment plans on quotes: one or more payments that add up to 100% of the total.
-- [{ "label": "Deposit", "pct": 50, "due": "before" | "during" | "delivery",
--    "requested_at": null, "paid_at": null, "amount_paid": null }]
-- The first payment is paid when the client accepts. Staff request the others from the control center,
-- and the client pays each one from their quote link. deposit_pct stays equal to the first payment's %.
alter table public.quotes add column if not exists payments jsonb not null default '[]';
