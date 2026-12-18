# Site Streak – App Plan & Architecture

## Overview

Site Streak (working title) is a mobile-first web app that turns daily site reports, QC checks and task handovers into a Duolingo-style game, so reports arrive complete, on time and checked by someone else.

Design principles:

- **Under 5 minutes a day on site.** One thumb, big buttons, works offline on cheap Android phones.
- **Reward quality, not volume.** XP is multiplied by the reviewer's star rating.
- **Every report gets a second pair of eyes.** The level above, or a peer from another site, reviews it.
- **Configurable without code.** Admins set task templates, fields and unlock rules in Settings.
- **Reports drive real outcomes.** They feed progress claims, earned value and a site health score.

## Roles and features

Each role has its own recurring tasks, reviews the level below (or a peer), and can assign one-off tasks downward.

| Role | Own tasks | Reviews | Assigns to |
| --- | --- | --- | --- |
| Foreman | Daily site report, QC hold points, toolbox talk, quantities installed | None | None |
| Site manager | Approvals, NCRs, progress and materials, weekly summary | Own foremen + 1 foreman report from another site | Foremen |
| Project manager | Programme vs actual, variations, set team quest | 1 site manager summary from another project | Site managers |
| Construction manager | Portfolio review, monthly targets | PM monthly reports | Project managers |
| Admin | Templates, users, sites, baseline import | None | None |

**MVP (pilot on 2 sites):** sign-in and roles, sites and projects, fixed templates (daily report, hold point), Today screen, offline report with photos, site manager review with stars, XP, streaks, weekly league, Brix mascot with core animations.

**Later:** Settings template builder, unlock rules, assigned-task cascade with sub-tasks, cross-site reviews with accuracy scoring, team quests, push notifications, BoQ import, earned value, site health, PDF export, reward store.

## Learning and training

Line managers assign learning the same way they assign any task: site managers to foremen, PMs to site managers, construction managers to PMs.

- **Micro-lessons:** a 2–5 min video plus a short quiz. No skipping ahead, questions shuffled, XP only on a pass. Videos can be downloaded on Wi-Fi to watch offline.
- **Trainer sessions:** attendees check in by scanning the trainer's QR code, which expires after the session. The trainer then signs each person off as competent or needing more practice.
- **Skill paths:** lessons unlock in order per role and end in a badge such as Hold-Point Inspector. A task can require a badge before it unlocks.
- **Training record:** each person's lessons, sessions and sign-offs, exportable for HR, compliance or client reporting.

Adds four collections: trainingModules, trainingSessions, attendance and competencies.

## Look and feel

Friendly and playful, built around an original mascot rather than borrowed Duolingo assets.

- **Palette and type:** cream background #FFF7E8, ink #24324A, sunny yellow #FFC93C (primary), teal #2BB3A3 (done), coral #FF7A59 (QC). Nunito font. Chunky rounded buttons with a 4 px bottom shadow that press down on tap.
- **Brix the mascot:** a brick in a yellow hard hat. States: idle bob, cheering (task done), worried (streak at risk), sleeping (day off), surprised (Hawk Eye catch). Start as an SVG animated with Framer Motion; move to Rive later for a proper state machine.
- **Task path:** today's tasks sit on a winding path. Done nodes are teal, the current one pulses, locked ones show who they're waiting on, and a daily chest sits at the end.
- **Moments of delight:** confetti and an XP count-up on submit, a streak flame that grows at 7, 30 and 100 days, a league promotion animation, light haptics.
- **Rewards:** badges, streak freezes, league promotions, plus real rewards the admin sets (airtime, PPE, site lunch).
- **Restraint:** respect reduced-motion settings, sound off by default, no animation slows down a submit.

## Architecture

```
Phone app (PWA) ──data, photos──▶ Firebase project
      ▲                             ├─ Auth (phone OTP, role claims)
      └──────────push───────────────├─ Firestore (tasks, reports, XP; offline sync)
                                    ├─ Storage (site photos, ~300 KB each)
                                    ├─ Scheduler (daily task run, league reset) ──▶ Cloud Functions
                                    ├─ Cloud Functions (XP, streaks, unlocks, review routing, EV maths)
                                    │     ▲ triggered by Firestore writes; writes XP back
                                    ├─ Push / FCM (nudges, unlocks)
                                    ├─ Hosting (serves the PWA)
                                    └─ App Check (blocks bots)
GitHub repo (code only) ──Actions deploy──▶ Hosting
```

The phone talks to Firebase directly. Scoring, unlocks and review routing run only in Cloud Functions, triggered by Firestore writes or the scheduler. GitHub holds the code; photos go to Firebase Storage, not the repo.

- **Web app:** React + TypeScript + Vite as a PWA, Tailwind, Framer Motion (Rive later for Brix). Wrap with Capacitor later if you need app-store builds.
- **Firebase:** Hosting, Auth (phone code login suits site staff), Firestore with offline persistence, Storage, Functions v2, scheduled functions, FCM push, App Check.
- **GitHub:** monorepo with `apps/web`, `functions` and `packages/shared`. Actions run lint and tests on each PR, deploy a preview channel, and deploy live on merge to main.
- **Local dev:** Firebase Emulator Suite for everything, including security-rule tests.

## Data model and task engine

All data sits under `orgs/{orgId}/` so several companies can share one Firebase project. Roles and orgId live in Auth custom claims.

| Collection | Holds | Key fields |
| --- | --- | --- |
| users | One doc per person | role, siteIds, xpTotal, streak, streakFreezes, league, reviewAccuracy |
| projects, sites | Where work happens | name, timezone, members, baselineId |
| taskTemplates | Recurring task definitions (Settings) | role, frequency, dueTime, xp, fields[], reviewRule, unlockRules[] |
| tasks | Every task instance, recurring or assigned | templateId, assigneeId, assignedById, siteId, dueAt, status, dependsOn[], parentTaskId |
| submissions | What was filled in | taskId, answers, photos[], gps, capturedAt, syncedAt |
| reviews | Ratings and checks | submissionId, reviewerId, stars, checks, comment, crossSite, auditedBy |
| xpEvents | Append-only XP ledger | userId, source, amount, multiplier, createdAt |
| leagues/{weekId}/members | Weekly league tables | userId, tier, weeklyXp, rank |
| quests | Team goals | scope, target, progress, reward, endsAt |
| trainingModules, trainingSessions, attendance, competencies | Learning (Phase 2) | module content and quiz / session, trainer, QR token / check-ins / sign-offs and badges |
| boqItems, progressEntries | Earned value (later) | unit, qty, rate, plannedDates / qtyInstalled, verifiedBy |

How the engine runs:

1. A scheduled function makes each person's tasks from the jobs in Assign (see "Assigning") just after midnight site time, up to the end of the month; saving a job, or someone joining or moving project, makes them straight away.
2. A task starts `locked` if its unlock rules aren't met. When any task completes, a function re-checks its dependents, unlocks them and notifies the assignee.
3. Assigned tasks (including training) can only go to a lower role in the same project. XP is capped by role, and a parent task completes when all its sub-tasks do.
4. On submit, a function creates review tasks: the own site manager, one random cross-site reviewer, and a 10% audit sample for the level above.
5. XP, streaks and leagues are calculated server-side only and written to the xpEvents ledger. The app never writes XP itself.

Task status runs `locked → open → submitted → reviewed`, with `late` and `excused` as side states.

## Assigning (9 Nov 2026)

One place hands out work: **Assign**. Forms (and lessons) say only *what* the work is: the questions, type, XP, who checks it, and whether it can be done early. A **job** (`orgs/{orgId}/schedules`) says the rest:

