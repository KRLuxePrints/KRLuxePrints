// Staff-only actions from the admin page.
//   { action: "create_client", name, contact_name, email, project, platform }  makes the client, their Stripe customer, and emails them a login invite
//   { action: "invite", client_id, email }                                    gives another person at a client a login
//   { action: "create_invoice", client_id, items: [{description, amount}], days_until_due, worklog_ids? }  creates and emails a Stripe invoice
//     (worklog_ids: billable hours on the work log that this invoice covers, so they stop showing as unbilled)
//   { action: "send_quote", quote_id }                                        marks a quote sent and emails the client its link
//   { action: "request_payment", quote_id, index }                            asks the client for a later payment of the plan (emails the quote link)
//   { action: "list_staff" }                                                  everyone with a staff login, with email and last sign-in
//   { action: "invite_staff", email, name }                                   gives a team member a staff login (emails them an invite)
//   { action: "update_staff", user_id, name, email, title, phone }          edits a team member (email change applies to their sign-in)
//   { action: "remove_staff", user_id }                                       takes away a staff login (you can't remove yourself)
//   { action: "cancel_plan", client_id, when: "period_end" | "now", reason? }  staff cancels a client's care plan in Stripe and tells them
//   { action: "complete_order", client_id, note? }                          site finished: marks it Live, starts the 30 free days, emails the client
// create_client also takes an optional quote_id: the quote is linked to the new client, and a paid deposit shows on their dashboard.
import { completed, sendBuilt } from "../_shared/emails.ts";
import { admin, caller, cors, env, json, sendEmail, stripe, insertUpdate } from "../_shared/util.ts";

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
        project: clean(body.project), platform: clean(body.platform) || "Shopify", phase: "pre",
      }).select().single();
      if (error) throw error;
      const { data: quote } = body.quote_id ? await db.from("quotes").select("*").eq("id", body.quote_id).maybeSingle() : { data: null };
      let customerId = quote?.stripe_customer_id as string | null;
      if (customerId) await stripe().customers.update(customerId, { name: client.name, metadata: { client_id: client.id } });
      else customerId = (await stripe().customers.create({ email, name: client.name, metadata: { client_id: client.id } })).id;
      await db.from("clients").update({ stripe_customer_id: customerId }).eq("id", client.id);
      if (quote) {
        await db.from("quotes").update({ client_id: client.id }).eq("id", quote.id);
        const plan = Array.isArray(quote.payments) ? quote.payments as { label: string; paid_at?: string; amount_paid?: number }[] : [];
        if (plan.some((p) => p.paid_at)) {
          for (const [n, p] of plan.entries()) if (p.paid_at) await db.from("invoices").insert({ client_id: client.id, label: `${p.label}${plan.length > 1 ? ` (payment ${n + 1} of ${plan.length})` : ""}, ${quote.title}`.slice(0, 200), amount: p.amount_paid ?? 0, status: "paid", date: String(p.paid_at).slice(0, 10) });
        } else if (quote.status === "paid" && quote.deposit_paid) {
          await db.from("invoices").insert({ client_id: client.id, label: `Deposit (${quote.deposit_pct}%), ${quote.title}`, amount: quote.deposit_paid, status: "paid", date: String(quote.paid_at ?? "").slice(0, 10) || null });
        }
      }
      // Standard four stages, so the dashboard isn't empty on day one.
      // The 5-stage plan (Discovery, Design, Build, Final checks, Launch). Older databases: the four basic stages.
      const plan = await db.rpc("apply_stage_plan", { client: client.id, cur: 0 });
      if (plan.error) await db.from("stages").insert(["Discover", "Design", "Build", "Launch and hand over"].map((name, i) => ({ client_id: client.id, name, position: i, status: i === 0 ? "current" : "upcoming" })));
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
        // Studio choice: invoices are paid by bank (ACH Direct Debit) only. Stripe can't switch cards off in a
        // payment method configuration, so this is the one place the type is set explicitly.
        payment_settings: { payment_method_types: ["us_bank_account"] },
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
      const wl = (Array.isArray(body.worklog_ids) ? body.worklog_ids : []).map(Number).filter((n: number) => n > 0);
      if (wl.length) {
        const { data: inv } = await db.from("invoices").select("id").eq("stripe_invoice_id", fin.id).single();
        if (inv) await db.from("worklog").update({ invoice_id: inv.id }).in("id", wl).eq("client_id", client.id);
      }
      return json({ id: fin.id, url: fin.hosted_invoice_url });
    }

    if (body.action === "cancel_plan") {
      const { data: client } = await db.from("clients").select("*").eq("id", body.client_id).single();
      if (!client) return json({ error: "No client" }, 404);
      if (!client.stripe_subscription_id) return json({ error: "This client has no care plan in Stripe to cancel." }, 400);
      const s = stripe(), now = body.when === "now";
      const sub = now ? await s.subscriptions.cancel(client.stripe_subscription_id, { prorate: true })
        : await s.subscriptions.update(client.stripe_subscription_id, { cancel_at_period_end: true, metadata: { cancelled_by: "studio" } });
      const ends = now ? null : (sub.cancel_at ?? sub.current_period_end);
      const endDay = ends ? new Date(ends * 1000).toISOString().slice(0, 10) : null;
      // The Stripe webhook keeps this in step too; set it now so the control center shows it straight away.
      await db.from("clients").update(now ? { plan_name: null, plan_price: null, plan_hours: null, cycle_start: null, renews: null, cancel_at: null, stripe_subscription_id: null } : { cancel_at: endDay }).eq("id", client.id);
      const reason = clean(body.reason, 1000);
      const when = now ? "today" : `on ${new Date(ends! * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`;
      const text = `We've cancelled your ${client.plan_name} plan. It ends ${when}${now ? ", and you won't be charged again" : ", and you won't be charged after that"}.${reason ? " " + reason : ""} Your site keeps working. After that, any edits or fixes are billed by the hour. Questions? Just reply here.`;
      await insertUpdate(db, { client_id: client.id, sender: me.id, sender_name: me.full_name || "", from_role: "staff", body: text });
      await sendEmail(client.email, `Your ${client.plan_name} plan has been cancelled`, [`Hi ${client.contact_name || "there"},`, text], { url: `${site}/dashboard#billing`, label: "Open your dashboard" });
      return json({ ok: true, ends: endDay });
    }

    if (body.action === "complete_order") {
      const { data: client } = await db.from("clients").select("*").eq("id", body.client_id).single();
      if (!client) return json({ error: "No client" }, 404);
      const today = new Date().toISOString().slice(0, 10);
      const { error } = await db.from("clients").update({ phase: "live", delivered_on: today, launch: client.launch && client.launch <= today ? client.launch : today, working_on: "" }).eq("id", client.id);
      if (error) return json({ error: error.message }, 400);
      await db.from("stages").update({ status: "done" }).eq("client_id", client.id);
      await db.from("waiting").update({ done: true }).eq("client_id", client.id);
      const free = new Date(Date.now() + 30 * 864e5).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
      const note = clean(body.note, 2000);
      const text = `Your site is finished and fully handed over. Thank you for building it with us!${note ? "\n\n" + note : ""}\n\nYour 30 free days start today: until ${free}, any edits you ask for are free, and if you choose a care plan it starts, and is first charged, when they end. Send edits and anything broken under Requests in your dashboard.`;
      await insertUpdate(db, { client_id: client.id, sender: me.id, sender_name: me.full_name || "", from_role: "staff", body: text });
      await db.from("updates").insert({ client_id: client.id, date: today, body: "Site finished and handed over. 30 free days of edits start today." });
      if (client.email) await sendBuilt(client.email, completed(site, client, new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), note));
      return json({ ok: true, free_until: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10) });
    }

    if (body.action === "send_quote") {
      const { data: q } = await db.from("quotes").select("*").eq("id", body.quote_id).single();
      if (!q) return json({ error: "No quote" }, 404);
      if (!isEmail(q.email)) return json({ error: "Add the client's email to the quote first" }, 400);
      if (!(q.items as unknown[]).length) return json({ error: "Add at least one line to the quote first" }, 400);
      if (q.status === "draft") await db.from("quotes").update({ status: "sent" }).eq("id", q.id);
      const url = `${site}/quote?q=${q.token}`;
      await sendEmail(q.email, `Your quote: ${q.title}`, [
        `Hi ${q.contact_name || "there"},`,
        `Here's your quote for ${q.title}. You can read it, accept it and pay the first payment (${Array.isArray(q.payments) && q.payments.length ? q.payments[0].pct : q.deposit_pct}%) online.${Array.isArray(q.payments) && q.payments.length > 1 ? ` The rest is split into ${q.payments.length - 1} more payment${q.payments.length > 2 ? "s" : ""}, each shown on the quote with when it's due.` : ""}`,
        q.valid_until ? `It's valid until ${new Date(q.valid_until + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.` : "",
        "Any questions, just reply to this email.",
      ].filter(Boolean), { url, label: "View your quote" });
      return json({ ok: true, url });
    }

    if (body.action === "request_payment") {
      const { data: q } = await db.from("quotes").select("*").eq("id", body.quote_id).single();
      if (!q) return json({ error: "No quote" }, 404);
      const plan = Array.isArray(q.payments) ? [...q.payments] : [];
      const i = Number(body.index);
      if (!Number.isInteger(i) || i <= 0 || i >= plan.length) return json({ error: "That payment isn't in the plan" }, 400);
      if (plan[i].paid_at) return json({ error: "That payment is already paid" }, 400);
      if (q.status !== "paid" && q.status !== "accepted") return json({ error: "The client hasn't accepted the quote yet" }, 400);
      if (!isEmail(q.email)) return json({ error: "Add the client's email to the quote first" }, 400);
      plan[i] = { ...plan[i], requested_at: new Date().toISOString() };
      await db.from("quotes").update({ payments: plan }).eq("id", q.id);
      const total = Number(q.total);
      const amounts = plan.map((p: { pct: number }, n: number) => n < plan.length - 1 ? Math.round(total * p.pct) / 100 : 0);
      amounts[plan.length - 1] = Math.round((total - amounts.slice(0, -1).reduce((a: number, x: number) => a + x, 0)) * 100) / 100;
      const amount = amounts[i].toLocaleString("en-US", { style: "currency", currency: "USD" });
      await sendEmail(q.email, `Payment ${i + 1} of ${plan.length} is due: ${q.title}`, [
        `Hi ${q.contact_name || "there"},`,
        `Your next payment for ${q.title} is ready: ${plan[i].label}, ${amount} (payment ${i + 1} of ${plan.length}).`,
        "You can pay it securely online by card or bank transfer from your quote page.",
        "Any questions, just reply to this email.",
      ], { url: `${site}/quote?q=${q.token}`, label: `Pay ${amount}` });
      return json({ ok: true });
    }

    if (body.action === "list_staff") {
      const { data: profs } = await db.from("profiles").select("id, full_name, title, phone, created_at").eq("role", "staff");
      const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const staff = (profs ?? []).map((p) => {
        const u = list?.users.find((x) => x.id === p.id);
        return { ...p, email: u?.email ?? "", last_sign_in_at: u?.last_sign_in_at ?? null, invited: !u?.last_sign_in_at };
      });
      return json({ staff });
    }

    if (body.action === "invite_staff") {
      const email = clean(body.email).toLowerCase(), name = clean(body.name);
      if (!isEmail(email)) return json({ error: "Valid email needed" }, 400);
      const { data, error } = await db.auth.admin.inviteUserByEmail(email, { redirectTo: `${site}/control-center` });
      let userId = data?.user?.id;
      if (error) {
        const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
        userId = list?.users.find((u) => u.email?.toLowerCase() === email)?.id;
        if (!userId) throw error;
        const { data: p } = await db.from("profiles").select("role, client_id").eq("id", userId).maybeSingle();
        if (p?.client_id) return json({ error: "That email is a client login. Use a different email for staff." }, 400);
      }
      const { error: pe } = await db.from("profiles").upsert({ id: userId, client_id: null, full_name: name, role: "staff" });
      if (pe) throw pe;
      return json({ ok: true });
    }

    if (body.action === "update_staff") {
      const id = clean(body.user_id);
      const { data: p } = await db.from("profiles").select("role").eq("id", id).maybeSingle();
      if (!p || p.role !== "staff") return json({ error: "That isn't a team member" }, 404);
      const email = clean(body.email).toLowerCase(), name = clean(body.name, 100);
      if (!name) return json({ error: "Add their name" }, 400);
      if (!isEmail(email)) return json({ error: "Valid email needed" }, 400);
      const { data: cur } = await db.auth.admin.getUserById(id);
      if (cur?.user && cur.user.email?.toLowerCase() !== email) {
        const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
        if (list?.users.some((u) => u.id !== id && u.email?.toLowerCase() === email)) return json({ error: "Another login already uses that email." }, 400);
        const { error: ee } = await db.auth.admin.updateUserById(id, { email, email_confirm: true });
        if (ee) return json({ error: ee.message }, 400);
      }
      const { error } = await db.from("profiles").update({ full_name: name, title: clean(body.title, 80), phone: clean(body.phone, 40) }).eq("id", id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    if (body.action === "remove_staff") {
      const id = clean(body.user_id);
      if (!id) return json({ error: "No user" }, 400);
      if (id === me.id) return json({ error: "You can't remove yourself." }, 400);
      // Remove the login entirely so the email can't sign in to the admin page any more.
      const { error } = await db.auth.admin.deleteUser(id);
      if (error) throw error;
      await db.from("profiles").delete().eq("id", id);
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : "Something went wrong" }, 500);
  }
});
