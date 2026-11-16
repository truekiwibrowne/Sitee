# Privacy policy and terms of use (draft, 6 Nov 2026)

The text lives in `apps/web/src/legal/content.ts`. It's shown at `/privacy` and `/terms`, open to everyone without signing in. The sign-in screen says "By continuing you agree to…" with links to both, and Me links to both.

The structure was informed by Procore's privacy notice, user terms and API terms. The wording is our own, in plain English, and says only what Site Streak actually does. **When the app changes what it collects or shares, change the policy in the same commit.**

## Before launch

- **Fill in the placeholders** in `content.ts`:
  - ~~`CONTACT`~~ done 13 Nov 2026: `PRIVACY_CONTACT` (privacy@sitestreak.app) on the privacy policy and `/delete-account`, `SUPPORT_CONTACT` (support@sitestreak.app) on the terms. Both forward to the owner's inbox through Cloudflare Email Routing, as do admin@ and info@;
  - `LAW`: the governing law country.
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
| Demo sandboxes are deleted after 24 hours | `cleanupExpiredDemos` |
| Deleting your account removes sign-in, email, character, XP, streak, lunchboxes, trophies, leaderboard places, tasks still to do, device check-ins and help requests; the company keeps reports, photos and reviews under your name; alone in a company, the company goes too | `deleteMyAccountFor` in `functions/src/account.ts` (former members: `orgs/{orgId}/formerMembers`) |
| Other companies see only first name, character and costume, and league standing, and only with open leagues on | `openLeague.ts`, `OPEN_MEMBER_FIELDS` |
| Only our servers change XP, streaks and leagues | `firestore.rules` |
| Staff opening a company's details is logged | `staffCompany` in `functions/src/companies.ts` writes `ops/looks/log` first |
| No analytics, ads or trackers in the app | Nothing of the kind in `apps/web` |
| The website (sitestreak.app) counts visits with Cloudflare Web Analytics: no cookies, totals only (page, referrer, device, browser, country) | The beacon script in `apps/site`; read by `staffWebTraffic` in `functions/src/webTraffic.ts` for the back-of-house Website page |
| Support replies are emailed (Resend) | `functions/src/mail.ts`, on since 13 Nov 2026 (`MAIL_FROM`) |
| A short note of each new help request (name, company, role, message, severity; no email address or device details) goes to our support inbox (Resend → Cloudflare Email Routing → Gmail) | `newTicketEmail` in `functions/src/mail.ts`, `onTicketCreated` in `functions/src/ops.ts`; off unless `MAIL_TICKETS_TO` is set |
