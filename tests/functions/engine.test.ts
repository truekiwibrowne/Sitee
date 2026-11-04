// The task engine and company functions against the emulators: the same code the triggers
// and callables run. Run with `npm run test:emulators` (CI does), which starts the emulators.

import { beforeAll, describe, expect, it } from 'vitest';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { CallableRequest } from 'firebase-functions/v2/https';
import {
  buildDemoOrg,
  DEFAULT_FORM_IDS,
  DEMO_PEOPLE,
  DEMO_TIMEZONE,
  isoWeekId,
  localDateIn,
  paths,
  zonedTimeToUtc,
  STARTER_FORMS,
  addDays,
  recurringTaskId,
  monthEndOf,
  scheduleTaskId,
  userSchema,
  type DemoPerson,
} from '@site-streak/shared';
import { handleReview, handleSubmission } from '../../functions/src/work.js';
import { runHourlyTick } from '../../functions/src/daily.js';
import { openFinalBoxFor, openLunchboxFor, openStreakBoxFor } from '../../functions/src/lunchbox.js';
import { closeWeek } from '../../functions/src/league.js';
import { cleanupExpiredDemos } from '../../functions/src/demo.js';
import { assignBulk, assignTask, cancelSchedule } from '../../functions/src/assign.js';
import { deleteForm, deleteProject, updateProject } from '../../functions/src/projects.js';
import { claimInvite, createCompany, inviteMember, removeMember, updateMember } from '../../functions/src/admin.js';

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run these inside the emulators: npm run test:emulators');
  process.env.GCLOUD_PROJECT ??= 'demo-site-streak'; // Stops the Admin SDK probing for cloud credentials.
  initializeApp({ projectId: 'demo-site-streak', storageBucket: 'demo-site-streak.appspot.com' });
});

const db = () => getFirestore();
const today = () => localDateIn(DEMO_TIMEZONE);
const DEMO_PEOPLE_BY_ROLE = Object.fromEntries(DEMO_PEOPLE.map((p) => [p.role, p])) as Record<DemoPerson['role'], DemoPerson>;
let orgCount = 0;

/** A fresh copy of the demo company. Real (not demo) unless `sandbox` is set. */
async function seedOrg(opts: { sandbox?: boolean; dailyXpCap?: number } = {}) {
  orgCount++;
  const orgId = opts.sandbox ? `demo-visitor${orgCount}` : `test-org-${orgCount}-${Date.now()}`;
  const uidFor = (p: DemoPerson) =>
    opts.sandbox ? (p.role === 'foreman' ? `visitor${orgCount}` : `${orgId}-${p.key}`) : `${p.key}-${orgCount}`;
  const docs = buildDemoOrg({
    orgId,
    now: Timestamp.now(),
    uidFor,
    toTimestamp: (ms) => Timestamp.fromMillis(ms),
    ...(opts.sandbox ? { expiresAt: Timestamp.fromMillis(Date.now() + 3_600_000) } : {}),
  });
  const batch = db().batch();
  for (const d of docs) batch.set(db().doc(d.path), d.data);
  await batch.commit();
  if (opts.dailyXpCap) await db().doc(paths.org(orgId)).update({ dailyXpCap: opts.dailyXpCap });
  const uid = (role: DemoPerson['role']) => uidFor(DEMO_PEOPLE_BY_ROLE[role]);
  return { orgId, uid };
}

/** Writes a submission as the phone would. By default: opened 07:55, sent 08:00 site time. */
async function submit(
  orgId: string,
  taskId: string,
  authorId: string,
  templateId: string | null,
  timing: { started?: string; sent?: string } = {},
) {
  const at = (time: string) => Timestamp.fromMillis(zonedTimeToUtc(today(), time, DEMO_TIMEZONE));
  await db().doc(`${paths.submissions(orgId)}/${taskId}`).set({
    taskId,
    templateId,
    authorId,
    zoneId: 'zone-a',
    answers: {},
    photos: [],
    gps: null,
    startedAt: at(timing.started ?? '07:55'),
    capturedAt: at(timing.sent ?? '08:00'),
    syncedAt: Timestamp.now(),
  });
  await handleSubmission(orgId, taskId);
}

const get = async (path: string) => (await db().doc(path).get()).data() ?? {};

describe('onSubmission', () => {
  it('marks the task submitted and routes a review to the zone’s site manager', async () => {
    const { orgId, uid } = await seedOrg();
    const reportId = `${today()}-report`;
    await submit(orgId, reportId, uid('foreman'), 'daily-site-report');

    expect((await get(`${paths.tasks(orgId)}/${reportId}`)).status).toBe('submitted');
    // Other tasks are still due today, so the day isn't kept yet.
    expect((await get(`${paths.users(orgId)}/${uid('foreman')}`)).streak).toBe(12);

    const reviewTask = await get(`${paths.tasks(orgId)}/review_${reportId}`);
    expect(reviewTask).toMatchObject({ kind: 'review', assigneeId: uid('siteManager'), zoneId: 'zone-a', status: 'open', submissionId: reportId, date: today() });
    expect((await get(`${paths.tasks(orgId)}/${reportId}`)).doneOn).toBe(today());

    // A retried trigger changes nothing.
    await handleSubmission(orgId, reportId);
    expect((await get(`${paths.tasks(orgId)}/review_${reportId}`)).status).toBe('open');
  });

  it('the day’s last task keeps the streak straight away, once', async () => {
    const { orgId, uid } = await seedOrg();
    const foreman = uid('foreman');
    await submit(orgId, `${today()}-rebar`, foreman, 'rebar-hold-point');
    await submit(orgId, `${today()}-report`, foreman, 'daily-site-report');
    expect((await get(`${paths.users(orgId)}/${foreman}`)).streak).toBe(12);
    await submit(orgId, `${today()}-pour`, foreman, null);
    const user = await get(`${paths.users(orgId)}/${foreman}`);
    expect(user).toMatchObject({ streak: 13, bestStreak: 16, streakDays: { [today()]: 'kept' } });

    await handleSubmission(orgId, `${today()}-pour`);
    expect((await get(`${paths.users(orgId)}/${foreman}`)).streak).toBe(13);
  });

  it('unlocks a task once the one it was waiting on is done', async () => {
    const { orgId, uid } = await seedOrg();
    expect((await get(`${paths.tasks(orgId)}/${today()}-pour`)).status).toBe('locked');
    await submit(orgId, `${today()}-rebar`, uid('foreman'), 'rebar-hold-point');
    expect((await get(`${paths.tasks(orgId)}/${today()}-pour`)).status).toBe('open');
  });

  it('in demo sandboxes, the made-up site manager reviews straight away', async () => {
    const { orgId, uid } = await seedOrg({ sandbox: true });
    const reportId = `${today()}-report`;
    await submit(orgId, reportId, uid('foreman'), 'daily-site-report');
    const review = await get(`${paths.reviews(orgId)}/review_${reportId}`);
    expect(review.reviewerId).toBe(uid('siteManager'));
    expect([2, 3]).toContain(review.stars);
  });
});

