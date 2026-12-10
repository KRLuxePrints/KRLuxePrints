// Emails the other side when a message or request is sent from a dashboard.
//   { kind: "message" | "request" | "access" | "booking" | "approval", id }
// "approval": staff sending something to approve emails the client; the client approving or asking for changes emails the studio.
// "booking": a client booking an appointment from their dashboard emails the studio (marked priority) and confirms to the client.
// "access": staff asking for access emails the client; the client marking it given emails the studio.
// A client's message emails the studio; a staff reply emails the client. Only works for rows the caller can see.
import { sendBuilt, staffMessage } from "../_shared/emails.ts";
import { admin, caller, cors, env, json, sendEmail } from "../_shared/util.ts";

const URG: Record<string, string> = { orders: "STOPPING ORDERS", broken: "Something's broken", minor: "Minor" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const me = await caller(req);
    if (!me) return json({ error: "Not signed in" }, 401);
    const { kind, id } = await req.json().catch(() => ({}));
    if (!["message", "request", "access", "booking", "approval"].includes(kind)) return json({ error: "Bad kind" }, 400);
    const db = admin();
    const { data: row } = await db.from(kind === "message" ? "messages" : kind === "access" ? "access_requests" : kind === "booking" ? "bookings" : kind === "approval" ? "approvals" : "requests").select("*").eq("id", id).single();
    if (!row) return json({ error: "Not found" }, 404);
    if (me.role !== "staff" && row.client_id !== me.client_id) return json({ error: "Not allowed" }, 403);
    // Only notify once, and only for something the caller sent themselves.
    const mine = kind === "approval" ? (me.role === "staff" ? row.status === "ready for review" : row.status !== "ready for review")
      : kind === "message" ? row.sender === me.id
      : kind === "access" ? (me.role === "staff" ? row.created_by === me.id : row.status === "granted")
      : row.created_by === me.id;
    if (!mine) return json({ error: "Not allowed" }, 403);
    const age = Date.now() - new Date(kind === "access" && me.role !== "staff" ? row.granted_at : kind === "approval" && me.role !== "staff" ? row.responded_at : row.created_at).getTime();
    if (age > 10 * 60 * 1000) return json({ ok: true, skipped: "old" });

    const { data: client } = await db.from("clients").select("name, email, contact_name").eq("id", row.client_id).single();
    const site = env("SITE_URL").replace(/\/$/, "");
    const studio = env("STUDIO_EMAIL");

    if (kind === "approval") {
      if (me.role === "staff") {
        await sendEmail(client!.email, `Please review: ${row.title}`, [`Hi ${client!.contact_name || "there"},`,
          `We've sent you something to look over: ${row.title}.`, row.note || "",
          "Open your dashboard to see it, then approve it or tell us what you'd like changed."].filter(Boolean),
          { url: `${site}/dashboard#overview`, label: "Review it" });
      } else {
        const ok = row.status === "approved";
        await sendEmail(studio, `${client!.name} ${ok ? "approved" : "asked for changes on"}: ${row.title}`,
          [`${me.full_name || me.email} (${client!.name}) ${ok ? "approved" : "asked for changes on"} ${row.title}.`, ok ? "" : `What they'd like changed:\n${row.feedback}`].filter(Boolean),
          { url: `${site}/control-center?client=${row.client_id}#build`, label: "Open it" });
      }
      return json({ ok: true });
    }
    if (kind === "booking") {
      if (me.role === "staff") return json({ error: "Not allowed" }, 403);
      const when = row.asap ? "As soon as possible" : row.slot_text || "No time picked";
      await sendEmail(studio, `PRIORITY appointment: ${client!.name} (${row.topic || "appointment"})`, [
        `${me.full_name || me.email} from ${client!.name}, a current client, asked for an appointment. Clients go first.`,
        `About: ${row.topic || "not said"}\nMeet by: ${row.meet || "not said"}${row.phone ? "\nPhone: " + row.phone : ""}\nWhen: ${when}`,
        row.about || "",
      ].filter(Boolean), { url: `${site}/control-center#bookings`, label: "Confirm it" });
      if (me.email) await sendEmail(me.email, "We got your appointment request", [`Hi ${(me.full_name || client!.contact_name || "there").split(" ")[0]},`,
        `Thanks! You asked to talk about "${row.topic || "your site"}" by ${row.meet || "phone or video"}, ${row.asap ? "as soon as we can" : "on " + row.slot_text}.`,
        "As a client you're first in line: we'll confirm shortly, and it shows in your dashboard under Messages."],
        { url: `${site}/dashboard#messages`, label: "Open your dashboard" });
      return json({ ok: true });
    }
    if (kind === "access") {
      if (me.role === "staff") {
        await sendEmail(client!.email, `We need access to your ${row.account}`, [`Hi ${client!.contact_name || "there"},`,
          `To keep working on your site we need access to your ${row.account}.`, row.why || "",
          row.kind === "login"
            ? "This account can't add us as a user, so we need a login for it. Please type it into your dashboard, not an email: it's encrypted there, only we can open it, and you can delete it any time."
            : "Your dashboard has the link, the email to add and step-by-step instructions. It takes a couple of minutes, and we never need your password."].filter(Boolean),
          { url: `${site}/dashboard#site`, label: "Give access" });
      } else {
        await sendEmail(studio, `${client!.name} gave access: ${row.account}`, [`${me.full_name || me.email} (${client!.name}) says they've given access to ${row.account}${row.invite_email ? " for " + row.invite_email : ""}.`,
          "Check it works, then click Confirm in the control center so it shows under Who has access."],
          { url: `${site}/control-center?client=${row.client_id}#site`, label: "Confirm access" });
      }
    } else if (me.role === "staff") {
      if (kind === "message") {
        // Its own template: a message, or a project update (kind "update", e.g. a finished request).
        if (client!.email) await sendBuilt(client!.email, staffMessage(site, client!, row.body, (row.sender_name || me.full_name || "").split(" ")[0], row.kind === "update"));
      }
    } else if (kind === "message") {
      await sendEmail(studio, `Message from ${client!.name}`, [`${me.full_name || me.email} (${client!.name}) wrote:`, row.body],
        { url: `${site}/control-center?client=${row.client_id}#messages`, label: "Reply" });
    } else {
      const t = row.type === "glitch" ? `Glitch (${URG[row.urgency] ?? "unrated"})` : "Edit request";
      const sos = /^EMERGENCY: /.test(row.title || "");
      await sendEmail(studio, sos ? `🚨 ${row.title} (${client!.name})` : `${row.urgency === "orders" ? "URGENT: " : ""}${t} from ${client!.name}: ${row.title}`,
        [sos ? `${client!.name} sent an emergency. They need help now.` : `${t} from ${client!.name}`, row.title, row.detail || "", row.file_path ? "A file is attached in the admin page." : ""].filter(Boolean),
        { url: `${site}/control-center?client=${row.client_id}#requests`, label: "Open request" });
    }
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: "Could not send email" }, 500);
  }
});
