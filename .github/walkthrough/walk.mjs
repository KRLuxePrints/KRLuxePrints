// The hourly browser walk-through: opens every site in a real browser and uses it like a person would.
//  - Every site: home page, scroll to the bottom, click around (up to 8 links), error messages on screen.
//  - Shopify stores: product -> add to cart -> cart -> checkout page (never pays).
//  - AFA: signs in as the KRWebWorks test customer, product -> add to cart -> checkout form (the
//    "Place order" request is blocked, so no order can ever be created).
//  - Control centers (AFA, krwebwork.com) and the client dashboard: signs in as the test logins and opens
//    every section and client tab. Looking only: anything that would change data is blocked.
// Anything broken goes back to the KRWebWorks control center, which emails the team.
// DRY=1 prints what it finds instead of reporting (for testing on a computer).
import { chromium } from "playwright";

const API = process.env.HEALTH_URL, TOKEN = process.env.MONITOR_TOKEN, DRY = !!process.env.DRY;
const call = (body) => fetch(API, { method: "POST", headers: { "Content-Type": "application/json", "x-monitor-token": TOKEN }, body: JSON.stringify(body) }).then((r) => r.json());
const NOISE = /favicon|google-analytics|googletagmanager|doubleclick|facebook|tiktok|clarity|hotjar|klaviyo|monorail|shop\.app|trekkie|produce_batch|web-pixels|sentry|cloudflareinsights|ResizeObserver|ERR_BLOCKED|ERR_ABORTED|ERR_FAILED|Failed to fetch|blockedbyclient/i;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 KRWebWorks-check";
const ENV = process.env;

if (!DRY && !TOKEN) { console.log("MONITOR_TOKEN is not set yet: skipping."); process.exit(0); }
const sites = DRY ? JSON.parse(ENV.SITES || "[]") : (await call({ action: "journey_targets" })).sites;
if (!sites) { console.log("Not allowed: the MONITOR_TOKEN here and in Supabase don't match."); process.exit(1); }
const browser = await chromium.launch(ENV.CHROME_PATH ? { executablePath: ENV.CHROME_PATH } : {});
const results = [];

