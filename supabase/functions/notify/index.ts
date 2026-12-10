// Emails the other side when a message or request is sent from a dashboard.
//   { kind: "message" | "request", id }
// A client's message emails the studio; a staff reply emails the client. Only works for rows the caller can see.
import { admin, caller, cors, env, json, sendEmail } from "../_shared/util.ts";

const URG: Record<string, string> = { orders: "STOPPING ORDERS", broken: "Something's broken", minor: "Minor" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const me = await caller(req);
    if (!me) return json({ error: "Not signed in" }, 401);
    const { kind, id } = await req.json().catch(() => ({}));
    if (!["message", "request"].includes(kind)) return json({ error: "Bad kind" }, 400);
    const db = admin();
    const { data: row } = await db.from(kind === "message" ? "messages" : "requests").select("*").eq("id", id).single();
    if (!row) return json({ error: "Not found" }, 404);
    if (me.role !== "staff" && row.client_id !== me.client_id) return json({ error: "Not allowed" }, 403);
    // Only notify once, and only for something the caller sent themselves.
    const mine = kind === "message" ? row.sender === me.id : row.created_by === me.id;
    if (!mine) return json({ error: "Not allowed" }, 403);
    const age = Date.now() - new Date(row.created_at).getTime();
    if (age > 10 * 60 * 1000) return json({ ok: true, skipped: "old" });

    const { data: client } = await db.from("clients").select("name, email, contact_name").eq("id", row.client_id).single();
    const site = env("SITE_URL").replace(/\/$/, "");
    const studio = env("STUDIO_EMAIL");

    if (me.role === "staff") {
      if (kind === "message") {
        await sendEmail(client!.email, "New message about your website", [`Hi ${client!.contact_name || "there"},`, "You have a new message:", row.body],
          { url: `${site}/dashboard.html#messages`, label: "Reply in your dashboard" });
      }
    } else if (kind === "message") {
      await sendEmail(studio, `Message from ${client!.name}`, [`${me.full_name || me.email} (${client!.name}) wrote:`, row.body],
        { url: `${site}/control-center?client=${row.client_id}#messages`, label: "Reply" });
    } else {
      const t = row.type === "glitch" ? `Glitch (${URG[row.urgency] ?? "unrated"})` : "Edit request";
      await sendEmail(studio, `${row.urgency === "orders" ? "URGENT: " : ""}${t} from ${client!.name}: ${row.title}`,
        [`${t} from ${client!.name}`, row.title, row.detail || "", row.file_path ? "A file is attached in the admin page." : ""].filter(Boolean),
        { url: `${site}/control-center?client=${row.client_id}#requests`, label: "Open request" });
    }
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: "Could not send email" }, 500);
  }
});