describe('onReview: XP = base × stars × earliness × speed', () => {
  async function reviewedReport(stars: 1 | 2 | 3, timing: { started?: string; sent?: string } = {}, dailyXpCap?: number) {
    const org = await seedOrg({ dailyXpCap });
    const reportId = `${today()}-report`;
    await submit(org.orgId, reportId, org.uid('foreman'), 'daily-site-report', timing);
    const reviewId = `review_${reportId}`;
    await db().doc(`${paths.reviews(org.orgId)}/${reviewId}`).set({
      submissionId: reportId,
      taskId: reportId,
      reviewerId: org.uid('siteManager'),
      authorId: org.uid('foreman'),
      stars,
      checks: { photosMatchWork: 'yes' },
      comment: 'Good',
      crossSite: false,
      auditedBy: null,
      createdAt: Timestamp.now(),
    });
    await handleReview(org.orgId, reviewId);
    return { ...org, reportId, reviewId };
  }

  it('early and quick with 3 stars: 50 × 1.5 × 1.25 × 1.1 = 103; the reviewer gets 20; both tasks close', async () => {
    const { orgId, uid, reportId, reviewId } = await reviewedReport(3);
    expect((await get(`${paths.users(orgId)}/${uid('foreman')}`)).xpTotal).toBe(1240 + 103);
    expect((await get(`${paths.users(orgId)}/${uid('siteManager')}`)).xpTotal).toBe(2310 + 20);
    expect(await get(`${paths.xpEvents(orgId)}/${reviewId}_author`)).toMatchObject({
      amount: 103,
      base: 50,
      breakdown: { stars: 1.5, earliness: 1.25, speed: 1.1 },
      source: 'review',
    });
    expect((await get(`${paths.tasks(orgId)}/${reportId}`)).status).toBe('reviewed');
    expect((await get(`${paths.tasks(orgId)}/${reviewId}`)).status).toBe('reviewed');

    // League: weekly XP goes up and points and places are recomputed (413 ÷ par 300 = 138 beats Moses's 128).
    const row = await get(`${paths.leagueMembers(orgId, isoWeekId(today()))}/${uid('foreman')}`);
    expect(row).toMatchObject({ weeklyXp: 310 + 103, points: 138, rank: 1, group: 'silver-1' });

    // A retried trigger awards nothing more.
    await handleReview(orgId, reviewId);
    expect((await get(`${paths.users(orgId)}/${uid('foreman')}`)).xpTotal).toBe(1240 + 103);
  });

  it('late and slow halves it: 50 × 1 × 0.5 × 1 = 25', async () => {
    const { orgId, reviewId } = await reviewedReport(2, { started: '18:00', sent: '19:00' });
    expect(await get(`${paths.xpEvents(orgId)}/${reviewId}_author`)).toMatchObject({ amount: 25, breakdown: { earliness: 0.5, speed: 1 } });
  });

  it('one star still pays something: 50 × 0.5 × 1.25 × 1.1 = 34', async () => {
    const { orgId, uid } = await reviewedReport(1);
    expect((await get(`${paths.users(orgId)}/${uid('foreman')}`)).xpTotal).toBe(1240 + 34);
  });

  it('respects the daily XP cap', async () => {
    const { orgId, uid, reviewId } = await reviewedReport(3, {}, 60);
    expect((await get(`${paths.xpEvents(orgId)}/${reviewId}_author`)).amount).toBe(60);
    expect((await get(`${paths.users(orgId)}/${uid('foreman')}`)).xpTotal).toBe(1240 + 60);
  });
});

