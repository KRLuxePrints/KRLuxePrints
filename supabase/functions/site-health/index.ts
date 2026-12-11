// Automatic site health for live client sites.
//
//   { action: "sync" }                       nightly run (from the scheduler, with the CRON_SECRET header), or by staff
//   { action: "sync", client_id }            staff "Refresh now" for one client
//   { action: "backup", client_id, token }   a site's backup job saying "backup done" (token from the admin page)
//   { action: "speed" }                      a signed-in client opening Health: fresh Google speed scores for their own site,
//                                            at most once a day (staff can pass client_id)
//   { action: "sweep" }                      every 45 minutes (scheduler): loads every business's site and ours, refreshes
//                                            health, and emails the team (and wakes the auto-fix agent) about anything new
//   { action: "nightly_backup", force? }     at midnight studio time (scheduler): copies our database and every client's
//                                            public site to the private "backups" storage bucket, kept 30 days
//   { action: "watch" }                      every minute, from the scheduler (CRON_SECRET header): spots sites that just went
//                                            down and wakes the auto-fix agent (a Claude Code routine) once per outage
//
// For each live client it:
//   1. finds the client's UptimeRobot monitor (by matching the site's domain, or a monitor id set on the admin page),
//      saves the 30-day uptime, and copies new outages into Incidents;
//   2. asks Google PageSpeed for the phone and desktop performance scores;
//   3. emails the studio if a client's last backup is more than 26 hours old;
//   4. keeps 90 days of history (uptime per day, speed scores, backups) and removes anything older.
import { admin, caller, cors, env, json, sendEmail, insertUpdate } from "../_shared/util.ts";

type Client = { id: string; name: string; site: string };
type Log = { id: number; type: number; datetime: number; duration: number; reason?: { code?: string | number; detail?: string } };
type Monitor = { id: number; friendly_name: string; url: string; status?: number; interval?: number; custom_uptime_ratio?: string; custom_uptime_ranges?: string; logs?: Log[] };

/** The monitor for a client's site: by id if known, else the one watching the home page (not its control center etc.). */
const monFor = (monitors: Monitor[], id: number | null | undefined, site: string) => id ? monitors.find((x) => x.id === id) : monitors.filter((x) => host(x.url) === host(site)).sort((a, b) => new URL(a.url).pathname.length - new URL(b.url).pathname.length)[0];
const host = (u: string) => u.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
const BACKUP_LATE_HOURS = 26;
const KEEP_DAYS = 90;
const DAY = 864e5;
// The last 90 whole days (UTC), oldest first, as [YYYY-MM-DD, start, end] in unix seconds, for UptimeRobot's per-day uptime.
const lastDays = () => { const t0 = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  return Array.from({ length: KEEP_DAYS }, (_, i) => { const s = t0 - (KEEP_DAYS - i) * DAY; return [new Date(s).toISOString().slice(0, 10), s / 1000, (s + DAY) / 1000 - 1] as [string, number, number]; }); };
const cause = (l: Log) => l.reason?.detail ? String(l.reason.detail) + (l.reason.code ? ` (${l.reason.code})` : "") : "Not reported by the monitor";

async function uptimeMonitors(light = false): Promise<Monitor[]> {
  const key = Deno.env.get("UPTIMEROBOT_API_KEY");
  if (!key) return [];
  const out: Monitor[] = [];
  for (let offset = 0; offset < 5000; offset += 50) {
    const body = new URLSearchParams({ api_key: key, format: "json", logs: "1", logs_limit: light ? "3" : "100", offset: String(offset), limit: "50" });
    body.set("custom_uptime_ratios", "30"); // cheap, so even the every-minute call gets the 30-day uptime
    if (!light) { body.set("custom_uptime_ranges", lastDays().map(([, a, b]) => `${a}_${b}`).join("-")); }
    const r = await fetch("https://api.uptimerobot.com/v2/getMonitors", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" }, body });
    const d = await r.json();
    if (d.stat !== "ok") throw new Error("UptimeRobot: " + JSON.stringify(d.error ?? d));
    out.push(...d.monitors);
    if (out.length >= d.pagination.total || !d.monitors.length) break;
  }
  return out;
}

type Tip = { title: string; ms: number; note: string };

/** Google's biggest suggestions from one test, largest time saving first. */
function tipsFrom(audits: Record<string, any> | undefined): Tip[] {
  const out: Tip[] = [];
  for (const a of Object.values(audits ?? {})) {
    if (a?.score == null || a.score >= 0.9) continue;
    const m = a.metricSavings ?? {};
    const ms = Math.round(Math.max(+a.details?.overallSavingsMs || 0, +m.LCP || 0, +m.FCP || 0));
    if (ms < 100) continue;
    out.push({ title: String(a.title ?? "").slice(0, 120), ms, note: String(a.displayValue ?? "").slice(0, 80) });
  }
  return out.sort((x, y) => y.ms - x.ms).slice(0, 5);
}

async function speed(site: string, strategy: "mobile" | "desktop"): Promise<{ score: number; tips: Tip[] } | null> {
  const q = new URLSearchParams({ url: "https://" + host(site), strategy, category: "performance" });
  const key = Deno.env.get("PAGESPEED_API_KEY");
  if (key) q.set("key", key);
  try {
    const r = await fetch("https://www.googleapis.com/pagespeedonline/v5/runPagespeed?" + q);
    if (!r.ok) return null;
    const lh = (await r.json())?.lighthouseResult;
    const s = lh?.categories?.performance?.score;
    return typeof s === "number" ? { score: Math.round(s * 100), tips: tipsFrom(lh?.audits) } : null;
  } catch {
    return null;
  }
}

/** Runs fn over items, a few at a time (PageSpeed takes ~10-20 s per check). */
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<unknown>) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await fn(q.shift()!); }));
}

/** Google speed scores for one site: saved on the client's health row and in the 90-day history. */
async function speedCheck(c: Client, row: Record<string, unknown>) {
  const [m, d] = await Promise.all([speed(c.site, "mobile"), speed(c.site, "desktop")]);
  if (m == null && d == null) return false;
  const mobile = m?.score ?? null, desktop = d?.score ?? null;
  // Phones score lowest, so their suggestions matter most; desktop's fill in if the phone test failed.
  row.speed_tips = (m ?? d)!.tips;
  if (mobile != null) row.speed_mobile = mobile;
  if (desktop != null) row.speed_desktop = desktop;
  row.speed_checked_at = new Date().toISOString();
  await admin().from("speed_checks").insert({ client_id: c.id, mobile, desktop });
  return true;
}

/** Saves a client's health row. If the speed_tips column isn't there yet (migration not run), saves the rest without it. */
async function saveHealth(row: Record<string, unknown>): Promise<string> {
  const db = admin();
  let { error } = await db.from("health").upsert(row, { onConflict: "client_id" });
  if (error && "speed_tips" in row && /speed_tips/.test(error.message)) {
    const { speed_tips: _t, ...rest } = row;
    ({ error } = await db.from("health").upsert(rest, { onConflict: "client_id" }));
    if (!error) return "speed suggestions not saved: run the speed_tips SQL";
  }
  return error ? "couldn't save: " + error.message : "";
}

async function sync(onlyClient?: string, withSpeed = true) {
  const db = admin();
  let qc = db.from("clients").select("id, name, site").eq("phase", "live").neq("site", "");
  if (onlyClient) qc = qc.eq("id", onlyClient);
  const { data: clients } = await qc;
  const list = (clients ?? []) as Client[];
  const { data: mons } = await db.from("monitoring").select("*").in("client_id", list.map((c) => c.id));
  const M = new Map((mons ?? []).map((m) => [m.client_id, m]));

  let monitors: Monitor[] = [], urErr = "";
  try { monitors = await uptimeMonitors(); } catch (e) { urErr = String((e as Error).message ?? e); }
  const report: Record<string, string> = {};

  await pool(list, 3, async (c) => {
    const m = M.get(c.id) ?? {};
    const notes: string[] = [];
    const mon = monFor(monitors, m?.uptimerobot_id, c.site);
    const row: Record<string, unknown> = { client_id: c.id, checked_at: new Date().toISOString() };
    if (mon) {
      const up = parseFloat(mon.custom_uptime_ratio ?? "");
      if (!Number.isNaN(up)) row.uptime = up;
      // UptimeRobot log type 1 = down. Copy each outage once.
      const downs = (mon.logs ?? []).filter((l) => l.type === 1);
      if (downs.length) {
        await db.from("incidents").upsert(downs.map((l) => ({
          client_id: c.id,
          source: `uptimerobot:${l.id}`,
          date: new Date(l.datetime * 1000).toISOString().slice(0, 10),
          started_at: new Date(l.datetime * 1000).toISOString(),
          body: "Site was unreachable. We were alerted automatically.",
          cause: cause(l),
          minutes: Math.max(1, Math.round(l.duration / 60)),
        })), { onConflict: "source", ignoreDuplicates: true });
        // Keep the length of outages already copied up to date (the watch adds them while they're still going).
        for (const l of downs) await db.from("incidents").update({ minutes: Math.max(1, Math.round(l.duration / 60)), started_at: new Date(l.datetime * 1000).toISOString() }).eq("source", `uptimerobot:${l.id}`);
      }
      // Uptime for each of the last 90 days, with the minutes down that day
      const ranges = (mon.custom_uptime_ranges ?? "").split("-").map(parseFloat);
      const days = lastDays();
      if (ranges.length === days.length) {
        const down = new Map<string, number>();
        for (const l of downs) { // spread each outage over the days it covered
          let a = l.datetime * 1000; const end = a + l.duration * 1000;
          while (a < end) { const d = new Date(a).toISOString().slice(0, 10), next = Math.min(end, Date.parse(d) + DAY); down.set(d, (down.get(d) ?? 0) + (next - a) / 6e4); a = next; }
        }
        await db.from("uptime_days").upsert(days.map(([d], i) => ({ client_id: c.id, day: d, uptime: Number.isNaN(ranges[i]) ? null : ranges[i], down_minutes: Math.round(down.get(d) ?? 0) })), { onConflict: "client_id,day" });
      }
    } else notes.push(urErr || "no UptimeRobot monitor matches " + host(c.site));

    if (withSpeed && !(await speedCheck(c, row))) notes.push("PageSpeed check failed");

    const saved = await saveHealth(row);
    if (saved) notes.push(saved);
    await db.from("monitoring").upsert({ client_id: c.id, uptimerobot_id: mon?.id ?? m.uptimerobot_id ?? null, synced_at: new Date().toISOString(), last_error: notes.join("; ") }, { onConflict: "client_id" });
    report[c.name] = notes.length ? notes.join("; ") : "ok";
  });

  const reported = await reportOutages(list, monitors);
  if (reported.length) report["Outage reports sent"] = reported.join(", ");

  // Late backups: only for clients whose backup job has pinged at least once.
  if (!onlyClient) {
    // Keep 90 days of history
    const cut = new Date(Date.now() - KEEP_DAYS * DAY).toISOString();
    await db.from("uptime_days").delete().lt("day", cut.slice(0, 10));
    await db.from("speed_checks").delete().lt("checked_at", cut);
    await db.from("backups").delete().lt("at", cut);
    await db.from("chats").delete().eq("status", "closed").lt("closed_at", cut); // closed chats are kept 90 days (their messages go with them)
    const { data: hs } = await db.from("health").select("client_id, last_backup").in("client_id", list.map((c) => c.id)).not("last_backup", "is", null);
    const late = (hs ?? []).filter((h) => Date.now() - new Date(h.last_backup).getTime() > BACKUP_LATE_HOURS * 3600e3)
      .filter((h) => { const a = M.get(h.client_id)?.backup_alerted_at; return !a || Date.now() - new Date(a).getTime() > 20 * 3600e3; });
    if (late.length) {
      const names = late.map((h) => `${list.find((c) => c.id === h.client_id)!.name}: last backup ${new Date(h.last_backup).toUTCString()}`);
      await sendEmail(env("STUDIO_EMAIL"), `Backup overdue for ${late.length} site${late.length > 1 ? "s" : ""}`, ["These sites haven't reported a backup in over a day:", names.join("\n"), "Check each site's backup job."]);
      await db.from("monitoring").upsert(late.map((h) => ({ client_id: h.client_id, backup_alerted_at: new Date().toISOString() })), { onConflict: "client_id" });
    }
  }
  return report;
}

