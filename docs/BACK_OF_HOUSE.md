# Back of house (design, 5 Nov 2026)

A tool for the Site Streak team only (today: you), never for companies. It answers support tickets, shows how the app is being used, which versions and devices are out there, and lets you look at a company (read-only) when helping them.

## Decisions (5 Nov)

- **Plain look (5 Nov):** none of the app's playful style. It uses the system font, white and greys, square edges, text links and tables, and is built for a desktop.
- **Its own address:** a second Hosting site in the same Firebase project (free), e.g. `sitee-ops.web.app`. Its own small app, `apps/ops`, built with the same React, Tailwind and Firebase as the main app and `packages/shared`. None of its code ships in the app people install.
- **First version has all four:** support tickets, usage numbers, versions and devices, and companies (read-only).
- **Replies reach people in the app and by email.**
- **Rough location:** the device's time zone, and its country from the IP address (since 16 Nov; before that, from the language setting). The address is looked up on our own server against a bundled table and never kept, and nothing is sent to an outside service.

## Who can get in

- Google sign-in, plus a `staff: true` custom claim. Nobody can give themselves the claim. Only the `claimStaff` Cloud Function gives it, and only to a signed-in account whose verified email is on the staff list, `STAFF_EMAILS`. That list is kept in `functions/.env.sitee-eeac7`, which stays out of the repo. The tool asks for the claim at sign-in, so there's no script to run and no keys on your laptop. Any company and role on the same account are kept.
- Functions that set an account's claims (joining a company, for example) replace them all and so drop `staff`. The tool simply asks again at the next sign-in.
- Firestore rules let staff read what the tool needs. Ticket status, links and replies go through the `staffTicket` Cloud Function. Staff can't write XP, streaks, leagues or anything in a company. All of this is covered by rule tests.
- Every time a company's details are opened, a line is added to `opsLog` (who, which company, when). This is the "changes logged" promise, and it's shown in the tool.
- The emulator seed adds a staff test user, so it can all be tried locally.

## 1. Support tickets

- A list with filters: status (new / looking into it / fixed / won't fix), how bad (can't work / annoying / idea), and company.
- **"How many hit it":** tickets can be linked to one another as the same problem. The list then shows the count, and replying to one can reply to all.
- Each ticket shows the message, screenshot, the person's first name, role and company, and the details the app added (version, device, screen, time zone, recent errors).
- **Replies:**
  - stored on the ticket;
  - the person sees them on Me → Help, with a dot on the Me tab until they read them;
  - they're also emailed. Email is sent by a Cloud Function through an email service's web API (no new library). Most have a free tier that's plenty for support replies, e.g. Resend (3,000 a month) or Brevo (300 a day). You'd make the account and set its key as a secret, like Procore. Until then, replies go in the app only.

## 2. Usage numbers

- **Counted once a day by the hourly job** (no new schedule) into `ops/metrics/days/{date}`, from counts (aggregation queries), so it stays cheap:
  - people and companies active that day, the last 7 days and the last 30 days;
  - reports sent and lessons passed;
  - new companies and new people;
  - retention (of those who started 4 weeks ago, how many were active this week).
- The tool shows today's numbers and simple charts for the last 12 weeks.

## 3. Versions and devices

- The app checks in at most once a day per device (`devices/{installId}`), with:
  - app version (commit and build date);
  - iPhone / Android / computer, and browser or installed app;
  - time zone and country;
  - last seen, and who (their id, company and role).
