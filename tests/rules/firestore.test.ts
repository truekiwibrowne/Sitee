import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { FREE_CHARACTERS, paths, SERVER_ONLY_USER_FIELDS } from '@site-streak/shared';

const ORG = 'demo-org';
const OTHER_ORG = 'other-org';
const SANDBOX = 'demo-visitor1';

const { serverTimestamp } = firebase.firestore.FieldValue;
const { Timestamp } = firebase.firestore;

let env: RulesTestEnvironment;

const as = (uid: string, claims: Record<string, unknown>) => env.authenticatedContext(uid, claims).firestore();
const foreman = () => as('f1', { orgId: ORG, role: 'foreman' });
const otherForeman = () => as('f2', { orgId: ORG, role: 'foreman' });
const siteManager = () => as('sm1', { orgId: ORG, role: 'siteManager' });
const admin = () => as('a1', { orgId: ORG, role: 'admin' });
const outsider = () => as('x1', { orgId: OTHER_ORG, role: 'admin' });
const demoVisitor = () => as('visitor1', { orgId: SANDBOX, role: 'foreman', demo: true });

const userDoc = (name: string, role: string) => ({
  name,
  email: `${name}@demo.test`,
  avatar: 'brix',
  role,
  projectIds: ['riverside'],
  zoneIds: ['zone-a'],
  xpTotal: 100,
  streak: 3,
  streakFreezes: 0,
  league: 'bronze',
  reviewAccuracy: null,
  createdAt: Timestamp.now(),
});

const taskDoc = (over: Record<string, unknown>) => ({
  kind: 'recurring',
  title: 'Daily site report',
  templateId: 'daily-site-report',
  assigneeId: 'f1',
  assignedById: null,
  zoneId: 'zone-a',
  projectId: 'riverside',
  date: '2026-10-30',
  dueAt: null,
  status: 'open',
  dependsOn: [],
  parentTaskId: null,
  xp: 50,
  submissionId: null,
  createdAt: Timestamp.now(),
  ...over,
});

const submission = (over: Record<string, unknown> = {}) => ({
  taskId: 't1',
  templateId: 'daily-site-report',
  authorId: 'f1',
  zoneId: 'zone-a',
  answers: { weather: 'Sunny', labour: 12, photos: ['p1', 'p2', 'p3'], delays: null, tomorrow: 'Pour slab B' },
  photos: [],
  gps: null,
  startedAt: Timestamp.now(),
  capturedAt: Timestamp.now(),
  syncedAt: serverTimestamp(),
  ...over,
});

const review = (over: Record<string, unknown> = {}) => ({
  submissionId: 'tDone',
  taskId: 'tDone',
  reviewerId: 'sm1',
  authorId: 'f1',
  stars: 3,
  checks: { photosMatchWork: 'yes' },
  comment: 'Great photos.',
  crossSite: false,
  auditedBy: null,
  createdAt: serverTimestamp(),
  ...over,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-site-streak',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});

afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(paths.org(ORG)).set({ name: 'Demo', dailyXpCap: 300, createdAt: Timestamp.now() });
    await db.doc(`${paths.users(ORG)}/f1`).set(userDoc('Grace', 'foreman'));
    await db.doc(`${paths.users(ORG)}/sm1`).set(userDoc('Sam', 'siteManager'));
    await db.doc(`${paths.taskTemplates(ORG)}/daily-site-report`).set({ name: 'Daily site report' });
    await db.doc(`${paths.tasks(ORG)}/t1`).set(taskDoc({}));
    await db.doc(`${paths.tasks(ORG)}/tOther`).set(taskDoc({ assigneeId: 'f2' }));
    await db.doc(`${paths.tasks(ORG)}/tDone`).set(taskDoc({ status: 'submitted', submissionId: 'tDone' }));
    await db.doc(`${paths.submissions(ORG)}/tDone`).set({ ...submission({ taskId: 'tDone' }), syncedAt: Timestamp.now() });
    await db.doc(`${paths.tasks(ORG)}/r1`).set(
      taskDoc({ kind: 'review', title: 'Review report', templateId: null, assigneeId: 'sm1', submissionId: 'tDone' }),
    );
    await db.doc(`${paths.xpEvents(ORG)}/e1`).set({ userId: 'f1', amount: 50 });
    await db.doc(`${paths.trainingModules(ORG)}/m1/private/answerKey`).set({ correct: { q1: 1 } });
    await db.doc(paths.org(SANDBOX)).set({ name: 'Demo sandbox', dailyXpCap: 300, createdAt: Timestamp.now() });
  });
});

