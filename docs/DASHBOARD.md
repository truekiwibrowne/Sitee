# Company dashboard (design, 5 Nov 2026)

Backlog item 4 in docs/PLAN.md. A web page for the company admin, and a version for the TV in head office that updates live.

## Where it lives
- In the same web app, so there's no second site to host:
  - `/dashboard` is a wide desktop page for admins, using their normal sign-in;
  - `/tv` is the page a TV shows.
- The sales website (backlog 3) links to `/dashboard` when it exists.

## Getting it on the TV
The TV page is an ordinary web page, so it works however the office connects a screen:
1. **A computer plugged in with HDMI** (most reliable). An old laptop or a mini PC behind the TV opens the TV page full screen and is paired once. Set it to open the page on start-up so it comes back after a power cut.
2. **The TV's own browser.** Samsung, LG, Android TV / Google TV and Fire TV all have a browser app. Type the short address once with the remote; the code then appears on screen and is typed on a phone. No passwords on a remote.
3. **A TV stick** (Fire TV Stick or Chromecast with Google TV, with a browser app). Works the same way as option 2.
4. **Casting or mirroring from a computer:** Chrome "Cast tab", AirPlay from a Mac (Apple TV has no browser), or Miracast on Windows (Win + K). The admin presses **Full screen** on `/dashboard` and casts it. This uses the admin's own sign-in, so there's no pairing, but the computer must stay on.

Options 1–3 pair with a code, so no admin login sits on a screen in reception. A "simple" mode turns the animations down for slow, older TV browsers. A dedicated app for the TV app stores isn't needed; it could come later with the app-store wrapper.

Concepts: `docs/mockups/dashboard-concepts.html` (open in a browser): the three layouts, pairing, after hours, the admin TVs page, the chart builder, and these four ways.

## Decisions
- **TV sign-in: pairing code.**
  - The TV opens `/tv`, signs in anonymously and shows a 6-digit code that lasts 10 minutes.
  - The admin types the code into the dashboard, and a Cloud Function gives that TV the claim `{ displayOrgId }`. It's deliberately not `orgId`, so the TV never counts as a member of the company.
  - A paired TV can read only the dashboard data of its own company.
  - Admins see their paired TVs, name them ("Reception"), and can unpair one. Unpairing removes the claims and signs the TV out.
- **Layouts: the admin chooses per TV.**
  - Grid + rotating tile: the leaderboard and today stay put, and one big tile cycles.
  - Slides: one tile full-screen at a time.
  - All tiles: everything at once.
  - The admin also picks which tiles show, their order and the seconds per slide. It's saved on the TV's record, so changes show on the TV straight away.
- **Earned value (built 7 Nov):** one rotating tile per project with a plan (docs/EARNED_VALUE.md, step 3b). Percentages only, never money, because TVs show it. Each TV can leave it out.
- **Admin charts: 12 weeks of history.** When a chart is made, a one-off count goes back 12 weeks, and after that it updates as reports arrive.

## Tiles (first version)
| Tile | What it shows |
|---|---|
| Leaderboard | This week's top 10 across the company: character, first name, XP |
| Today | Tasks done / due today, per project and in total |
| Streaks | The longest current streaks |
| H&S | H&S forms done out of those due so far this week, per project ("on time" would need a new field on tasks; can come later) |
| Lessons | Lessons passed this week |
| Project spotlight | One project: today's progress, its top three, latest photo-free highlights |
| Earned value | One project: the plan line against each weekly report (% of budget), % done against planned, schedule (SPI) and forecast finish. No money |
| Admin charts | Built by the admin from their own forms (below) |

## Admin charts
Pick a form, then a question, then a chart:

| Question type | Charts |
|---|---|
| Pick list (e.g. "Weather", "Incident?") | Bar or donut of answers per week; "Days since" an answer, e.g. days since "Incident? = Yes" |
| Number (e.g. "Near misses", "Workers on site") | Line of the weekly total or average; big number for this week |

- Text and photo questions can't be charted.
- Optional project filter, title and colour.

## How the data flows (free quotas)
- **No raw scans.** The TV and the dashboard never read reports directly.
  - Cloud Functions keep a small summary at `orgs/{orgId}/dashboard/live` up to date from the triggers that already run: submissions, reviews and the hourly tick.
  - Each chart keeps its own weekly counters on `orgs/{orgId}/dashCharts/{chartId}`, rolling over 12 weeks.