describe('hourly tick', () => {
  // Monday 2 Nov 2026, 19:00 in Kampala: after the 18:00 report deadline.
  const monday = '2026-11-02';
  const evening = new Date(zonedTimeToUtc(monday, '19:00', DEMO_TIMEZONE));

  const tuesdayNight = new Date(zonedTimeToUtc('2026-11-03', '00:30', DEMO_TIMEZONE));
  /** The demo already marks the last few days kept and gives Grace a freeze; these tests judge Monday themselves. */
  const seedForMonday = async () => {
    const org = await seedOrg();
    await db().doc(`${paths.users(org.orgId)}/${org.uid('foreman')}`).update({ streakDays: {}, streakFreezes: 0 });
    return org;
  };
  const reportOn = (orgId: string, zone: string, foreman: string) => `${paths.tasks(orgId)}/${recurringTaskId(monday, 'daily-site-report', '18:00', zone, foreman)}`;

  it('creates a report task per zone once; after midnight a missed day resets the streak', async () => {
    const { orgId, uid } = await seedForMonday();
    const foreman = uid('foreman');
    await runHourlyTick(evening);
    expect((await get(reportOn(orgId, 'zone-a', foreman))).status).toBe('open');
    expect((await get(`${paths.projects(orgId)}/riverside`)).tasksGeneratedFor).toBe(monday);
    // The foreman isn't in Block B, so no report there.
    expect((await db().doc(reportOn(orgId, 'zone-b', foreman)).get()).exists).toBe(false);
    // Monday isn't over yet.
    expect((await get(`${paths.users(orgId)}/${foreman}`)).streak).toBe(12);

    await runHourlyTick(tuesdayNight);
    expect((await get(reportOn(orgId, 'zone-a', foreman))).status).toBe('late');
    expect(await get(`${paths.users(orgId)}/${foreman}`)).toMatchObject({ streak: 0, streakCheckedOn: monday, streakDays: { [monday]: 'missed' } });

    // Running again creates nothing new and doesn't re-check.
    await db().doc(`${paths.users(orgId)}/${foreman}`).update({ streak: 5 });
    await runHourlyTick(tuesdayNight);
    expect((await get(`${paths.users(orgId)}/${foreman}`)).streak).toBe(5);
  });

  it('a foreman in two zones gets a report for each; one freeze covers the whole day', async () => {
    const { orgId, uid } = await seedForMonday();
    const foreman = uid('foreman');
    await db().doc(`${paths.users(orgId)}/${foreman}`).update({ zoneIds: ['zone-a', 'zone-b'], streakFreezes: 1 });
    await runHourlyTick(evening);
    await runHourlyTick(tuesdayNight);
    for (const zone of ['zone-a', 'zone-b']) expect((await get(reportOn(orgId, zone, foreman))).status).toBe('excused');
    expect(await get(`${paths.users(orgId)}/${foreman}`)).toMatchObject({ streak: 12, streakFreezes: 0, streakDays: { [monday]: 'frozen' } });
  });

  it('a day finished early is kept at midnight, and 7 days wins a gold lunchbox', async () => {
    const { orgId, uid } = await seedForMonday();
    const foreman = uid('foreman');
    await db().doc(`${paths.users(orgId)}/${foreman}`).update({ streak: 6, streakBoxes: [] });
    await runHourlyTick(evening);
    const mondays = await db().collection(paths.tasks(orgId)).where('assigneeId', '==', foreman).where('date', '==', monday).get();
    expect(mondays.size).toBeGreaterThan(0);
    for (const t of mondays.docs) await t.ref.update({ status: 'submitted', doneOn: '2026-11-01' });
    await runHourlyTick(tuesdayNight);
    expect(await get(`${paths.users(orgId)}/${foreman}`)).toMatchObject({ streak: 7, streakBoxes: [7], streakDays: { [monday]: 'kept' } });
  });

  it('people with nothing due keep their streak', async () => {
    const { orgId, uid } = await seedOrg();
    await runHourlyTick(evening);
    await runHourlyTick(tuesdayNight);
    // The construction manager's forms are monthly: nothing on Monday.
    expect(await get(`${paths.users(orgId)}/${uid('constructionManager')}`)).toMatchObject({ streak: 3, streakCheckedOn: monday });
  });

  it('works out par each day, and at the end of the week moves people up and down a tier', async () => {
    const { orgId, uid } = await seedOrg();
    const week = (id: string) => db().collection(paths.leagueMembers(orgId, id));
    for (const d of (await week('2026-W45').get()).docs) await d.ref.delete(); // The demo's own table.
    await runHourlyTick(evening);
    expect((await get(paths.org(orgId))).leagueWeek).toBe('2026-W45');
    const grace = await get(`${paths.leagueMembers(orgId, '2026-W45')}/${uid('foreman')}`);
    expect(grace).toMatchObject({ name: 'Grace Foreman', avatar: 'brix', costume: null, tier: 'silver', group: 'silver-1', rank: expect.any(Number) });
    expect(grace.par).toBeGreaterThan(0); // Monday's tasks.
    expect((await db().doc(`${paths.leagueMembers(orgId, '2026-W45')}/${uid('admin')}`).get()).exists).toBe(false);

    // How the week went: four in Silver 1, so one moves up and one down (Pat, also under 20).
    const finish = { foreman: 500, siteManager: 90, constructionManager: 50, projectManager: 10 } as const;
    for (const [role, weeklyXp] of Object.entries(finish)) {
      await week('2026-W45').doc(uid(role as DemoPerson['role'])).update({ weeklyXp, par: 100 });
    }
    const nextMonday = new Date(zonedTimeToUtc('2026-11-09', '00:30', DEMO_TIMEZONE));
    await runHourlyTick(nextMonday);
    expect(await get(`${paths.users(orgId)}/${uid('foreman')}`)).toMatchObject({
      league: 'gold',
      lastLeague: { weekId: '2026-W45', tier: 'silver', rank: 1, points: 500, move: 'up' },
    });
    expect(await get(`${paths.users(orgId)}/${uid('siteManager')}`)).toMatchObject({ league: 'silver', lastLeague: { rank: 2, move: 'stay' } });
    expect(await get(`${paths.users(orgId)}/${uid('projectManager')}`)).toMatchObject({ league: 'bronze', lastLeague: { rank: 4, move: 'down' } });
    // Next week's groups, by new tier.
    expect(await get(`${paths.leagueMembers(orgId, '2026-W46')}/${uid('foreman')}`)).toMatchObject({ tier: 'gold', group: 'gold-1', rank: 1 });
    expect(await get(`${paths.leagueMembers(orgId, '2026-W46')}/${uid('projectManager')}`)).toMatchObject({ tier: 'bronze', group: 'bronze-1' });
    expect((await get(paths.org(orgId))).leagueWeek).toBe('2026-W46');

    // Running again doesn't move anyone twice.
    await runHourlyTick(new Date(nextMonday.getTime() + 3_600_000));
    expect((await get(`${paths.users(orgId)}/${uid('foreman')}`)).league).toBe('gold');
  });

  it('the last week of the month is the Diamond final: the winner gets a trophy and a gold lunchbox, once', async () => {
    const { orgId, uid } = await seedOrg();
    const final = '2026-W48'; // 23–29 Nov.
    const finish = { foreman: 180, siteManager: 120, constructionManager: 90, projectManager: 10 } as const;
    for (const [role, weeklyXp] of Object.entries(finish)) {
      const id = uid(role as DemoPerson['role']);
      await db().doc(`${paths.leagueMembers(orgId, final)}/${id}`).set({ userId: id, tier: 'diamond', group: 'diamond-1', weeklyXp, par: 100, rank: 1 });
    }
    const people = async () => (await db().collection(paths.users(orgId)).get()).docs.map((d) => ({ ...userSchema.parse(d.data()), id: d.id }));
    await closeWeek(orgId, final, await people());
    // Four playing, so one winner. Nobody moves up from Diamond; the bottom one still goes down.
    expect(await get(`${paths.users(orgId)}/${uid('foreman')}`)).toMatchObject({
      league: 'diamond',
      trophies: [{ weekId: final, place: 1, points: 180 }],
      finalBoxes: [final],
    });
    expect(await get(`${paths.users(orgId)}/${uid('siteManager')}`)).toMatchObject({ trophies: [], finalBoxes: [] });
    expect((await get(`${paths.users(orgId)}/${uid('projectManager')}`)).league).toBe('gold');

    const box = await openFinalBoxFor(orgId, uid('foreman'), final);
    expect(box.tier).toBe('gold');
    expect((await get(`${paths.users(orgId)}/${uid('foreman')}`)).finalBoxes).toEqual([]);
    await expect(openFinalBoxFor(orgId, uid('foreman'), final)).rejects.toThrow(/no final lunchbox/);
    // Closing the same week again gives nothing more.
    await closeWeek(orgId, final, await people());
    expect(await get(`${paths.users(orgId)}/${uid('foreman')}`)).toMatchObject({ trophies: [{ weekId: final }], finalBoxes: [] });
  });

  it('deletes expired demo sandboxes', async () => {
    const { orgId } = await seedOrg({ sandbox: true });
    await db().doc(paths.org(orgId)).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
    await cleanupExpiredDemos();
    expect((await db().doc(paths.org(orgId)).get()).exists).toBe(false);
    expect((await db().collection(paths.users(orgId)).get()).size).toBe(0);
  });
});

