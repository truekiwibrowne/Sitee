// The task engine and company functions against the emulators: the same code the triggers
// and callables run. Run with `npm run test:emulators` (CI does), which starts the emulators.

import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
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
  isoWeekStart,
  invitePath,
  openMemberSchema,
  OPEN_MEMBER_FIELDS,
  type DemoPerson,
} from '@site-streak/shared';
import { handleReview, handleSubmission } from '../../functions/src/work.js';
import { runHourlyTick } from '../../functions/src/daily.js';
import { openFinalBoxFor, openLunchboxFor, openStreakBoxFor } from '../../functions/src/lunchbox.js';
import { closeWeek } from '../../functions/src/league.js';
import { buyStreakFreezeFor } from '../../functions/src/shop.js';
import { openIdFor, runOpenLeague } from '../../functions/src/openLeague.js';
import { rerankLeague } from '../../functions/src/league.js';
import { cleanupExpiredDemos } from '../../functions/src/demo.js';
import { assignBulk, assignTask, cancelSchedule } from '../../functions/src/assign.js';
import { deleteForm, deleteProject, updateProject } from '../../functions/src/projects.js';
import { answerKeyPath, buyLessonRetryFor, saveLessonFor, takeLessonFor } from '../../functions/src/lessons.js';
import {
  chooseProcoreCompanyFor,
  deliverProcore,
  importProcoreProjectsFor,
  procoreBudgetFor,
  procoreCallbackFor,
  refreshFromProcoreFor,
  startProcoreLinkFor,
  wakeDueSends,
} from '../../functions/src/procore.js';
import { buildDashboard, openDashboardFor, queueDashboardRefresh } from '../../functions/src/dashboard.js';
import { cleanupTvPairings, pairTvFor, startTvPairingFor, unpairTvFor } from '../../functions/src/tv.js';
import { handleChartWrite } from '../../functions/src/charts.js';
import { staffCompaniesFor, staffCompanyFor } from '../../functions/src/companies.js';
import { refreshEvDashboard, saveEvPlanFor } from '../../functions/src/earnedValue.js';
import { claimStaffFor, cleanupOldDevices, countUsageFor, countUsageIfDue, NEW_TICKET_EMAILS_PER_DAY, staffTicketFor, tellSupportInbox } from '../../functions/src/ops.js';
import { ticketReplyEmail, type Mail, type Mailer } from '../../functions/src/mail.js';
import { claimInvite, createCompany, emailInviteFor, INVITE_EMAILS_PER_DAY, inviteBulk, inviteMember, removeMember, updateMember } from '../../functions/src/admin.js';
import { deleteMyAccountFor } from '../../functions/src/account.js';

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run these inside the emulators: npm run test:emulators');
  process.env.GCLOUD_PROJECT ??= 'demo-site-streak'; // Stops the Admin SDK probing for cloud credentials.
  initializeApp({ projectId: 'demo-site-streak', storageBucket: 'demo-site-streak.appspot.com' });
});

const db = () => getFirestore();
const today = () => localDateIn(DEMO_TIMEZONE);
const DEMO_PEOPLE_BY_ROLE = Object.fromEntries(DEMO_PEOPLE.map((p) => [p.role, p])) as Record<DemoPerson['role'], DemoPerson>;
let orgCount = 0;

/**
 * A fresh copy of the demo company. Real (not demo) unless `sandbox` is set. `asOf` seeds it as
 * it would have been at that moment (its jobs start on the 1st of that month), for tests that
 * run the hourly job on fixed dates; otherwise it's seeded as of now.
 */