// ---------- outage reports ----------
const TZ = Deno.env.get("STUDIO_TIMEZONE") || "America/New_York";
const fmtTime = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const fmtMin = (m: number) => m < 60 ? `${m} minute${m === 1 ? "" : "s"}` : `${Math.floor(m / 60)} hour${m >= 120 ? "s" : ""}${m % 60 ? ` ${m % 60} min` : ""}`;
type Incident = { id: number; client_id: string; source: string; started_at: string | null; date: string; minutes: number; cause: string; fix: string; body: string };

/** The report the client reads. The control center builds the same text for reports written by hand. */
function reportText(i: Incident) {
  const start = i.started_at || i.date + "T12:00:00Z", end = new Date(Date.parse(start) + i.minutes * 6e4).toISOString();
  return [`Outage report: your website was down for ${fmtMin(i.minutes)}. It's back up and working.`,
    `Went down: ${fmtTime(start)}\nBack up: ${fmtTime(end)}\nDown for: ${fmtMin(i.minutes)}`,
    `What caused it: ${i.cause && !/^Not reported/.test(i.cause) ? i.cause : "Our monitor couldn't reach the site. We're still looking into the exact cause."}`,
    `What we did: ${i.fix || "We were alerted the moment it went down and watched it until it was back. If we find anything that needs fixing, we'll let you know here."}`,
    "You can see every outage under Health, Outages in your dashboard. Questions? Just reply here."].join("\n\n");
}

/** Once an outage is over, tell the client once: a dashboard message and an email. Only outages from the last 3 days,
 *  so turning this on never sends old news. Skipped for clients with automatic reports turned off. */
async function reportOutages(clients: Client[], monitors: Monitor[]) {
  const db = admin(), sent: string[] = [];
  if (!clients.length) return sent;
  const { data: open, error } = await db.from("incidents").select("*").is("reported_at", null).like("source", "uptimerobot:%")
    .in("client_id", clients.map((c) => c.id)).gte("started_at", new Date(Date.now() - 3 * DAY).toISOString());
  if (error || !open?.length) return sent; // error: the outage_reports SQL hasn't been run yet
  const { data: mons } = await db.from("monitoring").select("client_id, uptimerobot_id, auto_outage_reports").in("client_id", open.map((i) => i.client_id));
  const M = new Map((mons ?? []).map((m) => [m.client_id, m]));
  const site = env("SITE_URL").replace(/\/$/, "");
  for (const i of open as Incident[]) {
    const c = clients.find((x) => x.id === i.client_id)!, m = M.get(i.client_id);
    if (m?.auto_outage_reports === false) continue;
    const mon = monFor(monitors, m?.uptimerobot_id, c.site);
    if (!mon) continue;
    const logId = +i.source.split(":")[1], log = (mon.logs ?? []).find((l) => l.id === logId);
    const over = mon.status === 2 || (mon.logs ?? []).some((l) => l.datetime > (log?.datetime ?? Infinity));
    if (!over) continue; // still down, or not sure yet
    if (log) i.minutes = Math.max(1, Math.round(log.duration / 60));
    // Claim it first so two runs can't both send it.
    const { data: claimed } = await db.from("incidents").update({ reported_at: new Date().toISOString(), minutes: i.minutes }).eq("id", i.id).is("reported_at", null).select("id");
    if (!claimed?.length) continue;
    const text = reportText(i);
    await insertUpdate(db, { client_id: c.id, sender: null, sender_name: "KRWebWorks", from_role: "staff", body: text });
    const { data: cl } = await db.from("clients").select("email, contact_name").eq("id", c.id).maybeSingle();
    if (cl?.email) await sendEmail(cl.email, `Outage report: your website was down for ${fmtMin(i.minutes)}`, [`Hi ${cl.contact_name || "there"},`, ...text.split("\n\n")], { url: `${site}/dashboard#health`, label: "See it in your dashboard" });
    sent.push(`${c.name}: ${fmtMin(i.minutes)}`);
  }
  return sent;
}

/** Which auto-fix agent looks after a business. Each website can have its own agent (a Claude Code routine with that
 *  site's code attached), set with ${PREFIX}_AGENT_FIRE_URL and ${PREFIX}_AGENT_FIRE_TOKEN, e.g. AFA_AGENT_FIRE_URL.
 *  Without one, the studio's main agent (AGENT_FIRE_URL / AGENT_FIRE_TOKEN) takes it. */
function agentFor(clientName?: string | null): { url?: string; token?: string; name: string; own: boolean } {
  const pre = clientName ? prefixOf(clientName) : "";
  const url = pre ? Deno.env.get(`${pre}_AGENT_FIRE_URL`) : undefined, token = pre ? Deno.env.get(`${pre}_AGENT_FIRE_TOKEN`) : undefined;
  if (url && token) return { url, token, name: `${clientName} agent`, own: true };
  return { url: Deno.env.get("AGENT_FIRE_URL"), token: Deno.env.get("AGENT_FIRE_TOKEN"), name: "main studio agent", own: false };
}
const anyAgent = () => !!Deno.env.get("AGENT_FIRE_URL") || Object.keys(Deno.env.toObject()).some((k) => /_AGENT_FIRE_URL$/.test(k));

/** Wakes an auto-fix agent: a Claude Code routine with an API trigger (claude.ai/code/routines). One call starts one session. */
async function fireAgent(text: string, clientName?: string | null): Promise<string> {
  const { url, token } = agentFor(clientName);
  if (!url || !token) return "not set up";
  const r = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01", "Content-Type": "application/json" },
    body: JSON.stringify({ text: text.slice(0, 60000) }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`agent ${r.status}: ${d?.error?.message ?? "no details"}`);
  return d.claude_code_session_url ?? "started";
}

// UptimeRobot monitor status: 8 = seems down, 9 = down. Log type 1 = down.
async function watch() {
  const db = admin();
  const { data: clients } = await db.from("clients").select("id, name, site, platform").eq("phase", "live").neq("site", "");
  const list = (clients ?? []) as (Client & { platform: string })[];
  if (!list.length) return { down: 0 };
  const { data: mons } = await db.from("monitoring").select("client_id, uptimerobot_id").in("client_id", list.map((c) => c.id));
  const M = new Map((mons ?? []).map((m) => [m.client_id, m]));
  const monitors = await uptimeMonitors(true);
  const fresh: string[] = [];
  for (const c of list) {
    const m = M.get(c.id);
    const mon = monFor(monitors, m?.uptimerobot_id, c.site);
    // Uptime refreshed every minute (as often as UptimeRobot can tell us).
    const up = parseFloat(mon?.custom_uptime_ratio ?? "");
    if (mon && !Number.isNaN(up)) await db.from("health").upsert({ client_id: c.id, uptime: up, checked_at: new Date().toISOString() }, { onConflict: "client_id" });
    if (!mon || (mon.status !== 8 && mon.status !== 9)) continue;
    const log = (mon.logs ?? []).find((l) => l.type === 1);
    if (!log) continue;
    // The unique source makes this insert succeed once per outage, so the agent is woken once, not every minute.
    const { data: added } = await db.from("incidents").upsert({
      client_id: c.id, source: `uptimerobot:${log.id}`, date: new Date(log.datetime * 1000).toISOString().slice(0, 10), started_at: new Date(log.datetime * 1000).toISOString(),
      body: "Site was unreachable. We were alerted automatically and are on it.", cause: cause(log), minutes: 1,
    }, { onConflict: "source", ignoreDuplicates: true }).select("id");
    if (added?.length) fresh.push(`- ${c.name} (client id ${c.id}, ${c.platform || "unknown platform"}): ${mon.url} is ${mon.status === 9 ? "down" : "seems down"} since ${new Date(log.datetime * 1000).toISOString()}. Reason: ${log.reason?.detail || "not given"}. UptimeRobot monitor ${mon.id} "${mon.friendly_name}".`);
  }
  const reported = await reportOutages(list, monitors), every = Object.fromEntries(monitors.map((x) => [x.friendly_name, x.interval]));
  if (!fresh.length) return { down: 0, reported, every };
  // On the bell, handed to the auto-fix agent, and emailed as a heads-up (a site being down is always serious).
  await alertTeam(`Site down: ${fresh.length} new outage${fresh.length > 1 ? "s" : ""}`, [`New outage${fresh.length > 1 ? "s" : ""} detected by UptimeRobot:`, fresh.join("\n")], true, fresh.length === 1 ? (list.find((c) => fresh[0].includes(c.id))?.id ?? null) : null);
  return { down: fresh.length, reported };
}


// ---------- alerts to the team ----------
const SITE = () => (Deno.env.get("SITE_URL") ?? "https://krwebwork.com").replace(/\/$/, "");
const AGENT_DAILY = 30; // most problems handed to the agent automatically per day (cost guard)
/** Emails every staff login and the studio address. */
async function emailTeam(subject: string, lines: string[]) {
  const db = admin();
  const { data: staff } = await db.from("profiles").select("id").eq("role", "staff");
  const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const to = new Set<string>([Deno.env.get("STUDIO_EMAIL") ?? ""].filter(Boolean));
  for (const p of staff ?? []) { const e = list?.users.find((u) => u.id === p.id)?.email; if (e) to.add(e.toLowerCase()); }
  for (const e of to) await sendEmail(e, subject, lines.filter(Boolean), { url: `${SITE()}/control-center`, label: "Open the control center" });
}
/** A problem (or good news): on the control center bell, handed to the auto-fix agent, and emailed only when a person is needed:
 *  serious problems (as a heads-up), or when the agent isn't connected, couldn't start, or hit its daily limit. */
async function alertTeam(subject: string, lines: string[], urgent = false, clientId: string | null = null, caseNo: string | null = null) {
  const db = admin(), problem = !/^All clear/i.test(subject);
  if (caseNo) lines = [`Case ${caseNo}`, ...lines];
  const body = lines.filter(Boolean).join("\n").slice(0, 2000);
  const row: Record<string, unknown> = { kind: "outage", title: subject.slice(0, 200), body, tab: "overview", urgent, client_id: clientId };
  let { data: n, error: nerr } = await db.from("notifications").insert(caseNo ? { ...row, case_no: caseNo } : row).select("*").single();
  if (nerr && caseNo) ({ data: n } = await db.from("notifications").insert(row).select("*").single()); // before migration 000026
  if (!problem) return; // good news: the bell is enough
  let agent = "off", url = "";
  if (n && anyAgent()) {
    const hour = new Date(Date.now() - 3600e3).toISOString(), day = new Date(Date.now() - DAY).toISOString();
    let dq = db.from("notifications").select("id, agent_url").eq("title", n.title).gte("agent_at", hour).neq("id", n.id).limit(1);
    dq = clientId ? dq.eq("client_id", clientId) : dq.is("client_id", null);
    if (caseNo) dq = dq.eq("case_no", caseNo); // a different case with the same title is a different problem: it gets its own agent
    const { data: dup } = await dq;
    const { count } = await db.from("notifications").select("id", { count: "exact", head: true }).gte("agent_at", day);
    if (dup?.length) { agent = "dup"; url = dup[0].agent_url ?? ""; }
    else if ((count ?? 0) >= AGENT_DAILY) agent = "cap";
    else { try { url = await handToAgent(n, "auto"); agent = url === "not set up" ? "off" : "fired"; } catch (e) { agent = "failed: " + String((e as Error).message ?? e); } }
  }
  if (agent === "dup") return; // the agent is already on this exact problem
  const note = agent === "fired" ? `The auto-fix agent is on it${/^https?:/.test(url) ? ` (${url})` : ""}. You'll only hear again if it needs you, couldn't fix it or changed code.`
    : agent === "off" ? "The auto-fix agent isn't connected, so please take a look yourself."
    : agent === "cap" ? `The auto-fix agent has already taken ${AGENT_DAILY} problems in the last day, so this one wasn't handed over. Please take a look, or press Notify Agent in the control center.`
    : `The auto-fix agent couldn't be started (${agent.slice(8)}). Please take a look.`;
  if (agent !== "fired" || urgent) await emailTeam(agent === "fired" ? `${subject} (agent is on it)` : subject, [...lines, note]);
}

