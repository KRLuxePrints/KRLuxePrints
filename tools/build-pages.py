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
    a = re.search(r'<section class="band[^"]*" id="faq">', home).start()
    block = home[a:home.index("</section>", a)]
    return {re.sub(r"<.*?>", "", m.group(1)): m.group(0) for m in re.finditer(r"<details[^>]*><summary>(.*?)</summary>.*?</details>", block, re.S)}


def phero(crumb, h1, lede, facts=(), cta=True):
    if "<em>" not in h1 and "<" not in h1:
        w = h1.rsplit(" ", 2)
        h1 = f"{w[0]} <em>{' '.join(w[1:])}</em>" if len(w) == 3 else h1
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
    ("Local business and company websites", ["From $4,500", "About 2 weeks*"],
     "Sites for shops, restaurants, salons, clinics, gyms and trades, plus company sites and portfolios, built to turn visitors into calls, visits and enquiries.",
     ["Up to 5 custom-designed pages, with more available", "Contact or booking form, click-to-call and Google Maps", "Local SEO basics, Google Business Profile and Google Analytics", "A simple editor so you can change text, hours and images yourself"],
     "Local businesses, service companies, new brands and personal brands."),
    ("Shopify stores", ["From $10,000", "About 2 weeks*"],
     "A Shopify store with a custom-designed theme, not a stock template, set up and ready to take orders.",
     ["Custom storefront design, coded as your own Shopify theme", "Up to 50 products loaded and organised", "Checkout, payments, shipping and taxes set up and tested", "Reviews, email capture and abandoned-cart email", "Everything stays editable in the Shopify editor"],
     "Product brands of any size that want Shopify's reliable checkout with a design of their own."),
    ("Fully custom sites", ["From $15,000", "About 3–4 weeks*"],
     "Hand-coded sites and web apps for when a template or platform can't do what you need.",
     ["Unlimited pages and a full design system", "Any feature: bookings, portals, calculators, custom product builders", "Connections to the tools you already use", "A simple content editor for your pages, products and blog", "A basic view-only order list (add a control center to run orders, payments, financials, shipping and stock in one place)"],
     "Businesses with unusual features, larger catalogs or plans a platform can't support."),
    ("Industries platforms won't host", ["Quoted with a custom build"],
     "Some legal products are restricted by Shopify and similar platforms, or by their payment providers. We build on a platform that accepts your category.",
     ["A platform and payment provider that support your products", "Site set up to meet their rules from day one", "The same design and features as any other build"],
     "Legal businesses in regulated or restricted categories. We don't help hide products from a platform's or payment provider's rules."),
    ("Control centers", ["+$7,500", "Adds 2–3 weeks*"],
     "An all-in-one private dashboard on your own site to run the whole business day to day, built around how your team works.",
     ["Orders and cancellations, payments and full financials", "Customers, stock levels and a sales overview", "Live shipping rates and one-click labels, including international", "Label and packing-slip printing", "2 logins included (1 admin, 1 staff), more available", "Add-ons: inventory, warehouses and 3PLs, delayed-order alerts and AI tools"],
     "Stores outgrowing spreadsheets, or running several stores, warehouses or a packing team. On Shopify, most stores don't need one."),
    ("Product images", ["From $800 for 10 images"],
     "Clean, consistent product images that make your catalog look premium on every page and ad.",
     ["AI-generated images by default, matched to your real products", "Prefer real photos? Send us your products and we photograph them", "White-background, lifestyle and mockup images", "Sized for product pages, collections and ads; extra images $75 each"],
     "Catalogs with mixed or missing photos, and new products launching before samples are photographed."),
]
svc_cards = "\n".join(
    f'''        <article class="dcard"><h3>{t}</h3><div class="meta">{"".join(f"<span>{m}</span>" for m in meta)}</div><p>{d}</p><ul>{"".join(f"<li>{x}</li>" for x in pts)}</ul><p class="for"><b>Best for:</b> {fit}</p></article>'''
    for t, meta, d, pts, fit in SVCD)
LEVELS = '''      <div class="levels">
        <div><h3>Restyle a premium theme</h3><p>We start from a quality paid theme and make it yours: colours, fonts, imagery, page layouts and sections rearranged around your products.</p><p class="lv-f"><b>Good for:</b> tight budgets and fast launches. The underlying layout can still feel familiar.</p></div>
        <div class="rec"><h3>A fully custom Shopify theme</h3><p>Designed from scratch for your brand and coded as your own theme, with custom sections you can rearrange and edit in the Shopify editor. Nothing looks like a stock template.</p><p class="lv-f"><b>Our Online store package.</b> The best balance of a unique design and easy editing.</p></div>
        <div><h3>Custom features and apps</h3><p>Things no theme offers: product builders, bundles, quizzes, wholesale pricing, custom product pages per collection, or a private app connected to your other tools.</p><p class="lv-f"><b>Added to any option</b> and quoted per feature.</p></div>
        <div><h3>Headless: a fully custom front end</h3><p>Your storefront is built as its own custom site, while Shopify keeps running products, orders and checkout behind it. Complete design freedom.</p><p class="lv-f"><b>For larger brands.</b> Highest cost and more ongoing upkeep, so we only recommend it when it pays off.</p></div>
      </div>
      <p class="callout"><b>Good to know:</b> Shopify controls its checkout. We brand it with your logo, colours and fonts and set up payments, shipping and taxes, but deeper checkout changes need a Shopify Plus plan. If your products aren't allowed on Shopify at all, we build a custom site instead.</p>'''

IND_BAND = band("industries", "Built for your industry", "Pick yours for what we build, what usually goes wrong elsewhere, and how we handle it.",
           '''      <div class="ind-links">
        <a href="custom-shopify-themes.html"><b>Custom Shopify themes</b><span>For brands that don't like any stock theme.</span></a>
        <a href="restricted-products.html"><b>Restricted products</b><span>Legal products the big platforms won't host.</span></a>
        <a href="health-wellness-brands.html"><b>Health and wellness</b><span>Supplements, skincare and wellness brands.</span></a>
        <a href="wholesale-b2b.html"><b>Wholesale and B2B</b><span>Sell to shops and distributors from one store.</span></a>
      </div>''', mist=True)

