// Seeds the local emulators with the demo company (orgs/demo-org): 1 project, 2 sites,
// 1 user per role with sign-in accounts, and the two MVP task templates. The data
// comes from buildDemoOrg in packages/shared, the same source as live demo sandboxes.
// Safe to re-run; it overwrites the same fixed IDs.
//
//   npm run emulators   (in one terminal)
//   npm run seed        (in another)

import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { buildDemoOrg, buildEvSnapshot, evDashboardEntry, DEMO_PEOPLE, deviceSchema, paths, STAFF_DEV_EMAIL, NEWCOMER_DEV_EMAIL, supportTicketSchema, usageDaySchema, evPlanSchema, STARTER_FORMS, type DemoPerson, type Device, type SupportContext } from '@site-streak/shared';

// Never let this script reach a real project.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

const PROJECT_ID = 'demo-site-streak';
// Stops the Admin SDK probing for Google Cloud credentials it doesn't need here.
process.env.GCLOUD_PROJECT = PROJECT_ID;
const ORG_ID = 'demo-org';

// Emulator-only password for the one-tap dev sign-in buttons (see apps/web SignIn).
const DEV_PASSWORD = 'site-streak-dev';

initializeApp({ projectId: PROJECT_ID });
const auth = getAuth();
const db = getFirestore();

const seedUid = (p: DemoPerson) => `${p.key}-1`;

async function upsertAuthUser(p: DemoPerson) {
  const uid = seedUid(p);
  const props = { email: p.email, emailVerified: true, displayName: p.name, password: DEV_PASSWORD };
  try {
    await auth.updateUser(uid, props);
  } catch {
    await auth.createUser({ uid, ...props });
  }
  // Roles and org live in custom claims; security rules read them from the token.
  // Locally, the construction manager is also company admin, to try the My work / Admin switch.
  const alsoAdmin = p.role === 'constructionManager';
  await auth.setCustomUserClaims(uid, { orgId: ORG_ID, role: p.role, ...(alsoAdmin ? { admin: true } : {}) });
  if (alsoAdmin) await db.doc(`orgs/${ORG_ID}/users/${uid}`).update({ admin: true });
}

/**
 * Someone signed up but in no company yet: to try setting a company up from scratch (the admin's
 * "Get set up" list). Each seed takes them out of any company they made last time.
 */
async function upsertNewcomer() {
  const uid = 'newcomer-dev';
  const props = { email: NEWCOMER_DEV_EMAIL, emailVerified: true, displayName: 'Nina New', password: DEV_PASSWORD };
  try {
    await auth.updateUser(uid, props);
  } catch {
    await auth.createUser({ uid, ...props });
  }
  await auth.setCustomUserClaims(uid, null);
}

/** A Site Streak team member for the back-of-house tool (apps/ops), in no company. */
async function upsertStaffUser() {
  const uid = 'staff-1';
  const props = { email: STAFF_DEV_EMAIL, emailVerified: true, displayName: 'Sam Staff', password: DEV_PASSWORD };
  try {
    await auth.updateUser(uid, props);
  } catch {
    await auth.createUser({ uid, ...props });
  }
  await auth.setCustomUserClaims(uid, { staff: true });
}

/**
 * A few support tickets for the back-of-house tool: three linked as the same problem (one
 * from another company), replies, every status, and a reply Grace (foreman) hasn't seen, so
 * the Me tab has its dot.
 */
