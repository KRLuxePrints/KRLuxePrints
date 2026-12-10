// Client email templates. One template per kind of email, all in the same branded frame.
// Used by the client-email function (stage progress, finished site, work done) and notify (messages, updates).
const F = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif";
const GREEN = "#00a862";
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const P = (t: string) => `<p style="margin:0 0 14px;font:15px/1.6 ${F};color:#2b2f36">${t}</p>`;
const H2 = (t: string) => `<h2 style="margin:22px 0 10px;font:700 16px/1.3 ${F};color:#0e1013">${t}</h2>`;
const box = (inner: string, tint = "#f4f5f7") => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 16px"><tr><td style="background:${tint};border-radius:12px;padding:16px 18px;font:14px/1.6 ${F};color:#2b2f36">${inner}</td></tr></table>`;
const btn = (url: string, label: string) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 6px"><tr><td style="border-radius:11px;background:${GREEN}"><a href="${esc(url)}" style="display:inline-block;padding:13px 22px;font:600 15px ${F};color:#0e1013;text-decoration:none;border-radius:11px">${esc(label)}</a></td></tr></table>`;
const date = (d: string) => new Date(d.length > 10 ? d : d + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export type Email = { subject: string; html: string; text: string };

/** The shared frame: header with the logo, white card, footer. */
function frame(site: string, preheader: string, heading: string, body: string, text: string, subject: string): Email {
  const studio = Deno.env.get("STUDIO_EMAIL") ?? "";
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#f4f5f7">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7"><tr><td align="center" style="padding:28px 14px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px">
    <tr><td style="background:#0e1013;border-radius:16px 16px 0 0;padding:18px 26px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:26px;height:26px;background:${GREEN};border-radius:7px;font:700 13px ${F};color:#0e1013;text-align:center;vertical-align:middle">KR</td>
        <td style="padding-left:10px;font:700 17px ${F};color:#ffffff">KRWebWorks</td>
      </tr></table>
    </td></tr>
    <tr><td style="background:#ffffff;padding:30px 26px 26px;border-radius:0 0 16px 16px;border:1px solid #e5e7ea;border-top:0">
      <h1 style="margin:0 0 18px;font:700 22px/1.3 ${F};color:#0e1013">${esc(heading)}</h1>
      ${body}
    </td></tr>
    <tr><td style="padding:18px 26px;text-align:center;font:12px/1.6 ${F};color:#8a9099">
      KRWebWorks · Custom websites and Shopify stores<br>
      <a href="${site}" style="color:#5b6068">${site.replace(/^https?:\/\//, "")}</a>${studio ? ` · <a href="mailto:${esc(studio)}" style="color:#5b6068">${esc(studio)}</a>` : ""}<br>
      You're getting this because we're working on your website. Reply to this email any time.
    </td></tr>
  </table>
</td></tr></table></body></html>`;
  return { subject, html, text };
}

type Client = { name: string; contact_name?: string };
type Stage = { name: string; status: string; detail?: string };
const hi = (c: Client) => `Hi ${esc((c.contact_name || "").split(" ")[0] || "there")},`;
const PHASE: Record<string, string> = { pre: "Getting started", build: "Building", final: "Final checks", live: "Live" };

/** 1. Stage progress: one or more stages finished or started. Shows the whole plan with where they are now. */
export function stageProgress(site: string, c: Client, events: { stage?: string; status?: string; to?: string }[], stages: Stage[]): Email {
  const done = events.filter((e) => e.status === "done").map((e) => e.stage!);
  const started = events.filter((e) => e.status === "current").map((e) => e.stage!);
  const phase = [...events].reverse().find((e) => e.to)?.to;
  const cur = stages.find((s) => s.status === "current");
  const headline = done.length ? `${done[done.length - 1]} is done` : started.length ? `${started[0]} has started` : phase ? `Your project is now: ${PHASE[phase] || phase}` : "Your project moved forward";
  const tracker = stages.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 16px">${stages.map((s) => {
    const dot = s.status === "done" ? `<td style="width:26px;height:26px;border-radius:13px;background:${GREEN};color:#fff;text-align:center;font:700 14px ${F}">✓</td>`
      : s.status === "current" ? `<td style="width:26px;height:26px;border-radius:13px;background:#0e1013;color:#fff;text-align:center;font:700 13px ${F}">●</td>`
      : `<td style="width:26px;height:26px;border-radius:13px;border:2px solid #d5d8dc;text-align:center"></td>`;
    return `<tr>${dot}<td style="padding:6px 12px;font:${s.status === "current" ? "700" : "400"} 15px ${F};color:${s.status === "upcoming" ? "#8a9099" : "#0e1013"}">${esc(s.name)}${s.status === "current" ? ` <span style="font:600 12px ${F};color:${GREEN}">NOW</span>` : s.status === "done" ? ` <span style="font:12px ${F};color:#8a9099">done</span>` : ""}</td></tr>`;
  }).join("")}</table>` : "";
  const body = P(hi(c)) + P(`Good news on <b>${esc(c.name)}</b>: ${[done.length ? `we've finished <b>${done.map(esc).join(", ")}</b>` : "", started.length ? `${done.length ? "and " : ""}<b>${started.map(esc).join(", ")}</b> ${started.length > 1 ? "have" : "has"} started` : "", !done.length && !started.length && phase ? `your project is now in <b>${esc(PHASE[phase] || phase)}</b>` : ""].filter(Boolean).join(" ")}.`)
    + H2("Where your project is") + tracker
    + (cur && cur.detail ? box(`<b>What happens in ${esc(cur.name)}</b><br>${esc(cur.detail)}`) : "")
    + btn(`${site}/dashboard`, "See your progress");
  const text = `${headline}.\n\n${stages.map((s) => `${s.status === "done" ? "[done]" : s.status === "current" ? "[now]" : "[ ]"} ${s.name}`).join("\n")}\n\nSee your progress: ${site}/dashboard`;
  return frame(site, `${headline}. Here's where your project is now.`, headline, body, text, `${c.name}: ${headline}`);
}