describe('XP and game state are server-only', () => {
  it('nobody can write an xpEvent, not even an admin', async () => {
    const event = { userId: 'f1', source: 'review', base: 50, multiplier: 1.5, amount: 75 };
    await assertFails(foreman().collection(paths.xpEvents(ORG)).add(event));
    await assertFails(siteManager().collection(paths.xpEvents(ORG)).add(event));
    await assertFails(admin().collection(paths.xpEvents(ORG)).add(event));
    await assertFails(foreman().doc(`${paths.xpEvents(ORG)}/e1`).update({ amount: 5000 }));
  });

  it.each(SERVER_ONLY_USER_FIELDS)(
    'a user cannot change their own %s',
    async (field) => {
      const value =
        field === 'role' ? 'admin'
        : field === 'league' ? 'diamond'
        : field === 'projectIds' || field === 'zoneIds' ? ['other']
        : field.endsWith('On') || field === 'lastReportDate' ? '2026-01-01'
        : 999;
      await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ [field]: value }));
    },
  );

  it('a user can change their own name, character, costume, date format and tour flag, and only those', async () => {
    await assertSucceeds(foreman().doc(`${paths.users(ORG)}/f1`).update({ name: 'Grace N.' }));
    await assertSucceeds(foreman().doc(`${paths.users(ORG)}/f1`).update({ avatar: 'blocx' }));
    for (const avatar of FREE_CHARACTERS) await assertSucceeds(foreman().doc(`${paths.users(ORG)}/f1`).update({ avatar }));
    // Prize characters and costumes only once won.
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ avatar: 'digga' }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ costume: 'shades' }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ unlockedCostumes: ['shades'] }));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`${paths.users(ORG)}/f1`).update({ unlockedCharacters: ['digga'], unlockedCostumes: ['shades'] });
    });
    await assertSucceeds(foreman().doc(`${paths.users(ORG)}/f1`).update({ avatar: 'digga', costume: 'shades' }));
    await assertSucceeds(foreman().doc(`${paths.users(ORG)}/f1`).update({ costume: null }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ avatar: 'not-a-character' }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ name: 'Grace', xpTotal: 999 }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/sm1`).update({ name: 'Hacked' }));
    // Date format: day or month first, nothing else, and only their own.
    await assertSucceeds(foreman().doc(`${paths.users(ORG)}/f1`).update({ dateOrder: 'mdy' }));
    await assertSucceeds(foreman().doc(`${paths.users(ORG)}/f1`).update({ dateOrder: 'dmy' }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ dateOrder: 'ymd' }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ dateOrder: 'mdy', streak: 50 }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/sm1`).update({ dateOrder: 'mdy' }));
    // The first-time tour: a yes/no, their own only.
    await assertSucceeds(foreman().doc(`${paths.users(ORG)}/f1`).update({ tourDone: true }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ tourDone: 'yes' }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ tourDone: true, xpTotal: 500 }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/sm1`).update({ tourDone: true }));
    // Email reminders: three on/off switches, their own only; what's been sent is functions-only.
    await assertSucceeds(foreman().doc(`${paths.users(ORG)}/f1`).update({ emailReminders: { morning: false, streak: true, newToday: true } }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ emailReminders: { morning: 'no', streak: true, newToday: true } }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ emailReminders: { morning: true, streak: true, newToday: true, hourly: true } }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/f1`).update({ emailReminders: { morning: true } }));
    await assertFails(foreman().doc(`${paths.users(ORG)}/sm1`).update({ emailReminders: { morning: false, streak: false, newToday: false } }));
    await assertFails(foreman().doc(`${paths.reminders(ORG)}/f1`).get());
    await assertFails(foreman().doc(`${paths.reminders(ORG)}/f1`).set({ morning: '2026-12-18' }));
    await assertFails(admin().doc(`${paths.reminders(ORG)}/f1`).get());
  });

  it('nobody can create their own user doc or league entry', async () => {
    await assertFails(foreman().doc(`${paths.users(ORG)}/f9`).set(userDoc('New', 'foreman')));
    await assertFails(foreman().doc(`${paths.leagueMembers(ORG, '2026-W44')}/f1`).set({ weeklyXp: 9999 }));
  });

  it('task status and unlocks cannot be changed from the phone', async () => {
    await assertFails(foreman().doc(`${paths.tasks(ORG)}/t1`).update({ status: 'reviewed' }));
    await assertFails(siteManager().doc(`${paths.tasks(ORG)}/t1`).update({ status: 'reviewed' }));
    await assertFails(foreman().collection(paths.tasks(ORG)).add(taskDoc({ xp: 1000 })));
  });
});

describe('org isolation', () => {
  it('members can read their own org', async () => {
    await assertSucceeds(foreman().doc(paths.org(ORG)).get());
    await assertSucceeds(foreman().doc(`${paths.users(ORG)}/sm1`).get());
  });

  it('people from another org cannot read anything', async () => {
    await assertFails(outsider().doc(paths.org(ORG)).get());
    await assertFails(outsider().doc(`${paths.users(ORG)}/f1`).get());
    await assertFails(outsider().doc(`${paths.taskTemplates(ORG)}/daily-site-report`).get());
  });

  it('demo visitors only see their own sandbox', async () => {
    await assertSucceeds(demoVisitor().doc(paths.org(SANDBOX)).get());
    await assertFails(demoVisitor().doc(paths.org(ORG)).get());
    await assertFails(demoVisitor().doc(`${paths.users(ORG)}/f1`).get());
  });

  it('signed-out visitors cannot read anything', async () => {
    await assertFails(env.unauthenticatedContext().firestore().doc(paths.org(ORG)).get());
  });
});

describe('tasks', () => {
  it('foremen read their own tasks; managers read all', async () => {
    await assertSucceeds(foreman().doc(`${paths.tasks(ORG)}/t1`).get());
    await assertFails(foreman().doc(`${paths.tasks(ORG)}/tOther`).get());
    await assertSucceeds(siteManager().doc(`${paths.tasks(ORG)}/tOther`).get());
  });
});

