// Tells the studio when something breaks while someone is using this page: script errors, and every error
// message shown on screen (the red "Something went wrong" boxes), so we hear about it even if nobody tells us.
// Goes to the site-health function, which groups repeats and emails the team.
(function () {
  var P = window.PORTAL || {}; if (!P.supabaseUrl || !navigator.sendBeacon) return;
  var end = P.supabaseUrl.replace(/\/$/, "") + "/functions/v1/site-health", sent = {}, area = /control-center/.test(location.pathname) ? "Control center" : /dashboard/.test(location.pathname) ? "Client dashboard" : "Website";
  function report(kind, message) {
    if (kind === "customer_message" && area === "Control center") kind = "action_failed"; // staff, not a customer
    message = String(message || "").replace(/\s+/g, " ").trim().slice(0, 450); if (!message) return;
    var key = kind + message; if (sent[key] > 4) return; sent[key] = (sent[key] || 0) + 1; // don't flood from one page
    try { navigator.sendBeacon(end, JSON.stringify({ action: "report", kind: kind, message: area + ": " + message, page: location.pathname + location.hash })); } catch (e) { /* never break the page */ }
  }
  window.KRReport = report;
  window.addEventListener("error", function (e) { if (e.message) report("js_error", e.message + (e.filename ? " (" + e.filename.split("/").pop() + ":" + e.lineno + ")" : "")); });
  window.addEventListener("unhandledrejection", function (e) { var r = e.reason; report("js_error", "Unhandled: " + ((r && (r.message || r.error)) || r)); });
  // Error messages shown on screen.
  var seen = new WeakSet();
  new MutationObserver(function (ms) { ms.forEach(function (m) { m.addedNodes.forEach(function (n) {
    if (n.nodeType !== 1) return; var els = n.matches(".toast.err,[role=alert]") ? [n] : n.querySelectorAll(".toast.err,[role=alert]");
    els.forEach(function (el) { if (seen.has(el)) return; seen.add(el); setTimeout(function () { report("customer_message", "shown on screen: " + el.textContent.replace(/[×✕]$/, "")); }, 50); });
  }); }); }).observe(document.documentElement, { childList: true, subtree: true });
})();