- **Who:** one person (managers: the roles below them, ASSIGNS_TO), or, for admins, **everyone in a role** ("everyone who's a foreman"). People who join that role or project later get it too.
- **What:** any form or lesson. Forms are no longer tied to a role.
- **Where:** for a person, a project or one of its zones. For a role, one project or every project; foremen and site managers do it once in each of their zones, lessons once per person on their first project.
- **How often:** once, every day, every work day (Mon–Sat), weekly on chosen days, monthly on dates (31 = last day), monthly on a weekday (the 1st–4th or last Tuesday, say), or yearly on dates. From a day, until a day or until it's stopped. An optional due time.

Saving a job puts the rest of this month's tasks on people's paths straight away (any due earlier today are skipped); the hourly job makes later months. So do someone joining the company, or an admin changing their role or projects. Cancelling a job takes its tasks still to do off people's paths; done ones stay. The Excel sheet on Assign does the same for many jobs at once (person jobs; "2nd Tue" / "last Fri" for monthly on a weekday; a blank end date runs until stopped).

**Moving over:** until 9 Nov 2026 each form carried its own role, projects, frequency and due times, and the hourly job made tasks for everyone in that role. The hourly job turns each such form into role jobs (one per role, project and due time, ids `f_{formId}_{role}_{project|all}_{time}`, "set by the company") and marks the form `jobsMade`. Role jobs use the same task ids forms did, so tasks already made are kept and linked to their job rather than made twice. A new company's starter forms become jobs the same way at the first hourly run. Code: `packages/shared/src/planner.ts` (planJob, jobsFromForm), `functions/src/jobs.ts`, `functions/src/assign.ts`, `apps/web/src/foreman/AssignScreen.tsx`.

## Email reminders (18 Dec 2026)