describe('repeating jobs (schedules)', () => {
  it('whoever assigned it, whoever does it and admins can read it; nobody writes it', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`${paths.schedules(ORG)}/s1`).set({ assignedById: 'sm1', assigneeId: 'f1', formId: 'daily-site-report' });
    });
    const doc = (db: firebase.firestore.Firestore) => db.doc(`${paths.schedules(ORG)}/s1`);
    await assertSucceeds(doc(siteManager()).get());
    await assertSucceeds(doc(foreman()).get());
    await assertSucceeds(doc(admin()).get());
    await assertFails(doc(otherForeman()).get());
    await assertFails(doc(outsider()).get());
    await assertFails(doc(siteManager()).update({ to: '2030-01-01' }));
  });
});

describe('former members (deleted accounts)', () => {
  it('anyone in the company reads the name their reports keep; nobody outside, and nobody writes it', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`${paths.formerMembers(ORG)}/gone`).set({ name: 'Gone Person', role: 'foreman', leftAt: Timestamp.now() });
    });
    const doc = (db: firebase.firestore.Firestore) => db.doc(`${paths.formerMembers(ORG)}/gone`);
    await assertSucceeds(doc(foreman()).get());
    await assertFails(doc(outsider()).get());
    await assertFails(doc(admin()).update({ name: 'Someone else' }));
    await assertFails(foreman().doc(`${paths.formerMembers(ORG)}/f1`).set({ name: 'Me', role: 'foreman', leftAt: Timestamp.now() }));
  });
});

describe('submissions', () => {
  const ref = (db: firebase.firestore.Firestore, id = 't1') => db.doc(`${paths.submissions(ORG)}/${id}`);

  it('a foreman can submit their own open task', async () => {
    await assertSucceeds(ref(foreman()).set(submission()));
  });

  it("cannot submit someone else's task", async () => {
    await assertFails(ref(foreman(), 'tOther').set(submission({ taskId: 'tOther' })));
    await assertFails(ref(otherForeman()).set(submission({ authorId: 'f2' })));
  });

  it('cannot pretend to be another author', async () => {
    await assertFails(ref(foreman()).set(submission({ authorId: 'f2' })));
  });

  it('forms that block early completion: not before the task opens', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`${paths.tasks(ORG)}/tLater`).set(taskDoc({ opensAt: Timestamp.fromMillis(Date.now() + 86_400_000) }));
      await ctx.firestore().doc(`${paths.tasks(ORG)}/tOpened`).set(taskDoc({ opensAt: Timestamp.fromMillis(Date.now() - 1000) }));
    });
    await assertFails(ref(foreman(), 'tLater').set(submission({ taskId: 'tLater' })));
    await assertSucceeds(ref(foreman(), 'tOpened').set(submission({ taskId: 'tOpened' })));
  });

  it('the doc id must be the task id', async () => {
    await assertFails(foreman().doc(`${paths.submissions(ORG)}/random-id`).set(submission()));
  });

  it('cannot backdate when it synced', async () => {
    await assertFails(ref(foreman()).set(submission({ syncedAt: Timestamp.fromMillis(0) })));
  });

  it('cannot add extra fields', async () => {
    await assertFails(ref(foreman()).set(submission({ xpAwarded: 500 })));
  });

  it('cannot resubmit a task that is already submitted', async () => {
    await assertFails(ref(foreman(), 'tDone').set(submission({ taskId: 'tDone' })));
  });

  it('cannot edit or delete after submitting', async () => {
    await assertSucceeds(ref(foreman()).set(submission()));
    await assertFails(ref(foreman()).update({ answers: {} }));
    await assertFails(ref(foreman()).delete());
  });

  it('the author and managers can read it; other foremen cannot', async () => {
    await assertSucceeds(ref(foreman(), 'tDone').get());
    await assertSucceeds(ref(siteManager(), 'tDone').get());
    await assertFails(ref(otherForeman(), 'tDone').get());
  });
});

describe('reviews', () => {
  const ref = (db: firebase.firestore.Firestore, id = 'r1') => db.doc(`${paths.reviews(ORG)}/${id}`);

  it('the assigned reviewer can review', async () => {
    await assertSucceeds(ref(siteManager()).set(review()));
  });

  it('nobody else can use that review task', async () => {
    await assertFails(ref(admin()).set(review({ reviewerId: 'a1' })));
    await assertFails(ref(foreman()).set(review({ reviewerId: 'f1' })));
  });

  it('stars must be 1 to 3', async () => {
    await assertFails(ref(siteManager()).set(review({ stars: 4 })));
    await assertFails(ref(siteManager()).set(review({ stars: 0 })));
  });

  it('cannot misattribute the author or pre-set an audit', async () => {
    await assertFails(ref(siteManager()).set(review({ authorId: 'f2' })));
    await assertFails(ref(siteManager()).set(review({ auditedBy: 'sm1' })));
  });

  it('cannot change stars after submitting', async () => {
    await assertSucceeds(ref(siteManager()).set(review({ stars: 1 })));
    await assertFails(ref(siteManager()).update({ stars: 3 }));
  });
});

