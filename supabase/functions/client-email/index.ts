// Sends the client progress emails queued in email_outbox (stage started, work done), one email per client
// per kind per run, each with its own template from _shared/emails.ts.
//   { action: "send" }                 every minute from the scheduler (x-cron-secret header)
//   { action: "preview", kind }        staff: { subject, html } of a template filled with example data
//   { action: "test" }                 staff: emails every template, with example data, to the caller
import { admin, caller, cors, env, json } from "../_shared/util.ts";
import { completed, SAMPLES, sendBuilt, stageProgress, staffMessage, workDone, type Email } from "../_shared/emails.ts";

const site = () => (Deno.env.get("SITE_URL") ?? "https://krwebwork.com").replace(/\/$/, "");
const freeUntil = (delivered?: string | null) => delivered ? new Date(Date.parse(delivered + "T12:00:00Z") + 30 * 864e5).toISOString().slice(0, 10) : "";

function sample(kind: string): Email | null {
  const s = site(), c = SAMPLES.client, in30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  if (kind === "stage") return stageProgress(s, c, [{ stage: "Build", status: "current" }], SAMPLES.stages);
  if (kind === "completed") return completed(s, c, in30);
  if (kind === "work") return workDone(s, c, [{ title: "Added a size chart to every product page", kind: "edit", hours: 1, counted: false }, { title: "Fixed the checkout button on mobile", kind: "fix", hours: 0.5, counted: false }], in30);
  if (kind === "message") return staffMessage(s, c, "Quick question: do you want the new banner on the home page only, or on every page?", "KRWebWorks Support");
  if (kind === "update") return staffMessage(s, c, "The product pages are done. Next up: checkout and shipping.", "", true);
  return null;
}

async function send() {
  const db = admin();
  // Claim the queue first so two overlapping runs never send the same email.
  const { data: rows } = await db.from("email_outbox").update({ sent_at: new Date().toISOString() }).is("sent_at", null).select("*");
  if (!rows?.length) return { sent: 0 };
  let sent = 0;
  for (const cid of [...new Set(rows.map((r) => r.client_id))]) {
    const { data: c } = await db.from("clients").select("name, contact_name, email, delivered_on").eq("id", cid).single();
    if (!c?.email) continue;
    const mine = rows.filter((r) => r.client_id === cid).sort((a, b) => a.id - b.id);
    const stages = mine.filter((r) => r.kind === "stage"), work = mine.filter((r) => r.kind === "work");
    if (stages.length) {
      const { data: plan } = await db.from("stages").select("name, status, detail").eq("client_id", cid).order("position");
      // Only the stage that's current now: if several moved in one go, the email names where they ended up.
      const cur = (plan || []).find((s) => s.status === "current");
      const ev = cur ? [{ stage: cur.name, status: "current" }] : stages.map((r) => r.payload);
      if (await sendBuilt(c.email, stageProgress(site(), c, ev, plan || []))) sent++;
    }
    if (work.length && await sendBuilt(c.email, workDone(site(), c, work.map((r) => r.payload), freeUntil(c.delivered_on)))) sent++;
  }
  return { sent };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === "send") {
      const cron = req.headers.get("x-cron-secret");
      if (!cron || cron !== env("CRON_SECRET")) return json({ error: "Not allowed" }, 403);
      return json({ ok: true, ...(await send()) });
    }
    const me = await caller(req);
    if (!me || me.role !== "staff") return json({ error: "Not allowed" }, 403);
    if (body.action === "preview") {
      const e = sample(String(body.kind));
      return e ? json({ subject: e.subject, html: e.html }) : json({ error: "Unknown template" }, 400);
    }
    if (body.action === "test") {
      if (!me.email) return json({ error: "No email on your account" }, 400);
      let n = 0;
      for (const k of ["stage", "completed", "work", "message", "update"]) { const e = sample(k)!; if (await sendBuilt(me.email, { ...e, subject: "[Test] " + e.subject })) n++; }
      return json({ ok: true, sent: n, to: me.email });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.log(e);
    return json({ error: "Something went wrong" }, 500);
  }
});
