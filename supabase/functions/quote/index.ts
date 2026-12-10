// The client's quote page (quote.html?q=<token>). No login: the long random token in the link is the key.
// Deployed with JWT checks off (see supabase/config.toml).
//   { action: "get", token }                 the quote, without internal fields
//   { action: "accept", token, name }        records acceptance and returns a Stripe Checkout page for the first payment
//   { action: "pay", token, index }          a Stripe Checkout page for a later payment the studio has requested
// The stripe-webhook function marks each payment (and the quote) paid when Checkout completes.
import type Stripe from "npm:stripe@17";
import { admin, cors, env, json, sendEmail, stripe } from "../_shared/util.ts";

const PUBLIC = "business, contact_name, title, intro, items, total, deposit_pct, payments, pay_methods, timeline, valid_until, status, accepted_at, accepted_name, paid_at, deposit_paid, created_at";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json().catch(() => ({}));
    const token = String(b.token ?? "");
    if (!/^[a-f0-9]{36}$/.test(token)) return json({ error: "This link isn't valid." }, 404);
    const db = admin();
    const { data: q } = await db.from("quotes").select(`id, email, stripe_customer_id, ${PUBLIC}`).eq("token", token).maybeSingle();
    if (!q || q.status === "draft") return json({ error: "This quote isn't available. Please contact us." }, 404);
    const expired = q.valid_until && q.valid_until < new Date().toISOString().slice(0, 10) && q.status === "sent";
    // The payment plan: saved payments, or (older quotes) a deposit and the balance at delivery.
    type Pay = { label: string; pct: number; due: string; requested_at?: string | null; paid_at?: string | null; amount_paid?: number | null };
    const total = Number(q.total);
    const plan: Pay[] = Array.isArray(q.payments) && q.payments.length ? q.payments
      : [{ label: "Deposit", pct: q.deposit_pct, due: "before" }, ...(q.deposit_pct < 100 ? [{ label: "Balance", pct: 100 - q.deposit_pct, due: "delivery" }] : [])];
    // Each payment's amount; the last one takes the rounding so they always add up to the total.
    const amounts = plan.map((p, i) => i < plan.length - 1 ? Math.round(total * p.pct) / 100 : 0);
    amounts[plan.length - 1] = Math.round((total - amounts.slice(0, -1).reduce((a, n) => a + n, 0)) * 100) / 100;
    const deposit = amounts[0];
    const publicPlan = plan.map((p, i) => ({ label: p.label, pct: p.pct, due: p.due, amount: amounts[i], requested: !!p.requested_at, paid: !!p.paid_at, paid_at: p.paid_at ?? null }));
    const out = () => { const { id: _i, email: _e, stripe_customer_id: _s, payments: _p, ...pub } = q; return { ...pub, payments: publicPlan, deposit, expired }; };
    const site = env("SITE_URL").replace(/\/$/, "");
    const checkout = async (index: number) => {
      const p = plan[index];
      // The studio chooses per quote how the client may pay. Affirm only covers $50 to $30,000.
      const ALLOWED = ["card", "us_bank_account", "affirm", "klarna", "cashapp"];
      let methods = (Array.isArray(q.pay_methods) ? q.pay_methods : ["card", "us_bank_account"]).filter((m: string) => ALLOWED.includes(m))
        .filter((m: string) => m !== "affirm" || (amounts[index] >= 50 && amounts[index] <= 30000));
      if (!methods.length) methods = ["card"];
      const session = (types: string[]) => stripe().checkout.sessions.create({
        mode: "payment",
        payment_method_types: types as Stripe.Checkout.SessionCreateParams.PaymentMethodType[],
        ...(q.stripe_customer_id ? { customer: q.stripe_customer_id } : { customer_email: q.email || undefined, customer_creation: "always" }),
        line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: Math.round(amounts[index] * 100), product_data: { name: `${p.label}${plan.length > 1 ? ` (payment ${index + 1} of ${plan.length})` : ""}: ${q.title}` } } }],
        metadata: { quote_id: q.id, payment_index: String(index) },
        payment_intent_data: { metadata: { quote_id: q.id, payment_index: String(index) } },
        success_url: `${site}/quote?q=${token}&paid=1`,
        cancel_url: `${site}/quote?q=${token}`,
      });
      // If Stripe won't offer a pay-later option for this amount, fall back to card and bank.
      let s;
      try { s = await session(methods); }
      catch (e) { const basic = methods.filter((m: string) => m === "card" || m === "us_bank_account"); if (!basic.length || basic.length === methods.length) throw e; s = await session(basic); }
      return s.url;
    };

    if (b.action === "get") return json({ quote: out() });

    if (b.action === "accept") {
      if (q.status === "paid") return json({ error: "This quote is already accepted and the deposit is paid." }, 400);
      if (q.status === "declined") return json({ error: "This quote was declined. Please contact us for a new one." }, 400);
      if (expired) return json({ error: "This quote has expired. Please contact us for an updated one." }, 400);
      const name = String(b.name ?? "").trim().slice(0, 120);
      if (!name) return json({ error: "Please type your full name to accept." }, 400);
      if (q.status === "sent") {
        await db.from("quotes").update({ status: "accepted", accepted_at: new Date().toISOString(), accepted_name: name }).eq("id", q.id);
        const studio = Deno.env.get("STUDIO_EMAIL") ?? "";
        await sendEmail(studio, `Quote accepted: ${q.business || q.contact_name}`, [`${name} accepted "${q.title}" (total $${Number(q.total).toLocaleString("en-US")}).`, `They're being sent to pay the first payment (${plan[0].label}) now.`]);
      }
      // Older quotes without a saved plan: save the deposit-and-balance plan, so the webhook can mark each part paid.
      if (!Array.isArray(q.payments) || !q.payments.length) await db.from("quotes").update({ payments: plan }).eq("id", q.id);
      if (deposit <= 0 || plan[0].paid_at) return json({ ok: true });
      return json({ url: await checkout(0) });
    }

    if (b.action === "pay") {
      const i = Number(b.index);
      if (!Number.isInteger(i) || i < 0 || i >= plan.length) return json({ error: "That payment wasn't found." }, 404);
      if (q.status !== "paid" && q.status !== "accepted") return json({ error: "Please accept the quote first." }, 400);
      if (plan[i].paid_at) return json({ error: "That payment is already paid. Thank you!" }, 400);
      if (i > 0 && !plan[i].requested_at) return json({ error: "That payment isn't due yet. We'll email you when it is." }, 400);
      return json({ url: await checkout(i) });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Please try again or contact us." }, 500);
  }
});