async function seedOrg(opts: { sandbox?: boolean; dailyXpCap?: number; asOf?: Date } = {}) {
  const n = ++orgCount; // This company's own number, even after more are seeded.
  const orgId = opts.sandbox ? `demo-visitor${n}` : `test-org-${n}-${Date.now()}`;
  const uidFor = (p: DemoPerson) => (opts.sandbox ? (p.role === 'foreman' ? `visitor${n}` : `${orgId}-${p.key}`) : `${p.key}-${n}`);
  const docs = buildDemoOrg({
    orgId,
    now: opts.asOf ? Timestamp.fromDate(opts.asOf) : Timestamp.now(),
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
  // The company as it was that Monday morning. Seeded as of the real today, its jobs would start
  // on the 1st of the real month, after these dates, and the ticks would make nothing.
  const asOf = new Date(zonedTimeToUtc(monday, '06:00', DEMO_TIMEZONE));
  /** The demo already marks the last few days kept and gives Grace a freeze; these tests judge Monday themselves. */
  const seedForMonday = async () => {
    const org = await seedOrg({ asOf });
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
    const { orgId, uid } = await seedOrg({ asOf });
    await runHourlyTick(evening);
    await runHourlyTick(tuesdayNight);
    // The construction manager's forms are monthly: nothing on Monday.
    expect(await get(`${paths.users(orgId)}/${uid('constructionManager')}`)).toMatchObject({ streak: 3, streakCheckedOn: monday });
  });

  it('works out par each day, and at the end of the week moves people up and down a tier', async () => {
    const { orgId, uid } = await seedOrg({ asOf });
    const week = (id: string) => db().collection(paths.leagueMembers(orgId, id));
    for (const d of (await week('2026-W45').get()).docs) await d.ref.delete(); // The demo's own table.
    // The demo gives Grace a result for "last week" (by today's date): clear it, so this test
    // doesn't think week 45 is already closed for her when it runs in the week after.
    await db().doc(`${paths.users(orgId)}/${uid('foreman')}`).update({ lastLeague: null });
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

  it('the last week of the month is the Diamond Cup: the winner gets a trophy and a gold lunchbox, once', async () => {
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
    await expect(openFinalBoxFor(orgId, uid('foreman'), final)).rejects.toThrow(/no Diamond Cup lunchbox/);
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

  it('any zone on the project, not just their own; lessons to any role, forms only to theirs', async () => {
    const { orgId, uid } = await seedOrg();
    // Grace works in Block A; a project manager can still give her a job in Block B, or the whole project.
    const inB = await assignTask.run(as(uid('projectManager'), 'projectManager', orgId, { ...job(uid), zoneId: 'zone-b' }));
    expect((await get(`${paths.tasks(orgId)}/${inB.taskId}`)).zoneId).toBe('zone-b');
    await assignTask.run(as(uid('projectManager'), 'projectManager', orgId, { ...job(uid), zoneId: null }));
    // A lesson made for site managers can go to a foreman; a site manager's form can't.
    const lesson = {
      ...STARTER_FORMS['daily-site-report'],
      name: 'Working at height',
      category: 'lesson',
      role: 'siteManager',
      frequency: 'onDemand',
      dueTimes: [],
      fields: [],
      reviewRule: 'none',
      lesson: { videoUrl: 'https://youtu.be/dQw4w9WgXcQ', questions: [{ id: 'q1', question: 'Clip on?', options: ['Yes', 'No'] }], passMark: 1, xpPerCorrect: 10, failMovesTo: 'nextDay' },
      createdAt: Timestamp.now(),
    };
    await db().doc(`${paths.taskTemplates(orgId)}/lesson-height`).set(lesson);
    const taught = await assignTask.run(as(uid('siteManager'), 'siteManager', orgId, { ...job(uid), formId: 'lesson-height' }));
    expect(await get(`${paths.tasks(orgId)}/${taught.taskId}`)).toMatchObject({ templateId: 'lesson-height', assigneeId: uid('foreman') });
    // Forms aren't tied to a role any more: any form can go to anyone you can assign to.
    const walk = await assignTask.run(as(uid('projectManager'), 'projectManager', orgId, { ...job(uid), formId: 'site-walk' }));
    expect(await get(`${paths.tasks(orgId)}/${walk.taskId}`)).toMatchObject({ templateId: 'site-walk', assigneeId: uid('foreman') });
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
      row({ line: 3, assigneeId: uid('foreman'), repeat: 'daily', to: addDays(today(), 400), dueTime: '23:59' }),
    ];
    const result = await assignBulk.run(as(uid('siteManager'), 'siteManager', orgId, { rows }));
    const daysLeft = (Date.parse(end) - Date.parse(today())) / 86_400_000 + 1;
    expect(result).toEqual({ problems: [], schedules: 1, tasks: 1 + daysLeft });
    const schedules = await db().collection(paths.schedules(orgId)).where('assigneeId', '==', uid('foreman')).get();
    expect(schedules.docs[0]!.data()).toMatchObject({ assigneeId: uid('foreman'), assignedById: uid('siteManager'), repeat: 'daily', dueTime: '23:59' });

    const firstOfNext = addDays(end, 1);
    await runHourlyTick(new Date(zonedTimeToUtc(firstOfNext, '06:00', DEMO_TIMEZONE)));
    const next = await get(`${paths.tasks(orgId)}/${scheduleTaskId(firstOfNext, schedules.docs[0]!.id, '23:59', 'zone-a', uid('foreman'))}`);
    expect(next).toMatchObject({ kind: 'assigned', status: 'open', assignedById: uid('siteManager'), templateId: 'rebar-hold-point' });
  });

  it('cancelling a repeating job removes it and its tasks still to do; done ones stay', async () => {
    const { orgId, uid } = await seedOrg();
    await assignBulk.run(as(uid('siteManager'), 'siteManager', orgId, { rows: [row({ assigneeId: uid('foreman'), repeat: 'daily', to: addDays(today(), 60), dueTime: '23:59' })] }));
    const scheduleId = (await db().collection(paths.schedules(orgId)).where('assigneeId', '==', uid('foreman')).get()).docs[0]!.id;
    const todays = `${paths.tasks(orgId)}/${scheduleTaskId(today(), scheduleId, '23:59', 'zone-a', uid('foreman'))}`;
    await db().doc(todays).update({ status: 'reviewed' });

    await expect(cancelSchedule.run(as(uid('foreman'), 'foreman', orgId, { scheduleId }))).rejects.toThrow(/whoever assigned it/);
    const { tasksRemoved } = await cancelSchedule.run(as(uid('siteManager'), 'siteManager', orgId, { scheduleId }));
    expect(tasksRemoved).toBe((Date.parse(monthEndOf(today())) - Date.parse(today())) / 86_400_000);
    expect((await db().doc(`${paths.schedules(orgId)}/${scheduleId}`).get()).exists).toBe(false);
    expect((await db().collection(paths.tasks(orgId)).where('scheduleId', '==', scheduleId).get()).docs.map((d) => d.ref.path)).toEqual([todays]);
  });

  it('an admin gives a job to everyone in a role: their tasks today (still to come) and to month end', async () => {
    const { orgId, uid } = await seedOrg();
    const asAdmin = (data: Record<string, unknown>) => as(uid('admin'), 'admin', orgId, data);
    const late = '23:59';
    const result = await assignBulk.run(
      asAdmin({ rows: [row({ assigneeId: null, role: 'foreman', projectId: null, zoneId: null, formId: 'rebar-hold-point', repeat: 'workday', dueTime: late })] }),
    );
    expect(result.problems).toEqual([]);
    const job = (await db().collection(paths.schedules(orgId)).where('role', '==', 'foreman').where('formId', '==', 'rebar-hold-point').get()).docs[0]!;
    expect(job.data()).toMatchObject({ assigneeId: null, role: 'foreman', projectId: null, assignedById: uid('admin'), repeat: 'workday', to: null });
    const mine = await db().collection(paths.tasks(orgId)).where('scheduleId', '==', job.id).get();
    expect(mine.docs.every((d) => d.get('assigneeId') === uid('foreman') && d.get('kind') === 'recurring')).toBe(true);
    // One per zone Grace works, every work day left this month (today too, as 23:59 is still to come).
    const zones = ((await get(`${paths.users(orgId)}/${uid('foreman')}`)).zoneIds as string[]).length;
    const workDays = Array.from({ length: (Date.parse(monthEndOf(today())) - Date.parse(today())) / 86_400_000 + 1 }, (_, i) => addDays(today(), i)).filter((d) => new Date(`${d}T12:00:00Z`).getUTCDay() !== 0);
    expect(mine.size).toBe(workDays.length * zones);

    // Only admins hand out role jobs.
    const pm = await assignBulk.run(as(uid('projectManager'), 'projectManager', orgId, { rows: [row({ assigneeId: null, role: 'foreman', zoneId: null })] }));
    expect(pm.problems).toEqual(['Row 2: Only an admin can give a job to everyone in a role.']);
  });

  it('the 2nd Tuesday of the month, until stopped', async () => {
    const { orgId, uid } = await seedOrg();
    const start = `${today().slice(0, 8)}01`;
    await assignBulk.run(as(uid('siteManager'), 'siteManager', orgId, { rows: [row({ assigneeId: uid('foreman'), repeat: 'monthlyWeekday', weekdays: [2], weekOfMonth: 2, from: today(), to: null, dueTime: null })] }));
    const job = (await db().collection(paths.schedules(orgId)).where('assigneeId', '==', uid('foreman')).get()).docs[0]!;
    expect(job.data()).toMatchObject({ repeat: 'monthlyWeekday', weekdays: [2], weekOfMonth: 2, to: null });
    const tasks = (await db().collection(paths.tasks(orgId)).where('scheduleId', '==', job.id).get()).docs.map((d) => d.get('date') as string);
    const secondTuesday = Array.from({ length: 7 }, (_, i) => addDays(start, 7 + i)).find((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 2)!;
    expect(tasks).toEqual(secondTuesday >= today() ? [secondTuesday] : []);
  });

  it('a form that still has its own schedule becomes a role job; the tasks it made stay and are linked', async () => {
    const { orgId, uid } = await seedOrg();
    const monday = '2026-11-02';
    const form = { ...STARTER_FORMS['site-walk'], name: 'Old walk', frequency: 'weekly', weekdays: [1], dueTimes: ['11:00'], role: 'siteManager', createdAt: Timestamp.now() };
    await db().doc(`${paths.taskTemplates(orgId)}/old-walk`).set(form);
    // A task its schedule made before the move, with the id forms used.
    const madeBefore = `${paths.tasks(orgId)}/${recurringTaskId(monday, 'old-walk', '11:00', 'zone-a', uid('siteManager'))}`;
    await db().doc(madeBefore).set({ kind: 'recurring', title: 'Old walk', templateId: 'old-walk', assigneeId: uid('siteManager'), assignedById: null, zoneId: 'zone-a', projectId: 'riverside', date: monday, dueAt: null, opensAt: null, status: 'open', doneOn: null, doneAt: null, dependsOn: [], parentTaskId: null, scheduleId: null, quiz: null, order: 10, xp: 30, submissionId: null, createdAt: Timestamp.now() });
    await runHourlyTick(new Date(zonedTimeToUtc(monday, '06:00', DEMO_TIMEZONE)));
    expect(await get(`${paths.schedules(orgId)}/f_old-walk_siteManager_all_1100`)).toMatchObject({ role: 'siteManager', projectId: null, repeat: 'weekly', weekdays: [1], dueTime: '11:00', assignedById: null });
    expect(await get(`${paths.taskTemplates(orgId)}/old-walk`)).toMatchObject({ jobsMade: true });
    expect(await get(madeBefore)).toMatchObject({ scheduleId: 'f_old-walk_siteManager_all_1100', status: 'open' });
    // Next Monday's comes from the job, with the same kind of id.
    expect(await get(`${paths.tasks(orgId)}/${recurringTaskId('2026-11-09', 'old-walk', '11:00', 'zone-a', uid('siteManager'))}`)).toMatchObject({ scheduleId: 'f_old-walk_siteManager_all_1100' });
  });

  it('only someone who ranks above reviews: a project manager’s job for a construction manager scores straight away', async () => {
    const { orgId, uid } = await seedOrg();
    const cm = uid('constructionManager');
    // Pat (project manager, also company admin) gives Chris (construction manager) a walk.
    const asPatAdmin = { auth: { uid: uid('projectManager'), token: { orgId, role: 'projectManager', admin: true } }, data: { rows: [row({ assigneeId: cm, formId: 'site-walk', zoneId: null, dueTime: null })] } } as unknown as CallableRequest;
    expect((await assignBulk.run(asPatAdmin)).problems).toEqual([]);
    const task = (await db().collection(paths.tasks(orgId)).where('assigneeId', '==', cm).where('assignedById', '==', uid('projectManager')).get()).docs[0]!;
    await db().doc(`${paths.submissions(orgId)}/${task.id}`).set({
      taskId: task.id, templateId: 'site-walk', authorId: cm, zoneId: null, answers: {}, photos: [], gps: null,
      startedAt: Timestamp.now(), capturedAt: Timestamp.now(), syncedAt: Timestamp.now(),
    });
    await handleSubmission(orgId, task.id);
    expect(await get(task.ref.path)).toMatchObject({ status: 'reviewed' });
    expect((await db().doc(`${paths.tasks(orgId)}/review_${task.id}`).get()).exists).toBe(false);
  });

  it('all or nothing: any row with a problem and nothing is saved', async () => {
    const { orgId, uid } = await seedOrg();
    const before = (await db().collection(paths.tasks(orgId)).get()).size;
    const jobsBefore = (await db().collection(paths.schedules(orgId)).get()).size;
    const rows = [row({ assigneeId: uid('foreman') }), row({ line: 3, assigneeId: uid('foreman'), repeat: 'weekly', to: addDays(today(), 30) })];
    const result = await assignBulk.run(as(uid('siteManager'), 'siteManager', orgId, { rows }));
    expect(result).toEqual({ problems: ['Row 3: Say which days of the week.'], tasks: 0, schedules: 0 });
    expect((await db().collection(paths.tasks(orgId)).get()).size).toBe(before);
    expect((await db().collection(paths.schedules(orgId)).get()).size).toBe(jobsBefore);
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
    const jobFields = { formId: 'site-walk', assigneeId: uid('siteManager'), role: null, assignedById: uid('projectManager'), zoneId: null, repeat: 'daily', weekdays: [], monthDays: [], weekOfMonth: null, yearDates: [], dueTime: null, from: today(), to: null, createdAt: Timestamp.now() };
    await db().doc(`${paths.schedules(orgId)}/just-riverside`).set({ ...jobFields, projectId: 'riverside' });
    const everywhere = (await db().collection(paths.schedules(orgId)).where('projectId', '==', null).get()).size;
    await deleteProject.run(asAdmin(orgId, { projectId: 'riverside' }));
    // Its own jobs go; jobs for every project carry on.
    expect((await db().doc(`${paths.schedules(orgId)}/just-riverside`).get()).exists).toBe(false);
    expect((await db().collection(paths.schedules(orgId)).where('projectId', '==', null).get()).size).toBe(everywhere);
    expect((await db().doc(`${paths.projects(orgId)}/riverside`).get()).exists).toBe(false);
    expect((await db().collection(paths.zones(orgId)).get()).size).toBe(0);
    expect((await db().doc(`${paths.tasks(orgId)}/${today()}-report`).get()).exists).toBe(false);
    expect((await get(`${paths.tasks(orgId)}/${today()}-toolbox`)).status).toBe('reviewed');
    expect(await get(`${paths.users(orgId)}/${uid('siteManager')}`)).toMatchObject({ projectIds: [], zoneIds: [] });
  });

  it('deleting a form hides it and removes its tasks still to do', async () => {
    const { orgId } = await seedOrg();
    await db().doc(`${paths.schedules(orgId)}/rebar-weekly`).set({ formId: 'rebar-hold-point', assigneeId: null, role: 'foreman', assignedById: null, projectId: null, zoneId: null, repeat: 'weekly', weekdays: [1], monthDays: [], weekOfMonth: null, yearDates: [], dueTime: null, from: today(), to: null, createdAt: Timestamp.now() });
    await deleteForm.run(asAdmin(orgId, { formId: 'rebar-hold-point' }));
    expect((await db().doc(`${paths.schedules(orgId)}/rebar-weekly`).get()).exists).toBe(false);
    // An id that would point at another document is refused.
    await expect(deleteForm.run(asAdmin(orgId, { formId: 'daily-site-report/private/answerKey' }))).rejects.toThrow(/no longer exists/);
    expect(await get(`${paths.taskTemplates(orgId)}/rebar-hold-point`)).toMatchObject({ deleted: true, active: false });
    expect((await db().doc(`${paths.tasks(orgId)}/${today()}-rebar`).get()).exists).toBe(false);
  });
});

describe('lessons', () => {
  const lessonBody = (over: Record<string, unknown> = {}) => ({
    ...STARTER_FORMS['daily-site-report'],
    name: 'Working at height',
    category: 'lesson',
    role: 'siteManager',
    projectIds: [],
    // Who takes it and how often is set in Assign.
    frequency: 'onDemand',
    yearDates: [],
    dueTimes: [],
    lesson: {
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      questions: [
        { id: 'q1', question: 'When do you clip on?', options: ['Above 2 m', 'Only in wind'] },
        { id: 'q2', question: 'Who checks harnesses?', options: ['Nobody', 'A competent person', 'The client'] },
      ],
      passMark: 0.5,
      xpPerCorrect: 15,
      failMovesTo: 'nextWeek',
    },
    ...over,
  });

  it('saves the quiz for everyone to see and the right answers where only Cloud Functions and its makers can', async () => {
    const { orgId, uid } = await seedOrg();
    const cm = { uid: uid('constructionManager'), orgId, role: 'constructionManager' as const };
    const { formId } = await saveLessonFor(cm, { body: lessonBody(), correct: { q1: 0, q2: 1 } });
    expect(await get(`${paths.taskTemplates(orgId)}/${formId}`)).toMatchObject({
      category: 'lesson',
      xp: 30, // Two questions at 15 XP.
      fields: [],
      reviewRule: 'none',
      createdById: cm.uid,
      lesson: { questions: [{ id: 'q1', options: ['Above 2 m', 'Only in wind'] }, { id: 'q2' }] },
    });
    expect(await get(answerKeyPath(orgId, formId))).toEqual({ correct: { q1: 0, q2: 1 } });

    // Every question needs a right answer that's one of its choices.
    await expect(saveLessonFor(cm, { formId, body: lessonBody(), correct: { q1: 0, q2: 3 } })).rejects.toThrow(/right answer/);
    // Construction managers: their own lessons, given out in Assign (no schedule of their own).
    await expect(saveLessonFor(cm, { body: lessonBody({ frequency: 'yearly', yearDates: ['01-15'] }), correct: { q1: 0, q2: 1 } })).rejects.toThrow(/in Assign/);
    const admin = { uid: 'admin-x', orgId, role: 'admin' as const };
    const { formId: adminLesson } = await saveLessonFor(admin, { body: lessonBody({ role: 'foreman' }), correct: { q1: 1, q2: 0 } });
    await expect(saveLessonFor(cm, { formId: adminLesson, body: lessonBody(), correct: { q1: 0, q2: 1 } })).rejects.toThrow(/lessons you made/);
    await expect(saveLessonFor({ ...cm, uid: uid('siteManager'), role: 'siteManager' }, { body: lessonBody(), correct: { q1: 0, q2: 1 } })).rejects.toThrow(/admin and construction managers/);
    // Not a YouTube or Vimeo link.
    await expect(
      saveLessonFor(admin, { body: lessonBody({ lesson: { ...lessonBody().lesson, videoUrl: 'https://example.com/a.mp4' } }), correct: { q1: 0, q2: 1 } }),
    ).rejects.toThrow(/YouTube or Vimeo/);

    // A construction manager can delete their own lesson, but not anyone else's form.
    const asCm = (formId: string) => ({ auth: { uid: cm.uid, token: { orgId, role: 'constructionManager' } }, data: { formId } }) as unknown as CallableRequest;
    await expect(deleteForm.run(asCm('daily-site-report'))).rejects.toThrow(/lessons you made/);
    await deleteForm.run(asCm(formId));
    expect(await get(`${paths.taskTemplates(orgId)}/${formId}`)).toMatchObject({ deleted: true, active: false });
  });
});

describe('taking a lesson', () => {
  const at = (date: string, time: string) => new Date(zonedTimeToUtc(date, time, DEMO_TIMEZONE));
  const right = { q1: 0, q2: 1 };

  /** A foreman's lesson (2 questions at 15 XP, both to pass), due at 17:00 today. */
  async function setUp(failMovesTo: 'nextDay' | 'nextWeek' = 'nextDay') {
    const { orgId, uid } = await seedOrg({ dailyXpCap: 10_000 });
    const foreman = uid('foreman');
    const lesson = {
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      questions: [
        { id: 'q1', question: 'When do you clip on?', options: ['Above 2 m', 'Only in wind'] },
        { id: 'q2', question: 'Who checks harnesses?', options: ['Nobody', 'A competent person'] },
      ],
      passMark: 1,
      xpPerCorrect: 15,
      failMovesTo,
    };
    const body = { ...STARTER_FORMS['daily-site-report'], name: 'Working at height', category: 'lesson', frequency: 'onDemand', dueTimes: [], lesson };
    const { formId } = await saveLessonFor({ uid: 'admin-x', orgId, role: 'admin' }, { body, correct: right });
    const day = today();
    const taskId = `lesson-${orgCount}`;
    await db().doc(`${paths.tasks(orgId)}/${taskId}`).set({
      kind: 'assigned', title: 'Working at height', templateId: formId, assigneeId: foreman, assignedById: 'admin-x',
      zoneId: null, projectId: 'riverside', date: day, dueAt: Timestamp.fromDate(at(day, '17:00')), opensAt: null,
      status: 'open', doneOn: null, doneAt: null, dependsOn: [], parentTaskId: null, scheduleId: null, quiz: null,
      order: 0, xp: 30, submissionId: null, createdAt: Timestamp.now(),
    });
    return { orgId, foreman, taskId, day, task: () => get(`${paths.tasks(orgId)}/${taskId}`) };
  }

  it('a pass finishes it, with XP for each right answer × earliness', async () => {
    const { orgId, foreman, taskId, day, task } = await setUp();
    const result = await takeLessonFor(orgId, foreman, taskId, right, at(day, '10:00'));
    // 2 × 15 XP, 7 hours early (×1.25).
    expect(result).toMatchObject({ passed: true, correct: 2, total: 2, wrong: [], xp: 38, movedTo: null });
    expect(await task()).toMatchObject({ status: 'reviewed', doneOn: day, quiz: { lastTry: { passed: true } } });
    await expect(takeLessonFor(orgId, foreman, taskId, right, at(day, '10:05'))).rejects.toThrow(/already done/);
  });

  it('a fail moves it; one retry can be bought with XP, which comes off the total and the league', async () => {
    const { orgId, foreman, taskId, day, task } = await setUp();
    const tomorrow = addDays(day, 1);
    const fail = await takeLessonFor(orgId, foreman, taskId, { q1: 0, q2: 0 }, at(day, '10:00'));
    expect(fail).toMatchObject({ passed: false, correct: 1, wrong: ['q2'], xp: 0, movedTo: tomorrow, canRetry: true, retryPrice: 50 });
    const moved = await task();
    expect(moved).toMatchObject({ date: tomorrow, status: 'open', quiz: { retryFrom: { date: day }, retryUsed: false } });
    expect(moved.dueAt.toMillis()).toBe(at(tomorrow, '17:00').getTime());
    expect(moved.opensAt.toMillis()).toBe(at(tomorrow, '00:00').getTime());
    // It opens on its day: no taking it again early for free.
    await expect(takeLessonFor(orgId, foreman, taskId, right, at(day, '10:01'))).rejects.toThrow(/opens on its day/);

    const before = await get(`${paths.users(orgId)}/${foreman}`);
    const league = `${paths.leagueMembers(orgId, isoWeekId(day))}/${foreman}`;
    const leagueBefore = (await get(league)).weeklyXp as number;
    expect(await buyLessonRetryFor(orgId, foreman, taskId, at(day, '10:02'))).toEqual({ price: 50 });
    expect((await get(`${paths.users(orgId)}/${foreman}`)).xpTotal).toBe(before.xpTotal - 50);
    expect((await get(league)).weeklyXp).toBe(leagueBefore - 50);
    const spent = await db().collection(paths.xpEvents(orgId)).where('userId', '==', foreman).where('source', '==', 'purchase').get();
    expect(spent.docs.map((d) => [d.get('amount'), d.get('label')])).toEqual([[-50, 'Retry: Working at height']]);
    expect(await task()).toMatchObject({ date: day, opensAt: null, quiz: { retryFrom: null, retryUsed: true } });
    await expect(buyLessonRetryFor(orgId, foreman, taskId, at(day, '10:03'))).rejects.toThrow(/no retry/);

    // Fail the bought retry: it just moves, with no retry on offer.
    const again = await takeLessonFor(orgId, foreman, taskId, { q1: 1, q2: 1 }, at(day, '10:04'));
    expect(again).toMatchObject({ passed: false, movedTo: tomorrow, canRetry: false });
    expect(await task()).toMatchObject({ date: tomorrow, quiz: { retryFrom: null, retryUsed: false } });
    await expect(buyLessonRetryFor(orgId, foreman, taskId, at(day, '10:05'))).rejects.toThrow(/no retry/);
    // Tomorrow it's a fresh free try, and passing it then finishes it.
    expect(await takeLessonFor(orgId, foreman, taskId, right, at(tomorrow, '09:00'))).toMatchObject({ passed: true, xp: 38 });
  });

  it('a retry needs enough XP; a weekly lesson moves a week', async () => {
    const { orgId, foreman, taskId, day } = await setUp('nextWeek');
    await db().doc(`${paths.users(orgId)}/${foreman}`).update({ xpTotal: 20 });
    expect((await takeLessonFor(orgId, foreman, taskId, {}, at(day, '10:00'))).movedTo).toBe(addDays(day, 7));
    await expect(buyLessonRetryFor(orgId, foreman, taskId, at(day, '10:01'))).rejects.toThrow(/costs 50 XP and you have 20/);
    // Someone else can't take or buy it.
    await expect(takeLessonFor(orgId, 'someone-else', taskId, right, at(day, '10:02'))).rejects.toThrow(/someone else/);
  });
});

describe('sending reports to Procore', () => {
  // A small stand-in for Procore: sign-in, companies, projects and the Daily Log.
  type Seen = { method: string; path: string; company: string | undefined; body: string };
  const seen: Seen[] = [];
  let failNext: string | null = null;
  // What the stand-in Procore has, for importing projects (tests change it to see a refresh).
  const procore = {
    harbour: { id: 901, name: 'Harbour Tower', address: '1 Quay Street', city: 'Mombasa', zip: null, country_code: 'KE', tz_name: null as string | null, time_zone: 'Eastern Africa Time' },
    harbourLocations: [
      { id: 11, name: 'Tower', node_name: 'Tower', parent_id: null },
      { id: 12, name: 'Tower > Level 1', node_name: 'Level 1', parent_id: 11 },
      { id: 13, name: 'Podium', node_name: 'Podium', parent_id: null },
    ],
    // Riverside's Budget: cost code 03-300 has two lines (labour and materials); 01-100 has nothing on it.
    budgetRows: [
      { id: 71, cost_code_id: 3, cost_code: '03-300 - Cast-in-Place Concrete', original_budget_amount: '100000.00', budget_modifications: '20000.00', currency_configuration: { currency_iso_code: 'USD' } },
      { id: 72, cost_code_id: 3, cost_code: '03-300 - Cast-in-Place Concrete', original_budget_amount: 50000, budget_modifications: 0, revised_budget: '45000.50' },
      { id: 73, cost_code_id: 9, cost_code: '09-900 - Painting', original_budget_amount: '30000', budget_modifications: null },
      { id: 74, cost_code_id: 1, cost_code: '01-100 - General Requirements', original_budget_amount: '0.00', budget_modifications: '0.00' },
    ] as Record<string, unknown>[],
    /** Advanced Forecasting rows, or null when the company doesn't use it (Procore answers 404). */
    forecasting: [
      { budget_line_item_id: 71, start_date: '2026-12-01', end_date: '2027-01-15' },
      { budget_line_item_id: 72, start_date: '2026-11-20', end_date: '2027-01-10' },
    ] as Record<string, unknown>[] | null,
  };
  let server: Server;
  const env = ['PROCORE_CLIENT_ID', 'PROCORE_CLIENT_SECRET', 'PROCORE_LOGIN_BASE', 'PROCORE_API_BASE', 'PROCORE_REDIRECT_URI'];

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const path = req.url ?? '';
        seen.push({ method: req.method ?? '', path, company: req.headers['procore-company-id'] as string | undefined, body });
        const send = (status: number, json: unknown) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
        if (failNext && path.includes(failNext)) {
          failNext = null;
          return send(503, { error: 'busy' });
        }
        if (path === '/oauth/token') {
          const form = new URLSearchParams(body);
          if (form.get('client_secret') !== 'test-secret') return send(401, {});
          if (form.get('grant_type') === 'client_credentials') return send(200, { access_token: 'app-token', expires_in: 7200 });
          const code = form.get('code');
          return code === 'good' ? send(200, { access_token: 'user-token' }) : code === 'two' ? send(200, { access_token: 'user-token-2' }) : send(400, {});
        }
        const auth = req.headers.authorization;
        if (path === '/rest/v1.0/companies' && auth === 'Bearer user-token') return send(200, [{ id: 111, name: 'Demo Construction Ltd' }]);
        if (path === '/rest/v1.0/companies' && auth === 'Bearer user-token-2') return send(200, [{ id: 111, name: 'Demo Construction Ltd' }, { id: 222, name: 'Other Builders' }]);
        if (path === '/rest/v1.0/projects?company_id=222') return send(401, {}); // Hasn't installed Site Streak (Procore's sandbox answers 401).
        if (auth !== 'Bearer app-token') return send(401, {});
        if (path === '/rest/v1.0/projects?company_id=111') return send(200, [{ id: 900, name: 'Riverside Apartments', active: true }, { id: 901, name: 'Harbour Tower', active: true }]);
        if (path === '/rest/v1.0/projects/901?company_id=111') return send(200, procore.harbour);
        if (path === '/rest/v1.0/projects/901/locations?page=1&per_page=100') return send(200, procore.harbourLocations);
        if (path === '/rest/v1.0/budget_views?project_id=900') return send(200, [{ id: 40, name: 'Cost Report' }, { id: 41, name: 'Procore Standard Budget' }]);
        if (path === '/rest/v1.0/budget_views/41/detail_rows?project_id=900&page=1&per_page=100') return send(200, procore.budgetRows);
        if (path === '/rest/v2.0/companies/111/projects/900/advanced_forecastings/rows?budget_view_id=41' && procore.forecasting) return send(200, { data: procore.forecasting });
        if (path === '/rest/v1.0/projects/900/notes_logs' && req.method === 'POST') return send(201, { id: 5001 });
        if (path === '/rest/v1.0/projects/900/manpower_logs' && req.method === 'POST') return send(201, { id: 6001 });
        return send(404, {});
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    Object.assign(process.env, {
      PROCORE_CLIENT_ID: 'test-client',
      PROCORE_CLIENT_SECRET: 'test-secret',
      PROCORE_LOGIN_BASE: `http://127.0.0.1:${port}`,
      PROCORE_API_BASE: `http://127.0.0.1:${port}`,
      PROCORE_REDIRECT_URI: 'https://example.test/procoreCallback',
    });
  });
  afterAll(() => {
    for (const k of env) delete process.env[k];
    server.close();
  });

  async function connected() {
    const { orgId, uid } = await seedOrg();
    const admin = { uid: uid('admin'), orgId };
    const { url } = await startProcoreLinkFor(admin);
    const state = new URL(url).searchParams.get('state')!;
    return { orgId, uid, admin, state };
  }

  /** Grace's daily report for today, with answers and a photo, sent from the phone. */
  async function sendReport(orgId: string, foreman: string) {
    const taskId = `${today()}-report`;
    const photoPath = `orgs/${orgId}/zones/zone-a/submissions/${taskId}/p1.jpg`;
    await getStorage().bucket().file(photoPath).save(Buffer.from('fake jpeg bytes'), { contentType: 'image/jpeg' });
    // Another company's photo, which this report names as its own (the path comes from the phone).
    const stolenPath = 'orgs/another-company/zones/zone-a/submissions/their-task/p2.jpg';
    await getStorage().bucket().file(stolenPath).save(Buffer.from('another company’s photo'), { contentType: 'image/jpeg' });
    const at = Timestamp.fromMillis(zonedTimeToUtc(today(), '08:00', DEMO_TIMEZONE));
    await db().doc(`${paths.submissions(orgId)}/${taskId}`).set({
      taskId, templateId: 'daily-site-report', authorId: foreman, zoneId: 'zone-a',
      answers: { weather: 'Light rain', labour: 14, photos: ['p1'], delays: 'Crane late', tomorrow: 'Strip formwork' },
      photos: [
        { id: 'p1', fieldId: 'photos', storagePath: photoPath, capturedAt: at, gps: null, sha256: 'a'.repeat(64), bytes: 15 },
        { id: 'p2', fieldId: 'photos', storagePath: stolenPath, capturedAt: at, gps: null, sha256: 'b'.repeat(64), bytes: 23 },
      ],
      gps: null, startedAt: at, capturedAt: at, syncedAt: Timestamp.now(),
    });
    await handleSubmission(orgId, taskId);
    return `${taskId}_procore`;
  }

  it('the admin links their own Procore company by signing in; the link expires and can’t be reused', async () => {
    const { orgId, admin, state } = await connected();
    expect(await procoreCallbackFor({ code: 'bad', state })).toMatchObject({ status: 400 });
    expect(await procoreCallbackFor({ code: 'good', state: `${orgId}.not-the-nonce` })).toMatchObject({ status: 400, message: expect.stringMatching(/expired/) });
    expect(await procoreCallbackFor({ code: 'good', state })).toEqual({ status: 200, message: expect.stringMatching(/Connected to Demo Construction Ltd/) });
    expect(await get(`${paths.connections(orgId)}/procore`)).toMatchObject({ companyId: 111, companyName: 'Demo Construction Ltd', linkedById: admin.uid, projects: {} });
    // The same sign-in can't be used again.
    expect(await procoreCallbackFor({ code: 'good', state })).toMatchObject({ status: 400 });
  });

  it('imports Procore projects with their top-level locations as zones, and a refresh follows changes', async () => {
    const { orgId, admin, state } = await connected();
    await procoreCallbackFor({ code: 'good', state });
    // Procore's time zone isn't one we can read: it takes the company's other project's, and says so.
    expect(await importProcoreProjectsFor(admin, [901, 901])).toEqual({ imported: 1, checkTimeZone: ['Harbour Tower'] });
    const conn = await get(`${paths.connections(orgId)}/procore`);
    const [harbourId] = Object.entries(conn.projects as Record<string, number>).find(([, id]) => id === 901)!;
    expect(await get(`${paths.projects(orgId)}/${harbourId}`)).toMatchObject({ name: 'Harbour Tower', address: '1 Quay Street, Mombasa, KE', timezone: DEMO_TIMEZONE, baselineId: null });
    const zonesOf = async () =>
      (await db().collection(paths.zones(orgId)).where('projectId', '==', harbourId).get()).docs.map((d) => [d.get('name'), d.get('procoreLocationId')]).sort();
    expect(await zonesOf()).toEqual([['Podium', 13], ['Tower', 11]]); // Level 1 is inside Tower.
    // Importing it again does nothing.
    expect((await importProcoreProjectsFor(admin, [901])).imported).toBe(0);

    // In Procore: renamed, a location renamed and one added. A zone made in Site Streak with the same name is linked, not doubled.
    await db().collection(paths.zones(orgId)).add({ name: 'car park', projectId: harbourId, geofence: null, createdAt: Timestamp.now() });
    procore.harbour = { ...procore.harbour, name: 'Harbour Tower (Phase 1)', tz_name: 'Africa/Nairobi' };
    procore.harbourLocations = [
      { id: 11, name: 'Main Tower', node_name: 'Main Tower', parent_id: null },
      { id: 13, name: 'Podium', node_name: 'Podium', parent_id: null },
      { id: 14, name: 'Car Park', node_name: 'Car Park', parent_id: null },
      { id: 15, name: 'Gatehouse', node_name: 'Gatehouse', parent_id: null },
    ];
    expect(await refreshFromProcoreFor(admin)).toEqual({ projects: 1, projectsRenamed: 1, zonesAdded: 1, zonesRenamed: 1, missing: [] });
    expect(await zonesOf()).toEqual([['Gatehouse', 15], ['Main Tower', 11], ['Podium', 13], ['car park', 14]]);
    // The time zone isn't changed by a refresh.
    expect(await get(`${paths.projects(orgId)}/${harbourId}`)).toMatchObject({ name: 'Harbour Tower (Phase 1)', timezone: DEMO_TIMEZONE });
  });

  it('a login in several companies: the admin picks theirs, and only one that has Site Streak installed links', async () => {
    const { orgId, admin, state } = await connected();
    expect(await procoreCallbackFor({ code: 'two', state })).toEqual({ status: 200, message: expect.stringMatching(/pick which Procore company/) });
    expect((await get(`${paths.connections(orgId)}/procoreChoices`)).companies).toEqual([
      { id: 111, name: 'Demo Construction Ltd' },
      { id: 222, name: 'Other Builders' },
    ]);
    await expect(chooseProcoreCompanyFor(admin, 333)).rejects.toThrow(/Sign in with Procore again/);
    await expect(chooseProcoreCompanyFor(admin, 222)).rejects.toThrow(/isn’t installed in Other Builders’s Procore/);
    expect(await chooseProcoreCompanyFor(admin, 111)).toEqual({ companyName: 'Demo Construction Ltd' });
    expect((await get(`${paths.connections(orgId)}/procore`)).companyId).toBe(111);
    expect((await db().doc(`${paths.connections(orgId)}/procoreChoices`).get()).exists).toBe(false);
  });

  it('a report goes to the project’s Daily Log: every answer and the photo as a Notes entry, the labour as Manpower', async () => {
    const { orgId, uid, state } = await connected();
    await procoreCallbackFor({ code: 'good', state });
    await db().doc(`${paths.taskTemplates(orgId)}/daily-site-report`).update({ procore: { target: 'dailyLog', when: 'sent', fields: { labour: 'workers' } } });

    // Not matched to a Procore project yet: it fails with what to do.
    const job = await sendReport(orgId, uid('foreman'));
    expect(await get(`${paths.outbox(orgId)}/${job}`)).toMatchObject({ status: 'pending', submissionId: `${today()}-report`, label: `Daily site report · Block A · ${new Date(`${today()}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })} · Grace Foreman` });
    expect(await deliverProcore(orgId, job)).toBe('failed');
    expect((await get(`${paths.outbox(orgId)}/${job}`)).lastError).toMatch(/Match Riverside Apartments to a Procore project/);

    await db().doc(`${paths.connections(orgId)}/procore`).update({ projects: { riverside: 900 } });
    await db().doc(`${paths.outbox(orgId)}/${job}`).update({ status: 'pending', attempts: 0 });
    seen.length = 0;
    failNext = 'manpower_logs'; // Procore is busy for the second part.
    const now = new Date();
    expect(await deliverProcore(orgId, job, now)).toBe('pending');
    const waiting = await get(`${paths.outbox(orgId)}/${job}`);
    expect(waiting).toMatchObject({ parts: { notes: 5001 }, attempts: 1, lastError: 'Procore answered 503.' });
    expect(waiting.nextAttemptAt.toMillis()).toBe(now.getTime() + 5 * 60_000);
    const notes = seen.find((r) => r.path.endsWith('/notes_logs'))!;
    expect(notes.company).toBe('111');
    expect(notes.body).toContain('Daily site report · Block A · by Grace Foreman (from Site Streak)');
    expect(notes.body).toContain('Weather: Light rain');
    expect(notes.body).toContain('Delays and cause: Crane late');
    expect(notes.body).not.toContain('Labour on site'); // That went to Manpower.
    expect(notes.body).toContain(`name="notes_log[date]"\r\n\r\n${today()}`);
    expect(notes.body).toContain('filename="p1.jpg"');
    expect(notes.body).toContain('fake jpeg bytes');
    // Only the report's own photo folder is read: the other company's photo isn't sent on.
    expect(notes.body).not.toContain('another company');
    expect(notes.body).not.toContain('filename="p2.jpg"');

    // The hourly job wakes it when its time comes; only the Manpower entry is sent again.
    expect(await wakeDueSends(now)).toBe(0);
    expect(await wakeDueSends(new Date(now.getTime() + 6 * 60_000))).toBeGreaterThanOrEqual(1);
    seen.length = 0;
    expect(await deliverProcore(orgId, job)).toBe('sent');
    expect(seen.map((r) => r.path).filter((p) => p.includes('_logs'))).toEqual(['/rest/v1.0/projects/900/manpower_logs']);
    expect(JSON.parse(seen.find((r) => r.path.endsWith('/manpower_logs'))!.body)).toEqual({
      manpower_log: { date: today(), num_workers: 14, notes: 'Daily site report · Block A (from Site Streak)' },
    });
    expect(await get(`${paths.outbox(orgId)}/${job}`)).toMatchObject({ status: 'sent', parts: { notes: 5001, manpower: 6001 }, lastError: null });
  });

  it('brings a matched project’s budget in as work packages: one per cost code, revised budget, forecasting dates', async () => {
    const { orgId, uid, admin, state } = await connected();
    await procoreCallbackFor({ code: 'good', state });
    const pm = { uid: uid('projectManager'), orgId, role: 'projectManager' as const, admin: false };
    await expect(procoreBudgetFor(pm, 'riverside')).rejects.toThrow(/isn’t matched to a Procore project yet/);
    await db().doc(`${paths.connections(orgId)}/procore`).update({ projects: { riverside: 900 } });

    expect(await procoreBudgetFor(pm, 'riverside')).toEqual({
      currency: 'USD',
      skipped: 1,
      datesFromProcore: true,
      packages: [
        // 120,000 + 45,000.50, from the earliest line's start to the latest's finish.
        { costCodeId: 3, code: '03-300', name: 'Cast-in-Place Concrete', budget: 165000.5, start: '2026-11-20', finish: '2027-01-15' },
        // Its line has no forecasting dates: none.
        { costCodeId: 9, code: '09-900', name: 'Painting', budget: 30000, start: null, finish: null },
      ],
    });
    // Read with the standard budget view, for the company that installed Site Streak.
    expect(seen.filter((r) => r.path.includes('budget')).every((r) => r.company === '111' && r.method === 'GET')).toBe(true);

    // No Advanced Forecasting: the packages come without dates.
    procore.forecasting = null;
    const undated = await procoreBudgetFor({ ...admin, role: 'admin', admin: true }, 'riverside');
    expect(undated.datesFromProcore).toBe(false);
    expect(undated.packages.map((p) => p.start)).toEqual([null, null]);

    // Only those who may see the money.
    await expect(procoreBudgetFor({ uid: uid('siteManager'), orgId, role: 'siteManager', admin: false }, 'riverside')).rejects.toThrow(/Only admins, construction managers/);
    await db().doc(`${paths.users(orgId)}/${uid('projectManager')}`).update({ projectIds: [] });
    await expect(procoreBudgetFor(pm, 'riverside')).rejects.toThrow(/Only admins/);
  });

  it('forms not set to go to Procore, or set for after review, aren’t sent when the report arrives', async () => {
    const { orgId, uid, state } = await connected();
    await procoreCallbackFor({ code: 'good', state });
    const job = await sendReport(orgId, uid('foreman'));
    expect((await db().doc(`${paths.outbox(orgId)}/${job}`).get()).exists).toBe(false);
    await db().doc(`${paths.taskTemplates(orgId)}/daily-site-report`).update({ procore: { target: 'dailyLog', when: 'reviewed', fields: {} } });
    expect((await db().doc(`${paths.outbox(orgId)}/${job}`).get()).exists).toBe(false);
  });
});

describe('open leagues', () => {
  it('mixes companies that switched them on, shares only first name, character and standing, and moves people at week end', async () => {
    const a = await seedOrg();
    const b = await seedOrg();
    const c = await seedOrg(); // Didn't switch them on.
    for (const o of [a, b]) await db().doc(paths.org(o.orgId)).update({ openLeague: true });
    const week = isoWeekId(today());
    const midweek = new Date(`${addDays(isoWeekStart(week), 2)}T12:00:00Z`);
    await db().doc(paths.openLeagueState).delete();
    // This week's table from an earlier run would share Grace's group.
    await db().recursiveDelete(db().collection(paths.openLeagueMembers(week)));
    // Only these two companies play (others may be left on from earlier tests).
    for (const o of (await db().collection('orgs').where('openLeague', '==', true).get()).docs) {
      if (o.id !== a.orgId && o.id !== b.orgId) await o.ref.update({ openLeague: false });
    }

    expect(await runOpenLeague(midweek)).toEqual({ moved: 0, started: 8 }); // 4 players in each company.
    const rows = await db().collection(paths.openLeagueMembers(week)).get();
    const mine = rows.docs.filter((d) => [a, b].some((o) => DEMO_PEOPLE.some((p) => p.role !== 'admin' && d.id === openIdFor(o.orgId, o.uid(p.role)))));
    expect(mine).toHaveLength(8);
    expect(rows.docs.some((d) => d.id === openIdFor(c.orgId, c.uid('foreman')))).toBe(false);
    for (const d of mine) {
      // Nothing but what may be shared: no surname, company, role or ids.
      expect(Object.keys(d.data()).sort()).toEqual([...OPEN_MEMBER_FIELDS].sort());
      openMemberSchema.parse(d.data());
      expect(JSON.stringify(d.data())).not.toMatch(new RegExp(`${a.orgId}|${b.orgId}|Foreman|foreman|Demo`));
    }
    const graceA = openIdFor(a.orgId, a.uid('foreman'));
    expect(await get(`${paths.openLeagueMembers(week)}/${graceA}`)).toMatchObject({ firstName: 'Grace', avatar: 'brix', costume: null, tier: 'bronze', group: 'bronze-1' });
    // Their company row points to it.
    expect((await get(`${paths.leagueMembers(a.orgId, week)}/${a.uid('foreman')}`)).open).toEqual({ id: graceA, group: 'bronze-1', tier: 'bronze' });
    // Running again in the same week changes nothing.
    expect(await runOpenLeague(new Date(midweek.getTime() + 3_600_000))).toEqual({ moved: 0, started: 0 });

    // A good week in her company league shows in the open table too.
    await db().doc(`${paths.leagueMembers(a.orgId, week)}/${a.uid('foreman')}`).update({ weeklyXp: 600 });
    await rerankLeague(a.orgId, week);
    expect(await get(`${paths.openLeagueMembers(week)}/${graceA}`)).toMatchObject({ points: 200, rank: 1 });

    // Monday noon UTC: the week is over everywhere. 8 playing, so 2 move up from Bronze.
    const nextWeek = isoWeekId(addDays(isoWeekStart(week), 7));
    const { moved } = await runOpenLeague(new Date(`${addDays(isoWeekStart(week), 7)}T12:00:00Z`));
    expect(moved).toBe(2);
    expect(await get(`${paths.users(a.orgId)}/${a.uid('foreman')}`)).toMatchObject({
      openTier: 'silver',
      lastOpenLeague: { weekId: week, tier: 'bronze', rank: 1, points: 200, move: 'up' },
      league: 'silver', // The company league is separate.
    });
    expect((await get(`${paths.users(b.orgId)}/${b.uid('projectManager')}`)).openTier).toBe('bronze');
    expect(await get(`${paths.openLeagueMembers(nextWeek)}/${graceA}`)).toMatchObject({ tier: 'silver', group: 'silver-1' });
  });
});

describe('company dashboard', () => {
  const live = (orgId: string) => get(`${paths.dashboard(orgId)}/live`);
  const riverside = async (orgId: string) => ((await live(orgId)).projects as { id: string; due: number; done: number; hsDue: number; hsDone: number }[]).find((p) => p.id === 'riverside')!;

  it('is built when the admin opens it, then kept up to date after reports and reviews', async () => {
    process.env.DASHBOARD_REFRESH_MS = '0';
    const { orgId, uid } = await seedOrg();
    const foreman = DEMO_PEOPLE_BY_ROLE.foreman;
    const reportId = `${today()}-report`;
    // Nobody has opened it: nothing is built or kept.
    await submit(orgId, `${today()}-rebar`, uid('foreman'), 'rebar-hold-point');
    expect((await db().doc(`${paths.dashboard(orgId)}/live`).get()).exists).toBe(false);

    await openDashboardFor(orgId);
    expect((await get(paths.org(orgId))).dashboardOn).toBe(true);
    const first = await live(orgId);
    expect(first.week).toBe(isoWeekId(today()));
    const before = await riverside(orgId);
    expect(before.due).toBeGreaterThan(before.done);
    // First names only, and the foreman's 12-day streak.
    expect(first.streaks).toEqual(expect.arrayContaining([expect.objectContaining({ name: foreman.name.split(' ')[0], days: 12 })]));
    expect((first.leaders as { name: string }[]).every((l) => !l.name.includes(' '))).toBe(true);
    expect(Object.keys(first.projectTops as object)).toContain('riverside');

    await submit(orgId, reportId, uid('foreman'), 'daily-site-report');
    // The emulators' own trigger may have handled it first and be waiting out its 30 s: rebuild now.
    await buildDashboard(orgId);
    expect((await riverside(orgId)).done).toBe(before.done + 1);

    const reviewId = `review_${reportId}`;
    await db().doc(`${paths.reviews(orgId)}/${reviewId}`).set({
      submissionId: reportId, taskId: reportId, reviewerId: uid('siteManager'), authorId: uid('foreman'),
      stars: 3, checks: { photosMatchWork: 'yes' }, comment: 'Good', crossSite: false, auditedBy: null, createdAt: Timestamp.now(),
    });
    await handleReview(orgId, reviewId);
    await buildDashboard(orgId);
    const after = await live(orgId);
    expect((after.feed as { name: string; text: string; xp: number }[])[0]).toMatchObject({ name: foreman.name.split(' ')[0], text: 'finished the daily site report', xp: 103 });
    expect((after.leaders as { name: string; xp: number }[]).find((l) => l.name === foreman.name.split(' ')[0])?.xp).toBe(310 + 103);
  });

  it('counts H&S forms due so far this week, and done', async () => {
    const { orgId, uid } = await seedOrg();
    await db().doc(`${paths.taskTemplates(orgId)}/hs-check`).set({ ...Object.values(STARTER_FORMS).find((f) => f.category === 'healthSafety')!, active: false });
    const hsTask = { kind: 'recurring', title: 'H&S check', templateId: 'hs-check', assigneeId: uid('foreman'), assignedById: null, zoneId: 'zone-a', projectId: 'riverside', date: today(), dueAt: null, status: 'open', dependsOn: [], parentTaskId: null, order: 9, xp: 30, submissionId: null, createdAt: Timestamp.now() };
    await db().doc(`${paths.tasks(orgId)}/hs-1`).set(hsTask);
    await db().doc(`${paths.tasks(orgId)}/hs-2`).set({ ...hsTask, status: 'submitted' });
    // Next week's doesn't count yet.
    await db().doc(`${paths.tasks(orgId)}/hs-3`).set({ ...hsTask, date: addDays(today(), 7) });
    await openDashboardFor(orgId);
    expect(await riverside(orgId)).toMatchObject({ hsDue: 2, hsDone: 1 });
  });

  it('lists streak milestones reached and last week\'s Diamond Cup winners, for the TVs to cheer', async () => {
    const { orgId, uid } = await seedOrg();
    const week = isoWeekId(today());
    const lastWeek = isoWeekId(addDays(today(), -7));
    await db().doc(`${paths.users(orgId)}/${uid('foreman')}`).update({ streak: 30 });
    await db().doc(`${paths.users(orgId)}/${uid('siteManager')}`).update({ streak: 31, trophies: [{ weekId: lastWeek, place: 2, points: 140 }, { weekId: '2020-W01', place: 1, points: 90 }] });
    await db().doc(paths.org(orgId)).update({ leagueWeek: week });
    await openDashboardFor(orgId);
    const first = await live(orgId);
    expect(first.milestones).toEqual([expect.objectContaining({ name: DEMO_PEOPLE_BY_ROLE.foreman.name.split(' ')[0], days: 30 })]);
    expect(first.cupWinners).toEqual([expect.objectContaining({ name: DEMO_PEOPLE_BY_ROLE.siteManager.name.split(' ')[0], place: 2, week: lastWeek })]);
    // A refresh without everyone's details keeps the winners.
    await buildDashboard(orgId);
    expect((await live(orgId)).cupWinners).toHaveLength(1);
  });

  it('refreshes at most once per window: a second event while one waits leaves it to that one', async () => {
    const { orgId } = await seedOrg();
    await openDashboardFor(orgId);
    process.env.DASHBOARD_REFRESH_MS = '400';
    // Just refreshed: a person waiting (a lesson) doesn't wait; a report waits for the next slot.
    expect(await queueDashboardRefresh(orgId, { canWait: false })).toBe(false);
    const [a, b] = await Promise.all([queueDashboardRefresh(orgId), new Promise((r) => setTimeout(r, 50)).then(() => queueDashboardRefresh(orgId))]);
    expect([a, b]).toEqual([true, false]);
    process.env.DASHBOARD_REFRESH_MS = '0';
    // The hourly job's rebuild works without the throttle.
    await buildDashboard(orgId);
  });
});

describe('admin charts', () => {
  const chart = (over: Record<string, unknown>) => ({
    title: 'Labour on site', formId: 'daily-site-report', fieldId: 'labour', fieldLabel: 'Labour on site', fieldType: 'number',
    kind: 'weekly', answer: null, sum: 'total', projectId: null, colour: 'teal', createdById: 'x', createdAt: Timestamp.now(), ...over,
  });
  async function make(orgId: string, id: string, over: Record<string, unknown>) {
    const ref = db().doc(`${paths.dashCharts(orgId)}/${id}`);
    await ref.set(chart(over));
    await handleChartWrite(orgId, id, (await ref.get()).data());
    return async () => (await ref.get()).data()!;
  }
  /** A daily report with these answers, sent now, through the task engine. */
  async function report(orgId: string, authorId: string, taskId: string, answers: Record<string, unknown>) {
    await db().doc(`${paths.submissions(orgId)}/${taskId}`).set({
      taskId, templateId: 'daily-site-report', authorId, zoneId: 'zone-a', answers, photos: [], gps: null,
      startedAt: Timestamp.now(), capturedAt: Timestamp.now(), syncedAt: Timestamp.now(),
    });
    await handleSubmission(orgId, taskId);
  }

  it('counts the last 12 weeks when made, then adds each new report; a change of question counts again', async () => {
    const { orgId, uid } = await seedOrg();
    const week = isoWeekId(today());
    const labour = await make(orgId, 'labour', {});
    const before = (await labour()).stats;
    expect(before.key).toBe('daily-site-report|labour||');
    const was = before.weeks[week] ?? { n: 0, total: 0 };

    await report(orgId, uid('foreman'), `${today()}-report`, { weather: 'Heavy rain', labour: 12 });
    expect((await labour()).stats.weeks[week]).toMatchObject({ n: was.n + 1, total: was.total + 12 });

    // Now about the weather: counted again from scratch, by answer.
    await db().doc(`${paths.dashCharts(orgId)}/labour`).update({ fieldId: 'weather', fieldLabel: 'Weather', fieldType: 'pickList', kind: 'split' });
    await handleChartWrite(orgId, 'labour', (await db().doc(`${paths.dashCharts(orgId)}/labour`).get()).data());
    const weather = (await labour()).stats;
    expect(weather.key).toBe('daily-site-report|weather||');
    expect(weather.weeks[week].answers['Heavy rain']).toBeGreaterThanOrEqual(1);
  });

  it('days since an answer: remembers when it last came up; charts for another project leave reports out', async () => {
    const { orgId, uid } = await seedOrg();
    const rain = await make(orgId, 'rain', { title: 'Days since heavy rain', fieldId: 'weather', fieldType: 'pickList', kind: 'daysSince', answer: 'Heavy rain' });
    const other = await make(orgId, 'other', { projectId: 'some-other-project' });
    await report(orgId, uid('foreman'), `${today()}-report`, { weather: 'Heavy rain', labour: 9 });
    const stats = (await rain()).stats;
    expect(stats.lastAt.toMillis()).toBeGreaterThan(Date.now() - 60_000);
    expect(stats.weeks[isoWeekId(today())].total).toBeGreaterThanOrEqual(1);
    expect((await other()).stats.weeks).toEqual({});
  });
});

describe('office TVs', () => {
  it('a TV gets a code, the admin pairs it with a name, and unpairing cuts it off', async () => {
    const { orgId, uid } = await seedOrg();
    const tv = await getAuth().createUser({}); // An anonymous sign-in, as the TV page makes.
    const first = await startTvPairingFor(tv.uid);
    expect(first.code).toMatch(/^\d{6}$/);
    // Asking again while it's still good gives the same code.
    expect((await startTvPairingFor(tv.uid)).code).toBe(first.code);

    const admin = { uid: uid('admin'), orgId };
    await expect(pairTvFor(admin, { code: '000000', name: 'Reception' })).rejects.toThrow(/isn’t right or has run out/);
    await expect(pairTvFor(admin, { code: first.code, name: '' })).rejects.toThrow(/name/);
    await pairTvFor(admin, { code: ` ${first.code.slice(0, 3)} ${first.code.slice(3)} `, name: 'Reception' });
    expect((await getAuth().getUser(tv.uid)).customClaims).toEqual({ displayOrgId: orgId });
    expect(await get(`${paths.displays(orgId)}/${tv.uid}`)).toMatchObject({ name: 'Reception', view: 'grid', seconds: 15, from: '06:00', to: '18:00' });
    expect((await get(`${paths.tvPairings}/${first.code}`)).pairedOrgId).toBe(orgId);
    // A code works once.
    await expect(pairTvFor(admin, { code: first.code, name: 'Again' })).rejects.toThrow(/isn’t right or has run out/);

    await unpairTvFor(admin, { tvId: tv.uid });
    expect((await db().doc(`${paths.displays(orgId)}/${tv.uid}`).get()).exists).toBe(false);
    await expect(getAuth().getUser(tv.uid)).rejects.toThrow();
    await expect(unpairTvFor(admin, { tvId: tv.uid })).rejects.toThrow(/isn’t paired/);
  });

  it('codes run out after 10 minutes and are cleared away; a signed-in person can’t be paired as a TV', async () => {
    const { orgId, uid } = await seedOrg();
    const tv = await getAuth().createUser({});
    const old = await startTvPairingFor(tv.uid, new Date(Date.now() - 11 * 60_000));
    await expect(pairTvFor({ uid: uid('admin'), orgId }, { code: old.code, name: 'Office' })).rejects.toThrow(/run out/);
    const fresh = await startTvPairingFor(tv.uid);
    expect(fresh.code).not.toBe(old.code);
    expect((await db().doc(`${paths.tvPairings}/${old.code}`).get()).exists).toBe(false);
    await cleanupTvPairings(new Date(Date.now() + 2 * 60 * 60_000));
    expect((await db().doc(`${paths.tvPairings}/${fresh.code}`).get()).exists).toBe(false);

    const person = await getAuth().createUser({ email: `tv-test-${Date.now()}@demo.test`, password: 'test-only-123' });
    const code = (await startTvPairingFor(person.uid)).code;
    await expect(pairTvFor({ uid: uid('admin'), orgId }, { code, name: 'Laptop' })).rejects.toThrow(/isn’t right/);
  });
});

describe('the XP shop', () => {
  it('buys rain days (streak freezes) with XP, up to 3, at the company’s price', async () => {
    const { orgId, uid } = await seedOrg();
    const foreman = uid('foreman');
    const user = () => get(`${paths.users(orgId)}/${foreman}`);
    const league = `${paths.leagueMembers(orgId, isoWeekId(today()))}/${foreman}`;
    await db().doc(`${paths.users(orgId)}/${foreman}`).update({ streakFreezes: 1, xpTotal: 500 });
    await db().doc(paths.org(orgId)).update({ prices: { lessonRetry: 50, streakFreeze: 150 } });
    const leagueBefore = (await get(league)).weeklyXp as number;

    expect(await buyStreakFreezeFor(orgId, foreman)).toEqual({ price: 150, streakFreezes: 2 });
    expect(await user()).toMatchObject({ streakFreezes: 2, xpTotal: 350 });
    expect((await get(league)).weeklyXp).toBe(Math.max(0, leagueBefore - 150));
    expect(await buyStreakFreezeFor(orgId, foreman)).toEqual({ price: 150, streakFreezes: 3 });
    await expect(buyStreakFreezeFor(orgId, foreman)).rejects.toThrow(/most you can hold/);
    const spent = await db().collection(paths.xpEvents(orgId)).where('userId', '==', foreman).where('source', '==', 'purchase').get();
    expect(spent.docs.map((d) => [d.get('amount'), d.get('label')])).toEqual([
      [-150, 'Rain day'],
      [-150, 'Rain day'],
    ]);

    await db().doc(`${paths.users(orgId)}/${foreman}`).update({ streakFreezes: 0, xpTotal: 100 });
    await expect(buyStreakFreezeFor(orgId, foreman)).rejects.toThrow(/costs 150 XP and you have 100/);
  });

  it('a company that never set prices uses the defaults', async () => {
    const { orgId, uid } = await seedOrg();
    await db().doc(`${paths.users(orgId)}/${uid('siteManager')}`).update({ streakFreezes: 0 });
    expect((await buyStreakFreezeFor(orgId, uid('siteManager'))).price).toBe(200);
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

  it('the admin invites many people from a sheet: all or nobody, and never someone else’s invite', async () => {
    const { orgId, uid } = await seedOrg();
    const admin = (data: unknown) => as(uid('admin'), { orgId, role: 'admin' }, data);
    const stamp = Date.now();
    const nia = { line: 2, name: 'Nia Okoth', email: `nia-${stamp}@demo.test`, role: 'foreman', projectIds: [], zoneIds: ['zone-b'] };
    const tom = { line: 3, name: 'Tom Kato', email: `tom-${stamp}@demo.test`, role: 'projectManager', projectIds: ['riverside'], zoneIds: [] };

    // One bad row: nobody is invited.
    const bad = await inviteBulk.run(admin({ rows: [nia, tom, { ...tom, line: 4, email: 'foreman@demo.test' }, { ...tom, line: 5, email: `x-${stamp}@demo.test`, zoneIds: ['nowhere'] }] }));
    expect(bad.problems).toEqual(['Row 4: foreman@demo.test is already in your company.', 'Row 5: one of those projects or zones isn’t in your company.']);
    expect((await db().doc(invitePath(nia.email)).get()).exists).toBe(false);

    // Someone already invited by another company can't be taken over, by sheet or one at a time.
    await db().doc(invitePath(`taken-${stamp}@demo.test`)).set({ orgId: 'someone-else', email: `taken-${stamp}@demo.test` });
    expect((await inviteBulk.run(admin({ rows: [{ ...tom, email: `taken-${stamp}@demo.test` }] }))).problems).toEqual([`taken-${stamp}@demo.test already has an invite from another company.`]);
    await expect(inviteMember.run(admin({ email: `taken-${stamp}@demo.test`, name: 'T', role: 'foreman', projectIds: [], zoneIds: [] }))).rejects.toThrow(/another company/);

    const ok = await inviteBulk.run(admin({ rows: [nia, tom] }));
    expect(ok).toEqual({ problems: [], invited: 2, emailed: 0 });
    // A zone brings its project.
    expect(await get(invitePath(nia.email))).toMatchObject({ orgId, name: 'Nia Okoth', role: 'foreman', projectIds: ['riverside'], zoneIds: ['zone-b'], invitedById: uid('admin') });
    expect(await get(invitePath(tom.email))).toMatchObject({ role: 'projectManager', projectIds: ['riverside'] });
    await expect(inviteBulk.run(as(uid('siteManager'), { orgId, role: 'siteManager' }, { rows: [nia] }))).rejects.toThrow(/admin/);
  });

  it('anyone signed in can create a company and becomes its admin, with the default forms', async () => {
    const me = await account();
    const { orgId } = await createCompany.run(as(me.uid, { email: me.email, email_verified: true }, { companyName: 'Acme Build', yourName: 'Ana' }));
    expect(await get(paths.org(orgId))).toMatchObject({ name: 'Acme Build', demo: false });
    expect(await get(`${paths.users(orgId)}/${me.uid}`)).toMatchObject({ name: 'Ana', role: 'admin', avatar: 'brix' });
    expect((await db().collection(paths.taskTemplates(orgId)).get()).size).toBe(DEFAULT_FORM_IDS.length);
    expect((await getAuth().getUser(me.uid)).customClaims).toEqual({ orgId, role: 'admin' });
    // The starter forms' jobs are in Assign straight away, not after the next hourly run.
    const jobs = await db().collection(paths.schedules(orgId)).get();
    expect(jobs.docs.map((d) => d.id)).toContain('f_site-walk_siteManager_all_0900');
    expect(await get(`${paths.taskTemplates(orgId)}/site-walk`)).toMatchObject({ jobsMade: true });
    // A sign-in whose token is out of date (no company in it yet) still can't make a second one.
    await expect(createCompany.run(as(me.uid, { email: me.email, email_verified: true }, { companyName: 'Second', yourName: 'Ana' }))).rejects.toThrow(/already in a company/);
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

  it('emails the invite to the person invited, a capped number a day, and keeps how it went on the invite', async () => {
    const { orgId, uid } = await seedOrg();
    const run = `inv${Date.now()}`;
    const email = `${run}@demo.test`;
    // Made without sending (email isn't set up in tests), as invites were before emails existed.
    await inviteMember.run(as(uid('admin'), { orgId, role: 'admin' }, { email, name: 'Nia Otieno', role: 'foreman', projectIds: [], zoneIds: [] }));
    const mails: Mail[] = [];
    const mailer: Mailer = async (mail) => {
      mails.push(mail);
      return { status: 'sent', detail: 'Resend id 7' };
    };
    const day = new Date(Date.UTC(2002, 0, Number(run.slice(-2)) % 28 + 1));
    await db().doc(`ops/mail/days/${day.toISOString().slice(0, 10)}`).delete();

    expect(await emailInviteFor(orgId, email, 'Sam Admin', mailer, day)).toEqual({ status: 'sent', detail: 'Resend id 7' });
    expect(mails[0]!.to).toBe(email);
    expect(mails[0]!.subject).toBe('Sam invited you to Site Streak');
    expect(mails[0]!.text).toContain('Hi Nia,');
    expect(mails[0]!.text).toContain('as foreman');
    expect(mails[0]!.text).toContain(`sign up with this email: ${email}`);
    expect((await db().doc(`invites/${email}`).get()).get('lastEmail')).toEqual({ status: 'sent', at: Timestamp.fromDate(day) });
    const log = (await db().collection(paths.mailLog).where('to', '==', email).get()).docs.map((d) => d.data());
    expect(log.map((m) => [m.kind, m.status, m.orgId])).toEqual(expect.arrayContaining([['invite', 'sent', orgId]]));

    // Another company's invite, or none, isn't emailed.
    expect(await emailInviteFor('other-org', email, 'Sam', mailer, day)).toEqual({ status: 'skipped', detail: 'No invite' });
    expect(await emailInviteFor(orgId, `nobody-${run}@demo.test`, 'Sam', mailer, day)).toEqual({ status: 'skipped', detail: 'No invite' });

    // A failed send is kept so the admin sees it.
    expect(await emailInviteFor(orgId, email, 'Sam', async () => ({ status: 'failed', detail: '422: bad' }), day)).toMatchObject({ status: 'failed' });
    expect((await db().doc(`invites/${email}`).get()).get('lastEmail.status')).toBe('failed');

    // Past the day's cap, nothing more is sent.
    await db().doc(`ops/mail/days/${day.toISOString().slice(0, 10)}`).set({ invite: INVITE_EMAILS_PER_DAY }, { merge: true });
    expect(await emailInviteFor(orgId, email, 'Sam', mailer, day)).toEqual({ status: 'skipped', detail: `Over ${INVITE_EMAILS_PER_DAY} invite emails today.` });
    expect(mails).toHaveLength(1);
  });

  it('invites must use the company’s own projects and zones', async () => {
    const { orgId, uid } = await seedOrg();
    await expect(
      inviteMember.run(as(uid('admin'), { orgId, role: 'admin' }, { email: 'y@demo.test', name: 'Y', role: 'foreman', projectIds: ['someone-elses'], zoneIds: [] })),
    ).rejects.toThrow(/no longer exists/);
  });

  it('admins change roles and zones, give the admin tick, can’t take away their own admin rights, and can remove people', async () => {
    const { orgId, uid } = await seedOrg();
    const admin = as(uid('admin'), { orgId, role: 'admin' });
    const member = await account();
    await db().doc(`${paths.users(orgId)}/${member.uid}`).set({ ...(await get(`${paths.users(orgId)}/${uid('foreman')}`)), email: member.email });

    await updateMember.run({ ...admin, data: { uid: member.uid, role: 'siteManager', projectIds: ['riverside'], zoneIds: ['zone-a', 'zone-b'] } } as CallableRequest);
    expect(await get(`${paths.users(orgId)}/${member.uid}`)).toMatchObject({ role: 'siteManager', zoneIds: ['zone-a', 'zone-b'] });
    expect((await getAuth().getUser(member.uid)).customClaims).toEqual({ orgId, role: 'siteManager' });

    await expect(
      updateMember.run({ ...admin, data: { uid: uid('admin'), role: 'foreman', projectIds: [], zoneIds: [] } } as CallableRequest),
    ).rejects.toThrow(/own admin rights/);

    // The admin tick: the admin takes a work role and stays admin.
    const me = await account();
    await db().doc(`${paths.users(orgId)}/${me.uid}`).set({ ...(await get(`${paths.users(orgId)}/${uid('admin')}`)), email: me.email });
    const meAsAdmin = as(me.uid, { orgId, role: 'admin' });
    await updateMember.run({ ...meAsAdmin, data: { uid: me.uid, role: 'constructionManager', admin: true, projectIds: ['riverside'], zoneIds: [] } } as CallableRequest);
    expect(await get(`${paths.users(orgId)}/${me.uid}`)).toMatchObject({ role: 'constructionManager', admin: true });
    expect((await getAuth().getUser(me.uid)).customClaims).toEqual({ orgId, role: 'constructionManager', admin: true });
    // With the tick they run the company: they can change other people…
    const meNow = as(me.uid, { orgId, role: 'constructionManager', admin: true });
    await updateMember.run({ ...meNow, data: { uid: member.uid, role: 'foreman', projectIds: ['riverside'], zoneIds: ['zone-a'] } } as CallableRequest);
    // …but not untick themselves, so the company keeps an admin.
    await expect(
      updateMember.run({ ...meNow, data: { uid: me.uid, role: 'constructionManager', admin: false, projectIds: ['riverside'], zoneIds: [] } } as CallableRequest),
    ).rejects.toThrow(/own admin rights/);
    // Without the tick, a construction manager can't.
    await expect(
      updateMember.run({ ...as(uid('constructionManager'), { orgId, role: 'constructionManager' }), data: { uid: member.uid, role: 'foreman', projectIds: [], zoneIds: [] } } as CallableRequest),
    ).rejects.toThrow(/Only your company admin/);
    // Role 'admin' already runs the company: the tick isn't stored with it.
    await updateMember.run({ ...meNow, data: { uid: member.uid, role: 'admin', admin: true, projectIds: [], zoneIds: [] } } as CallableRequest);
    expect(await get(`${paths.users(orgId)}/${member.uid}`)).toMatchObject({ role: 'admin', admin: false });
    expect((await getAuth().getUser(member.uid)).customClaims).toEqual({ orgId, role: 'admin' });

    // A review waiting for the person being removed passes on, as when someone deletes their account.
    await db().doc(`${paths.users(orgId)}/${member.uid}`).update({ role: 'siteManager', projectIds: ['riverside'], zoneIds: ['zone-a'] });
    await db().doc(`${paths.users(orgId)}/${uid('siteManager')}`).update({ zoneIds: [] });
    const reportId = `${today()}-report`;
    await submit(orgId, reportId, uid('foreman'), 'daily-site-report');
    expect(await get(`${paths.tasks(orgId)}/review_${reportId}`)).toMatchObject({ assigneeId: member.uid });

    await removeMember.run({ ...admin, data: { uid: member.uid } } as CallableRequest);
    expect((await db().doc(`${paths.users(orgId)}/${member.uid}`).get()).exists).toBe(false);
    expect((await getAuth().getUser(member.uid)).customClaims ?? {}).toEqual({});
    expect(await get(`${paths.formerMembers(orgId)}/${member.uid}`)).toMatchObject({ role: 'siteManager' });
    expect(await get(`${paths.tasks(orgId)}/review_${reportId}`)).toMatchObject({ assigneeId: uid('projectManager'), status: 'open' });
    // Ids that would point at another document are refused.
    await expect(removeMember.run({ ...admin, data: { uid: `${uid('foreman')}/x/y` } } as CallableRequest)).rejects.toThrow(/isn’t in your company/);
  });

  it('demo visitors can’t invite real people, and stay demo visitors when they change their own role', async () => {
    const { orgId, uid } = await seedOrg({ sandbox: true });
    const visitor = await getAuth().createUser({});
    await db().doc(`${paths.users(orgId)}/${visitor.uid}`).set({ ...(await get(`${paths.users(orgId)}/${uid('siteManager')}`)), role: 'admin' });
    const demoAdmin = as(visitor.uid, { orgId, role: 'admin', demo: true });
    await expect(inviteMember.run({ ...demoAdmin, data: { email: 'real.person@demo.test', name: 'Real', role: 'foreman', projectIds: [], zoneIds: [] } } as CallableRequest)).rejects.toThrow(/isn’t part of the demo/);
    await expect(inviteBulk.run({ ...demoAdmin, data: { rows: [{ line: 2, name: 'Real', email: 'real.person@demo.test', role: 'foreman', projectIds: [], zoneIds: [] }] } } as CallableRequest)).rejects.toThrow(/isn’t part of the demo/);
    expect((await db().doc(invitePath('real.person@demo.test')).get()).exists).toBe(false);

    await updateMember.run({ ...demoAdmin, data: { uid: visitor.uid, role: 'constructionManager', admin: true, projectIds: ['riverside'], zoneIds: [] } } as CallableRequest);
    expect((await getAuth().getUser(visitor.uid)).customClaims).toEqual({ orgId, role: 'constructionManager', admin: true, demo: true });
    // A made-up colleague has no sign-in: their role still changes in the sandbox.
    await updateMember.run({ ...demoAdmin, data: { uid: uid('siteManager'), role: 'foreman', projectIds: ['riverside'], zoneIds: ['zone-a'] } } as CallableRequest);
    expect(await get(`${paths.users(orgId)}/${uid('siteManager')}`)).toMatchObject({ role: 'foreman' });
  });
});

describe('back of house: staff', () => {
  it('gives the staff claim only to verified emails on the list, keeping other claims', async () => {
    const uid = `staff-${Date.now()}`;
    await getAuth().createUser({ uid, email: `${uid}@example.com`, emailVerified: true });
    await getAuth().setCustomUserClaims(uid, { orgId: 'some-org', role: 'admin' });
    const list = `boss@example.com, ${uid.toUpperCase()}@Example.com`;

    await expect(claimStaffFor(uid, `${uid}@example.com`, false, list)).rejects.toThrow(/staff list/);
    await expect(claimStaffFor(uid, 'someone@example.com', true, list)).rejects.toThrow(/staff list/);
    await expect(claimStaffFor(uid, `${uid}@example.com`, true, '')).rejects.toThrow(/staff list/);
    expect((await getAuth().getUser(uid)).customClaims).toEqual({ orgId: 'some-org', role: 'admin' });

    expect(await claimStaffFor(uid, `${uid}@example.com`, true, list)).toEqual({ changed: true });
    expect((await getAuth().getUser(uid)).customClaims).toEqual({ orgId: 'some-org', role: 'admin', staff: true });
    expect(await claimStaffFor(uid, `${uid}@example.com`, true, list)).toEqual({ changed: false });
  });

  it('emails each new ticket to the support inbox, a few a day, without their email or device', async () => {
    const db = getFirestore();
    const run = `n${Date.now()}`;
    const context = { appVersion: 'abc', platform: 'ios', userAgent: 'Secret-Agent', screen: 'Today', viewport: '390x844', online: true, language: 'en', timezone: 'Africa/Kampala', recentErrors: [] };
    const ticket = (i: number, extra: Record<string, unknown> = {}) =>
      db.doc(`${paths.supportTickets}/${run}-${i}`).set({
        uid: `u${i}`, orgId: 'org-1', orgName: 'Acme Builders', role: 'foreman', name: 'Grace Foreman', email: 'grace@x.test', message: `The camera won't open ${i}`,
        severity: 'blocking', screenshotPath: null, context, status: 'new', createdAt: Timestamp.now(), ...extra,
      });
    const mails: Mail[] = [];
    const mailer: Mailer = async (mail) => {
      mails.push(mail);
      return { status: 'sent', detail: 'Resend id 9' };
    };
    // A day of its own, so other runs don't count towards the cap.
    const day = new Date(Date.UTC(2001, 0, Number(run.slice(-2)) % 28 + 1));
    await db.doc(`ops/mail/days/${day.toISOString().slice(0, 10)}`).delete();

    await ticket(0, { screenshotPath: 'support/u0/x.jpg' });
    expect(await tellSupportInbox(`${run}-0`, mailer, 'support@x.test', day)).toEqual({ status: 'sent', detail: 'Resend id 9' });
    expect(mails[0]!.to).toBe('support@x.test');
    expect(mails[0]!.subject).toBe('Help request (Blocking): Grace, Acme Builders');
    expect(mails[0]!.text).toContain('Grace Foreman (Foreman, Acme Builders) asked for help:');
    expect(mails[0]!.text).toContain('Screenshot: yes');
    expect(mails[0]!.text).toContain(`https://sitee-ops.web.app/tickets/${run}-0`);
    expect(mails[0]!.text).not.toContain('grace@x.test');
    expect(mails[0]!.text).not.toContain('Secret-Agent');
    expect(mails[0]!.idempotencyKey).toBe(`new-${run}-0`);
    const log = (await db.collection(paths.mailLog).where('ticketId', '==', `${run}-0`).get()).docs.map((d) => d.data());
    expect(log.map((m) => [m.kind, m.status, m.to])).toEqual([['newTicket', 'sent', 'support@x.test']]);

    // Demo visitors are marked; no inbox set means nothing is sent.
    await ticket(1, { orgId: 'demo-visitor1', orgName: 'Demo Construction Ltd' });
    await tellSupportInbox(`${run}-1`, mailer, 'support@x.test', day);
    expect(mails[1]!.subject).toBe('Help request (Blocking): Grace, demo');
    expect(await tellSupportInbox(`${run}-1`, mailer, undefined, day)).toMatchObject({ status: 'skipped' });

    // Past the day's cap, tickets still arrive in the tool but aren't emailed.
    for (let i = 2; i < NEW_TICKET_EMAILS_PER_DAY + 3; i++) {
      await ticket(i);
      await tellSupportInbox(`${run}-${i}`, mailer, 'support@x.test', day);
    }
    expect(mails).toHaveLength(NEW_TICKET_EMAILS_PER_DAY);
    expect(await tellSupportInbox(`${run}-2`, mailer, 'support@x.test', day)).toEqual({ status: 'skipped', detail: `Over ${NEW_TICKET_EMAILS_PER_DAY} today.` });
  });

  it('changes tickets for staff: status for a whole group, linking, unlinking and replies', async () => {
    const db = getFirestore();
    const run = `t${Date.now()}`;
    const ids = ['a', 'b', 'c', 'd'].map((k) => `${run}-${k}`);
    const context = { appVersion: 'abc', platform: 'ios', userAgent: 'x', screen: 'Today', viewport: '390x844', online: true, language: 'en', timezone: 'Africa/Kampala', recentErrors: [] };
    await Promise.all(
      ids.map((id, i) =>
        db.doc(`${paths.supportTickets}/${id}`).set({
          uid: `u${i}`, orgId: null, role: null, name: 'Grace Foreman', email: i === 1 ? '' : `g${i}@x.test`, message: `Problem ${i}`, severity: 'annoying',
          screenshotPath: null, context, status: 'new', createdAt: Timestamp.fromMillis(1_000_000 + i * 1000),
        }),
      ),
    );
    const get = async (id: string) => (await db.doc(`${paths.supportTickets}/${id}`).get()).data()!;
    const [a, b, c, d] = ids as [string, string, string, string];
    // A pretend email service: the first address works, the next one bounces.
    const mails: Mail[] = [];
    const mailer: Mailer = async (mail) => {
      mails.push(mail);
      return mail.to === 'g0@x.test' ? { status: 'sent', detail: 'Resend id 1' } : { status: 'failed', detail: '422: invalid address' };
    };
    const mailLog = async (id: string) =>
      (await db.collection(paths.mailLog).where('ticketId', '==', id).get()).docs.map((m) => [m.data().status, m.data().to, m.data().detail]);

    // Linking b and c, then a with c: the oldest (a) leads all three.
    expect(await staffTicketFor('staff-1', { action: 'link', ids: [c, b] })).toEqual({ mainId: b, count: 2 });
    expect(await staffTicketFor('staff-1', { action: 'link', ids: [c, a] })).toEqual({ mainId: a, count: 3 });
    expect([(await get(a)).linkedTo ?? null, (await get(b)).linkedTo, (await get(c)).linkedTo]).toEqual([null, a, a]);

    // A reply to all: each sender gets it, with the dot, and "new" becomes "looking into it".
    expect(await staffTicketFor('staff-1', { action: 'reply', id: c, text: 'On it.', toAll: true }, mailer)).toEqual({ changed: 3, emailed: 1 });
    // Emailed to each sender with an address, once each; every try is logged for the tool.
    expect(mails.map((m) => m.to).sort()).toEqual(['g0@x.test', 'g2@x.test']);
    expect(new Set(mails.map((m) => m.idempotencyKey)).size).toBe(2);
    expect(mails[0]!.text).toContain('Hi Grace,\n\nOn it.');
    expect(await mailLog(a)).toEqual([['sent', 'g0@x.test', 'Resend id 1']]);
    expect(await mailLog(b)).toEqual([['skipped', '', 'No email address on the ticket.']]);
    expect(await mailLog(c)).toEqual([['failed', 'g2@x.test', '422: invalid address']]);
    for (const id of [a, b, c]) {
      const t = await get(id);
      expect(t.replies.map((r: { text: string; by: string }) => [r.text, r.by])).toEqual([['On it.', 'staff-1']]);
      expect([t.unread, t.status]).toEqual([true, 'seen']);
    }
    expect((await get(d)).replies).toBeUndefined();
    // Just one: the others don't get it.
    await staffTicketFor('staff-1', { action: 'reply', id: b, text: 'Can you send a screenshot?', toAll: false }, mailer);
    expect((await get(b)).replies).toHaveLength(2);
    expect((await get(c)).replies).toHaveLength(1);

    // Status on the main ticket moves the group; on a linked one, only that one.
    await staffTicketFor('staff-1', { action: 'status', id: a, status: 'fixed' });
    expect([(await get(a)).status, (await get(b)).status, (await get(c)).status, (await get(d)).status]).toEqual(['fixed', 'fixed', 'fixed', 'new']);
    await staffTicketFor('staff-1', { action: 'status', id: c, status: 'wontfix' });
    expect([(await get(a)).status, (await get(c)).status]).toEqual(['fixed', 'wontfix']);

    // Unlinking the main ticket: the next oldest (b) leads the rest.
    await staffTicketFor('staff-1', { action: 'unlink', id: a });
    expect([(await get(b)).linkedTo, (await get(c)).linkedTo]).toEqual([null, b]);
    await staffTicketFor('staff-1', { action: 'unlink', id: c });
    expect((await get(c)).linkedTo).toBeNull();

    await expect(staffTicketFor('staff-1', { action: 'status', id: `${run}-missing`, status: 'fixed' })).rejects.toThrow(/No ticket/);
  });

  it('writes a plain reply email: first name, the reply, and a short reminder of what they reported', () => {
    const { subject, text } = ticketReplyEmail({ name: '  Moses Okello ', message: 'x'.repeat(400) }, 'Fixed tonight.');
    expect(subject).toMatch(/reply about the problem you reported/);
    expect(text.startsWith('Hi Moses,\n\nFixed tonight.\n\nThe Site Streak team')).toBe(true);
    expect(text).toContain(`“${'x'.repeat(300)}…”`);
    expect(text).toContain('Me → Help');
    expect(ticketReplyEmail({ name: '', message: 'Hi' }, 'Ok').text.startsWith('Hi there,')).toBe(true);
  });

  it('deletes devices not seen for 90 days, keeping the rest', async () => {
    const db = getFirestore();
    const now = new Date();
    const day = 86_400_000;
    const run = `dev${Date.now()}`;
    const base = { appVersion: 'abc', platform: 'ios', runtime: 'safari', timezone: 'Africa/Kampala', language: 'en-UG', country: 'UG', uid: 'u1', orgId: null, role: null, demo: false };
    await db.doc(`${paths.devices}/${run}-old`).set({ ...base, lastSeen: Timestamp.fromMillis(now.getTime() - 91 * day) });
    await db.doc(`${paths.devices}/${run}-recent`).set({ ...base, lastSeen: Timestamp.fromMillis(now.getTime() - 89 * day) });
    expect(await cleanupOldDevices(now)).toBeGreaterThanOrEqual(1);
    expect((await db.doc(`${paths.devices}/${run}-old`).get()).exists).toBe(false);
    expect((await db.doc(`${paths.devices}/${run}-recent`).get()).exists).toBe(true);
  });

  it('counts a day’s usage: reports, lessons passed and new companies in real companies only, plus people from sign-in accounts', async () => {
    const db = getFirestore();
    // A past day of its own for each run (by the minute), so earlier runs' companies don't count.
    const date = new Date(Date.UTC(1990, 0, 1) + (Math.floor(Date.now() / 60_000) % 3000) * 86_400_000).toISOString().slice(0, 10);
    const at = (h: number) => Timestamp.fromMillis(Date.parse(`${date}T00:00:00Z`) + h * 3_600_000);
    const real = `usage-real-${Date.now()}`;
    const demo = `demo-usage-${Date.now()}`;
    const uid = `usage-person-${Date.now()}`;
    try {
      for (const [orgId, isDemo] of [[real, false], [demo, true]] as const) {
        await db.doc(paths.org(orgId)).set({ name: 'Usage test', demo: isDemo, createdAt: at(9) });
        await db.doc(`${paths.submissions(orgId)}/s1`).set({ syncedAt: at(10) });
        await db.doc(`${paths.submissions(orgId)}/s2`).set({ syncedAt: at(30) }); // The next day.
        await db.doc(`${paths.xpEvents(orgId)}/e1`).set({ source: 'training', createdAt: at(11) });
        await db.doc(`${paths.xpEvents(orgId)}/e2`).set({ source: 'review', createdAt: at(11) });
      }
      await getAuth().createUser({ uid, email: `${uid}@example.com`, password: 'site-streak-dev' });
      await getAuth().setCustomUserClaims(uid, { orgId: real, role: 'foreman' });
      await db.doc(`${paths.usageDays}/${date}`).delete();

      const day = await countUsageFor(date);
      // Other tests' companies were made today, so on that day only this one counts.
      expect(day).toMatchObject({ date, reports: 1, lessons: 1, newCompanies: 1 });
      expect(day.people).toBeGreaterThanOrEqual(1); // At least the account above.
      expect((await db.doc(`${paths.usageDays}/${date}`).get()).data()).toMatchObject({ reports: 1, lessons: 1 });

      // The hourly job counts yesterday once, then leaves it.
      const now = new Date(Date.parse(`${date}T00:00:00Z`) + 25 * 3_600_000);
      expect(await countUsageIfDue(now)).toBeNull();
    } finally {
      // These bare companies would trip up the hourly job in other tests.
      for (const orgId of [real, demo]) await db.recursiveDelete(db.doc(paths.org(orgId)));
      await db.doc(`${paths.usageDays}/${date}`).delete();
      await getAuth().deleteUser(uid).catch(() => undefined);
    }
  });

  it('lists companies, and opens one read-only: the look is logged, and reports show only form, date, zone and author', async () => {
    const { orgId, uid } = await seedOrg();
    const staff = { uid: 'staff-1', email: 'staff@sitestreak.test' };
    await db().doc(`${paths.submissions(orgId)}/look-test`).set({
      taskId: 't1', templateId: 'daily-site-report', authorId: uid('foreman'), zoneId: 'zone-a',
      answers: { notes: 'Private site notes' }, syncedAt: Timestamp.fromMillis(Date.now() + 60_000),
    });

    const list = await staffCompaniesFor();
    expect(list.companies.find((c) => c.id === orgId)).toMatchObject({ name: 'Demo Construction Ltd', people: DEMO_PEOPLE.length, dashboardOn: false, procore: null });
    // Demo sandboxes (orgs/demo-{uid}) are only counted, not listed.
    const sandbox = await seedOrg({ sandbox: true });
    const again = await staffCompaniesFor();
    expect(again.companies.some((c) => c.id === sandbox.orgId)).toBe(false);
    expect(again.demoSandboxes).toBeGreaterThanOrEqual(1);
    // Listing isn't a look.
    expect((await db().collection(paths.looks).where('orgId', '==', orgId).get()).size).toBe(0);

    const detail = await staffCompanyFor(staff, orgId);
    const looks = (await db().collection(paths.looks).where('orgId', '==', orgId).get()).docs.map((d) => d.data());
    expect(looks).toEqual([expect.objectContaining({ staffUid: 'staff-1', staffEmail: staff.email, orgName: 'Demo Construction Ltd' })]);
    expect(detail.people.map((p) => p.name).sort()).toEqual(DEMO_PEOPLE.map((p) => p.name).sort());
    expect(Object.keys(detail.people[0]!).sort()).toEqual(['id', 'lastActiveAt', 'name', 'role']); // No emails.
    expect(detail.projects.length).toBeGreaterThan(0);
    expect(detail.forms.length).toBeGreaterThan(0);
    const newest = detail.reports[0]!;
    expect(newest).toMatchObject({ id: 'look-test', by: 'Grace Foreman' });
    expect(newest.form).not.toBe('Task');
    expect(JSON.stringify(detail.reports)).not.toMatch(/Private site notes|answers/);
    for (const r of detail.reports) expect(Object.keys(r).sort()).toEqual(['at', 'by', 'form', 'id', 'zone']);

    await expect(staffCompanyFor(staff, `${orgId}-missing`)).rejects.toThrow(/No such company/);
  });
});

