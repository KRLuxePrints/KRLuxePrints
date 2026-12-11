/* Demo mode for admin.html (open admin.html?demo). A stand-in for the Supabase client that keeps
   fictional example data in memory, so the studio dashboard can be tried without any setup.
   Nothing is saved or sent: reloading the page starts over. Every business and person here is made up. */
(() => {
  const now = Date.now(), DAY = 864e5;
  const d = (n) => new Date(now + n * DAY).toISOString().slice(0, 10);       // date n days from today
  const t = (h) => new Date(now + h * 36e5).toISOString();                    // timestamp n hours from now
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
  let seq = 1000;
  const C = { nw: "c-northwind", hp: "c-harbor", lu: "c-lumen", at: "c-atlas", ff: "c-fern" };

  const DB = {
    clients: [
      { id: C.nw, working_on: "", name: "Northwind Botanicals", contact_name: "Sam", email: "sam@northwind.example", project: "Shopify store with control center", platform: "Shopify", site: "northwindbotanicals.com", phase: "live", started: d(-80), launch: d(-41), preview_url: "", plan_name: "Care Plus", plan_price: 650, plan_hours: 6, plan_since: d(-41), cycle_start: d(-8), renews: d(22), cancel_at: null, stripe_customer_id: "cus_demo1", created_at: t(-80 * 24) },
      { id: C.hp, name: "Harbor & Pine Coffee", contact_name: "Maya", email: "maya@harborpine.example", project: "Online store", platform: "Shopify", site: "", phase: "final", started: d(-9), launch: d(6), launch_planned: d(3), preview_url: "https://preview.example/harbor", plan_name: null, plan_price: null, plan_hours: null, created_at: t(-9 * 24) },
      { id: C.lu, name: "Lumen Skin Studio", contact_name: "Priya", email: "priya@lumenskin.example", project: "Custom build with subscriptions", platform: "Custom built", site: "", phase: "build", started: d(-2), launch: d(30), launch_planned: d(34), preview_url: "", plan_name: null, created_at: t(-2 * 24) },
      { id: C.at, name: "Atlas Supply Co.", contact_name: "Derek", email: "derek@atlassupply.example", project: "Custom wholesale store", platform: "Custom built", site: "atlassupply.example", phase: "live", started: d(-140), launch: d(-95), plan_name: "Care", plan_price: 350, plan_hours: 3, plan_since: d(-95), cycle_start: d(-20), renews: d(10), created_at: t(-140 * 24) },
      { id: C.ff, name: "Fern & Fable Kids", contact_name: "Jo", email: "jo@fernfable.example", project: "Launch site", platform: "Shopify", site: "fernandfable.example", phase: "live", started: d(-60), launch: d(-44), plan_name: null, created_at: t(-60 * 24) },
    ],
    profiles: [
      { id: "staff-1", role: "staff", full_name: "You", client_id: null, created_at: t(-200 * 24), email: "you@krwebwork.example", last_sign_in_at: t(0) },
      { id: "staff-2", role: "staff", full_name: "Jordan Lee", client_id: null, created_at: t(-90 * 24), email: "jordan@krwebwork.example", last_sign_in_at: t(-5) },
    ],
    stages: [], tasks: [], waiting: [], approvals: [], updates: [], messages: [], requests: [], worklog: [], invoices: [], services: [],
    health: [], incidents: [], reports: [], access: [], access_requests: [], backups: [], links: [], monitoring: [], onboarding: [], bookings: [], quotes: [], reviews: [], notifications: [], chats: [],
  };
  const add = (tbl, rows) => rows.forEach((r) => DB[tbl].push({ id: ++seq, ...r }));

  // Access requests: one waiting on Harbor & Pine, one Atlas says they've given
  add("access_requests", [
    { client_id: C.hp, account: "Shopify store", level: "Collaborator", url: "https://admin.shopify.com/settings/users", invite_email: "", why: "To build your theme inside your own store.", steps: "Open Shopify, then Settings, then Users.\nAccept the collaborator request from KRWebWorks.", status: "requested", created_at: t(-26), granted_at: null },
    { client_id: C.at, account: "Google Analytics", level: "Editor", url: "https://analytics.google.com/", invite_email: "support@krwebwork.com", why: "To track wholesale sign-ups.", steps: "Admin, then Property access management.\nAdd our email as Editor.", status: "granted", created_at: t(-50), granted_at: t(-3) },
    { client_id: C.at, kind: "login", account: "Hosting account (SiteGround)", level: "Login", url: "", invite_email: "", why: "Their host can't add extra users, so we need the login to renew the SSL certificate.", steps: "", status: "granted", created_at: t(-30), granted_at: t(-2), login_saved_at: t(-2), login_viewed_at: null, login_deleted_at: null }]);

  // Build-stage clients
  // The 5-stage plan (the same text as the database's stage_template)
  const PLAN = [["Discovery", "We get to know your business and the site you are picturing: who it is for, what it needs to do, the look you like and how you want it built. We also gather every account we will need, so nothing holds up the build.", ["Kickoff call: your goals, customers and ideas", "Sites you like and the look and feel you want", "Pages and features agreed", "Accounts gathered: domain, hosting or Shopify, email, payments", "Content plan: logo, photos and text"]],
    ["Design", "We build a rough design concept showing the basic layout of your key pages. You tell us what you like and what you would change, and we refine it until it feels right.", ["Rough layout of the homepage", "Layouts for the other key pages", "Your feedback: what you like and what to change", "Design approved"]],
    ["Build", "We build the real site from the approved design, in three tiers.", ["Tier 1 · Foundation: pages, structure and theme", "Tier 2 · Features and content: products, forms, payments and connections", "Tier 3 · Polish: phone layouts, speed and finishing touches"]],
    ["Final checks", "Before anything goes live we test everything, and you get a last look.", ["Tested on phones, tablets and computers", "Forms, checkout and emails tested", "Speed and Google (SEO) checks", "Your final review and sign-off"]],
    ["Launch and hand over", "We put your site live on your domain and hand it over: how it works, your logins and what happens next.", ["Domain connected and site live", "Walkthrough of your site", "Logins and files handed over", "Your 30 free days of edits start"]]];
  const plan = (c, cur, start, doing = 0) => PLAN.map(([name, detail, steps], i) => ({ client_id: c, name, position: i, when_text: "", detail,
    status: i < cur ? "done" : i === cur ? "current" : "upcoming",
    start_date: start != null && i <= cur ? d(start + [0, 5, 12, 26, 33][i]) : null, end_date: start != null ? d(start + [4, 11, 25, 32, 36][i]) : null,
    steps: steps.map((t, j) => ({ t, s: i < cur || (i === cur && j < doing) ? "done" : i === cur && j === doing ? "doing" : "todo" })) }));
  add("stages", plan(C.hp, 2, -16, 1)); add("stages", plan(C.lu, 0, -2, 2));
  add("tasks", [
    { client_id: C.hp, grp: "Pages", title: "Homepage", status: "done", position: 0 },
    { client_id: C.hp, grp: "Pages", title: "Shop and product pages", status: "in progress", position: 1 },
    { client_id: C.hp, grp: "Store setup", title: "Shipping rates and taxes", status: "in progress", position: 2 },
    { client_id: C.hp, grp: "Store setup", title: "Subscriptions for coffee beans", status: "not started", position: 3 },
    { client_id: C.hp, grp: "Launch", title: "Connect domain", status: "waiting on you", position: 4 },
  ]);
  add("waiting", [{ client_id: C.hp, task: "Product photos for the 3 new blends", due: d(1), done: false }, { client_id: C.hp, task: "Domain login so we can connect it", due: d(3), done: false }, { client_id: C.lu, task: "Onboarding form", due: d(2), done: false }]);
  add("approvals", [{ client_id: C.hp, title: "Product page design", note: "Check the photo sizes and the wording under Add to cart.", image_path: "demo/approvals/product.jpg", status: "ready for review", date: d(-1), created_at: t(-20), url: "" },
    { client_id: C.hp, title: "Shop page on phones", note: "", image_path: "demo/approvals/shop.jpg", status: "change requested", feedback: "Can the filters sit above the products instead of in a menu?", responded_at: t(-30), date: d(-2), created_at: t(-50), url: "" },
    { client_id: C.hp, title: "Homepage design", note: "", image_path: "", status: "approved", responded_at: t(-100), date: d(-5), created_at: t(-120), url: "" }]);
  add("updates", [{ client_id: C.hp, date: d(-1), body: "Product page design is ready for you to review." }, { client_id: C.hp, date: d(-3), body: "All 24 products loaded with descriptions." }, { client_id: C.lu, date: d(-2), body: "Kickoff done. Quote signed and deposit paid." }]);

  // Chats: Northwind has an open one and a closed one; the others one open chat each
  add("chats", [{ client_id: C.nw, title: "Holiday shipping banner", status: "open", started_by: "client", created_at: t(-31), closed_at: null },
    { client_id: C.nw, title: "Wholesale price list page", status: "closed", started_by: "client", created_at: t(-24 * 20), closed_at: t(-24 * 18) },
    { client_id: C.hp, title: "Single origin on the shop page", status: "open", started_by: "client", created_at: t(-3), closed_at: null },
    { client_id: C.at, title: "Checkout on phones", status: "open", started_by: "client", created_at: t(-1), closed_at: null }]);
  add("messages", [
    { client_id: C.nw, sender: null, sender_name: "Sam", from_role: "client", body: "Can you add a page with our wholesale prices? Login only would be great.", read_at: t(-24 * 20), created_at: t(-24 * 20) },
    { client_id: C.nw, sender: "staff-2", sender_name: "Jordan Lee", from_role: "staff", body: "It's live: wholesale customers see it once they log in. We've closed this chat. Need anything else? Start a new chat any time.", read_at: null, created_at: t(-24 * 18) }]);
  DB.messages.forEach((m) => { m.chat_id = DB.chats[1].id; });
  // Messages
  add("messages", [
    { client_id: C.nw, sender: null, sender_name: "Sam", from_role: "client", body: "Could we add a holiday shipping cut-off banner before the 15th?", read_at: t(-30), created_at: t(-31) },
    { client_id: C.nw, sender: "staff-2", sender_name: "Jordan Lee", from_role: "staff", body: "Yes! We'll have it up tomorrow. It'll take about half an hour of your edit hours.", read_at: null, created_at: t(-29) },
    { client_id: C.hp, sender: null, sender_name: "Maya", from_role: "client", body: "Love the homepage. Is there a way to show which beans are single origin on the shop page?", read_at: null, created_at: t(-3) },
    { client_id: C.at, sender: null, sender_name: "Derek", from_role: "client", body: "Customers are saying checkout won't load on phones. Can you look ASAP?", read_at: null, created_at: t(-1) },
  ]);
  DB.messages.forEach((m) => { if (!m.chat_id) m.chat_id = DB.chats.find((c) => c.client_id === m.client_id && c.status === "open").id; });
  DB.messages.forEach((m) => { m.kind = "chat"; });
  // Updates: automatic notes, kept out of the chats
  add("messages", [
    { kind: "update", chat_id: null, client_id: C.nw, sender: "staff-2", sender_name: "Jordan Lee", from_role: "staff", body: 'Done: "Discount code not applying to gift sets"\nFixed: the gift sets were in a collection the discount rules skipped.\nThat took 30 min.', read_at: t(-70), created_at: t(-71) },
    { kind: "update", chat_id: null, client_id: C.nw, sender: null, sender_name: "KRWebWorks", from_role: "staff", body: "Outage report: your website was down for 12 minutes. It's back up and working.", read_at: t(-40), created_at: t(-44) },
    { kind: "update", chat_id: null, client_id: C.nw, sender: null, sender_name: "Sam", from_role: "client", body: "Approved: Holiday banner design", read_at: t(-20), created_at: t(-22) },
  ]);
  // Requests
  add("requests", [
    { client_id: C.nw, created_by: null, type: "edit", title: "Add a holiday shipping cut-off banner", detail: "Top of every page, until Dec 15.", urgency: "", status: "in progress", hours: null, file_path: null, created_at: t(-31) },
    { client_id: C.nw, created_by: null, type: "glitch", title: "Discount code not applying to gift sets", detail: "", urgency: "broken", status: "done", hours: 0.5, file_path: null, created_at: t(-72) },
    { client_id: C.at, created_by: null, type: "glitch", title: "Checkout button does nothing on iPhone", detail: "Several customers reported it this morning. Desktop works.", urgency: "orders", status: "new", hours: null, file_path: "demo/screenshot.jpg", created_at: t(-1) },
    { client_id: C.ff, created_by: null, type: "edit", title: "Swap the homepage photo for winter", detail: "New photo attached in messages.", urgency: "", status: "new", hours: null, file_path: null, created_at: t(-50) },
  ]);
  add("worklog", [
    { client_id: C.nw, date: d(-1), title: "Packing screen: customer notes in large text", kind: "edit", hours: 0.5, counted: true },
    { client_id: C.nw, date: d(-3), title: "Fixed discount codes not applying to gift sets", kind: "fix", hours: 0.5, counted: false },
    { client_id: C.nw, date: d(-5), title: "Theme and app updates installed and tested", kind: "care", hours: 1, counted: false },
    { client_id: C.at, date: d(-12), title: "New wholesale price list page", kind: "edit", hours: 2, counted: true },
  ]);
  add("invoices", [
    { client_id: C.nw, number: "INV-1027", label: "Extra work: wholesale price list page", amount: 150, status: "due", due: d(6), date: d(-1), stripe_invoice_id: null },
    { client_id: C.nw, number: "INV-1019", label: "Care Plus, November", amount: 650, status: "paid", due: null, date: d(-31) },
    { client_id: C.hp, number: "INV-1025", label: "Deposit (50%), Online store", amount: 5000, status: "paid", due: null, date: d(-9) },
    { client_id: C.lu, number: "INV-1028", label: "Deposit (50%), Custom build", amount: 8500, status: "paid", due: null, date: d(-2) },
    { client_id: C.ff, number: "INV-1022", label: "Balance (50%), Launch site", amount: 2250, status: "due", due: d(-4), date: d(-18) },
  ]);
  add("services", [{ client_id: C.nw, name: "Shopify Basic", provider: "Shopify", price: 39, cycle: "month", note: "" }]);
  DB.health.push(
    { client_id: C.nw, uptime: 99.97, speed_mobile: 84, speed_desktop: 97, last_backup: t(-6), checked_at: t(-6), speed_checked_at: t(-6), speed_tips: [
      { title: "Properly size images", ms: 1350, note: "Potential savings of 412 KiB" },
      { title: "Reduce unused JavaScript", ms: 900, note: "Potential savings of 188 KiB" },
      { title: "Serve images in next-gen formats", ms: 600, note: "Potential savings of 240 KiB" },
      { title: "Eliminate render-blocking resources", ms: 310, note: "" }] },
    { client_id: C.at, uptime: 99.21, speed_mobile: 61, speed_desktop: 88, last_backup: t(-50), checked_at: t(-6) },
    { client_id: C.ff, uptime: 100, speed_mobile: 92, speed_desktop: 99, last_backup: null, checked_at: t(-6) });
  add("incidents", [{ client_id: C.at, date: d(-2), started_at: d(-2) + "T14:05:00Z", body: "Site was unreachable. We were alerted automatically.", cause: "Connection Timeout", fix: "", minutes: 42, reported_at: null }]);
  DB.monitoring.push(
    { client_id: C.nw, uptimerobot_id: 7781, backup_token: uid(), synced_at: t(-6), last_error: "" },
    { client_id: C.at, uptimerobot_id: 7782, backup_token: uid(), synced_at: t(-6), last_error: "" },
    { client_id: C.ff, uptimerobot_id: null, backup_token: uid(), synced_at: t(-6), last_error: "no UptimeRobot monitor matches fernandfable.example" });

  add("bookings", [
    { client_id: C.nw, priority: true, topic: "Growing the site: new pages or features", asap: true, name: "Sam", email: "sam@northwind.example", phone: "(555) 010-2231", meet: "Zoom", slot: null, slot_text: "", timezone: "America/New_York", site: "", package: "", launch: "", about: "Want to add a wholesale page before spring.", status: "new", notes: "", created_at: t(-1) },
    { name: "Chris Alvarez", email: "chris@example.com", phone: "", meet: "Zoom", slot: t(26), slot_text: "Tomorrow, 2:00 PM", timezone: "America/New_York", site: "", package: "Online store", launch: "In 1–2 months", about: "Selling handmade candles, about 40 products.", status: "new", notes: "", created_at: t(-4) },
    { name: "Dana Whitfield", email: "dana@example.com", phone: "", meet: "Phone", slot: null, slot_text: "", timezone: "", site: "oldsite.example", package: "Custom build", launch: "Not sure yet", about: "Wholesale supplements, need a portal.", status: "confirmed", notes: "Booked for Friday", created_at: t(-40) },
  ]);
  DB.site_events = DB.site_events || [];
  add("site_events", [{ case_no: "NO0003", client_id: C.nw, source: "site", kind: "checkout_failed", message: "Stripe: Your card was declined because the payment intent is missing a return_url (payment_intent_unexpected_state)", page: "https://northwindbotanicals.com/checkout", count: 4, first_at: t(-2), last_at: t(-0.5), resolved_at: null, fp: "demo" }]);
  // A report the agent checked and found nothing wrong with: it goes in "Checked, nothing wrong", not Problems reported.
  add("site_events", [{ case_no: "NO0004", client_id: C.nw, source: "site", kind: "js_error", message: "Script error: Cannot read properties of null (reading 'postMessage')", page: "https://northwindbotanicals.com/", count: 3, first_at: t(-3), last_at: t(-2), resolved_at: null, fp: "demo2" }]);
  add("notifications", [
    { kind: "outage", case_no: "NO0004", title: "Page error on Northwind Botanicals", body: "Case NO0004\nPage error (3 times in the last hour):\nScript error: Cannot read properties of null (reading 'postMessage')", client_id: C.nw, tab: "overview", urgent: false, read_at: t(-1), created_at: t(-2), agent_at: t(-2), agent_status: "no_problem", agent_done_at: t(-1.5), agent_summary: "- **Site:** Northwind Botanicals\n- **Problem:** Page error on the home page\n- **Cause:** A visitor's browser extension (a password manager) threw it, not the site's code. Very sure: the page works and the error isn't in our scripts.\n- **What I did:** nothing needed" },
    { kind: "outage", title: "✓ Fixed by the agent: Page error on Harbor & Pine Coffee", body: "Status now: fixed. Cause: a typo in the menu script after yesterday's update. What I did: corrected one line (Auto-fix commit), checked the menu works on phone and desktop.", client_id: C.hp, tab: "overview", urgent: false, read_at: t(-5), created_at: t(-5) },
    { kind: "outage", title: "Page error on Harbor & Pine Coffee", body: "Page error (3 times in the last hour):\nmenu.js: Cannot read properties of undefined (reading 'open')\nPage: https://harborandpine.example/", client_id: C.hp, tab: "overview", urgent: false, read_at: t(-5), created_at: t(-6), agent_at: t(-6), agent_status: "fixed", agent_code: true, agent_done_at: t(-5), agent_url: "https://claude.ai/code", agent_summary: "Status now: fixed.\nCause: a typo in the menu script after yesterday's update (sure).\nWhat I did: corrected one line and pushed it live (commit Auto-fix: menu toggle). Checked the menu on phone and desktop.\nWhat you need to do: nothing." },
    { kind: "outage", title: "Checkout failed on Northwind Botanicals", body: "Checkout failed (4 times in the last hour):\nStripe: Your card was declined because the payment intent is missing a return_url (payment_intent_unexpected_state)\nPage: https://northwindbotanicals.com/checkout\nReported by the site while someone was using it.", client_id: C.nw, tab: "overview", urgent: true, read_at: null, created_at: t(-0.5) },
    { kind: "booking", title: "Priority appointment: Northwind Botanicals", body: "Growing the site: new pages or features · as soon as possible", client_id: C.nw, tab: "bookings", urgent: true, read_at: null, created_at: t(-1) },
    { kind: "request", title: "Glitch from Atlas Supply Co.", body: "Search results show out-of-stock items", client_id: C.at, tab: "requests", urgent: false, read_at: null, created_at: t(-3) },
    { kind: "booking", title: "Appointment request: Chris Alvarez", body: "Tomorrow, 2:00 PM · Online store", client_id: null, tab: "bookings", urgent: false, read_at: null, created_at: t(-4) },
    { kind: "invoice", title: "Invoice paid: Harbor & Pine Coffee", body: "$2,500.00 · Build, second half", client_id: C.hp, tab: "billing", urgent: false, read_at: t(-20), created_at: t(-22) },
    { kind: "review", title: "New review from Sam", body: "They built exactly what we needed…", client_id: null, tab: "reviews", urgent: false, read_at: t(-25), created_at: t(-26) },
    { kind: "outage", title: "Outage: Atlas Supply Co. site went down", body: "Server error (500)", client_id: C.at, tab: "site", urgent: true, read_at: t(-40), created_at: t(-48) }]);
  add("quotes", [{ token: "demo", business: "Golden Hour Candles", contact_name: "Chris Alvarez", email: "chris@example.com", title: "Online store", intro: "", items: [{ label: "Online store package", detail: "Custom storefront, 40 products", amount: 10000 }], total: 10000, deposit_pct: 50, timeline: "About 2 weeks", valid_until: d(12), status: "paid", accepted_at: t(-20), accepted_name: "Chris Alvarez", paid_at: t(-18), deposit_paid: 5000, client_id: null, created_at: t(-30) }]);
  add("reviews", [{ name: "Sam", role: "Founder, Northwind Botanicals", project: "Shopify store", body: "They built exactly what we needed and the dashboard means I never have to chase anyone for updates.", rating: 5, email: "", approved: false, created_at: t(-26) }]);

  // ---------- a tiny query builder with the parts of the Supabase API that admin.html uses ----------
  const clone = (x) => JSON.parse(JSON.stringify(x));
  function from(table) {
    if (!DB[table]) DB[table] = [];
    let op = "select", payload = null, opts = {}, filters = [], order = null, lim = null, single = 0, ret = false, countOpt = null;
    const b = {
      select(_c, o) { if (op === "select") countOpt = o || null; else ret = true; return b; },
      eq(k, v) { filters.push((r) => String(r[k]) === String(v)); return b; },
      neq(k, v) { filters.push((r) => String(r[k]) !== String(v)); return b; },
      is(k, v) { filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return b; },
      in(k, vs) { filters.push((r) => vs.map(String).includes(String(r[k]))); return b; },
      not(k, _o, v) { filters.push((r) => (v === null ? r[k] != null : r[k] !== v)); return b; },
      gte(k, v) { filters.push((r) => r[k] >= v); return b; },
      lte(k, v) { filters.push((r) => r[k] <= v); return b; },
      order(k, o) { order = [k, !o || o.ascending !== false]; return b; },
      limit(n) { lim = n; return b; },
      single() { single = 1; return b; },
      maybeSingle() { single = 2; return b; },
      insert(p) { op = "insert"; payload = p; return b; },
      update(p) { op = "update"; payload = p; return b; },
      upsert(p, o) { op = "upsert"; payload = p; opts = o || {}; return b; },
      delete() { op = "delete"; return b; },
      then(res, rej) { return Promise.resolve().then(run).then(res, rej); },
    };
    const match = (r) => filters.every((f) => f(r));
    const fill = (r) => {
      const row = { ...r };
      if (table === "monitoring") return { backup_token: uid(), uptimerobot_id: null, synced_at: null, last_error: "", ...row };
      if (["clients", "profiles"].includes(table)) row.id = row.id || uid();
      else if (!["health", "onboarding"].includes(table)) row.id = row.id || ++seq;
      row.created_at = row.created_at || new Date().toISOString();
      if (table === "quotes") { row.token = row.token || uid().replace(/-/g, ""); row.items = row.items || []; row.total = (row.items || []).reduce((a, i) => a + (+i.amount || 0), 0); row.status = row.status || "draft"; row.deposit_pct = row.deposit_pct ?? 50; ["business", "contact_name", "email", "intro", "timeline"].forEach((k) => { row[k] = row[k] ?? ""; }); row.title = row.title || "Website project"; }
      if (table === "messages") { row.read_at = row.read_at ?? null; // like the database trigger: every message lands in the open chat, or starts one
        row.kind = row.kind || (/^(Done: |Approved: |Changes requested on |I've given you access: |I've sent the login for |I deleted the stored login for )/.test(row.body) ? "update" : "chat");
        if (row.kind === "update") { row.chat_id = null; return row; }
        const ch = row.chat_id && DB.chats.find((c) => c.id === row.chat_id && c.status === "open") || DB.chats.find((c) => c.client_id === row.client_id && c.status === "open");
        if (ch) row.chat_id = ch.id; else { const c = { id: ++seq, client_id: row.client_id, title: String(row.body).replace(/\s+/g, " ").slice(0, 60), status: "open", started_by: row.from_role, created_at: new Date().toISOString(), closed_at: null }; DB.chats.push(c); row.chat_id = c.id; } }
      return row;
    };
    function out(rows) {
      if (single === 1) return rows.length ? { data: clone(rows[0]), error: null } : { data: null, error: { message: "Not found" } };
      if (single === 2) return { data: rows.length ? clone(rows[0]) : null, error: null };
      return { data: clone(rows), error: null };
    }
    function run() {
      const T = DB[table];
      if (op === "select") {
        let rows = T.filter(match);
        if (order) rows = [...rows].sort((a, c) => ((a[order[0]] ?? "") > (c[order[0]] ?? "") ? 1 : (a[order[0]] ?? "") < (c[order[0]] ?? "") ? -1 : 0) * (order[1] ? 1 : -1));
        if (lim) rows = rows.slice(0, lim);
        if (countOpt && countOpt.head) return { data: null, count: rows.length, error: null };
        return out(rows);
      }
      if (op === "insert") { const rows = (Array.isArray(payload) ? payload : [payload]).map(fill); T.push(...rows); return ret ? out(rows) : { data: null, error: null }; }
      if (op === "update") {
        const rows = T.filter(match); rows.forEach((r) => Object.assign(r, payload));
        if (table === "quotes") rows.forEach((r) => { r.total = (r.items || []).reduce((a, i) => a + (+i.amount || 0), 0); });
        return ret ? out(rows) : { data: null, error: null };
      }
      if (op === "upsert") {
        const key = opts.onConflict || "id", rows = [];
        (Array.isArray(payload) ? payload : [payload]).forEach((p) => { const ex = T.find((r) => String(r[key]) === String(p[key])); if (ex) { Object.assign(ex, p); rows.push(ex); } else { const n = fill(p); T.push(n); rows.push(n); } });
        return ret ? out(rows) : { data: null, error: null };
      }
      if (op === "delete") { DB[table] = T.filter((r) => !match(r)); return { data: null, error: null }; }
    }
    return b;
  }

  // ---------- server functions, imitated ----------
  async function invoke(name, { body } = {}) {
    await new Promise((r) => setTimeout(r, 350));
    const ok = (data) => ({ data, error: null });
    if (name === "notify") return ok({ ok: true });
    if (name === "vault") { // the real one decrypts on the server; this is made-up example data
      const r = DB.access_requests.find((x) => String(x.id) === String(body.request_id));
      if (body.action === "reveal") { r.login_viewed_at = new Date().toISOString(); return ok({ ok: true, login: "owner@example.com", password: "example-only-not-real", extra: "Two-step code: text Jo and she'll send it." }); }
      if (body.action === "forget") { r.login_deleted_at = new Date().toISOString(); return ok({ ok: true }); }
    }
    if (name === "site-health") {
      if (body.action === "agent") { const n = DB.notifications.find((x) => x.id === body.note_id); if (n) { n.agent_at = new Date().toISOString(); n.agent_url = "https://claude.ai/code"; } const cl = n && DB.clients.find((c) => c.id === n.client_id); return ok({ ok: true, at: n && n.agent_at, url: "https://claude.ai/code", agent: cl ? cl.name + " agent" : "main studio agent" }); }
      const ids = body.client_id ? [body.client_id] : DB.clients.filter((c) => c.phase === "live").map((c) => c.id);
      ids.forEach((id) => { const h = DB.health.find((x) => x.client_id === id); if (h) h.checked_at = new Date().toISOString(); const m = DB.monitoring.find((x) => x.client_id === id); if (m) m.synced_at = new Date().toISOString(); });
      return ok({ ok: true, report: Object.fromEntries(ids.map((id) => { const c = DB.clients.find((x) => x.id === id), m = DB.monitoring.find((x) => x.client_id === id); return [c.name, (m && m.last_error) || "ok"]; })) });
    }
    if (name === "ai" && body.action === "page_ask") { // the real one asks Claude with this page and the case records
      const c = (String(body.question).match(/\b[A-Z]{2,5}\d{4}\b/i) || [])[0];
      const e = c && DB.site_events.find((x) => (x.case_no || "").toUpperCase() === c.toUpperCase());
      return ok({ answer: e ? `**${e.case_no}** (demo answer, made-up data)\n\n1. **What went wrong:** ${e.message}, on ${e.page || "the site"}. First seen ${new Date(e.first_at).toLocaleString("en-US", { timeZone: "America/New_York" })}, ${e.count} times since.\n2. **Alert:** the team was emailed right away and the site's auto-fix agent was started.\n3. **Status:** ${e.resolved_at ? "closed " + new Date(e.resolved_at).toLocaleString("en-US", { timeZone: "America/New_York" }) : "still open: no fix has been reported yet"}.\n\nWith the database connected, this answer comes from Claude and covers the agent's own report: the cause it found and exactly what it changed.`
        : `This is the demo, so answers are made up. With the database connected, Claude reads this page${c ? ` and looks up case ${c}` : ""} and answers from the real records.` });
    }
    if (name !== "admin") return ok({ ok: true });
    switch (body.action) {
      case "create_client": {
        const c = { id: uid(), name: body.name, contact_name: body.contact_name || "", email: body.email, project: body.project || "", platform: body.platform || "Shopify", site: "", phase: "pre", started: d(0), launch: null, preview_url: "", plan_name: null, created_at: new Date().toISOString() };
        DB.clients.push(c);
        add("stages", plan(c.id, 0, 0));
        if (body.quote_id) { const q = DB.quotes.find((x) => String(x.id) === String(body.quote_id)); if (q) { q.client_id = c.id; if (q.status === "paid") add("invoices", [{ client_id: c.id, number: "", label: `Deposit (${q.deposit_pct}%), ${q.title}`, amount: q.deposit_paid, status: "paid", due: null, date: d(0) }]); } }
        return ok({ id: c.id });
      }
      case "invite": return ok({ ok: true });
      case "create_invoice": {
        const amount = (body.items || []).reduce((a, i) => a + (+i.amount || 0), 0);
        add("invoices", [{ client_id: body.client_id, number: "INV-" + (1030 + DB.invoices.length), label: (body.items || []).map((i) => i.description).join(", "), amount, status: "due", due: d(+body.days_until_due || 7), date: d(0) }]);
        const invId = DB.invoices[DB.invoices.length - 1].id; DB.worklog.forEach((w) => { if ((body.worklog_ids || []).includes(w.id)) w.invoice_id = invId; });
        return ok({ ok: true });
      }
      case "cancel_plan": { const c = DB.clients.find((x) => x.id === body.client_id); if (body.when === "now") Object.assign(c, { plan_name: null, plan_price: null, plan_hours: null, renews: null, cancel_at: null }); else c.cancel_at = c.renews; return ok({ ok: true, ends: c.renews }); }
      case "complete_order": { const c = DB.clients.find((x) => x.id === body.client_id), t0 = d(0); Object.assign(c, { phase: "live", delivered_on: t0, free_until: d(30), working_on: "" }); DB.stages.forEach((s) => { if (s.client_id === c.id) s.status = "done"; }); return ok({ ok: true, free_until: d(30) }); }
      case "send_quote": { const q = DB.quotes.find((x) => String(x.id) === String(body.quote_id)); if (q && q.status === "draft") q.status = "sent"; return ok({ ok: true }); }
      case "list_staff": return ok({ staff: clone(DB.profiles.filter((p) => p.role === "staff")) });
      case "invite_staff": {
        if (DB.profiles.some((p) => p.email === body.email)) return ok({ error: "That email already has a login." });
        DB.profiles.push({ id: uid(), role: "staff", full_name: body.name || "", client_id: null, email: body.email, created_at: new Date().toISOString(), last_sign_in_at: null });
        return ok({ ok: true });
      }
      case "remove_staff": {
        if (body.user_id === "staff-1") return ok({ error: "You can't remove yourself." });
        DB.profiles = DB.profiles.filter((p) => p.id !== body.user_id); return ok({ ok: true });
      }
    }
    return ok({ error: "Not available in the demo" });
  }

  const chan = { on() { return chan; }, subscribe() { return chan; } };
  window.DEMO_SUPABASE = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: "staff-1", email: "you@krwebwork.example" } } } }),
      signOut: () => { location.href = "index.html"; return new Promise(() => {}); },
      signInWithOtp: async () => ({ error: null }),
    },
    from: (tbl) => {
      // The staff profile list comes without emails from the real table; keep the demo the same.
      return from(tbl);
    },
    functions: { invoke },
    rpc: async (fn, a) => {
      if (fn === "use_stage_plan") { const old = DB.stages.filter((x) => x.client_id === a.client), cur = Math.max(0, old.findIndex((x) => x.status === "current"));
        DB.stages = DB.stages.filter((x) => x.client_id !== a.client); add("stages", plan(a.client, cur, 0)); return { data: null, error: null }; }
      if (fn === "close_chat") { const c = DB.chats.find((x) => x.id === +a.chat); if (!c || c.status === "closed") return { data: null, error: null };
        const m = { id: ++seq, client_id: c.client_id, chat_id: c.id, sender: "staff-1", sender_name: "You", from_role: "staff", body: (a.note || "").trim() || "We've closed this chat. Need anything else? Start a new chat any time.", read_at: null, created_at: new Date().toISOString() };
        DB.messages.push(m); Object.assign(c, { status: "closed", closed_at: new Date().toISOString() }); return { data: m.id, error: null }; }
      return { data: null, error: null };
    },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "img/dash-requests-d.jpg" }, error: null }), upload: async (path) => ({ data: { path }, error: null }) }) },
    channel: () => chan,
  };
})();
