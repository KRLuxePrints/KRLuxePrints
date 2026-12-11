// Public forms on the website. No login: deployed with JWT checks off (see supabase/config.toml).
//   { action: "booking", name, email, business, estimate, phone, meet, slot, slot_text, timezone, site, package, launch, about, company }
//   { action: "review", name, email, role, project, rating, body, consent, company }
// "company" is a hidden field people never see: bots fill it in, so anything with it set is dropped quietly.
import { admin, cors, env, json, sendEmail } from "../_shared/util.ts";

const clean = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 320;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const b = await req.json().catch(() => ({}));
    if (clean(b.company)) return json({ ok: true });
    const db = admin();
    const email = clean(b.email, 320).toLowerCase();
    const name = clean(b.name, 120);
    if (!name || !isEmail(email)) return json({ error: "Please add your name and a valid email." }, 400);
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const site = env("SITE_URL").replace(/\/$/, "");
    const studio = Deno.env.get("STUDIO_EMAIL") ?? "";

    if (b.action === "booking") {
      const { count } = await db.from("bookings").select("id", { count: "exact", head: true }).eq("email", email).gte("created_at", since);
      if ((count ?? 0) >= 3) return json({ error: "We already have your request. We'll be in touch within one business day." }, 429);
      const slot = b.slot && !isNaN(Date.parse(b.slot)) && Date.parse(b.slot) > Date.now() ? new Date(b.slot).toISOString() : null;
      const business = clean(b.business, 200);
      if (!business) return json({ error: "Please add your business name, or N/A if you don't have one yet." }, 400);
      // What they picked in the price estimator, if they used it: kept small and plain.
      const est = b.estimate && Array.isArray(b.estimate.items) ? {
        total: Math.max(0, Math.min(1e7, Number(b.estimate.total) || 0)),
        plat: clean(b.estimate.plat, 60),
        items: b.estimate.items.slice(0, 60).map((i: Record<string, unknown>) => ({
          label: clean(i.label, 200), detail: clean(i.detail, 300),
          amount: Math.max(0, Math.min(1e7, Math.round(Number(i.amount) || 0))), quoted: i.quoted === true,
        })).filter((i: { label: string }) => i.label),
      } : null;
      const row = {
        business, estimate: est, name, email, phone: clean(b.phone, 50), meet: clean(b.meet, 60), slot, slot_text: slot ? clean(b.slot_text, 120) : "",
        timezone: clean(b.timezone, 60), site: clean(b.site, 300), package: clean(b.package, 100), launch: clean(b.launch, 100), about: clean(b.about, 5000),
      };
      const { data, error } = await db.from("bookings").insert(row).select("id").single();
      if (error) throw error;
      await sendEmail(studio, `New appointment request: ${name}`, [
        `${name}${business && !/^n\/?a$/i.test(business) ? ` from ${business}` : ""} (${email}${row.phone ? ", " + row.phone : ""}) asked for an appointment.`,
        ...(est ? [`Their estimate: $${est.total.toLocaleString("en-US")}\n` + est.items.map((i: { label: string; amount: number; quoted: boolean }) => `• ${i.label}: ${i.quoted ? "to be quoted" : "$" + i.amount.toLocaleString("en-US")}`).join("\n")] : []),
        `Meet by: ${row.meet || "not said"}\nRequested time: ${row.slot_text || "no time picked"}\nPackage: ${row.package || "not sure"}\nLaunch: ${row.launch || "not said"}\nWebsite: ${row.site || "none"}`,
        row.about,
      ].filter(Boolean), { url: `${site}/control-center#bookings`, label: "Open in admin" });
      await sendEmail(email, "We got your appointment request", [
        `Hi ${name.split(" ")[0]},`,
        `Thanks for getting in touch. ${row.slot_text ? `You asked for ${row.slot_text}. ` : ""}We'll confirm your appointment within one business day.`,
        "If you need to change anything, just reply to this email.",
      ]);
      return json({ ok: true, id: data.id });
    }

    if (b.action === "review") {
      const text = clean(b.body, 1200);
      if (text.length < 10) return json({ error: "Please write a sentence or two." }, 400);
      if (b.consent !== true) return json({ error: "Please tick the box so we can show your review." }, 400);
      const { count } = await db.from("reviews").select("id", { count: "exact", head: true }).eq("email", email).gte("created_at", since);
      if ((count ?? 0) >= 2) return json({ error: "Thanks, we already have your review." }, 429);
      const rating = Number(b.rating);
      const { error } = await db.from("reviews").insert({
        name, email, role: clean(b.role, 160), project: clean(b.project, 160), body: text,
        rating: rating >= 1 && rating <= 5 ? Math.round(rating) : null,
      });
      if (error) throw error;
      await sendEmail(studio, `New review from ${name}`, [`${name}${b.role ? ", " + clean(b.role, 160) : ""} wrote:`, text, "It shows on the website once you approve it."],
        { url: `${site}/control-center#reviews`, label: "Review it in admin" });
      return json({ ok: true });
    }

    return json({ error: "Unknown form" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Please try again, or email us." }, 500);
  }
});
