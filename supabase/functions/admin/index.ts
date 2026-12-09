// Staff-only actions from the admin page.
//   { action: "create_client", name, contact_name, email, project, platform }  makes the client, their Stripe customer, and emails them a login invite
//   { action: "invite", client_id, email }                                    gives another person at a client a login
//   { action: "create_invoice", client_id, items: [{description, amount}], days_until_due }  creates and emails a Stripe invoice
import { admin, caller, cors, env, json, stripe } from "../_shared/util.ts";

const clean = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const me = await caller(req);
    if (!me || me.role !== "staff") return json({ error: "Staff only" }, 403);
    const body = await req.json().catch(() => ({}));
    const db = admin();
    const site = env("SITE_URL").replace(/\/$/, "");

    async function invite(clientId: string, email: string, name: string) {
      const { data, error } = await db.auth.admin.inviteUserByEmail(email, { redirectTo: `${site}/dashboard.html` });
      let userId = data?.user?.id;
      if (error) {
        // Already has a login (e.g. invited before): look them up and link them instead.
        const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
        userId = list?.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id;
        if (!userId) throw error;
      }
      await db.from("profiles").upsert({ id: userId, client_id: clientId, full_name: name, role: "client" });
      return userId;
    }

    if (body.action === "create_client") {
      const email = clean(body.email).toLowerCase();
      if (!clean(body.name) || !isEmail(email)) return json({ error: "Name and a valid email are needed" }, 400);
      const { data: client, error } = await db.from("clients").insert({
        name: clean(body.name), contact_name: clean(body.contact_name), email,
        project: clean(body.project), platform: clean(body.platform) || "Shopify", phase: "build",
      }).select().single();
      if (error) throw error;
      const c = await stripe().customers.create({ email, name: client.name, metadata: { client_id: client.id } });
      await db.from("clients").update({ stripe_customer_id: c.id }).eq("id", client.id);
      // Standard four stages, so the dashboard isn't empty on day one.
      await db.from("stages").insert(["Discover", "Design", "Build", "Launch and hand over"].map((name, i) => ({ client_id: client.id, name, position: i, status: i === 0 ? "current" : "upcoming" })));
      await invite(client.id, email, clean(body.contact_name));
      return json({ id: client.id });
    }

    if (body.action === "invite") {
      const email = clean(body.email).toLowerCase();
      if (!isEmail(email)) return json({ error: "Valid email needed" }, 400);
      await invite(clean(body.client_id), email, clean(body.name));
      return json({ ok: true });
    }

    if (body.action === "create_invoice") {
      const { data: client } = await db.from("clients").select("*").eq("id", body.client_id).single();
      if (!client) return json({ error: "No client" }, 404);
      const items = (Array.isArray(body.items) ? body.items : [])
        .map((i: { description?: string; amount?: number }) => ({ description: clean(i.description), amount: Math.round(Number(i.amount) * 100) }))
        .filter((i: { description: string; amount: number }) => i.description && i.amount > 0);
      if (!items.length) return json({ error: "Add at least one line with an amount" }, 400);
      const s = stripe();
      let customer = client.stripe_customer_id as string | null;
      if (!customer) {
        customer = (await s.customers.create({ email: client.email, name: client.name, metadata: { client_id: client.id } })).id;
        await db.from("clients").update({ stripe_customer_id: customer }).eq("id", client.id);
      }
      const draft = await s.invoices.create({
        customer, collection_method: "send_invoice", auto_advance: false,
        days_until_due: Math.min(60, Math.max(0, Number(body.days_until_due) || 7)),
        description: items[0].description, metadata: { client_id: client.id },
      });
      for (const i of items) await s.invoiceItems.create({ customer, invoice: draft.id, description: i.description, amount: i.amount, currency: "usd" });
      const fin = await s.invoices.finalizeInvoice(draft.id);
      await s.invoices.sendInvoice(fin.id);
      await db.from("invoices").upsert({
        client_id: client.id, stripe_invoice_id: fin.id, number: fin.number ?? "", label: items.map((i: { description: string }) => i.description).join(", ").slice(0, 200),
        amount: fin.amount_due / 100, status: "due", due: fin.due_date ? new Date(fin.due_date * 1000).toISOString().slice(0, 10) : null,
        hosted_url: fin.hosted_invoice_url ?? "", pdf_url: fin.invoice_pdf ?? "", date: new Date().toISOString().slice(0, 10),
      }, { onConflict: "stripe_invoice_id" });
      return json({ id: fin.id, url: fin.hosted_invoice_url });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : "Something went wrong" }, 500);
  }
});