describe('forms: schedules, projects and review routing', () => {
  const monday = '2026-11-02';
  const morning = new Date(zonedTimeToUtc(monday, '06:00', DEMO_TIMEZONE));

  async function addForm(orgId: string, id: string, form: Record<string, unknown>) {
    await db().doc(`${paths.taskTemplates(orgId)}/${id}`).set({ ...STARTER_FORMS[id], ...form, createdAt: Timestamp.now() });
  }

  it('a form with two due times makes two tasks; a project-level monthly audit goes to the project manager', async () => {
    const { orgId, uid } = await seedOrg();
    await addForm(orgId, 'toolbox-talk', { dueTimes: ['08:00', '13:00'] });
    // 2 Nov is not the 1st, so move the audit to the 2nd.
    await addForm(orgId, 'internal-audit', { monthDays: [2] });
    await runHourlyTick(morning);
    for (const time of ['08:00', '13:00']) {
      expect((await get(`${paths.tasks(orgId)}/${recurringTaskId(monday, 'toolbox-talk', time, 'zone-a', uid('foreman'))}`)).status).toBe('open');
    }
    const audit = await get(`${paths.tasks(orgId)}/${recurringTaskId(monday, 'internal-audit', '16:00', null, uid('projectManager'))}`);
    expect(audit).toMatchObject({ status: 'open', zoneId: null, assigneeId: uid('projectManager') });
  });

  it('forms only run on the projects they’re for', async () => {
    const { orgId, uid } = await seedOrg();
    await addForm(orgId, 'toolbox-talk', { projectIds: ['some-other-project'] });
    await runHourlyTick(morning);
    expect((await db().doc(`${paths.tasks(orgId)}/${recurringTaskId(monday, 'toolbox-talk', '08:00', 'zone-a', uid('foreman'))}`).get()).exists).toBe(false);
  });

  it('a form with no review pays XP straight away at two stars', async () => {
    const { orgId, uid } = await seedOrg();
    await addForm(orgId, 'toolbox-talk', {});
    const taskId = 'toolbox-today';
    await db().doc(`${paths.tasks(orgId)}/${taskId}`).set({
      ...(await get(`${paths.tasks(orgId)}/${today()}-report`)),
      templateId: 'toolbox-talk',
      title: 'Toolbox talk',
      xp: 20,
      dueAt: Timestamp.fromMillis(zonedTimeToUtc(today(), '07:58', DEMO_TIMEZONE)), // Due 2 min before it's sent: late.
    });
    await submit(orgId, taskId, uid('foreman'), 'toolbox-talk');
    expect((await get(`${paths.tasks(orgId)}/${taskId}`)).status).toBe('reviewed');
    expect((await db().doc(`${paths.tasks(orgId)}/review_${taskId}`).get()).exists).toBe(false);
    // 20 × 1 (two stars) × 0.5 (late) × 1.1 (quick) = 11
    expect(await get(`${paths.xpEvents(orgId)}/auto_${taskId}`)).toMatchObject({ amount: 11, breakdown: { stars: 1, earliness: 0.5, speed: 1.1 } });
  });

  it('a site manager’s report goes to the project manager to review', async () => {
    const { orgId, uid } = await seedOrg();
    await addForm(orgId, 'hs-site-inspection', {});
    const taskId = 'hs-today';
    await db().doc(`${paths.tasks(orgId)}/${taskId}`).set({
      ...(await get(`${paths.tasks(orgId)}/${today()}-report`)),
      assigneeId: uid('siteManager'),
      templateId: 'hs-site-inspection',
      title: 'Health & safety site inspection',
    });
    await submit(orgId, taskId, uid('siteManager'), 'hs-site-inspection');
    expect((await get(`${paths.tasks(orgId)}/review_${taskId}`)).assigneeId).toBe(uid('projectManager'));
  });
});