async function seedTickets() {
  const person = (key: DemoPerson['key']) => DEMO_PEOPLE.find((p) => p.key === key)!;
  const ago = (minutes: number) => Timestamp.fromMillis(Date.now() - minutes * 60_000);
  const context = (over: Partial<SupportContext> = {}): SupportContext => ({
    appVersion: 'b08f042 · 2026-11-05',
    platform: 'android',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36',
    screen: 'Today · Daily site report',
    viewport: '390x844',
    online: true,
    language: 'en-UG',
    timezone: 'Africa/Kampala',
    recentErrors: [],
    ...over,
  });
  const from = (key: DemoPerson['key']) => {
    const p = person(key);
    return { uid: seedUid(p), orgId: ORG_ID, orgName: 'Demo Construction Ltd', role: p.role, name: p.name, email: p.email };
  };
  const reply = (text: string, minutesAgo: number) => ({ text, by: 'staff-1', at: ago(minutesAgo) });
  const base = { screenshotPath: null, linkedTo: null, replies: [], unread: false };
  const tickets = {
    'seed-ticket-photo': {
      ...base, ...from('foreman'), message: 'The report won’t send when I add a third photo. It just keeps spinning.', severity: 'blocking', status: 'new',
      context: context({ platform: 'ios', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', recentErrors: ['FirebaseError: storage/retry-limit-exceeded (uploading photo 3 of 3)'] }),
      createdAt: ago(120),
    },
    'seed-ticket-photo-2': {
      ...base, ...from('siteManager'), message: 'Photos fail on the third one for my foremen too.', severity: 'blocking', status: 'new', linkedTo: 'seed-ticket-photo',
      context: context({ recentErrors: ['FirebaseError: storage/retry-limit-exceeded'] }), createdAt: ago(60),
    },
    'seed-ticket-photo-3': {
      ...base, uid: 'kb-foreman-1', orgId: 'kampala-builders', orgName: 'Kampala Builders', role: 'foreman', name: 'Moses Okello', email: 'moses@kampalabuilders.test',
      message: 'Third photo never finishes uploading.', severity: 'annoying', status: 'new', linkedTo: 'seed-ticket-photo', context: context({ online: false }), createdAt: ago(30),
    },
    'seed-ticket-league': {
      ...base, ...from('foreman'), message: 'The leaderboard was blank this morning.', severity: 'annoying', status: 'seen',
      context: context({ screen: 'Leaderboard' }), createdAt: ago(60 * 26), replies: [reply('Thanks Grace. We found it and a fix goes out tonight.', 20)], unread: true,
    },
    'seed-ticket-rename': {
      ...base, ...from('admin'), message: 'Please change our company name to “Demo Construction Uganda Ltd”.', severity: 'idea', status: 'fixed',
      context: context({ platform: 'desktop', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0', screen: 'Company', viewport: '1440x900' }),
      createdAt: ago(60 * 50), replies: [reply('Done. It shows the next time you open the app.', 60 * 47)],
    },
    'seed-ticket-rain': {
      ...base, ...from('projectManager'), message: 'Can rain days count as a full day off for the whole site?', severity: 'idea', status: 'wontfix',
      context: context({ screen: 'Me' }), createdAt: ago(60 * 75), replies: [reply('Not for now: rain days are per person, so one wet site doesn’t pause everyone. Thanks for asking!', 60 * 70)],
    },
    'seed-ticket-join': {
      ...base, uid: 'newcomer-1', orgId: null, orgName: null, role: null, name: 'Jo', email: 'jo@example.test', message: 'I can’t find where to join my company.', severity: 'annoying', status: 'new',
      context: context({ screen: 'Join a company' }), createdAt: ago(10),
    },
  };
  const batch = db.batch();
  for (const [id, data] of Object.entries(tickets)) batch.set(db.doc(`${paths.supportTickets}/${id}`), supportTicketSchema.parse(data));
  await batch.commit();
  return Object.keys(tickets).length;
}

/** Device check-ins for the back-of-house versions and devices page: a mix of versions, phones and places. */
async function seedDevices() {
  const hoursAgo = (h: number) => Timestamp.fromMillis(Date.now() - h * 3_600_000);
  const v = { new: 'c41d9e0 · 2026-11-06', mid: 'b08f042 · 2026-11-05', old: '5c0ac9b · 2026-11-02' };
  type Row = [string, Device['platform'], Device['runtime'], string, string, DemoPerson['key'] | null, number, boolean?];
  const rows: Row[] = [
    [v.new, 'android', 'installed', 'Africa/Kampala', 'en-UG', 'foreman', 2],
    [v.new, 'android', 'chrome', 'Africa/Kampala', 'en-UG', 'siteManager', 5],
    [v.new, 'desktop', 'chrome', 'Africa/Kampala', 'en-GB', 'admin', 1],
    [v.new, 'ios', 'installed', 'Africa/Nairobi', 'en-KE', 'projectManager', 9],
    [v.new, 'android', 'samsung', 'Africa/Kampala', 'en-US', 'foreman', 20],
    [v.mid, 'android', 'installed', 'Africa/Kampala', 'en-UG', 'foreman', 30],
    [v.mid, 'ios', 'safari', 'Europe/London', 'en-GB', 'constructionManager', 50],
    [v.mid, 'desktop', 'edge', 'Africa/Kampala', 'en', 'admin', 70],
    [v.old, 'android', 'chrome', 'Africa/Dar_es_Salaam', 'sw-TZ', 'foreman', 24 * 5],
    [v.old, 'ios', 'installed', 'Africa/Kampala', 'en-UG', 'siteManager', 24 * 12],
    [v.new, 'android', 'chrome', 'Africa/Kampala', 'en-UG', null, 3, true],
    [v.new, 'desktop', 'firefox', 'America/New_York', 'en-US', null, 6],
  ];
  const batch = db.batch();
  rows.forEach(([appVersion, platform, runtime, timezone, language, key, h, demo], i) => {
    const person = key ? DEMO_PEOPLE.find((p) => p.key === key)! : null;
    const data = deviceSchema.parse({
      appVersion, platform, runtime, timezone, language,
      country: language.split('-')[1] ?? null,
      uid: person ? seedUid(person) : `visitor-${i}`,
      orgId: demo ? `demo-visitor-${i}` : person ? ORG_ID : null,
      role: demo ? 'foreman' : (person?.role ?? null),
      demo: demo === true,
      lastSeen: hoursAgo(h),
    });
    batch.set(db.doc(`${paths.devices}/seed-device-${String(i + 1).padStart(2, '0')}`), data);
  });
  await batch.commit();
  return rows.length;
}

/** 12 weeks of made-up daily usage numbers for the back-of-house usage page, growing slowly. */
async function seedUsage() {
  const batch = db.batch();
  const days = 84;
  for (let i = days; i >= 1; i--) {
    const date = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    const growth = (days - i) / days; // 0 → 1 over the 12 weeks.
    const weekend = [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());
    const people = Math.round(20 + 140 * growth);
    const activeDay = Math.round(people * (weekend ? 0.25 : 0.7) * (0.9 + ((i * 7) % 10) / 50));
    const companies = Math.round(2 + 10 * growth);
    const cohort = Math.round(3 + 8 * growth);
    batch.set(
      db.doc(`${paths.usageDays}/${date}`),
      usageDaySchema.parse({
        date,
        activeDay,
        active7: Math.round(people * 0.85),
        active30: Math.round(people * 0.95),
        companiesDay: Math.max(1, Math.round(companies * (weekend ? 0.4 : 0.9))),
        companies7: companies,
        companies30: companies,
        people,
        companies,
        noCompany: Math.round(3 + 4 * growth),
        newPeople: weekend ? 0 : Math.round(1 + 3 * growth + (i % 3)),
        newCompanies: i % 9 === 0 ? 1 : 0,
        reports: Math.round(activeDay * 1.6),
        lessons: weekend ? 0 : Math.round(activeDay * 0.2),
        cohort,
        retained: Math.round(cohort * (0.55 + 0.2 * growth)),
        // Storage growing to about 4.2 GB (past the 80% warning), and downloads restarting each month.
        storageBytes: Math.round((0.3 + 3.9 * growth) * 1024 ** 3),
        downloadBytesMonth: Math.round(Number(date.slice(8, 10)) * (0.4 + 1.2 * growth) * 1024 ** 3),
        countedAt: Timestamp.fromMillis(Date.parse(`${date}T00:00:00Z`) + 86_400_000 + 5 * 60_000),
      }),
    );
  }
  await batch.commit();
  return days;
}

/** An earned value plan for Riverside Apartments: work packages from two months ago to four months on. */
async function seedEvPlan() {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const packages = [
    { id: 'wp-site', code: '1.1', name: 'Site clearance and set-out', budget: 18_000_000, start: day(-60), finish: day(-40), zoneId: null },
    { id: 'wp-found-a', code: '2.1', name: 'Foundations, Block A', budget: 95_000_000, start: day(-45), finish: day(-10), zoneId: 'zone-a' },
    { id: 'wp-found-b', code: '2.2', name: 'Foundations, Block B', budget: 90_000_000, start: day(-30), finish: day(5), zoneId: 'zone-b' },
    { id: 'wp-frame-a', code: '3.1', name: 'Frame and slabs, Block A', budget: 240_000_000, start: day(-10), finish: day(60), zoneId: 'zone-a' },
    { id: 'wp-frame-b', code: '3.2', name: 'Frame and slabs, Block B', budget: 230_000_000, start: day(5), finish: day(80), zoneId: 'zone-b' },
    { id: 'wp-roof', code: '4.1', name: 'Roofing', budget: 75_000_000, start: day(70), finish: day(100), zoneId: null },
    { id: 'wp-mep', code: '5.1', name: 'Mechanical and electrical first fix', budget: 120_000_000, start: day(40), finish: day(120), zoneId: null },
  ].map((p) => ({ ...p, procoreCostCodeId: null }));
  const pm = seedUid(DEMO_PEOPLE.find((p) => p.role === 'projectManager')!);
  await db.doc(`${paths.evPlans(ORG_ID)}/riverside`).set(evPlanSchema.parse({ currency: 'UGX', packages, updatedAt: Timestamp.now(), updatedById: pm }));
  // Six weeks of reports, ending last week, so the chart has a history and this week's report
  // starts from real figures. Slipping a little behind lately.
  const weeks: Record<string, number>[] = [
    { 'wp-site': 85, 'wp-found-a': 10 },
    { 'wp-site': 100, 'wp-found-a': 25 },
    { 'wp-found-a': 45, 'wp-found-b': 5 },
    { 'wp-found-a': 65, 'wp-found-b': 20 },
    { 'wp-found-a': 80, 'wp-found-b': 35 },
    { 'wp-found-a': 90, 'wp-found-b': 50, 'wp-frame-a': 5 },
  ];
  // Clear reports left from earlier seeds (their dates move with today).
  const old = await db.collection(paths.evSnapshots(ORG_ID, 'riverside')).get();
  await Promise.all(old.docs.map((d) => d.ref.delete()));
  let previous: Record<string, number> = {};
  const reports: ReturnType<typeof buildEvSnapshot>[] = [];
  for (const [i, pcts] of weeks.entries()) {
    const date = day(-7 * (weeks.length - i));
    const answer = Object.fromEntries(Object.entries(pcts).map(([id, pct]) => [id, { pct }]));
    const report = buildEvSnapshot({ packages }, answer, previous, date);
    reports.push(report);
    await db.doc(`${paths.evSnapshots(ORG_ID, 'riverside')}/${date}`).set({
      ...report,
      submissionId: `seed-ev-week-${i + 1}`,
      authorId: pm,
      currency: 'UGX',
      createdAt: Timestamp.now(),
    });
    previous = { ...previous, ...pcts };
  }
  // The company dashboard's line for it (Cloud Functions keep this up to date after that).
  const board = evDashboardEntry({ packages }, reports, day(0));
  await db.doc(`${paths.dashboard(ORG_ID)}/earnedValue`).set({ projects: { riverside: { ...board, updatedAt: Timestamp.now() } } });
  // The Earned value report form, and one due today for the project manager to try.
  await db.doc(`${paths.taskTemplates(ORG_ID)}/earned-value-report`).set({ ...STARTER_FORMS['earned-value-report']!, createdAt: Timestamp.now() });
  return { packages: packages.length, pm };
}

/** An open Earned value report for the project manager today, copied from one of their tasks. */
async function seedEvTask(pm: string) {
  const theirs = await db.collection(paths.tasks(ORG_ID)).where('assigneeId', '==', pm).where('kind', '==', 'recurring').limit(1).get();
  const base = theirs.docs[0];
  if (!base) return;
  const today = new Date().toISOString().slice(0, 10);
  await db.doc(`${paths.tasks(ORG_ID)}/seed-ev-report`).set({
    ...base.data(),
    title: 'Earned value report',
    templateId: 'earned-value-report',
    zoneId: null,
    status: 'open',
    date: today,
    dependsOn: [],
    submissionId: null,
    doneOn: null,
    doneAt: null,
    xp: 60,
  });
}

async function seed() {
  const docs = buildDemoOrg({ orgId: ORG_ID, now: Timestamp.now(), uidFor: seedUid, toTimestamp: (ms) => Timestamp.fromMillis(ms), planMonth: true });
  const batch = db.batch();
  for (const d of docs) batch.set(db.doc(d.path), d.data);
  await batch.commit();

  for (const p of DEMO_PEOPLE) await upsertAuthUser(p);
  await upsertStaffUser();
  await upsertNewcomer();
  const tickets = await seedTickets();
  const devices = await seedDevices();
  await seedUsage();
  const ev = await seedEvPlan();
  await seedEvTask(ev.pm);

  console.log(`Seeded org ${ORG_ID}: ${docs.length} documents, ${DEMO_PEOPLE.length} sign-in accounts, plus ${STAFF_DEV_EMAIL} (staff), ${tickets} support tickets, ${devices} devices and 12 weeks of usage numbers, and an earned value plan for Riverside Apartments.`);
}

seed().catch((err) => {
  console.error('Seed failed. Are the emulators running? (npm run emulators)\n', err);
  process.exit(1);
});
