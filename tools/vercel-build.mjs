// Vercel build: copies the site into _site with clean addresses on krwebwork.com.
// Source files keep their .html names (so previews and local files still work); here every
// page gets its own path (/pricing, /dashboard, /control-center…), links are rewritten to those
// paths, each public page gets a canonical address, and sitemap.xml and robots.txt are written.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "_site");
const SITE = "https://krwebwork.com";
// Pages whose path differs from the file name. Everything else is /<file name without .html>.
const RENAME = { index: "", admin: "control-center", "case-vyal": "vyal-case-study" };
// Private pages: kept out of search and the sitemap.
const PRIVATE = new Set(["admin", "dashboard", "onboarding", "quote", "review"]);

const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html")).map((f) => f.slice(0, -5));
const slug = (name) => (name in RENAME ? RENAME[name] : name);
const urlPath = (name) => "/" + slug(name);

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT);
for (const dir of ["js", "img"]) fs.cpSync(path.join(ROOT, dir), path.join(OUT, dir), { recursive: true });
// Sample designs (made-up businesses shown on the homepage as "Sample design"): served as they are at /samples/<name>/,
// without their build notes.
fs.cpSync(path.join(ROOT, "samples"), path.join(OUT, "samples"), { recursive: true, filter: (src) => !path.relative(ROOT, src).split(path.sep).some((part) => part.startsWith(".") || part === "names.json") });
fs.copyFileSync(path.join(ROOT, "favicon.ico"), path.join(OUT, "favicon.ico")); // browsers ask for /favicon.ico on their own

// "pricing.html", "/pricing.html", "pricing.html#x", "dashboard.html?demo", `onboarding.html${…}` → clean paths
const names = pages.map((n) => n.replace(/[-]/g, "\\-")).join("|");
const linkRe = new RegExp(`(["'\`=(])\\/?(${names})\\.html(?=[?#"'\`$)])`, "g");

for (const name of pages) {
  let html = fs.readFileSync(path.join(ROOT, name + ".html"), "utf8");
  html = html.replace(linkRe, (_, pre, n) => pre + urlPath(n));
  if (!PRIVATE.has(name)) {
    const url = SITE + (slug(name) ? "/" + slug(name) : "/");
    html = html.replace(/<link rel="canonical"[^>]*>\s*|<meta property="og:url"[^>]*>\s*/g, "");
    html = html.replace("</title>", `</title>\n<link rel="canonical" href="${url}">\n<meta property="og:url" content="${url}">`);
  }
  fs.writeFileSync(path.join(OUT, (slug(name) || "index") + ".html"), html);
}

// The site's own scripts build some links too (cookie banner, onboarding form).
for (const f of fs.readdirSync(path.join(OUT, "js"))) {
  if (!f.endsWith(".js") || f === "supabase.js") continue;
  const fp = path.join(OUT, "js", f), js = fs.readFileSync(fp, "utf8"), out = js.replace(linkRe, (_, pre, n) => pre + urlPath(n));
  if (out !== js) fs.writeFileSync(fp, out);
}

const today = new Date().toISOString().slice(0, 10);
const pub = pages.filter((n) => !PRIVATE.has(n)).sort((a, b) => (slug(a) === "" ? -1 : slug(b) === "" ? 1 : slug(a).localeCompare(slug(b))));
fs.writeFileSync(path.join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pub.map((n) => `  <url><loc>${SITE}${slug(n) ? "/" + slug(n) : "/"}</loc><lastmod>${today}</lastmod></url>`).join("\n")}
</urlset>
`);
fs.writeFileSync(path.join(OUT, "robots.txt"), `User-agent: *
${[...PRIVATE].map((n) => `Disallow: ${urlPath(n)}`).join("\n")}
Allow: /

Sitemap: ${SITE}/sitemap.xml
`);
console.log(`Built ${pages.length} pages, ${pub.length} in the sitemap.`);