describe('tasks by week and month', () => {
  const monday = '2026-11-02';
  const at = (date: string) => new Date(zonedTimeToUtc(date, '06:00', DEMO_TIMEZONE));

  it('weekly tasks are made at the start of the week, and later runs don’t reset them', async () => {
    const { orgId, uid } = await seedOrg();
    await db().doc(`${paths.taskTemplates(orgId)}/toolbox-talk`).set({ ...STARTER_FORMS['toolbox-talk'], frequency: 'weekly', weekdays: [4], createdAt: Timestamp.now() });
    await runHourlyTick(at(monday));
    const thursday = `${paths.tasks(orgId)}/${recurringTaskId('2026-11-05', 'toolbox-talk', '08:00', 'zone-a', uid('foreman'))}`;
    expect(await get(thursday)).toMatchObject({ status: 'open', date: '2026-11-05' });

    // Done early on Monday; Tuesday's run must leave it alone.
    await db().doc(thursday).update({ status: 'submitted' });
    await runHourlyTick(at('2026-11-03'));
    expect((await get(thursday)).status).toBe('submitted');
  });

  it('monthly tasks are made at the start of the month', async () => {
    const { orgId, uid } = await seedOrg();
    await db().doc(`${paths.taskTemplates(orgId)}/internal-audit`).set({ ...STARTER_FORMS['internal-audit'], monthDays: [20], createdAt: Timestamp.now() });
    await runHourlyTick(at(monday));
    const audit = await get(`${paths.tasks(orgId)}/${recurringTaskId('2026-11-20', 'internal-audit', '16:00', null, uid('projectManager'))}`);
    expect(audit).toMatchObject({ status: 'open', zoneId: null });
  });

  it('XP for a task done early counts on the day it was done', async () => {
    const { orgId, uid } = await seedOrg();
    await db().doc(`${paths.taskTemplates(orgId)}/toolbox-talk`).set({ ...STARTER_FORMS['toolbox-talk'], createdAt: Timestamp.now() });
    const later = addDays(today(), 3);
    await db().doc(`${paths.tasks(orgId)}/early`).set({
      ...(await get(`${paths.tasks(orgId)}/${today()}-report`)),
      templateId: 'toolbox-talk',
      date: later,
      dueAt: Timestamp.fromMillis(zonedTimeToUtc(later, '08:00', DEMO_TIMEZONE)),
    });
    await submit(orgId, 'early', uid('foreman'), 'toolbox-talk');
    expect((await get(`${paths.xpEvents(orgId)}/auto_early`)).date).toBe(today());
  });
});

describe('assigning tasks', () => {
  const as = (uid: string, role: string, orgId: string, data: Record<string, unknown>) =>
    ({ auth: { uid, token: { orgId, role } }, data }) as unknown as CallableRequest;
  const job = (uidOf: (r: DemoPerson['role']) => string) => ({
    formId: 'rebar-hold-point',
    assigneeId: uidOf('foreman'),
    projectId: 'riverside',
    zoneId: 'zone-a',
    date: addDays(today(), 1),
    dueTime: '15:00',
  });

  it('a site manager assigns a form to a foreman in their zone, and reviews it', async () => {
    const { orgId, uid } = await seedOrg();
    const { taskId } = await assignTask.run(as(uid('siteManager'), 'siteManager', orgId, job(uid)));
    expect(await get(`${paths.tasks(orgId)}/${taskId}`)).toMatchObject({
      kind: 'assigned',
      assigneeId: uid('foreman'),
      assignedById: uid('siteManager'),
      templateId: 'rebar-hold-point',
      date: addDays(today(), 1),
      status: 'open',
    });
  });

  it('the person who assigned it reviews it, even from higher up', async () => {
    const { orgId, uid } = await seedOrg();
    const { taskId } = await assignTask.run(as(uid('projectManager'), 'projectManager', orgId, { ...job(uid), date: today() }));
    await submit(orgId, taskId, uid('foreman'), 'rebar-hold-point');
    expect((await get(`${paths.tasks(orgId)}/review_${taskId}`)).assigneeId).toBe(uid('projectManager'));
  });

  it('follows the ladder: construction managers assign project and site managers, admins anyone', async () => {
    const { orgId, uid } = await seedOrg();
    await expect(assignTask.run(as(uid('constructionManager'), 'constructionManager', orgId, job(uid)))).rejects.toThrow(/roles below you/);
    const visit = { ...job(uid), formId: 'monthly-site-visit', assigneeId: uid('constructionManager'), zoneId: null };
    await expect(assignTask.run(as(uid('projectManager'), 'projectManager', orgId, visit))).rejects.toThrow(/roles below you/);
    const { taskId } = await assignTask.run(as(uid('admin'), 'admin', orgId, visit));
    expect((await get(`${paths.tasks(orgId)}/${taskId}`)).assigneeId).toBe(uid('constructionManager'));
  });

  it('refuses: foremen assigning, zones you don’t cover, and past days', async () => {
    const { orgId, uid } = await seedOrg();
    await expect(assignTask.run(as(uid('foreman'), 'foreman', orgId, job(uid)))).rejects.toThrow(/below you/);
    await db().doc(`${paths.users(orgId)}/${uid('siteManager')}`).update({ zoneIds: ['zone-b'] });
    await expect(assignTask.run(as(uid('siteManager'), 'siteManager', orgId, job(uid)))).rejects.toThrow(/don’t cover/);
    await expect(assignTask.run(as(uid('projectManager'), 'projectManager', orgId, { ...job(uid), date: addDays(today(), -1) }))).rejects.toThrow(/Pick a day/);
  });
});

