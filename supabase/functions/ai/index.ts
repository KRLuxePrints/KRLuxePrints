// AI helpers for the control center and the client dashboard (Claude, via the Anthropic SDK).
// Staff:
//   { action: "suggest_steps", stage_id }        steps worth adding to a stage, for this client's site
//   { action: "draft", client_id, kind, hint? }   kind: "message" | "update" | "stage_detail" (with stage_id) | "working_on"
// Clients:
//   { action: "ask", question }                   answers about their own project, from their dashboard data
//   { action: "polish_request", text, type }      turns a rough note into a clear request title + details
// Needs the ANTHROPIC_API_KEY secret. Without it, suggest_steps falls back to a built-in list and the rest say AI is off.
import Anthropic from "npm:@anthropic-ai/sdk";
import { z } from "npm:zod";
import { zodOutputFormat } from "npm:@anthropic-ai/sdk/helpers/zod";
import { admin, caller, cors, json } from "../_shared/util.ts";

const MODEL = "claude-opus-5-5";
const STUDIO = `You work for KRWebWorks, a small studio that builds custom websites and Shopify stores and looks after them on Care plans.
Write in plain, friendly American English for small-business owners: short sentences, no jargon, no hype, no emoji, no em dashes.`;
// Clients can ask up to this many AI questions a day; staff are unlimited.
const CLIENT_DAILY = 30;

// Used when AI isn't switched on, or the model is unavailable: common steps by stage.
const LIBRARY: Record<string, string[]> = {
  discovery: ["Kickoff call: goals, customers and must-haves", "Collect logo, brand colors and fonts", "List of pages and features", "Sites you like and why", "Accounts we need access to (domain, hosting, payments)", "Agree on launch date and payment plan"],
  design: ["Homepage layout", "Product page layout", "Mobile layouts", "Color and font choices", "Your feedback round", "Final design sign-off"],
  build: ["Set up theme and site structure", "Product catalog and collections", "Checkout, payments and taxes", "Shipping rates and zones", "Order and customer emails", "Policy pages: terms, privacy, returns", "Contact form and newsletter signup", "SEO titles, descriptions and redirects", "Analytics and conversion tracking", "Speed optimization: images and scripts"],
  final: ["Test on iPhone, Android, tablet and desktop", "Place test orders and refunds", "Check every form and email", "Speed and Google checks", "Broken link check", "Accessibility check: contrast, labels, keyboard", "Backups and uptime monitoring switched on"],
  launch: ["Connect the domain", "Switch payments to live", "Walkthrough of the site and dashboard", "Hand over logins and files", "Submit sitemap to Google", "Watch the first orders"],
};
const libFor = (name: string) => LIBRARY[/disc/i.test(name) ? "discovery" : /design/i.test(name) ? "design" : /final|check|test/i.test(name) ? "final" : /launch|hand/i.test(name) ? "launch" : "build"];

const clean = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

function ai() {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  return key ? new Anthropic({ apiKey: key }) : null;
}
async function text(client: Anthropic, system: string, user: string, max = 2000) {
  const r = await client.messages.create({ model: MODEL, max_tokens: max, output_config: { effort: "low" }, system, messages: [{ role: "user", content: user }] });
  if (r.stop_reason === "refusal") throw new Error("refused");
  return r.content.flatMap((b) => b.type === "text" ? [b.text] : []).join("").trim();
}
async function structured<T extends z.ZodTypeAny>(client: Anthropic, schema: T, system: string, user: string): Promise<z.infer<T> | null> {
  const r = await client.messages.parse({ model: MODEL, max_tokens: 4000, output_config: { effort: "low", format: zodOutputFormat(schema) }, system, messages: [{ role: "user", content: user }] });
  if (r.stop_reason === "refusal") return null;
  return r.parsed_output ?? null;
}