Until push notifications work, people get email reminders (Resend, from `MAIL_FROM`), at most a few a day, in the time zone of their first project (the one their streak follows). Rules and timings in `packages/shared/src/reminders.ts`; sending in `functions/src/reminders.ts`, run by the hourly job (no new schedule); wording in `functions/src/mail.ts`.
- **Today's tasks:** from 6 am (not after 11 am): the tasks on their path today, with project and due time, plus anything a manager or admin handed out since the last one ("New since last time", with who and when it's due). Nothing due and nothing new: no email.
- **Streak about to end:** two hours before the project's knock-off (5 pm unless set), only with a streak and tasks still to do today; says whether a rain day would cover it.
- **New tasks for today:** a task for today handed out after the morning email went: one email that day at most (more that day show in the app and the next morning's list).
- **In the game's voice:** the person's own guide character (Brix, Mixa…) talks in a speech bubble; chunky tiles show their streak, the XP up for grabs and tasks left; each task shows its XP; the day before a 7/30/100 milestone it cheers for the gold lunchbox. Subjects and lines rotate by day (the same all day, so a retry reads the same). No emoji.
- Each is a tick box on Me → Email reminders (`emailReminders` on the user doc, the person's own to change; missing = all on). Admin-only accounts (no path) and demo sandboxes get none; the emulators never send.
- What's been sent is kept in `orgs/{orgId}/reminders/{uid}` and `/_company` (Cloud Functions only), so a retry never sends twice; most hours a company costs one document read and one empty query.
- **Free-tier budget:** Resend's free plan is 100 emails a day, shared with account emails (30), invites and ticket alerts. Reminders stop at 60 a day (`REMINDER_EMAILS_PER_DAY`), the streak and new-task ones at 50 so morning lists come first. The back-of-house Usage page shows each day's emails by kind; past about 80 a day it's time for Resend's paid plan (about US$20 a month).
- Needs the tasks index on `assigneeId` + `createdAt` (`firestore.indexes.json`): deploy rules and indexes, then functions.

## Progress and earned value

**Superseded for the first version by docs/EARNED_VALUE.md (6 Nov 2026):** work packages with a budget and planned dates, % complete reported weekly by the project manager, and planned value against earned value. The quantities flow below can feed it later.

Foremen log quantities, never money; the app turns verified quantities into earned value against an imported baseline.

1. **Baseline (PM or QS, once per project):** import the BoQ as CSV from the IPC workbook: item, unit, quantity, rate, planned start and finish. This gives budget and planned value.
2. **Daily (foreman):** log quantity installed against BoQ items in the site report, such as m² of slab or number of trusses.
3. **Weekly (site manager):** verify the quantities as a review task. Only verified quantities count.
4. **Calculated:** earned value = verified quantity × rate. SPI = earned value ÷ planned value. CPI only if actual costs are imported from cost or LPO records.
5. **Monthly:** compare app quantities with the QS measure for the IPC. Close agreement earns a Measurement Accuracy badge; a gap over 10% raises a flag.

Site health score = report completeness + first-time pass rate + open NCRs + SPI, weighted in Settings. Rules can create tasks, for example SPI below 0.9 creates "Submit a recovery plan" for the PM.

## Security, offline and anti-gaming

The game only works if the points can't be faked, so scoring lives on the server and evidence is checked.

- **Security rules:** users read only their own org; write only their own submissions; review only when assigned. XP, streaks, unlocks and review routing are written by Cloud Functions alone. App Check blocks scripted clients.
- **Offline:** Firestore offline persistence; photos queue on the phone and upload on reconnect; photos compressed to about 300 KB. Capture time comes from the device, and a sync more than 24 hrs late is flagged.
- **Evidence:** photos only from the in-app camera with GPS and time; duplicate photo check by image hash; geofence per site.
- **Fair play:** reviewer accuracy audits, occasional planted errors for Hawk Eye, a daily XP cap, and no reward for "zero incidents" (reward reporting instead).
- **Data care:** photos may show people, so set a retention period per org and keep access role-based.

## Build phases

Ship a small MVP to two sites first and only build settings and earned value once people are actually using it. Durations are rough estimates.

1. **Phase 0, setup (about 1 week):** GitHub repo, Firebase project, emulators, CI deploys, sign-in with roles, seed data.
2. **Phase 1, MVP (4–6 weeks):** fixed templates, Today screen, offline report with photos, site manager review, XP, streaks, weekly league, Brix and core animations. Pilot on 2 sites.
3. **Gate:** at least 90% of daily reports on time for 4 weeks of the pilot before moving on.
4. **Phase 2, workflow (about 4 weeks):** Settings template builder, unlock rules, assigned-task cascade, learning paths with trainer sign-off, cross-site reviews with accuracy, team quests, push notifications.
5. **Phase 3, progress (4–6 weeks):** BoQ import, quantities, earned value and SPI, site health, PDF export, reward store.

### Where it stands (16 Dec 2026)

The plan above was the original order. In practice, Phase 2 and 3 work went ahead before any pilot.

- **Phase 0, setup: done.** Deploys are by hand from the laptop, not from CI; GitHub runs lint, typecheck and tests only.
- **Phase 1, MVP: done and live.** The Today path for the whole month, offline reports with photos, reviews up the role ladder, XP, streaks with rain days, two lunchboxes a day, weekly leagues with the Diamond final, open leagues, Brix and the character cast, and demo sandboxes.
- **Pilot and gate: not started.** No two-site pilot yet, so the 90%-on-time gate hasn't been measured.
- **Phase 2, workflow: mostly built.**
  - Built:
    - the form builder (Tasks tab, Excel form templates);
    - forms that can't be done early, and tasks that wait on other tasks;
    - assigning (one person or a whole role, repeating jobs, Excel bulk assigning);
    - lessons as path tasks (video and quiz, one retry bought with XP);
    - the first sign-in tutorial.
  - Not built:
    - trainer sign-off (the training collections in packages/shared/src/training.ts are shapes only);
    - cross-site reviews with accuracy scoring (reviews carry a crossSite field that is always false);
    - team quests;
    - push notifications.
- **Phase 3, progress: partly built.**
  - Built:
    - earned value: work packages with % complete reported weekly, PV/EV and SPI, docs/EARNED_VALUE.md;
    - branded PDF export (a paid add-on);
    - the XP shop (lesson retries, streak freezes).
  - Not built:
    - BoQ import and quantities (boqItems and progressEntries are schemas only);
    - site health.
- **Also built, not in the original phases:**
  - the company TV dashboard;
  - the back-of-house tool (tickets, usage, devices, companies, website traffic, accounts);
  - the Procore Daily Log connection (Procore developer sandbox only);
  - the solo site diary;
  - support tickets with email replies;
  - invite emails;
  - privacy policy and terms;
  - date formats.

## Decisions (31 Oct 2026)

- **Structure:** Company → Projects → Zones. A project is one construction site (address, timezone); zones are areas within it (Block A, Level 2…). Project managers have several projects, site managers several zones; foremen work in one or more zones and file a daily report per zone.
- **XP:** base × reviewer stars (1★ ×0.5, 2★ ×1, 3★ ×1.5) × earliness (≥4 h before due ×1.25, ≥2 h ×1.1, on time ×1, late ×0.5) × speed (finished within 10 min of opening the form ×1.1), within the daily cap. Stars decide most of it so rushing doesn't pay.
- **Characters:** Brix (brick in a hard hat) is the guide. A cast of construction characters (Blocx the concrete block first; more to come, unlocking with streaks) are avatars people pick for leaderboards and profiles.
- **End-of-day reward:** a lunchbox ("crib box") instead of a chest: XP and a streak freeze.
- **Sign-in:** Google first; Apple and Microsoft to follow. Email and password behind "Use email instead". No phone sign-in.
- **Onboarding:** anyone signed in can create a company and becomes its admin; admins invite people by email with a role, projects and zones.
- **History:** people can open anything they've submitted and see what they sent, the photos and the review.

### Next steps (asked for 3 Nov 2026; proposed designs, to confirm before each is built)

Built (3 Nov):
- **One path per person for the whole month, like Duolingo** (every role). Earlier days at the top, today, then later days in sky blue, to the end of the month; no dates shown. The hourly job makes every task from today to month end. Reviews of other people's reports are stops on the path like any other task (dated the day the report arrives). Tasks can be done in any order, early (unless the form turns off "Can be done early": then each opens on its day, enforced in rules) or late (earliness ×0.5). Opening the app scrolls to today's next task.
- **Two lunchboxes a day.** Each day's tasks, in due-time order, are split into two halves, each ending in a lunchbox that opens once every task before it on the path is done (earlier days too, so an overdue task blocks later boxes). A task done after its day loses that day's boxes after it. Box 1 is gold if its half was finished by lunch (project lunch time, default 12:30), silver within an hour after, bronze later; box 2 the same against knock-off (default 17:00). Opening is a Cloud Function that rolls the reward: XP for the tier, plus maybe a streak freeze, a costume (shades, goggles, moustache, bow tie, dust mask) or a prize character (Digga, Barrow, Tapey, Lev). The six original characters stay free. Me has the wardrobe.
- **Managers assign forms** ("as needed" ones first) to people below them for a day and time, see that person's week and month while assigning, and review what comes back.
- **Starter forms for every role:** daily site walk (site manager), weekly progress report (project manager), leadership site visit and monthly management review (construction manager). New companies get the walk, the progress report and the site visit by default.
- Still to add: an admin setting for each project's lunch and knock-off times.

Built (3 Nov, later): admins edit a project's name, address, time zone (upcoming tasks keep their clock times) and lunch/knock-off times, or delete it (zones and tasks still to do go; sent reports stay). Admins delete forms (hidden, tasks still to do removed; past reports keep their questions). Assigning follows the ladder in ASSIGNS_TO, and admins assign to every role from an Assign tab. Site managers and up have their own Assign tab in the bottom bar (Today · Assign · League · Me); foremen don't assign, so they don't see it. The Learn tab is gone.

Asked for 3 Nov (to build next, in this order):
- **Excel form templates (built 3 Nov):** admins download a blank template (Forms → New form) or any form (Download as Excel in the editor), edit it, and upload it (New form → From an Excel file). It opens in the form editor to check before saving; problems are listed with their sheet and row. Rows ↔ form logic in packages/shared/src/formSheet.ts.
- **Excel bulk assigning (built 3 Nov):** on Assign a task, "Lots of tasks? Use Excel": download a Tasks sheet with drop-downs for the people, forms and places that manager can use (ASSIGNS_TO), fill one job per row (person, form, where, start, end, repeat once/every day/work days/weekly/monthly, days, due time) for a week, a month or the whole project (up to three years), and upload it. The app checks the rows and shows a summary; assignBulk checks permissions again and saves nothing if any row has a problem. One-off rows become tasks; repeating rows become schedules (orgs/{orgId}/schedules) that the hourly job turns into tasks month by month. Managers see their repeating jobs on Assign (admins see everyone's) and can cancel one: it and its tasks still to do go; done ones stay.
- **Streak and XP (built 3 Nov):** the same streak rule for every role: a day is kept when everything due that day on your path is done by the end of it (early counts). Days with nothing due neither count nor break it. A missed day uses a streak freeze (up to 3) and excuses what's left, otherwise the streak goes to 0 and what's left turns late. The day is credited the moment its last task is done; the hourly job judges yesterday after local midnight. Forms no longer have a "breaks the streak" switch. Tapping the flame opens the streak screen (current and best, freezes, this month's calendar of kept/frozen/missed days, milestones at 7, 30 and 100 days that each give a gold lunchbox to open). Tapping the XP chip opens the XP screen (total and level, today against the daily cap, this week, and this month's awards with the sum behind each, e.g. 50 × 3★ ×1.5 × early ×1.25 = 94).
- **League, company leagues (built 4 Nov):** tiers Bronze → Silver → Gold → Diamond. Points = XP earned this week ÷ par × 100, where par is what the person's own tasks so far this week are worth at 2★ and on time (excused tasks don't count; tasks done early count in the week they're done). Groups of up to 30 per tier within the company. Sunday night (once the week is over on every project) the top 3 move up and the bottom 3, plus anyone under 20 points, move down; fewer in small groups (a third of the group at most); people with no tasks all week stay put. Places update after every award; par is worked out once a day by the hourly job. League tab shows your group with the move-up/move-down lines and last week's result; the league chip on Today opens it.
- **Admin on a computer (5 Nov):** on wide screens the admin app has a menu down the left, wider pages and lists in two columns; on a phone it keeps the tab bar.
- **Company name (5 Nov):** fixed once the company is made. "Need to change it?" opens a support ticket already filled in; the rules don't let anyone rename it from the app.
- **Names (5 Nov):** to keep clear of Duolingo's own names, people see "rain day" for a streak freeze and "Diamond Cup" for the Diamond final. The code and data keep the old names. Before launch: an IP lawyer's trademark check on "Site Streak" and "Sitee", and a quick patent check; marketing shouldn't say "Duolingo for construction".
- **Diamond final (built 4 Nov):** the last week of each month (the week ending on the month's last Sunday) is the final for Diamond. When it closes, the top 3 of each Diamond group (fewer in small groups, but always the winner; 20 points or more) win a trophy (1st/2nd/3rd, kept on the user doc) and a gold lunchbox, opened from the League tab (`openFinalBox`). During the final week Diamond players see a banner and a "Top N win a trophy" line; the League tab has a trophy shelf. 
- **Open leagues (built 4 Nov):** the admin switches them on for the whole company (Company → Open leagues; no personal opt-out). Everyone who plays then also competes against people from other companies, all roles together (points are already fair across roles), in groups of up to 30 on a separate Bronze → Diamond ladder (user.openTier), with the same points as the company league; top 3 up, bottom 3 (and anyone under 20) down each week. Rows live outside every org in openLeagues/{week}/members/{hash} and hold only first name, character, costume, tier, group, points and rank (OPEN_MEMBER_FIELDS, checked by tests); only people in companies that play can read them, never demo visitors. Points are copied over after every award; the week turns at Monday 12:00 UTC, once Sunday is over everywhere (runOpenLeague in hourlyTick). The League tab gets a My company | Open switch. No Diamond final in the open leagues.
1. **Learn as tasks (design agreed 4 Nov).** A lesson is a form of a new type, "Lesson": a YouTube or Vimeo link (no uploads, so video costs nothing), multiple-choice questions with the right answers, a pass mark, XP per correct answer, and "If failed, try again: next day / next week". The admin builds lessons in the Forms tab; construction managers get "New lesson" on their Assign tab. They're assigned like any form (role, projects, once or repeating, e.g. yearly refreshers, or by hand) and land on the path as tasks, so they count for streaks, XP and the league like any other task. The right answers are saved by a Cloud Function where clients can't read them (taskTemplates/{id}/private/answerKey), and a Cloud Function marks each try.
   - *Taking it:* watch the video, answer the questions. Pass: the task is done, XP = correct answers × XP each × earliness (no reviewer, no stars). Fail: you see your score and which questions were wrong (not the right answers), and the lesson moves to the next day or week. Straight after a fail you can buy one retry with XP, which brings it back to today; fail again and it moves. It keeps coming back until it's passed.
   - *Spending XP (the shop):* a quiz retry and a streak freeze can be bought with XP. Spending comes off your total XP and this week's league XP (league points can't go below 0). Prices are company settings with defaults of 50 XP a retry and 200 XP a freeze; you can still hold at most 3 freezes.
   - *Build steps:* (a) lesson builder for admin and construction managers (built 4 Nov: `saveLesson`; construction managers on their Assign tab, for the roles they assign to on their own projects); (b) taking a lesson, marking, retry and moving (built 4 Nov: `takeLesson`, `buyLessonRetry`; a moved lesson opens on its new day, so it can't be retaken early for free; spends show in XP history); (c) the shop (built 4 Nov): the admin sets both prices under Company → XP shop prices (rules allow 0–1,000 XP a retry, 0–5,000 a freeze); people buy a freeze on the streak screen (`buyStreakFreeze`), up to 3.
2. **League.** Fair across roles: league points = XP earned ÷ the XP that person could have earned from their own tasks that week × 100, so everyone competes on how well they do their own job, not how many tasks their role has. Weekly rounds: groups of up to ~30, tiers Bronze → Silver → Gold → Diamond; the top few move up and the bottom few (and anyone below a minimum) move down, so you have to keep going to keep your spot. The last week of each month is the final for the top tier: a trophy and a gold lunchbox for the winners. Company setting: compete inside the company only (default), or also join open leagues by role with other companies (companies opt in). Between companies only a person's first name, their character (with any costume it's wearing, so people with the same first name can be told apart) and their league standing (tier, rank, points) are ever shared: no surname, company name, email or anything else. Cloud Functions copy just those fields into a separate open-league collection; nobody can read another company's data. Runs in hourlyTick; no new scheduled job.

3. **Connecting to other programs (asked for 4 Nov; full design in docs/INTEGRATIONS.md, to agree before building).** Companies that also use Procore, Smartsheet and similar should not have to enter things twice: when someone completes a form in Sitee, it is sent on to the other program too. Ideas to design properly when we get there:
   - *Procore first:* the company admin connects their Procore account (Procore's sign-in and permission screen; Sitee keeps the access securely, server-side only) and picks the Procore project for each Sitee project. In the form editor the admin maps each Sitee form to its Procore equivalent (daily site report → Daily Log, H&S and quality inspections → Inspections or Observations) and each question to a Procore field. On submission (or once reviewed, admin's choice) a Cloud Function sends it, with photos, and retries if Procore is down; the report shows "Sent to Procore".
   - *Smartsheet:* the admin connects a sheet per form; each submission adds a row (one column per question).
   - *Everything else:* a general outgoing webhook per company (a URL Sitee posts each submission to), which tools like Zapier or Make can pass on to hundreds of programs, and later perhaps a read-only Sitee API with company keys.
   - *To check before building:* each program's developer terms and any fees, which Procore tools each company actually uses, whether data should also flow back (e.g. Procore inspections assigned as Sitee tasks), and keeping within free quotas (sending is a few Cloud Function calls per report).

### Backlog: supporting tools and pricing (asked for 5 Nov 2026; not started, design each before building)

1. **Support tickets in the app (first version built 5 Nov).** A see-through "?" button above the tab bar on every main screen, and Me → Help → Report a problem: what happened, how bad (can't work / annoying / idea), an optional screenshot; the app adds version (commit · build date), device, screen, size, time zone and the last few errors. Stored in supportTickets/{id} (outside every company; people read only their own and see its status on Me); screenshots in Storage support/{uid}/. Replies, linking and status from the back-of-house tool built 6 Nov (email once there's a domain). Original ask: Anyone can raise a problem without leaving what they're doing: a small, see-through floating help button (or a "Report a problem" item on Me) opens a short form: what happened, optional screenshot, and the app adds the details we need (app version, device and OS, screen, role, company, time, recent errors). Tickets go to the back-of-house tool; the person sees "We've got it" and later replies. Keep the button out of the way of the path and the bottom bar.
2. **Back-of-house admin tool (for you, the developer).** Design agreed 5 Nov: docs/BACK_OF_HOUSE.md. A separate, locked-down web tool for the Site Streak team only:
   - all companies and their data (read-only by default; changes logged);
   - support tickets, with importance and relevance (e.g. how many people hit it, whether it blocks reports) and replies;
   - usage and metrics: active people and companies, reports sent, retention;
   - app versions and devices: which app versions are running, number of devices, iPhone vs Android vs web, rough location from the internet provider (city-level at best, not exact).
   Needs its own sign-in with your account only, and care with privacy: companies' data is theirs; record what's collected in the privacy policy.
3. **Website to sell Site Streak.** Marketing pages (what it is, for whom, pricing, try the demo, contact or sign up), and the way in for company admins to their dashboard (4). The privacy policy and terms of use (7) are most prominent here, e.g. in every page's footer and on the sign-up and pricing pages. Mocked up 10 Nov 2026: see item 12 below.
4. **Company dashboard (web, signed in as the company admin, through the website).** Live company metrics, playful like the app but serious:
   - leaderboards, earned value per project, task completion, H&S metrics;
   - the admin builds a limited set of fun charts from their own data (their own forms and questions differ from the defaults): pick a form and a question, then a chart type;
   - a single wide-screen page to put on a TV in head office, updating live, with animations.
   - Design and decisions (5 Nov): docs/DASHBOARD.md.
   - **Rename "League" to "Leaderboard"** across the app (done 5 Nov, in what people see; the code and data still say league).
5. **Connections to other tools, not just Procore.** Each one plugs into the same send queue as Procore (retries, send log, per-form "Send to"), plus importing projects where the tool has them. Candidates, in a suggested order: a general webhook (Zapier, Make, Power Automate: covers hundreds of tools), whatever your first paying customers use, Microsoft 365 (SharePoint list/Excel/Teams), Autodesk Construction Cloud, SafetyCulture (iAuditor) for H&S, Google Sheets/Drive, Smartsheet, Fieldwire, Oracle Aconex, Buildertrend (asked for 17 Nov 2026). Details and what each would get: docs/INTEGRATIONS.md, "Other tools".
6. **Making money (decided 16 Nov 2026: see item 19; the per-person idea below is replaced).** Your levers so far: limits on people, projects, forms, lessons, Excel uploads, and connections (Procore and others). Typical shape to consider: a free tier (e.g. 1 project, a handful of people), a paid tier per active person per month, and a top tier with connections and the dashboard. Selling through the website (not in the app) keeps it simpler with the App Store and Google Play; check their current rules for business apps before launch. Limits are enforced by Cloud Functions, not the app.
7. **Legal documents in the app, with acceptance at sign-up (asked for 6 Nov 2026).** Drafts of the privacy policy and terms of use are written (`apps/web/src/legal/content.ts`, docs/LEGAL.md), with placeholders for the contact email and governing law, and need a lawyer's read before launch.
   - **In the app, semi-hidden:** a Legal screen reached from Me (and the sign-in screen's small print), not in anyone's way. It lists the privacy policy and terms of use, plus any later documents (e.g. a data processing agreement for companies, an acceptable use policy).
   - **Agree at sign-up:** a short "Before you start" screen with links to both and an "I agree" button. It comes before someone creates a company or joins one, and for a demo visitor before the demo starts. Record who agreed to which version and when (on the user doc, written by a Cloud Function). When a document changes in a way that matters, ask everyone again at their next open.
   - **Most prominent on the website (3).**
   - Uncommitted drafts (6 Nov): the `/privacy` and `/terms` pages, links on Me, and a "By continuing you agree…" line on the sign-in screen. Rework them into the above when this is built.
8. **In-app account deletion (asked for 6 Nov 2026; required by the App Store and Google Play). Built 10 Nov 2026:** `deleteMyAccount` (functions/src/account.ts) and Me → Delete my account; the public page is `/delete-account`. Decided: the company's records keep the person's name (`formerMembers`); reviews waiting for them pass up the ladder (or are paid unchecked at 2 stars); the only admin hands over first, or, alone in the company, deletes the company too. The original request: Me → Delete my account: confirm, then a Cloud Function deletes the sign-in account and the person's private data. Their company keeps the work records they made, shown under their name or "Former member" (decide which), as the privacy policy says. An admin who is the company's only admin must hand over first, or delete the whole company. Also a web page for deletion requests from people without the app (Google Play asks for one). Until it's built, the privacy policy says to email us.
9. **Photo previews (thumbnails) (asked for 6 Nov 2026).** When a photo is uploaded, also keep a small preview (about 20–30 KB, e.g. 320 px wide), made on the phone at the same time as the full photo, or by a Cloud Function. Lists, reviews, the history, the company dashboard and office TVs show the preview, and the full photo downloads only when someone opens it. Downloads are what grow Storage costs (each TV and manager reloads photos), so this keeps Site Streak inside the free 100 GB a month for longer. Storage rules and the Procore send (which keeps sending the full photo) need the same paths. Also consider WebP for the full photo on Android and computers (iPhones can't make WebP in the browser), which is about 25–35% smaller at the same quality.
   - **Watch (asked for 6 Nov 2026):** the daily usage count records how much is stored and how much was downloaded this month, and the back-of-house tool warns when storage nears the free 5 GB or downloads near the free 100 GB a month. That's the point to decide whether to move photos to Cloudflare R2 (10 GB free, downloads always free). Moving means replacing the Storage rules with a Cloud Function that gives out short-lived upload and download links, and adding R2 to the privacy policy.
10. **Admin tidy-up, and admins who also do the work (asked for 6 Nov 2026).**
   - **Built 6 Nov:**
     - the Company screen lists projects by name only, opening each for its zones, Procore match and editable details, with the dashboard card below;
     - the Tasks tab has New form and New lesson side by side at the top, with a Forms / Lessons switch;
     - the admin's Me tab is now **Settings**, grouped as Company, Leaderboards, XP shop prices, Connections, Dashboard and office TVs, Help, and Your account. It has no character or costume pickers, and the old Settings page under Company is gone.
   - **Two roles and Clip built 6 Nov** (as designed below):
     - **Claims and data:** `UserClaims.admin` and `admin` on the user doc; `isCompanyAdmin()` in `packages/shared/src/roles.ts`.
     - **Rules:** `isAdmin()` and `isManager()` count the tick.
     - **Functions:** `requireAdmin`, assigning, lessons and deleting forms count the tick too.
     - **People:** the "Also company admin" tick is set by `updateMember`, and nobody can untick themselves.
     - **App:** the "My work / Admin" switch (`shell/ModeSwitch.tsx`) sits at the top of both apps, and in the admin's side menu on a computer. It's remembered on the device.
     - **Assign:** in Admin it assigns as the admin.
     - **Clip (`ui/Clip.tsx`):** shown on Settings and People for admin-only accounts. Admins with a work role show their own character.
     - **Local seed:** the construction manager (Chris) has the tick, to try it.
     - **Not done:** invites can't carry the tick yet. Tick it on People once the person has joined.
   - **Design for two roles (agreed 6 Nov):**
     - An account keeps one `role`, the work it does (e.g. construction manager), plus an `admin: true` flag for running the company. Someone who only runs the company keeps role `admin`.
     - The rules treat the flag like the admin role.
     - One user doc, so one character, XP, streak and leaderboard place.
     - The app opens on "My work" (their path), with a switch to "Admin" (the admin app) in the header and side menu, remembered on the device.
     - Reviews, assigning and leaderboards follow their work role like anyone else's. In Admin they can still assign to everyone.
     - On People, an admin can tick "Also company admin" for anyone, but the company must always keep at least one admin.
     - An admin-only account (no work role) gets its own admin character, **Clip the clipboard** (chosen 6 Nov): a clipboard with a pencil behind its ear and a little hard hat, in original art in Brix's style.
11. **Decide before publishing to the App Store and Google Play (asked for 9 Nov 2026; remind me before the store accounts are made or anything is uploaded).** Full store steps: docs/APP_STORES.md.
   - **Which company owns the apps.** Decided 16 Dec 2026: your New Zealand company (name being reserved as Sitee Limited). The Apple Developer and Google Play accounts are opened in that company's name, as organisation accounts:
     - the company shows as the seller in both stores;
     - organisation accounts skip Google's 12-testers-for-14-days rule for new personal accounts;
     - each needs a D-U-N-S number for that company (free, takes days to weeks) and a company website.
     - Moving the apps to another company later is possible but slow, so settle this first.
   - **The store ID.** With the domain sitestreak.app (chosen 12 Nov 2026), the matching ID would be `app.sitestreak`; `com.sitestreak.app` suggests owning sitestreak.com, which someone else does (the stores don't check). It is set to `com.sitestreak.app` (in `apps/web/capacitor.config.ts` and the iOS and Android projects). It can never change once an app is in either store. Confirmed 16 Dec 2026: keep `com.sitestreak.app`.
   - **Two roles in one account.** An admin can also be a construction manager, project manager or any other role. Today an admin signs in to the admin app only: they can assign tasks but have no path, streak or XP. Give the account a work role as well, with a simple switch (e.g. "Admin" and "My work"), so one sign-in does both, not two separate accounts. Their character, costume, XP and streak are the same in both. The claims and rules will need to allow an admin role plus a work role; decide how reviews and leaderboards count them.
   - **Before email works (done 13 Nov 2026).** Invites aren't emailed until the domain is set up, so People → Waiting to join → **Send invite** gives the admin a ready-made message (the app's address, sign up with this email, confirm it, Check for my invite) to send by the phone's share sheet, WhatsApp, text or copy. Once invite emails exist, keep it as a second way. **Procore is hidden** on the live site until it passes Procore's sandbox checks (docs/INTEGRATIONS.md says how to switch it on).
   - **Company screen order.** The dashboard card is the first thing on the Company screen. It should go below Projects.
   - **Projects show just their names.** On the Company screen, a saved project shows only its name. Opening it shows its details (address, time zone, zones, Procore match), where they can be edited.
   - **Admin settings.** Tidy up and arrange the admin's settings more clearly. Decide the groups when this is designed, e.g. company, leaderboards, prices, connections, dashboard and TVs.
   - **Tasks tab buttons.** Put "New form" and "New lesson" together at the top, so lessons can be reached without scrolling past every form. Consider two sections or a toggle between Forms and Lessons.
   - **No game on the admin's Me screen.** An admin has no tasks, so they can't open lunchboxes, earn XP or win characters and costumes, yet Me still offers them. Rename the admin's Me tab to **Settings**, drop the character and costume pickers, and give admins their own custom admin character (original art). An admin who also has a work role (above) uses their work character everywhere, the same in both.

### Backlog: website, getting companies in, export and merch (asked for 10 Nov 2026; not started, design each before building)

Site Streak only works for whole teams, so nobody will use it alone: the website has to win over the person who runs the team, and the crew become the reason they say yes and keep paying.

12. **The website (mockup: `docs/mockups/website.html`; the earlier three concepts are in `docs/mockups/website-concepts.html`).** One site with two sides, switched by "For companies | For crews" in the top bar on every page.
   - **Company side** (serious, proof-led, for whoever pays): every report on time with photos, GPS and a review; a proof bar of real before-and-after figures; a free 30-day pilot on one site that we set up from their own forms; founding companies (first 20) keep their price for life; play a role in the demo; ISO and earned value; leaderboards as a management tool (office TV with a QR code back to the site, so visitors see it); "Fits the tools you already use"; pricing; the pilot form.
   - **Crew side** (Brix's playful look, for the people on site): the path, the whole cast, lunchboxes, streaks and the Diamond final; open-leaderboard totals; a few shop items; **"Send this to your boss"**: a ready-made message by WhatsApp, text, copy-link or QR code, no email needed, landing them on the company side.
   - **Integrations page:** what comes in, what goes out and the export promise, each labelled **Works now**, **Coming soon** or **Planned**. Keep the labels honest: "Works now" only once tried for real (Procore stays "Coming soon" until it passes in Procore's sandbox). Other companies' tool names as plain text; their logos only if their brand rules or a partner programme allow it. "Which tools does your company use?" tick boxes, saved with the details, to decide which connection to build next.
   - **Leaderboards page:** company leaderboards are private (shown with made-up names); **open leaderboards show totals only on the website** (players per tier, companies playing, most-picked characters), never names (decided 10 Nov 2026).
   - **Shop page:** item 16.
   - **Capturing interest:** the pilot and early-access forms (name, company, email or phone, role, sites running) are saved straight to the database and listed in the back-of-house tool, so no email is needed until there's a domain.
   - **Domain (chosen 12 Nov 2026): sitestreak.app**, bought through Cloudflare, with sitestreak.co.nz (and maybe sitestreak.nz) pointing to it. sitestreak.com belongs to someone else, who has a small 2025 site signed "Site Streak": search the name in the trademark registers (IPONZ, WIPO Global Brand Database) before buying, and consider registering the trademark. Once bought: the website and the app on it, then email (verify the domain in Resend, set MAIL_FROM).
   - **SEO on the Coming soon page (13 Nov 2026):** search title and description, canonical sitestreak.app, share image (`og-image.png`, Brix with his tools), Organization data, `robots.txt`, `sitemap.xml` (submitted in Google Search Console), PNG/ICO favicons. Google Ads don't help search ranking; free guide pages (site diary template, hold point checklist, toolbox talk topics, ITP template) are the way to earn search traffic before launch.
   - **Building it (started 13 Nov 2026): Astro** (`apps/site`, a workspace; `npm run dev:site` on port 4321). It's on a hidden preview link only: `npm run preview:site` builds it and deploys to the `preview` channel of the `sitestreak` Hosting site (`firebase.site-preview.json`, sent with `X-Robots-Tag: noindex`; the link lasts 30 days and each run renews it). Done: shared layout (search and share details on every page) and the company home page, which leads with ISO for managers (forms built around ISO 9001, 14001 and 45001; a section listing each starter form and the clause it names, kept in step with `packages/shared/src/formLibrary.ts`; and a plain note that Site Streak doesn't certify anyone, an accredited certification body does). Built 16 Nov: the crew side (`/crews`: the path, the cast from `packages/shared/src/characters.ts`, lunchboxes, streaks, the Diamond Cup, open-leaderboard totals, shop items, and "send this to your boss" by WhatsApp, text or copy), Integrations (honest labels from docs/INTEGRATIONS.md; "tell us your tools" is an email for now), Leaderboards (made-up names for company boards, totals only for open ones; the reliability badge left out until approved), the Shop (items from item 16, nothing on sale: each shows its status and "Tell me when it opens" is an email), a phone menu, and `/sitemap.xml` built from the page list. Wide screens scale the whole page up (`zoom` steps in `site.css`). Next: the free guide pages. Pages join the nav when they're ready (`PAGES` in `src/site.config.ts`). Coral "to settle" notes (`<Todo>`) mark placeholders: real pilot figures, the founding-companies offer, report export (item 13), example open-leaderboard totals (need a small public totals feed), and the shop (checkout, prices, terms). All must go before the site replaces Coming soon. The pilot button opens an email to info@sitestreak.app for now (nothing collected on the site).
   - **Until the website is built (12 Nov 2026):** sitestreak.app shows a static "Coming soon" page with Brix (`apps/site/coming-soon`, nothing collected, no cookies), on its own Firebase Hosting site `sitestreak` (sitestreak.web.app) (`npm run deploy:site`), so the app and the back-of-house tool are untouched. Site created and the page deployed 12 Nov 2026; the domain is connected (Hosting → Add custom domain, then the records it gives added in Cloudflare's DNS, with the proxy off).
   - **Before building, decide:** hosting (e.g. a separate Firebase Hosting site, like the back-of-house tool); the payment provider (Stripe, or a merchant of record like Paddle that handles sales tax and VAT; a new library, so ask first; check it works in each country you sell in); real prices and what "active person" means for billing.
13. **Exporting reports (build before launch; managers will check this first).** Today only forms, jobs and earned-value plans go to and from Excel. **Decided 16 Nov 2026: all exporting is a paid add-on (item 19)**, not on every plan as first planned. Add, for companies with the exporting add-on:
   - every report to Excel or CSV, picked by project, form and dates: one row per report with who, when, where, every answer, the review and its stars, and links to the photos;
   - PDFs of reports with the company logo (see "PDF export" under Later), one at a time or a whole month in one file;
   - a project's photos with their time and place stamps, in folders by date and zone;
   - training records: each person's lessons, scores and sign-offs;
   - leaving: one download of everything the company has, then we delete it.
   - Keep the privacy policy and terms true when it's built (who can export what; export is for company admins and the roles above).
   - **Built 16 Nov 2026 (first step): reports to Excel, CSV and PDF, with the company logo.** Admin → Company → **Export reports**; project and construction managers have it on Me, for their own projects only (`canExport`, `exportProjectIds` in `packages/shared/src/reportExport.ts`). Pick a project, a form and the days (This month / Last month / Last 7 days), then **Find reports**. **Excel:** a sheet per form, one row per report (day, form, project, zone, who and role, due / sent / received in the project's time, late, GPS, every answer, the main review's stars, reviewer, comment and time, other reviews, and a link per photo). **CSV:** the same rows, one form at a time, with formula-looking text made safe. **PDF:** one report, or up to 150 in one file with a cover listing them (late ones in orange); each report has the logo (or the company name), the facts, every answer, photos three across with their time and GPS, and the review with stars. Built in the browser from what the rules already let managers read: no Cloud Function, nothing stored, ExcelJS and jsPDF (new, loaded only when exporting and kept out of the offline cache). Lessons are left out (training records are their own export). **Logo:** Settings → Logo on PDFs (PNG or JPEG, shrunk to 800 px on the phone, `orgs/{orgId}/branding/logo`, admins only in `storage.rules`, not in the demo). **The add-on:** `addOns.export` on the company (first piece of item 19), written only by Cloud Functions: the back-of-house company page switches it (`staffSetAddOn`, logged with the looks); demo sandboxes have it on; without it, Export shows as locked with "Ask us about it". PDFs use the built-in Helvetica font, so letters outside Western European ones lose their accent (Tāmaki prints as Tamaki); embedding Nunito would fix that. **Before deploying to the live site:** the Storage bucket needs a CORS setting so the browser can read photos and the logo for PDFs (one-time, `storage.cors.json` and the README's Deploying section; found missing on the live site 17 Dec 2026, when the logo sat on "Loading…"). **18 Dec 2026:** pick several projects and several forms at once (tick boxes; nothing ticked is all), so any mix goes into one Excel file (a sheet per form) or one PDF; CSV still one form. The logo shows as soon as it's saved, and gives up after 15 seconds with "Couldn't load your logo just now" instead of hanging.
   - **Still to build:** a project's photos in folders by date and zone (a zip; fflate, already approved, comes with jsPDF); training records; the leaving download.
14. **Getting companies in (mostly not code).**
   - Use your own sites as the first case study: 6–8 weeks on Localworks sites, with before-and-after figures (reports on time, hold points missed, reports chased).
   - The free pilot: one site, 30 days, set up by us. Until importing PDF/Word forms is built (Later), build their forms by hand as part of the pilot.
   - Founding companies keep their price for life; a free month for a company that brings in another.
   - Go where managers already are: LinkedIn, industry and safety bodies (e.g. Site Safe, Master Builders, Civil Contractors NZ), and head contractors and developers who can ask their subcontractors to use it.
15. **Reliability badge (idea, needs your OK).** Companies opt in to show their name and on-time rate (e.g. "97% on time, last 90 days, checked") for tenders and client reports, and maybe a "most reliable sites" table on the website. It shows company names, which goes past the league privacy rule (first name, character and standing only), so it must be a separate opt-in, with the privacy policy updated in the same change.
16. **Merch shop: Brix and friends for the site and the site office.** Each item does a real job, uses the character's own shape, and is something people on site recognise. Mocked up on the website's Shop page.
   - **Stickers (first: cheap, print on demand, and they advertise):** a hard-hat sticker pack of all ten characters (reflective, weatherproof); leaderboard tier stickers, Bronze to Diamond, dated by year (idea).
   - **Desk:** Brix phone and pen holder (a perforated brick: pens in the holes, phone in a slot; the first pre-order to test demand); Lev phone and tablet stand with a working bubble; Digga card and clip scoop; Cona desk status cone with a write-on tag ("On site, back at 2"); Mixa spinning desk tidy. Other ideas from 10 Nov: Blocx in real concrete as a paperweight or bookends, Bolt bottle opener, Plank ruler or monitor riser.
   - **Safety and directional signs:** "Hard hats must be worn", "Site office this way", "Hold point: wait for sign-off", toolbox talk meeting point; company logo optional. Safety signs must follow the local standard (AS/NZS 1319 in New Zealand and Australia): the character sits beside the standard symbol, never in place of it; the printer confirms they comply.
   - **Small hand tools, branded by a supplier (not our own factory):** Tapey tape measure (5 m or 8 m), Bolt multi-bit screwdriver with bits in the handle, Lev 300 mm spirit level, Plank carpenter's pencils and folding rule.
   - **For companies, on a company account with an invoice:** an engraved Diamond final trophy (Brix on a plinth, winner and month) to go with the in-app trophy; a new-site pack (signs plus stickers for 20); stickers for new starters.
   - **Before making anything:** check the character names and designs can be trademarked; start with stickers and one pre-order rather than holding stock; the shop needs its own checkout, decided with the payment provider (item 12), and shop terms and returns in the footer.

17. **ISO forms for quality (QA/QC), health and safety, and sustainability (asked for 10 Nov 2026; check first, then fill the gaps).** Companies must be able to bring in the ISO-standard forms they already use, not only our starters.
   - **Check first:** take a few real forms from Localworks and build each one in Site Streak, through the form builder and the Excel form template: a QA/QC inspection and test plan (ITP) with hold points and a non-conformance report (ISO 9001), and H&S forms such as a site inspection, an incident report and a job safety analysis or SWMS (ISO 45001). List what can't be done yet.
   - **Likely gaps to design:** question types such as Yes / No / N/A with a comment, signatures, dates, ratings, tables with repeating rows, and attaching a document (a PDF or drawing); sections within a form; and importing a company's own PDF or Word forms (under Later), which moves up if typing them in is too slow.
   - **Sustainability reports and audits:** add a "Sustainability" type of form alongside Environmental, and starters for an ISO 14001 environmental internal audit, waste and recycling, energy and fuel (ISO 50001), water, and carbon or greenhouse gas reporting (ISO 14064), plus sustainable procurement (ISO 20400) if wanted. Numbers in these (tonnes, kWh, litres) could feed dashboard charts, as earned value does.
   - Each starter keeps its ISO reference, as today. Starters should follow what the standards ask sites to record, written in our own words (the standards themselves are copyrighted).

18. **Characters through the day (asked for 13 Nov 2026; not needed for launch).** The guide on Today carries little props that follow the project's local time, so the day feels alive. Drawn like the costumes, over each character, and never in the way of the task.
   - **Morning:** some mornings (at random, not every day) they're holding a coffee cup, with a wisp of steam.
   - **During the day:** a tool now and then, such as a hammer, spanner, trowel or tape measure, chosen at random, maybe one that suits the character.
   - **Afternoon:** a clipboard, for the reports.
   - **Near knock-off:** ready to go home: a lunchbox or bag in hand, keys, or a wave.
   - Decide when this is built: whether props sit alongside costumes, whether some are won in lunchboxes, and whether reviews or a late report change them (e.g. a worried face with the clipboard). Respect "reduce motion".

19. **Pricing: free to run, pay for features (decided 16 Nov 2026).** Not per person: team size does little to running costs. A company can set up and run Site Streak free with any number of people, projects and zones, then pays for the features it wants.
   - **Free:** daily reports, toolbox talks and the basic form templates (simpler, not built for ISO), photos at the standard size with the time taken, reviews with stars, XP, streaks, lunchboxes, the company leaderboard, offline.
   - **Add-ons, each priced on its own for the whole company:** ISO forms (built to what ISO 9001/14001/45001 ask sites to record, each naming its clause, usable in a certified management system); your own forms (creating new forms needs a paid add-on); GPS on photos and reports; high-resolution photos; exporting (all of it: Excel/CSV, PDFs with the logo, photos by project, training records, the leaving download); connections (Procore, webhook, Microsoft 365, …); office TV and company dashboard; earned value. Still to confirm: whether open leaderboards, lessons, Excel bulk assigning and the XP shop are free or add-ons (the website lists none of them as paid yet).
   - **Packs:** several add-ons together for less (website shows Quality pack, Office pack, Everything, as a starting point). The free pilot switches every add-on on for one site for 30 days.
   - **To build later, in the app:** which add-ons a company has lives on the company doc, written only by Cloud Functions / back-of-house (never the client), with the app hiding or locking what isn't paid for and the rules and functions enforcing it (e.g. no GPS stored without the GPS add-on, form builder locked, export functions refusing). The privacy policy and terms must describe the plans when this is built. Selling through the website, not in the app (item 6).
   - **Watch:** with all exporting paid, people can still ask for their own personal information under privacy law (e.g. the NZ Privacy Act); answer those requests through support. The website no longer says "your data is yours, export on every plan".
   - **No prices on the website (16 Nov 2026).** Prices will differ by the company's region (e.g. full price in the USA, much cheaper in Uganda), so the website shows no amounts, currencies or per-month figures anywhere: `/pricing` (`apps/site/src/pricing.ts`) lists what's included and every button is "Ask for a price", an email to info@sitestreak.app asking for company, region, team size and add-ons (`PRICE_MAIL` in `apps/site/src/site.config.ts`). The only wording about why: "Pricing depends on your region and team"; no regional discounts promised in words until you approve them. Shop items show their status only, no prices.
20. **Playing without a company (asked for 16 Nov 2026; you liked all four, after pricing). Design: docs/SOLO_PLAY.md (16 Nov, decisions made the same day: separate personal and work accounts, 16+, Claude drafts the lessons, open boards after 3 days). Step 1, the company of one, built 16 Nov (not deployed).** Every way in is a company of one (the existing company, flagged `solo`), so paths, XP, leaderboards and deletion already work. Today the app only works inside a company, and item 12 assumed nobody would use it alone; this changes that. The four ways:
   - **Personal site diary:** anyone signs up free with no company, picks a role, gets their own path from the basic templates, with XP, streaks, lunchboxes and the open leaderboards (the open-league rules today only admit people in companies that play: change with care); no reviewer, so no star bonus; a "Bring your boss" button moves them into their company later.
   - **Daily site-safety lessons:** a few minutes a day of H&S, quality and site know-how, built on the existing lessons, with streaks and leaderboards against other learners; no site records stored.
   - **Start your own crew:** a foreman sets up a small free crew (a tiny company with them as admin) and invites their gang; mostly possible today, needs a simpler sign-up and website copy.
   - **Endless demo:** stay in the demo and keep a streak on the demo company's tasks.
   - Each needs the privacy policy and terms updated, and the website's crew side updated, in the same change.

21. **A tutorial on first sign-in (asked for 14 Dec 2026; built 15 Dec: team member tour in `apps/web/src/shell/Tour.tsx` + `packages/shared/src/tour.ts`, admin “Get set up” list in `apps/web/src/admin/SetupChecklist.tsx` + `packages/shared/src/setup.ts`).** A short, skippable walk-through the first time someone opens the app, with Brix as the guide, that can be replayed from Me → Help. Shown once per person (remember it on their user doc).
   - **Admins (setting up a company):** create the first project and zones, pick or build forms, invite people, assign the first jobs, and where to see reports and the dashboard. Ideally it does the real setup as it goes, not a slideshow.
   - **Team members (invited in):** the path and today's tasks, sending a report (photos, offline), XP and stars, the two lunchboxes, streaks and rain days, the league, and the help button.
   - **By role, small differences:** foremen see their zones and daily report; site managers and up also see reviews and the Assign tab; someone who is also company admin sees the My work / Admin switch. Solo diary and demo users get the team member version without the company parts.
   - Update the app map (`apps/ops/src/mapScreens.ts`) when it's built.
22. **Other languages (asked for 14 Dec 2026; not started).** Each person picks their language on Me (starting from the phone's language), separately from the company. Needs:
   - every piece of app text moved into translation files, a library for it (ask first, per the stack rule), and dates, numbers and money shown the local way;
   - which languages first (likely from where the first companies are, e.g. Swahili, French, Spanish, Thai) and who translates and checks the construction terms;
   - forms and questions written by an admin stay in the language they were written in, with per-form translations perhaps later; the starter forms and lessons need translating;
   - emails, the privacy policy and terms, back-of-house stays English; the website later; right-to-left languages (e.g. Arabic) need the layout checked.
23. **Company role names and order (asked for 14 Dec 2026; not started).** Different countries name the roles differently (a foreman may be a supervisor, leading hand or chargehand; a site manager a site engineer or superintendent), and some put the construction manager below the project manager, others above. Today the four roles and their order are fixed in code (`ROLE_LADDER` and `ASSIGNS_TO` in packages/shared/src/roles.ts), and review routing, assigning, Auth claims, starter forms and leagues all lean on it. Design before building:
   - **Rename:** each company sets its own name for each role (kept on the company doc, written by a Cloud Function), shown everywhere in the app; the role's id underneath stays the same. Ready-made sets by country (UK, US, Australia/NZ, East Africa) to pick at setup. Easy, and could come first.
   - **Reorder:** the company sets the order of the ladder, and review routing ("checked by the role above") and who-can-assign-whom follow the company's order instead of the fixed one. Medium: it touches the functions, the rules and their tests.
   - **Add roles:** extra levels (e.g. a general foreman, or a contracts manager) make the ladder any length. The biggest change: claims, rules, starter forms per role, the league and tests. Decide whether renaming and reordering are enough first.
   - Between companies (open leagues) show the person's own company's name for their role, or none; ties in with item 22 (role names translated).

### Later (recorded, not yet built)

- **Template builder:** built (Nov 2026) as the admin Forms tab with ISO-aligned starters. Still to do: importing a company's existing forms (PDF/Word), and assigning "as needed" forms by hand.
- **Earned value report (proposed 2 Nov 2026):** a simpler way in than the BoQ flow under "Progress and earned value"; decide between them, or combine them, when this is built.
  - *Baseline:* per project, work packages with budget, planned start and finish (straight-line planned progress), optional zone; project currency. Small jobs use one "Whole project" item.
  - *Form:* a new "Earned value" question type plus an "Earned value report" starter (ISO 21508), default project manager weekly Friday 16:00, checked by the construction manager.
  - *Filling in:* per package, % complete and cost to date; the app shows PV, EV, AC, SPI, CPI and forecast final cost (budget ÷ CPI) live, with totals. % can't drop without a note, nothing over 100%, big jumps flagged.
  - *Server:* onSubmission recalculates everything from the baseline and saves a snapshot per period (feeds dashboard charts and PDFs).
  - *Review and XP:* the superior sees this period against the last, the indices and the flags, answers "Progress matches site?" and "Costs match the accounts?", and gives stars. XP rewards honest, on-time reporting, not good numbers; no speed bonus on EV forms.
  - *Privacy:* budgets and costs visible only to project managers and above, plus admin (enforced in rules, with tests).
  - *Option:* site managers report % complete per zone (no costs) and the PM's report starts from those figures.
- **Company dashboard:** leaderboards and other information across projects.
- **PDF export:** every report as a professionally formatted PDF with the company logo, ready to print and save.
