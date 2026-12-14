# Connecting Site Streak to other programs (design, 4 Nov 2026, to agree before building)

Companies that already run Procore, Smartsheet or similar should not have to enter a report twice. When someone completes a form in Site Streak, the company's admin can have it sent on automatically. Site Streak stays the place where the work is done and rewarded; the other program keeps its records complete.

Status: you chose **Procore first** (4 Nov). The Procore Daily Log is built, server and screens, and tested against a stand-in for Procore (functions/src/procore.ts). The screens are Company → Connections (connect, match projects, send log with Try again) and, on each form, Send to other programs. Projects can also be imported from Procore (Company → Projects and zones → Import from Procore): name, address and time zone (Procore's `tz_name`, else its `time_zone` if readable, else the company's other projects' with a note to check), with top-level Procore locations as zones, already matched. Refresh from Procore picks up renamed projects and locations and new top-level locations; it never deletes zones or changes time zones. Earned value plans can also bring a matched project's Budget in from Procore (read only; docs/EARNED_VALUE.md, step 3c), so the Procore app needs Budget read permission as well as Daily Log write. Nothing has been tried against real Procore yet: that needs a Procore developer account and its sandbox. Until it has, the Procore screens are hidden on the live site (13 Nov 2026): they show in local development (`npm run dev`), in a web build made with `VITE_PROCORE=on`, or for a company already connected (`PROCORE_ON` / `useProcoreShown` in apps/web/src/admin/Connections.tsx). Once the sandbox checks pass, add `VITE_PROCORE=on` to apps/web/.env.production and deploy the web app.

**Built so far (server):**
- Linking: `startProcoreLink`, then `procoreCallback` (Procore's sign-in sends the admin back here), then `chooseProcoreCompany` if their login belongs to several companies. The link is checked against the companies the admin's Procore login belongs to, and only works once the company has installed Site Streak in Procore.
- `procoreProjects` lists the company's Procore projects so the admin can match them, and `disconnectProcore` removes the link.
- Form setting `procore: { target: 'dailyLog', when: 'sent' | 'reviewed', fields: { questionId: 'workers' | 'hours' } }`.
- Outbox `orgs/{orgId}/outbox/{submissionId}_procore`, sent by `onOutboxWrite`:
  - one Notes entry with every answer and the photos, and a Manpower entry for matched numbers;
  - what's already created is remembered, so a retry never sends it twice;
  - waits between tries: 5 min, 15 min, 1 h, 3 h, 6 h, 12 h, then a day (twice), then it's marked failed;
  - the hourly job wakes due retries;
  - the admin can `retrySend`.
- Rules: only the admin reads the connection and the send log, and can change only the project matching.
- Setup when going live: the Procore app's client ID and redirect URI go in `functions/.env` (`PROCORE_CLIENT_ID`, `PROCORE_REDIRECT_URI`); the client secret goes in Secret Manager (`firebase functions:secrets:set PROCORE_CLIENT_SECRET`), which must be done before deploying functions with the client ID in `functions/.env` (until the client ID is there, the functions don't ask for the secret and say Procore isn't set up). For the developer sandbox, also set `PROCORE_LOGIN_BASE=https://login-sandbox.procore.com` and `PROCORE_API_BASE=https://sandbox.procore.com` (checked against Procore's docs 6 Nov 2026). The values live in the gitignored `functions/.env.sitee-eeac7`, set up 6 Nov with the sandbox client ID. The Procore app must ask for Daily Log write permission, and list the redirect URI. Items marked *(check)* need confirming against the vendor's current docs or terms before we build.

## What the admin sees

**Company → Connections** (admin only):

- **Procore**: Connect, pick the Procore project for each Site Streak project, then per form choose where it goes.
- **Smartsheet**: Connect, then per form pick (or create) a sheet.
- **Webhook**: paste a URL; every report is posted there. This covers Zapier, Make, Power Automate and in-house systems.

**In the form editor**, a new "Send to" section per form:

- Target: none, Procore Daily Log, Procore Inspection, Procore Observation, Smartsheet sheet, or Webhook.
- When: as soon as it's sent, or once it's been reviewed (so only checked reports go across). *(Your decision, see below.)*
- Field matching: each Site Streak question is matched to a field in the other program. Sensible guesses come first (e.g. "Labour on site" → Procore Manpower log "workers"); the admin adjusts them. Questions left unmatched go into a notes field, so nothing is lost.

**On each report** (history view, and for the admin a Connections log): "Sent to Procore ✓ 14:02", or "Couldn't send: Procore project not found. Retrying." with a "Try again" button.

## Procore

| Site Streak form | Procore tool | How |
| --- | --- | --- |
| Daily site report | **Daily Log** | One Notes log entry with the summary and unmatched answers; a Manpower log entry from the labour numbers; weather if the form asks for it *(check which log types can be created by API)*. Photos go into the Notes log as attachments, or into the Photos tool. |
| Quality / H&S / environmental inspection | **Inspections** | Creates an inspection from the Procore inspection template the admin picks, and sets each item's response (Yes→Pass, No→Fail, N/A→N/A) from the matched questions. Photos attach to the item. |
| Something found (e.g. "Hazard found: yes") | **Observations** | Optional: a "No" or "Hazard" answer also raises an Observation with the photo, so it gets assigned and closed out in Procore. |

**Connecting.** Procore uses OAuth 2.0. The simplest fit is a Procore **custom app** of the "data connection" type:

1. We register the Site Streak app once in Procore's Developer Portal (free; it includes a sandbox company to test against).
2. Each company's Procore admin installs it in Procore (Company Admin → App Management → Install Custom App), using a key we give them, and grants it access to the tools it needs.
3. Site Streak then signs in as that app with its own client ID and secret, which are kept in Google Secret Manager and never in the app or the repo.

There are no per-person Procore logins, and no tokens to store per company. The app only gets the permissions the company's admin gave it.

*(Check)* whether a custom app installed by a single company can use real (production) Procore data without becoming a verified Marketplace partner, and whether the partner programme has fees. Procore's own pages differ on fees, and the production-access page needs reading in full. Listing on the public Procore App Marketplace is optional and later: it needs Procore's partner agreements and review.

## Smartsheet

- **Connecting:** the admin pastes a Smartsheet API access token (Smartsheet's API needs a Business or Enterprise plan *(check)*). It's stored encrypted, server-side only. OAuth can come later if companies prefer it.
- **Sending:** each form maps to a sheet: one row per report, one column per question, plus date, project, zone and the person's name. Photos are attached to the row.
- **Limits:** Smartsheet allows about 300 calls a minute, and a file upload counts as 10. Rows are added in batches, and photo uploads are spaced out and retried if Smartsheet says to wait.

## Webhook (everything else)

- The admin sets a URL. Each report is POSTed there as JSON: form, project, zone, person, time, answers (question label → answer), review stars, and links to the photos.
  - The photo links expire after 7 days.
  - Each request is signed with a secret, so the receiver can check it came from Site Streak.
- Zapier, Make or Power Automate can pass this on to almost anything, Smartsheet included. Their webhook triggers may need a paid plan on the company's side *(check)*.

## How it works inside

- **Outbox.** Each report to send becomes a job at `orgs/{orgId}/outbox/{id}` with fields `{ target, submissionId, status: pending | sent | failed, attempts, lastError, sentAt, externalId }`. A Cloud Function sends it as soon as the job appears. Failures are retried by the existing hourly job, with no new scheduled job, backing off for up to 3 days and then marked failed for the admin. `externalId` (the Procore or Smartsheet id) stops a report being sent twice.
- **Secrets.**
  - Site Streak's own Procore client secret and the encryption key live in Secret Manager (a handful of secrets is within its free tier).
  - Smartsheet tokens and webhook secrets are stored encrypted in `orgs/{orgId}/private/connections`. The security rules let no client read or write them.
  - Only the admin sees connection settings.
- **Only the company's own data** goes to its own accounts. Nothing crosses to other companies (the league privacy rule is unaffected).
- **Running costs (Firebase free tier):** about 1 extra function call per report, plus the photos sent on. Example: 50 reports a day × 4 photos × ~300 KB ≈ 1.8 GB a month of outgoing data, against 5 GB free a month on Cloud Functions *(check current quotas)*. Fine for the pilot; to watch as companies grow.

## Build in steps

1. **Outbox + webhook.** The plumbing, the Connections screen and the "Send to" section. Useful on its own via Zapier or Make.
2. **Procore Daily Log** for the daily site report, tested against the Procore sandbox.
3. **Procore Inspections and Observations.**
4. **Smartsheet.**
5. **Later, if wanted:** data flowing back, e.g. a Procore inspection assigned in Procore turns up as a task on the person's Site Streak path, and closing it in Site Streak closes it in Procore.

## Other tools (backlog, asked for 5 Nov 2026)

Procore is the first connection, built so others can follow: each is another sender on the same outbox (queue, retries, send log, Try again), with its own Connect button under Settings → Connections, its own "Send to" choice on each form, and where it makes sense, importing projects and zones. Likely candidates, to confirm with real customers before building (each needs its API, terms and fees checked *(check)*):

| Tool | Who uses it | What Site Streak would send (or import) |
| --- | --- | --- |
| **Webhook** (Zapier, Make, Power Automate) | Anyone | Every report as JSON. One build covers hundreds of tools, so it's the cheapest next step. |
| **Autodesk Construction Cloud** (Autodesk Build, the old BIM 360 and PlanGrid) | Procore's main rival, mid to large contractors | Daily logs, forms/inspections and issues *(check which can be written by API)*; import projects and locations. |
| **SafetyCulture** (iAuditor) | Very common for H&S inspections | H&S and quality inspections as completed inspections, with photos. |
| **Microsoft 365** (SharePoint lists, Excel, Teams) | Most companies, including smaller ones | A row per report in a SharePoint list or Excel table; a message to a Teams channel; PDFs to a SharePoint folder. |
| **Google Workspace** (Sheets, Drive) | Smaller companies | A row per report in a Google Sheet; PDFs and photos to a Drive folder. |
| **Smartsheet** | Project teams that plan in it | A row per report, photos attached (already in this design). |
| **Fieldwire** | Site teams, punch lists and tasks | Tasks and inspections *(check)*; import projects. |
| **Oracle Aconex** | Large projects, document control | Completed reports as documents or forms *(check)*. |
| **Buildertrend** (added to the backlog 17 Nov 2026) | Home builders and remodellers, mostly small to mid-size, strong in the US | Daily logs with photos; import jobs as projects *(check whether Buildertrend offers an open API or only partner integrations, and its terms and fees)*. |
| **Others on request** (e.g. Sitemate Dashpivot, HammerTech, Trimble Viewpoint) | Depends on market | Decide case by case; the webhook may be enough. |

Order to suggest: webhook, then the tool your first paying customers actually use (ask them), then Microsoft 365. Which connections a plan includes is part of pricing (PLAN.md backlog, item 5).

## Decisions for you

1. **Order:** webhook first (quickest, covers many tools through Zapier or Make), or Procore first?
2. **When to send:** as soon as a report is sent, after it's reviewed, or chosen per form?
3. **Which Procore tools** do your pilot companies actually use for daily reports, H&S and quality? (Daily Log, Inspections, Observations, or their own custom forms?)
4. **Procore developer account:** you'd create one at developers.procore.com (free) so we can register the app and use its sandbox. I can't create accounts for you.
5. **One way for now** (Site Streak → other program), with data flowing back left for later?
