# Site Streak

Gamified construction site-reporting PWA: Duolingo-style streaks, XP, leagues and a mascot (Brix) wrapped around daily site reports, QC hold points, reviews, assigned tasks and training. Full plan: `docs/PLAN.md`. Screen mockups: `docs/mockups/` (reference markup + interaction logic, not production code).

## Stack (don't substitute without asking)
- React 18 + TypeScript + Vite PWA (vite-plugin-pwa), Tailwind, Framer Motion
- Astro for the public website (`apps/site` only; static pages, no client JavaScript unless needed)
- ExcelJS for the Excel templates (forms, bulk assigning): loaded on demand and kept out of the offline cache
- Firebase: Hosting, Auth (email + password, Google), Firestore (offline persistence), Storage (photos), Functions v2 (TS, Node 22), scheduled functions, FCM, App Check
- Firebase Emulator Suite for local dev and tests
- Capacitor 8 (iOS and Android apps around apps/web; `apps/web/ios`, `apps/web/android`). Steps and status: docs/APP_STORES.md
- GitHub Actions: lint + typecheck + test (incl. emulator rules tests) on PR and main. No deploys and no Firebase access from GitHub.

## Deploys and running costs
- Test on the local emulators. Don't test against, write to or deploy the live project (sitee-eeac7) unless I ask.
- Deploy by hand from the laptop, only when I ask, and only the part that changed: `npm run deploy:web`, `deploy:functions`, `deploy:rules` (`deploy:all` rarely). Batch changes so deploys are infrequent.
- Keep everything inside Firebase's free quotas: no always-on instances (maxInstances stays low, no minInstances), few scheduled jobs (3 free per billing account, shared with my other projects), photos ~300 KB, no client polling, daily caps on anything public (e.g. demo sandboxes).
- All scheduled work goes in the one `hourlyTick` function (functions/src/daily.ts): daily task creation, streak checks, demo cleanup. Add to it rather than adding new schedules.

