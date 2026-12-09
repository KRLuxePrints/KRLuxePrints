/* The client's quote page: quote.html?q=<link code>. quote.html?demo shows an example. */
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => Number(n || 0).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
  const day = (d) => d ? new Date(d.length > 10 ? d : d + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
  const TERMS = "https://claude.ai/artifact/MBj3ZtZirV5qPVAcCxwDmQ";
  const qs = new URLSearchParams(location.search), token = qs.get("q") || "";
  const demo = qs.has("demo") || !window.siteLive || !token;
  const in14 = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  const DEMO = {
    business: "Northwind Botanicals", contact_name: "Sam", title: "Shopify store with control center",
    intro: "Thanks for walking us through Northwind last week. Here's everything we agreed: a custom-designed Shopify store for your 48 products, a control center for your packing team and 3PL, and AI product images for your new spring range.",
    items: [
      { label: "Online store package", detail: "Custom storefront design, up to 50 products loaded, checkout, payments, shipping and taxes, reviews and abandoned-cart email", amount: 10000 },
      { label: "Control center", detail: "Orders, customers, stock, one-click labels and printing, 2 logins", amount: 7500 },
      { label: "Warehouses and 3PL routing", detail: "Your business location and 1 3PL", amount: 1800 },
      { label: "Product images", detail: "20 AI-generated images matched to your products", amount: 1550 },
    ],
    total: 20850, deposit_pct: 50, deposit: 10425, timeline: "About 4–5 weeks from your deposit. Dates are confirmed in your dashboard after kickoff.",
    valid_until: in14, status: "sent", created_at: new Date().toISOString(), expired: false,
  };

  function render(q) {
    document.title = `Quote for ${q.business || q.contact_name}`;
    $("q-crumb").textContent = `Quote · ${day(q.created_at)}`;
    $("q-h1").textContent = q.title;
    $("q-lede").textContent = `Prepared for ${[q.contact_name, q.business].filter(Boolean).join(", ")}.`;
    const state = q.status === "paid" ? `<div class="qstate ok"><b>Accepted and deposit paid. Thank you!</b> We'll be in touch within one business day to book your kickoff appointment, and you'll get your client dashboard login by email.</div>`
      : q.status === "declined" ? `<div class="qstate warn">This quote was declined. If you'd like an updated one, just reply to our email.</div>`
      : q.expired ? `<div class="qstate warn">This quote expired on ${day(q.valid_until)}. Reply to our email and we'll send an updated one.</div>`
      : q.status === "accepted" ? `<div class="qstate ok">Accepted by ${esc(q.accepted_name)}${q.accepted_at ? " on " + day(q.accepted_at) : ""}. The deposit isn't paid yet: you can pay it below.</div>` : "";
    const canPay = !["paid", "declined"].includes(q.status) && !q.expired && q.deposit > 0;
    $("q-root").innerHTML = `${demo ? `<span class="demo-flag">Example quote</span>` : ""}
    <article class="qcard">
      <div class="qmeta"><span>For <b>${esc(q.business || q.contact_name)}</b></span><span>Issued <b>${day(q.created_at)}</b></span>${q.valid_until ? `<span>Valid until <b>${day(q.valid_until)}</b></span>` : ""}</div>
      ${state}
      ${q.intro ? `<p style="font-size:17px;margin:0">${esc(q.intro)}</p>` : ""}
      <table class="qitems"><tbody>${(q.items || []).map((i) => `<tr><td><b>${esc(i.label)}</b>${i.detail ? `<small>${esc(i.detail)}</small>` : ""}</td><td>${money(i.amount)}</td></tr>`).join("")}</tbody></table>
      <div class="qtot"><span>Total</span><span class="big">${money(q.total)}</span><span>Deposit to start (${q.deposit_pct}%)</span><span class="dep">${money(q.deposit)}</span><span>Balance at launch</span><span>${money(q.total - q.deposit)}</span></div>
      ${q.timeline ? `<p class="muted" style="margin:0"><b style="color:var(--ink)">Timeline:</b> ${esc(q.timeline)}</p>` : ""}
      <ol class="qnext"><li><b>Accept and pay the deposit</b>Securely by card on Stripe's checkout page.</li><li><b>Kickoff appointment</b>We book it within one business day and send your onboarding form.</li><li><b>Follow your build</b>Your client dashboard shows every stage, design and update.</li></ol>
      ${canPay ? `<form class="qaccept" id="qa" novalidate>
        <label for="qa-name">Type your full name to accept<input type="text" id="qa-name" autocomplete="name" value="${esc(q.accepted_name || "")}"></label>
        <label class="chk" for="qa-ok"><input type="checkbox" id="qa-ok">I accept this quote and the <a href="${TERMS}" target="_blank" rel="noopener">Terms of Service</a>.</label>
        <button class="btn go" type="submit">Accept and pay ${money(q.deposit)} deposit</button>
        <p class="muted" id="qa-msg" role="status" style="margin:0;font-size:14px">Payment is taken by Stripe. Card details never touch our site.</p>
      </form>` : ""}
    </article>`;
    const f = $("qa");
    if (f) f.onsubmit = async (e) => {
      e.preventDefault();
      const name = $("qa-name").value.trim(), m = $("qa-msg");
      if (!name) { m.textContent = "Please type your full name."; return; }
      if (!$("qa-ok").checked) { m.textContent = "Please tick the box to accept the quote and terms."; return; }
      if (demo) { m.textContent = "This is an example quote, so there's nothing to pay. Real quotes go straight to Stripe's secure checkout here."; return; }
      const b = f.querySelector("button"); b.disabled = true; b.textContent = "Opening secure checkout…";
      try {
        const d = await window.siteApi("quote", { action: "accept", token, name });
        window.track("begin_checkout", { value: q.deposit, currency: "USD" });
        if (d.url) location.href = d.url; else load();
      } catch (err) { m.textContent = err.message; b.disabled = false; b.textContent = `Accept and pay ${money(q.deposit)} deposit`; }
    };
  }

  async function load() {
    if (demo) return render(DEMO);
    try {
      const { quote } = await window.siteApi("quote", { action: "get", token });
      if (qs.get("paid") === "1" && quote.status !== "paid") {
        // Stripe has taken the payment; the confirmation can take a few seconds to reach us.
        $("q-root").innerHTML = `<div class="qcard"><div class="qstate ok"><b>Payment received.</b> Confirming with Stripe…</div></div>`;
        setTimeout(load, 3000); return;
      }
      if (qs.get("paid") === "1" && quote.status === "paid" && !sessionStorage.getItem("paid-" + token)) {
        sessionStorage.setItem("paid-" + token, "1");
        window.track("purchase", { value: quote.deposit_paid || quote.deposit, currency: "USD" });
      }
      render(quote);
    } catch (err) {
      $("q-h1").textContent = "Quote not found";
      $("q-lede").textContent = err.message;
      $("q-root").innerHTML = "";
    }
  }
  load();
})();
