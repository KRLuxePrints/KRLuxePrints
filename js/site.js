/* Shared code for the public website pages: analytics with a cookie banner, the appointment form and
   its time picker, and client reviews. Settings come from js/config.js. */
(() => {
  const P = window.PORTAL || {};
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const live = !!(P.supabaseUrl && P.supabaseAnonKey);
  window.siteLive = live;

  /* ---------- server functions ---------- */
  window.siteApi = async (fn, body) => {
    const r = await fetch(`${P.supabaseUrl.replace(/\/$/, "")}/functions/v1/${fn}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: P.supabaseAnonKey, Authorization: `Bearer ${P.supabaseAnonKey}` },
      body: JSON.stringify(body),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) throw new Error(d.error || "Something went wrong. Please try again.");
    return d;
  };

  /* ---------- analytics, only after consent ---------- */
  const FB = { generate_lead: "Lead", begin_checkout: "InitiateCheckout", purchase: "Purchase" };
  window.track = (name, params = {}) => {
    try {
      if (window.gtag) window.gtag("event", name, params);
      if (window.fbq) FB[name] ? window.fbq("track", FB[name], params) : window.fbq("trackCustom", name, params);
    } catch (e) { /* never let tracking break the page */ }
  };
  function loadAnalytics() {
    if (P.ga4Id && !window.gtag) {
      const s = document.createElement("script"); s.async = true; s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(P.ga4Id); document.head.append(s);
      window.dataLayer = window.dataLayer || []; window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag("js", new Date()); window.gtag("config", P.ga4Id);
    }
    if (P.metaPixelId && !window.fbq) {
      const f = window.fbq = function () { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); };
      f.push = f; f.loaded = true; f.version = "2.0"; f.queue = [];
      const s = document.createElement("script"); s.async = true; s.src = "https://connect.facebook.net/en_US/fbevents.js"; document.head.append(s);
      window.fbq("init", P.metaPixelId); window.fbq("track", "PageView");
    }
  }
  const KEY = "analytics-consent";
  function banner() {
    if ($("consent")) return;
    const d = document.createElement("div");
    d.id = "consent"; d.className = "consent"; d.setAttribute("role", "region"); d.setAttribute("aria-label", "Cookie choice");
    d.innerHTML = `<p>We use analytics cookies to see how visitors find and use this site. <a href="privacy.html">Privacy policy</a></p><div><button type="button" class="btn" data-c="no">Decline</button><button type="button" class="btn go" data-c="yes">Accept</button></div>`;
    d.addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (!b) return; localStorage.setItem(KEY, b.dataset.c); d.remove(); if (b.dataset.c === "yes") loadAnalytics(); });
    document.body.append(d);
  }
  const hasAnalytics = !!(P.ga4Id || P.metaPixelId);
  if (hasAnalytics) { const c = localStorage.getItem(KEY); if (c === "yes") loadAnalytics(); else if (!c) banner(); }
  document.querySelectorAll("[data-cookies]").forEach((a) => {
    if (!hasAnalytics) { a.closest("li, span")?.remove(); return; }
    a.addEventListener("click", (e) => { e.preventDefault(); localStorage.removeItem(KEY); banner(); });
  });

  /* ---------- time picker ---------- */
  const B = Object.assign({ timezone: "America/New_York", days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", minutes: 30, noticeHours: 24, weeksAhead: 3 }, P.booking || {});
  const myTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  // How far a time zone is ahead of UTC at a given moment, in ms.
  function offset(ms, tz) {
    const o = {};
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(ms)).forEach((p) => { o[p.type] = p.value; });
    return Date.UTC(+o.year, o.month - 1, +o.day, +o.hour % 24, +o.minute, +o.second) - ms;
  }
  // The moment a wall-clock time happens in a time zone.
  function at(y, m, d, h, mi, tz) { const g = Date.UTC(y, m - 1, d, h, mi); let t = g - offset(g, tz); t = g - offset(t, tz); return t; }
  function slots() {
    const now = Date.now(), earliest = now + B.noticeHours * 36e5, out = [];
    const today = {}; new Intl.DateTimeFormat("en-US", { timeZone: B.timezone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date(now)).forEach((p) => { today[p.type] = +p.value; });
    const [sh, sm] = B.start.split(":").map(Number), [eh, em] = B.end.split(":").map(Number);
    for (let i = 0; i < B.weeksAhead * 7 + 1; i++) {
      const cal = new Date(Date.UTC(today.year, today.month - 1, today.day + i));
      if (!B.days.includes(cal.getUTCDay())) continue;
      const y = cal.getUTCFullYear(), m = cal.getUTCMonth() + 1, d = cal.getUTCDate();
      for (let min = sh * 60 + sm; min + B.minutes <= eh * 60 + em; min += B.minutes) {
        const t = at(y, m, d, Math.floor(min / 60), min % 60, B.timezone);
        if (t >= earliest) out.push(t);
      }
    }
    return out;
  }
  const dayKey = (t) => new Date(t).toLocaleDateString("en-CA");
  const dayLabel = (t) => new Date(t).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const timeLabel = (t) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const tzName = () => { try { return new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName").value; } catch (e) { return ""; } };
  let picked = null;
  function drawPicker() {
    const all = slots(), byDay = new Map();
    all.forEach((t) => { const k = dayKey(t); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(t); });
    const keys = [...byDay.keys()];
    let cur = keys[0];
    $("tzl").textContent = `Times shown in your time zone (${tzName() || myTz}).`;
    const drawDays = () => {
      $("days").innerHTML = keys.map((k) => `<button type="button" data-day="${k}" aria-pressed="${k === cur}">${esc(dayLabel(byDay.get(k)[0]))}</button>`).join("");
      $("times").innerHTML = (byDay.get(cur) || []).map((t) => `<button type="button" data-t="${t}" aria-pressed="${picked === t}">${timeLabel(t)}</button>`).join("");
      $("picked").innerHTML = picked ? `Requested: <b>${esc(dayLabel(picked))} at ${timeLabel(picked)}</b> your time. <button type="button" class="linkbtn" id="unpick">Clear</button>` : "No time picked yet. That's fine: we'll suggest one.";
      const u = $("unpick"); if (u) u.onclick = () => { picked = null; drawDays(); };
    };
    $("days").onclick = (e) => { const b = e.target.closest("[data-day]"); if (b) { cur = b.dataset.day; drawDays(); } };
    $("times").onclick = (e) => { const b = e.target.closest("[data-t]"); if (b) { picked = +b.dataset.t; drawDays(); } };
    drawDays();
  }
  if ($("days")) drawPicker();

  // Book straight into the studio's calendar (Cal.com or Calendly), when one is set.
  if ($("cal-open") && /^https:\/\//.test(P.bookingUrl || "")) {
    $("cal-open").hidden = false;
    $("cal-open").onclick = () => {
      const u = new URL(P.bookingUrl);
      const n = $("q-name")?.value.trim(), m = $("q-email")?.value.trim();
      if (n) u.searchParams.set("name", n); if (m) u.searchParams.set("email", m);
      let d = $("cal-dlg");
      if (!d) { d = document.createElement("dialog"); d.id = "cal-dlg"; d.className = "lb"; document.body.append(d); d.addEventListener("click", (e) => { if (e.target === d) d.close(); }); }
      d.innerHTML = `<div class="lb-top"><b>Book a time</b><button type="button" aria-label="Close" onclick="this.closest('dialog').close()">&times;</button></div><iframe src="${esc(u.href)}" title="Booking calendar" style="width:100%;height:min(720px,80vh);border:0;display:block"></iframe>`;
      d.showModal(); window.track("calendar_open");
    };
  }

  /* ---------- appointment form ---------- */
  const qf = $("qf");
  if (qf) qf.addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("msg"), v = (id) => ($(id)?.value || "").trim();
    const name = v("q-name"), email = v("q-email");
    msg.className = "";
    if (!name) { msg.textContent = "Please add your name."; return; }
    if (!/^\S+@\S+\.\S+$/.test(email)) { msg.textContent = "Please add an email address we can reply to."; return; }
    const business = v("q-business");
    if ($("q-business") && !business) { msg.textContent = "Please add your business name, or N/A if you don't have one yet."; $("q-business").focus(); return; }
    const slotText = picked ? `${dayLabel(picked)} at ${timeLabel(picked)} (${tzName() || myTz})` : "";
    const data = { name, email, phone: v("q-phone"), meet: v("q-meet"), site: v("q-site"), package: v("q-plan"), launch: v("q-when"), about: v("q-about"),
      slot: picked ? new Date(picked).toISOString() : "", slot_text: slotText, timezone: myTz, company: v("q-company"),
      business, estimate: window.KR_EST_USED && window.KR_EST && window.KR_EST.items ? { total: window.KR_EST.total, plat: window.KR_EST.plat, items: window.KR_EST.items } : null };
    if (live) {
      const btn = qf.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
      try {
        await window.siteApi("site-forms", { action: "booking", ...data });
        msg.className = "ok";
        msg.textContent = `Thanks, ${name.split(" ")[0]}! ${slotText ? `You asked for ${slotText}. ` : ""}We'll confirm your appointment by email within one business day.`;
        qf.reset(); picked = null; if ($("days")) drawPicker();
        window.track("generate_lead", { method: "appointment_form" });
      } catch (err) { msg.textContent = err.message; }
      btn.disabled = false; btn.textContent = "Request appointment";
      return;
    }
    if (P.studioEmail) {
      const body = `Name: ${name}\nEmail: ${email}\nMeet by: ${data.meet}\nRequested time: ${slotText || "none picked"}\nPhone: ${data.phone}\nWebsite: ${data.site}\nPackage: ${data.package}\nLaunch: ${data.launch}\n\n${data.about}`;
      location.href = "mailto:" + P.studioEmail + "?subject=" + encodeURIComponent("Appointment request: " + name) + "&body=" + encodeURIComponent(body);
      msg.textContent = "Your email app should open with the details filled in. If it doesn't, write to " + P.studioEmail + ".";
      window.track("generate_lead", { method: "email" });
      return;
    }
    msg.textContent = "Thanks! This form isn't connected yet, so nothing was sent." + (slotText ? ` (You picked ${slotText}.)` : "");
  });
  if (P.studioEmail) document.querySelectorAll("[data-email]").forEach((n) => { n.innerHTML = `<a href="mailto:${esc(P.studioEmail)}">${esc(P.studioEmail)}</a>`; });
  if ($("alt") && P.studioEmail) $("alt").textContent = "Prefer email? " + P.studioEmail;
  if ($("foot-mail") && P.studioEmail) $("foot-mail").innerHTML = `<a href="mailto:${esc(P.studioEmail)}">${esc(P.studioEmail)}</a>`;

  /* ---------- client reviews ---------- */
  const rv = $("reviews");
  if (rv) {
    const draw = (list) => {
      if (!list.length) return;
      $("rv-list").innerHTML = list.slice(0, 6).map((r) => `<figure class="rv">${r.rating ? `<div class="stars" aria-label="${r.rating} out of 5 stars">${"★".repeat(r.rating)}<span>${"★".repeat(5 - r.rating)}</span></div>` : ""}<blockquote>${esc(r.body)}</blockquote><figcaption><b>${esc(r.name)}</b>${r.role ? `<span>${esc(r.role)}</span>` : ""}</figcaption></figure>`).join("");
      rv.hidden = false;
    };
    const fixed = Array.isArray(P.reviews) ? P.reviews : [];
    if (live) {
      fetch(`${P.supabaseUrl.replace(/\/$/, "")}/rest/v1/reviews?select=name,role,project,body,rating&order=created_at.desc&limit=6`, { headers: { apikey: P.supabaseAnonKey, Authorization: `Bearer ${P.supabaseAnonKey}` } })
        .then((r) => (r.ok ? r.json() : [])).then((rows) => draw([...fixed, ...rows])).catch(() => draw(fixed));
    } else draw(fixed);
  }
})();

/* Buttons that preselect a package in the appointment form, e.g. data-plan="Redesign of my current site". */
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("[data-plan]");
  const sel = document.getElementById("q-plan");
  if (!a || !sel) return;
  const opt = [...sel.options].find((o) => o.text === a.dataset.plan);
  if (opt) sel.value = opt.value;
});

/* Phone menu: the button in the header opens and closes the link panel. */
(() => {
  const b = document.querySelector(".menu-b"), m = document.getElementById("mnav");
  if (!b || !m) return;
  const set = (open) => { b.setAttribute("aria-expanded", open); m.hidden = !open; };
  b.addEventListener("click", () => set(m.hidden));
  m.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !m.hidden) { set(false); b.focus(); } });
  matchMedia("(min-width:861px)").addEventListener("change", (e) => { if (e.matches) set(false); });
})();

/* Dashboard button: client dashboards are invite-only, so show who it's for before sending anyone to sign in. */
(() => {
  const d = document.getElementById("acct-d");
  if (!d || !d.showModal) return;
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-acct]");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    d.showModal();
  });
  d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
})();