for (const s of sites) {
  const problems = [], steps = [], base = new URL(s.site).origin, host = new URL(base).hostname.replace(/^www\./, "");
  const bad = (kind, message, page) => { if (!problems.some((p) => p.message === message)) problems.push({ kind, message: String(message).slice(0, 400), page: page || "" }); };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, userAgent: UA });
  await ctx.addInitScript(() => { try { localStorage.setItem("kr-monitor", "1"); } catch {} }); // tells our control center not to mark messages read
  let lookOnly = false; // once signed in to a control center: block anything that could change data
  await ctx.route("**/*", (route) => {
    const r = route.request(), u = r.url();
    if (r.method() === "POST" && /\/api\/orders(\/|$|\?)/.test(u)) return route.abort("blockedbyclient"); // never place an order
    if (lookOnly && !["GET", "HEAD", "OPTIONS"].includes(r.method()) && !/\/auth\/v1\/(token|user)|functions\/v1\/(site-health|ai)$/.test(u)) return route.abort("blockedbyclient");
    return route.continue();
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => bad("js_error", "Script error: " + e.message, page.url()));
  page.on("console", (m) => { if (m.type() === "error" && !NOISE.test(m.text()) && !/^Failed to load resource/.test(m.text())) bad("js_error", "Console error: " + m.text(), page.url()); });
  page.on("response", (r) => { const u = r.url(); try { if (r.status() >= 500 && new URL(u).hostname.replace(/^www\./, "").endsWith(host) && !NOISE.test(u)) bad("page_broken", `Server error ${r.status()} loading ${new URL(u).pathname}`, page.url()); } catch {} });
  const settle = () => page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  const shownErrors = async (label) => {
    const shown = await page.$$eval('[role=alert], .toast.err, .error, .errors, .notice--error, .form__message--error, [data-error]', (els) => els.filter((e) => e.offsetParent && e.textContent.trim().length > 3 && !e.closest('[role=dialog], [aria-modal=true], dialog, next-route-announcer') && e.id !== '__next-route-announcer__').map((e) => e.textContent.trim().slice(0, 200))).catch(() => []);
    for (const t of shown) bad("customer_message", `${label} shows an error: ${t}`, page.url());
  };
  const visit = async (u, label, { scroll = true } = {}) => {
    try {
      const r = await page.goto(u, { waitUntil: "domcontentloaded", timeout: 45000 });
      await settle();
      if (r && r.status() >= 400 && r.status() !== 403) bad("page_broken", `${label} returned ${r.status()}`, u);
      if (scroll) await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } window.scrollTo(0, 0); }).catch(() => {});
      await shownErrors(label);
      steps.push(label);
      return true;
    } catch (e) { bad("journey_failed", `${label} didn't open: ${e.message.split("\n")[0]}`, u); return false; }
  };
  const clickAround = async () => {
    const links = [...new Set(await page.$$eval("a[href]", (as) => as.map((a) => a.href)).catch(() => []))].filter((h) => { try { const x = new URL(h); return x.hostname.replace(/^www\./, "") === host && !/\.(pdf|png|jpe?g|webp|zip|md|xml)$|\/(cart|account|checkout|logout|signout|control-center|dashboard)|#|mailto:|tel:|\?/i.test(h); } catch { return false; } }).slice(0, 8);
    for (const l of links) await visit(l, "Link " + new URL(l).pathname);
  };
  try {
    await visit(base + "/", "Home page");
    await clickAround();

    if (s.platform === "ours") {
      // Our client dashboard and control center, signed in as the test logins (one-time links, no passwords).
      for (const who of ["client", "staff"]) {
        const where = who === "staff" ? "Control center" : "Client dashboard";
        const m = DRY ? { skipped: "dry run" } : await call({ action: "monitor_session", who });
        if (!m.link) { await visit(base + (who === "staff" ? "/control-center" : "/dashboard"), where + " sign-in page", { scroll: false }); if (!(await page.$("input[type=email], input[autocomplete=email], #lemail"))) bad("journey_failed", `${where} sign-in form is missing`, page.url()); steps.push(`${where}: signed-in check skipped (${m.skipped || m.error})`); continue; }
        await page.goto(m.link, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
        const hash = page.url().includes("access_token") ? page.url().slice(page.url().indexOf("#")) : "";
        lookOnly = who === "staff";
        await page.goto(base + (who === "staff" ? "/control-center" : "/dashboard") + hash, { waitUntil: "domcontentloaded" }); await settle(); await page.waitForTimeout(2500);
        if (await page.$("input[type=password]:visible, #login:visible, #lemail:visible, input[type=email]:visible")) { bad("journey_failed", `${where}: the test login couldn't sign in`, page.url()); lookOnly = false; continue; }
        steps.push(`${where}: signed in`);
        if (who === "client") {
          for (const t of await page.$$eval("nav a[href^='#'], [data-tab]", (as) => [...new Set(as.map((a) => a.getAttribute("href") || a.dataset.tab).filter((h) => h && h.startsWith("#") && h.length > 1))]).catch(() => [])) {
            await page.evaluate((h) => { location.hash = h; }, t); await page.waitForTimeout(1200); await shownErrors(`Client dashboard ${t}`);
          }
          steps.push("dashboard tabs opened");
        } else {
          for (const v of ["overview", "inbox", "work", "invoices", "sites", "bookings", "quotes", "reviews", "emails", "team"]) { await page.evaluate((h) => { location.hash = h; }, "#" + v); await page.waitForTimeout(1500); await shownErrors(`Control center ${v}`); }
          for (const c of sites.filter((x) => x.id)) for (const t of ["messages", "requests", "build", "billing", "site", "settings"]) {
            await page.goto(`${base}/control-center?client=${c.id}#${t}`, { waitUntil: "domcontentloaded" }).catch(() => {}); await page.waitForTimeout(1500); await shownErrors(`Control center ${c.name} ${t}`);
          }
          steps.push("control center: every section and client tab opened");
        }
        lookOnly = false;
        await ctx.clearCookies(); await page.evaluate(() => { try { Object.keys(localStorage).filter((x) => x.startsWith("sb-")).forEach((x) => localStorage.removeItem(x)); } catch {} });
      }
    } else if (/shopify/i.test(s.platform || "")) {
      // Shop: product -> add to cart -> cart -> checkout page. Stops there; nothing is bought.
      await visit(base + "/collections/all", "All products");
      const prods = await page.$$eval('a[href*="/products/"]', (as) => [...new Set(as.map((a) => a.href.split("?")[0]))]).catch(() => []);
      if (!prods.length) bad("journey_failed", "No products to click on the shop page", page.url());
      // Up to 3 products: some need choices first (a "build your own" bundle), which isn't a fault.
      let inCart = false, tried = 0;
      for (const prod of prods.filter((h) => !/build-your-own|gift-card/i.test(h)).slice(0, 3)) {
        if (!(await visit(prod, "Product page", { scroll: tried === 0 }))) continue;
        const btn = await page.$('form[action*="/cart/add"] [type=submit]:not([disabled]), button[name=add]:not([disabled])');
        if (!btn) continue;
        tried++;
        await btn.click({ timeout: 8000 }).catch(() => btn.click({ force: true }).catch(() => btn.evaluate((b) => b.click()))); await page.waitForTimeout(2500);
        const n = await page.evaluate(() => fetch("/cart.js").then((r) => r.json()).then((c) => c.item_count).catch(() => -1));
        if (n > 0) { inCart = true; break; }
      }
      if (!tried && prods.length) steps.push("products sold out, cart step skipped");
      else if (tried && !inCart) bad("checkout_failed", `Add to cart didn't add the product (tried ${tried} product${tried > 1 ? "s" : ""})`, page.url());
      else if (inCart) {
        steps.push("added to cart");
        await visit(base + "/cart", "Cart");
        const co = await page.$('[name=checkout], button#checkout, a[href*="/checkout"]');
        if (!co) bad("checkout_failed", "Cart has no checkout button", base + "/cart");
        else {
          await co.click({ timeout: 8000 }).catch(() => co.evaluate((b) => b.click()));
          try { await page.waitForURL(/checkouts?\//, { timeout: 30000 }); await page.waitForSelector("input[name=email], input#email, input[autocomplete=email], input[type=email]", { timeout: 30000 }); steps.push("checkout page opened"); }
          catch { const t = (await page.title()) || ""; if (/verify|captcha|challenge/i.test(t + page.url())) steps.push("checkout asked the robot to prove it's human (normal for automated checks)"); else bad("checkout_failed", "Checkout page didn't open from the cart (ended on " + page.url().replace(base, "") + ")", page.url()); }
        }
        await page.goto(base + "/cart/clear", { waitUntil: "domcontentloaded" }).catch(() => {}); // leave no cart behind
      }
    } else {
      // Custom-built sites (AFA, StatPeptides).
      const pre = s.name.split(/\s+/)[0].toUpperCase().replace(/[^A-Z0-9]/g, "");
      // a. Shop as the test customer (signed in with the site's monitor token; skipped until that's set up).
      const tok = ENV[`${pre}_MONITOR_TOKEN`];
      if (tok) {
        const r = await page.request.post(base + "/api/auth/monitor", { headers: { "x-monitor-token": tok } }).catch(() => null);
        if (!r || r.status() !== 204) bad("journey_failed", `Test customer couldn't sign in (${r ? r.status() : "no answer"})`, base + "/api/auth/monitor");
        else {
          steps.push("signed in as test customer");
          await visit(base + "/products", "Products");
          if (/\/gate/.test(page.url()) || (await page.$('[role=dialog]:visible'))) { // research-use confirmation
            for (const c of await page.$$("input[type=checkbox]:visible")) await c.check().catch(() => {});
            await page.click('[role=dialog] button[type=submit], button:has-text("Confirm"), button:has-text("I confirm"), button:has-text("Continue"), button:has-text("Agree")').catch(() => {}); await settle();
            if (/\/gate/.test(page.url())) await visit(base + "/products", "Products");
          }
          const links = await page.$$eval('a[href*="/products/"]', (as) => [...new Set(as.map((a) => a.href))]).catch(() => []);
          let added = false;
          for (const l of links.filter((l) => !/\/sds$/.test(l)).slice(0, 8)) {
            if (!(await visit(l, "Product " + new URL(l).pathname.split("/").pop(), { scroll: false }))) continue;
            const b = page.locator('button:has-text("Add to cart"):not([disabled])').first();
            if (await b.count()) { await b.click(); await page.waitForTimeout(1500); added = true; steps.push("added to cart"); break; }
          }
          if (!added) steps.push("nothing in stock to add, cart step skipped");
          else {
            await visit(base + "/checkout", "Checkout");
            if (!(await page.$("form"))) bad("checkout_failed", "Checkout page has no order form", page.url()); else steps.push("checkout form opened (order never placed)");
            await page.evaluate(() => { try { Object.keys(localStorage).filter((k) => /cart/i.test(k)).forEach((k) => localStorage.removeItem(k)); } catch {} }).catch(() => {});
          }
          await page.request.post(base + "/api/auth/signout").catch(() => {});
        }
      }
      // b. Control center, signed in as the test staff login. Looking only.
      const email = ENV[`${pre}_CC_EMAIL`], pass = ENV[`${pre}_CC_PASSWORD`];
      if ((await visit(base + "/control-center", "Control center sign-in", { scroll: false })) && email && pass && (await page.$("input[name=password]"))) {
        await page.fill("input[name=email]", email); await page.fill("input[name=password]", pass);
        await Promise.all([page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 }).catch(() => {}), page.click("form button[type=submit], form button")]);
        await settle();
        if (/\/login/.test(page.url())) bad("journey_failed", "Control center: the test staff login couldn't sign in", page.url());
        else {
          lookOnly = true; steps.push("control center: signed in");
          const sections = [...new Set(await page.$$eval('a[href^="/control-center/"]', (as) => as.map((a) => new URL(a.href).pathname)).catch(() => []))].filter((p) => !/\/(password|logout|signout|pdf)/.test(p) && p.split("/").length <= 4).slice(0, 30);
          for (const p of sections) await visit(base + p, "Control center " + p.replace("/control-center/", ""), { scroll: false });
          steps.push(`control center: ${sections.length} sections opened`);
          lookOnly = false;
        }
      }
    }
  } catch (e) { bad("journey_failed", "The walk-through stopped: " + e.message.split("\n")[0], page.url()); }
  await ctx.close();
  results.push({ id: s.id, name: s.name, site: s.site, steps, problems });
  console.log(s.name, "|", steps.join(" → "), "|", problems.length ? problems.map((p) => p.message).join(" ; ") : "no problems");
}
await browser.close();
if (!DRY) console.log(JSON.stringify(await call({ action: "journey_done", results })));
