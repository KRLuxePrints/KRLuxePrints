// Stripe calls this when invoices or subscriptions change, so the dashboard always shows what Stripe shows.
// Deployed with JWT checks off (see supabase/config.toml); every call is verified with the Stripe signing secret instead.
import Stripe from "npm:stripe@17";
import { admin, env, plans, sendEmail, stripe } from "../_shared/util.ts";

const day = (t?: number | null) => (t ? new Date(t * 1000).toISOString().slice(0, 10) : null);

Deno.serve(async (req) => {
  const sig = req.headers.get("stripe-signature");
  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe().webhooks.constructEventAsync(raw, sig ?? "", env("STRIPE_WEBHOOK_SECRET"), undefined, Stripe.createSubtleCryptoProvider());
  } catch {
    return new Response("Bad signature", { status: 400 });
  }
  const db = admin();
  const clientFor = async (customer: string | Stripe.Customer | Stripe.DeletedCustomer | null) => {
    const id = typeof customer === "string" ? customer : customer?.id;
    if (!id) return null;
    const { data } = await db.from("clients").select("id").eq("stripe_customer_id", id).maybeSingle();
    return data?.id ?? null;
  };

  try {
    if (event.type.startsWith("invoice.")) {
      const inv = event.data.object as Stripe.Invoice;
      const clientId = await clientFor(inv.customer);
      if (clientId && inv.status && inv.status !== "draft" && inv.id) {
        const status = inv.status === "paid" ? "paid" : inv.status === "void" || inv.status === "uncollectible" ? "void" : "due";
        const label = inv.description || inv.lines?.data?.map((l) => l.description).filter(Boolean).join(", ") || "Invoice";
        await db.from("invoices").upsert({
          client_id: clientId, stripe_invoice_id: inv.id, number: inv.number ?? "", label: label.slice(0, 200),
          amount: (inv.status === "paid" ? inv.amount_paid : inv.amount_due) / 100, status,
          due: day(inv.due_date), hosted_url: inv.hosted_invoice_url ?? "", pdf_url: inv.invoice_pdf ?? "", date: day(inv.created),
        }, { onConflict: "stripe_invoice_id" });
      }
    }

    // A client paid the deposit on their quote page.
    // Card deposits are paid at checkout; bank (ACH) deposits clear a few days later ("async_payment_succeeded").
    if (event.type === "checkout.session.async_payment_failed") {
      const cs = event.data.object as Stripe.Checkout.Session;
      if (cs.metadata?.quote_id) await sendEmail(Deno.env.get("STUDIO_EMAIL") ?? "", "A bank payment failed",
        [`The bank payment for quote ${cs.metadata.quote_id} (payment ${Number(cs.metadata.payment_index ?? 0) + 1}) didn't go through (e.g. not enough funds). It's still unpaid: ask the client to pay again from their quote link.`],
        { url: `${env("SITE_URL").replace(/\/$/, "")}/control-center#quotes`, label: "Open in admin" });
    }
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const cs = event.data.object as Stripe.Checkout.Session;
      const quoteId = cs.metadata?.quote_id;
      if (quoteId && cs.payment_status === "paid") {
        const { data: q } = await db.from("quotes").select("id, status, business, contact_name, title, client_id, payments, deposit_paid").eq("id", quoteId).maybeSingle();
        // Which payment of the plan this was (older checkouts have none: that's the first one, the deposit).
        const idx = Number(cs.metadata?.payment_index ?? 0) || 0;
        const plan = Array.isArray(q?.payments) ? [...q!.payments] : [];
        const already = plan[idx]?.paid_at || (!plan.length && q?.status === "paid");
        if (q && !already) {
          const amount = (cs.amount_total ?? 0) / 100, now = new Date().toISOString();
          const customer = typeof cs.customer === "string" ? cs.customer : cs.customer?.id ?? null;
          if (plan[idx]) plan[idx] = { ...plan[idx], paid_at: now, amount_paid: amount, session: cs.id };
          const paidTotal = plan.length ? plan.reduce((a, p) => a + Number(p.amount_paid || 0), 0) : amount;
          await db.from("quotes").update({
            ...(plan.length ? { payments: plan } : {}),
            deposit_paid: paidTotal,
            ...(idx === 0 ? { status: "paid", paid_at: now, stripe_session_id: cs.id, stripe_customer_id: customer } : {}),
          }).eq("id", q.id);
          const label = plan[idx]?.label || "Deposit", of = plan.length > 1 ? ` (payment ${idx + 1} of ${plan.length})` : "";
          // Already a client: the payment shows on their Billing tab straight away.
          if (q.client_id) await db.from("invoices").insert({ client_id: q.client_id, label: `${label}${of}, ${q.title}`.slice(0, 200), amount, status: "paid", date: now.slice(0, 10) });
          await sendEmail(Deno.env.get("STUDIO_EMAIL") ?? "", `${idx === 0 ? "Deposit" : "Payment"} paid: ${q.business || q.contact_name}`, [
            `The ${amount.toLocaleString("en-US", { style: "currency", currency: "USD" })} ${label.toLowerCase()}${of} for "${q.title}" is paid.`,
            idx === 0 && !q.client_id ? "Open the quote and press Create client to set up their dashboard." : `Paid so far: ${paidTotal.toLocaleString("en-US", { style: "currency", currency: "USD" })}.`],
            { url: `${env("SITE_URL").replace(/\/$/, "")}/control-center#quotes/${q.id}`, label: "Open in admin" });
        }
      }
    }

    if (event.type.startsWith("customer.subscription.")) {
      const sub = event.data.object as Stripe.Subscription & { current_period_start?: number; current_period_end?: number };
      const clientId = await clientFor(sub.customer);
      if (clientId) {
        const item = sub.items.data[0] as Stripe.SubscriptionItem & { current_period_start?: number; current_period_end?: number };
        const plan = plans().find((p) => p.stripe_price === item?.price?.id);
        const ended = event.type === "customer.subscription.deleted" || sub.status === "canceled" || sub.status === "incomplete_expired";
        await db.from("clients").update(ended ? {
          plan_name: null, plan_price: null, plan_hours: null, cycle_start: null, renews: null, cancel_at: null, stripe_subscription_id: null,
        } : {
          stripe_subscription_id: sub.id,
          plan_name: plan?.name ?? item?.price?.nickname ?? "Care plan",
          // A plan we give for free (subscription metadata complimentary=true, with a 100%-off coupon) counts as $0.
          plan_price: sub.metadata?.complimentary === "true" ? 0 : plan?.price ?? (item?.price?.unit_amount ?? 0) / 100,
          plan_hours: plan?.hours ?? 0,
          plan_since: day(sub.start_date),
          cycle_start: day(item?.current_period_start ?? sub.current_period_start),
          renews: day(item?.current_period_end ?? sub.current_period_end),
          cancel_at: sub.cancel_at ? day(sub.cancel_at) : null,
        }).eq("id", clientId);
      }
    }
  } catch (e) {
    console.error(e);
    return new Response("Error", { status: 500 }); // Stripe retries
  }
  return new Response("ok");
});