describe('bulk assigning (the Excel sheet)', () => {
  const as = (uid: string, role: string, orgId: string, data: Record<string, unknown>) =>
    ({ auth: { uid, token: { orgId, role } }, data }) as unknown as CallableRequest;
  const row = (over: Record<string, unknown>) => ({
    line: 2,
    formId: 'rebar-hold-point',
    projectId: 'riverside',
    zoneId: 'zone-a',
    from: today(),
    to: null,
    repeat: 'once',
    weekdays: [],
    monthDays: [],
    dueTime: '10:00',
    ...over,
  });

  it('one-offs become tasks, repeating jobs schedules; the hourly job carries them into next month', async () => {
    const { orgId, uid } = await seedOrg();
    const end = monthEndOf(today());
    const rows = [
      row({ assigneeId: uid('foreman'), from: addDays(today(), 1) }),
      row({ line: 3, assigneeId: uid('foreman'), repeat: 'daily', to: addDays(today(), 400), dueTime: '15:00' }),
    ];
    const result = await assignBulk.run(as(uid('siteManager'), 'siteManager', orgId, { rows }));
    const daysLeft = (Date.parse(end) - Date.parse(today())) / 86_400_000 + 1;
    expect(result).toEqual({ problems: [], schedules: 1, tasks: 1 + daysLeft });
    const schedules = await db().collection(paths.schedules(orgId)).get();
    expect(schedules.docs[0]!.data()).toMatchObject({ assigneeId: uid('foreman'), assignedById: uid('siteManager'), repeat: 'daily', dueTime: '15:00' });

    const firstOfNext = addDays(end, 1);
    await runHourlyTick(new Date(zonedTimeToUtc(firstOfNext, '06:00', DEMO_TIMEZONE)));
    const next = await get(`${paths.tasks(orgId)}/${scheduleTaskId(firstOfNext, schedules.docs[0]!.id, '15:00', 'zone-a', uid('foreman'))}`);
    expect(next).toMatchObject({ kind: 'assigned', status: 'open', assignedById: uid('siteManager'), templateId: 'rebar-hold-point' });
  });

  it('cancelling a repeating job removes it and its tasks still to do; done ones stay', async () => {
    const { orgId, uid } = await seedOrg();
    await assignBulk.run(as(uid('siteManager'), 'siteManager', orgId, { rows: [row({ assigneeId: uid('foreman'), repeat: 'daily', to: addDays(today(), 60) })] }));
    const scheduleId = (await db().collection(paths.schedules(orgId)).get()).docs[0]!.id;
    const todays = `${paths.tasks(orgId)}/${scheduleTaskId(today(), scheduleId, '10:00', 'zone-a', uid('foreman'))}`;
    await db().doc(todays).update({ status: 'reviewed' });

    await expect(cancelSchedule.run(as(uid('foreman'), 'foreman', orgId, { scheduleId }))).rejects.toThrow(/whoever assigned it/);
    const { tasksRemoved } = await cancelSchedule.run(as(uid('siteManager'), 'siteManager', orgId, { scheduleId }));
    expect(tasksRemoved).toBe((Date.parse(monthEndOf(today())) - Date.parse(today())) / 86_400_000);
    expect((await db().doc(`${paths.schedules(orgId)}/${scheduleId}`).get()).exists).toBe(false);
    expect((await db().collection(paths.tasks(orgId)).where('scheduleId', '==', scheduleId).get()).docs.map((d) => d.ref.path)).toEqual([todays]);
  });

  it('all or nothing: any row with a problem and nothing is saved', async () => {
    const { orgId, uid } = await seedOrg();
    const before = (await db().collection(paths.tasks(orgId)).get()).size;
    const rows = [row({ assigneeId: uid('foreman') }), row({ line: 3, assigneeId: uid('foreman'), repeat: 'weekly', to: addDays(today(), 30) })];
    const result = await assignBulk.run(as(uid('siteManager'), 'siteManager', orgId, { rows }));
    expect(result).toEqual({ problems: ['Row 3: Say which days of the week.'], tasks: 0, schedules: 0 });
    expect((await db().collection(paths.tasks(orgId)).get()).size).toBe(before);
    expect((await db().collection(paths.schedules(orgId)).get()).size).toBe(0);
    // Construction managers don't assign foremen.
    const cm = await assignBulk.run(as(uid('constructionManager'), 'constructionManager', orgId, { rows: [rows[0]] }));
    expect(cm.problems).toEqual(['Row 2: You can only assign tasks to the roles below you.']);
  });
});

describe('admin: projects and forms', () => {
  const asAdmin = (orgId: string, data: Record<string, unknown>) => ({ auth: { uid: 'a', token: { orgId, role: 'admin' } }, data }) as unknown as CallableRequest;

  it('a new time zone keeps upcoming tasks at the same clock time', async () => {
    const { orgId } = await seedOrg();
    const report = `${paths.tasks(orgId)}/${today()}-report`;
    const { moved } = await updateProject.run(
      asAdmin(orgId, { projectId: 'riverside', name: 'Riverside', address: '1 Road', timezone: 'Pacific/Auckland', lunchTime: '12:00', knockOffTime: '16:30' }),
    );
    expect(moved).toBeGreaterThan(0);
    expect((await get(report)).dueAt.toMillis()).toBe(zonedTimeToUtc(today(), '18:00', 'Pacific/Auckland'));
    expect(await get(`${paths.projects(orgId)}/riverside`)).toMatchObject({ name: 'Riverside', timezone: 'Pacific/Auckland', lunchTime: '12:00' });
    const asForeman = { auth: { uid: 'f', token: { orgId, role: 'foreman' } }, data: {} } as unknown as CallableRequest;
    await expect(updateProject.run(asForeman)).rejects.toThrow(/admin/);
  });

  it('deleting a project clears its zones, tasks still to do and everyone’s lists; done ones stay', async () => {
    const { orgId, uid } = await seedOrg();
    await deleteProject.run(asAdmin(orgId, { projectId: 'riverside' }));
    expect((await db().doc(`${paths.projects(orgId)}/riverside`).get()).exists).toBe(false);
    expect((await db().collection(paths.zones(orgId)).get()).size).toBe(0);
    expect((await db().doc(`${paths.tasks(orgId)}/${today()}-report`).get()).exists).toBe(false);
    expect((await get(`${paths.tasks(orgId)}/${today()}-toolbox`)).status).toBe('reviewed');
    expect(await get(`${paths.users(orgId)}/${uid('siteManager')}`)).toMatchObject({ projectIds: [], zoneIds: [] });
  });

  it('deleting a form hides it and removes its tasks still to do', async () => {
    const { orgId } = await seedOrg();
    await deleteForm.run(asAdmin(orgId, { formId: 'rebar-hold-point' }));
    expect(await get(`${paths.taskTemplates(orgId)}/rebar-hold-point`)).toMatchObject({ deleted: true, active: false });
    expect((await db().doc(`${paths.tasks(orgId)}/${today()}-rebar`).get()).exists).toBe(false);
  });
});