// Everything the AI may know about one client's project (their own data only).
async function projectFacts(db: ReturnType<typeof admin>, cid: string, forClient = false) {
  const [c, st, rq, msg, inv] = await Promise.all([
    db.from("clients").select("name, project, platform, site, phase, launch, delivered_on, free_until, plan_name, built, working_on").eq("id", cid).single(),
    db.from("stages").select("name, status, detail, steps, start_date, end_date").eq("client_id", cid).order("position"),
    db.from("requests").select("title, type, status, created_at").eq("client_id", cid).order("created_at", { ascending: false }).limit(12),
    db.from("messages").select("from_role, body, created_at").eq("client_id", cid).order("created_at", { ascending: false }).limit(12),
    db.from("invoices").select("label, amount, status, due, due_when").eq("client_id", cid).neq("status", "void"),
  ]);
  const cl = c.data || {};
  const free = cl.free_until || (cl.delivered_on ? new Date(Date.parse(cl.delivered_on + "T12:00:00Z") + 30 * 864e5).toISOString().slice(0, 10) : null);
  return {
    today: new Date().toISOString().slice(0, 10),
    business: cl.name, project: cl.project, platform: cl.platform, website: cl.site, project_status: cl.phase, launch_date: cl.launch,
    finished_on: cl.delivered_on, free_edits_until: free, care_plan: cl.plan_name || "none", working_on_now: cl.working_on,
    what_we_built: Array.isArray(cl.built) ? cl.built : [],
    stages: (st.data || []).map((s) => ({ name: s.name, status: s.status, about: s.detail, start: s.start_date, finish: s.end_date, steps: (Array.isArray(s.steps) ? s.steps : []).map((x: { t: string; s: string }) => `${x.t} (${x.s})`) })),
    recent_requests: (rq.data || []).map((r) => `${r.title} [${r.type}, ${r.status}]`),
    invoices: (inv.data || []).map((i) => `${i.label}: $${i.amount} ${i.status === "upcoming" ? "(" + (i.due_when || "due later") + ", not invoiced yet)" : i.status}${i.due && i.status === "due" ? " due " + i.due : ""}`),
    ...(forClient ? {} : { recent_messages: (msg.data || []).reverse().map((m) => `${m.from_role === "staff" ? "Us" : "Client"}: ${String(m.body).slice(0, 400)}`) }),
  };
}