## Repo layout (npm workspaces)
`apps/web` · `apps/ops` (back-of-house tool for the Site Streak team, docs/BACK_OF_HOUSE.md) · `apps/site` (the public website for sitestreak.app, built with Astro; Hosting site `sitestreak`. Live it serves the static "Coming soon" page in `apps/site/coming-soon` (`npm run deploy:site`); the Astro site goes only to a hidden, noindex preview link (`npm run preview:site`) until it's ready, docs/PLAN.md item 12) · `functions` · `packages/shared` (types, zod schemas, XP rules) · `firestore.rules` · `storage.rules` · `docs`

## Structure and roles
Company (org) → Projects → Zones. A project is one construction site (address, timezone); zones are areas within it. All data under `orgs/{orgId}/`.
foreman → siteManager → projectManager → constructionManager, plus admin. Foremen work in one or more zones (a daily report per zone); site managers cover several zones; project managers several projects. Each role has recurring tasks and reviews the level below (plus cross-site peer reviews). Assigning follows ASSIGNS_TO (packages/shared/src/roles.ts): site manager → foreman; project manager → site manager, foreman; construction manager → project manager, site manager; admin → everyone. There is no Learn tab: lessons are tasks on the path. Roles + orgId live in Auth custom claims; projectIds/zoneIds on the user doc. Someone with a work role can also run the company (the `admin` claim, the "Also company admin" tick on People): check admin rights with `isCompanyAdmin()` / the rules' `isAdmin()`, never `role == 'admin'` alone. They switch between "My work" and "Admin" in the app. Admin-only accounts have no path and use the Clip character.
Anyone signed in can create a company (becoming its admin); admins invite people by email with a role, projects and zones.
Forms (task templates) are built by the admin (Tasks tab, which also holds lessons) and say only what the work is: a type (daily report, toolbox talk, quality, H&S, environmental, audit), an optional ISO reference, the questions, XP and who checks it (the role above, or nobody: XP straight away). Starters in `packages/shared/src/formLibrary.ts`. Assign is the one place work is handed out (docs/PLAN.md "Assigning"): a job is one person or everyone in a role, any form, one project or all, once or repeating (daily, work days, weekdays, dates in the month, nth weekday of the month, yearly) until a day or until stopped. Saving a job fills paths straight away; the hourly job does later months.

## Non-negotiable rules
- XP, streaks, unlocks, review routing and training sign-off results are written ONLY by Cloud Functions. Clients never write XP fields or `xpEvents`. Cover with emulator rule tests.
- XP = base × reviewer stars (1★ ×0.5, 2★ ×1, 3★ ×1.5) × earliness (≥4 h before due ×1.25, ≥2 h ×1.1, on time ×1, late ×0.5) × speed (done within 10 min of opening the form ×1.1), daily cap per user. Weights live in `packages/shared/src/xp.ts`.
- Streaks, every role: a day is kept when everything due on your path that day is done by its end (project timezone; nothing due = no effect). A missed day uses a streak freeze (shown in the app as a "rain day") or resets the streak. Milestones 7/30/100 give a gold lunchbox. Rules in `packages/shared/src/streak.ts`.
- Offline-first: queue submissions and photos; compress photos to ~300 KB; in-app camera with GPS + time.
- Photos go to Firebase Storage, never the repo.
- The app map (`/map` in the back-of-house tool; the list is `apps/ops/src/mapScreens.ts`: screens, who sees them, buttons and where they go) must stay true: when a screen or button is added, moved or removed, update the list in the same change.
- The privacy policy and terms (`apps/web/src/legal/content.ts`, docs/LEGAL.md) must stay true: when what the app collects, shows or shares changes, update them in the same change.

## App Store and Google Play (in progress, docs/APP_STORES.md)
The PWA is wrapped with Capacitor for both stores (store ID `com.sitestreak.app`). Build so that's a wrap, not a rewrite:
- Keep device features (camera, GPS, haptics, push, Google sign-in) behind small wrappers in `apps/web/src/device/` so native plugins can be swapped in.
- Apple requires Sign in with Apple whenever Google sign-in is offered, and both stores require in-app account deletion. Plan for both.
- Respect safe areas (`env(safe-area-inset-*)`) on headers and the bottom nav.
- Demo mode doubles as the reviewer login for App Review.

## Demo mode (live site)
"Try the demo" on the sign-in screen: anonymous sign-in, then a Cloud Function copies the demo org into a private sandbox (`orgs/demo-{uid}`) with `demo: true` claims for the chosen role. Sandboxes are isolated and deleted after 24 hrs. Rules must keep demo users inside their own sandbox and cap their uploads. Functions are bundled with esbuild so they can import `packages/shared`.

## Look and feel
Friendly and playful, not corporate. Tokens: bg #FFF7E8, ink #24324A, muted #5A6478, yellow #FFC93C (shadow #D69E00), teal #2BB3A3 (shadow #17766C), coral #FF7A59 (shadow #C2410C), locked #E6E1D6. Font: Nunito 700–900. Chunky rounded buttons with a 4px darker bottom shadow that presses down on tap. Brix = brick in a yellow hard hat, the guide (SVG component; idle hops with eyes looking around, cheer, worried, sleeping, flips on the loading screen). A cast of construction characters people pick as their guide and avatar (`packages/shared/src/characters.ts`): Brix, Blocx the concrete block, Plank the timber board, Bolt the steel nut, Mixa the cement mixer, Cona the traffic cone are free; Digga, Barrow, Tapey and Lev, plus costumes, are won in lunchboxes. Today is one Duolingo-style path per person for the whole month (reviews are stops on it too), with two lunchboxes a day (not chests), one after each half of the day's tasks; gold/silver/bronze by how soon after lunch / knock-off the half was finished (`packages/shared/src/lunchbox.ts`). Confetti + XP count-up on completion. Respect prefers-reduced-motion. Touch targets ≥ 44px. Mobile-first at 390px. Don't copy Duolingo assets or colours.

## Later (don't build until asked)
Importing a company's existing forms (PDF/Word) into the builder · company dashboard with leaderboards · branded PDF export of every report (company logo). See docs/PLAN.md "Decisions".

## Working style
- Keep it simple; no over-engineering.
- Work in small steps; stop after each, summarise, and wait.
- Ask before adding any library not listed above.
- Explain anything I need to do myself (logins, Firebase console, billing).