- The tool shows versions in use, with how many devices are still on old ones; devices by kind; and countries and time zones.
- Devices not seen for 90 days are deleted by the hourly job.
- This needs a line in the privacy policy (what's collected and why).

## 4. Companies (read-only)

- A list of every company: name, projects, people, created, last active, dashboard on or off, connections, and whether it's a demo sandbox.
- Opening one shows its projects and zones, people (name, role, last active), forms and lessons, and recent reports (titles and dates, not contents), and logs the look.
- No editing in v1. Changes such as renaming a company (the support ticket flow) are still done by hand until we add them.

## 5. Website (built 16 Nov)

`/website` shows visits to sitestreak.app from **Cloudflare Web Analytics** (free, no cookies, no cookie banner): visits and page views by day for the last 7 or 30 days (UTC), and the top pages, where people came from, countries and devices.
- **Asked for live:** each time the page opens (or the range changes), the `staffWebTraffic` Cloud Function makes one call to Cloudflare's GraphQL API (`rumPageloadEventsAdaptiveGroups`). Nothing is stored in Firestore and nothing is scheduled. Staff only.
- **Visits** are people arriving from another site or typing the address; **page views** are every page loaded.
- **Settings:** `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_SITE_TAG` in `functions/.env.sitee-eeac7` (not secret), plus the `CLOUDFLARE_ANALYTICS_TOKEN` secret, a Cloudflare API token with only **Account Analytics: Read**. Until all three are there, the page says it isn't connected, and the function deploys without the secret.
- **The counting script** (Cloudflare's beacon, with the site's token) goes on every page of the website: the Coming soon page now and the Astro site's layout. sitestreak.app is DNS-only in Cloudflare (straight to Firebase), so Cloudflare's automatic setup can't add it.

## 6. Accounts (built 16 Nov)

`/accounts` lists every outside service Site Streak runs on, with the username or email used to sign in to each, so it's clear which login goes where.
- **Each entry:** the service, what it's used for, the sign-in username or email, a link to its console, plan or cost, renewal date (red when it's within 30 days or past), two-factor and recovery notes, and free notes. Staff add, edit and remove entries.
- **Never passwords, API keys, tokens or recovery codes.** The page says so, and anything that obviously looks like one is turned away, on the page and again in the function: "password: …", well-known key shapes (Resend, GitHub, Google, AWS, Slack, JWTs, private keys), lists of recovery codes, long random strings, and links with a key in them (`secretIn` in `packages/shared/src/services.ts`, with tests).
- **Stored in `ops/services/list/{id}`.** Staff read it with the existing `ops/**` rule (no rule change). Writes go through the staff-only `staffService` Cloud Function (`functions/src/services.ts`): save, delete and add the starters.
- **The starter list** (Firebase / Google Cloud, Cloudflare, GitHub, Resend, Apple Developer, Google Play Console, Procore Developers, the Gmail support inbox, Linear and the NZ Companies Register) is added with "Add the starter list" while the page is empty. Starters added to the code later (Linear and the NZ Companies Register, 16 Dec 2026) show as "Add the missing starters: …" until they're on the list. Their sign-ins ship blank, so no personal email addresses are in the repo: fill them in on the page. Adding the starters never overwrites an entry that's there.
- **When a new outside service is signed up for, add it here** (and to the starter list in `packages/shared/src/services.ts`).

## 7. Costs and budget (built and deployed 16 Dec 2026)

`/costs` keeps track of what Site Streak costs to run and compares it with a budget. Same plain look as the rest. Chosen 16 Dec: a back-of-house page (not a spreadsheet), and a budget for **the launch, then the first year after it**.