/** Hands one problem (a bell notification) to the auto-fix agent, with everything known about it and a key to report back. */
async function handToAgent(n: Record<string, any>, by: string): Promise<string> {
  const db = admin();
  const { data: c } = n.client_id ? await db.from("clients").select("id, name, site, platform, phase").eq("id", n.client_id).maybeSingle() : { data: null };
  const since = new Date(Date.parse(n.created_at) - 2 * DAY).toISOString();
  let eq = db.from("site_events").select("*").gte("last_at", since).order("last_at", { ascending: false }).limit(50);
  eq = n.client_id ? eq.eq("client_id", n.client_id) : eq;
  const { data: evs } = await eq;
  const events = (evs ?? []).filter((e) => (n.body ?? "").includes(e.message)).slice(0, 5);
  const { data: incs } = n.client_id ? await db.from("incidents").select("*").eq("client_id", n.client_id).gte("date", since.slice(0, 10)).order("date", { ascending: false }).limit(3) : { data: [] };
  const key = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  const ag = agentFor(c?.name);
  const text = [
    ag.own ? `You are the dedicated auto-fix agent for ${c!.name} (${c!.site || "no site set"}). The code attached to you is this website's code: work only on this site.`
      : c ? `You are the studio's main auto-fix agent. ${c.name} has no dedicated agent yet, so you're covering it: if its code isn't attached to you, diagnose from the live site and report needs_you for any code change.`
      : "You are the studio's main auto-fix agent.",
    "",
    by === "auto" ? "The studio's automatic monitoring detected this problem and handed it to you. Nobody is watching right now, so handle it end to end."
      : `${by} pressed "Notify Agent" in the KRWebWorks control center for this problem.`,
    "", `Report-back: note_id ${n.id}, key ${key}`,
    ...(n.case_no ? [`Case: ${n.case_no} (use this number in your summary)`,
      `If your fix also fixes other open cases on this same site (the same cause), end your summary with one line "Also fixes: " followed by their case numbers, for example "Also fixes: ${n.case_no.replace(/\d+$/, "")}0012, ${n.case_no.replace(/\d+$/, "")}0013". Only list cases you have checked are fixed: they are closed automatically.`] : []),
    "", `Problem: ${n.title}`,
    `When: ${n.created_at}${n.urgent ? " (marked urgent)" : ""}`,
    c ? `Client: ${c.name} (client id ${c.id}), site ${c.site || "none"}, platform ${c.platform || "unknown"}, phase ${c.phase}` : "Client: none named (krwebwork.com itself, or the sites listed below)",
    "", "Full message:", n.body || "(no further details)",
    ...events.map((e) => `\nReported problem: ${e.kind}\nError: ${e.message}\nPage: ${e.page || "-"}\nSeen ${e.count} times, first ${e.first_at}, last ${e.last_at}, found by ${e.source}${e.resolved_at ? ", marked fixed " + e.resolved_at : ", still open"}`),
    ...(incs ?? []).map((i) => `\nOutage: ${i.date}${i.started_at ? " from " + i.started_at : ""}, ${i.minutes ?? "?"} min. Cause: ${i.cause || "-"}. Fix so far: ${i.fix || "-"}. Source: ${i.source || "-"}`),
  ].join("\n");
  const url = await fireAgent(text, c?.name);
  if (url === "not set up") return url;
  const link = /^https?:/.test(url) ? url : "";
  // Before migration 000025 the extra columns don't exist: fall back to the ones from 000024.
  const r = await db.from("notifications").update({ agent_at: new Date().toISOString(), agent_url: link, agent_key: key, agent_status: "working", agent_summary: null, agent_code: false, agent_done_at: null }).eq("id", n.id);
  if (r.error) await db.from("notifications").update({ agent_at: new Date().toISOString(), agent_url: link }).eq("id", n.id);
  return link || "started";
}

// ---------- problems reported while a site is in use ----------
// Sites send these from the browser (page errors) or their server (failed prints, checkouts, crashes); the page
// crawl and the browser walk-through send them too. Repeats of the same problem within an hour count up on one row.
const KINDS: Record<string, string> = { js_error: "Page error", server_error: "Server error", print_failed: "Print failed", checkout_failed: "Checkout failed", page_broken: "Page broken", journey_failed: "Walk-through failed", action_failed: "Action failed", customer_message: "A customer saw an error", email_failed: "Email didn't send", major_error: "Major error" };
// Errors that say nothing we can fix: a visitor's slow connection, a cancelled request, an error with no details.
// Checked after the "Shop: " and "Unhandled: " labels the error catchers add.
const NOISE = /^(Script error\.?|ResizeObserver loop|Non-Error promise rejection captured|Load failed|cancell?ed|The operation was aborted|AbortError|(the )?operation timed out|timed? ?out|timeout( exceeded)?|Failed to fetch|NetworkError|Network request failed|undefined|null|\[object Object\]|Object|)\.?$/i;
const NOISE_START = /^(Script error|ResizeObserver loop|Non-Error promise rejection|Load failed|The operation was aborted|AbortError|Failed to fetch|NetworkError|Network request failed)/i;
const isNoise = (m: string) => { const core = m.replace(/^Shop: /, "").replace(/^(Unhandled|Console error|Script error): /i, "").trim(); return NOISE.test(core) || NOISE_START.test(core); };
const hostOf = (u: string) => { try { return new URL(/^https?:/.test(u) ? u : "https://" + u).hostname.replace(/^www\./, ""); } catch { return ""; } };
async function report(req: Request, body: Record<string, unknown>) {
  const db = admin(), mt = Deno.env.get("MONITOR_TOKEN"), monitor = !!mt && req.headers.get("x-monitor-token") === mt;
  const kind = String(body.kind ?? ""), message = String(body.message ?? "").replace(/\s+/g, " ").trim().slice(0, 500), page = String(body.page ?? "").slice(0, 300);
  if (!KINDS[kind] || !message) return { error: "Bad report", status: 400 };
  if (!monitor && (isNoise(message) || /(chrome|moz|safari)-extension:/.test(message + page))) return { ok: true, ignored: true };
  // Our own hourly walk-through blocks some requests on purpose (so it never places an order): what that causes on a page
  // isn't a customer's problem, and the walk-through reports real problems itself.
  if (!monitor && /KRWebWorks-check/.test(req.headers.get("user-agent") ?? "")) return { ok: true, ignored: true };
  // Who is it from: our own site (no client), or a client whose site address matches where the report came from.
  let cid = body.client_id ? String(body.client_id) : null;
  let name = "krwebwork.com", site = Deno.env.get("SITE_URL") ?? "https://krwebwork.com";
  // A client's own site can report without knowing its client id: it's found from the address the report came from.
  if (!cid && !monitor) {
    const o = hostOf(req.headers.get("origin") ?? req.headers.get("referer") ?? "");
    if (o && o !== hostOf(site)) { const { data: cs } = await db.from("clients").select("id, site").neq("site", ""); cid = (cs ?? []).find((c) => hostOf(c.site) === o)?.id ?? null; }
  }
  if (cid) { const { data: c } = await db.from("clients").select("name, site").eq("id", cid).maybeSingle(); if (!c) return { error: "Unknown site", status: 400 }; name = c.name; site = c.site; }
  if (!monitor) { const o = hostOf(req.headers.get("origin") ?? req.headers.get("referer") ?? ""); if (!o || o !== hostOf(site)) return { error: "Not allowed", status: 403 }; }
  return await recordEvent({ cid, name, site, source: monitor ? String(body.source ?? "journey") : "site", kind, message, page });
}
async function recordEvent({ cid, name, site, source, kind, message, page }: { cid: string | null; name: string; site: string; source: string; kind: string; message: string; page: string }) {
  message = message.replace(/\s+/g, " ").trim().slice(0, 500);
  const db = admin(), fp = `${cid ?? "kr"}|${kind}|${message.replace(/\d+/g, "#").slice(0, 200)}`;
  const { data: open } = await db.from("site_events").select("id, count, first_at").eq("fp", fp).is("resolved_at", null).gte("last_at", new Date(Date.now() - 3600e3).toISOString()).order("last_at", { ascending: false }).limit(1).maybeSingle();
  let id = open?.id as number | undefined;
  if (open) { await db.from("site_events").update({ count: open.count + 1, last_at: new Date().toISOString(), page: page || undefined }).eq("id", open.id); }
  else {
    const { count } = await db.from("site_events").select("id", { count: "exact", head: true }).eq("source", source).gte("first_at", new Date(Date.now() - 3600e3).toISOString()).filter("client_id", cid ? "eq" : "is", cid ?? null);
    if ((count ?? 0) >= 40) return { ok: true, limited: true }; // a flood: 40 different problems an hour is enough to see something's wrong
    const { data: ins } = await db.from("site_events").insert({ client_id: cid, source, kind, message, page, fp }).select("id").single();
    id = ins?.id;
  }
  // The case number the database gave it (migration 000026); none before that migration has run.
  const caseNo = id ? ((await db.from("site_events").select("case_no").eq("id", id).maybeSingle()).data?.case_no ?? null) : null;
  // Email: prints, checkouts, broken pages and walk-throughs straight away; page errors once they happen 3 times (one-offs are usually the visitor's browser).
  const n = open ? open.count + 1 : 1, now = kind === "js_error" ? n === 3 : n === 1; // customer_message: the exact error text someone was shown
  if (now) {
    // Serious: anything customers or money depend on (orders, payments, prints, emails), a crash on the site's server,
    // or the walk-through failing. You get an email straight away as well as the agent starting on it.
    const urgent = ["print_failed", "checkout_failed", "journey_failed", "email_failed", "major_error", "server_error"].includes(kind);
    await alertTeam(`${KINDS[kind]} on ${name}`, [`${KINDS[kind]}${n > 1 ? ` (${n} times in the last hour)` : ""}:`, message, page ? "Page: " + page : "", kind === "customer_message" ? "This is the message shown on screen. The person may have given up, so check whether they need help." : source === "site" ? "Reported by the site while someone was using it." : source === "crawl" ? "Found by the automatic page check." : "Found by the automatic browser walk-through (it scrolls, clicks and goes through to checkout)."].filter(Boolean), urgent, cid, caseNo);
  }
  return { ok: true, case: caseNo ?? undefined };
}

