// Called by the client dashboard. Returns a Stripe page to send the client to:
//   { action: "portal" }                 card details, billing email, past receipts
//   { action: "plan", plan: "Care Plus" } choose a plan (checkout) or switch plan (portal)
//   { action: "cancel" }                 cancel at the end of the paid period (portal)
//   { action: "pay", invoice_id }        the hosted page for one open invoice
import { admin, caller, cors, env, json, plans, stripe } from "../_shared/util.ts";

// The 30 days of free revisions after delivery: a care plan bought in that time starts, and is first charged,
// when they end (Stripe trial_end). Checkout needs trial_end at least 48 hours ahead, so a plan bought in the
// last two days starts a day or so later instead of charging early.
function freeTrialEnd(freeUntil: string | null): number | undefined {
  if (!freeUntil) return undefined;
  const end = Date.parse(freeUntil + "T12:00:00Z");
  if (!(end > Date.now())) return undefined;
  return Math.floor(Math.max(end, Date.now() + 49 * 3600 * 1000) / 1000);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const me = await caller(req);
    if (!me || !me.client_id) return json({ error: "Not signed in" }, 401);
    const body = await req.json().catch(() => ({}));
    const db = admin();
    const { data: client } = await db.from("clients").select("*").eq("id", me.client_id).single();
    if (!client) return json({ error: "No client" }, 404);
    const s = stripe();
    const back = env("SITE_URL").replace(/\/$/, "") + "/dashboard#billing";

    let customer = client.stripe_customer_id as string | null;
    if (!customer) {
      const c = await s.customers.create({ email: client.email, name: client.name, metadata: { client_id: client.id } });
      customer = c.id;
      await db.from("clients").update({ stripe_customer_id: customer }).eq("id", client.id);
    }

    if (body.action === "portal") {
      const p = await s.billingPortal.sessions.create({ customer, return_url: back });
      return json({ url: p.url });
    }

    if (body.action === "pay") {
      const { data: inv } = await db.from("invoices").select("*").eq("id", body.invoice_id).eq("client_id", client.id).single();
      if (!inv) return json({ error: "No invoice" }, 404);
      let url = inv.hosted_url as string;
      if (!url && inv.stripe_invoice_id) url = (await s.invoices.retrieve(inv.stripe_invoice_id)).hosted_invoice_url ?? "";
      if (!url) return json({ error: "This invoice can't be paid online yet" }, 400);
      return json({ url });
    }

    if (body.action === "plan") {
      const plan = plans().find((p) => p.name === body.plan);
      if (!plan || !plan.stripe_price) return json({ error: "Unknown plan" }, 400);
      if (!client.stripe_subscription_id) {
        const c = await s.checkout.sessions.create({
          mode: "subscription", customer,
          // Care plans are paid by card: the "Care plans - card only" payment method configuration (STRIPE_PMC_PLANS).
          ...(Deno.env.get("STRIPE_PMC_PLANS") ? { payment_method_configuration: Deno.env.get("STRIPE_PMC_PLANS")! } : {}),
          line_items: [{ price: plan.stripe_price, quantity: 1 }],
          success_url: back, cancel_url: back,
          subscription_data: { metadata: { client_id: client.id }, ...(freeTrialEnd(client.free_until) ? { trial_end: freeTrialEnd(client.free_until)! } : {}) },
        });
        return json({ url: c.url });
      }
      // Switching plans: Stripe's portal shows the exact price difference and applies the rules set up in the portal settings
      // (upgrades straight away with proration, downgrades at the end of the period).
      const sub = await s.subscriptions.retrieve(client.stripe_subscription_id);
      const p = await s.billingPortal.sessions.create({
        customer, return_url: back,
        flow_data: {
          type: "subscription_update_confirm",
          subscription_update_confirm: { subscription: sub.id, items: [{ id: sub.items.data[0].id, price: plan.stripe_price, quantity: 1 }] },
          after_completion: { type: "redirect", redirect: { return_url: back } },
        },
      });
      return json({ url: p.url });
    }

    if (body.action === "cancel") {
      if (!client.stripe_subscription_id) return json({ error: "No plan to cancel" }, 400);
      const p = await s.billingPortal.sessions.create({
        customer, return_url: back,
        flow_data: { type: "subscription_cancel", subscription_cancel: { subscription: client.stripe_subscription_id } },
      });
      return json({ url: p.url });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Please try again or message us." }, 500);
  }
});