/** 2. Site finished: what to do now, the 30 free days, and the care plans. */
export function completed(site: string, c: Client, freeUntil: string, note = ""): Email {
  const free = freeUntil ? date(freeUntil) : "";
  const plan = (name: string, price: number, lines: string[]) => `<td width="50%" valign="top" style="padding:6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border:1px solid #e5e7ea;border-radius:12px;padding:16px;font:14px/1.6 ${F};color:#2b2f36"><b style="font-size:16px;color:#0e1013">${name}</b><br><span style="font:700 22px ${F};color:#0e1013">$${price}</span><span style="color:#8a9099"> / month</span><ul style="margin:8px 0 0;padding-left:18px">${lines.map((l) => `<li>${l}</li>`).join("")}</ul></td></tr></table></td>`;
  const body = P(hi(c)) + P(`<b>${esc(c.name)}</b> is finished and live. Thank you for building it with us!`) + (note ? P(esc(note).replace(/\n/g, "<br>")) : "")
    + box(`<b>Your 30 free days start today.</b><br>${free ? `Until <b>${free}</b>, ` : "For the next 30 days, "}any edits or fixes you ask for are free. Just send them from your dashboard.`, "#e9f8f1")
    + H2("Getting around your dashboard")
    + `<ol style="margin:0 0 14px;padding-left:20px;font:15px/1.7 ${F};color:#2b2f36">
        <li><b>Sign in</b> at <a href="${site}/dashboard" style="color:${GREEN}">${site.replace(/^https?:\/\//, "")}/dashboard</a> with your email. We send you a sign-in link, no password needed.</li>
        <li><b>Requests:</b> report something broken or ask for a change. You'll see its status until it's done.</li>
        <li><b>Messages:</b> talk to us any time. We reply by email too.</li>
        <li><b>Your website:</b> your logins, files and everything we built for you.</li>
        <li><b>Health:</b> uptime, speed and backups, checked every day.</li></ol>`
    + H2("Keep your site looked after")
    + P(`A care plan keeps your site updated, backed up, monitored and fixed, with edit hours every month. <b>Choose one now and it starts ${free ? `on ${free}` : "when your free days end"}: you won't be charged until then</b>, then it's monthly. Cancel any time.`)
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -6px 6px"><tr>
        ${plan("Care", 350, ["Theme, app and code updates", "Daily backups and uptime monitoring", "Fixes for glitches or bugs", "3 hours of edits a month", "Replies within 1 business day"])}
        ${plan("Care Plus", 650, ["Everything in Care", "Monitoring of labels, printers, tracking emails and AI add-ons", "6 hours of edits a month", "Monthly report", "Same-day replies on business days"])}
      </tr></table>`
    + btn(`${site}/dashboard#billing`, "Choose a care plan")
    + `<p style="margin:10px 0 0;font:13px/1.6 ${F};color:#5b6068">Prefer to wait? No problem: your site keeps working, and you can choose a plan from your dashboard whenever you like.</p>`;
  const text = `${c.name} is finished and live.\n\nYour 30 free days start today${free ? ` (until ${free})` : ""}: edits and fixes are free.\n\nDashboard: ${site}/dashboard\nRequests, Messages, Your website, Health.\n\nCare plans: Care $350/mo or Care Plus $650/mo. Choose now and it starts ${free ? "on " + free : "after your free days"}, no charge until then: ${site}/dashboard#billing`;
  return frame(site, `Your site is live. 30 free days of edits start today${free ? ` (until ${free})` : ""}.`, "Your website is finished", body, text, `Your website is finished: ${c.name}`);
}

