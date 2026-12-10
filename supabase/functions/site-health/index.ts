// Automatic site health for live client sites.
//
//   { action: "sync" }                       nightly run (from the scheduler, with the CRON_SECRET header), or by staff
//   { action: "sync", client_id }            staff "Refresh now" for one client
//   { action: "backup", client_id, token }   a site's backup job saying "backup done" (token from the admin page)
//   { action: "speed" }                      a signed-in client opening Health: fresh Google speed scores for their own site,
//                                            at most once a day (staff can pass client_id)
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
type Monitor = { id: number; friendly_name: string; url: string; status?: number; custom_uptime_ratio?: string; custom_uptime_ranges?: string; logs?: Log[] };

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
    if (!light) { body.set("custom_uptime_ratios", "30"); body.set("custom_uptime_ranges", lastDays().map(([, a, b]) => `${a}_${b}`).join("-")); }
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
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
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

async function sync(onlyClient?: string) {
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
    const mon = monitors.find((x) => m.uptimerobot_id ? x.id === m.uptimerobot_id : host(x.url) === host(c.site));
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

    if (!(await speedCheck(c, row))) notes.push("PageSpeed check failed");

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
    const mon = monitors.find((x) => m?.uptimerobot_id ? x.id === m.uptimerobot_id : host(x.url) === host(c.site));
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

/** Wakes the auto-fix agent: a Claude Code routine with an API trigger (claude.ai/code/routines). One call starts one session. */
async function fireAgent(text: string): Promise<string> {
  const url = Deno.env.get("AGENT_FIRE_URL"), token = Deno.env.get("AGENT_FIRE_TOKEN");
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
    const mon = monitors.find((x) => m?.uptimerobot_id ? x.id === m.uptimerobot_id : host(x.url) === host(c.site));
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
  const reported = await reportOutages(list, monitors);
  if (!fresh.length) return { down: 0, reported };
  let agent = "";
  try { agent = await fireAgent(`New outage${fresh.length > 1 ? "s" : ""} detected by UptimeRobot:\n${fresh.join("\n")}`); }
  catch (e) { agent = "failed: " + String((e as Error).message ?? e); }
  if (agent !== "not set up") {
    await sendEmail(env("STUDIO_EMAIL"), `Site down: ${fresh.length} new outage${fresh.length > 1 ? "s" : ""}`, [fresh.join("\n"),
      agent.startsWith("failed") ? `The auto-fix agent could not be started (${agent}). Please check it yourself.` : `The auto-fix agent is on it: ${agent}`]);
  }
  return { down: fresh.length, agent, reported };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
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

    if (body.action === "watch") {
      const cron = req.headers.get("x-cron-secret");
      if (!cron || cron !== env("CRON_SECRET")) return json({ error: "Not allowed" }, 403);
      return json({ ok: true, ...(await watch()) });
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