describe('lunchboxes', () => {
  // The demo day: toolbox talk 7:30 (done), rebar 11:00 | pour 14:00, report 18:00.
  it('box 1 opens once the first half is done, box 2 once all of it is; each once', async () => {
    const { orgId, uid } = await seedOrg();
    const foreman = uid('foreman');
    await expect(openLunchboxFor(orgId, foreman, today(), 1)).rejects.toThrow(/Finish the tasks/);

    await submit(orgId, `${today()}-rebar`, foreman, 'rebar-hold-point'); // Sent 8 am: before lunch.
    const box1 = await openLunchboxFor(orgId, foreman, today(), 1);
    expect(box1).toMatchObject({ box: 1, tier: 'gold' });
    expect(box1.xp).toBeGreaterThanOrEqual(40);
    const after = await get(`${paths.users(orgId)}/${foreman}`);
    expect(after.lunchboxes).toMatchObject({ [today()]: [{ box: 1, tier: 'gold' }] });
    expect(after.xpTotal).toBeGreaterThanOrEqual(1240 + box1.xp);
    await expect(openLunchboxFor(orgId, foreman, today(), 1)).rejects.toThrow(/already opened/);
    await expect(openLunchboxFor(orgId, foreman, today(), 2)).rejects.toThrow(/Finish the tasks/);

    // The second half finished at 7 pm, two hours after knock-off: bronze.
    for (const key of ['pour', 'report']) await db().doc(`${paths.tasks(orgId)}/${today()}-${key}`).update({ status: 'reviewed' });
    const box2 = await openLunchboxFor(orgId, foreman, today(), 2, new Date(zonedTimeToUtc(today(), '19:00', DEMO_TIMEZONE)));
    expect(box2).toMatchObject({ box: 2, tier: 'bronze' });
    expect((await get(`${paths.users(orgId)}/${foreman}`)).lunchboxes[today()]).toHaveLength(2);
  });

  // Needs yesterday in this month.
  it.skipIf(today().endsWith('-01'))('an overdue task blocks later lunchboxes; done late, it loses its own day’s', async () => {
    const { orgId, uid } = await seedOrg();
    const foreman = uid('foreman');
    const yesterday = addDays(today(), -1);
    await db().doc(`${paths.tasks(orgId)}/old`).set({ ...(await get(`${paths.tasks(orgId)}/${today()}-rebar`)), date: yesterday, dueAt: null });
    await submit(orgId, `${today()}-rebar`, foreman, 'rebar-hold-point');
    await expect(openLunchboxFor(orgId, foreman, today(), 1)).rejects.toThrow(/Finish the tasks/);

    await submit(orgId, 'old', foreman, 'rebar-hold-point');
    expect((await get(`${paths.tasks(orgId)}/old`)).doneOn).toBe(today());
    await expect(openLunchboxFor(orgId, foreman, yesterday, 1)).rejects.toThrow(/missed/);
    expect(await openLunchboxFor(orgId, foreman, today(), 1)).toMatchObject({ box: 1 });
  });

  it('prizes are saved to the person', async () => {
    const { orgId, uid } = await seedOrg();
    const foreman = uid('foreman');
    await submit(orgId, `${today()}-rebar`, foreman, 'rebar-hold-point');
    // Whatever box 1 holds (a prize about two times in three for gold) lands on the user doc.
    const { bonus } = await openLunchboxFor(orgId, foreman, today(), 1);
    const user = await get(`${paths.users(orgId)}/${foreman}`);
    if (bonus?.kind === 'character') expect(user.unlockedCharacters).toContain(bonus.id);
    if (bonus?.kind === 'costume') expect(user.unlockedCostumes).toContain(bonus.id);
    if (bonus?.kind === 'freeze') expect(user.streakFreezes).toBe(2); // Grace starts with one.
  });

  it('a streak milestone’s gold lunchbox opens once', async () => {
    const { orgId, uid } = await seedOrg();
    const foreman = uid('foreman');
    const box = await openStreakBoxFor(orgId, foreman, 7);
    expect(box.tier).toBe('gold');
    expect((await get(`${paths.users(orgId)}/${foreman}`)).streakBoxes).toEqual([]);
    const events = await db().collection(paths.xpEvents(orgId)).where('userId', '==', foreman).where('label', '==', '7-day streak lunchbox').get();
    expect(events.docs.map((d) => d.get('amount'))).toEqual([box.xp]);
    await expect(openStreakBoxFor(orgId, foreman, 7)).rejects.toThrow(/no streak lunchbox/);
  });
});

describe('the demo month', () => {
  it('fills every role’s path to the end of the month, with a review waiting for the site manager', async () => {
    orgCount++;
    const orgId = `month-${orgCount}-${Date.now()}`;
    const uidFor = (p: DemoPerson) => `${p.key}-m${orgCount}`;
    const docs = buildDemoOrg({ orgId, now: Timestamp.now(), uidFor, toTimestamp: (ms) => Timestamp.fromMillis(ms), planMonth: true });
    const tasks = docs.filter((d) => d.path.startsWith(`${paths.tasks(orgId)}/`)).map((d) => d.data as { assigneeId: string; kind: string; date: string });
    for (const p of DEMO_PEOPLE.filter((p) => p.role !== 'admin')) {
      expect(tasks.some((t) => t.assigneeId === uidFor(p)), p.role).toBe(true);
    }
    expect(tasks.some((t) => t.kind === 'review' && t.assigneeId === uidFor(DEMO_PEOPLE[1]!) && t.date === today()) || today().endsWith('-01')).toBe(true);
    expect(docs.length).toBeLessThanOrEqual(500); // One batch.
  });
});

