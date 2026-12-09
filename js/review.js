/* review.html: clients leave a review. It shows on the website once approved in admin. */
(() => {
  const $ = (id) => document.getElementById(id);
  const f = $("rf"); if (!f) return;
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const m = $("r-msg"), v = (id) => $(id).value.trim();
    m.className = "";
    const data = { name: v("r-name"), email: v("r-email"), role: v("r-role"), project: v("r-project"), body: v("r-body"),
      rating: +(f.querySelector("input[name=rating]:checked")?.value || 0) || null, consent: $("r-ok").checked, company: v("r-company") };
    if (!data.name) return (m.textContent = "Please add your name.");
    if (!/^\S+@\S+\.\S+$/.test(data.email)) return (m.textContent = "Please add your email. It's never shown.");
    if (data.body.length < 10) return (m.textContent = "Please write a sentence or two.");
    if (!data.consent) return (m.textContent = "Please tick the box so we can show your review.");
    if (!window.siteLive) { m.textContent = "Thanks! This form isn't connected yet, so nothing was sent."; return; }
    const b = f.querySelector("button[type=submit]"); b.disabled = true; b.textContent = "Sending…";
    try {
      await window.siteApi("site-forms", { action: "review", ...data });
      f.reset(); m.className = "ok"; m.textContent = "Thank you! Your review means a lot to us.";
      window.track("review_sent");
    } catch (err) { m.textContent = err.message; }
    b.disabled = false; b.textContent = "Send review";
  });
})();