/** 3. Work done on their site (from the work log). */
export function workDone(site: string, c: Client, items: { title: string; kind: string; hours: number; counted: boolean; date?: string }[], freeUntil?: string): Email {
  const inFree = !!freeUntil && new Date().toISOString().slice(0, 10) < freeUntil;
  const tag = (i: { kind: string; hours: number; counted: boolean }) => i.kind === "fix" ? "Fix · free" : i.kind === "care" ? "Care work · included" : i.counted ? `Edit · ${i.hours} h from your monthly hours` : inFree ? "Edit · free (your 30 free days)" : "Edit · included";
  const one = items.length === 1;
  const heading = one ? "We just worked on your site" : `We just did ${items.length} things on your site`;
  const body = P(hi(c)) + P(`Here's what we did on <b>${esc(c.name)}</b>:`)
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px">${items.map((i) => `<tr><td style="padding:10px 0;border-top:1px solid #eef0f2;font:15px/1.5 ${F};color:#0e1013"><b>${esc(i.title)}</b><br><span style="font:13px ${F};color:#5b6068">${esc(tag(i))}</span></td></tr>`).join("")}</table>`
    + P("Anything not quite right? Just reply, or send a request from your dashboard.")
    + btn(`${site}/dashboard#requests`, "See it on your dashboard");
  const text = `${heading}:\n${items.map((i) => `- ${i.title} (${tag(i)})`).join("\n")}\n\n${site}/dashboard#requests`;
  return frame(site, items.map((i) => i.title).join(", ").slice(0, 120), heading, body, text, `${heading}: ${c.name}`);
}

/** 4. A message from the studio. 5. A project update from the studio. */
export function staffMessage(site: string, c: Client, body: string, from = "", update = false): Email {
  const heading = update ? "Project update" : `New message from ${from || "KRWebWorks Support"}`;
  const html = P(hi(c)) + P(update ? `Here's an update on <b>${esc(c.name)}</b>:` : `${esc(from || "KRWebWorks Support")} sent you a message about <b>${esc(c.name)}</b>:`)
    + box(esc(body).replace(/\n/g, "<br>"), update ? "#e9f8f1" : "#f4f5f7")
    + btn(`${site}/dashboard#messages`, update ? "Open your dashboard" : "Reply on your dashboard")
    + `<p style="margin:10px 0 0;font:13px/1.6 ${F};color:#5b6068">You can also just reply to this email.</p>`;
  return frame(site, body.slice(0, 120), heading, html, `${heading}:\n\n${body}\n\n${site}/dashboard#messages`, update ? `Update on ${c.name}` : `New message about ${c.name}`);
}

/** Sends one built email through Resend. */
export async function sendBuilt(to: string, e: Email) {
  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("EMAIL_FROM"), reply = Deno.env.get("STUDIO_EMAIL");
  if (!key || !from || !to) { console.log("email skipped: not configured"); return false; }
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject: e.subject, html: e.html, text: e.text, ...(reply ? { reply_to: reply } : {}) }) });
  if (!r.ok) { console.log("email failed", r.status, await r.text()); return false; }
  return true;
}

/** Example data for previews in the control center. */
export const SAMPLES = {
  client: { name: "Northwind Botanicals", contact_name: "Sam Rivera" },
  stages: [{ name: "Discovery", status: "done" }, { name: "Design", status: "done" }, { name: "Build", status: "current", detail: "We build the real site from the approved design, in three tiers." }, { name: "Final checks", status: "upcoming" }, { name: "Launch and hand over", status: "upcoming" }],
};
