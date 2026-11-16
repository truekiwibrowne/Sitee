# Playing without a company (design, 16 Nov 2026)

Asked for 16 Nov 2026 (docs/PLAN.md item 20): people should be able to play Site Streak without their company signing up. You liked four ways: a personal site diary, daily site-safety lessons, starting your own crew, and an endless demo. This is the design to agree before anything is built.

## The idea in one line

Every way in is a **company of one**: the same company the app already has, made for a single person, with sensible settings switched on. That means almost nothing new underneath (paths, forms, XP, streaks, lunchboxes, leaderboards and account deletion already work for a company), and someone who later invites their gang or joins their real company is on a path the app already knows.

## What exists today (checked in the code)

- `createCompany` (functions/src/admin.ts) lets anyone signed in with an email start a company and become its admin. It copies the starter forms and their standing jobs, so a path appears straight away. Capped at 50 new companies a day.
- Forms whose "who checks it" is nobody give XP straight away (no reviewer needed).
- Open leaderboards are one flag on the company (`openLeague: true`); the hourly job picks up every non-demo company with it on.
- Lessons are forms of type "lesson": a YouTube or Vimeo video plus a quiz, marked by `takeLesson`.
- The demo is an anonymous, private copy of the demo company, deleted after 24 hours.
- Someone can only be in one company: `claimInvite` refuses if you're already in one.

## The four ways in

