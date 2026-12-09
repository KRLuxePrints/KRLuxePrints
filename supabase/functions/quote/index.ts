// The client's quote page (quote.html?q=<token>). No login: the long random token in the link is the key.
// Deployed with JWT checks off (see supabase/config.toml).
//   { action: "get", token }                 the quote, without internal fields
//   { action: "accept", token, name }        records acceptance and returns a Stripe Checkout page for the deposit
// The stripe-webhook function marks the quote paid when Checkout completes.
import { admin, cors, env, json, sendEmail, stripe } from "../_shared/util.ts";

const PUBLIC = "business, contact_name, title, intro, items, total, deposit_pct, timeline, valid_until, status, accepted_at, accepted_name, paid_at, deposit_paid, created_at";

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
    const deposit = Math.round(Number(q.total) * q.deposit_pct) / 100;
    const out = () => { const { id: _i, email: _e, stripe_customer_id: _s, ...pub } = q; return { ...pub, deposit, expired }; };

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
        await sendEmail(studio, `Quote accepted: ${q.business || q.contact_name}`, [`${name} accepted "${q.title}" (total $${Number(q.total).toLocaleString("en-US")}).`, "They're being sent to pay the deposit now."]);
      }
      if (deposit <= 0) return json({ ok: true });
      const site = env("SITE_URL").replace(/\/$/, "");
      const s = await stripe().checkout.sessions.create({
        mode: "payment",
        ...(q.stripe_customer_id ? { customer: q.stripe_customer_id } : { customer_email: q.email || undefined, customer_creation: "always" }),
        line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: Math.round(deposit * 100), product_data: { name: `Deposit (${q.deposit_pct}%): ${q.title}` } } }],
        metadata: { quote_id: q.id },
        payment_intent_data: { metadata: { quote_id: q.id } },
        success_url: `${site}/quote.html?q=${token}&paid=1`,
        cancel_url: `${site}/quote.html?q=${token}`,
      });
      return json({ url: s.url });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Please try again or contact us." }, 500);
  }
});