- **Each cost:** what it is, which Accounts entry it belongs to (optional, e.g. Apple Developer), a category (app stores, company, domain and email, hosting, tools, legal, other), the amount and its currency (NZ$, US$ and so on), how often (once, monthly, yearly), the date it's due or was paid, planned or paid, the NZ$ actually charged once paid (from the card or bank statement), and notes. **Never card numbers, bank details or receipts with them.**
- **The budget:** a launch budget in NZ$ and a first-year budget in NZ$, the launch date that splits them (31 Jan 2027 for now) and the exchange rates to use for planned costs (typed in by you, e.g. US$1 = NZ$1.75; no rates service, no new library). Paid costs use the NZ$ actually charged.
- **The page shows:** for the launch and for the first year, budget, paid so far, still planned and what's left, in NZ$; costs coming up in the next 60 days (yearly ones like Apple's included); and the full list, with a filter by category.
- **Stored in** `ops/costs/list/{id}` and `ops/costs/budget`. Staff read them with the existing `ops/**` rule (no rule change); writes go through a staff-only `staffCost` Cloud Function, like `staffService`. The sums are a small function in `packages/shared` with unit tests.
- **Starter costs** (planned, amounts to check before they're paid): Apple Developer US$99 a year; Google Play US$25 once; the Sitee Limited name reservation NZ$11.50; incorporating the company and the yearly annual return (amounts from the Companies Office); the sitestreak.app domain, yearly (amount from Cloudflare); Firebase over its free quotas at NZ$0 a month (a place to put a bill if one ever comes); a lawyer's read of the privacy policy and terms (an estimate you give). Other services in their free tiers aren't listed: Accounts shows them. D-U-N-S is free. NZ$0 payments are left out of "coming up".
- **Build steps:** (1) the shared types, the sums and their tests (done 16 Dec, `packages/shared/src/costs.ts`); (2) `staffCost`, the starter costs and emulator tests (done 16 Dec, `functions/src/costs.ts`); (3) the page and its link in the top bar (done 16 Dec, `apps/ops/src/Costs.tsx`; "Mark paid" on a coming-up payment opens the cost with "paid up to" set to that date, ready for the NZ$ charged); (4) deployed 16 Dec: `staffCost`, `staffService` (for the new Accounts starters) and the ops site.

## Build steps (each one stopped and checked)

1. **The tool's shell:** `apps/ops`, the second Hosting site, sign-in with the staff claim (`claimStaff`), rules and tests, and a staff user in the seed. **Built 5 Nov:**
   - `apps/ops` (port 5181, `npm run dev:ops`) uses the same libraries as the app (not its look) and reads its Firebase settings from `apps/web/.env*`.
   - Google sign-in. With the emulators, there are also buttons to sign in as the seeded staff user (`staff@sitestreak.test`) and as a company admin, who is turned away.
   - A grey top bar with text links to the four sections, each saying which step brings it. It isn't indexed by search engines (robots.txt and `X-Robots-Tag`) and can't be framed.
   - Rules: `isStaff()`. Staff can read `ops/**`, which nobody writes but Cloud Functions. The claim alone opens no company.
   - `firebase.json` now has two sites: `sitee-eeac7` (the app, `npm run deploy:web`) and `sitee-ops` (`npm run deploy:ops`).
2. **Support tickets:** list, filters, linking, status, and replies in the app (Me → Help, dot on Me). **Built 6 Nov:**
   - **The list** (`/tickets`): the newest 500, live. Filters for status (open by default, i.e. new or looking into it), how bad, and company. Linked tickets fold under the oldest one, and "Hit" counts them. Tick two or more and "Link as the same problem".
   - **A ticket** (`/tickets/{id}`): the message, who and which company, the screen, app version, device, browser, language and time zone, recent errors and the screenshot. It also shows the other tickets about the same problem, with "Take this one out of the group", and the replies.
   - **Status:** new, looking into it, fixed or won't fix. Changing it on the main ticket changes the whole group.
   - **Replying:** to one person, or to everyone with that problem (ticked by default). A reply moves a new ticket to "looking into it". The tool shows "Not seen yet" until they open it.
   - **In the app:** a coral dot on the Me tab (and the admin's side menu) until they look. Help moves to the top of Me while there's a new reply, with the replies under each ticket from "Site Streak team". Status reads "We're looking at it", "Fixed" or "We won't change this".
   - **Changes go through the `staffTicket` Cloud Function** (staff claim only): status, link, unlink and reply.
   - **Rules:** staff read every ticket and screenshot. The sender can only clear the "new reply" mark. Nobody else changes a ticket.
   - **New tickets carry the company's name** (`orgName`), so the tool can show it without opening the company. Older tickets show the company id.
   - **The seed adds 7 tickets:** three linked (one from another company), replies, every status, and an unseen reply for Grace, so the dot shows.
3. **Email for replies:** once you've picked the email service and set its key. **Built 6 Nov (Resend):**
   - Each reply is saved first, then emailed to every sender in the reply (one, or the whole group). `functions/src/mail.ts` calls Resend's web API with plain `fetch`. A slow or failed email never loses the reply.
   - The email is plain text: "Hi {first name}", the reply, "The Site Streak team", a short reminder of what they reported, and a pointer to Me → Help. **Since 16 Nov** it also has a branded HTML version (cream background, Brix from sitestreak.app/logo.png, white card, yellow "Open Site Streak" button): tables and inline styles only, and everything a person wrote is escaped (`functions/src/mail.ts`, tests in `tests/functions/mail.test.ts`).
   - Each email has an idempotency key, so a retry can't send it twice.
   - **Inbox preview (26 Dec 2026):** invisible characters after the preview line stop the inbox showing the logo's web address after it (`PREVIEW_FILLER` in `functions/src/mail.ts`).
   - **Logo beside the sender's name:** set by each mail app, not by the email. For Apple Mail: DMARC at `p=quarantine; pct=100` in Cloudflare, then Branded Mail at business.apple.com with `docs/brand/logo-square-2048.png`. Gmail needs a paid BIMI certificate (VMC or CMC).
   - Every try is logged in `ops/mail/log` (sent, failed, or not sent and why: no address, email not set up, or the emulators). The ticket page in the tool shows these lines under the replies.
   - Switched on by `MAIL_FROM` in `functions/.env.sitee-eeac7` plus the `RESEND_API_KEY` secret. Until both are there, the functions deploy without the secret and replies stay in the app. `MAIL_REPLY_TO` is optional.
   - **The emulators never send.**
   - **New tickets to the support inbox (added 14 Nov):** `onTicketCreated` emails each new ticket to `MAIL_TICKETS_TO` (support@sitestreak.app, which forwards to Gmail): who, company, role, severity, screen, whether there's a screenshot, the message, and a link to the ticket in the tool. No email address or device details. It opens with "Don't reply to this email" and an "Open the ticket and reply" button, because replying from Gmail only reaches our own inbox: reply in the tool, so the reply is kept with the ticket and emailed to them. At most 20 a day (UTC, counted in `ops/mail/days/{date}`), as anyone signed in can send tickets and Resend's free plan sends 100 a day; past that they still arrive in the tool. Logged in `ops/mail/log` as kind `newTicket` and shown on the ticket as "Support inbox: Emailed".
   - **Account emails (added 17 Dec 2026):** confirming your email (needed to join by invite) and setting a new password used to come from Firebase's own `noreply@sitee-eeac7.firebaseapp.com`, unbranded, and Outlook put them in junk. Now `sendConfirmEmail` and `sendPasswordReset` (`functions/src/accountEmail.ts`) get the link from Firebase Auth and send it through Resend from `MAIL_FROM`, in the same look as invites. The link opens our own page, `/account-action` in the app (`apps/web/src/auth/AccountAction.tsx`), not Firebase's plain one. One a minute and 5 a day per address (`ops/mail/throttle`, keyed by a hash of the address), 30 a day in all (`ops/mail/days/{date}`, field `account`). When we can't send (over the cap, email not set up, the emulators) the app asks Firebase to send its own email instead. Password reset never says whether an account exists. Logged in `ops/mail/log` as kind `confirm` or `reset`.
4. **Device check-ins:** check-ins from the app, plus the versions and devices page. **Built 6 Nov:**
   - **The check-in:** the app writes `devices/{installId}` once signed in. The install id is random and kept on the device. It writes at most once every 20 hours per person: sooner only when someone else signs in on that device, and the rules enforce the same limit.
   - **What it records:** app version, device kind (iPhone/iPad, Android, computer), installed app or which browser, time zone, language, and the country (see below). It also records who: their id, company, role and whether they're a demo visitor.
   - **Country from the IP address (changed 16 Nov):** it used to come from the language setting's region (en-NZ → NZ), which is wrong for anyone abroad. Google adds no country header to Cloud Run functions, so before each check-in the app calls the `deviceCountry` Cloud Function (`functions/src/deviceCountry.ts`). It takes the caller's address (the first in `X-Forwarded-For`), looks it up in `functions/data/ip-country.bin` in memory, and returns only the country, or null (unknown, or offline: the check-in still goes). The address is never stored, logged or sent anywhere. The app writes the country as before, so the rules didn't change. On the emulators the address is 127.0.0.1, so the country is empty.
     - **The table** is the public-domain "user-country" table from github.com/sapics/ip-location-db (PDDL, no attribution needed; built from RIR records, BGP routes and network operators' geofeeds), packed to 4.7 MB by `node scripts/ipCountryTable.ts` (date and counts in `functions/data/ip-country.md`). It's loaded only by `deviceCountry`, on its first call. Refresh it every few months: run the script, then deploy that function.
     - **Cost:** one extra call per check-in (at most one a day per device), well inside the free 2 million a month. `maxInstances: 3`.
   - **What it doesn't record:** names, IP addresses or exact location. Office TVs don't check in. Helpers and tests are in `packages/shared/src/devices.ts`.
   - **The page** (`/devices`) is read once when opened (not live): the newest 2,000 devices. It has a period filter (day, 7, 30 or 90 days), and demo visitors are left out unless ticked. It shows:
     - the newest version and how many devices are behind;
     - counts of versions, devices, installed app or browser, countries, time zones and roles;
     - the 50 most recent check-ins.
   - **The hourly job** deletes devices not seen for 90 days (`cleanupOldDevices`).
   - **Rules:** your own record only, exact fields and limits, the right company and role, and the server's time. Only staff read them.
5. **Usage numbers:** the daily count in the hourly job, plus the numbers page. **Built 6 Nov:**
   - **When:** once a day, the scheduled `hourlyTick` counts the UTC day just finished (`countUsageIfDue`, in the scheduled wrapper, not in `runHourlyTick`). It writes `ops/metrics/days/{date}` (`packages/shared/src/usage.ts`).
   - **People:** come from Firebase Auth (free to read, no Firestore reads). "Seen" means the app refreshed its sign-in, which happens about hourly while it's open. It counts real companies only: no demo visitors, office TVs or anonymous accounts. That gives people and companies seen in 1, 7 and 30 days; people in companies; people signed up but not in a company yet; new people; and retention (of those who signed up 4 to 5 weeks before, how many were seen in the last 7 days).
   - **Reports and lessons:** count queries per real company (submissions by `syncedAt`; training XP events). This needs the new `xpEvents` index (source, createdAt). It also counts new companies.
   - **Photo storage watch (asked for 6 Nov):** reads the bucket's size (`storage/v2/total_bytes`, measured by Google once a day) and this month's downloads (`network/sent_bytes_count`) from Cloud Monitoring, as a plain REST call with the functions' own credentials. At 80% of the free 5 GB stored, or downloads at or on track for 80% of the free 100 GB a month, the tool shows a red warning on the Overview and Usage pages: time to decide on Cloudflare R2 (PLAN backlog 9). It shows "Not available" if Monitoring can't be read, and always on the emulators.
   - **The page** (`/usage`): the latest day, 7 and 30 days, totals, retention and photo storage, plus daily bar charts for 12 weeks.
   - **The seed adds 12 weeks of made-up numbers**, with storage past the warning line. **Built 6 Nov:**
   - **When:** the scheduled hourly job counts the UTC day just finished, once, in its first run after midnight, into `ops/metrics/days/{date}` (`countUsageIfDue`, `countUsageFor` in `functions/src/ops.ts`). It costs one read an hour to check, plus one count query per company per number. It lives in the scheduled wrapper, not `runHourlyTick`, so the tick's tests don't count the whole emulator.
   - **People, from Firebase Auth** (no database reads), counting real companies only:
     - seen in the last day, 7 days and 30 days, using each account's last sign-in refresh, which updates about hourly while the app is open;
     - companies with someone seen;
     - all people in companies;
     - signed up but not in a company;
     - new people;
     - retention: of those who signed up 4 to 5 weeks earlier, how many were seen in the last 7 days.

     Demo visitors and office TVs sign in anonymously and are left out. The counting is `peopleUsage` in `packages/shared/src/usage.ts`, with tests.
   - **Reports and lessons, as count queries per real company:** reports that reached us that day (`syncedAt`), lessons and training passed (`xpEvents` with source `training`; this needs the new `source + createdAt` index in `firestore.indexes.json`), and new companies.
   - **The page** (`/usage`) shows the latest day with 7- and 30-day totals, the totals, retention, and six plain bar charts for the last 12 weeks. It's read once when opened. The emulator seed adds 12 weeks of made-up numbers.
6. **Companies (read-only):** the companies page, with the look log. **Built 6 Nov:**
   - **Staff never read a company directly.** The rules give the staff claim no company. Two staff-only Cloud Functions return what the tool shows (`functions/src/companies.ts`).
   - **`staffCompanies` (the list, `/companies`):** every real company, with:
     - name, when it was created, people, projects;
     - last active, from its people's sign-in accounts;
     - whether the dashboard and open leagues are on, and the Procore company it's linked to.

     Demo sandboxes are counted, not listed. The list has a search box. Listing isn't logged: it's names and counts only.
   - **`staffCompany` (one company, `/companies/{id}`):** writes the look to `ops/looks/log` (who, their email, which company, when) before reading anything. Then it returns:
     - projects and their zones;
     - people: name, role and last active (no emails);
     - forms and lessons: name, type, role, how often, on or off;
     - the 20 newest reports: which form, when, which zone and by whom, never the answers or photos.
   - **The look log is visible** at the bottom of the companies list (the 20 most recent) and on each company (its own). Only Cloud Functions write it. Nobody can change or delete it.
   - **Tests:** sandboxes aren't listed, listing isn't logged, opening is logged once, and reports carry no answers. In development, one open is one logged look, even though React runs effects twice.

## App map (built 6 Nov)

`/map` in this tool is a clickable map of every screen in the app.
- **Each screen** shows who sees it, what each button does, and where it goes.
- **Clicking a screen** draws arrows to the screens its buttons open, and lists the screens that lead to it.
- **Filters:** "Show what this person sees" for one role (foreman, admin, demo visitor and so on), and search.
- **Planned screens** (not built yet) have dashed boxes.
- **The link follows what's selected** (e.g. `/map#company`), so you can share one screen.

The list of screens is `apps/ops/src/mapScreens.ts`. It must change whenever a screen or button does (CLAUDE.md).

## What you'll need to do (when we get there)

- **Step 1 deploy:**
  1. Create the second site: `npx firebase hosting:sites:create sitee-ops --project sitee-eeac7`. Site names are shared by everyone, so if it's taken, pick another and I'll change `firebase.json` and `deploy:ops`.
  2. Put your Google address in `functions/.env.sitee-eeac7` as `STAFF_EMAILS=you@example.com`.
  3. Deploy `claimStaff`, the rules and the site.
  4. In the Firebase console, go to Authentication → Settings → Authorized domains and add `sitee-ops.web.app`, so Google sign-in works there.
- **Step 2 deploy** (with step 1's, or after it): the functions `staffTicket` (new) and `claimStaff`, one at a time; the Firestore and Storage rules; the web app (dot and replies); and the ops site.
- **Step 3 (email):**
  1. **Verify a domain in Resend** (Domains → Add domain, then add the DNS records it shows at your domain's registrar). Until then, Resend's test sender `onboarding@resend.dev` only delivers to the email on your Resend account, so customers wouldn't get replies.
  2. In `functions/.env.sitee-eeac7`, add `MAIL_FROM="Site Streak <help@yourdomain.com>"` (an address on the verified domain). Optionally add `MAIL_REPLY_TO=` with where people's email replies should land.
  3. `npx firebase functions:secrets:set RESEND_API_KEY --project sitee-eeac7`, and paste the key when it asks.
  4. Deploy `staffTicket`.
  5. For new-ticket emails: add `MAIL_TICKETS_TO=support@sitestreak.app` to `functions/.env.sitee-eeac7` and deploy `onTicketCreated`.
- **Website traffic (part 5):**
  1. In Cloudflare: Analytics & Logs → Web Analytics → Add a site → `sitestreak.app`. It shows a JavaScript snippet: the `token` in it goes on the website. The site's **site tag** is in its settings (Manage site).
  2. Your **account ID** is on the account's home page (Account details), or in the dashboard address after `dash.cloudflare.com/`.
  3. My Profile → API Tokens → Create Token → Custom token: permission **Account → Account Analytics → Read**, for your account only. Copy it once.
  4. `npx firebase functions:secrets:set CLOUDFLARE_ANALYTICS_TOKEN --project sitee-eeac7`, and paste the token.
  5. Add `CLOUDFLARE_ACCOUNT_ID=` and `CLOUDFLARE_SITE_TAG=` to `functions/.env.sitee-eeac7`, then deploy `staffWebTraffic`, the web app (privacy policy) and the ops site, and the website with the beacon.
- **Step 6 deploy:** the functions `staffCompanies` and `staffCompany` (new), then the ops site.
- **Step 5 deploy:** `deploy:rules` (it also deploys the new index; give it a few minutes to build), then `hourlyTick`, then the ops site. The first numbers appear after the next midnight UTC.
- **Step 6 deploy:** the functions `staffCompanies` and `staffCompany` (new), then the ops site.
- **Step 5 deploy:** the Firestore indexes (`npm run deploy:rules` deploys them) before `hourlyTick`, then the ops site. The first numbers appear after the next midnight UTC. If "Not available" shows for storage, the functions' service account needs the Monitoring Viewer role (Google Cloud console → IAM).
- **Also (optional, free):** a Google Cloud budget alert as a backstop. Billing → Budgets & alerts → Create budget, for the project, US$1. It emails you if anything starts costing money.
- **Step 4:** when there's a privacy policy (there isn't one yet; the stores need one), say that once a day the app records its version, device type, browser, time zone and language with the person's account, to find bugs and know which versions are in use, and keeps it for 90 days. **Deploy:** the Firestore rules, then `hourlyTick`, the web app and the ops site.
