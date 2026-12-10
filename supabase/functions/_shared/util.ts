import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import Stripe from "npm:stripe@17";

export const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_URL") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

export const env = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`Missing secret ${k}`);
  return v;
};

/** Service-role client: bypasses row-level security. Only use after checking who is calling. */
export const admin = (): SupabaseClient =>
  createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

export const stripe = () => new Stripe(env("STRIPE_SECRET_KEY"));

export type Caller = { id: string; email: string; role: "client" | "staff"; client_id: string | null; full_name: string };

/** Works out who sent the request from their login token, and loads their profile. */
export async function caller(req: Request): Promise<Caller | null> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  if (!token) return null;
  const db = admin();
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return null;
  const { data: p } = await db.from("profiles").select("role, client_id, full_name").eq("id", user.id).single();
  if (!p) return null;
  return { id: user.id, email: user.email ?? "", role: p.role, client_id: p.client_id, full_name: p.full_name };
}

/** Our two care plans, matched to Stripe prices by their ids (set as secrets). */
export function plans() {
  return [
    { name: "Care", price: 350, hours: 3, stripe_price: Deno.env.get("STRIPE_PRICE_CARE") ?? "" },
    { name: "Care Plus", price: 650, hours: 6, stripe_price: Deno.env.get("STRIPE_PRICE_CARE_PLUS") ?? "" },
  ];
}

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** Sends a short plain email through Resend. Fails quietly (logs) so a mail problem never blocks the dashboard. */
/** The branded wrapper every email uses: dark header with the logo, a white card, one green button, a footer.
 *  Tables and inline styles only, so it looks the same in Gmail, Outlook and Apple Mail. */
export function emailLayout(heading: string, lines: string[], link?: { url: string; label: string }) {
  const site = (Deno.env.get("SITE_URL") ?? "https://krwebwork.com").replace(/\/$/, "");
  const studio = Deno.env.get("STUDIO_EMAIL") ?? "";
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif";
  const para = (l: string) => `<p style="margin:0 0 14px;font:15px/1.6 ${font};color:#2b2f36">${escHtml(l).replace(/\n/g, "<br>")}</p>`;
  const button = link ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px"><tr><td style="border-radius:11px;background:#00a862"><a href="${escHtml(link.url)}" style="display:inline-block;padding:13px 22px;font:600 15px ${font};color:#0e1013;text-decoration:none;border-radius:11px">${escHtml(link.label)}</a></td></tr></table>
    <p style="margin:10px 0 0;font:12px/1.5 ${font};color:#8a9099">Button not working? Copy this link into your browser:<br><a href="${escHtml(link.url)}" style="color:#5b6068;word-break:break-all">${escHtml(link.url)}</a></p>` : "";
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#f4f5f7">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${escHtml((lines.find((l) => !/^hi\b/i.test(l)) ?? heading).slice(0, 140))}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7"><tr><td align="center" style="padding:28px 14px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
    <tr><td style="background:#0e1013;border-radius:16px 16px 0 0;padding:18px 26px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:26px;height:26px;background:#00a862;border-radius:7px;font:700 13px ${font};color:#0e1013;text-align:center;vertical-align:middle">KR</td>
        <td style="padding-left:10px;font:700 17px ${font};color:#ffffff;letter-spacing:-.01em">KRWebWorks</td>
      </tr></table>
    </td></tr>
    <tr><td style="background:#ffffff;padding:30px 26px 26px;border-radius:0 0 16px 16px;border:1px solid #e5e7ea;border-top:0">
      ${heading ? `<h1 style="margin:0 0 18px;font:700 22px/1.3 ${font};color:#0e1013">${escHtml(heading)}</h1>` : ""}
      ${lines.map(para).join("")}${button}
    </td></tr>
    <tr><td style="padding:18px 26px;text-align:center;font:12px/1.6 ${font};color:#8a9099">
      KRWebWorks · Custom websites and Shopify stores<br>
      <a href="${site}" style="color:#5b6068">${site.replace(/^https?:\/\//, "")}</a>${studio ? ` · <a href="mailto:${escHtml(studio)}" style="color:#5b6068">${escHtml(studio)}</a>` : ""}
    </td></tr>
  </table>
</td></tr></table></body></html>`;
}

/** opts.heading: false leaves out the big heading, so the email is just the lines (used for chat messages). */
export async function sendEmail(to: string, subject: string, lines: string[], link?: { url: string; label: string }, opts: { heading?: boolean } = {}) {
  const key = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM");
  if (!key || !from || !to) { console.log("email skipped: not configured"); return; }
  const html = emailLayout(opts.heading === false ? "" : subject.replace(/^URGENT: /, ""), lines, link);
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, html, text: lines.join("\n\n") + (link ? `\n\n${link.label}: ${link.url}` : "") }),
    });
    if (!r.ok) console.log("email failed", r.status, await r.text());
  } catch (e) {
    console.log("email failed", e);
  }
}

// Automatic notes (outage reports, plan changes, logins…) are messages of kind "update": shown in their own box, not in a chat.
// On a database from before message kinds, the insert is retried without the kind.
export async function insertUpdate(db: SupabaseClient, row: Record<string, unknown>) {
  const r = await db.from("messages").insert({ ...row, kind: "update" }).select("id").single();
  if (r.error && /kind/.test(r.error.message)) return await db.from("messages").insert(row).select("id").single();
  return r;
}
