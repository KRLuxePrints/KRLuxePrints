# Client dashboard: setup guide

This turns on the real client dashboard (`dashboard.html`) and your staff control center (`krwebwork.com/control-center`, which serves `admin.html`).
Until it's set up, `dashboard.html` shows the example project, which is what the sales site links to.
Until then, `admin.html` runs a demo on made-up example clients (open it from the example dashboard's **Team view** link, or as `admin.html?demo`). Nothing you change there is saved or sent.

**Time:** about 1–2 hours, once. **You need:** a domain name and a computer with a terminal.

## What each service does

| Service | Used for | Cost |
|---|---|---|
| **Supabase** | Logins, the database, file uploads, live chat | Free to start. Use **Pro ($25/month)** once real clients are on it: free projects pause after a week with no activity. |
| **Stripe** | Invoices, care plan subscriptions, upgrades and downgrades, card updates | 2.9% + 30¢ per card payment, plus 0.4% per paid invoice |
| **Resend** | Emails: sign-in links, "new message" and "new request" alerts | Free up to 3,000 emails a month |
| **Vercel** | Hosts the website and puts every update live by itself | Pro plan, $20/month (the free plan is non-commercial only) |
| **UptimeRobot** | Checks every client site around the clock and alerts you when one goes down. Uptime and outages show on each client's dashboard. | Paid plans from about $7/month. Its free plan's terms on business use have changed, so check uptimerobot.com/terms before using it for client sites. |
| **Google PageSpeed** | Phone and desktop speed scores on each client's dashboard | Free |

---

## 1. Resend (email)

1. Sign up at resend.com.
2. **Domains → Add domain.** Add the DNS records it shows at your domain registrar, then wait until it says *Verified*.
3. **API Keys → Create API key.** Copy it (starts with `re_`).

## 2. Supabase (database and logins)

1. Sign up at supabase.com → **New project**. Save the database password somewhere safe.
2. **Project settings → API:** copy the **Project URL** and the **anon public** key. Put both in `js/config.js`, and set your studio name there too.
3. **SQL Editor:** paste the whole of `supabase/migrations/20261209000001_client_portal.sql` and press Run. Then do the same with `20261209000002_storage_realtime.sql`, then `20261209000003_sales.sql` (appointment requests, quotes, reviews, onboarding), then every newer file in that folder in date order, such as `20261209000004_monitoring.sql`, `20261210000001_welcome.sql` , `20261210000002_four_stages.sql` (the four project stages and the ahead/behind schedule badge) and `20261210000003_access_requests.sql` (access requests: you ask for access from the Website tab, the client follows the steps and taps "I've given access") , `20261210000004_client_read.sql` (the red unread number on the client's Messages tab), `20261210000005_health_history.sql` (90 days of uptime, speed and backup history for the client's Health pages, outage cause and fix, and "what we did" on requests), `20261210000006_speed_tips.sql` (Google's top speed suggestions on each client's Website tab), `20261210000007_client_appointments.sql` (clients book appointments with priority from their dashboard), `20261210000008_notifications.sql` (the notifications bell in the control center), `20261210000009_approvals_review.sql` (screenshots sent for approval, and "working on now") , `20261210000010_billable_hours.sql` (invoicing hours past the plan) `20261210000011_outage_reports.sql` (outage reports sent to clients once an outage is over) `20261210000012_access_logins.sql` (clients send a login for accounts that can't add you as a user, stored encrypted) `20261210000013_chats.sql` (messages become chats: the client starts one, you close it, closed chats kept 90 days), `20261210000014_stage_plan.sql` (the 5-stage plan with dates, descriptions and steps) and `20261210000015_message_kinds.sql` (automatic notes like "Done", approvals and outage reports go in their own Updates box, apart from chats). If you already ran the earlier ones, just run the newer ones.
4. **Authentication → Sign In / Providers → Email:** turn **off** "Allow new users to sign up". Only people you invite can then log in.
5. **Authentication → URL Configuration:** set **Site URL** to your website, e.g. `https://krwebwork.com`. Under **Redirect URLs** add `https://krwebwork.com/dashboard.html`, `https://krwebwork.com/admin.html` and `https://krwebwork.com/control-center`.
6. **Authentication → Emails → SMTP Settings:** turn on custom SMTP with Resend's details: host `smtp.resend.com`, port `465`, username `resend`, password = your Resend API key, sender = an address on your verified domain. Supabase's built-in email only sends a few emails an hour, so this step matters.
7. Optional: under **Authentication → Emails → Templates**, reword the *Invite user* and *Magic link* emails in your brand's voice.

## 3. Stripe (payments)

1. Sign up at stripe.com and finish activating your account. Use **Test mode** (toggle top right) until everything works.
2. **Product catalog → Add product:**
   - "Care": $350, recurring, monthly
   - "Care Plus": $650, recurring, monthly

   Open each one and copy its **price ID** (starts with `price_`).
3. **Settings → Billing → Customer portal:**
   - Turn on: update payment methods, view invoice history, cancel subscriptions (**at end of billing period**).
   - Turn on **switching plans**, and add both products.
   - Choose to **prorate** upgrades and to apply **downgrades at the end of the billing period**.
   - Save.
4. **Developers → API keys:** copy the **Secret key** (`sk_...`).
5. **Developers → Webhooks → Add endpoint:**
   - URL: `https://YOUR-PROJECT.supabase.co/functions/v1/stripe-webhook`
   - Events: `invoice.finalized`, `invoice.paid`, `invoice.payment_failed`, `invoice.updated`, `invoice.voided`, `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` (these two are for bank/ACH payments), `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
   - Save, then copy the **Signing secret** (`whsec_...`).

## 4. Deploy the server functions

In a terminal, in this project's folder ([Supabase CLI install steps](https://supabase.com/docs/guides/local-development/cli/getting-started)):

```bash
npx supabase login
```

```bash
npx supabase link --project-ref YOUR-PROJECT-REF
```

Fill in your own values, then run:

```bash
npx supabase secrets set STRIPE_SECRET_KEY=sk_... STRIPE_WEBHOOK_SECRET=whsec_... STRIPE_PRICE_CARE=price_... STRIPE_PRICE_CARE_PLUS=price_... RESEND_API_KEY=re_... EMAIL_FROM="KRWebWorks <support@krwebwork.com>" STUDIO_EMAIL=support@krwebwork.com SITE_URL=https://krwebwork.com
```

```bash
npx supabase functions deploy
```

`functions deploy` sends all of them, including `site-forms` (appointment requests and reviews) and `quote` (quote pages and deposits). `STUDIO_EMAIL` is where new appointment requests, accepted quotes, paid deposits, reviews, client messages and requests are sent. Your project ref is the part of the Supabase URL before `.supabase.co`.

## 4b. Uptime, speed and backups (automatic site health)

The `site-health` function runs every night. For each **Live** client with a website address it:

- finds their UptimeRobot monitor by matching the domain, then saves the 30-day uptime and copies new outages into their Incidents list;
- saves the phone and desktop speed scores from Google PageSpeed;
- emails you (`STUDIO_EMAIL`) if a site's backup job hasn't reported a backup for over 26 hours.

**1. UptimeRobot.** Sign up at [uptimerobot.com](https://uptimerobot.com). For each live client site, add an **HTTP(s)** monitor for its homepage, for example `https://clientstore.com`. Under alert contacts, add your email or phone so you're told the moment a site goes down.

   **Phone call at night:** add a **Voice call** alert contact with your mobile number (it's verified by a text), then attach it to every monitor. Each call uses 2 of UptimeRobot's SMS/voice credits. Paid plans include a few, once. Buy more under billing and turn on **auto-refill**: UptimeRobot doesn't warn you when credits run out. On an iPhone, save the number that calls you as a contact and allow it under **Settings → Focus → Sleep (and Do Not Disturb) → People**, so the call rings at night. Then go to **Integrations & API → Main API key → Read-only API key**, create one and copy it.

**2. Secrets.** Make up a long random password for the nightly scheduler, then run (with your own values):

```bash
npx supabase secrets set UPTIMEROBOT_API_KEY=ur... CRON_SECRET=your-long-random-password
```

**Login vault (for access requests that need a password):** clients' logins are encrypted with a key only your Supabase functions know. Make one and save it in one go, without it ever showing on screen:

```bash
npx supabase secrets set VAULT_KEY="$(openssl rand -base64 32)" --project-ref cledtwerkvxzmsqnjbzj
```

Then deploy the `vault` function. Don't change VAULT_KEY later: logins saved with the old key can't be opened any more (the client would need to send them again).

Optional: a free [PageSpeed API key](https://developers.google.com/speed/docs/insights/v5/get-started) raises Google's rate limit. Add it as `PAGESPEED_API_KEY`.

**3. Run it every night.** Deploy again (`npx supabase functions deploy`), then in Supabase go to **Database → Extensions** and turn on `pg_cron` and `pg_net`. Open the **SQL Editor** and run this, with your project ref and the same `CRON_SECRET`:

```sql
select cron.schedule('site-health-nightly', '17 7 * * *', $$
  select net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/site-health',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "your-long-random-password"}'::jsonb,
    body := '{"action": "sync"}'::jsonb,
    timeout_milliseconds := 300000
  );
$$);
```

That runs at 7:17 UTC every day. Each check takes about 20 seconds per site, so a run with many sites takes a few minutes.

**4. Backups.** Each live client has a **Backup ping** under Admin → client → Site. It's a one-line command with a secret token for that site.

- **Custom builds:** add it to the end of the site's nightly backup job (for example after the database dump is copied to Backblaze B2 or S3), so it only runs when the backup worked.
- **Shopify stores:** backup apps such as Rewind can't send it. Check the app's backup status and set **Last backup** by hand, or leave it empty: sites without any ping never trigger the overdue email.

**Check it:** open a live client in Admin → Site and press **Refresh now**. Uptime, speed and the matched monitor appear within a minute. If it says no monitor matches, check that the website address under Settings matches the UptimeRobot monitor's URL, or type the monitor's id (shown in its UptimeRobot URL).

## 4c. Auto-fix agent: Claude reacts to outages within a minute

Every minute, the database asks UptimeRobot whether any live client site is down. When one goes down, it wakes a Claude Code session straight away, which:

1. checks the site, works out why it's down (DNS, certificate, platform outage, a code change), and
2. fixes what it safely can: code fixes in a repository it has access to go live straight away, without waiting for your approval. It checks the site afterwards and undoes its own fix if that didn't help. Then it
3. sends a summary to your phone: what's down, why, what it did, and what you need to do.

It's woken once per outage, not every minute while a site stays down. You also get an email with a link to the session. The outage shows on the client's Site tab as an incident.

**Every problem goes to it automatically:** outages, the site check, errors reported while sites are in use, the browser walk-through and backup failures. Repeats of the same problem within an hour join the agent already on it, and at most 30 problems a day are handed over (a cost guard). When it's done it reports back to the control center (run `20261211000025_agent_reports.sql`): **fixed** or **nothing wrong** only go on the bell; **needs you**, **couldn't fix** and **any code change** also email you. Serious problems (a site down, a failed checkout or print) email you straight away as a heads-up that the agent is on it. If the agent isn't connected, every problem is emailed as before.

You can also wake it yourself: click any error in the control center's bell and press **🤖 Notify Agent**. It gets the full error, the client and the records behind it (run `20261211000024_agent_notify.sql` so the control center remembers when you asked).

What it **won't** do on its own: change DNS or domains, touch payments, change anything inside a client's Shopify admin, delete anything, or contact clients.

**1. Get the agent's address and key.** At [claude.ai/code/routines](https://claude.ai/code/routines), open **KRWebWorks agent: krwebwork.com (main)** (already created for you).
- Under repositories, make sure **KRLuxePrints/KRLuxePrints** is selected, plus the repository of any client site whose code you'd like it to be able to fix.
- Under the trigger, choose **Add another trigger → API → Generate token**.
- Copy the URL it shows (ends in `/fire`) and the token (starts with `sk-ant-oat01-`, shown only once).

**2. Secrets.**

```bash
npx supabase secrets set AGENT_FIRE_URL=https://api.anthropic.com/v1/claude_code/routines/trig_.../fire AGENT_FIRE_TOKEN=sk-ant-oat01-...
```

Then deploy again: `npx supabase functions deploy site-health`.

**2b. One agent per website.** Each client site can have its own agent, with that site's whole code attached, so it can fix the site itself. Already created at [claude.ai/code/routines](https://claude.ai/code/routines): **KRWebWorks agent: AFA Biosciences**, **…: StatPeptides**, **…: RIVA Nutrition** and **…: Vyal Cases**. For each one:
- Under repositories, select that site's code (e.g. KRLuxePrints/RIVA for RIVA). If you don't see it, connect that repository to the Claude GitHub app first.
- **Add another trigger → API → Generate token**, and copy the URL and token.
- Set them under the business's prefix (the first word of the client's name in the control center, in capitals: AFA, STATPEPTIDES, RIVA, VYAL):

```bash
npx supabase secrets set AFA_AGENT_FIRE_URL=https://api.anthropic.com/v1/claude_code/routines/trig_.../fire AFA_AGENT_FIRE_TOKEN=sk-ant-oat01-...
```

Then deploy site-health again. From then on, every problem on that client's site (Notify Agent, and everything detected automatically, day or night) goes to that site's own agent. A site without its own agent goes to the main agent. Problems not tied to one client (krwebwork.com itself, several sites down at once) go to the main agent.

**3. Check every minute.** In the SQL Editor (same project ref and `CRON_SECRET` as in 4b):

```sql
select cron.schedule('site-health-watch', '* * * * *', $$
  select net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/site-health',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "your-long-random-password"}'::jsonb,
    body := '{"action": "watch"}'::jsonb,
    timeout_milliseconds := 30000
  );
$$);
```

**4. Let the agent reach the sites.** The agent runs in a cloud environment with a limited network. Each new client domain has to be allowed there, or it can't load the site to diagnose it. Ask Claude to "allow the client domains for the auto-fix agent" after adding clients.

Notes: your UptimeRobot monitors need a **60-second interval** (paid plans) for this to react within a minute. The agent can be woken at most 30 times an hour, and each run uses your Claude plan's usage like a normal session.

## 5. Put the site online at krwebwork.com

**Vercel (hosting).** Every push to the site's branch goes live by itself in about a minute. That includes the auto-fix agent's fixes.

1. Sign up at vercel.com with your GitHub account. Choose the **Pro** plan ($20/month): Vercel's free Hobby plan is for non-commercial use only, and this is a business site.
2. **Add New → Project → Import** the **KRLuxePrints/KRLuxePrints** repository. Leave the build settings alone: Vercel reads them from `vercel.json`, which publishes only the pages, `js` and `img`, so this guide and the server code stay private. Press **Deploy**. You get a temporary address like `something.vercel.app`. Open it and check the site.
3. **Settings → Git → Production Branch:** set it to `claude/focused-ramanujan-6esyog` (the branch with the site), so pushes there go live.
4. **Settings → Domains → Add:** type `krwebwork.com`. When Vercel asks, let it redirect `www.krwebwork.com` to `krwebwork.com`. Vercel then shows the DNS records to add, normally:

   | Type | Host | Value |
   |---|---|---|
   | A | `@` | the IP address Vercel shows (often `76.76.21.21`) |
   | CNAME | `www` | the address Vercel shows (often `cname.vercel-dns.com`) |

   Use exactly what Vercel shows you.

**Squarespace Domains (where krwebwork.com is registered):**

5. Sign in at account.squarespace.com → **Domains** → **krwebwork.com** → **DNS**.
6. Remove the records that point the site at your old host: the `@` A record(s) and the `www` CNAME or A record, plus any **Squarespace Defaults**. Leave email records (MX, TXT, and Resend's records) alone.
7. Under **Custom records**, add the two records from step 4 and save.
8. Wait. It usually works within an hour, and can take up to 48. Vercel's Domains page then shows a green tick and adds the free HTTPS certificate by itself.

If you set up cPanel hosting earlier, you can cancel it once krwebwork.com shows the Vercel version. Keep any email that runs through that host until it's moved.

**Email at support@krwebwork.com:** Resend only *sends* email. To *receive* mail at support@krwebwork.com, add a mailbox or forwarding: in Squarespace, **Domains → krwebwork.com → Email** offers Google Workspace, or email forwarding to your own inbox where it's available for your domain. Resend's sending records (step 1) live alongside these in the same DNS page.

9. Make sure `js/config.js` has your Supabase URL and anon key, committed and pushed. Vercel redeploys by itself after every push.

## 5a. Page addresses

Vercel serves every page at its own clean address on krwebwork.com. The files keep their `.html` names; `tools/vercel-build.mjs` does the conversion on every deploy, rewrites the links, gives each public page its canonical krwebwork.com address, and writes `sitemap.xml` and `robots.txt`. Old `.html` links redirect permanently, so links already sent still work.

| Page | Address |
| --- | --- |
| Home | `krwebwork.com/` |
| Services, Pricing, Our work, Process, Timelines, FAQ, Industries | `/services`, `/pricing`, `/work`, `/process`, `/timelines`, `/faq`, `/industries` |
| Build your own package | `/build-your-own` |
| Custom Shopify themes, Health and wellness, Restricted products, Wholesale and B2B | `/custom-shopify-themes`, `/health-wellness-brands`, `/restricted-products`, `/wholesale-b2b` |
| Vyal case study | `/vyal-case-study` |
| Client dashboard (feature page) | `/client-dashboard` |
| Privacy policy, Terms of Service | `/privacy`, `/terms` |
| Client dashboard (sign in) | `/dashboard` (private) |
| Staff control center | `/control-center` (private) |
| Onboarding form, quotes, reviews | `/onboarding`, `/quote?q=…`, `/review` (private) |

Private pages are kept out of Google. After the site is live, add `https://krwebwork.com/sitemap.xml` in Google Search Console (Sitemaps) so Google finds every public page.

To give a page a different address, add it to `RENAME` at the top of `tools/vercel-build.mjs`, and add a redirect from the old address in `vercel.json`.

## 5b. Fill in `js/config.js`

| Setting | What it does |
|---|---|
| `brand` | Your studio name, shown across the site |
| `supabaseUrl`, `supabaseAnonKey` | From step 2 |
| `studioEmail` | Shown on the site, and used as an email fallback before Supabase is connected |
| `bookingUrl` | Optional Cal.com or Calendly link. Adds "Or book straight into our calendar" to the appointment form |
| `booking` | Your time zone, working days and hours, slot length, notice and how far ahead people can pick |
| `reviews` | Leave empty. Approved reviews come from admin. The section stays hidden until there is at least one |
| `ga4Id`, `metaPixelId` | Optional Google Analytics 4 (`G-...`) and Meta Pixel IDs. They only load after a visitor accepts the cookie banner |

Have the privacy policy and Terms of Service (`privacy.html` and `terms.html`, both built from `tools/build-pages.py`) checked by a lawyer for the places you sell to. The terms are governed by New Jersey law.

After editing `index.html`, run `python3 tools/build-pages.py` to rebuild the other pages.

## 6. Make yourself the studio admin

1. Supabase → **Authentication → Users → Add user → Send invitation**, with your own email. Accept the email.
2. Supabase → **SQL Editor**, with your email and name filled in:

   ```sql
   update profiles set role = 'staff', full_name = 'Your name'
   where id = (select id from auth.users where email = 'you@krwebwork.com');
   ```

3. Go to `https://krwebwork.com/control-center`, type your email and click **First time here, or forgot your password?**. Set your password from the email, then sign in with email and password.

Staff sign in with a password at `/control-center`. Clients never get a password: they sign in at `krwebwork.com/dashboard` with an emailed link, and the first time they see a short welcome tour.

**Email templates:** the branded Invite, Magic link and Reset password emails are in `supabase/templates/`. Paste each into Supabase → **Authentication → Emails → Templates** (subjects: "You're invited to KRWebWorks", "Your KRWebWorks sign-in link", "Set your KRWebWorks password").

For the rest of your team, use **Admin → Team → Add a team member** instead: they get an email with a sign-in link. Remove someone from the same page, and their login is deleted.

## 7. Test it end to end (in Stripe test mode)

1. In admin, click **New client** and use a second email of your own. You should get an invite email.
2. Open the invite in a private window: you land on that client's dashboard.
3. As the client, send a message and report a glitch. You should get emails, and both should appear in admin.
4. Reply from admin. The client gets an email, and the reply appears on their dashboard.
5. Under **Billing** in admin, create an invoice for $1. Pay it from the client's dashboard with Stripe's test card `4242 4242 4242 4242` (any future date, any CVC). It should show as paid.
6. As the client, choose Care under **Plan and billing** and subscribe with the test card. The plan, hours and renewal date appear.
7. Upgrade to Care Plus, then cancel, and check both show up.

When everything works, switch Stripe to **Live mode**: repeat steps 3.2–3.5 with live keys, then run the `secrets set` command again with the live values.

---

## Day to day

- **Start at Overview:** the admin page opens on it. Tiles show builds, live sites, open requests, unread messages, unpaid invoices and care plan income. **Needs attention** lists urgent requests, unread messages, overdue invoices, missed backups, low uptime, launches this week and anything late from the client, each with a button to open it. Below are recent activity and every client in one table: click a row to open that client.
- **Each client:** the bar at the top changes their status (Pre-build, Building, Final checks or Live; new clients start at Pre-build), their build step and launch date in one click. The client sees it straight away. It also shows their plan, open requests, unpaid total, uptime and last backup, with **Visit site** and **View as client**.
- **Appointment requests:** they appear in Admin → Appointment requests, with an email to you. Set status and notes, or press **Make a quote**.
- **Quotes:** fill in line items, timeline, deposit % and valid until, press **Save**, then **Send to client**. They get a link to their quote page, accept it with their name, and pay the deposit on Stripe. The quote turns *paid* by itself. Then press **Create client**: it reuses the Stripe customer and adds the deposit to their billing as paid.
- **Onboarding:** new clients see "Your onboarding form" on their dashboard during the build. Answers and uploads appear in the client's **Onboarding** tab, and you get a message when they send it.
- **Reviews:** send happy clients the link `https://krwebwork.com/review`. Reviews wait in Admin → Reviews until you approve them. Only approved ones show on the site.

- **New client:** Admin → New client. This creates their dashboard and Stripe customer, and emails them a sign-in link. Their 4 build stages are added for you.
- **During the build:** fill in Build (waiting on the client, designs to approve, checklist, updates) and set dates under Client details.
- **At launch:** in Client details, set Stage to **Live**. Send the balance invoice from Billing. The client picks their care plan from their dashboard.
- **Requests:** open, set status, then **Mark done and log it**. Glitches log as free. Edits use the hours you enter. The client gets a message automatically.
- **Hours over the plan:** Work log shows the overage. Invoice it from Billing at your hourly fee.
- **Monthly (Care Plus):** Site health fills in by itself every night. Add the month's report link under Site → Monthly reports.
- **When UptimeRobot alerts you:** fix it, then edit the incident it adds to the client's Incidents list if you want to explain what happened.

## How the security works

- Each client can only read rows with their own client id. This is enforced in the database, not just hidden in the page.
- Clients can add messages and requests, approve their own designs, and nothing else. They can't change plans, prices, hours or statuses.
- Payments, card details and plan changes happen on Stripe's own pages. Card numbers never touch your site.
- The anon key in `js/config.js` is meant to be public. Never put the **service role** key, or any Stripe or Resend key, in the website files. Those live only in the Supabase secrets from step 4.
