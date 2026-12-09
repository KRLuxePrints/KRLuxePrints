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
export async function sendEmail(to: string, subject: string, lines: string[], link?: { url: string; label: string }) {
  const key = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM");
  if (!key || !from || !to) { console.log("email skipped: not configured"); return; }
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#0e1013">${lines.map((l) => `<p>${escHtml(l).replace(/\n/g, "<br>")}</p>`).join("")}${link ? `<p><a href="${escHtml(link.url)}" style="display:inline-block;background:#00a862;color:#0e1013;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:bold">${escHtml(link.label)}</a></p>` : ""}</div>`;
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