describe('earned value plans', () => {
  it('saves a checked plan for admins, construction managers and the project’s project managers only', async () => {
    const { orgId, uid } = await seedOrg();
    const who = (role: DemoPerson['role'], admin = false) => ({ uid: uid(role), orgId, role, admin });
    const pkg = (over = {}) => ({ id: 'p1', code: '1.1', name: 'Foundations', budget: 1000, start: '2026-11-01', finish: '2026-11-30', zoneId: 'zone-a', ...over });
    const plan = { projectId: 'riverside', currency: 'UGX', packages: [pkg(), pkg({ id: 'p2', code: '1.2', name: 'Frame', zoneId: null })] };

    expect(await saveEvPlanFor(who('projectManager'), plan)).toEqual({ packages: 2 });
    expect(await get(`${paths.evPlans(orgId)}/riverside`)).toMatchObject({ currency: 'UGX', updatedById: uid('projectManager') });
    expect((await get(`${paths.evPlans(orgId)}/riverside`)).packages).toHaveLength(2);
    await saveEvPlanFor(who('constructionManager'), { ...plan, currency: 'USD' });
    await saveEvPlanFor(who('admin'), plan);
    await saveEvPlanFor(who('foreman', true), plan); // The admin tick.

    await expect(saveEvPlanFor(who('siteManager'), plan)).rejects.toThrow(/Only admins, construction managers/);
    await expect(saveEvPlanFor(who('foreman'), plan)).rejects.toThrow(/Only admins/);
    // A project manager who isn't on the project.
    await db().doc(`${paths.users(orgId)}/${uid('projectManager')}`).update({ projectIds: [] });
    await expect(saveEvPlanFor(who('projectManager'), plan)).rejects.toThrow(/Only admins/);
    // Checked: codes, dates, zones on the project, the project itself.
    await expect(saveEvPlanFor(who('admin'), { ...plan, packages: [pkg(), pkg({ id: 'p2' })] })).rejects.toThrow(/used twice/);
    await expect(saveEvPlanFor(who('admin'), { ...plan, packages: [pkg({ finish: '2026-01-01' })] })).rejects.toThrow(/finish before it starts/);
    await expect(saveEvPlanFor(who('admin'), { ...plan, packages: [pkg({ zoneId: 'nowhere' })] })).rejects.toThrow(/zone isn’t on this project/);
    await expect(saveEvPlanFor(who('admin'), { ...plan, projectId: 'gone' })).rejects.toThrow(/no longer exists/);
  });

  it('an earned value report records the project’s snapshot, with no speed bonus', async () => {
    const { orgId, uid } = await seedOrg();
    const day = (offset: number) => addDays(today(), offset);
    const pm = uid('projectManager');
    await saveEvPlanFor({ uid: pm, orgId, role: 'projectManager', admin: false }, {
      projectId: 'riverside',
      currency: 'UGX',
      packages: [
        { id: 'p1', code: '1.1', name: 'Foundations', budget: 1000, start: day(-20), finish: day(-10), zoneId: null },
        { id: 'p2', code: '1.2', name: 'Frame', budget: 3000, start: day(-4), finish: day(5), zoneId: null },
      ],
    });
    // Last week's report.
    await db().doc(`${paths.evSnapshots(orgId, 'riverside')}/${day(-7)}`).set({ date: day(-7), packages: [{ id: 'p1', pct: 100 }, { id: 'p2', pct: 50 }] });
    // The form, scored straight away so the XP can be checked, and a task for the project manager.
    await db().doc(`${paths.taskTemplates(orgId)}/earned-value-report`).set({ ...STARTER_FORMS['earned-value-report']!, reviewRule: 'none', createdAt: Timestamp.now() });
    const taskId = `${today()}-ev`;
    const reportTask = await get(`${paths.tasks(orgId)}/${today()}-report`);
    await db().doc(`${paths.tasks(orgId)}/${taskId}`).set({ ...reportTask, title: 'Earned value report', templateId: 'earned-value-report', assigneeId: pm, zoneId: null, status: 'open', xp: 60 });
    const at = (time: string) => Timestamp.fromMillis(zonedTimeToUtc(today(), time, DEMO_TIMEZONE));
    await db().doc(`${paths.submissions(orgId)}/${taskId}`).set({
      taskId, templateId: 'earned-value-report', authorId: pm, zoneId: null,
      answers: { progress: { p2: { pct: 30, note: 'Rework after a failed cube test' } }, catchUpPlan: null },
      photos: [], gps: null, startedAt: at('07:55'), capturedAt: at('08:00'), syncedAt: Timestamp.now(),
    });
    await handleSubmission(orgId, taskId);

    const snap = await get(`${paths.evSnapshots(orgId, 'riverside')}/${today()}`);
    expect(snap).toMatchObject({ submissionId: taskId, authorId: pm, currency: 'UGX', bac: 4000 });
    expect(snap.packages.map((p: { id: string; pct: number; previousPct: number; flags: string[]; note: string | null }) => [p.id, p.pct, p.previousPct, p.flags, p.note])).toEqual([
      ['p1', 100, 100, ['notReported'], null],
      ['p2', 30, 50, ['down'], 'Rework after a failed cube test'],
    ]);
    expect(snap.ev).toBeCloseTo(1000 + 900);
    expect(snap.spi).toBeCloseTo(snap.ev / snap.pv);
    // Sent five minutes after opening it, but earned value reports get no speed bonus.
    expect((await get(`${paths.xpEvents(orgId)}/auto_${taskId}`)).breakdown).toMatchObject({ speed: 1 });
    // The company dashboard gets the project's line, as % of budget and no money.
    const board = (await get(`${paths.dashboard(orgId)}/earnedValue`)).projects.riverside;
    expect(board.reports.at(-1)).toEqual({ date: snap.date, pct: Math.round((snap.ev / snap.bac) * 1000) / 10 });
    expect(board).toMatchObject({ asOf: snap.date, start: day(-20), finish: day(5) });
    expect(JSON.stringify(board)).not.toMatch(/budget|"ev"|"pv"/);
  });

  it('a plan with no packages, or a deleted project, leaves the dashboard', async () => {
    const { orgId, uid } = await seedOrg();
    const admin = { uid: uid('admin'), orgId, role: 'admin' as const, admin: false };
    const pkg = { id: 'p1', code: '1.1', name: 'Foundations', budget: 1000, start: '2026-11-01', finish: '2026-11-30', zoneId: null };
    await saveEvPlanFor(admin, { projectId: 'riverside', currency: 'UGX', packages: [pkg] });
    expect((await get(`${paths.dashboard(orgId)}/earnedValue`)).projects.riverside).toMatchObject({ donePct: 0, reports: [], finish: '2026-11-30' });
    await saveEvPlanFor(admin, { projectId: 'riverside', currency: 'UGX', packages: [] });
    expect((await get(`${paths.dashboard(orgId)}/earnedValue`)).projects.riverside).toBeUndefined();
    await saveEvPlanFor(admin, { projectId: 'riverside', currency: 'UGX', packages: [pkg] });
    await db().doc(`${paths.projects(orgId)}/riverside`).delete();
    await refreshEvDashboard(orgId, 'riverside');
    expect((await get(`${paths.dashboard(orgId)}/earnedValue`)).projects.riverside).toBeUndefined();
  });
});