- **Cheap updates.** The pages hold live listeners on a handful of documents, with no polling. Each update costs one read per screen.
- **TVs sleep outside work hours.** Brix sleeps on screen and the listeners are dropped, which saves reads and avoids screen burn-in.
- **Rules.**
  - Only Cloud Functions write `dashboard/*` and the counters.
  - Admins write the chart settings and TV settings.
  - Displays read only their own company's dashboard documents.
- **Privacy.** Everything stays within one company. Names are already visible inside a company, and nothing goes between companies.

## Build steps (each one stopped and checked)
1. The live summary: functions keep `dashboard/live` current, plus rules and tests. **Built 5 Nov:**
   - `functions/src/dashboard.ts`; the `openDashboard` callable switches it on (`org.dashboardOn`).
   - Reports and reviews refresh it at most every 30 s. Lessons refresh it only when that can happen straight away.
   - The hourly job rebuilds it, with each project's top 3.
   - New indexes are in `firestore.indexes.json`.
2. `/dashboard` for admins: tiles from the summary, on a wide screen. **Built 5 Nov:**
   - `apps/web/src/dashboard/` (tiles reused by the TV page);
   - linked from Company in the admin app, opening in a new tab;
   - works down to phone width.
   - **Changed 5 Nov:** on a computer, `/dashboard` is now the TV picture itself:
     - a 1600 × 900 canvas scaled to fit the window (`Stage.tsx`), so it never scrolls;
     - a switch between Grid + rotating, Slides and All tiles (`layouts.tsx`), remembered on that computer;
     - a Full screen button that also keeps the screen awake, for a laptop on HDMI or a cast tab.

     Under 768 px wide the tiles stack and scroll instead.
3. `/tv`: pairing with a code, then per-TV settings for the paired TVs (layout, tiles, seconds per slide, work hours), and sleeping out of hours. The layouts themselves are already built (step 2). **Built 5 Nov:**
   - **Functions:** `functions/src/tv.ts` has `startTvPairing`, `pairTv` and `unpairTv`. Codes are capped at 500 a day and the hourly job clears expired ones.
   - **Data:** settings live at `orgs/{orgId}/displays/{tvUid}`, codes at `tvPairings/{code}`.
   - **TV page:** `apps/web/src/tv/` has its own anonymous sign-in, kept apart from the app's.
   - **Admin:** the TVs panel is on the dashboard (`TvsPanel.tsx`), where the admin sets name, layout, seconds per slide and work hours.
   - **Access:** a TV can read the dashboard only while its record exists, so unpairing cuts it off at once.
   - **Still to do:** choosing tiles per TV comes with the chart builder (step 4).
4. Chart builder: form → question → chart, weekly counters, the 12-week backfill. **Built 5 Nov:**
   - The "Your charts" panel on the dashboard (`ChartsPanel.tsx`), up to 12 charts.
   - Kinds:
     - numbers: bars per week, line per week, or a big number with last week;
     - pick lists: the split of this week's answers, how often one answer comes up per week, or days since one answer.
   - `functions/src/charts.ts` counts 12 weeks when a chart is made, or when its form, question, answer or project changes; each new report then adds to it.
   - Charts take turns in the big tile, on the slides and in the All tiles rotating cell. Each TV can leave out charts and the optional tiles.
   - The TVs panel has "How to show this on a TV": the four ways, with the TV address.
5. Polish: animations (count-ups, leaderboard reshuffles, confetti on milestones), with prefers-reduced-motion respected. **Built 5 Nov:**
   - Numbers count up to each new value (XP, tasks done, the ring, H&S %, streak days).
   - Leaderboard and streak rows slide to their new places; a row that climbs flashes teal with an arrow. Podium places move between steps, the steps rise in, and first place hops.
   - New "Latest" items slide in.
   - Cheers: when someone reaches a 7, 30 or 100-day streak (`milestones` in the summary, every refresh) or last week's Diamond Cup winners come in (`cupWinners`, hourly), a card pops up over the picture with confetti for 7 seconds, one at a time. Only news cheers, not what's there when the screen opens.