services = (
    phero("Services", "Everything your business needs online, built properly",
          "Start with one piece or have us set up the whole business: the site, the store, a control center to run it and the images to sell it. Every build is designed for your brand and handed over working.",
          ("Local business sites", "Shopify stores", "Fully custom builds", "Control centers", "Product images"))
    + section("services", mist=False)
    + band("services-detail", "What each service includes", "Prices are starting points for a typical project. Your quote is fixed in writing after your discovery appointment.",
           f'      <div class="dgrid">\n{svc_cards}\n      </div>\n      <p class="tl-note muted">*{TL_NOTE}</p>', mist=True)
    + band("shopify-themes", "Don't like any of the Shopify templates?",
           "You don't have to settle for a stock theme. Here's how far we can take a Shopify store, from a restyle to a completely custom front end, and what each option means for cost and flexibility.",
           LEVELS)
    + section("included", mist=False)
    + section("compare", mist=True)
    + cta_band("Not sure which you need?", "Tell us what you sell and how you work. We'll recommend the right setup at your discovery appointment and explain why.", mist=True)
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
          <thead><tr><th></th><th>Launch site</th><th class="us">Online store<span class="pop">Most popular</span></th><th>Custom build</th></tr></thead>
          <tbody>
{trs}
          </tbody>
        </table>
      </div>
      <p class="tl-note muted">*{TL_NOTE} “Add-on” means it can be added to that package; see prices in <a href="build-your-own.html" style="text-decoration:underline">Build your own</a>.</p>''', mist=True)
    + band("how-pricing-works", "How pricing works", "No surprises: here's what you pay, when, and what sits outside our price.",
           '''      <div class="cols3">
        <div><h3>How you pay</h3><ul><li>50% to start, 50% at launch</li><li>Every invoice sent, paid and tracked on your <a href="client-dashboard.html" style="text-decoration:underline">client dashboard</a></li><li>Care plans billed monthly, cancel any time</li><li>Without a Care plan, work after launch is charged at an hourly fee, agreed before we start</li></ul></div>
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
TL_BAND = band("timelines", "How long will it take?", "Most builds finish within 5–6 weeks. As a guide:",
           '''      <div class="scroll" style="background:var(--bg);max-width:760px">
        <table class="stack">
          <thead><tr><th>Build</th><th>Estimated timeline</th></tr></thead>
          <tbody>
''' + "\n".join(f"            <tr><td>{a}</td><td>{b}</td></tr>" for a, b in tl_rows) + f'''
          </tbody>
        </table>
      </div>
      <p class="tl-note muted">{TL_NOTE} Timing also depends on how quickly we receive your content and approvals.</p>''')

process = (
    phero("Process", "From first appointment to launch, step by step",
          "The same four stages on every project, each with a date, and every step tracked on your own client dashboard so you always know what's happening and what we need from you.",
          ("Fixed quote within 48 hours", "Two rounds of design changes", "30 days of fixes after launch"))
    + section("process", mist=False)
    + band("stages", "What happens at each stage", "What we do, what we need from you, and what you get at the end of each stage.",
           f'      <div>\n{stages}\n      </div>', mist=True)
    + band("after-launch", "After launch", "Your site is handed over working, and you're never left on your own.",
           '''      <div class="cols3">
        <div><h3>30 days of fixes</h3><p>Anything in the work we built that isn't working as agreed is fixed free for 30 days after launch.</p></div>
        <div><h3>Care and Care Plus</h3><p>Optional monthly plans for updates, backups, monitoring, fixes and edit hours, from $350 a month. Cancel any time. <a href="pricing.html" style="text-decoration:underline">See plans</a>.</p></div>
        <div><h3>Your client dashboard</h3><p>Report bugs and glitches, request edits, see everything we work on or fix, and pay invoices in one place. <a href="client-dashboard.html" style="text-decoration:underline">How it works</a>.</p></div>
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
    "What happens if something breaks after launch?": "For 30 days after launch we fix anything in the work we built for free. After that, Care and Care Plus include fixes for glitches or bugs in our work, or we fix them for an hourly fee. We can't predict glitches or downtime, but we fix problems as quickly as we can. See our <a href=\"terms.html\" target=\"_blank\" rel=\"noopener\" style=\"text-decoration:underline\">Terms of Service</a>.",
    "Do I need a Care plan?": "No, Care plans are optional and you can cancel any time. They're useful if you want updates, backups, monitoring and a few hours of edits each month without thinking about it.",
}
def q(k):
    if k in NEW:
        return f"<details><summary>{k}</summary><p>{NEW[k]}</p></details>"
    return re.sub(r"^<details[^>]*>", "<details>", FAQ[k])
GROUPS = [
    ("Getting started", ["What platform do you build on?", "Do you build for local businesses without an online store?", "We don't like any of the Shopify templates. What can you do?", "Can you redesign my existing site?", "Shopify won't allow my products. Can you still build my store?", "Are there products you won't build for?", "What do you need from me?"]),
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


# ---------------------------------------------------------------- case studies
# One page per project in CASES. The gallery uses the same screenshots and page viewer as the homepage,
# so the project must also be in WORK (index.html) with the same position (w = its index there).
# Check the wording with each client before publishing.
CASES = {
    "case-vyal.html": dict(
        w=0, name="Vyal", url="https://vyalcases.com/",
        h1="Vyal: launching a premium travel case on Shopify",
        lede="Vyal makes a slim, hard-shell travel case for vials and daily medication, with a removable ice pack and a built-in temperature display. We designed and built their Shopify store to launch the product, take pre-orders and open up wholesale.",
        facts=("Shopify store", "Product launch with pre-orders", "Wholesale enquiries", "6 pages designed"),
        needs=[
            ("A brand that feels premium", "A product people carry every day needed to look as considered as a fashion accessory, not a medical supply."),
            ("Show what fits inside", "Shoppers need to see at a glance that their vials, pens and pill bottles fit, and how the ice pack and temperature display work."),
            ("Sell before stock lands", "The launch had to take orders straight away, while being clear about when they'd ship."),
            ("Open a second channel", "Clinics, pharmacies, gyms and stores needed a simple way to ask about wholesale pricing."),
        ],
        built=[
            ("Homepage", "A full-bleed black and white hero with the brand mark and the line “Carry with confidence”, three quick benefits, and an announcement bar for free U.S. shipping and 10% off a first order."),
            ("Shop and product page", "A photo gallery showing the case open and in use, a pre-order badge with the shipping window, Shop Pay, a clear “What’s inside” list, and shipping and returns in plain words."),
            ("Our story", "The reason the brand exists, written to build trust before someone buys."),
            ("Wholesale", "An enquiry page for clinics, pharmacies, gyms and stores, asking for business name, location and expected volume."),
            ("FAQ", "Answers to the questions that stop a sale: what fits, how cold it stays, shipping and returns."),
            ("Built for phones", "Every page designed for the phone first, where most of Vyal's shoppers arrive."),
        ],
    ),
}
case_pages = {}
for fn, c in CASES.items():
    w = c["w"]
    work_html = home  # the gallery reads WORK from the shared script
    gallery = re.search(r'img: "vyal",[^\n]*?pages: \[(.*?)\]\]', home)
    pages = re.findall(r'\["(\w+)", "([^"]+)"\]', gallery.group(1) + "]") if gallery else []
    img = re.search(r'name: "%s".*?img: "(\w+)"' % c["name"], home).group(1)
    thumbs = "".join(f'<button type="button" data-w="{w}" data-p="{k}"><img src="img/{img}-{k}-t.jpg" alt="" loading="lazy"><span>{t}</span></button>' for k, t in pages)
    body = (
        phero(f'<a href="work.html">Work</a> / {c["name"]}', c["h1"], c["lede"], c["facts"])
        + band("needs", "What they needed", "The goals we designed and built around.",
               '      <div class="cols3" style="grid-template-columns:repeat(2,minmax(0,1fr))">' + "".join(f"<div><h3>{t}</h3><p>{d}</p></div>" for t, d in c["needs"]) + "</div>", mist=True)
        + band("built", "What we built", f'Open any page to see it on desktop and on a phone. <a href="{c["url"]}" target="_blank" rel="noopener" style="text-decoration:underline">Visit the live site</a>.',
               f'      <div class="thumbs case-thumbs">{thumbs}</div>\n      <div class="dgrid" style="margin-top:28px">' + "".join(f'<article class="dcard"><h3>{t}</h3><p>{d}</p></article>' for t, d in c["built"]) + "</div>")
        + "\n" + dialog() + "\n"
        + cta_band(f"Want results like {c['name']}?", "Tell us about your product and we'll show you what we'd build at a free 30-minute appointment.", mist=True, second=("See more work", "work.html"))
    )
    case_pages[fn] = (None, f"{c['name']} case study: {c['h1'].split(': ', 1)[-1]}", body, {})

# ---------------------------------------------------------------- industry pages
def industry(crumb, h1, lede, facts, why_h, why_lede, why, build_h, build, note, extra=""):
    return (
        phero(crumb, h1, lede, facts)
        + band("why", why_h, why_lede, '      <div class="cols3">' + "".join(f"<div><h3>{t}</h3><p>{d}</p></div>" for t, d in why) + "</div>", mist=True)
        + band("what", build_h, "Every build includes our full professional standard, a client dashboard to follow progress, and 30 days of fixes after launch.",
               '      <div class="dgrid">' + "".join(f'<article class="dcard"><h3>{t}</h3><ul>{"".join(f"<li>{x}</li>" for x in pts)}</ul></article>' for t, pts in build) + f'</div>\n      <p class="callout">{note}</p>')
        + extra
        + cta_band("Let's talk about your store", "Book a free 30-minute appointment. We'll tell you honestly what we'd build and what it would cost.", mist=not extra)
    )

INDUSTRY = {
    "custom-shopify-themes.html": ("Custom Shopify themes", industry(
        "Custom Shopify themes", "Custom Shopify themes, designed from scratch",
        "Don't like any of the stock themes? You don't have to use one. We design your store around your brand and code it as your own Shopify theme, so it looks like no one else's and stays easy to edit.",
        ("Designed from scratch", "Editable in the Shopify editor", "About 2 weeks*"),
        "Why brands move off stock themes", "Themes are a fine start. These are the signs you've outgrown one.",
        [("You look like everyone else", "Thousands of stores share the same theme, so your store blends in with competitors using it."),
         ("You're fighting the layout", "Your products need a page the theme can't do, so you stack apps and workarounds to get close."),
         ("It's getting slow", "Unused theme features and extra apps add code to every page, and speed affects sales and search.")],
        "What you get",
        [("Design", ["Homepage, collection, product and content pages designed for your brand", "Desktop and phone designs, with two rounds of changes", "A design system so new pages stay consistent"]),
         ("Your own theme", ["Coded on Shopify's Online Store 2.0", "Custom sections you can add, move and edit yourself", "Only the code your store needs"]),
         ("Store setup", ["Products loaded and organised", "Checkout, payments, shipping and taxes set up and tested", "Reviews, email capture and abandoned-cart email"]),
         ("Handover", ["A recorded walkthrough of editing your store", "Every account in your name", "30 days of fixes after launch"])],
        "<b>Good to know:</b> Shopify controls its checkout. We brand it with your logo, colours and fonts, but deeper checkout changes need Shopify Plus. *Timelines are estimates and depend on our queue and how complex your store is.",
        band("options", "How far can we take it?", "From a restyle to a fully custom front end, here's every option and what it means for cost and flexibility.", LEVELS))),
    "restricted-products.html": ("Restricted products", industry(
        "Restricted products", "Online stores for products the big platforms restrict",
        "Some legal products aren't allowed on Shopify and similar platforms, or by their payment providers. We build your store on a platform and payment setup that accept your category, so you can sell with confidence.",
        ("Legal businesses only", "Platforms that accept your category", "Set up to meet the rules from day one"),
        "Why this needs a different setup", "Getting it wrong can mean a frozen account and lost sales overnight.",
        [("Platform rules", "Shopify and other hosted platforms list product types they don't allow. Stores that break these rules can be shut down."),
         ("Payment providers", "Card processors have their own lists. Some categories need a specialist (often called high-risk) merchant account."),
         ("Extra requirements", "Some products need age checks, disclaimers, shipping limits by state or country, or specific labelling on the site.")],
        "What we build",
        [("The right platform", ["WooCommerce or a fully custom store, depending on your needs", "Hosting that permits your category", "A simple editor for products, pages and prices"]),
         ("Payments that stay on", ["Connected to a payment provider that supports your products", "Checkout set up to their requirements", "Backup payment options where possible"]),
         ("Built-in compliance pages", ["Terms, privacy, shipping and returns pages", "Disclaimers and age checks where your category needs them", "Shipping restrictions by location"]),
         ("Everything else", ["A custom design, built for phones", "A control center for orders, stock and labels, if you need one", "Product images and copy, if you need them"])],
        "<b>Please note:</b> we build for legal businesses only, and we don't help hide products from a platform's or payment provider's rules. We're not lawyers: you're responsible for making sure your products and claims are legal where you sell, and we're happy to work with your legal advisor."),
    ),
    "health-wellness-brands.html": ("Health and wellness brands", industry(
        "Health and wellness brands", "Stores for health and wellness brands",
        "Supplements, skincare, wellness products and accessories. We build stores that earn trust, explain your products clearly and turn first orders into repeat customers.",
        ("Subscriptions", "Bundles and quizzes", "Trust-building product pages"),
        "What wellness shoppers need to see", "People are careful about what they put in and on their bodies. Your store has to answer their questions before they ask.",
        [("Proof and detail", "Ingredients, dosages, how to use it, and test results or certificates where you have them, laid out clearly."),
         ("A reason to come back", "Most wellness products are bought again and again, so subscriptions and reminders matter more than one big sale."),
         ("Help choosing", "A range of products can overwhelm. Bundles, routines and quizzes guide people to the right one.")],
        "What we build",
        [("Product pages that build trust", ["Ingredients, usage and FAQs on every product", "Space for lab results and certificates", "Reviews with photos"]),
         ("Repeat orders", ["Subscribe-and-save subscriptions", "Bundles and routines", "Email capture and abandoned-cart email"]),
         ("Guidance", ["Product-finder quiz", "Education pages or a blog", "Comparison tables across your range"]),
         ("Launch-ready content", ["AI or real product images", "Copywriting, if you need it", "Policy pages for shipping and returns"])],
        "<b>About product claims:</b> we don't write medical or health claims for you. You approve all product wording, and claims must follow the rules where you sell. If a platform restricts your products, see <a href=\"restricted-products.html\" style=\"text-decoration:underline\">stores for restricted products</a>."),
    ),
    "wholesale-b2b.html": ("Wholesale and B2B", industry(
        "Wholesale and B2B", "Stores with wholesale built in",
        "Sell to shops, clinics, gyms and distributors from the same store as your customers, with wholesale prices, minimum orders and invoices handled for you.",
        ("Wholesale applications", "Separate price lists", "Invoices and terms"),
        "Why wholesale outgrows email and spreadsheets", "A few accounts are easy to manage by hand. Twenty are not.",
        [("Orders by email get missed", "Wholesale orders sent by email or text are easy to lose, and slow to turn into invoices and shipments."),
         ("Prices get mixed up", "Different accounts need different prices, minimums and payment terms, and customers shouldn't see them."),
         ("Stock is shared", "Retail and wholesale draw from the same stock, so both need to update the same numbers.")],
        "What we build",
        [("Wholesale portal", ["An application form for new accounts, approved by you", "Approved buyers log in to see their prices", "Quick reorder of past orders"]),
         ("Pricing and rules", ["Price lists per account or group", "Minimum order quantities and amounts", "Payment on invoice with terms, where you allow it"]),
         ("Operations", ["One stock count across retail and wholesale", "Control center for orders, labels and packing", "Warehouses and 3PL routing"]),
         ("On Shopify or custom", ["Shopify Plus includes B2B features; on other plans we use proven wholesale apps", "Fully custom wholesale portals when you need more", "Your current price list moved across"])],
        "<b>Good to know:</b> Shopify's built-in B2B features need a Shopify Plus plan. On other Shopify plans we set up wholesale with an app, or build it into a custom site. We'll recommend the right route at your appointment."),
    ),
}

# ---------------------------------------------------------------- privacy policy
PRIV = [
    ("Who we are", "<span class=\"brand\">KRWebWorks</span> designs and builds websites and online stores. This policy explains what personal information we collect through this website and our client tools, why, and your choices. If you have questions, contact us at <span data-email>the email address on our contact form</span>."),
    ("What we collect", "<ul><li><b>When you request an appointment:</b> your name, email, phone number (optional), how you'd like to meet, the time you picked, your current website, and what you tell us about your project.</li><li><b>When you accept a quote:</b> your name and email. Payments are handled by Stripe; we never see or store your full card number.</li><li><b>When you're a client:</b> your login email, messages, requests, files you upload, your onboarding answers, and billing records for your project.</li><li><b>When you leave a review:</b> your name, role, review and email. We only publish your name, role and review, and only with your permission.</li><li><b>Analytics:</b> if you accept cookies, Google Analytics and the Meta Pixel collect information about how you use the site, such as pages viewed and your approximate location. They don't load until you accept.</li></ul>"),
    ("How we use it", "<ul><li>To reply to you, book appointments and send quotes.</li><li>To build your project, run your client dashboard and provide support.</li><li>To send invoices and take payments.</li><li>To show approved reviews on our website.</li><li>With your consent, to understand which pages and adverts bring visitors, so we can improve them.</li></ul>We don't sell your personal information."),
    ("Who we share it with", "We use trusted providers to run our business, and they only process your information for us: Supabase (database, logins and file storage), Stripe (payments and invoices), Resend (email), our website host, and, if you accept cookies, Google and Meta (analytics). We may also share information if the law requires it."),
    ("How long we keep it", "Appointment requests that don't become projects are deleted within 24 months. Client project records are kept for as long as you're a client and for up to 7 years after, to meet tax and accounting rules. Reviews stay published until you ask us to remove them."),
    ("Your choices and rights", "You can ask us to see, correct or delete the personal information we hold about you, or to stop using it for a purpose, by contacting us. Depending on where you live (for example the EU, the UK or California) you may have further rights under local law, and you can complain to your local data protection authority. You can change your cookie choice at any time with the “Cookie settings” link in the footer."),
    ("Security", "Client information is protected by logins and database rules that only let each client see their own project. Payments happen on Stripe's secure pages. No system is perfectly secure, but we work to protect your information and will tell you promptly if a problem affects you."),
    ("Children", "Our services are for businesses and are not directed at children under 16. We don't knowingly collect their information."),
    ("Changes", "If we change this policy, we'll update the date at the top. Significant changes will be announced on this page."),
]
privacy = (
    phero("Privacy policy", "Privacy policy", "Last updated December 9, 2026. In plain words: what we collect, why, who helps us, and your choices.", cta=False)
    + '  <section class="band"><div class="wrap legal-text">' + "".join(f"<h2>{t}</h2><div>{d}</div>" for t, d in PRIV) + "</div></section>\n"
)

# ---------------------------------------------------------------- terms of service
# Written from the studio's reviewed draft. Have a lawyer check it; change the wording here and rerun this script.
TERMS = [
    ("1. Services and scope", "<ol><li><b>The quote defines the work.</b> We build only what your quote lists: pages, products, add-ons, platform and price.</li><li><b>The website estimator is a ballpark.</b> Prices shown on our website estimator are estimates. Your written quote, sent after your discovery appointment, is the price that applies.</li><li><b>Quoted items.</b> Items marked “quoted” (such as custom features or catalogs over 150 products) are priced separately and added to your quote in writing before work on them begins.</li><li><b>Anything not in the quote</b> is extra work, handled as a change request (section 4).</li></ol>"),
    ("2. Fees, deposits and payment", "<ol><li><b>50% deposit</b> is due when you accept the quote. Work starts once the deposit is paid.</li><li><b>50% balance</b> is due on delivery, before the site goes live or the domain is switched over.</li><li><b>Deposits are non-refundable</b> once work has started, because they cover time already booked and spent.</li><li><b>Late payments:</b> invoices unpaid after 14 days may pause work. We may also hold the launch, or take down sites and tools we host, until the balance is paid.</li><li><b>Extra work</b> outside the quote is billed at our hourly rate shown in your quote, or at a fixed price we agree in writing first.</li><li>Prices are in US dollars and exclude any taxes, which you pay where they apply.</li></ol>"),
    ("3. Your responsibilities", "<ol><li><b>Access:</b> give us access to the accounts the project needs (Shopify, domain and DNS, hosting, payment, shipping, email and any 3PL) within 5 business days of asking.</li><li><b>Content:</b> supply accurate product details, prices, business information and any logos, text or photos you want used. You confirm you have the right to use everything you send us.</li><li><b>Approvals:</b> review and reply to drafts within 5 business days. Silence for 10 business days after a final review counts as approval.</li><li><b>Accounts stay yours:</b> third-party accounts are opened in your name and paid by you. Keep your own passwords safe and tell us if a login should be removed.</li><li><b>Final checks:</b> before launch, check prices, policies, taxes and shipping settings. You are responsible for what your store sells and charges.</li></ol>"),
    ("4. Timelines, revisions and changes", "<ol><li><b>Timelines are estimates.</b> The timeline in your quote starts once we have the deposit, account access and the content we need. Delays in any of those move the timeline by at least the same amount.</li><li><b>Revisions:</b> each stage includes 2 rounds of revisions. A round is one combined list of changes sent together.</li><li><b>Change requests:</b> anything outside the agreed scope (new pages, new add-ons, new features or a change of platform) is a change request. We will quote it in writing before starting. Approved changes may move the launch date.</li><li><b>Paused projects:</b> if we can't get a reply from you for 30 days, we may pause the project. Restarting may need a new start date, and fees for work already done stay due.</li></ol>"),
    ("5. Third-party services and running costs", "<ol><li>Your website relies on services we don't own, such as Shopify, hosting providers, domain registrars, payment processors, shipping carriers, 3PLs, email services, apps and AI providers.</li><li><b>You pay them directly.</b> Their subscription, usage and transaction fees are billed to your own accounts and are not part of our fees, unless your quote says otherwise.</li><li><b>Their rules apply.</b> Each service has its own terms, prices and limits, which they can change at any time. We aren't responsible for their outages, price changes, policy changes, account suspensions or discontinued features.</li><li>If a third-party change means part of your site needs rework, we will quote that work separately, or cover it under your Care plan where the plan includes it.</li></ol>"),
    ("6. Ownership and portfolio rights", "<ol><li><b>Once paid in full, you own your site.</b> That covers the design, the content we write for you, product images we create for you and the custom code made only for your project.</li><li><b>Until then, we own it.</b> Before final payment you may use work in progress only to review it. We may take down or withhold work while payment is overdue.</li><li><b>Our tools stay ours.</b> We keep ownership of our own reusable code, templates, components and know-how. You get a permanent, non-exclusive licence to use them as part of your site.</li><li><b>Third-party items</b> (themes, apps, fonts, stock images, plugins) stay owned by their makers and are used under their own licences.</li><li><b>Portfolio:</b> we may show your site, its name and screenshots in our portfolio and marketing. Tell us in writing if you'd rather we didn't, and we'll keep it private.</li></ol>"),
    ("7. AI-generated content and product images", "<ol><li><b>Product images are AI-generated by default</b>, unless you send us your products to photograph. AI images are made to look like your products, but colours, sizes, labels and small details may differ from the real item.</li><li><b>You approve them before use.</b> Check every image and every piece of written copy before it goes live. You are responsible for making sure what your site shows and says matches what you sell.</li><li><b>AI add-ons can make mistakes.</b> AI order checks, AI customer service and the AI team assistant help your staff but don't replace their judgement. Review AI suggestions before acting on anything important, such as refunds, cancellations or replies about health, legal or safety matters.</li><li>AI usage fees from AI providers are billed to your own account (see section 5).</li></ol>"),
    ("8. Support, Care and Care Plus", "<ol><li><b>30 days of support</b> are included after launch, for fixing anything we built that doesn't work as agreed.</li><li><b>After that, care plans are optional:</b><ul><li><b>Care, $350/month:</b> updates, daily backups, uptime monitoring, fixes for glitches or bugs found in the work we built, 3 hours of edits a month, replies within 1 business day (same day for anything stopping orders).</li><li><b>Care Plus, $650/month:</b> everything in Care, plus monitoring of labels, printers, tracking emails and AI add-ons with fixes as soon as we're alerted (physical printer problems and carrier outages are outside our control), 6 hours of edits a month, a monthly report (uptime, issues caught and fixed, site speed and recommendations) and same-day replies on business days.</li></ul></li><li>Unused hours don't roll over. Work beyond your plan's hours is billed at our hourly rate, with your approval first.</li><li>Plans are billed monthly in advance and can be changed or cancelled any time from your client dashboard. A cancelled plan stays active until the end of the month already paid for. Fees already paid aren't refunded.</li><li>Without a care plan, support after the first 30 days is billed at our hourly rate.</li></ol>"),
    ("9. Warranties and limitation of liability", "<ol><li><b>What we promise:</b> we will do the work with reasonable skill and care, and the site will work as agreed in your quote at launch.</li><li><b>No guarantee of uptime or sales.</b> Websites can go down, glitch or have errors, including because of hosting, apps, carriers, AI providers or other third parties. We can't predict when glitches or downtime will happen. We fix problems as fast as we can, but we don't promise the site will always be available or error-free, or that it will bring any level of traffic, orders or revenue.</li><li><b>Lost orders and sales.</b> We are not responsible for lost orders, lost sales, lost profits, lost data or any other indirect or consequential loss caused by downtime, glitches, errors, security incidents or third-party failures, however they happen.</li><li><b>Liability cap.</b> Our total liability for any claim connected with this agreement is limited to the fees you paid us in the 3 months before the claim arose (for a build, the fees paid for that build).</li><li>Nothing in these terms limits liability that can't be limited by law.</li></ol>"),
    ("10. Your business and compliance", "<ol><li>You are responsible for your products, prices, claims, taxes, shipping and how you run your business, including following the laws and platform rules that apply to it.</li><li><b>Policies:</b> legal pages we provide are templates to get you started, not legal advice. Have them checked by a lawyer, especially if you sell regulated products (such as supplements, peptides, health, age-restricted or hazardous goods).</li><li>We may refuse or stop work for any business or content we believe is unlawful or harmful.</li><li><b>Indemnity:</b> you agree to cover our reasonable costs and losses if a claim is made against us because of your products, your content, your business practices or your breach of these terms.</li></ol>"),
    ("11. Confidentiality, ending the agreement and general terms", "<ol><li><b>Confidentiality:</b> we keep your logins, customer data and business information private and use them only for your project. You keep our pricing and non-public work private too.</li><li><b>Ending a build:</b> either side can end a build with written notice. You pay for work done up to that point; the deposit is not refunded once work has started. We may end the agreement straight away if a payment is more than 30 days late or if these terms are seriously broken.</li><li><b>On ending,</b> we hand over the work you've paid for and remove our access when you ask.</li><li><b>Whole agreement:</b> these terms and your quote are the whole agreement. If they conflict, the quote wins. Changes must be in writing and agreed by both sides.</li><li><b>Law:</b> these terms are governed by the laws of the State of New Jersey, and disputes go to the state or federal courts located in New Jersey.</li><li>If any part of these terms can't be enforced, the rest still applies.</li></ol>"),
    ("12. Agreeing to these terms", "You agree to these terms when you accept your quote (online or in writing) or pay your deposit. Questions? Contact us at <span data-email>the email address on our contact form</span> before you accept."),
]
terms = (
    phero("Terms of Service", "Terms of Service", "Last updated December 10, 2026. These terms apply to every website, store, control center and care plan that <span class=\"brand\">KRWebWorks</span> (“we”, “us”) builds or runs for a client (“you”). Each project also has a written quote; the quote and these terms together form the agreement.", cta=False)
    + '  <section class="band"><div class="wrap legal-text">' + "".join(f"<h2>{t}</h2><div>{d}</div>" for t, d in TERMS) + "</div></section>\n"
)

# ---------------------------------------------------------------- app pages (quote, onboarding, review)
PARTS = ROOT / "tools" / "parts"
IND_CARDS = [
    ("Restricted products", "restricted-products.html", ["Platforms that accept you", "Payments that stay on"],
     "Shopify and many payment providers refuse some legal products, and a store on the wrong setup can be shut down overnight. We build yours on a platform and payment setup that accept your category from day one.",
     ["WooCommerce or a fully custom store on hosting that permits your products", "A payment provider that supports your category, with backups where possible", "Age checks, disclaimers and shipping limits where your category needs them"],
     "Legal products the big platforms won't host or that card processors flag."),
    ("Health and wellness", "health-wellness-brands.html", ["Subscriptions", "Trust-building pages"],
     "Wellness shoppers read everything before they buy, and the best customers buy again every month. We build stores that answer their questions up front and make the second order automatic.",
     ["Product pages with ingredients, usage, FAQs and space for lab results", "Subscribe-and-save, bundles and routines for repeat orders", "Product-finder quizzes and education pages to guide new customers"],
     "Supplements, skincare, wellness products and accessories."),
    ("Wholesale and B2B", "wholesale-b2b.html", ["Wholesale portal", "One stock count"],
     "Wholesale orders by email and spreadsheet get missed, mispriced and slow to ship. We put your trade customers on the same store as retail, with their own prices, minimums and invoices.",
     ["An application form, with approved buyers logging in to see their prices", "Price lists per account, minimum orders and payment on invoice", "Retail and wholesale drawing from the same stock numbers"],
     "Brands selling to shops, clinics, gyms and distributors."),
    ("Custom Shopify themes", "custom-shopify-themes.html", ["Designed from scratch", "Editable in Shopify"],
     "Thousands of stores share the same stock themes. We design your store around your brand and code it as your own Shopify theme, so it looks like no one else's and stays easy to edit.",
     ["Homepage, collection and product pages designed for your products", "Custom sections you can add, move and edit in the Shopify editor", "Only the code your store needs, so pages stay fast"],
     "Brands on Shopify who don't like any of the templates."),
]
ARROW = '<svg aria-hidden="true"><use href="#arrow"/></svg>'


def _card(t, meta, d, inner):
    tags = "".join(f"<span>{m}</span>" for m in meta)
    return f'        <article class="dcard"><h3>{t}</h3><div class="meta">{tags}</div><p>{d}</p>{inner}</article>'


ind_cards = "\n".join(
    _card(t, meta, d,
          "<ul>" + "".join(f"<li>{x}</li>" for x in pts) + "</ul>"
          + f'<p class="for"><b>Best for:</b> {fit}</p><a class="more" href="{href}">See how we build it {ARROW}</a>')
    for t, href, meta, d, pts, fit in IND_CARDS)
ALSO = ["Apparel and accessories", "Beauty and cosmetics", "Food and drink", "Home and lifestyle", "Fitness and sports", "Pet products", "Jewelry", "Art and prints", "Professional services", "Real estate", "Events and venues"]


def cols3(items):
    return '      <div class="cols3">\n' + "\n".join(f"        <div><h3>{t}</h3><p>{d}</p></div>" for t, d in items) + "\n      </div>"


industries = (
    phero("Industries we serve", "Sites and stores built for how your industry works",
          "A store that sells supplements, a store that sells to distributors and a store for products the big platforms won't host all need different things. We build around the rules, customers and buying habits of your industry, so your store works from the first order. The same goes for local businesses: a restaurant, a salon and a plumber each need customers to find, call or book them in a different way.",
          ("Restricted products", "Health and wellness", "Wholesale and B2B", "Custom Shopify themes", "Local businesses"))
    + band("industries", "The stores we build most often", "Each one has its own page with exactly what we build and why. Here's the short version.",
           f'      <div class="dgrid">\n{ind_cards}\n      </div>')
    + band("local", "Local businesses, <em>no online store needed</em>", "If customers visit, call or book you, your site's job is to get them through the door. We build it around that: your hours, where you are, one tap to call and an easy way to enquire or book. Most local businesses start with our Launch site package.",
           cols3([("Restaurants, cafés and shops", "Opening hours, a map and directions, your menu or what's in store, and a click-to-call button on every page."),
                  ("Salons, clinics, gyms and studios", "Services and prices laid out clearly, staff or class details, and an enquiry or booking form so new clients can reach you any time."),
                  ("Trades and home services", "The areas you cover, the jobs you do and photos of your work, with a quote request form and click-to-call for jobs that can't wait.")])
           + '\n      <p class="tl-note muted" style="margin-top:20px">Every local site comes with your Google Business Profile matched to it and local search basics set up, so you show up when people nearby search for what you do.</p>', mist=True)
    + band("approach", "Why an industry-aware build sells more", "A generic template treats every business the same. Your customers don't buy the same way, so your site shouldn't either.",
           cols3([("Built around how your customers buy", "Repeat buyers need subscriptions. Trade buyers need price lists and invoices. Careful buyers need detail and proof. We design each page around the decision your customer is making."),
                  ("Set up for your category from day one", "The right platform, payment provider and policy pages chosen before we build, so you aren't rebuilding later because a platform or processor said no."),
                  ("Room to grow without starting over", "Add wholesale, subscriptions, more products or an all-in-one control center as you scale. Your store is built to take them, not replaced to fit them.")]))
    + band("also", "We also build for", "Any legal business that sells online or needs a professional site. If your industry isn't listed, tell us about it at your appointment.",
           '      <ul class="chips">' + "".join(f"<li>{x}</li>" for x in ALSO) + "</ul>", mist=True)
    + band("every-build", "Included in every industry build", "Whatever you sell, you get the same professional standard.",
           cols3([("A custom design", "Designed for your brand on desktop and phone, with two rounds of changes before anything is built."),
                  ("Your own client dashboard", "Follow every stage, review designs, see progress on each page and message us in one place."),
                  ("Handed over working", "Every account in your name, a recorded walkthrough of editing your site, and 30 days of fixes after launch.")]))
    + cta_band("Don't see your industry?", "We build for any legal business. Tell us what you sell at a free 30-minute appointment and we'll tell you honestly what we'd build and what it would cost.", mist=True)
)

TL_PLANS = [
    ("Shopify store", ["About 2 weeks*"],
     "The fastest way to a professional, custom-designed store.",
     [("Days 1–3", "Discovery appointment, fixed quote and your dashboard set up"), ("Week 1", "Homepage and key pages designed for desktop and phone, with two rounds of changes"), ("Week 2", "Your theme coded, products loaded, checkout, shipping and taxes set up, tested and launched")]),
    ("Custom-built site", ["About 3–4 weeks*"],
     "Any feature, any industry, on a site built only for you.",
     [("Week 1", "Discovery, quote, and your pages and features designed"), ("Weeks 2–3", "Site coded with your custom features and content editor, products and content loaded"), ("Week 4", "Payments, email and analytics connected, every page tested, launched and handed over")]),
    ("Adding a control center", ["Adds about 2–3 weeks*"],
     "Your all-in-one back office for orders, payments, financials and stock.",
     [("Week 1", "We map how your team handles orders, payments, shipping and stock"), ("Week 2", "Orders, cancellations, payments, financials and stock screens built"), ("Week 3", "Tested with real orders, staff logins set up and your team walked through it")]),
]
tl_cards = "\n".join(
    _card(t, meta, d, '<ol class="steps">' + "".join(f"<li><b>{w}</b>{x}</li>" for w, x in st) + "</ol>")
    for t, meta, d, st in TL_PLANS)

timelines = (
    phero("Timelines", "Launch in weeks, not months",
          "Most builds finish within 5–6 weeks, with every stage dated in writing before you pay anything. Here's how long each type of build takes, what happens each week, and what can move your dates.",
          ("Shopify store: about 2 weeks", "Custom build: 3–4 weeks", "Control center: adds 2–3 weeks"))
    + TL_BAND
    + band("week-by-week", "What happens each week", "A typical schedule for each type of build. Your own dates are set in your written quote.",
           f'      <div class="dgrid dgrid-3">\n{tl_cards}\n      </div>\n      <p class="tl-note muted">*{TL_NOTE}</p>', mist=True)
    + band("on-schedule", "You always know where things stand", "No chasing for updates. Everything about your timeline lives in one place.",
           cols3([("Dates in writing", "Your quote lists the date for each stage, from design to launch. If anything changes, we tell you first and explain why."),
                  ("Live progress on your dashboard", "See every page and feature move from planned to built to tested, review designs and open your private preview link. <a href=\"client-dashboard.html\" style=\"text-decoration:underline\">See the dashboard</a>."),
                  ("One place for messages", "Questions, approvals and files stay on your dashboard, so nothing gets lost in email and decisions don't hold up the build.")]))
    + band("timing", "What can move your dates", "Three things decide how quickly your build goes live.",
           cols3([("Our project queue", "How many projects we have in progress when you start. We tell you your start date before you pay anything."),
                  ("How complex your build is", "Custom features, a control center, wholesale tiers or a large catalog add time. Your quote lists what's included."),
                  ("Your content and approvals", "We need your products, images, text and sign-offs at each stage. Quick replies keep your build on schedule.")]), mist=True)
    + band("sooner", "How to launch sooner", "The fastest builds have one thing in common: nothing waits on a decision.",
           cols3([("Have your products ready", "A product list with prices, descriptions and images saves days. No images yet? We can make them for you as part of your build."),
                  ("Pick one decision-maker", "One person who signs off designs and answers questions keeps every stage moving."),
                  ("Reply within a day", "Most delays come from waiting on feedback. Quick answers on your dashboard keep your launch date where it is.")])
           + '\n      <p class="callout"><b>Have a deadline?</b> A product launch, a trade show or a season? Tell us at your appointment. We\'ll tell you honestly whether it\'s realistic before you commit, and plan your build around it.</p>', mist=True)
    + cta_band("Ready to get your dates?", "Schedule your discovery appointment and get a fixed quote and timeline in writing within 48 hours.", second=("See our process", "process.html"))
)


DASH_ROWS = [
    ("build", "During the build", "Watch your project come together",
     "No chasing for updates. From the day you sign, your dashboard shows exactly where your build is and what happens next.",
     ["Your timeline with a date for every stage", "What we're waiting on from you, with due dates", "Designs to review and approve", "Progress on every page and feature, plus a private preview link"]),
    ("requests", "Bugs, glitches and edits", "Report a problem in under a minute",
     "Something not working? Report it from your dashboard with a screenshot and how urgent it is, then follow it until it's fixed. Want a change? Request an edit and get a time estimate before we start.",
     ["Report bugs and glitches any time, with screenshots", "Mark how urgent it is, from minor to stopping orders", "Follow every request from received to done", "Fixes for glitches in our work never use your Care plan hours"]),
    ("work", "Work log", "See everything we work on or fix",
     "Every fix, edit and update we make after launch is listed with its date and the time it took, so you always know what you're paying for.",
     ["Every fix, edit and update, month by month", "Which work was free, included or used your hours", "A running total of hours used each month"]),
    ("billing", "Invoices and billing", "Every invoice in one place",
     "See and pay every invoice securely through Stripe, manage your Care plan, and see what every tool your site runs on costs.",
     ["Pay invoices securely online", "Your full invoice history", "Upgrade, downgrade or cancel your Care plan", "Everything your site costs to run, in one list"]),
    ("live", "After launch", "Your site's health at a glance",
     "Once you're live, your overview shows how your site is doing and how many edit hours you have left this month.",
     ["Uptime, backups and phone speed score", "Edit hours left this month", "Recent work and updates", "Messages with our team"]),
]


def _drow(i, img, kicker, h, p, pts):
    lis = "".join(f"<li>{x}</li>" for x in pts)
    return (f'      <div class="frow{" flip" if i % 2 else ""}">'
            f'<div class="ftext"><p class="kicker">{kicker}</p><h3>{h}</h3><p>{p}</p><ul>{lis}</ul></div>'
            f'<a class="fshot" href="img/dash-{img}-d.jpg" target="_blank" rel="noopener"><img src="img/dash-{img}-d.jpg" alt="Example client dashboard: {kicker.lower()}" loading="lazy" width="1440" height="900"></a></div>')


client_dash = (
    phero("Client dashboard", "Your whole project in one dashboard",
          "Every client gets a private dashboard. Follow your build as it happens, review designs, see every invoice and everything we work on or fix, and report bugs or glitches any time.",
          ("Included with every build", "Live progress during your build", "Report bugs and glitches any time"))
    + band("features", "What you can do on your dashboard", "Shown with an example project. Your dashboard shows your own build, invoices and requests.",
           '      <div class="frows">\n' + "\n".join(_drow(i, *r) for i, r in enumerate(DASH_ROWS)) + "\n      </div>")
    + band("why-dash", "Why clients love it", "Building a site shouldn't mean digging through email threads to find out what's going on.",
           cols3([("No chasing for updates", "Your timeline, progress and next steps are always one click away, day or night."),
                  ("Nothing lost in email", "Messages, files, approvals and requests live in one place, so nothing slips through the cracks."),
                  ("Full transparency", "Every invoice, every fix and every hour of work is listed, so you always know what you're paying for.")]), mist=True)
    + cta_band("See it for yourself", "Open the example dashboard and click around, or schedule an appointment to start your own project.", mist=True,
               second=("Open the example dashboard", "dashboard.html?demo"))
)


def part(name):
    return (PARTS / name).read_text()

PAGES = {
    "work.html": ("Work", "Our work: stores and sites we've designed and built", work),
    "services.html": ("Services", "Services: websites, Shopify stores, custom builds, control centers and product images", services),
    "pricing.html": ("Pricing", "Pricing: fixed-price packages and Care plans", pricing),
    "build-your-own.html": ("Build your own", "Build your own package: estimate your price and timeline", byo),
    "process.html": ("Process", "Our process: from first appointment to launch", process),
    "faq.html": ("FAQ", "Frequently asked questions", faq),
    "industries.html": ("Industries we serve", "Industries we serve: stores and local business sites built for your industry", industries),
    "timelines.html": ("Timelines", "Timelines: how long your build will take", timelines),
    "client-dashboard.html": ("Client dashboard", "Client dashboard: follow your build, invoices, fixes and requests", client_dash),
}
for fn, (label, title, body) in PAGES.items():
    PAGES[fn] = (label, title, body, {})
PAGES.update(case_pages)
for fn, (label, body) in INDUSTRY.items():
    PAGES[fn] = (None, f"{label}: {re.search(r'<h1>(.*?)</h1>', body).group(1)}", body, {})
PAGES["privacy.html"] = (None, "Privacy policy", privacy, {"quote": False})
PAGES["terms.html"] = (None, "Terms of Service", terms, {"quote": False})
PAGES["quote.html"] = (None, "Your quote", part("quote.html"), {"quote": False, "noindex": True, "scripts": ["js/quote.js"]})
PAGES["onboarding.html"] = (None, "Onboarding form", part("onboarding.html"), {"quote": False, "noindex": True, "scripts": ["js/onboarding-fields.js", "js/onboarding.js"]})
PAGES["review.html"] = (None, "Leave a review", part("review.html"), {"quote": False, "noindex": True, "scripts": ["js/review.js"]})

for fn, (label, title, body, opt) in PAGES.items():
    h = re.sub(r"<title>.*?</title>", lambda _m: "<title>" + re.sub(r"</?em>", "", title) + " | KRWebWorks</title>", head, count=1, flags=re.S)
    if label:
        h = re.sub(r'(<div class="links">.*?FAQ</a></div>)', lambda m: m.group(1).replace(f'<a href="{fn}">', f'<a href="{fn}" aria-current="page">'), h, count=1, flags=re.S)
        h = re.sub(r'(<div class="mnav".*?</div>)', lambda m: m.group(1).replace(f'<a href="{fn}">', f'<a href="{fn}" aria-current="page">'), h, count=1, flags=re.S)
    if opt.get("noindex"):
        h = h.replace("</title>", '</title>\n<meta name="robots" content="noindex">', 1)
    t = tail if fn == "build-your-own.html" else re.sub(r'<a class="mbar".*?</a>\n', "", tail, count=1, flags=re.S)
    if opt.get("scripts"):
        t = t.replace('<script src="js/site.js"></script>', '<script src="js/site.js"></script>\n' + "\n".join(f'<script src="{x}"></script>' for x in opt["scripts"]), 1)
    if opt.get("quote") is False:
        # Pages without the appointment form send "Schedule appointment" to the homepage's form.
        h = h.replace('<a class="btn go" href="#quote"', '<a class="btn go" href="index.html#quote"')
        t = t.replace('href="#quote"', 'href="index.html#quote"')
        body = body.replace('href="#quote"', 'href="index.html#quote"')
    page = h + '<main id="top">\n' + body + (section("quote") if opt.get("quote", True) else "") + "\n" + t
    (ROOT / fn).write_text(page)
    print("wrote", fn, len(page))