describe('deleting your account', () => {
  const me = (uid: string, orgId: string, demo = false) => ({ uid, orgId, demo });

  it('deletes the person and their game, keeps their reports under their name, and passes their waiting reviews up', async () => {
    const { orgId, uid } = await seedOrg();
    const reportId = `${today()}-report`;
    await submit(orgId, reportId, uid('foreman'), 'daily-site-report');
    const review = `${paths.tasks(orgId)}/review_${reportId}`;
    expect(await get(review)).toMatchObject({ assigneeId: uid('siteManager') });

    // The site manager leaves: Grace's review goes to the project manager.
    const sm = uid('siteManager');
    await db().doc(`${paths.xpEvents(orgId)}/sm-earlier`).set({ userId: sm, source: 'review', base: 30, multiplier: 1, amount: 30, date: today(), taskId: null, reviewId: null, createdAt: Timestamp.now() });
    const week = `${paths.leagueMembers(orgId, isoWeekId(today()))}/${sm}`;
    expect((await db().doc(week).get()).exists).toBe(true);
    await deleteMyAccountFor(me(sm, orgId), {});

    expect(await get(review)).toMatchObject({ assigneeId: uid('projectManager'), status: 'open' });
    expect((await db().doc(`${paths.users(orgId)}/${sm}`).get()).exists).toBe(false);
    expect(await get(`${paths.formerMembers(orgId)}/${sm}`)).toMatchObject({ name: 'Sam Site', role: 'siteManager' });
    const left = await db().collection(paths.tasks(orgId)).where('assigneeId', '==', sm).get();
    expect(left.docs.filter((d) => ['open', 'locked', 'late'].includes(d.get('status') as string))).toEqual([]);
    expect((await db().collection(paths.xpEvents(orgId)).where('userId', '==', sm).get()).size).toBe(0);
    expect((await db().doc(week).get()).exists).toBe(false);

    // Grace leaves too: her sent report stays, and its review still counts (without her XP).
    await deleteMyAccountFor(me(uid('foreman'), orgId), {});
    expect((await db().doc(`${paths.submissions(orgId)}/${reportId}`).get()).exists).toBe(true);
    await db().doc(`${paths.reviews(orgId)}/review_${reportId}`).set({
      taskId: reportId, submissionId: reportId, authorId: uid('foreman'), reviewerId: uid('projectManager'), stars: 3, checks: {}, comment: '', crossSite: false, auditedBy: null, createdAt: Timestamp.now(),
    });
    await handleReview(orgId, `review_${reportId}`);
    expect(await get(`${paths.tasks(orgId)}/${reportId}`)).toMatchObject({ status: 'reviewed' });
    expect((await db().doc(`${paths.xpEvents(orgId)}/review_${reportId}_reviewer`).get()).exists).toBe(true);
  });

  it('with nobody above to pass it to, a waiting review is paid as if unchecked', async () => {
    const { orgId, uid } = await seedOrg();
    const pm = uid('projectManager');
    const taskId = `${today()}-pm-walk`;
    await db().doc(`${paths.tasks(orgId)}/${taskId}`).set({
      kind: 'assigned', title: 'Site walk', templateId: 'site-walk', assigneeId: pm, assignedById: null, zoneId: 'zone-a', projectId: 'riverside', date: today(),
      dueAt: null, opensAt: null, status: 'open', doneOn: null, doneAt: null, dependsOn: [], parentTaskId: null, scheduleId: null, quiz: null, order: 5, xp: 30, submissionId: null, createdAt: Timestamp.now(),
    });
    await submit(orgId, taskId, pm, 'site-walk');
    expect(await get(`${paths.tasks(orgId)}/review_${taskId}`)).toMatchObject({ assigneeId: uid('constructionManager') });

    await deleteMyAccountFor(me(uid('constructionManager'), orgId), {});
    expect((await db().doc(`${paths.tasks(orgId)}/review_${taskId}`).get()).exists).toBe(false);
    expect(await get(`${paths.tasks(orgId)}/${taskId}`)).toMatchObject({ status: 'reviewed' });
    expect(await get(`${paths.xpEvents(orgId)}/auto_${taskId}`)).toMatchObject({ userId: pm, multiplier: expect.any(Number) });
  });

  it('the only admin hands over first; alone in the company, the company goes too after a second yes', async () => {
    const { orgId, uid } = await seedOrg();
    const admin = uid('admin');
    for (const d of (await db().collection(paths.users(orgId)).get()).docs) if (d.id !== admin) await d.ref.update({ admin: false });
    await expect(deleteMyAccountFor(me(admin, orgId), {})).rejects.toThrow(/only admin/);

    for (const d of (await db().collection(paths.users(orgId)).get()).docs) if (d.id !== admin) await d.ref.delete();
    await expect(deleteMyAccountFor(me(admin, orgId), {})).rejects.toThrow(/whole company/);
    expect((await db().doc(paths.org(orgId)).get()).exists).toBe(true);
    expect(await deleteMyAccountFor(me(admin, orgId), { deleteCompany: true })).toEqual({ deleted: 'company' });
    expect((await db().doc(paths.org(orgId)).get()).exists).toBe(false);
    expect((await db().collection(paths.projects(orgId)).get()).size).toBe(0);
  });

  it('a demo visitor’s sandbox goes with them', async () => {
    const { orgId, uid } = await seedOrg({ sandbox: true });
    expect(await deleteMyAccountFor(me(uid('foreman'), orgId, true), {})).toEqual({ deleted: 'demo' });
    expect((await db().doc(paths.org(orgId)).get()).exists).toBe(false);
  });
});