### 1. Personal site diary ("Just me")
- **Sign-up:** after creating an account, the first screen asks *"Is your company on Site Streak?"* → **Yes, I have an invite** (today's flow) · **No, just me** · **I run a team** (way 3).
- **"Just me"** asks only your first name, your role (foreman, site manager, project manager or construction manager) and your time zone, then makes a company of one (`solo: true` on the company):
  - one project called "My site" (renamable) with one zone;
  - the basic form templates for that role, set to "checked by nobody", so XP comes straight away (no star bonus, since nobody reviews);
  - **open leaderboards on**, because a company leaderboard of one person is empty; this is where solo players compete. They join the open boards once they've done something on 3 days (decided 16 Nov 2026), so throwaway accounts don't flood them;
  - the free basics only (item 19): no GPS, standard photos, no form builder. Solo players can't make easy forms to farm points, which keeps the open leaderboards fair.
- **What they see:** the normal Today path, streak, lunchboxes, characters and the Leaderboard tab (open only). The admin parts are trimmed to what one person needs: My site, my forms (pick which templates are on my path), my account.
- **"Bring your boss" button** on Me and after milestones: the same ready-made message as the website's crew page (WhatsApp, text, copy), pointing to sitestreak.app.

### 2. Daily site-safety lessons
- A **Site Streak lesson library**: short lessons we write ourselves (H&S, quality, site know-how), in our own words, since standards and other people's material are copyrighted.
- **Lessons need a lighter format.** Today a lesson must have a video. Add an alternative: 3–5 short cards of text and a drawing, then the quiz. That's what makes "a few minutes a day" possible without filming anything.
- **Who writes them (decided 16 Nov 2026):** Claude drafts the first 20–30 short H&S and quality lessons in plain words; you check each for accuracy before it goes in.
- **Who gets them:** a "lesson of the day" job, on by default for solo players and switchable on for any company (companies get a free set; whether more is an add-on is a pricing decision).
- **Lessons-only option:** at "Just me", a tick for *"I'm learning, I don't run a site yet"* (apprentices, students, career changers) gives a path of lessons only, with no site reports or photos at all.

### 3. Start your own crew ("I run a team")
- The same company of one, plus the invite screen straight after: a foreman or leading hand adds their gang by email or share link. It's then just a small company on the free basics, with its own company leaderboard and (if they want) the open ones.
- A solo player can also do this later: **Me → Invite my crew** turns the company of one into a crew. Nothing is moved; `solo` is switched off.

### 4. Endless demo → "Keep playing"
- **Not** kept as an everlasting anonymous sandbox: anonymous accounts can't be recovered if the phone is lost, and keeping hundreds of sandboxes forever costs reads and storage for nothing.
- Instead, the demo gets a **"Keep playing"** button (on the banner and after the first lunchbox). It asks for an email and password, makes a personal site diary (way 1) in the role they were playing, and carries over the XP, streak and character they earned in the demo, as a welcome. The demo copy is deleted as usual.

## Joining a real company (decided 16 Nov 2026)

**A personal account and a work account are separate accounts.** When their company signs up, the person is invited on their **work email** and makes a new account with it, as anyone invited does today. Nothing moves between the two:
- The personal diary, and its XP, streak and characters, stay with the personal account. They can keep it, sign in to either (Me → Switch account), or delete it (Me → Delete my account, which already exists).
- The work account starts fresh in the company, like any new member. (Carrying game progress across could come later as an opt-in; not planned.)
- No change to `claimInvite` is needed. One edge case: if the boss invites the person's *personal* email, that account is already in a company of one, so the invite screen explains: *"This email is your personal diary. Ask to be invited on your work email, or delete your personal diary first."*
- If someone ran a crew (way 3) on their personal email, the crew stays theirs; they can hand it over by making someone else admin.

## Costs, abuse and limits (free tier)

- Solo companies count towards a **separate daily cap** (e.g. 200 a day), so a burst of sign-ups can't block real companies from starting.
- Photos: standard size only (~300 KB), at most 3 per report for solo players, so the storage watch (5 GB) isn't eaten by personal diaries.
- A solo company with no activity for 12 months gets an email warning, then is deleted 30 days later (the person can come back any time before that). To add to the privacy policy.
- Email sign-up only (no anonymous accounts outside the demo), so people can recover their account.

## Privacy, terms and stores (same change as the code)

- **Privacy policy:** solo players' first name and character go into the open leaderboards (the same fields as today, nothing new), once they've done something on 3 days; diaries are private to the person; personal and work accounts are separate; inactive accounts deleted.
- **Terms:** a solo player is responsible for having their employer's OK to record site details and photos in a personal app. The app shows a one-line reminder when the diary is set up.
- **Minimum age: 16 and over** (decided 16 Nov 2026), stated in the terms and asked at sign-up for solo players.
- **App map** (`apps/ops/src/mapScreens.ts`): the new sign-up choice, the trimmed solo settings, Invite my crew, Keep playing, the join-a-company step.
- **App stores:** nothing new (account deletion already works; the demo stays the reviewer login).
- **Website:** a "Play on your own, free" section on the crew page, and the crew page's "it works best with the whole crew" softened.

## Build order (each a small step)

1. **Built 16 Nov 2026 (tested on the emulators, not deployed):** company of one: `solo` flag on the company; Welcome → "Company not on Site Streak? Just me" (first name, role, "I'm 16 or over", time zone from the phone) → `createSoloDiary` (functions/src/solo.ts) makes My site with one zone, the role's basic forms from `SOLO_FORM_IDS` (packages/shared/src/solo.ts) checked by nobody and without ISO references, open leaderboards on, and the person as their own admin; 200 a day (`soloStats`), apart from companies. The open leaderboards take them once `soloReadyForOpen` (3 full days); the Leaderboard tab shows only the open board, with "so far: n of 3". The admin side is trimmed to My site, Tasks and Settings, with no company dashboard. Privacy policy, terms (minimum age now 16 for everyone), docs/LEGAL.md and the app map updated. Still to do from this design's limits: at most 3 photos per report for solo players, and deleting diaries unused for 12 months (neither promised in the privacy policy yet). The "I run a team" wording at sign-up comes with step 3.
2. Me → Switch account (personal and work accounts side by side), and the invite screen's message when a personal email is invited.
3. "Invite my crew" from solo, and "I run a team" at sign-up.
4. Text-and-picture lessons, then the Site Streak lesson library and the lesson-of-the-day job, and the lessons-only option.
5. Demo "Keep playing".
6. Website crew page, privacy policy, terms, app map (alongside each step above, not at the end).

## Decided (16 Nov 2026)

1. **Personal and work accounts are separate.** Joining a company means a new account on the work email; nothing moves across.
2. **Minimum age 16.**
3. **Lessons:** Claude drafts the first 20–30, you check them.
4. **Open leaderboards** after something done on 3 days.
5. **Roles:** a solo player can pick any of the four work roles (not asked; the design's default, say if you want it narrower).

Still open: whether companies get the lesson library free or as an add-on (with pricing, item 19).