describe('setup collections', () => {
  it('only admins can edit templates', async () => {
    const tpl = paths.taskTemplates(ORG);
    await assertSucceeds(admin().doc(`${tpl}/daily-site-report`).update({ name: 'Daily report' }));
    await assertFails(siteManager().doc(`${tpl}/daily-site-report`).update({ name: 'Mine now' }));
    await assertFails(foreman().doc(`${tpl}/new`).set({ name: 'Free XP' }));
  });

  it('a lesson’s right answers: its maker and admins can read them, the people taking it can’t, nobody writes them', async () => {
    const tpl = paths.taskTemplates(ORG);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`${tpl}/lesson-1`).set({ name: 'Working at height', category: 'lesson', createdById: 'cm1' });
      await ctx.firestore().doc(`${tpl}/lesson-1/private/answerKey`).set({ correct: { q1: 0 } });
    });
    const cm = () => as('cm1', { orgId: ORG, role: 'constructionManager' });
    await assertSucceeds(cm().doc(`${tpl}/lesson-1/private/answerKey`).get());
    await assertSucceeds(admin().doc(`${tpl}/lesson-1/private/answerKey`).get());
    await assertFails(foreman().doc(`${tpl}/lesson-1/private/answerKey`).get());
    await assertFails(siteManager().doc(`${tpl}/lesson-1/private/answerKey`).get());
    await assertFails(outsider().doc(`${tpl}/lesson-1/private/answerKey`).get());
    await assertFails(admin().doc(`${tpl}/lesson-1/private/answerKey`).set({ correct: { q1: 1 } }));
    await assertFails(cm().doc(`${tpl}/lesson-1/private/answerKey`).set({ correct: { q1: 1 } }));
  });

  it('quiz answer keys are hidden from everyone, admins included', async () => {
    await assertFails(admin().doc(`${paths.trainingModules(ORG)}/m1/private/answerKey`).get());
    await assertFails(foreman().doc(`${paths.trainingModules(ORG)}/m1/private/answerKey`).get());
  });

  it('admins can read their own company’s invites; nobody can write them', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('invites/mine@demo.test').set({ orgId: ORG, role: 'foreman' });
      await ctx.firestore().doc('invites/theirs@demo.test').set({ orgId: OTHER_ORG, role: 'foreman' });
    });
    await assertSucceeds(admin().doc('invites/mine@demo.test').get());
    await assertFails(admin().doc('invites/theirs@demo.test').get());
    await assertFails(siteManager().doc('invites/mine@demo.test').get());
    await assertFails(admin().doc('invites/new@demo.test').set({ orgId: ORG, role: 'admin' }));
    // The invitee can't peek either; claiming happens in a Cloud Function.
    await assertFails(env.authenticatedContext('newbie', { email: 'mine@demo.test' }).firestore().doc('invites/mine@demo.test').get());
  });

  it('open leagues: readable in companies that play in them, never by others or demo visitors; nobody writes', async () => {
    const row = 'openLeagues/2026-W45/members/abc123';
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(row).set({ firstName: 'Grace', avatar: 'brix', costume: null, tier: 'bronze', group: 'bronze-1', points: 90, rank: 1 });
    });
    await assertFails(foreman().doc(row).get()); // Not switched on yet.
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(paths.org(ORG)).update({ openLeague: true }));
    await assertSucceeds(foreman().doc(row).get());
    await assertSucceeds(foreman().collection('openLeagues/2026-W45/members').where('group', '==', 'bronze-1').get());
    await assertFails(outsider().doc(row).get());
    await assertFails(demoVisitor().doc(row).get());
    await assertFails(env.unauthenticatedContext().firestore().doc(row).get());
    await assertFails(admin().doc(row).update({ points: 999 }));
    await assertFails(foreman().doc('openLeagues/2026-W45/members/new').set({ firstName: 'Me', points: 999 }));
    await assertFails(admin().doc('system/openLeague').get());
  });

  it('Procore connection: the admin (and project and construction managers) see it; only the admin can match projects; the send log is read-only', async () => {
    const conn = `${paths.connections(ORG)}/procore`;
    const job = `${paths.outbox(ORG)}/r1_procore`;
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(conn).set({ companyId: 111, companyName: 'Demo', linkedById: 'a1', projects: {} });
      await ctx.firestore().doc(job).set({ target: 'procore', status: 'failed', lastError: 'x' });
    });
    await assertSucceeds(admin().doc(conn).get());
    await assertSucceeds(admin().doc(conn).update({ projects: { riverside: 900 } }));
    await assertFails(admin().doc(conn).update({ companyId: 222 }));
    await assertFails(admin().doc(`${paths.connections(ORG)}/smartsheet`).set({ projects: {} }));
    await assertFails(siteManager().doc(conn).get());
    // Project and construction managers can see it (to bring a budget in from Procore), not change it.
    const projectManager = () => as('pm1', { orgId: ORG, role: 'projectManager' });
    await assertSucceeds(projectManager().doc(conn).get());
    await assertSucceeds(as('cm1', { orgId: ORG, role: 'constructionManager' }).doc(conn).get());
    await assertFails(projectManager().doc(conn).update({ projects: { riverside: 1 } }));
    await assertFails(projectManager().doc(`${paths.connections(ORG)}/procoreChoices`).get());
    await assertFails(foreman().doc(conn).update({ projects: { riverside: 1 } }));
    await assertFails(outsider().doc(conn).get());
    await assertSucceeds(admin().doc(job).get());
    await assertFails(admin().doc(job).update({ status: 'sent' }));
    await assertFails(foreman().doc(job).get());
    await assertFails(admin().doc(`${paths.org(ORG)}/private/procoreLink`).get());
  });

  it('support tickets: anyone signs in and sends their own, reads only theirs, can only mark replies seen; staff read them all', async () => {
    const { serverTimestamp: now } = firebase.firestore.FieldValue;
    const ticket = (over: Record<string, unknown> = {}) => ({
      uid: 'f1', orgId: ORG, role: 'foreman', name: 'Grace', email: '',
      message: 'The report won’t send', severity: 'blocking', screenshotPath: null,
      context: { appVersion: 'abc · 2026-11-05', platform: 'ios', userAgent: 'x', screen: 'Today', viewport: '390x844', online: true, language: 'en', timezone: 'Africa/Kampala', recentErrors: [] },
      status: 'new', createdAt: now(), ...over,
    });
    const tickets = (db: ReturnType<typeof foreman>) => db.collection('supportTickets');
    // Replies are emailed to the ticket's address: only the sender's own confirmed email, or none.
    const confirmed = () => as('f1', { orgId: ORG, role: 'foreman', email: 'grace@demo.test', email_verified: true });
    await assertSucceeds(tickets(confirmed()).doc('t0').set(ticket({ email: 'grace@demo.test' })));
    await assertFails(tickets(confirmed()).doc('t0b').set(ticket({ email: 'victim@elsewhere.test' })));
    await assertFails(tickets(as('f1', { orgId: ORG, role: 'foreman', email: 'grace@demo.test', email_verified: false })).doc('t0c').set(ticket({ email: 'grace@demo.test' })));
    await assertFails(tickets(foreman()).doc('t0d').set(ticket({ email: 'grace@demo.test' })));
    await assertSucceeds(tickets(foreman()).doc('t1').set(ticket()));
    await assertSucceeds(tickets(foreman()).doc('t2').set(ticket({ screenshotPath: 'support/f1/t2.jpg' })));
    await assertSucceeds(tickets(foreman()).doc('t1').get());
    await assertFails(tickets(otherForeman()).doc('t1').get());
    await assertFails(tickets(foreman()).doc('t1').update({ status: 'fixed' }));
    await assertFails(tickets(foreman()).doc('t1').update({ replies: [] }));
    await assertFails(tickets(foreman()).doc('t1').delete());
    // The sender marks a reply as seen, and nothing more; nobody else can.
    await assertSucceeds(tickets(foreman()).doc('t1').update({ unread: false }));
    await assertFails(tickets(foreman()).doc('t1').update({ unread: true }));
    await assertFails(tickets(foreman()).doc('t1').update({ unread: false, status: 'fixed' }));
    await assertFails(tickets(otherForeman()).doc('t1').update({ unread: false }));
    // The company's name can come with it, up to 80 characters.
    await assertSucceeds(tickets(foreman()).doc('t5').set(ticket({ orgName: 'Acme Builders' })));
    await assertFails(tickets(foreman()).doc('t3').set(ticket({ orgName: 'x'.repeat(81) })));
    await assertFails(tickets(foreman()).doc('t3').set(ticket({ replies: [{ text: 'Fixed!', by: 'f1' }] })));
    await assertFails(tickets(foreman()).doc('t3').set(ticket({ linkedTo: 't1' })));
    // Staff read every ticket, and change none directly (that's the staffTicket function).
    const staffDb = () => env.authenticatedContext('staff-1', { staff: true }).firestore();
    await assertSucceeds(staffDb().collection('supportTickets').orderBy('createdAt', 'desc').get());
    await assertSucceeds(staffDb().doc('supportTickets/t1').get());
    await assertFails(staffDb().doc('supportTickets/t1').update({ status: 'fixed' }));
    await assertFails(admin().collection('supportTickets').get());
    // As someone else, another company or role, already "fixed", someone else's screenshot, extra fields, too long.
    await assertFails(tickets(foreman()).doc('t3').set(ticket({ uid: 'f2' })));
    await assertFails(tickets(foreman()).doc('t3').set(ticket({ orgId: OTHER_ORG })));
    await assertFails(tickets(foreman()).doc('t3').set(ticket({ role: 'admin' })));
    await assertFails(tickets(foreman()).doc('t3').set(ticket({ status: 'fixed' })));
    await assertFails(tickets(foreman()).doc('t3').set(ticket({ screenshotPath: 'support/f2/t3.jpg' })));
    await assertFails(tickets(foreman()).doc('t3').set(ticket({ priority: 'urgent' })));
    await assertFails(tickets(foreman()).doc('t3').set(ticket({ message: 'x'.repeat(2001) })));
    await assertFails(env.unauthenticatedContext().firestore().collection('supportTickets').doc('t4').set(ticket({ uid: 'anon' })));
  });

  it('devices: each install checks in as its signed-in person, at most once every 20 hours; only staff read them', async () => {
    const { serverTimestamp: now } = firebase.firestore.FieldValue;
    const device = (over: Record<string, unknown> = {}) => ({
      appVersion: 'abc · 2026-11-06', platform: 'android', runtime: 'installed', timezone: 'Africa/Kampala', language: 'en-UG', country: 'UG',
      uid: 'f1', orgId: ORG, role: 'foreman', demo: false, lastSeen: now(), ...over,
    });
    const id = 'install-abcdefgh1234';
    const devices = (db: ReturnType<typeof foreman>) => db.collection('devices');
    await assertSucceeds(devices(foreman()).doc(id).set(device()));
    // Again within 20 hours: no. Someone else signing in on the same device: yes.
    await assertFails(devices(foreman()).doc(id).set(device()));
    await assertSucceeds(devices(otherForeman()).doc(id).set(device({ uid: 'f2' })));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`devices/${id}`).set({ ...device(), lastSeen: firebase.firestore.Timestamp.fromMillis(Date.now() - 21 * 3_600_000) });
    });
    await assertSucceeds(devices(foreman()).doc(id).set(device()));
    // As someone else, another company or role, not really demo, a made-up time, extra fields, a bad id or values.
    const fresh = 'install-zzzzzzzz9999';
    await assertFails(devices(foreman()).doc(fresh).set(device({ uid: 'f2' })));
    await assertFails(devices(foreman()).doc(fresh).set(device({ orgId: OTHER_ORG })));
    await assertFails(devices(foreman()).doc(fresh).set(device({ role: 'admin' })));
    await assertFails(devices(foreman()).doc(fresh).set(device({ demo: true })));
    await assertFails(devices(foreman()).doc(fresh).set(device({ lastSeen: firebase.firestore.Timestamp.fromMillis(Date.now()) })));
    await assertFails(devices(foreman()).doc(fresh).set(device({ ip: '1.2.3.4' })));
    await assertFails(devices(foreman()).doc('short').set(device()));
    await assertFails(devices(foreman()).doc(fresh).set(device({ runtime: 'netscape' })));
    await assertFails(devices(foreman()).doc(fresh).set(device({ country: 'Uganda' })));
    await assertFails(env.unauthenticatedContext().firestore().doc(`devices/${fresh}`).set(device({ uid: 'anon' })));
    // Someone with no company yet checks in with no company.
    await assertSucceeds(env.authenticatedContext('newbie', {}).firestore().doc('devices/install-newbie000000').set(device({ uid: 'newbie', orgId: null, role: null })));
    // Reading: staff only.
    await assertFails(devices(foreman()).doc(id).get());
    await assertFails(admin().collection('devices').get());
    await assertSucceeds(env.authenticatedContext('staff-1', { staff: true }).firestore().collection('devices').orderBy('lastSeen', 'desc').limit(10).get());
  });

  it('the "Get set up" checklist: admins tick their forms or hide it; nobody else, nothing else', async () => {
    const admin = () => as('a1', { orgId: ORG, role: 'admin' });
    await assertSucceeds(admin().doc(paths.org(ORG)).update({ setup: { forms: true } }));
    await assertSucceeds(admin().doc(paths.org(ORG)).update({ setup: { forms: true, hidden: true } }));
    await assertFails(admin().doc(paths.org(ORG)).update({ setup: { forms: 'yes' } }));
    await assertFails(admin().doc(paths.org(ORG)).update({ setup: { forms: true, paid: true } }));
    await assertFails(admin().doc(paths.org(ORG)).update({ setup: true }));
    await assertFails(admin().doc(paths.org(ORG)).update({ setup: { hidden: true }, dailyXpCap: 99999 }));
    await assertFails(foreman().doc(paths.org(ORG)).update({ setup: { hidden: true } }));
  });

  it('the admin tick: a construction manager who is also company admin gets admin rights; nobody gives it to themselves', async () => {
    const cmAdmin = () => as('cm1', { orgId: ORG, role: 'constructionManager', admin: true });
    const cm = () => as('cm2', { orgId: ORG, role: 'constructionManager' });
    await assertSucceeds(cmAdmin().doc(paths.org(ORG)).update({ openLeague: true }));
    await assertFails(cm().doc(paths.org(ORG)).update({ openLeague: false }));
    // The tick only counts as true, and only from the token, never another company's.
    await assertFails(as('cm3', { orgId: ORG, role: 'constructionManager', admin: 'true' }).doc(paths.org(ORG)).update({ openLeague: false }));
    await assertFails(as('cm4', { orgId: OTHER_ORG, role: 'constructionManager', admin: true }).doc(paths.org(ORG)).update({ openLeague: false }));
    // People can't tick it on their own user doc.
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(`${paths.users(ORG)}/cm2`).set(userDoc('Chris', 'constructionManager')));
    await assertFails(cm().doc(`${paths.users(ORG)}/cm2`).update({ admin: true }));
    await assertFails(cm().doc(`${paths.users(ORG)}/cm2`).update({ role: 'admin' }));
  });

  it('earned value plans: budgets are read only by admins, construction managers and that project’s project managers; nobody writes them directly', async () => {
    const plan = { currency: 'UGX', packages: [], updatedAt: firebase.firestore.Timestamp.now(), updatedById: 'a1' };
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`${paths.evPlans(ORG)}/riverside`).set(plan);
      await ctx.firestore().doc(`${paths.users(ORG)}/pm1`).set(userDoc('Pat', 'projectManager'));
      await ctx.firestore().doc(`${paths.users(ORG)}/pm2`).set({ ...userDoc('Paula', 'projectManager'), projectIds: ['harbour'] });
    });
    const doc = (db: ReturnType<typeof foreman>) => db.doc(`${paths.evPlans(ORG)}/riverside`);
    await assertSucceeds(doc(admin()).get());
    await assertSucceeds(doc(as('cm1', { orgId: ORG, role: 'constructionManager' })).get());
    await assertSucceeds(doc(as('pm1', { orgId: ORG, role: 'projectManager' })).get());
    await assertSucceeds(doc(as('f9', { orgId: ORG, role: 'foreman', admin: true })).get()); // The admin tick.
    await assertFails(doc(as('pm2', { orgId: ORG, role: 'projectManager' })).get()); // Not on this project.
    await assertFails(doc(siteManager()).get());
    await assertFails(doc(foreman()).get());
    await assertFails(doc(outsider()).get());
    await assertFails(doc(admin()).set(plan));
    await assertFails(doc(as('pm1', { orgId: ORG, role: 'projectManager' })).update({ currency: 'USD' }));
    // Each report's snapshot (money too): the same people read it; nobody writes it.
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(`${paths.evSnapshots(ORG, 'riverside')}/2026-11-06`).set({ ev: 1900, pv: 2500 }));
    const snap = (db: ReturnType<typeof foreman>) => db.doc(`${paths.evSnapshots(ORG, 'riverside')}/2026-11-06`);
    await assertSucceeds(snap(as('pm1', { orgId: ORG, role: 'projectManager' })).get());
    await assertSucceeds(snap(as('cm1', { orgId: ORG, role: 'constructionManager' })).get());
    await assertFails(snap(as('pm2', { orgId: ORG, role: 'projectManager' })).get());
    await assertFails(snap(siteManager()).get());
    await assertFails(snap(as('pm1', { orgId: ORG, role: 'projectManager' })).set({ ev: 9999 }));
  });

  it('back of house: only staff read ops data, nobody writes it, and staff get nothing else from it', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('ops/metrics/days/2026-11-05').set({ activePeople: 3 });
    });
    const staff = () => as('s1', { staff: true });
    await assertSucceeds(staff().doc('ops/metrics/days/2026-11-05').get());
    await assertFails(admin().doc('ops/metrics/days/2026-11-05').get());
    await assertFails(as('s2', { staff: 'true' }).doc('ops/metrics/days/2026-11-05').get());
    await assertFails(env.unauthenticatedContext().firestore().doc('ops/metrics/days/2026-11-05').get());
    await assertFails(staff().doc('ops/metrics/days/2026-11-06').set({ activePeople: 1 }));
    // The claim alone opens no company.
    await assertFails(staff().doc(`orgs/${ORG}`).get());
    await assertFails(staff().collection(paths.users(ORG)).get());
  });

  it('dashboard: admins and the company’s paired TVs read the summary; nobody writes it', async () => {
    const live = `${paths.dashboard(ORG)}/live`;
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(live).set({ week: '2026-W45', projects: [] });
      await ctx.firestore().doc(`${paths.dashboard(ORG)}/state`).set({ nextAt: 0 });
    });
    const tv = () => as('tv1', { displayOrgId: ORG });
    await assertSucceeds(admin().doc(live).get());
    // A TV needs its record: without it (unpaired), its old sign-in reads nothing.
    await assertFails(tv().doc(live).get());
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(`${paths.displays(ORG)}/tv1`).set({ name: 'Reception', view: 'grid', seconds: 15, from: '06:00', to: '18:00', lastSeenAt: null }));
    await assertSucceeds(tv().doc(live).get());
    // A TV is not a member: nothing else in the company, and not another company's dashboard.
    await assertFails(tv().doc(paths.org(ORG)).get());
    await assertFails(tv().doc(`${paths.users(ORG)}/f1`).get());
    await assertFails(as('tv2', { displayOrgId: OTHER_ORG }).doc(live).get());
    await assertFails(foreman().doc(live).get());
    await assertFails(outsider().doc(live).get());
    await assertFails(admin().doc(`${paths.dashboard(ORG)}/state`).get());
    await assertFails(admin().doc(live).set({ week: 'x' }));
    await assertFails(tv().doc(live).update({ week: 'x' }));
    // Earned value as % of budget: the same readers, and only functions write it.
    const ev = `${paths.dashboard(ORG)}/earnedValue`;
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(ev).set({ projects: {} }));
    await assertSucceeds(admin().doc(ev).get());
    await assertSucceeds(tv().doc(ev).get());
    await assertFails(as('tv2', { displayOrgId: OTHER_ORG }).doc(ev).get());
    await assertFails(as('pm1', { orgId: ORG, role: 'projectManager' }).doc(ev).get());
    await assertFails(foreman().doc(ev).get());
    await assertFails(admin().doc(ev).set({ projects: {} }));
  });

  it('TVs: admins change their settings; a TV reads only its own and says when it was on; codes are private', async () => {
    const reception = `${paths.displays(ORG)}/tv1`;
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(reception).set({ name: 'Reception', view: 'grid', seconds: 15, from: '06:00', to: '18:00', lastSeenAt: null });
      await ctx.firestore().doc(`${paths.displays(ORG)}/tv2`).set({ name: 'Office', view: 'all', seconds: 15, from: '06:00', to: '18:00', lastSeenAt: null });
      await ctx.firestore().doc(`${paths.tvPairings}/123456`).set({ uid: 'tv9', expiresAt: Timestamp.now(), pairedOrgId: null });
    });
    const tv = () => as('tv1', { displayOrgId: ORG });
    await assertSucceeds(admin().doc(reception).update({ name: 'Front desk', view: 'slides', seconds: 30, from: '07:00', to: '17:30' }));
    await assertFails(admin().doc(reception).update({ view: 'wall' }));
    await assertFails(admin().doc(reception).update({ seconds: 5 }));
    await assertFails(admin().doc(reception).update({ from: '7am' }));
    await assertFails(admin().doc(reception).update({ pairedById: 'a1' }));
    await assertFails(siteManager().doc(reception).get());
    await assertFails(siteManager().doc(reception).update({ name: 'Mine' }));
    await assertFails(admin().doc(`${paths.displays(ORG)}/tv3`).set({ name: 'Sneaky' }));
    await assertSucceeds(tv().doc(reception).get());
    await assertSucceeds(tv().doc(reception).update({ lastSeenAt: serverTimestamp() }));
    await assertFails(tv().doc(reception).update({ view: 'all' }));
    await assertFails(tv().doc(`${paths.displays(ORG)}/tv2`).get());
    await assertSucceeds(as('tv9', {}).doc(`${paths.tvPairings}/123456`).get());
    await assertFails(as('tv8', {}).doc(`${paths.tvPairings}/123456`).get());
    await assertFails(as('tv9', {}).doc(`${paths.tvPairings}/123456`).update({ pairedOrgId: ORG }));
  });

  it('dashboard charts: admins make and change the settings, never the counts; paired TVs read them', async () => {
    const charts = (db: ReturnType<typeof admin>) => db.collection(paths.dashCharts(ORG));
    const chart = (over: Record<string, unknown> = {}) => ({
      title: 'Near misses', formId: 'hs-check', fieldId: 'nearMisses', fieldLabel: 'Near misses', fieldType: 'number',
      kind: 'weekly', answer: null, sum: 'total', projectId: null, colour: 'coral', createdById: 'a1', createdAt: serverTimestamp(), ...over,
    });
    await assertSucceeds(charts(admin()).doc('c1').set(chart()));
    await assertSucceeds(charts(admin()).doc('c1').update({ title: 'Near misses reported', kind: 'line' }));
    await assertFails(charts(admin()).doc('c1').update({ stats: { weeks: {} } }));
    await assertFails(charts(admin()).doc('c2').set({ ...chart(), stats: { weeks: {} } }));
    await assertFails(charts(admin()).doc('c2').set(chart({ kind: 'split' }))); // A split needs a pick list.
    await assertFails(charts(admin()).doc('c2').set(chart({ colour: 'purple' })));
    await assertFails(charts(admin()).doc('c2').set(chart({ createdById: 'someone-else' })));
    await assertFails(charts(siteManager()).doc('c2').set(chart({ createdById: 'sm1' })));
    await assertFails(charts(siteManager()).doc('c1').get());
    await assertFails(as('tv1', { displayOrgId: ORG }).doc(`${paths.dashCharts(ORG)}/c1`).get());
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(`${paths.displays(ORG)}/tv1`).set({ name: 'Reception' }));
    await assertSucceeds(as('tv1', { displayOrgId: ORG }).doc(`${paths.dashCharts(ORG)}/c1`).get());
    await assertSucceeds(charts(admin()).doc('c1').delete());
  });

  it('admins can switch the open leagues on and off; nobody else can', async () => {
    await assertSucceeds(admin().doc(paths.org(ORG)).update({ openLeague: true }));
    await assertSucceeds(admin().doc(paths.org(ORG)).update({ openLeague: false }));
    await assertFails(admin().doc(paths.org(ORG)).update({ openLeague: 'yes' }));
    await assertFails(siteManager().doc(paths.org(ORG)).update({ openLeague: true }));
  });

  it('admins can set the XP shop prices, within limits; nobody else can', async () => {
    const org = (db: ReturnType<typeof admin>) => db.doc(paths.org(ORG));
    await assertSucceeds(org(admin()).update({ prices: { lessonRetry: 30, streakFreeze: 150 } }));
    await assertSucceeds(org(admin()).update({ prices: { lessonRetry: 0, streakFreeze: 5000 } }));
    await assertFails(org(admin()).update({ prices: { lessonRetry: 30, streakFreeze: 9999 } }));
    await assertFails(org(admin()).update({ prices: { lessonRetry: -1, streakFreeze: 100 } }));
    await assertFails(org(admin()).update({ prices: { lessonRetry: 2.5, streakFreeze: 100 } }));
    await assertFails(org(admin()).update({ prices: { lessonRetry: 30 } }));
    await assertFails(org(admin()).update({ prices: { lessonRetry: 30, streakFreeze: 100, xpPerDay: 1 } }));
    await assertFails(org(siteManager()).update({ prices: { lessonRetry: 0, streakFreeze: 0 } }));
    await assertFails(org(foreman()).update({ prices: { lessonRetry: 0, streakFreeze: 0 } }));
  });

  it('nobody can rename the company once it’s made (a support ticket asks for it), nor change its XP cap', async () => {
    await assertFails(admin().doc(paths.org(ORG)).update({ name: 'New name' }));
    await assertFails(admin().doc(paths.org(ORG)).update({ dailyXpCap: 99999 }));
    await assertFails(siteManager().doc(paths.org(ORG)).update({ name: 'Mine' }));
  });

  it('admins can add projects and zones; zones must belong to a real project', async () => {
    const project = { name: 'Harbour Tower', timezone: 'Africa/Kampala', address: '', baselineId: null, createdAt: Timestamp.now() };
    await assertSucceeds(admin().doc(`${paths.projects(ORG)}/harbour`).set(project));
    await assertSucceeds(admin().doc(`${paths.zones(ORG)}/z1`).set({ name: 'Level 1', projectId: 'harbour', geofence: null, createdAt: Timestamp.now() }));
    await assertFails(admin().doc(`${paths.zones(ORG)}/z2`).set({ name: 'Ghost', projectId: 'nope', geofence: null, createdAt: Timestamp.now() }));
    await assertFails(siteManager().doc(`${paths.projects(ORG)}/p2`).set(project));
  });

  it('unknown collections are denied', async () => {
    await assertFails(admin().doc(`orgs/${ORG}/whatever/x`).set({ a: 1 }));
    await assertFails(admin().doc('somethingElse/x').get());
  });
});