// The records behind a control-center page: any case asked about in full, and for Site health (or one client's
// page) the recent problems and what the auto-fix agent did about each. Staff only.
const CASE = /\b([A-Z]{2,5})-?(\d{3,6})\b/gi;
async function pageFacts(db: ReturnType<typeof admin>, view: string, cid: string | null, asked: string) {
  const out: Record<string, unknown> = {};
  const { data: cl } = await db.from("clients").select("id, name, site").order("name");
  const nameOf = (id: string | null) => id ? (cl ?? []).find((c) => c.id === id)?.name ?? "a client" : "krwebwork.com (our own site)";
  const ev = (e: Record<string, any>) => ({ case: e.case_no, site: nameOf(e.client_id), kind: e.kind, message: e.message, page: e.page, found_by: e.source === "site" ? "the site, while someone was using it" : e.source === "crawl" ? "the automatic page check" : e.source === "journey" ? "the browser walk-through" : e.source, times_seen: e.count, first_seen: e.first_at, last_seen: e.last_at, closed: e.resolved_at ?? "still open" });
  const note = (n: Record<string, any>) => ({ case: n.case_no, at: n.created_at, title: n.title, details: String(n.body ?? "").slice(0, 1500), urgent: n.urgent, agent_started: n.agent_at, agent_status: n.agent_status, agent_finished: n.agent_done_at, agent_changed_code: n.agent_code, agent_report: n.agent_summary ? String(n.agent_summary).slice(0, 3000) : null, agent_session: n.agent_url });
  // Cases named in the question or the conversation, in full, however old.
  const cases = [...new Set([...asked.matchAll(CASE)].map((m) => m[1].toUpperCase() + m[2].padStart(4, "0")))].slice(0, 6);
  if (cases.length) {
    const [e, n] = await Promise.all([
      db.from("site_events").select("*").in("case_no", cases),
      db.from("notifications").select("*").in("case_no", cases).order("created_at"),
    ]);
    out.cases_asked_about = cases.map((c) => {
      const row = (e.data ?? []).find((x) => x.case_no === c);
      return row ? { ...ev(row), alerts_and_agent: (n.data ?? []).filter((x) => x.case_no === c).map(note) } : { case: c, not_found: "No problem has this case number." };
    });
  }
  if (view === "sites" || cid) {
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    let e = db.from("site_events").select("*").gte("last_at", since).order("last_at", { ascending: false }).limit(120);
    let n = db.from("notifications").select("*").eq("kind", "outage").gte("created_at", since).order("created_at", { ascending: false }).limit(80);
    if (cid) { e = e.eq("client_id", cid); n = n.eq("client_id", cid); }
    const [er, nr, hr] = await Promise.all([e, n, db.from("health").select("*")]);
    out.problems_last_30_days = (er.data ?? []).map(ev);
    out.alerts_and_agent_reports_last_30_days = (nr.data ?? []).map(note);
    out.site_numbers = (hr.data ?? []).filter((h) => !cid || h.client_id === cid).map((h) => ({ site: nameOf(h.client_id), ...h, client_id: undefined }));
  }
  if (cid) out.client = await projectFacts(db, cid);
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const me = await caller(req);
    if (!me) return json({ error: "Not signed in" }, 401);
    const body = await req.json().catch(() => ({}));
    const db = admin(), client = ai();
    const staff = me.role === "staff";
    if (body.action === "status") return json({ on: !!client });

    if (body.action === "suggest_steps") {
      if (!staff) return json({ error: "Not allowed" }, 403);
      const { data: stage } = await db.from("stages").select("*").eq("id", body.stage_id).single();
      if (!stage) return json({ error: "No stage" }, 404);
      const have = (Array.isArray(stage.steps) ? stage.steps : []).map((x: { t: string }) => x.t.toLowerCase());
      const lib = () => libFor(stage.name).filter((t) => !have.includes(t.toLowerCase())).map((t) => ({ t, why: "" }));
      if (!client) return json({ source: "library", suggestions: lib() });
      try {
        const facts = await projectFacts(db, stage.client_id);
        const out = await structured(client, z.object({ suggestions: z.array(z.object({ t: z.string(), why: z.string() })) }),
          `${STUDIO}\nYou suggest checklist steps for one stage of a client's website project. Each step is a short action the client will read on their dashboard (at most 70 characters, no trailing period). "why" is one short sentence for the studio on why it fits this project.`,
          `Project:\n${JSON.stringify(facts)}\n\nStage: ${stage.name}\nWhat happens in it: ${stage.detail || "(not written yet)"}\nSteps it already has: ${have.join("; ") || "none"}\n${body.hint ? `Looking for steps about: ${clean(body.hint, 200)}\n` : ""}\nSuggest 8 useful steps to add to this stage that it doesn't already cover, most important first. Fit them to what this site actually has (platform, what we built). Don't repeat existing steps.`);
        const s = (out?.suggestions || []).map((x) => ({ t: clean(x.t, 120), why: clean(x.why, 200) })).filter((x) => x.t && !have.includes(x.t.toLowerCase())).slice(0, 10);
        return json({ source: "ai", suggestions: s.length ? s : lib() });
      } catch (e) { console.log("suggest failed", e); return json({ source: "library", suggestions: lib() }); }
    }

    if (body.action === "draft") {
      if (!staff) return json({ error: "Not allowed" }, 403);
      if (!client) return json({ error: "AI isn't switched on yet: add the ANTHROPIC_API_KEY secret." }, 400);
      const facts = await projectFacts(db, body.client_id);
      const hint = clean(body.hint, 1000);
      let task = "";
      if (body.kind === "message") task = `Write the studio's next chat message to the client${hint ? ` about: ${hint}` : ", replying to their latest message if there is one, otherwise a short check-in on progress"}. 1 to 4 short sentences, no greeting line, no sign-off.`;
      else if (body.kind === "update") task = `Write a short project update for the client: what just got done and what's next${hint ? `, about: ${hint}` : ""}. 2 to 4 sentences.`;
      else if (body.kind === "working_on") task = `Write the "Right now we're working on" line for their dashboard: at most 70 characters, no period${hint ? `, about: ${hint}` : ""}.`;
      else if (body.kind === "stage_detail") {
        const { data: s } = await db.from("stages").select("name, steps").eq("id", body.stage_id).eq("client_id", body.client_id).single();
        if (!s) return json({ error: "No stage" }, 404);
        task = `Write the "What happens in this stage" text the client reads for the stage "${s.name}": 2 or 3 sentences, specific to this project${hint ? `, mentioning: ${hint}` : ""}.`;
      } else return json({ error: "Unknown kind" }, 400);
      try {
        const t = await text(client, `${STUDIO}\nYou draft text for the studio to review and send. Only state facts from the project data; never invent dates, prices or features. Return just the text.`, `Project:\n${JSON.stringify(facts)}\n\n${task}`);
        return json({ text: t });
      } catch { return json({ error: "The AI couldn't write that one. Try different wording." }, 400); }
    }

    if (body.action === "ask" || body.action === "polish_request") {
      if (staff ? !body.client_id : !me.client_id) return json({ error: "Not allowed" }, 403);
      if (!client) return json({ error: "The assistant isn't available yet." }, 400);
      const cid = staff ? body.client_id : me.client_id!;
      if (!staff) {
        const since = new Date(Date.now() - 864e5).toISOString();
        const { count } = await db.from("ai_usage").select("id", { count: "exact", head: true }).eq("user_id", me.id).gte("created_at", since);
        if ((count || 0) >= CLIENT_DAILY) return json({ error: "You've reached today's limit for the assistant. Send us a message instead and we'll answer." }, 429);
        await db.from("ai_usage").insert({ user_id: me.id, client_id: cid, action: body.action });
      }
      if (body.action === "polish_request") {
        const kind = body.type === "glitch" ? "a glitch report (something broken)" : "an edit request (a change or something new)";
        const out = await structured(client, z.object({ title: z.string(), details: z.string() }),
          `${STUDIO}\nYou help a client write ${kind} for their web studio. Keep their meaning exactly; don't add requirements they didn't ask for. title: at most 100 characters. details: what, where (which pages), and anything that helps us act on it, as a few short lines.`,
          `Their site: ${JSON.stringify(await projectFacts(db, cid, true))}\n\nWhat they wrote:\n${clean(body.text, 3000)}`);
        return out ? json({ title: clean(out.title, 120), details: String(out.details).slice(0, 3000) }) : json({ error: "Couldn't tidy that one. Please write it as you'd say it." }, 400);
      }
      const q = clean(body.question, 1500);
      if (!q) return json({ error: "Ask a question first." }, 400);
      try {
        const facts = await projectFacts(db, cid, true);
        const a = await text(client, `${STUDIO}\nYou are the assistant on a client's dashboard. Answer their question about their own project using only the project data given. If the data doesn't say, say you don't know and suggest they send us a message. For changes or fixes, tell them to use "Request an edit" or "Report a glitch" on the Requests tab. Never promise dates, prices or work that isn't in the data. Keep answers under 120 words.`,
          `Project data:\n${JSON.stringify(facts)}\n\nQuestion: ${q}`, 1500);
        return json({ answer: a });
      } catch { return json({ error: "The assistant couldn't answer that. Send us a message instead." }, 400); }
    }
    if (body.action === "page_ask") {
      if (!staff) return json({ error: "Not allowed" }, 403);
      if (!client) return json({ error: "AI isn't switched on yet: add the ANTHROPIC_API_KEY secret." }, 400);
      const q = clean(body.question, 2000);
      if (!q) return json({ error: "Ask a question first." }, 400);
      const history = (Array.isArray(body.history) ? body.history : []).slice(-12)
        .filter((m: { role?: string; content?: string }) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
        .map((m: { role: "user" | "assistant"; content: string }) => ({ role: m.role, content: m.content.slice(0, 6000) }));
      while (history.length && history[0].role !== "user") history.shift();
      try {
        const facts = await pageFacts(db, String(body.view || ""), body.client_id ? String(body.client_id) : null, [q, ...history.map((m: { content: string }) => m.content)].join(" "));
        const page = String(body.page_text ?? "").slice(0, 24000);
        const system = `${STUDIO}
You are the assistant in the KRWebWorks control center, used by the studio's own staff. Answer questions about the page they are looking at, using only the page text and the records given. Never invent facts, dates, causes or fixes: if the records don't say, say so plainly and say where they could look (for example the agent's session link).
Problems under Site health have case numbers like AFA0008 or ST0015 (letters for the site, then a number). For a question about a case, explain it from start to finish in time order: what went wrong and where, when it was first seen and how often, whether the team was emailed, whether the auto-fix agent was started and when, what the agent found (the cause), what it did (the fix, and whether code changed), and when and how the case was closed (by the agent, by a person pressing Fixed, or by the checks seeing it work again). Then say clearly whether it is fixed now. If it is still open, say what is still needed.
Show times in New York time, in plain words (for example "Dec 11 at 3:15 AM"). Use short paragraphs or a short numbered timeline. No tables. Use the case number when you mention a case.`;
        const user = `Now: ${new Date().toISOString()}\nPage: ${clean(body.view, 60) || "unknown"}${body.client_id ? " (one client's page)" : ""}\n\nWhat the page shows:\n${page || "(no page text)"}\n\nRecords:\n${JSON.stringify(facts)}\n\nQuestion: ${q}`;
        const r = await client.messages.create({ model: MODEL, max_tokens: 3000, output_config: { effort: "low" }, system, messages: [...history, { role: "user", content: user }] });
        if (r.stop_reason === "refusal") throw new Error("refused");
        return json({ answer: r.content.flatMap((b) => b.type === "text" ? [b.text] : []).join("").trim() });
      } catch (e) { console.log("page_ask failed", e); return json({ error: "The assistant couldn't answer that. Try asking another way." }, 400); }
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.log(e);
    return json({ error: "Something went wrong" }, 500);
  }
});