describe('companies and invites', () => {
  /** A signed-in caller as the callables see them. */
  function as(uid: string, token: Record<string, unknown>, data: unknown = {}) {
    return { auth: { uid, token: { firebase: { sign_in_provider: 'password' }, ...token } }, data } as unknown as CallableRequest;
  }
  let n = 0;
  async function account(verified = true) {
    n++;
    const email = `person${n}-${Date.now()}@demo.test`;
    const user = await getAuth().createUser({ email, emailVerified: verified });
    return { uid: user.uid, email };
  }

  it('anyone signed in can create a company and becomes its admin, with the default forms', async () => {
    const me = await account();
    const { orgId } = await createCompany.run(as(me.uid, { email: me.email, email_verified: true }, { companyName: 'Acme Build', yourName: 'Ana' }));
    expect(await get(paths.org(orgId))).toMatchObject({ name: 'Acme Build', demo: false });
    expect(await get(`${paths.users(orgId)}/${me.uid}`)).toMatchObject({ name: 'Ana', role: 'admin', avatar: 'brix' });
    expect((await db().collection(paths.taskTemplates(orgId)).get()).size).toBe(DEFAULT_FORM_IDS.length);
    expect((await getAuth().getUser(me.uid)).customClaims).toEqual({ orgId, role: 'admin' });
  });

  it('demo visitors and people already in a company can’t create one', async () => {
    const me = await account();
    await expect(
      createCompany.run({ auth: { uid: me.uid, token: { firebase: { sign_in_provider: 'anonymous' } } }, data: { companyName: 'X', yourName: 'Y' } } as unknown as CallableRequest),
    ).rejects.toThrow(/Demo visitors/);
    await expect(createCompany.run(as(me.uid, { email: me.email, orgId: 'some-org' }, { companyName: 'X', yourName: 'Y' }))).rejects.toThrow(/already in a company/);
  });

  it('an admin invites someone; they join with a verified email and get the role, projects and zones', async () => {
    const { orgId, uid } = await seedOrg();
    const adminToken = { orgId, role: 'admin', email: 'admin@demo.test' };
    const newbie = await account(true);
    await inviteMember.run(as(uid('admin'), adminToken, { email: newbie.email, name: 'Nia', role: 'foreman', projectIds: ['riverside'], zoneIds: ['zone-b'] }));

    const result = await claimInvite.run(as(newbie.uid, { email: newbie.email, email_verified: true }));
    expect(result).toEqual({ orgId, already: false });
    expect(await get(`${paths.users(orgId)}/${newbie.uid}`)).toMatchObject({ name: 'Nia', role: 'foreman', zoneIds: ['zone-b'], xpTotal: 0 });
    expect((await getAuth().getUser(newbie.uid)).customClaims).toEqual({ orgId, role: 'foreman' });
    expect((await db().doc(`invites/${newbie.email}`).get()).exists).toBe(false);
  });

  it('an unverified email can’t claim an invite, and non-admins can’t invite', async () => {
    const { orgId, uid } = await seedOrg();
    const someone = await account(false);
    await inviteMember.run(as(uid('admin'), { orgId, role: 'admin' }, { email: someone.email, name: 'Sly', role: 'admin', projectIds: [], zoneIds: [] }));
    await expect(claimInvite.run(as(someone.uid, { email: someone.email, email_verified: false }))).rejects.toThrow(/Confirm your email/);
    await expect(
      inviteMember.run(as(uid('siteManager'), { orgId, role: 'siteManager' }, { email: 'x@demo.test', name: 'X', role: 'foreman', projectIds: [], zoneIds: [] })),
    ).rejects.toThrow(/Only your company admin/);
  });

  it('invites must use the company’s own projects and zones', async () => {
    const { orgId, uid } = await seedOrg();
    await expect(
      inviteMember.run(as(uid('admin'), { orgId, role: 'admin' }, { email: 'y@demo.test', name: 'Y', role: 'foreman', projectIds: ['someone-elses'], zoneIds: [] })),
    ).rejects.toThrow(/no longer exists/);
  });

  it('admins change roles and zones, can’t demote themselves, and can remove people', async () => {
    const { orgId, uid } = await seedOrg();
    const admin = as(uid('admin'), { orgId, role: 'admin' });
    const member = await account();
    await db().doc(`${paths.users(orgId)}/${member.uid}`).set({ ...(await get(`${paths.users(orgId)}/${uid('foreman')}`)), email: member.email });

    await updateMember.run({ ...admin, data: { uid: member.uid, role: 'siteManager', projectIds: ['riverside'], zoneIds: ['zone-a', 'zone-b'] } } as CallableRequest);
    expect(await get(`${paths.users(orgId)}/${member.uid}`)).toMatchObject({ role: 'siteManager', zoneIds: ['zone-a', 'zone-b'] });
    expect((await getAuth().getUser(member.uid)).customClaims).toEqual({ orgId, role: 'siteManager' });

    await expect(
      updateMember.run({ ...admin, data: { uid: uid('admin'), role: 'foreman', projectIds: [], zoneIds: [] } } as CallableRequest),
    ).rejects.toThrow(/own admin role/);

    await removeMember.run({ ...admin, data: { uid: member.uid } } as CallableRequest);
    expect((await db().doc(`${paths.users(orgId)}/${member.uid}`).get()).exists).toBe(false);
    expect((await getAuth().getUser(member.uid)).customClaims ?? {}).toEqual({});
  });
});
