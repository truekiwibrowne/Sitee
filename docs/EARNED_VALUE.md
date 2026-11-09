# Planned value and earned value (design, 6 Nov 2026)

Each project gets a simple earned value plan. The project manager reports progress weekly, and the app works out planned value, earned value and how the project is doing against its programme. This replaces both earlier ideas in docs/PLAN.md ("Progress and earned value" and the 2 Nov proposal) for the first version. Site quantities can feed it later.

## Decisions (6 Nov)

- **Progress is a % per work package, entered by the project manager** in a weekly report. Foremen's site quantities come later.
- **No actual cost yet:** planned value against earned value only (SV, SPI, and a forecast finish date). CPI and cost forecasts come when costs are added.
- **The baseline goes in from Excel** (download a template, fill it, upload it), with editing in the app.
- **Or from Procore** (7 Nov), when the project is matched to a Procore project: one package per cost code, the revised budget, still editable here. Pushing earned value back to Procore waits (see "From Procore").
- **Money is seen by project managers on that project, construction managers and admins.** Everyone else sees nothing of it. The rules enforce this.

## The terms (shown in plain words in the app)

- **Budget (BAC):** what a work package is worth.
- **Planned value (PV):** how much of the budget should be done by a date. In this version, each package's work is spread evenly from its planned start to its planned finish.
- **Earned value (EV):** budget × % complete.
- **Schedule variance (SV):** EV − PV. Negative means behind.
- **Schedule performance index (SPI):** EV ÷ PV. Below 1 means behind; 0.9 means a tenth behind.
- **Forecast finish:** the planned length ÷ SPI, from the project's start. It's rough, and labelled as such.

## Data

- **The plan:** `orgs/{orgId}/evPlans/{projectId}`, one document per project:
  - currency;
  - up to 200 work packages, each with id, code, name, budget, planned start and finish, an optional zone, and the Procore cost code it came from (`procoreCostCodeId`, or null);
  - who last changed it, and when.
- **Writing the plan:** only the `saveEvPlan` Cloud Function writes it, after checking it (zod: unique codes, finish on or after start, budget above 0). Admins, construction managers and that project's project managers can save it.
- **Reading the plan:** the same people can read it (rules, with tests).
- **Snapshots (step 2):** `orgs/{orgId}/evPlans/{projectId}/snapshots/{date}`, one per report: % per package, PV, EV, SV, SPI and flags. Written only by Cloud Functions, and read by the same people as the plan.

## Build steps (each stopped and checked)

1. **The plan (built 6 Nov):**
   - **Shared code:** `packages/shared/src/earnedValue.ts` holds the schema, planned share and planned value, reading the Plan sheet (dates as 2026-11-30 or 30/11/2026, money with or without commas), and keeping package ids by code on re-upload. All of it has tests.
   - **Rules:** a `seesProjectMoney()` check controls reading the plan, with tests.
   - **`saveEvPlan`** (`functions/src/earnedValue.ts`): checks the plan and who's saving it, and that zones are on the project, with tests.
   - **Admin project page** (`apps/web/src/progress/EvPlanEditor.tsx`): the "Earned value plan" section on Company → project. It shows the budget, planned % by today, the plan's span and the currency, then the packages (tap one to edit or remove it, or add one). It also has Download as Excel / the template, Upload from Excel, and Save the plan / Undo changes.
   - **Local seed:** a 7-package plan for Riverside Apartments in UGX.
   - **Only on the admin's project page** (since 9 Nov): project and construction managers send the weekly report but don't see the editor or the figures in the app.
2. **The weekly report (built 6 Nov):**
   - **The question:** a new "Earned value (% per work package)" question type (`earnedValue`). Its answer is `{ packageId: { pct, note? } }`, with no money. It's in the form editor and the Excel form sheet. Procore's daily log leaves it out.
   - **The starter form:** "Earned value report" (`earned-value-report`), with Progress (earned value) and a Catch-up plan (text).
   - **Filling it in** (`apps/web/src/progress/EvField.tsx`): the report starts from the last report's %s. Each package shows its planned % by today and last report's %. A % that goes down needs a note, and the report won't send without it. Jumps over 25 points are pointed out.
   - **The server** (`recordEvSnapshot`, called from `handleSubmission`): works out the snapshot for the report's day in `evPlans/{projectId}/snapshots/{date}`. Packages that aren't reported carry over last time's %, flagged "not reported"; drops are flagged "down" (with the note), and big rises "jump".
   - **XP:** reports with an earned value answer get no speed bonus.
   - **History and reviews** (`EvAnswerView.tsx`): show overall % done against the plan's %, "on plan / ahead / behind (SPI)" (within 2% counts as on plan), and each package with last report's %, the planned %, flags and notes. They show no money.
   - **Rules:** snapshots are read like the plan, and only Cloud Functions write them.
   - **The local seed** adds the form, last week's figures and an open report for Pat, the project manager.
   - **Tests:** the snapshot maths and missing notes in shared; the whole report → snapshot → XP flow in functions; who reads snapshots in the rules.
