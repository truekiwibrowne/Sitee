# Site Streak in the App Store and Google Play

The iOS and Android apps are the web app (apps/web) wrapped with Capacitor: one app, built once,
shown inside a native shell that adds the camera, location, haptics, push and native sign-in. The
web version stays for the office TV, the company dashboard and anyone using a browser.

Each step says who does it: **you** (accounts, payments, anything needing your password or ID) or
**Claude** (the code). Tick them off as we go.

## Decide first (Claude: remind the user before steps 2, 3, 14 and 15)

These are on the backlog (docs/PLAN.md, item 11). Nothing below the line should start until both
are settled.

- [ ] **Which company owns the apps.** The user has a registered company but may register a
  different one for Site Streak. Open both store accounts as organisation accounts in that
  company's name. **Decided 16 Dec 2026: both accounts are organisation accounts** (needs the
  company's D-U-N-S number; skips Google's 12-testers-for-14-days rule). Which company is still
  open. The launch plan, target 31 Jan 2027, is the Linear project "Site Streak: store launch".
- [ ] **The store ID**, now `com.sitestreak.app`. Confirm it or change it before the first upload.
  It can never change afterwards.

## Where things live

- `apps/web/capacitor.config.ts`: the app's store ID and name.
- `apps/web/ios/`: the Xcode project (open `ios/App/App.xcodeproj`).
- `apps/web/android/`: the Android Studio project.
- Store ID (bundle ID / package name): `com.sitestreak.app`. **It can never change once the app is
  in either store**, so change it before the first upload if you want something else.

## Building

From `site-streak-starter/apps/web`:

- `npm run native:dev`: builds the app against the local emulators and copies it into both native
  projects. For testing on the simulator.
- `npm run native`: the same against the live project (sitee-eeac7). Only for store and TestFlight
  builds.

Then build and run from Xcode (iOS) or Android Studio (Android).

## Phase 1: set up

1. **Claude, done 9 Nov 2026.**
   - Added Capacitor 8.6 and created the iOS and Android projects.
   - The app runs in the iPhone simulator, signed in against the local emulators.
   - Two fixes were needed:
     - The Nunito font now ships inside the app, because the Google Fonts link stalled the iOS app on a blank screen.
     - Firebase sign-in is set up without its web popup helper in the apps, because it never finished loading there.
2. **You: join the Apple Developer Program.** It costs US$99 a year, at
   developer.apple.com/programs/enroll.
   - You need an Apple ID with two-factor authentication.
   - **As an individual:** quick, and your own name shows as the seller.
   - **As an organisation:** the company name shows as the seller. It needs the company to be
     registered, a D-U-N-S number (free from Dun & Bradstreet, takes days to weeks) and a company website.
   - Approval can take a few days, so start early.
3. **You: open a Google Play Console account.** It costs US$25 once, at play.google.com/console, and
   Google checks your ID.
   - **Personal accounts** made since late 2023 must run a closed test with at least 12
     testers for 14 days in a row before the app can go public.
   - **Organisation accounts** (D-U-N-S number again) skip that test.
4. **You: free up disk space.**
   - The Mac has about 13 GB free.
   - Android Studio, its tools and an Android emulator need about 15 GB.
   - Xcode builds and simulators need more as we go.
   - Aim for 40 GB free.
5. **Claude: install Android Studio** (Homebrew), once there's room. Then **you** open it
   once and click through its setup wizard (it downloads the Android tools).

## Phase 2: make it a proper phone app (Claude)

6. Safe areas. **Done 11 Nov 2026:** a strip of page colour sits behind the clock on every screen, the
   Today header sticks below it, and tab screens no longer leave the gap twice. Checked in the iPhone
   17 simulator (Today, Me, a report form). Phones are locked to portrait (iPads aren't).
7. Camera and GPS. **Done 11 Nov 2026 without new libraries:** the apps declare the camera, photos
   and location (iOS `Info.plist`, Android manifest), and the web view's photo button opens the
   phone's own camera. In the simulator "Take photo" opens the iPhone camera screen (no camera there,
   so test real photos and the GPS stamp on a phone). Native plugins through the wrappers in
   `apps/web/src/device/` stay optional, for later.
8. Sign-in. **For the first release:** Google sign-in is hidden in the apps (the web popup can't open
   there), so Apple doesn't require Sign in with Apple either. Email and password work in the apps;
   Google stays on the website. Later: native Google sign-in plus Sign in with Apple (new libraries).
   Also fixed: an account that has gone (deleted, perhaps on another phone) goes back to sign-in, and
   with no signal the app opens with the role and company it last saw, instead of waiting on the splash.
9. **Delete my account** in the app, which both stores require (docs/PLAN.md, item 8), plus a web page
   for deletion requests (Google asks for one). Built 10 Nov 2026: Me → Delete my account, and
   `https://<site>/delete-account` for Google Play's "delete account URL".
10. Push notifications (Firebase Cloud Messaging): reminders before tasks are due. Apple
    is more likely to accept a wrapped web app that uses native features like this.
11. Turn off the web app's offline service worker inside the apps (the app files are already on the
    phone), and check offline reports and photo uploads still queue. **Done 11 Nov 2026** (the apps
    don't register it and remove any old one); offline queuing still to try on a phone.
12. App icon and launch screen in every size the stores want, from Brix. **Done 11 Nov 2026:** Brix on
    cream, made from `apps/web/public/icon.svg` (iOS icon has no transparency, as Apple requires;
    Android has the round, square and adaptive icons; launch screens for both).
13. Update the privacy policy (`apps/web/src/legal/content.ts`) for anything new the apps collect (push
    tokens, Apple sign-in).

## Phase 3: test on real phones

14. **You:** in App Store Connect, create the app (name, store ID `com.sitestreak.app`).
    **Claude:** a release build. **You:** upload it from Xcode to **TestFlight**, then install it on
    your iPhone with the TestFlight app.
15. **You:** in Play Console, create the app. **Claude:** a signed release bundle (.aab). **You:**
    upload it to a closed test and invite testers. A personal account needs 12 or more for 14 days.
16. Try every role on real phones, on site if possible: camera, GPS stamps, offline, lunchboxes.

## Phase 4: store listings and review

17. **Together:** write the name, subtitle, description and keywords, and take screenshots (iPhone 6.9",
    iPad if offered, Android phone). The demo company makes good screenshots.
18. **You, with Claude's notes:**
    - Apple's App Privacy questions;
    - Google's Data safety form;
    - the age rating questionnaires;
    - the privacy policy URL: https://sitee-eeac7.web.app/privacy;
    - the support contact: support@sitestreak.app (privacy@sitestreak.app for privacy questions).
19. **Reviewer login:** the demo ("Just looking? Try the demo") needs no account, so tell the reviewers
    to use it. Add a note on what the app is for, because a construction app with a game on top
    can puzzle a reviewer.
20. Submit both apps. Apple's review takes about 1–3 days, and Google's from hours to a few days. Answer
    any questions they send back, fix, resubmit.

## After launch

- Changes to screens and logic: rebuild with `npm run native`, then upload a new version to both
  stores. Deploying the website does not update the store apps.
- Cloud Functions and rules changes reach the apps straight away, because they share the live project.
