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
import { buildDemoOrg, DEMO_PEOPLE, paths, STAFF_DEV_EMAIL, supportTicketSchema, type DemoPerson, type SupportContext } from '@site-streak/shared';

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
  await auth.setCustomUserClaims(uid, { orgId: ORG_ID, role: p.role });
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

async function seed() {
  const docs = buildDemoOrg({ orgId: ORG_ID, now: Timestamp.now(), uidFor: seedUid, toTimestamp: (ms) => Timestamp.fromMillis(ms), planMonth: true });
  const batch = db.batch();
  for (const d of docs) batch.set(db.doc(d.path), d.data);
  await batch.commit();

  for (const p of DEMO_PEOPLE) await upsertAuthUser(p);
  await upsertStaffUser();
  const tickets = await seedTickets();

  console.log(`Seeded org ${ORG_ID}: ${docs.length} documents, ${DEMO_PEOPLE.length} sign-in accounts, plus ${STAFF_DEV_EMAIL} (staff) and ${tickets} support tickets.`);
}

seed().catch((err) => {
  console.error('Seed failed. Are the emulators running? (npm run emulators)\n', err);
  process.exit(1);
});