// ---------- deep check: every page, the files they load, and the way to checkout (every 3 hours) ----------
type Jar = Map<string, string>;
async function hit(u: string, jar?: Jar, init: RequestInit = {}) {
  const h = new Headers(init.headers); h.set("User-Agent", UA); if (jar?.size) h.set("Cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
  const r = await fetch(u, { ...init, headers: h, redirect: "manual", signal: AbortSignal.timeout(25000) });
  if (jar) for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); if (i > 0) jar.set(kv.slice(0, i).trim(), kv.slice(i + 1)); }
  return r;
}
/** Follows redirects by hand (keeping cookies) and returns the last response and where it ended up. */
async function follow(u: string, jar?: Jar, init: RequestInit = {}) {
  let r = await hit(u, jar, init), at = u;
  for (let i = 0; i < 8 && r.status >= 300 && r.status < 400 && r.headers.get("location"); i++) { await r.body?.cancel(); at = new URL(r.headers.get("location")!, at).href; r = await hit(at, jar); }
  return { r, at };
}
async function deepCheck(only: string) {
  const db = admin(), krSite = (Deno.env.get("SITE_URL") ?? "https://krwebwork.com").replace(/\/$/, "");
  const target = only === "kr" ? { id: null, name: "krwebwork.com", site: krSite, platform: "" } : (await db.from("clients").select("id, name, site, platform").eq("id", only).maybeSingle()).data;
  if (!target?.site) return { skipped: "no site" };
  const base = url(target.site).replace(/\/$/, ""), shop = /shopify/i.test(target.platform || ""), until = Date.now() + 120000;
  const found: { kind: string; message: string; page: string }[] = [], bad = (kind: string, message: string, page = "") => found.push({ kind, message, page });
  // 1. Pages: everything in the sitemap (plus the dashboard and control center for our own site).
  const urls = new Set<string>([base + "/"]);
  if (!target.id) ["/dashboard", "/control-center", "/privacy", "/terms"].forEach((p) => urls.add(base + p));
  try {
    const sm = await getText(base + "/sitemap.xml", 2);
    if (/<(urlset|sitemapindex)/i.test(sm)) {
      const locs = [...sm.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
      for (const l of locs.filter((l) => /\.xml(\?|$)/i.test(l)).slice(0, 10)) { try { [...(await getText(l, 2)).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].forEach((m) => urls.add(m[1].replace(/&amp;/g, "&"))); } catch { /* skip */ } }
      locs.filter((l) => !/\.xml(\?|$)/i.test(l)).forEach((l) => urls.add(l));
    }
  } catch { /* no sitemap: home page only */ }
  const list = [...urls].filter((u) => !/\.xml(\?|$)/i.test(u) && hostOf(u) === hostOf(base)).slice(0, shop ? 120 : 250), assets = new Set<string>();
  let checked = 0, productPage = "", cartTest = shop ? "no product page found" : "not a shop";
  await pool(list, shop ? 2 : 5, async (u) => {
    if (Date.now() > until - 40000) return;
    if (shop) await wait(500);
    try {
      const { r } = await follow(u); const t = await r.text(); checked++;
      if (r.status === 429) return; // the store asked us to slow down, not a broken page
      if (r.status >= 400 && !(r.status === 403 && /cloudflare/i.test(r.headers.get("server") ?? ""))) return bad("page_broken", `${r.status} error`, u);
      const html = /text\/html/i.test(r.headers.get("content-type") ?? "");
      if (html && r.status < 300 && !/<\/html>|<\/body>/i.test(t)) bad("page_broken", "page stopped loading part way", u);
      if (/Application error: a (client|server)-side exception|Internal Server Error|Fatal error:|Liquid error/i.test(t)) bad("page_broken", "the page shows an error: " + (t.match(/Application error[^<]{0,80}|Internal Server Error|Fatal error:[^<]{0,80}|Liquid error[^<]{0,80}/i)?.[0] ?? ""), u);
      if (!productPage && /\/products\/[^/?#]+$/.test(u)) productPage = u;
      for (const m of t.matchAll(/<(?:script[^>]+src|link[^>]+rel=["']?stylesheet["']?[^>]*href)=["']([^"']+)["']/gi)) { const a = new URL(m[1].replace(/&amp;/g, "&"), u).href; if (hostOf(a) === hostOf(base) || /cdn\.shopify\.com/.test(a)) assets.add(a); }
    } catch (e) { bad("page_broken", "didn't load: " + String((e as Error).message ?? e).slice(0, 80), u); }
  });
  // 2. The scripts and styles pages load (a missing one breaks buttons, menus and checkout).
  await pool([...assets].slice(0, 80), 6, async (a) => { if (Date.now() > until - 25000) return; try { const r = await hit(a); await r.body?.cancel(); if (r.status >= 400 && r.status !== 429) bad("page_broken", `a file the site needs is missing (${r.status}): ${a.split("?")[0].split("/").pop()}`, a); } catch { /* slow CDN, not counted */ } });
  // 3. Shopify: put a product in a cart and make sure checkout opens (nothing is bought).
  if (shop && productPage && Date.now() < until - 15000) {
    try {
      const jar: Jar = new Map(), p = await (await follow(productPage + ".js", jar)).r.json(), v = (p.variants ?? []).find((x: { available: boolean }) => x.available);
      if (v) {
        const add = await hit(base + "/cart/add.js", jar, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ items: [{ id: v.id, quantity: 1 }] }) });
        const at = await add.text();
        if (add.status === 429) { cartTest = "store said slow down (429)"; }
        else if (!add.ok) bad("checkout_failed", `Add to cart doesn't work (${add.status}): ${at.slice(0, 120)}`, productPage);
        else {
          const cart = await (await follow(base + "/cart.js", jar)).r.json();
          if (!cart.item_count) bad("checkout_failed", "Added a product but the cart stayed empty", base + "/cart");
          else { const co = await follow(base + "/checkout", jar); await co.r.body?.cancel(); cartTest = `added to cart, checkout ended on ${co.r.status} ${co.at.replace(base, "").split("?")[0]}`; if (co.r.status >= 400 && co.r.status !== 429) bad("checkout_failed", `Checkout page doesn't open (${co.r.status})`, co.at); else if (co.r.status < 400 && !/checkouts?\//.test(co.at)) bad("checkout_failed", "Going to checkout didn't reach the checkout page (ended on " + co.at.replace(base, "") + ")", co.at); }
        }
      }
    } catch (e) { bad("checkout_failed", "Couldn't test the cart: " + String((e as Error).message ?? e).slice(0, 100), productPage); }
  }
  // Record new problems; close ones this check found before but not now.
  for (const f of found) await recordEvent({ cid: target.id, name: target.name, site: target.site, source: "crawl", ...f });
  const fps = new Set(found.map((f) => `${target.id ?? "kr"}|${f.kind}|${f.message.replace(/\d+/g, "#").slice(0, 200)}`));
  const { data: openRows } = await db.from("site_events").select("id, fp").eq("source", "crawl").is("resolved_at", null).filter("client_id", target.id ? "eq" : "is", target.id ?? null);
  const gone = (openRows ?? []).filter((o) => !fps.has(o.fp)).map((o) => o.id);
  if (gone.length) await db.from("site_events").update({ resolved_at: new Date().toISOString() }).in("id", gone);
  return { site: target.name, cart: cartTest, pages: checked, of: list.length, files: assets.size, problems: found.length, fixed: gone.length };
}

// ---------- speed tests, every 30 minutes (Google PageSpeed, phone and desktop, every live site) ----------
async function speedAll() {
  const db = admin();
  const { data: clients } = await db.from("clients").select("id, name, site").eq("phase", "live").neq("site", "");
  const out: Record<string, string> = {};
  await pool((clients ?? []) as Client[], 3, async (c) => {
    const row: Record<string, unknown> = { client_id: c.id };
    if (!(await speedCheck(c, row))) { out[c.name] = "PageSpeed check failed"; return; }
    out[c.name] = `phone ${row.speed_mobile ?? "?"}, desktop ${row.speed_desktop ?? "?"}` + ((await saveHealth(row)) ? " (not saved)" : "");
  });
  await db.from("speed_checks").delete().lt("checked_at", new Date(Date.now() - 90 * DAY).toISOString());
  return { speed: out };
}

// ---------- every-45-minute sweep ----------
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const url = (s: string) => /^https?:\/\//.test(s) ? s : "https://" + s;
/** Loads a page like a browser would. Cloudflare's bot check (403 from cloudflare) counts as up. */
async function probe(u: string): Promise<{ ok: boolean; note: string; ms: number }> {
  const t = Date.now();
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(u, { headers: { "User-Agent": UA, Accept: "text/html,*/*" }, redirect: "follow", signal: AbortSignal.timeout(20000) });
      await r.body?.cancel();
      const ms = Date.now() - t;
      if (r.status < 400 || (r.status === 403 && /cloudflare/i.test(r.headers.get("server") ?? ""))) return { ok: true, note: "", ms };
      if (i) return { ok: false, note: `answers with error ${r.status}`, ms };
    } catch (e) {
      if (i) return { ok: false, note: /timed? ?out|abort/i.test(String(e)) ? "doesn't answer (timed out after 20 s)" : "can't be reached (" + String((e as Error).message ?? e).slice(0, 120) + ")", ms: Date.now() - t };
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  return { ok: false, note: "can't be reached", ms: Date.now() - t };
}

/** Checks every business's site (and our own), refreshes health, and messages the team about anything new or fixed. */
async function sweep(light = false) {
  const db = admin();
  // Every 3 minutes (light): is everything answering. Every 45 minutes (full): also refresh uptime, speed, outages, backups.
  const report = light ? {} : await sync(undefined, false); // speed has its own run every 30 minutes
  const { data: clients } = await db.from("clients").select("id, name, site, phase, platform").neq("site", "");
  const site = (Deno.env.get("SITE_URL") ?? "https://krwebwork.com").replace(/\/$/, "");
  const targets = [
    { key: "kr", name: "krwebwork.com", u: site }, { key: "kr-dash", name: "krwebwork.com client dashboard", u: site + "/dashboard" }, { key: "kr-cc", name: "krwebwork.com control center", u: site + "/control-center" },
    ...(clients ?? []).map((c) => ({ key: c.id, name: c.name, u: url(c.site) })),
    // The parts that make money or run the business: shop, cart and checkout; custom sites' sign-in and control center.
    ...(clients ?? []).flatMap((c) => { const b = url(c.site).replace(/\/$/, "");
      return /shopify/i.test(c.platform || "") ? [{ key: c.id + ":shop", name: c.name + " shop page", u: b + "/collections/all" }, { key: c.id + ":cart", name: c.name + " cart", u: b + "/cart.js" }, { key: c.id + ":checkout", name: c.name + " checkout", u: b + "/checkout" }]
        : /custom/i.test(c.platform || "") && c.phase === "live" ? [{ key: c.id + ":signin", name: c.name + " sign-in", u: b + "/signin" }, { key: c.id + ":cc", name: c.name + " control center", u: b + "/control-center" }] : []; }),
  ];
  const issues: Record<string, string> = {};
  await pool(targets, 4, async (t) => { const r = await probe(t.u); if (!r.ok) issues[t.key] = `${t.name} (${t.u}) ${r.note}`; else if (r.ms > 12000) issues[t.key + ":slow"] = `${t.name} (${t.u}) is very slow: took ${Math.round(r.ms / 1000)} s to answer`; });
  // Live sites: UptimeRobot says down, uptime dropped, or the phone speed score collapsed.
  const { data: hs } = await db.from("health").select("client_id, uptime, speed_mobile");
  for (const h of hs ?? []) {
    const c = (clients ?? []).find((x) => x.id === h.client_id); if (!c || c.phase !== "live") continue;
    if (h.uptime != null && h.uptime < 99) issues[c.id + ":uptime"] = `${c.name}: uptime is down to ${h.uptime}% over 30 days`;
    if (h.speed_mobile != null && h.speed_mobile < 30) issues[c.id + ":speed"] = `${c.name}: phone speed score is only ${h.speed_mobile}/100`;
  }
  // Compare with the last sweep: only message about what's new, and say when something is fixed.
  // A problem counts once two checks in a row see it (a single slow answer every 3 minutes would mean false alarms).
  const { data: last2 } = await db.from("site_checks").select("issues").order("at", { ascending: false }).limit(2);
  const before: Record<string, string> = (last2?.[0]?.issues as Record<string, string>) ?? {}, before2: Record<string, string> = (last2?.[1]?.issues as Record<string, string>) ?? {};
  const prevConfirmed = Object.keys(before).filter((k) => before2[k]);
  const fresh = Object.keys(issues).filter((k) => before[k] && !prevConfirmed.includes(k)), fixed = prevConfirmed.filter((k) => !issues[k]);
  await db.from("site_checks").insert({ issues, checked: targets.length, report });
  await db.from("site_checks").delete().lt("at", new Date(Date.now() - 14 * DAY).toISOString());
  if (fresh.length) {
    await alertTeam(`Something looks off: ${fresh.length} new problem${fresh.length > 1 ? "s" : ""}`, [
      "The automatic site check (every 3 minutes, confirmed twice in a row) found:", fresh.map((k) => "• " + issues[k]).join("\n"),
      ...(fixed.length ? ["Fixed since the last check:", fixed.map((k) => "• " + before[k]).join("\n")] : []),
    ], fresh.some((k) => !k.includes(":")));
  } else if (fixed.length) {
    await alertTeam(`All clear: ${fixed.length} problem${fixed.length > 1 ? "s" : ""} fixed`, ["The automatic site check found these are fine again:", fixed.map((k) => "• " + before[k]).join("\n")]);
  }
  return { checked: targets.length, issues: Object.values(issues), new: fresh.length, fixed: fixed.length };
}

// ---------- nightly backups (midnight, studio time) ----------
const BUCKET = "backups", KEEP_BACKUP_DAYS = 30;
const STUDIO_TABLES = ["clients", "profiles", "stages", "tasks", "updates", "messages", "chats", "requests", "worklog", "invoices", "quotes", "bookings", "approvals", "waiting", "health", "incidents", "backups", "monitoring", "onboarding", "reviews", "notifications", "email_outbox"];
async function put(path: string, data: unknown, type = "application/json") {
  const body = type === "application/json" ? JSON.stringify(data) : String(data);
  const { error } = await admin().storage.from(BUCKET).upload(path, new Blob([body], { type }), { upsert: true, contentType: type });
  if (error) throw new Error(`${path}: ${error.message}`);
  return body.length;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Fetches a page; when the store says "too many requests" (429), waits and tries again (Shopify limits bursts). */
async function getText(u: string, retries = 4) {
  for (let i = 0; ; i++) {
    const r = await fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(25000) });
    if (r.status === 429 && i < retries) { await r.body?.cancel(); await wait(Math.min(30, Number(r.headers.get("retry-after")) || 4 * 2 ** i) * 1000); continue; }
    if (!r.ok) { await r.body?.cancel(); throw new Error(r.status === 429 ? "the store kept saying too many requests (429)" : `error ${r.status} for ${u}`); }
    return await r.text();
  }
}
/** A copy of a client's public site: every page in its sitemap (up to 300) and, for Shopify stores, the full product and collection catalog. */
async function snapshot(c: { id: string; name: string; site: string; platform: string }, day: string) {
  const base = url(c.site).replace(/\/$/, ""), dir = `clients/${c.id}/${day}`;
  let bytes = 0, products = 0, pages = 0; const files: string[] = [], skipped: string[] = [], until = Date.now() + 110000; // stop well before the 150 s limit
  if (/shopify/i.test(c.platform || "")) {
    const all: unknown[] = [];
    try {
      for (let p = 1; p <= 40 && Date.now() < until - 60000; p++) { const d = JSON.parse(await getText(`${base}/products.json?limit=250&page=${p}`, 2)); if (!d.products?.length) break; all.push(...d.products); await wait(1500); }
      products = all.length; bytes += await put(`${dir}/products.json`, all);
    } catch (e) { skipped.push("product list (" + String((e as Error).message ?? e).slice(0, 80) + ")"); }
    try { bytes += await put(`${dir}/collections.json`, JSON.parse(await getText(`${base}/collections.json?limit=250`)).collections ?? []); } catch { /* not every store shares it */ }
  }
  const urls = new Set<string>([base + "/"]);
  try {
    const sm = await getText(base + "/sitemap.xml");
    if (!/<(urlset|sitemapindex)/i.test(sm)) throw new Error("no sitemap"); // e.g. a site still behind its pre-launch lock
    bytes += await put(`${dir}/sitemap.xml`, sm, "application/xml");
    const locs = [...sm.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
    for (const l of locs.filter((l) => /sitemap[^/]*\.xml/i.test(l)).slice(0, 10)) { try { [...(await getText(l)).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].forEach((m) => urls.add(m[1])); } catch { /* skip */ } }
    locs.filter((l) => !/\.xml(\?|$)/i.test(l)).forEach((l) => urls.add(l));
  } catch { /* no sitemap: just the home page */ }
  // Pages are saved 20 at a time (pages-001.json, ...) so a big store never has to sit in memory all at once.
  const shop = /shopify/i.test(c.platform || ""), list = [...urls].filter((u) => !/\.xml(\?|$)/i.test(u)).slice(0, shop ? 150 : 300);
  for (let i = 0; i < list.length; i += 20) {
    if (Date.now() > until) { skipped.push(`${list.length - i} pages (out of time)`); break; }
    const html: Record<string, string> = {};
    await pool(list.slice(i, i + 20), shop ? 3 : 6, async (u) => { if (shop) await wait(400); try { html[u] = await getText(u, 1); } catch { /* skip a page that fails */ } });
    pages += Object.keys(html).length; bytes += await put(`${dir}/pages-${String(i / 20 + 1).padStart(3, "0")}.json`, html); files.push(`${dir}/pages-${String(i / 20 + 1).padStart(3, "0")}.json`);
  }
  if (!pages && !products) throw new Error(skipped.length ? "nothing could be copied: " + skipped.join("; ") : "no pages could be loaded");
  return { products, pages, bytes, files, skipped };
}
// The error catcher added to Shopify themes: script errors and error messages shown to shoppers (add to cart,
// cart, forms), sent to our report endpoint. Small, no libraries, never breaks the page.
const SHOPIFY_SNIPPET = `{%- comment -%} KRWebWorks: tells us when a shopper hits an error, so we can fix it. Safe to remove. {%- endcomment -%}
<script>
(function(){var E="__ENDPOINT__",C="__CLIENT__",S={};if(!navigator.sendBeacon)return;
function r(k,m){m=String(m||"").replace(/\\s+/g," ").trim().slice(0,450);if(!m||/ResizeObserver|Script error|extension:/.test(m))return;var x=k+m;if((S[x]=(S[x]||0)+1)>3)return;
try{navigator.sendBeacon(E,JSON.stringify({action:"report",client_id:C,kind:k,message:"Shop: "+m,page:location.pathname}))}catch(e){}}
addEventListener("error",function(e){if(e.message)r("js_error",e.message+(e.filename?" ("+e.filename.split("/").pop().split("?")[0]+":"+e.lineno+")":""))});
addEventListener("unhandledrejection",function(e){var v=e.reason;r("js_error","Unhandled: "+((v&&v.message)||v))});
var Q='[role=alert],.errors,.form__message--error,.product-form__error-message,.product-form__error-message-wrapper:not([hidden]),.cart-errors,.cart__error,.cart-item__error-text,#cart-errors,[data-error]',seen=new WeakSet();
function chk(el){if(!el||!el.matches||seen.has(el)||el.closest('[role=dialog]'))return;var t=(el.textContent||"").trim();if(t.length<4||!el.offsetParent)return;seen.add(el);setTimeout(function(){r("customer_message","shown on screen: "+t)},50)}
new MutationObserver(function(ms){ms.forEach(function(m){var n=m.type==="characterData"?m.target.parentElement:m.target;if(n&&n.closest){var a=n.closest(Q);if(a)chk(a)}m.addedNodes&&m.addedNodes.forEach(function(d){if(d.nodeType===1){if(d.matches(Q))chk(d);d.querySelectorAll&&d.querySelectorAll(Q).forEach(chk)}})})}).observe(document.documentElement,{childList:true,subtree:true,characterData:true});
})();
</script>`;

// ---------- full data backups (when the business has given us access) ----------
// Secrets are named after the business's first word: AFA_DB_URL, STATPEPTIDES_DB_URL (read-only database logins),
// RIVA_SHOPIFY_TOKEN or RIVA_SHOPIFY_CLIENT_ID + RIVA_SHOPIFY_CLIENT_SECRET (a read-only Shopify app), same for VYAL.
const prefixOf = (name: string) => name.split(/\s+/)[0].toUpperCase().replace(/[^A-Z0-9]/g, "");
const SKIP_TABLES = /^(sessions?|login_tokens?|auth_tokens?|rate_limits?|password_resets?|magic_links?)$/i; // sign-in secrets aren't worth restoring and shouldn't be copied
async function dbDump(dbUrl: string, dir: string, until: number) {
  const { default: postgres } = await import("npm:postgres@3.4.5");
  const sql = postgres(dbUrl, { ssl: "require", max: 1, prepare: false, idle_timeout: 5, connect_timeout: 20 });
  const files: string[] = [], skipped: string[] = []; let rows = 0, bytes = 0, tables = 0;
  try {
    const list = await sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`;
    for (const { table_name: t } of list) {
      if (SKIP_TABLES.test(t)) continue;
      if (Date.now() > until) { skipped.push(`${t} and later tables (out of time)`); break; }
      const data = await sql`select * from ${sql(t)} limit 100000`;
      if (data.length === 100000) skipped.push(`${t} has over 100,000 rows; only the first 100,000 copied`);
      bytes += await put(`${dir}/db-${t}.json`, data); files.push(`${dir}/db-${t}.json`); rows += data.length; tables++;
    }
  } finally { await sql.end({ timeout: 2 }); }
  return { note: `Database: ${tables} tables, ${rows} rows`, bytes, files, skipped };
}
async function shopifyAuth(c: { name: string; site: string }) {
  const pre = prefixOf(c.name);
  let shop = Deno.env.get(`${pre}_SHOPIFY_STORE`) ?? "";
  if (!shop) { const m = (await getText(url(c.site), 2)).match(/Shopify\.shop\s*=\s*"([^"]+\.myshopify\.com)"/); shop = m?.[1] ?? ""; }
  if (!shop) throw new Error("couldn't find the store's myshopify address");
  let token = Deno.env.get(`${pre}_SHOPIFY_TOKEN`) ?? "";
  const id = Deno.env.get(`${pre}_SHOPIFY_CLIENT_ID`), secret = Deno.env.get(`${pre}_SHOPIFY_CLIENT_SECRET`);
  if (!token && id && secret) {
    const r = await fetch(`https://${shop}/admin/oauth/access_token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }) });
    const d = await r.json().catch(() => ({})); token = d.access_token ?? "";
    if (!token) throw new Error(`Shopify wouldn't give an access token (${r.status} ${JSON.stringify(d).slice(0, 120)})`);
  }
  return token ? { shop, token } : null;
}
const SHOP_API = "2025-10";
async function shopGet(a: { shop: string; token: string }, path: string) {
  for (let i = 0; ; i++) {
    const r = await fetch(path.startsWith("https://") ? path : `https://${a.shop}/admin/api/${SHOP_API}/${path}`, { headers: { "X-Shopify-Access-Token": a.token, Accept: "application/json" }, signal: AbortSignal.timeout(30000) });
    if (r.status === 429 && i < 5) { await r.body?.cancel(); await wait((Number(r.headers.get("retry-after")) || 2) * 1000); continue; }
    if (!r.ok) { const t = await r.text(); throw new Error(`${path.split("?")[0]}: ${r.status} ${t.slice(0, 120)}`); }
    const next = (r.headers.get("link") ?? "").match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? "";
    await wait(550); // Shopify allows about 2 requests a second
    return { data: await r.json(), next };
  }
}
async function shopAll(a: { shop: string; token: string }, res: string, key: string, until: number) {
  const out: unknown[] = []; let path = `${res}.json?limit=250${res === "orders" ? "&status=any" : ""}`;
  while (path && Date.now() < until) { const { data, next } = await shopGet(a, path); out.push(...(data[key] ?? [])); path = next; }
  return { rows: out, complete: !path };
}
async function shopifyData(c: { name: string; site: string }, dir: string, until: number) {
  const a = await shopifyAuth(c); if (!a) return null;
  const files: string[] = [], skipped: string[] = [], counts: string[] = []; let bytes = 0;
  const parts: [string, string, string][] = [["products", "products", "products"], ["custom_collections", "custom_collections", "collections"], ["smart_collections", "smart_collections", "smart collections"], ["customers", "customers", "customers"], ["orders", "orders", "orders"], ["pages", "pages", "pages"], ["redirects", "redirects", "redirects"], ["price_rules", "price_rules", "discounts"], ["blogs", "blogs", "blogs"], ["locations", "locations", "locations"]];
  bytes += await put(`${dir}/store-shop.json`, (await shopGet(a, "shop.json")).data.shop); files.push(`${dir}/store-shop.json`);
  for (const [res, key, label] of parts) {
    if (Date.now() > until) { skipped.push(`${label} (out of time)`); continue; }
    try { const r = await shopAll(a, res, key, until); bytes += await put(`${dir}/store-${res}.json`, r.rows); files.push(`${dir}/store-${res}.json`); counts.push(`${r.rows.length} ${label}`); if (!r.complete) skipped.push(`rest of ${label} (out of time)`); }
    catch (e) { skipped.push(`${label} (${String((e as Error).message ?? e).slice(0, 80)})`); }
  }
  return { note: `Store data: ${counts.filter((x) => /^(\d+) (products|customers|orders|collections)/.test(x)).join(", ")}`, bytes, files, skipped };
}
async function shopGql(a: { shop: string; token: string }, query: string, variables: Record<string, unknown>) {
  for (let i = 0; ; i++) {
    const r = await fetch(`https://${a.shop}/admin/api/${SHOP_API}/graphql.json`, { method: "POST", headers: { "X-Shopify-Access-Token": a.token, "Content-Type": "application/json" }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(60000) });
    if (r.status === 429 && i < 5) { await r.body?.cancel(); await wait(2000); continue; }
    const j = await r.json().catch(() => ({}));
    const throttled = (j.errors ?? []).some((e: { extensions?: { code?: string } }) => e.extensions?.code === "THROTTLED");
    if (throttled && i < 8) { await wait(2000); continue; }
    if (!r.ok || j.errors) throw new Error(`graphql: ${r.status} ${JSON.stringify(j.errors ?? "").slice(0, 120)}`);
    const t = j.extensions?.cost?.throttleStatus; // keep well inside the query-cost budget
    if (t && t.currentlyAvailable < 400) await wait(Math.ceil((400 - t.currentlyAvailable) / (t.restoreRate || 50)) * 1000);
    return j.data;
  }
}
const THEME_FILES_Q = `query($id: ID!, $after: String) { theme(id: $id) { files(first: 50, after: $after) { nodes { filename body { __typename ... on OnlineStoreThemeFileBodyText { content } ... on OnlineStoreThemeFileBodyBase64 { contentBase64 } ... on OnlineStoreThemeFileBodyUrl { url } } } pageInfo { hasNextPage endCursor } } } }`;
async function shopifyTheme(c: { name: string; site: string }, dir: string, until: number) {
  const a = await shopifyAuth(c); if (!a) return null;
  const themes = (await shopGet(a, "themes.json")).data.themes ?? [], main = themes.find((t: { role: string }) => t.role === "main");
  if (!main) throw new Error("no live theme found");
  const files: string[] = [], skipped: string[] = []; let bytes = 0, n = 0, after: string | null = null, more = true;
  while (more) {
    if (Date.now() > until) { skipped.push("rest of the theme files (out of time)"); break; }
    const d = await shopGql(a, THEME_FILES_Q, { id: `gid://shopify/OnlineStoreTheme/${main.id}`, after });
    const page = d?.theme?.files; if (!page) throw new Error("theme files not readable");
    const batch: Record<string, unknown> = {};
    for (const f of page.nodes ?? []) { const b = f.body ?? {}; batch[f.filename] = b.content ?? (b.contentBase64 ? { base64: b.contentBase64 } : b.url ?? null); n++; }
    if (Object.keys(batch).length) { const file = `${dir}/theme-${String(files.length + 1).padStart(3, "0")}.json`; bytes += await put(file, { theme: { id: main.id, name: main.name }, files: batch }); files.push(file); }
    more = !!page.pageInfo?.hasNextPage; after = page.pageInfo?.endCursor ?? null;
  }
  return { note: `Theme "${main.name}": ${n} files`, bytes, files, skipped };
}

async function nightlyBackup(force = false, only = "", part = "site") {
  const hour = Number(new Date().toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }));
  if (!force && hour !== 0) return { skipped: `not midnight in ${TZ}` };
  const db = admin(), day = new Date().toLocaleDateString("en-CA", { timeZone: TZ }), done: string[] = [], failed: string[] = [], written: string[] = !only || only === "studio" ? [`studio/${day}.json`] : [];
  // 1. Our own database: every table, as JSON.
  if (!only || only === "studio") try {
    const dump: Record<string, unknown[]> = {};
    for (const t of STUDIO_TABLES) { const rows: unknown[] = []; for (let f = 0; ; f += 1000) { const { data, error } = await db.from(t).select("*").range(f, f + 999); if (error) break; rows.push(...(data ?? [])); if (!data || data.length < 1000) break; } dump[t] = rows; }
    const kb = Math.round(await put(`studio/${day}.json`, dump) / 1024);
    done.push(`KRWebWorks database: ${Object.values(dump).reduce((a, r) => a + r.length, 0)} rows (${kb} KB)`);
  } catch (e) { failed.push("KRWebWorks database: " + String((e as Error).message ?? e)); }
  // 2. Every business with a site.
  const { data: clients } = only === "studio" ? { data: [] } : await db.from("clients").select("id, name, site, platform").neq("site", "");
  await pool((clients ?? []).filter((c) => !only || c.id === only), 1, async (c) => {
    try {
      if (part !== "site") {
        // Full data: the business's database, or its Shopify store's data and theme. Only when access has been given.
        const dir = `clients/${c.id}/${day}`, until = Date.now() + 115000, dbUrl = Deno.env.get(`${prefixOf(c.name)}_DB_URL`);
        const r = part === "data" ? (dbUrl ? await dbDump(dbUrl, dir, until) : /shopify/i.test(c.platform || "") ? await shopifyData(c, dir, until) : null) : /shopify/i.test(c.platform || "") ? await shopifyTheme(c, dir, until) : null;
        if (!r) return; // no access given (yet): nothing to do
        const at = new Date().toISOString(), note = `${r.note}${r.skipped.length ? ` (skipped: ${r.skipped.join("; ")})` : ""}`.slice(0, 300);
        await db.from("backups").insert({ client_id: c.id, at, source: "automatic", note });
        await db.from("health").upsert({ client_id: c.id, last_backup: at }, { onConflict: "client_id" });
        done.push(`${c.name}: ${note} (${Math.round(r.bytes / 1024)} KB)`); written.push(...r.files);
        return;
      }
      const r = await snapshot(c, day), at = new Date().toISOString(), note = `Nightly copy: ${r.pages} pages${r.products ? `, ${r.products} products` : ""}${r.skipped.length ? ` (skipped: ${r.skipped.join("; ")})` : ""}`.slice(0, 200);
      await db.from("backups").insert({ client_id: c.id, at, source: "automatic", note });
      await db.from("health").upsert({ client_id: c.id, last_backup: at }, { onConflict: "client_id" });
      done.push(`${c.name}: ${note.replace("Nightly copy: ", "")} (${Math.round(r.bytes / 1024)} KB)`);
      written.push(...r.files, ...["products.json", "collections.json", "sitemap.xml"].map((f) => `clients/${c.id}/${day}/${f}`));
    } catch (e) { failed.push(`${c.name}: ${String((e as Error).message ?? e).slice(0, 200)}`); }
  });
  // 3. Keep 30 days.
  const cut = new Date(Date.now() - KEEP_BACKUP_DAYS * DAY).toLocaleDateString("en-CA", { timeZone: TZ });
  const { data: old } = await db.from("backup_files").select("path").lt("day", cut);
  if (old?.length) await db.storage.from(BUCKET).remove(old.map((o) => o.path));
  await db.from("backup_files").delete().lt("day", cut);
  if (written.length) await db.from("backup_files").insert(written.map((path) => ({ day, path })));
  if (failed.length) await alertTeam(`Backup problem: ${failed.length} of ${failed.length + done.length} didn't back up`, ["Tonight's backup couldn't finish for:", failed.map((f) => "• " + f).join("\n"), "Backed up fine:", done.map((d) => "• " + d).join("\n") || "none"], false);
  return { day, done, failed };
}

/** GitHub often skips hourly scheduled runs, so the browser walk-through is started from here when its last run is
 *  over 70 minutes old. Needs GITHUB_DISPATCH_TOKEN (a fine-grained token with Actions: read and write on this repo). */
async function walkthroughKick() {
  const token = Deno.env.get("GITHUB_DISPATCH_TOKEN"); if (!token) return;
  const repo = Deno.env.get("WALKTHROUGH_REPO") || "KRLuxePrints/KRLuxePrints", db = admin();
  const { data: last } = await db.from("journey_runs").select("at").order("at", { ascending: false }).limit(1).maybeSingle();
  if (last && Date.now() - Date.parse(last.at) < 70 * 60e3) return;
  const mark = "runs/walkthrough-kick.json";
  { const { data } = await db.storage.from(BUCKET).download(mark); if (data) { try { if (Date.now() - JSON.parse(await data.text()).at < 60 * 60e3) return; } catch { /* stale mark */ } } }
  await db.storage.from(BUCKET).upload(mark, new Blob([JSON.stringify({ at: Date.now() })], { type: "application/json" }), { upsert: true, contentType: "application/json" });
  const gh = (path: string, init?: RequestInit) => fetch(`https://api.github.com/repos/${repo}/${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "krwebworks-site-health", ...(init?.body ? { "Content-Type": "application/json" } : {}) } });
  const info = await (await gh("")).json().catch(() => ({}));
  const r = await gh("actions/workflows/site-walkthrough.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: info.default_branch || "main" }) });
  if (!r.ok) console.error("walk-through dispatch", r.status, (await r.text()).slice(0, 200));
}

/** Tonight's backups, done one piece per minute between midnight and 6 am (studio time) until each is done:
 *  our database, then each site's copy, then (where access was given) its store data / database and theme.
 *  Doing all of it in one run can't fit in a function's time limit, which is how a site's backup got skipped. */
async function backupCatchUp() {
  const now = new Date(), hm = now.toLocaleString("en-US", { timeZone: TZ, hour: "numeric", minute: "numeric", hourCycle: "h23" }).split(":").map(Number);
  if (hm[0] >= 6) return;
  const db = admin(), day = now.toLocaleDateString("en-CA", { timeZone: TZ }), since = new Date(now.getTime() - (hm[0] * 60 + hm[1] + 1) * 60e3).toISOString();
  const runsPath = `runs/${day}.json`;
  let runs: Record<string, { tries: number; at: number }> = {};
  { const { data } = await db.storage.from(BUCKET).download(runsPath); if (data) try { runs = JSON.parse(await data.text()); } catch { /* start fresh */ } }
  const { data: clients } = await db.from("clients").select("id, name, site, platform").neq("site", "");
  const { data: today } = await db.from("backups").select("client_id, note").gte("at", since).limit(1000);
  const has = (cid: string, re: RegExp) => (today ?? []).some((b) => b.client_id === cid && re.test(b.note ?? ""));
  const { data: studioFile } = await db.storage.from(BUCKET).list("studio", { search: `${day}.json` });
  const todo: { key: string; only: string; part: string }[] = [];
  if (!(studioFile ?? []).some((f) => f.name === `${day}.json`)) todo.push({ key: "studio", only: "studio", part: "site" });
  for (const c of clients ?? []) {
    const pre = prefixOf(c.name), shop = /shopify/i.test(c.platform || ""), shopAccess = !!(Deno.env.get(`${pre}_SHOPIFY_TOKEN`) || (Deno.env.get(`${pre}_SHOPIFY_CLIENT_ID`) && Deno.env.get(`${pre}_SHOPIFY_CLIENT_SECRET`)));
    if (!has(c.id, /^Nightly copy/)) todo.push({ key: `${c.id}:site`, only: c.id, part: "site" });
    if ((Deno.env.get(`${pre}_DB_URL`) || (shop && shopAccess)) && !has(c.id, /^(Database|Store data):/)) todo.push({ key: `${c.id}:data`, only: c.id, part: "data" });
    if (shop && shopAccess && !has(c.id, /^Theme /)) todo.push({ key: `${c.id}:theme`, only: c.id, part: "theme" });
  }
  // Next piece: not given up on (3 tries), and not started in the last 4 minutes (a run can take over 2).
  const next = todo.find((t) => (runs[t.key]?.tries ?? 0) < 3 && Date.now() - (runs[t.key]?.at ?? 0) > 4 * 60e3);
  if (!next) return;
  runs[next.key] = { tries: (runs[next.key]?.tries ?? 0) + 1, at: Date.now() };
  await db.storage.from(BUCKET).upload(runsPath, new Blob([JSON.stringify(runs)], { type: "application/json" }), { upsert: true, contentType: "application/json" });
  await nightlyBackup(true, next.only, next.part);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  // Heartbeat for UptimeRobot: answers 503 when the 3-minute check has stopped (or our database isn't answering),
  // so an outside service tells us if the thing that watches everything else goes quiet.
  if (req.method === "GET" && new URL(req.url).searchParams.has("heartbeat")) {
    try {
      const { data, error } = await admin().from("site_checks").select("at").order("at", { ascending: false }).limit(1).maybeSingle();
      const age = data ? (Date.now() - Date.parse(data.at)) / 6e4 : 1e9;
      return new Response(error ? "database not answering" : age > 10 ? `checks stopped ${Math.round(age)} min ago` : "ok", { status: error || age > 10 ? 503 : 200 });
    } catch { return new Response("database not answering", { status: 503 }); }
  }
  try {
    const body = await req.json().catch(() => ({}));

    if (body.action === "backup") {
      const db = admin();
      const { data: m } = await db.from("monitoring").select("client_id, backup_token").eq("client_id", body.client_id ?? "").maybeSingle();
      if (!m || !body.token || m.backup_token !== body.token) return json({ error: "Not allowed" }, 403);
      const at = new Date().toISOString();
      await db.from("health").upsert({ client_id: m.client_id, last_backup: at }, { onConflict: "client_id" });
      await db.from("backups").insert({ client_id: m.client_id, at, source: "automatic", note: String(body.note ?? "").slice(0, 200) });
      await db.from("monitoring").update({ backup_alerted_at: null }).eq("client_id", m.client_id);
      return json({ ok: true });
    }

    if (body.action === "report") { const r = await report(req, body); return json(r, (r as { status?: number }).status ?? 200); }

    if (body.action === "speed") {
      const me = await caller(req);
      const id = me?.role === "staff" ? body.client_id : me?.client_id;
      if (!me || !id) return json({ error: "Not allowed" }, 403);
      const db = admin();
      const { data: c } = await db.from("clients").select("id, name, site, phase").eq("id", id).maybeSingle();
      if (!c || c.phase !== "live" || !c.site) return json({ ok: true, skipped: "not live" });
      const { data: h } = await db.from("health").select("speed_checked_at").eq("client_id", id).maybeSingle();
      if (h?.speed_checked_at && Date.now() - Date.parse(h.speed_checked_at) < DAY) return json({ ok: true, skipped: "checked today" });
      const row: Record<string, unknown> = { client_id: id };
      if (!(await speedCheck(c as Client, row))) return json({ ok: false, error: "Google's speed test didn't answer. Try again later." });
      const saved = await saveHealth(row);
      if (saved.startsWith("couldn't")) return json({ ok: false, error: saved });
      return json({ ok: true, mobile: row.speed_mobile, desktop: row.speed_desktop });
    }

    // "Notify Agent" on an error in the control center: hands the auto-fix agent everything we know about it.
    if (body.action === "agent") {
      const me = await caller(req);
      if (!me || me.role !== "staff") return json({ error: "Not allowed" }, 403);
      const db = admin();
      const { data: n } = await db.from("notifications").select("*").eq("id", body.note_id ?? 0).maybeSingle();
      if (!n) return json({ error: "That notification no longer exists." }, 404);
      if (n.agent_at && !n.agent_done_at && Date.now() - Date.parse(n.agent_at) < 10 * 60e3) return json({ ok: true, again: true, url: n.agent_url ?? "" }); // asked already, a moment ago
      let url = "";
      try { url = await handToAgent(n, me.full_name || "A staff member"); } catch (e) { return json({ error: "The agent couldn't be started: " + String((e as Error).message ?? e) }, 502); }
      if (url === "not set up") return json({ error: "The auto-fix agent isn't connected yet. Set AGENT_FIRE_URL and AGENT_FIRE_TOKEN (see SETUP.md, auto-fix agent), then deploy site-health again." }, 400);
      let cname: string | null = null;
      if (n.client_id) { const { data: c } = await db.from("clients").select("name").eq("id", n.client_id).maybeSingle(); cname = c?.name ?? null; }
      return json({ ok: true, at: new Date().toISOString(), url: /^https?:/.test(url) ? url : "", agent: agentFor(cname).name });
    }

    // The auto-fix agent reports back on a problem it was given (it holds that problem's one-time key, nothing else).
    if (body.action === "agent_report") {
      const db = admin(), STATUS = ["fixed", "no_problem", "needs_you", "not_fixed"];
      const { data: n } = await db.from("notifications").select("*").eq("id", Number(body.note_id) || 0).maybeSingle();
      if (!n || !n.agent_key || typeof body.key !== "string" || body.key !== n.agent_key) return json({ error: "Not allowed" }, 403);
      const status = STATUS.includes(String(body.status)) ? String(body.status) : "not_fixed", code = body.code_changed === true;
      const summary = String(body.summary ?? "").trim().slice(0, 4000) || "(no summary given)";
      const first = !n.agent_done_at;
      await db.from("notifications").update({ agent_status: status, agent_summary: summary, agent_code: code, agent_done_at: new Date().toISOString(), ...(status === "fixed" || status === "no_problem" ? { read_at: n.read_at ?? new Date().toISOString() } : {}) }).eq("id", n.id);
      // Fixed (or nothing actually wrong): the problem is complete. Close what it came from under "Problems reported"
      // (the same reports the agent was handed) and any repeat alerts for it on the bell, so nobody has to press Fixed.
      if (status === "fixed" || status === "no_problem") {
        const done = new Date().toISOString();
        let eq = db.from("site_events").select("id, message").is("resolved_at", null).gte("last_at", new Date(Date.parse(n.created_at) - 2 * DAY).toISOString()).limit(200);
        eq = n.client_id ? eq.eq("client_id", n.client_id) : eq.is("client_id", null);
        const { data: evs } = await eq;
        const ids = (evs ?? []).filter((e) => e.message && (n.body ?? "").includes(e.message)).map((e) => e.id);
        // This case, plus any the agent says the same fix also solved ("Also fixes: AFA0012, AFA0013"), on the same site only.
        const also = status === "fixed" ? [...(summary.match(/also fixes:([^\n]*)/i)?.[1] ?? "").matchAll(/\b([A-Z]{2,5})(\d{4,6})\b/gi)].map((m) => m[1].toUpperCase() + m[2]) : [];
        const caseNos = [...new Set([n.case_no, ...also].filter(Boolean))];
        if (caseNos.length) {
          let cq = db.from("site_events").select("id").in("case_no", caseNos).is("resolved_at", null);
          cq = n.client_id ? cq.eq("client_id", n.client_id) : cq.is("client_id", null);
          const { data: byCase } = await cq;
          for (const e of byCase ?? []) if (!ids.includes(e.id)) ids.push(e.id);
        }
        if (ids.length) await db.from("site_events").update({ resolved_at: done }).in("id", ids);
        // Bell alerts: those for the cases just closed; an alert without a case number only by its exact title.
        if (caseNos.length) await db.from("notifications").update({ read_at: done }).in("case_no", caseNos).is("read_at", null);
        else {
          let rq = db.from("notifications").update({ read_at: done }).eq("title", n.title).is("case_no", null).is("read_at", null).gte("created_at", n.created_at);
          rq = n.client_id ? rq.eq("client_id", n.client_id) : rq.is("client_id", null);
          await rq;
        }
      }
      if (!first) return json({ ok: true, updated: true });
      const needs = status === "needs_you" || status === "not_fixed";
      const title = (needs ? (status === "needs_you" ? "Needs you: " : "Agent couldn't fix: ") : code ? "Fixed with a code change: " : status === "fixed" ? "✓ Fixed by the agent: " : "✓ Checked by the agent, nothing wrong: ") + n.title;
      const after: Record<string, unknown> = { kind: "outage", title: title.slice(0, 200), body: (n.case_no ? `Case ${n.case_no}\n` : "") + summary.slice(0, 2000), tab: "overview", urgent: needs, client_id: n.client_id };
      const { error: aerr } = await db.from("notifications").insert(n.case_no ? { ...after, case_no: n.case_no } : after);
      if (aerr && n.case_no) await db.from("notifications").insert(after);
      if (needs || code) await emailTeam(title, [summary, `The problem: ${n.title}`, n.agent_url ? `The agent's session: ${n.agent_url}` : ""]);
      return json({ ok: true });
    }

    if (body.action === "watch") {
      const cron = req.headers.get("x-cron-secret");
      if (!cron || cron !== env("CRON_SECRET")) return json({ error: "Not allowed" }, 403);
      // Overnight, each minute's check also makes sure tonight's backups happen, one piece at a time (in the background).
      const bk = Promise.all([backupCatchUp().catch((e) => console.error("backup catch-up", e)), walkthroughKick().catch((e) => console.error("walk-through kick", e))]);
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime; if (rt?.waitUntil) rt.waitUntil(bk);
      return json({ ok: true, ...(await watch()) });
    }

    // The hourly browser walk-through (GitHub Actions): which sites to walk, and what it found.
    if (body.action === "journey_targets" || body.action === "journey_done") {
      const mt = Deno.env.get("MONITOR_TOKEN"); if (!mt || req.headers.get("x-monitor-token") !== mt) return json({ error: "Not allowed" }, 403);
      const db = admin(), kr = (Deno.env.get("SITE_URL") ?? "https://krwebwork.com").replace(/\/$/, "");
      if (body.action === "journey_targets") {
        const { data: c } = await db.from("clients").select("id, name, site, platform").neq("site", "");
        return json({ ok: true, sites: [{ id: null, name: "krwebwork.com", site: kr, platform: "ours" }, ...(c ?? []).map((x) => ({ ...x, site: url(x.site) }))] });
      }
      const results = (Array.isArray(body.results) ? body.results : []).slice(0, 20) as { id: string | null; name: string; site: string; problems?: { kind: string; message: string; page: string }[] }[];
      for (const r of results) {
        const probs = (r.problems ?? []).slice(0, 15).filter((p) => KINDS[p.kind]);
        for (const p of probs) await recordEvent({ cid: r.id, name: r.name, site: r.site, source: "journey", kind: p.kind, message: String(p.message).slice(0, 500), page: String(p.page ?? "").slice(0, 300) });
        const fps = new Set(probs.map((p) => `${r.id ?? "kr"}|${p.kind}|${String(p.message).slice(0, 500).replace(/\s+/g, " ").trim().replace(/\d+/g, "#").slice(0, 200)}`));
        const { data: open } = await db.from("site_events").select("id, fp").eq("source", "journey").is("resolved_at", null).filter("client_id", r.id ? "eq" : "is", r.id ?? null);
        const gone = (open ?? []).filter((o) => !fps.has(o.fp)).map((o) => o.id);
        if (gone.length) await db.from("site_events").update({ resolved_at: new Date().toISOString() }).in("id", gone);
      }
      await db.from("journey_runs").insert({ results: results.map((r) => ({ ...r, problems: (r.problems ?? []).slice(0, 15) })) });
      await db.from("journey_runs").delete().lt("at", new Date(Date.now() - 14 * DAY).toISOString());
      return json({ ok: true });
    }

    // Adds UptimeRobot monitors (every 60 s) for our own site, dashboard, control center, the checker's heartbeat,
    // and every custom-built client's control center. Skips any that already exist.
    if (body.action === "setup_monitors") {
      const cron = req.headers.get("x-cron-secret");
      if (!(cron && cron === env("CRON_SECRET"))) { const me = await caller(req); if (!me || me.role !== "staff") return json({ error: "Not allowed" }, 403); }
      const key = Deno.env.get("UPTIMEROBOT_MAIN_KEY") ?? env("UPTIMEROBOT_API_KEY"), kr = (Deno.env.get("SITE_URL") ?? "https://krwebwork.com").replace(/\/$/, "");
      const { data: cl } = await admin().from("clients").select("name, site, platform, phase").neq("site", "");
      const want: [string, string][] = [["krwebwork.com", kr + "/"], ["krwebwork.com client dashboard", kr + "/dashboard"], ["krwebwork.com control center", kr + "/control-center"], ["KRWebWorks checker heartbeat", env("SUPABASE_URL").replace(/\/$/, "") + "/functions/v1/site-health?heartbeat=1"],
        ...(cl ?? []).filter((c) => /custom/i.test(c.platform || "")).map((c) => [`${c.name} control center`, url(c.site).replace(/\/$/, "") + "/control-center"] as [string, string])];
      const have = await uptimeMonitors(true), norm = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
      const ac = await (await fetch("https://api.uptimerobot.com/v2/getAlertContacts", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ api_key: key, format: "json" }) })).json();
      const contacts = (ac.alert_contacts ?? []).map((x: { id: string }) => `${x.id}_0_0`).join("-");
      const out: Record<string, string> = {};
      for (const [name, u] of want) {
        if (have.some((m) => norm(m.url) === norm(u))) { out[name] = "already there"; continue; }
        const p = new URLSearchParams({ api_key: key, format: "json", type: "1", friendly_name: name, url: u, interval: "60" }); if (contacts) p.set("alert_contacts", contacts);
        let d = await (await fetch("https://api.uptimerobot.com/v2/newMonitor", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: p })).json();
        if (d.stat !== "ok" && /interval/i.test(JSON.stringify(d.error ?? ""))) { p.set("interval", "300"); d = await (await fetch("https://api.uptimerobot.com/v2/newMonitor", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: p })).json(); }
        out[name] = d.stat === "ok" ? `added (#${d.monitor?.id})` : "failed: " + JSON.stringify(d.error ?? d).slice(0, 150);
      }
      return json({ ok: true, monitors: out, alert_contacts: (ac.alert_contacts ?? []).length });
    }

    // Installs the error catcher into a Shopify store's live theme (needs the store's app access with theme permission).
    // Adds snippets/krwebworks-report.liquid and one line before </head> in layout/theme.liquid. Safe to run again.
    if (body.action === "install_shopify_reporter") {
      const cron = req.headers.get("x-cron-secret");
      if (!(cron && cron === env("CRON_SECRET"))) { const me = await caller(req); if (!me || me.role !== "staff") return json({ error: "Not allowed" }, 403); }
      const { data: cl } = await admin().from("clients").select("id, name, site, platform").ilike("platform", "%shopify%");
      const out: Record<string, string> = {}, endpoint = env("SUPABASE_URL").replace(/\/$/, "") + "/functions/v1/site-health";
      for (const c of cl ?? []) {
        try {
          const a = await shopifyAuth(c); if (!a) { out[c.name] = "no store access given yet"; continue; }
          const main = ((await shopGet(a, "themes.json")).data.themes ?? []).find((t: { role: string }) => t.role === "main");
          const put = async (key: string, value: string) => { const r = await fetch(`https://${a.shop}/admin/api/${SHOP_API}/themes/${main.id}/assets.json`, { method: "PUT", headers: { "X-Shopify-Access-Token": a.token, "Content-Type": "application/json" }, body: JSON.stringify({ asset: { key, value } }) }); if (!r.ok) throw new Error(`${key}: ${r.status} ${(await r.text()).slice(0, 120)}`); };
          await put("snippets/krwebworks-report.liquid", SHOPIFY_SNIPPET.replace("__ENDPOINT__", endpoint).replace("__CLIENT__", c.id));
          const layout = (await shopGet(a, `themes/${main.id}/assets.json?asset[key]=layout/theme.liquid`)).data.asset.value as string;
          if (!layout.includes("krwebworks-report")) await put("layout/theme.liquid", layout.replace("</head>", "  {% render 'krwebworks-report' %}\n</head>"));
          out[c.name] = `installed in theme "${main.name}"`;
        } catch (e) { out[c.name] = "failed: " + String((e as Error).message ?? e).slice(0, 160); }
      }
      return json({ ok: true, installed: out });
    }

    if (body.action === "speed_all") {
      const cron = req.headers.get("x-cron-secret");
      if (!(cron && cron === env("CRON_SECRET"))) { const me = await caller(req); if (!me || me.role !== "staff") return json({ error: "Not allowed" }, 403); }
      return json({ ok: true, ...(await speedAll()) });
    }

    // A one-time sign-in link for the walk-through's own test logins (set by you: MONITOR_STAFF_EMAIL, MONITOR_CLIENT_EMAIL).
    // Only those two addresses, only with the monitor token, and never creates an account.
    if (body.action === "monitor_session") {
      const mt = Deno.env.get("MONITOR_TOKEN"); if (!mt || req.headers.get("x-monitor-token") !== mt) return json({ error: "Not allowed" }, 403);
      const email = Deno.env.get(body.who === "staff" ? "MONITOR_STAFF_EMAIL" : "MONITOR_CLIENT_EMAIL")?.trim().toLowerCase();
      if (!email) return json({ ok: true, skipped: "no test login set" });
      const db = admin(), { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 }), u = list?.users.find((x) => x.email?.toLowerCase() === email);
      if (!u) return json({ ok: true, skipped: `${email} has no login yet` });
      const { data: prof } = await db.from("profiles").select("role, client_id").eq("id", u.id).maybeSingle();
      if (body.who === "staff" ? prof?.role !== "staff" : !prof?.client_id) return json({ ok: true, skipped: `${email} isn't a ${body.who === "staff" ? "staff" : "client"} login` });
      const kr = (Deno.env.get("SITE_URL") ?? "https://krwebwork.com").replace(/\/$/, "");
      const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo: kr + (body.who === "staff" ? "/control-center" : "/dashboard") } });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true, link: data.properties.action_link, client_id: prof?.client_id ?? null });
    }

    if (body.action === "deep_check") {
      const cron = req.headers.get("x-cron-secret");
      if (!(cron && cron === env("CRON_SECRET"))) { const me = await caller(req); if (!me || me.role !== "staff") return json({ error: "Not allowed" }, 403); }
      return json({ ok: true, ...(await deepCheck(String(body.client_id ?? "kr"))) });
    }

    if (body.action === "sweep" || body.action === "nightly_backup") {
      const cron = req.headers.get("x-cron-secret");
      if (!(cron && cron === env("CRON_SECRET"))) { const me = await caller(req); if (!me || me.role !== "staff") return json({ error: "Not allowed" }, 403); }
      return json({ ok: true, ...(body.action === "sweep" ? await sweep(!!body.light) : await nightlyBackup(!!body.force, String(body.client_id ?? ""), String(body.part ?? "site"))) });
    }

    // Staff: a client's backup files for the last 15 days, and a short-lived download link for one file.
    if (body.action === "backup_files" || body.action === "backup_link") {
      const me = await caller(req); if (!me || me.role !== "staff") return json({ error: "Not allowed" }, 403);
      const st = admin().storage.from(BUCKET);
      if (body.action === "backup_link") {
        const path = String(body.path ?? "");
        if (!/^(clients\/[0-9a-f-]{36}\/\d{4}-\d{2}-\d{2}\/[\w.-]+|studio\/\d{4}-\d{2}-\d{2}\.json)$/.test(path)) return json({ error: "Bad path" }, 400);
        const { data, error } = await st.createSignedUrl(path, 600, { download: true });
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true, url: data.signedUrl });
      }
      const id = String(body.client_id ?? ""), days = Math.min(30, Number(body.days) || 15);
      if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "Bad client" }, 400);
      const cut = new Date(Date.now() - days * DAY).toLocaleDateString("en-CA", { timeZone: TZ });
      const { data: folders } = await st.list(`clients/${id}`, { limit: 100, sortBy: { column: "name", order: "desc" } });
      const out: { day: string; files: { name: string; size: number }[] }[] = [];
      for (const f of (folders ?? []).filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.name) && f.name > cut)) {
        const { data: files } = await st.list(`clients/${id}/${f.name}`, { limit: 100, sortBy: { column: "name", order: "asc" } });
        out.push({ day: f.name, files: (files ?? []).filter((x) => x.id).map((x) => ({ name: x.name, size: Number(x.metadata?.size ?? 0) })) });
      }
      return json({ ok: true, days: out });
    }

    if (body.action === "sync") {
      const cron = req.headers.get("x-cron-secret");
      const fromCron = !!cron && cron === env("CRON_SECRET");
      if (!fromCron) {
        const me = await caller(req);
        if (!me || me.role !== "staff") return json({ error: "Not allowed" }, 403);
      }
      return json({ ok: true, report: await sync(body.client_id) });
    }

    return json({ error: "Bad action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Health check failed" }, 500);
  }
});
