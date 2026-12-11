// The hourly browser walk-through: opens every site in a real browser and uses it like a visitor would.
// Scrolls every page it visits, clicks around, and on shops adds a product to the cart and goes through to the
// checkout page (it never pays). Anything broken (script errors, failed requests, error messages on screen,
// a step that doesn't work) goes back to the KRWebWorks control center, which emails the team.
import { chromium } from "playwright";

const API = process.env.HEALTH_URL, TOKEN = process.env.MONITOR_TOKEN;
const call = (body) => fetch(API, { method: "POST", headers: { "Content-Type": "application/json", "x-monitor-token": TOKEN }, body: JSON.stringify(body) }).then((r) => r.json());
const NOISE = /favicon|google-analytics|googletagmanager|doubleclick|facebook|tiktok|clarity|hotjar|klaviyo|monorail|shop\.app|trekkie|produce_batch|web-pixels|sentry|cloudflareinsights|ResizeObserver|Failed to load resource: net::ERR_BLOCKED/i;

if (!TOKEN) { console.log("MONITOR_TOKEN is not set yet: skipping."); process.exit(0); }
const { sites } = await call({ action: "journey_targets" });
if (!sites) { console.log("Not allowed: the MONITOR_TOKEN here and in Supabase don't match."); process.exit(1); }
const browser = await chromium.launch();
const results = [];

for (const s of sites) {
  const problems = [], steps = [], base = new URL(s.site).origin, host = new URL(base).hostname.replace(/^www\./, "");
  const bad = (kind, message, page) => { if (!problems.some((p) => p.message === message)) problems.push({ kind, message: String(message).slice(0, 400), page: page || "" }); };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 KRWebWorks-check" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => bad("js_error", "Script error: " + e.message, page.url()));
  page.on("console", (m) => { if (m.type() === "error" && !NOISE.test(m.text())) bad("js_error", "Console error: " + m.text(), page.url()); });
  page.on("response", (r) => { const u = r.url(); try { if (r.status() >= 500 && new URL(u).hostname.replace(/^www\./, "").endsWith(host) && !NOISE.test(u)) bad("page_broken", `Server error ${r.status()} loading ${new URL(u).pathname}`, page.url()); } catch {} });
  const visit = async (u, label) => {
    try {
      const r = await page.goto(u, { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      if (r && r.status() >= 400 && r.status() !== 403) bad("page_broken", `${label} returned ${r.status()}`, u);
      // Scroll to the bottom like a visitor, so lazy parts load and run.
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } window.scrollTo(0, 0); });
      // Error messages on screen.
      const shown = await page.$$eval('[role=alert], .toast.err, .error, .errors, .notice--error, .form__message--error', (els) => els.filter((e) => e.offsetParent && e.textContent.trim().length > 3).map((e) => e.textContent.trim().slice(0, 200)));
      for (const t of shown) bad("customer_message", `${label} shows an error: ${t}`, page.url());
      steps.push(label);
      return true;
    } catch (e) { bad("journey_failed", `${label} didn't open: ${e.message.split("\n")[0]}`, u); return false; }
  };
  try {
    await visit(base + "/", "Home page");
    // Click around: up to 8 links from the menu/page on the same site.
    const links = [...new Set(await page.$$eval("a[href]", (as) => as.map((a) => a.href)))].filter((h) => { try { const x = new URL(h); return x.hostname.replace(/^www\./, "") === host && !/\.(pdf|png|jpe?g|webp|zip)$|\/(cart|account|checkout|logout|signout)|#|mailto:|tel:/i.test(h); } catch { return false; } }).slice(0, 8);
    for (const l of links) await visit(l, "Link " + new URL(l).pathname);
    if (s.platform === "ours") {
      await visit(base + "/dashboard", "Client dashboard");
      if (!(await page.$("input[type=email]"))) bad("journey_failed", "Client dashboard sign-in form is missing", base + "/dashboard");
      await visit(base + "/control-center", "Control center");
      if (!(await page.$("input[type=email]"))) bad("journey_failed", "Control center sign-in form is missing", base + "/control-center");
    } else if (/shopify/i.test(s.platform || "")) {
      // Shop: product -> add to cart -> cart -> checkout page. Stops there; nothing is bought.
      await visit(base + "/collections/all", "All products");
      const prod = await page.$$eval('a[href*="/products/"]', (as) => as.map((a) => a.href)).then((h) => h[0]);
      if (!prod) bad("journey_failed", "No products to click on the shop page", page.url());
      else if (await visit(prod, "Product page")) {
        const btn = await page.$('form[action*="/cart/add"] [type=submit]:not([disabled]), button[name=add]:not([disabled])');
        if (!btn) steps.push("product sold out, cart step skipped");
        else {
          await btn.click(); await page.waitForTimeout(2500);
          const n = await page.evaluate(() => fetch("/cart.js").then((r) => r.json()).then((c) => c.item_count).catch(() => -1));
          if (n < 1) bad("checkout_failed", "Add to cart button didn't add the product", prod);
          else {
            steps.push("added to cart");
            await visit(base + "/cart", "Cart");
            const co = await page.$('[name=checkout], button#checkout, a[href*="/checkout"]');
            if (!co) bad("checkout_failed", "Cart has no checkout button", base + "/cart");
            else {
              await co.click();
              try { await page.waitForURL(/checkouts?\//, { timeout: 30000 }); await page.waitForSelector("input[name=email], input#email, input[autocomplete=email], input[type=email]", { timeout: 30000 }); steps.push("checkout page opened"); }
              catch { const t = (await page.title()) || ""; if (/verify|captcha|challenge/i.test(t + page.url())) steps.push("checkout asked the robot to prove it's human (normal for automated checks)"); else bad("checkout_failed", "Checkout page didn't open from the cart (ended on " + page.url().replace(base, "") + ")", page.url()); }
            }
          }
        }
      }
    } else {
      // Custom sites (AFA, StatPeptides): their sign-in and control center pages must load.
      for (const p of ["/signin", "/control-center"]) { const r = await page.request.get(base + p, { maxRedirects: 5 }).catch(() => null); if (r && r.status() < 404) await visit(base + p, p === "/signin" ? "Sign-in page" : "Control center"); }
    }
  } catch (e) { bad("journey_failed", "The walk-through stopped: " + e.message.split("\n")[0], page.url()); }
  await ctx.close();
  results.push({ id: s.id, name: s.name, site: s.site, steps, problems });
  console.log(s.name, "|", steps.join(" → "), "|", problems.length ? problems.map((p) => p.message).join(" ; ") : "no problems");
}
await browser.close();
console.log(JSON.stringify(await call({ action: "journey_done", results })));