3. **Seeing it (built 7 Nov):**
   - **Where:** the "Earned value" section on the admin's Company → project page (`apps/web/src/progress/ProjectProgress.tsx`). A work role with the admin tick sees it under Admin. The worker app had a Progress tab until 9 Nov; it was taken out to keep the app about tasks, XP and streaks.
   - **The figures** are as at the last report: the current plan valued at that day with that report's %s (`evStatus`), shown as % done against the plan's %, schedule in words with SPI, earned value and SV, and a rough forecast finish (`forecastFinish`: the plan's length ÷ SPI, from its start).
   - **The chart:** the plan line (`plannedCurve`, weekly from start to finish) against each report's earned value, as % of the budget, with today marked. Drawn as plain SVG, no chart library.
   - **Work packages:** a bar for % done with a mark at the planned %, earned of budget, and how far ahead or behind; sorted in plan order or most behind first.
   - **Reports:** the last eight, with % done, the change since the one before and SPI, plus how many packages the last one flagged. The flags and notes themselves stay on the report, in reviews and history.
   - **Editing:** "Edit the plan" opens the same plan editor for project managers and construction managers. "Back to progress" shows only once nothing is unsaved.
   - **Local seed:** six weekly reports, ending last week and a little behind the plan.
3b. **The company dashboard (built 7 Nov):**
   - **Data:** `orgs/{orgId}/dashboard/earnedValue`, one entry per project: the plan line and the last 52 reports as % of the budget, % done and planned at the last report, SPI and forecast finish. No money, because paired TVs read it. `evDashboardEntry` in shared builds it.
   - **Kept up to date** by `refreshEvDashboard` (functions/src/earnedValue.ts) after each report, each plan save and each deleted project. A plan with no packages leaves the dashboard.
   - **Rules:** read by admins and the company's paired TVs, like `dashboard/live`; only functions write it.
   - **The tile** (`apps/web/src/dashboard/EvTile.tsx`): one per project, taking turns with the spotlight and charts in the big tile, the slides and the All tiles cell; stacked on a phone. A TV can leave it out ("Earned value" in its tiles). The chart is shared with the project page (`progress/EvLines.tsx`).
3c. **From Procore (built 7 Nov, tested against a stand-in only):**
   - **The button:** "Import from Procore" (later "Update from Procore") in the plan editor, shown when the company's Procore link has this project matched. Project and construction managers may now read `connections/procore` (no secrets in it) to know that; only the admin still changes it.
   - **`procoreBudget`** (functions/src/procore.ts): for the same people who can save the plan, not in the demo. It reads the project's budget views and picks the standard one, then its detail rows (`/rest/v1.0/budget_views/{id}/detail_rows`). Lines are added up per cost code (labour, materials and so on together). The budget is the revised budget: Procore's `revised_budget` column when the view has it, else original + budget modifications + approved COs. Cost codes with nothing on them are left out and counted. Dates come from Advanced Forecasting (`/rest/v2.0/companies/{c}/projects/{p}/advanced_forecastings/rows`) when it's set up: a cost code runs from its earliest line's start to its latest's finish, or has no dates if any line lacks them. The currency is Procore's.
   - **Merging** (`mergeProcoreBudget` in shared): a package linked to the cost code, or the first time one with the same code, takes Procore's budget, and its dates if Procore has them. Its code, name and zone stay as set here. New cost codes are added. Nothing is removed: cost codes gone from Procore are listed for the person to deal with. It lands as a draft listing what was added and changed; packages without dates show "Needs planned dates", and the plan saves once they all have them. An Excel re-upload keeps each package's Procore link.
   - **Read only:** nothing is written to Procore.
   - **To check against Procore's sandbox** *(check)*: the field names (`cost_code` as "03-300 - Name", the amount columns, `revised_budget`), that the standard view is found by name, and the forecasting endpoint and its answer. Procore's reference pages were read through third-party copies on 7 Nov. The Procore app needs **Budget** (read) permission, which each company's Procore admin grants when installing it.
   - **Pushing earned value back to Procore (later, not decided):** Procore's only % complete comes from installed quantities (Field Production Report); there's no earned value field. Writing to Forecast to Complete would overwrite the PM's cost forecast, so no. Options to look at in the sandbox: a custom budget column if the API can write one, or a weekly summary posted to the project.
4. **Later:**
   - actual cost (CPI, cost forecast);
   - site managers' or foremen's quantities feeding %;
   - S-curve plans instead of even spreading.
