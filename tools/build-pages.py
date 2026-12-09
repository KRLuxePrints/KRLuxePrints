#!/usr/bin/env python3
"""Build the inner pages (work, services, pricing, build-your-own, process, faq)
from index.html, so they share its styles, header, footer, appointment form and script.

Edit the homepage or the page content below, then run:  python3 tools/build-pages.py
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
home = (ROOT / "index.html").read_text()

head, rest = home.split('<main id="top">', 1)
tail = rest[rest.index("</main>"):]


def section(sid, mist=None):
    """Copy a homepage section by id, optionally switching its background."""
    m = re.search(r'  <section class="band[^"]*" id="%s">' % sid, home)
    end = home.index("  </section>", m.start()) + len("  </section>")
    html = home[m.start():end]
    if mist is not None:
        html = re.sub(r'class="band[^"]*"', 'class="band%s%s"' % (" mist" if mist else "", " contact" if sid == "quote" else ""), html, count=1)
    return html


def dialog():
    a = home.index('  <dialog class="lb"')
    return home[a:home.index("</dialog>", a) + 9]


def faq_items():
    a = home.index('<section class="band mist" id="faq">')
    block = home[a:home.index("</section>", a)]
    return {re.sub(r"<.*?>", "", m.group(1)): m.group(0) for m in re.finditer(r"<details[^>]*><summary>(.*?)</summary>.*?</details>", block, re.S)}


def phero(crumb, h1, lede, facts=(), cta=True):
    f = "".join(f"<li>{x}</li>" for x in facts)
    c = ('<div class="cta"><a class="btn go" href="#quote">Schedule appointment <svg aria-hidden="true"><use href="#arrow"/></svg></a>'
         '<a class="btn ghost" href="build-your-own.html">Build your own package</a></div>') if cta else ""
    return f'''  <section class="phero">
    <div class="wrap">
      <p class="crumb"><a href="index.html">Home</a> / {crumb}</p>
      <h1>{h1}</h1>
      <p class="lede">{lede}</p>
      {c}
      {"<ul class='facts'>" + f + "</ul>" if f else ""}
    </div>
  </section>
'''


def band(sid, h2, lede, body, mist=False):
    return f'''  <section class="band{" mist" if mist else ""}" id="{sid}">
    <div class="wrap">
      <div class="head">
        <h2>{h2}</h2>
        <p class="lede">{lede}</p>
      </div>
{body}
    </div>
  </section>
'''


def cta_band(title, text, mist=False, second=("Build your own package", "build-your-own.html")):
    return f'''  <section class="band{" mist" if mist else ""}" style="padding-block:clamp(40px,6vw,64px)">
    <div class="wrap">
      <div class="cta-band"><div><h3>{title}</h3><p>{text}</p></div><div class="cta"><a class="btn go" href="#quote">Schedule appointment <svg aria-hidden="true"><use href="#arrow"/></svg></a><a class="btn" href="{second[1]}">{second[0]}</a></div></div>
    </div>
  </section>
'''


TL_NOTE = "Timelines are estimates and depend on how many projects are in our queue and how complex your build is. Your exact dates are confirmed in your written quote."
FAQ = faq_items()

# ---------------------------------------------------------------- work
work = (
    phero("Work", "Work that looks like the brand, not the theme",
          "A selection of stores and sites we've designed and built. Open any project to see the pages we worked on, on desktop and on a phone.",
          ("Shopify and custom builds", "Desktop and phone designs", "Built from each client's own products"))
    + section("work", mist=False) + "\n" + dialog() + "\n"
    + band("approach", "How we approach every project",
           "No two clients get the same site, because no two businesses sell the same way. Every build follows the same standard.",
           '''      <div class="cols3">
        <div><h3>Start from the business</h3><p>Before any design, we learn who buys from you, what they need to see before they buy, and what makes you different. The site is planned around that.</p></div>
        <div><h3>Design that's theirs alone</h3><p>Layouts, type, colour and imagery made for the brand. Nothing is a reskinned theme, so the store doesn't look like its competitors.</p></div>
        <div><h3>Built to be run by the owner</h3><p>Every client can edit products, pages and prices without code, and gets a recorded walkthrough and 30 days of fixes after launch.</p></div>
      </div>''', mist=True)
    + cta_band("Your project could be next", "Tell us about your business and we'll show you what's possible at a free 30-minute appointment.")
)

# ---------------------------------------------------------------- services
SVCD = [
    ("Basic websites", ["From $4,500", "About 2 weeks*"],
     "Landing pages, portfolios and company sites that look sharp, load fast and turn visitors into enquiries.",
     ["Up to 5 custom-designed pages, with more available", "Contact form and email sign-up", "Search basics and Google Analytics", "A simple editor so you can change text and images yourself"],
     "New brands, local businesses, service companies and personal brands."),
    ("Shopify stores", ["From $10,000", "About 2 weeks*"],
     "A Shopify store with a custom-designed theme, not a stock template, set up and ready to take orders.",
     ["Custom storefront design, coded as your own Shopify theme", "Up to 50 products loaded and organised", "Checkout, payments, shipping and taxes set up and tested", "Reviews, email capture and abandoned-cart email", "Everything stays editable in the Shopify editor"],
     "Product brands of any size that want Shopify's reliable checkout with a design of their own."),
    ("Fully custom sites", ["From $15,000", "About 3–4 weeks*"],
     "Hand-coded sites and web apps for when a template or platform can't do what you need.",
     ["Unlimited pages and a full design system", "Any feature: bookings, portals, calculators, custom product builders", "Connections to the tools you already use", "A simple content editor for your pages, products and blog"],
     "Businesses with unusual features, larger catalogs or plans a platform can't support."),
    ("Industries platforms won't host", ["Quoted with a custom build"],
     "Some legal products are restricted by Shopify and similar platforms, or by their payment providers. We build on a platform that accepts your category.",
     ["A platform and payment provider that support your products", "Site set up to meet their rules from day one", "The same design and features as any other build"],
     "Legal businesses in regulated or restricted categories. We don't help hide products from a platform's or payment provider's rules."),
    ("Control centers", ["+$7,500", "Adds 2–3 weeks*"],
     "A private dashboard on your own site to run the business day to day, built around how your team works.",
     ["Orders, customers, stock levels and a sales overview", "Live shipping rates and one-click labels, including international", "Label and packing-slip printing", "2 logins included (1 admin, 1 staff), more available", "Add-ons: inventory, warehouses and 3PLs, delayed-order alerts and AI tools"],
     "Stores outgrowing spreadsheets, or running several stores, warehouses or a packing team. On Shopify, most stores don't need one."),
    ("Product images", ["From $800 for 10 images"],
     "Clean, consistent product images that make your catalog look premium on every page and ad.",
     ["AI-generated images by default, matched to your real products", "Prefer real photos? Send us your products and we photograph them", "White-background, lifestyle and mockup images", "Sized for product pages, collections and ads; extra images $75 each"],
     "Catalogs with mixed or missing photos, and new products launching before samples are photographed."),
]
svc_cards = "\n".join(
    f'''        <article class="dcard"><h3>{t}</h3><div class="meta">{"".join(f"<span>{m}</span>" for m in meta)}</div><p>{d}</p><ul>{"".join(f"<li>{x}</li>" for x in pts)}</ul><p class="for"><b>Best for:</b> {fit}</p></article>'''
    for t, meta, d, pts, fit in SVCD)
services = (
    phero("Services", "Everything your business needs online, built properly",
          "Start with one piece or have us set up the whole business: the site, the store, a control center to run it and the images to sell it. Every build is designed for your brand and handed over working.",
          ("Basic sites", "Shopify stores", "Fully custom builds", "Control centers", "Product images"))
    + section("services", mist=False)
    + band("services-detail", "What each service includes", "Prices are starting points for a typical project. Your quote is fixed in writing after your discovery appointment.",
           f'      <div class="dgrid">\n{svc_cards}\n      </div>\n      <p class="tl-note muted">*{TL_NOTE}</p>', mist=True)
    + band("shopify-themes", "Don't like any of the Shopify templates?",
           "You don't have to settle for a stock theme. Here's how far we can take a Shopify store, from a restyle to a completely custom front end, and what each option means for cost and flexibility.",
           '''      <div class="levels">
        <div><h3>Restyle a premium theme</h3><p>We start from a quality paid theme and make it yours: colours, fonts, imagery, page layouts and sections rearranged around your products.</p><p class="lv-f"><b>Good for:</b> tight budgets and fast launches. The underlying layout can still feel familiar.</p></div>
        <div class="rec"><h3>A fully custom Shopify theme</h3><p>Designed from scratch for your brand and coded as your own theme, with custom sections you can rearrange and edit in the Shopify editor. Nothing looks like a stock template.</p><p class="lv-f"><b>Our Online store package.</b> The best balance of a unique design and easy editing.</p></div>
        <div><h3>Custom features and apps</h3><p>Things no theme offers: product builders, bundles, quizzes, wholesale pricing, custom product pages per collection, or a private app connected to your other tools.</p><p class="lv-f"><b>Added to any option</b> and quoted per feature.</p></div>
        <div><h3>Headless: a fully custom front end</h3><p>Your storefront is built as its own custom site, while Shopify keeps running products, orders and checkout behind it. Complete design freedom.</p><p class="lv-f"><b>For larger brands.</b> Highest cost and more ongoing upkeep, so we only recommend it when it pays off.</p></div>
      </div>
      <p class="callout"><b>Good to know:</b> Shopify controls its checkout. We brand it with your logo, colours and fonts and set up payments, shipping and taxes, but deeper checkout changes need a Shopify Plus plan. If your products aren't allowed on Shopify at all, we build a custom site instead.</p>''')
    + section("included", mist=True)
    + cta_band("Not sure which you need?", "Tell us what you sell and how you work. We'll recommend the right setup at your discovery appointment and explain why.")
)

# ---------------------------------------------------------------- pricing
Y, N = '<span class="y">✓</span>', '<span class="n">—</span>'
rows = [
    ("Price", "$4,500", "$10,000", "$15,000 and up"),
    ("Design", "Up to 5 custom pages", "Custom storefront", "Full design system, unlimited pages"),
    ("Products loaded", N, "Up to 50", "Larger catalogs, over 150 quoted"),
    ("Checkout, payments, shipping and taxes", N, Y, Y),
    ("Email sign-up and contact form", Y, Y, Y),
    ("Reviews and abandoned-cart email", N, Y, Y),
    ("Subscriptions, wholesale or memberships", N, "Add-on", Y),
    ("Control center", N, "Add-on", Y),
    ("Migration from your current site", "Add-on", "Add-on", Y),
    ("Everything in “Included in every build”", Y, Y, Y),
    ("Client dashboard to follow your build", Y, Y, Y),
    ("30 days of fixes after launch", Y, Y, Y),
    ("Estimated timeline*", "About 2 weeks", "About 2 weeks on Shopify", "About 3–6 weeks"),
]
trs = "\n".join(f"            <tr><td>{a}</td><td>{b}</td><td class=\"us\">{c}</td><td>{d}</td></tr>" for a, b, c, d in rows)
pricing = (
    phero("Pricing", "Clear packages and fixed prices, in writing",
          "Pick a package as a starting point or build your own. After your discovery appointment you get a fixed quote and timeline, and the price only changes if you add to the scope.",
          ("50% to start, 50% at launch", "Fixed quote within 48 hours", "Care plans from $350 a month"))
    + section("pricing", mist=False).replace('href="#estimate"', 'href="build-your-own.html"').replace("Build your own package below:", "Build your own package:")
    + band("compare-packages", "Compare packages side by side", "Every package includes the same professional standard. The difference is how much we build.",
           f'''      <div class="scroll" style="background:var(--bg)">
        <table class="stack ctable">
          <thead><tr><th></th><th>Launch site</th><th class="us">Online store</th><th>Custom build</th></tr></thead>
          <tbody>
{trs}
          </tbody>
        </table>
      </div>
      <p class="tl-note muted">*{TL_NOTE} “Add-on” means it can be added to that package; see prices in <a href="build-your-own.html" style="text-decoration:underline">Build your own</a>.</p>''', mist=True)
    + band("how-pricing-works", "How pricing works", "No surprises: here's what you pay, when, and what sits outside our price.",
           '''      <div class="cols3">
        <div><h3>How you pay</h3><ul><li>50% to start, 50% at launch</li><li>Invoices sent and paid through your client dashboard</li><li>Care plans billed monthly, cancel any time</li><li>Extra work after launch is $100 an hour, agreed before we start</li></ul></div>
        <div><h3>What affects your price</h3><ul><li>Number of pages and products</li><li>Shopify or a custom-built site</li><li>Features such as subscriptions, wholesale or a control center</li><li>Content: copywriting, product images, branding</li><li>Moving products and customers from an old site</li></ul></div>
        <div><h3>Paid directly by you</h3><ul><li>Your domain name</li><li>Your Shopify plan or hosting</li><li>Paid apps and third-party tools</li><li>Payment processing fees</li><li>AI usage for AI add-ons</li></ul><p>We list what to expect in your quote, and every account is in your name.</p></div>
      </div>''')
    + cta_band("Want an exact number?", "Use Build your own for a ballpark in a minute, or schedule an appointment for a fixed quote.", mist=True)
)

# ---------------------------------------------------------------- build your own
byo = (
    phero("Build your own", "Build your own package",
          "Choose your platform, set your pages and products, then add only the features you need. You'll see a ballpark price and an estimated timeline as you go.",
          ("Live price as you choose", "Estimated timeline", "Send it to us in one click"), cta=False)
    + section("estimate", mist=False)
    + band("how-estimator", "How it works", "A starting point for your quote, built from our standard rates.",
           '''      <div class="cols3">
        <div><h3>1. Pick your platform</h3><p>Shopify for the fastest launch and easy editing, or custom built for any feature and any industry. Not sure? Pick either and we'll advise at your appointment.</p></div>
        <div><h3>2. Add what you need</h3><p>Set your pages and products, then choose add-ons for design, selling and operations. Tap the i next to any add-on to see exactly what it includes.</p></div>
        <div><h3>3. Send it to us</h3><p>Press “Get a quote for this” and your choices are added to the appointment form. We confirm a fixed quote and timeline in writing after your appointment.</p></div>
      </div>
      <p class="callout"><b>Good to know:</b> the estimate is a ballpark from our standard rates, not a final quote. Catalogs over 150 products, more than 10 warehouse locations and custom features are quoted after your appointment. ''' + TL_NOTE + '</p>', mist=True)
    + cta_band("Prefer a starting package?", "Compare our three packages and Care plans side by side.", second=("See pricing", "pricing.html"))
)

# ---------------------------------------------------------------- process
STAGES = [
    ("Days 1–3", "Discover",
     ["A kickoff appointment on your brand, customers and goals", "We map every page and feature", "We recommend a platform and explain why"],
     ["Your goals, products and examples of sites you like", "Logins for any accounts you already have"],
     ["A fixed quote and timeline in writing", "A checklist of what we need from you", "Access to your client dashboard"]),
    ("Week 1", "Design",
     ["Homepage and key pages designed for desktop and phone", "Brand, logo and images if they're in your package"],
     ["Feedback on the designs", "Your content: product details, photos, text"],
     ["Designs to review on your dashboard", "Two rounds of changes before anything is built"]),
    ("1–5 weeks", "Build",
     ["We code the approved design", "Load products and content", "Connect payments, shipping, email and analytics", "Add-ons and control center built and tested"],
     ["Quick answers to questions", "Approval of the preview"],
     ["A private preview link", "Progress on every page and feature on your dashboard"]),
    ("Final days", "Launch and hand over",
     ["Launch checklist: links, forms, test orders, speed, search and tracking", "Domain connected and site switched on", "Redirects from your old site"],
     ["A final sign-off"],
     ["A recorded walkthrough of editing your site", "Every account handed over in your name", "30 days of fixes included"]),
]
stages = "\n".join(
    f'''        <div class="stage"><div><span class="when">{w}</span><h3>{t}</h3></div><div><h4>What we do</h4><ul>{"".join(f"<li>{x}</li>" for x in a)}</ul></div><div><h4>What we need from you</h4><ul>{"".join(f"<li>{x}</li>" for x in b)}</ul></div><div><h4>What you get</h4><ul>{"".join(f"<li>{x}</li>" for x in c)}</ul></div></div>'''
    for w, t, a, b, c in STAGES)
tl_rows = [("Shopify store", "About 2 weeks"), ("Shopify store with a control center", "About 4–5 weeks"), ("Custom-built site", "About 3–4 weeks"), ("Custom-built site with a control center", "Up to about 6 weeks")]
process = (
    phero("Process", "From first appointment to launch, step by step",
          "The same four stages on every project, each with a date, and every step tracked on your own client dashboard so you always know what's happening and what we need from you.",
          ("Fixed quote within 48 hours", "Two rounds of design changes", "30 days of fixes after launch"))
    + section("process", mist=False)
    + band("stages", "What happens at each stage", "What we do, what we need from you, and what you get at the end of each stage.",
           f'      <div>\n{stages}\n      </div>', mist=True)
    + band("timelines", "How long will it take?", "Most builds finish within 5–6 weeks. As a guide:",
           '''      <div class="scroll" style="background:var(--bg);max-width:760px">
        <table class="stack">
          <thead><tr><th>Build</th><th>Estimated timeline</th></tr></thead>
          <tbody>
''' + "\n".join(f"            <tr><td>{a}</td><td>{b}</td></tr>" for a, b in tl_rows) + f'''
          </tbody>
        </table>
      </div>
      <p class="tl-note muted">{TL_NOTE} Timing also depends on how quickly we receive your content and approvals.</p>''')
    + band("after-launch", "After launch", "Your site is handed over working, and you're never left on your own.",
           '''      <div class="cols3">
        <div><h3>30 days of fixes</h3><p>Anything in the work we built that isn't working as agreed is fixed free for 30 days after launch.</p></div>
        <div><h3>Care and Care Plus</h3><p>Optional monthly plans for updates, backups, monitoring, fixes and edit hours, from $350 a month. Cancel any time. <a href="pricing.html" style="text-decoration:underline">See plans</a>.</p></div>
        <div><h3>Your client dashboard</h3><p>Report glitches, request edits, see your hours left, follow fixes and pay invoices in one place. <a href="dashboard.html?demo" target="_blank" rel="noopener" style="text-decoration:underline">See an example</a>.</p></div>
      </div>''', mist=True)
    + cta_band("Ready to start?", "Schedule your discovery appointment and get a fixed quote and timeline within 48 hours.")
)

# ---------------------------------------------------------------- faq
NEW = {
    "We don't like any of the Shopify templates. What can you do?": "You don't have to use one. We can restyle a premium theme, design and code a fully custom Shopify theme from scratch (our Online store package), add custom features no theme offers, or build a fully custom front end that runs on Shopify behind the scenes. Everything except the last option stays editable in the Shopify editor. See <a href=\"services.html#shopify-themes\" style=\"text-decoration:underline\">the options</a>.",
    "How does payment work?": "50% to start and 50% at launch. Invoices are sent and paid through your client dashboard. Care plans are billed monthly and you can cancel any time.",
    "What isn't included in the price?": "Costs paid directly to other companies: your domain, your Shopify plan or hosting, paid apps and tools, payment processing fees and AI usage for AI add-ons. We list what to expect in your quote.",
    "What if I want changes after the quote?": "Your quote is fixed for the scope we agree. If you want to add something, we quote it in writing first, and nothing extra is billed without your approval.",
    "Can I follow progress during the build?": "Yes. Every project has a client dashboard with your timeline, designs to review, progress on every page and feature, a preview link and messages with our team. <a href=\"dashboard.html?demo\" target=\"_blank\" rel=\"noopener\" style=\"text-decoration:underline\">See an example</a>.",
    "What happens if something breaks after launch?": "For 30 days after launch we fix anything in the work we built for free. After that, Care and Care Plus include fixes for glitches or bugs in our work, or we fix them at $100 an hour. We can't predict glitches or downtime, but we fix problems as quickly as we can. See our <a href=\"https://claude.ai/artifact/MBj3ZtZirV5qPVAcCxwDmQ\" target=\"_blank\" rel=\"noopener\" style=\"text-decoration:underline\">Terms of Service</a>.",
    "Do I need a Care plan?": "No, Care plans are optional and you can cancel any time. They're useful if you want updates, backups, monitoring and a few hours of edits each month without thinking about it.",
}
def q(k):
    if k in NEW:
        return f"<details><summary>{k}</summary><p>{NEW[k]}</p></details>"
    return re.sub(r"^<details[^>]*>", "<details>", FAQ[k])
GROUPS = [
    ("Getting started", ["What platform do you build on?", "We don't like any of the Shopify templates. What can you do?", "Can you redesign my existing site?", "Shopify won't allow my products. Can you still build my store?", "Are there products you won't build for?", "What do you need from me?"]),
    ("Pricing and payment", ["How does payment work?", "What isn't included in the price?", "What if I want changes after the quote?", "Do I need a Care plan?"]),
    ("The build", ["How long will my build take?", "Can I follow progress during the build?", "Will I be able to edit the site myself?", "What is a control center?", "Can you make my product images?"]),
    ("After launch", ["Who owns the site and the accounts?", "What happens if something breaks after launch?", "Do you offer marketing after launch?"]),
]
groups = "\n".join(f'        <h3>{g}</h3><div>{"".join(q(k) for k in ks)}</div>' for g, ks in GROUPS)
used = {k for _, ks in GROUPS for k in ks}
missing = [k for k in FAQ if k not in used]
assert not missing, missing
faq = (
    phero("FAQ", "Questions, answered",
          "Everything clients usually ask before, during and after a build. Don't see yours? Ask in the appointment form and we'll answer within one business day.", cta=False)
    + f'''  <section class="band" id="faq-all">
    <div class="wrap fgroups">
{groups}
    </div>
  </section>
'''
    + cta_band("Still have a question?", "Schedule a free 30-minute appointment by phone, Zoom or whatever suits you.", mist=True, second=("See pricing", "pricing.html"))
)

PAGES = {
    "work.html": ("Work", "Our work: stores and sites we've designed and built", work),
    "services.html": ("Services", "Services: websites, Shopify stores, custom builds, control centers and product images", services),
    "pricing.html": ("Pricing", "Pricing: fixed-price packages and Care plans", pricing),
    "build-your-own.html": ("Build your own", "Build your own package: estimate your price and timeline", byo),
    "process.html": ("Process", "Our process: from first appointment to launch", process),
    "faq.html": ("FAQ", "Frequently asked questions", faq),
}
for fn, (label, title, body) in PAGES.items():
    h = re.sub(r"<title>.*?</title>", f"<title>{title}</title>", head, count=1, flags=re.S)
    h = h.replace(f'<a href="{fn}">{label}</a>', f'<a href="{fn}" aria-current="page">{label}</a>')
    t = tail if fn == "build-your-own.html" else re.sub(r'<a class="mbar".*?</a>\n', "", tail, count=1, flags=re.S)
    page = h + '<main id="top">\n' + body + section("quote") + "\n" + t
    (ROOT / fn).write_text(page)
    print("wrote", fn, len(page))
