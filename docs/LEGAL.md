# Privacy policy and terms of use (draft, 6 Nov 2026)

The text lives in `apps/web/src/legal/content.ts`. It's shown at `/privacy` and `/terms`, open to everyone without signing in. The sign-in screen says "By continuing you agree to…" with links to both, and Me links to both.

The structure was informed by Procore's privacy notice, user terms and API terms. The wording is our own, in plain English, and says only what Site Streak actually does. **When the app changes what it collects or shares, change the policy in the same commit.**

## Before launch

- **Fill in the placeholders** in `content.ts`:
  - ~~`CONTACT`~~ done 13 Nov 2026: `PRIVACY_CONTACT` (privacy@sitestreak.app) on the privacy policy and `/delete-account`, `SUPPORT_CONTACT` (support@sitestreak.app) on the terms. Both forward to the owner's inbox through Cloudflare Email Routing, as do admin@ and info@;
  - ~~`LAW`~~ done 16 Dec 2026: New Zealand (the company is registered there).
  - The owner is "Caleb Brown, trading as Site Streak". Change `OWNER` if a company is formed.
- **Have a lawyer read both.** This is a careful draft, not legal advice. In particular:
  - whether being a "processor" for companies needs a separate data processing agreement with each company;
  - the African data protection laws the pilot sites fall under (Uganda, Kenya, South Africa), including whether Site Streak must register with a data protection office (Uganda's Personal Data Protection Office registers many organisations that collect personal data);
  - sending data to the United States;
  - the liability cap.
- **App stores:** both need the privacy policy's web address in the listing (`https://<site>/privacy`). Both also need in-app account deletion: built 10 Nov 2026 (Me → Delete my account), with a public page at `/delete-account` for Google Play's deletion link.
- **Procore:** if Site Streak is ever charged for (including freemium), Procore's API terms require a partner agreement with Procore before the Procore connection can be offered (section 5.1). They also require us to:
  - keep a user agreement and a privacy policy where users access the app (done, once live);
  - say which country the data is stored in (done: the United States);
  - say that we, not Procore, are responsible for it (done);
  - email security@procore.com within 24 hours of any security incident affecting Procore data.

## Keep in step with the code

| The policy says | Where it's true |
| --- | --- |
| Device check-ins are deleted 90 days after the device was last seen | `cleanupOldDevices` in the hourly job |
| Device check-ins record the country from the IP address, which is not kept | `deviceCountry` in `functions/src/deviceCountry.ts` looks it up in a bundled table (`functions/data/ip-country.bin`) and returns only the country; the address is never stored, logged or sent anywhere |
| Each person's date format (day or month first) is set the first time from that same country (else the phone's language) and saved on their user doc; they change it on Me | `DateOrderSync` in `apps/web/src/shell/DateFormat.tsx`, `dateOrderFor` in `packages/shared/src/time.ts` |
| Demo sandboxes are deleted after 24 hours | `cleanupExpiredDemos` |
| A personal site diary (a company of one) is seen only by its owner; its owner appears on the open leaderboards (first name, character, costume, standing) once everything due is done on 3 days; anyone 16 or over can start one | `createSoloDiary` in `functions/src/solo.ts`, `soloReadyForOpen` in `packages/shared/src/solo.ts` used by `openLeague.ts` (docs/SOLO_PLAY.md) |
| Deleting your account removes sign-in, email, character, XP, streak, lunchboxes, trophies, leaderboard places, tasks still to do, device check-ins and help requests; the company keeps reports, photos and reviews under your name; alone in a company, the company goes too | `deleteMyAccountFor` in `functions/src/account.ts` (former members: `orgs/{orgId}/formerMembers`) |
| Other companies see only first name, character and costume, and league standing, and only with open leagues on | `openLeague.ts`, `OPEN_MEMBER_FIELDS` |
| Only our servers change XP, streaks and leagues | `firestore.rules` |
| Exports (exporting add-on only): admins every project, project and construction managers their own; Excel, CSV and PDF with name, role, times, GPS, answers, photos and reviews; spreadsheet photo links work for anyone with the file; the company logo is stored for PDFs | `canExport` / `exportProjectIds` in `packages/shared/src/reportExport.ts`, `apps/web/src/export/`; the add-on flag `addOns.export` on the org (written only by `staffSetAddOn` in `functions/src/companies.ts`); the logo at `orgs/{orgId}/branding/logo` (`storage.rules`: admins only) |
| Staff opening a company's details is logged | `staffCompany` in `functions/src/companies.ts` writes `ops/looks/log` first |
| No analytics, ads or trackers in the app | Nothing of the kind in `apps/web` |
| (Not in the policy, on purpose.) The “Let AI fill this in” prompts beside the Excel templates send nothing anywhere: the admin pastes them into their own AI chat with their own files. The app warns them on People and Assign that names and emails would go to that AI company | `apps/web/src/ui/AiPromptHelp.tsx`, `packages/shared/src/aiPrompts.ts`, since 17 Dec 2026 |
| The website (sitestreak.app) counts visits with Cloudflare Web Analytics: no cookies, totals only (page, referrer, device, browser, country) | The beacon script in `apps/site`; read by `staffWebTraffic` in `functions/src/webTraffic.ts` for the back-of-house Website page |
| Support replies are emailed (Resend) | `functions/src/mail.ts`, on since 13 Nov 2026 (`MAIL_FROM`) |
| Company invites are emailed (Resend): the invited person's name, email, role and company, and the admin's first name; up to 60 a day, then the admin shares the invite themselves | `inviteEmail` in `functions/src/mail.ts`, `emailInviteFor` in `functions/src/admin.ts`, since 14 Dec 2026 |
| Account emails (confirm your email, set a new password) are sent from our address through Resend: the person's first name, email and a one-time link; at most one a minute and 5 a day per address, 30 a day in all, then Firebase's own email | `sendConfirmEmail` / `sendPasswordReset` in `functions/src/accountEmail.ts`, `accountEmail` in `functions/src/mail.ts`, since 17 Dec 2026 |
| Email reminders (Resend) to the person's sign-in email: today's tasks at 6 am with new ones from a manager, a streak warning two hours before knock-off, and a note when a task for today is added later; each can be turned off on Me (`emailReminders` on the user doc); what was sent is kept in `orgs/{orgId}/reminders` so none goes twice; up to 60 a day in all | `functions/src/reminders.ts`, `packages/shared/src/reminders.ts`, `morningEmail` / `streakEmail` / `newTodayEmail` in `functions/src/mail.ts`, since 18 Dec 2026 |
| A short note of each new help request (name, company, role, message, severity; no email address or device details) goes to our support inbox (Resend → Cloudflare Email Routing → Gmail) | `newTicketEmail` in `functions/src/mail.ts`, `onTicketCreated` in `functions/src/ops.ts`; off unless `MAIL_TICKETS_TO` is set |
