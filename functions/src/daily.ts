import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { FieldValue, getFirestore, Timestamp, type DocumentReference } from 'firebase-admin/firestore';
import {
  addDays,
  companyWeek,
  formAppliesTo,
  isoWeekId,
  localDateIn,
  monthEndOf,
  orgSchema,
  paths,
  planSchedule,
  planTasks,
  projectSchema,
  scheduleSchema,
  taskTemplateSchema,
  userSchema,
  zoneSchema,
  type PlannedTask,
  type Schedule,
} from '@site-streak/shared';
import { buildDashboard } from './dashboard.js';
import { cleanupExpiredDemos } from './demo.js';
import { cleanupTvPairings } from './tv.js';
import { cleanupOldDevices, countUsageIfDue } from './ops.js';
import { closeWeek, playsInLeague, refreshPar, rerankLeague, startWeek } from './league.js';
import { runOpenLeague } from './openLeague.js';
import { wakeDueSends } from './procore.js';
import { judgeStreakDayFor } from './streak.js';

// One hourly job does all the scheduled work, so the project uses a single Cloud Scheduler
// job (three are free per billing account). Each run, for every project in every real company:
//  1. after local midnight, creates every form's tasks, and every manager's repeating job
//     (schedules), from today to the end of the month (packages/shared/src/planner.ts),
//     skipping any that exist, so each person's path runs to month end. Once per project per day.
//  2. at the same time, judges yesterday's streak for everyone whose first project it is
//     (functions/src/streak.ts): kept, covered by a freeze, or missed, and works out what
//     their tasks so far this week are worth, for league points (functions/src/league.ts).
//  3. once the league week is over on every project, moves people up and down a tier and
//     starts next week's groups.
// Then, once a week is over everywhere (Monday 12:00 UTC), it does the same for the open
// leagues between companies (functions/src/openLeague.ts), and retries reports waiting to go to
// Procore (functions/src/procore.ts). It also rebuilds the company dashboard's summary
// (functions/src/dashboard.ts) and deletes expired demo sandboxes.

export type Planned = PlannedTask & { ref: DocumentReference };

/** Creates the tasks that don't exist yet, so made-ahead ones already done aren't reset. */
export async function createMissing(tasks: Planned[]) {
  const db = getFirestore();
  let created = 0;
  for (let i = 0; i < tasks.length; i += 400) {
    const chunk = tasks.slice(i, i + 400);
    const snaps = await db.getAll(...chunk.map((t) => t.ref));
    const batch = db.batch();
    chunk.forEach((t, j) => {
      if (!snaps[j]!.exists) {
        batch.create(t.ref, { ...t.task, createdAt: FieldValue.serverTimestamp() });
        created++;
      }
    });
    await batch.commit();
  }
  return created;
}

/** One pass of the scheduled work. `now` is a parameter so tests can pick the moment. */
export async function runHourlyTick(now: Date = new Date()) {
  const db = getFirestore();
  const removedSandboxes = await cleanupExpiredDemos(now);
  // TV pairing codes that ran out an hour ago or more.
  await cleanupTvPairings(now);
  // Device check-ins not seen for 90 days (docs/BACK_OF_HOUSE.md).
  await cleanupOldDevices(now);
  let created = 0;
  let judged = 0;
  let movedInLeague = 0;

  const orgs = await db.collection('orgs').where('demo', '==', false).get();
  for (const org of orgs.docs) {
    const [projectsSnap, zonesSnap, formsSnap, usersSnap] = await Promise.all([
      db.collection(paths.projects(org.id)).get(),
      db.collection(paths.zones(org.id)).get(),
      db.collection(paths.taskTemplates(org.id)).where('active', '==', true).get(),
      db.collection(paths.users(org.id)).get(),
    ]);
    const zones = zonesSnap.docs.map((d) => ({ ...zoneSchema.parse(d.data()), id: d.id }));
    const forms = formsSnap.docs.flatMap((d) => {
      const parsed = taskTemplateSchema.safeParse(d.data());
      if (!parsed.success) logger.warn('Skipping malformed form', { orgId: org.id, formId: d.id });
      return parsed.success ? [{ ...parsed.data, id: d.id }] : [];
    });
    const orgData = orgSchema.parse(org.data());
    const people = usersSnap.docs.map((d) => ({ ...userSchema.parse(d.data()), id: d.id }));
    // Managers' repeating jobs, read only when a project has planning to do.
    let schedules: (Schedule & { id: string })[] | null = null;
    /** People whose yesterday needs judging, and which day that was. */
    const toJudge: { userId: string; date: string }[] = [];
    /** Each project's local day now, for the league week. */
    const projectDays: string[] = [];

    for (const projectDoc of projectsSnap.docs) {
      const project = projectSchema.parse(projectDoc.data());
      const date = localDateIn(project.timezone, now);
      projectDays.push(date);
      // Once per project per local day, in the first run after midnight.
      if (project.tasksGeneratedFor === date) continue;
      const projectZoneIds = zones.filter((z) => z.projectId === projectDoc.id).map((z) => z.id);
      // Today to the end of the month, so every path runs to month end.
      const toCreate: Planned[] = planTasks({
        forms: forms.filter((f) => formAppliesTo(f, projectDoc.id)),
        people,
        projectId: projectDoc.id,
        projectZoneIds,
        timezone: project.timezone,
        from: date,
        to: monthEndOf(date),
        toTimestamp: (ms) => Timestamp.fromMillis(ms),
      }).map((p) => ({ ...p, ref: db.doc(`${paths.tasks(org.id)}/${p.id}`) }));
      schedules ??= (await db.collection(paths.schedules(org.id)).get()).docs.map((d) => ({ ...scheduleSchema.parse(d.data()), id: d.id }));
      for (const schedule of schedules.filter((s) => s.projectId === projectDoc.id && s.to >= date)) {
        // A switched-off or deleted form, or someone who's left, stops the job.
        const form = forms.find((f) => f.id === schedule.formId);
        if (!form || !people.some((p) => p.id === schedule.assigneeId)) continue;
        toCreate.push(
          ...planSchedule({ schedule, form, timezone: project.timezone, from: date, to: monthEndOf(date), toTimestamp: (ms) => Timestamp.fromMillis(ms) }).map((p) => ({
            ...p,
            ref: db.doc(`${paths.tasks(org.id)}/${p.id}`),
          })),
        );
      }
      created += await createMissing(toCreate);
      await projectDoc.ref.update({ tasksGeneratedFor: date });

      // Yesterday is over: judge it for the people based on this project (their first one).
      for (const person of people.filter((p) => p.projectIds[0] === projectDoc.id)) toJudge.push({ userId: person.id, date: addDays(date, -1) });
    }

    for (const day of toJudge) {
      if (await judgeStreakDayFor(org.id, day.userId, day.date)) judged++;
    }

    // A new league week once last week is over everywhere: results, then new groups.
    const week = companyWeek(projectDays);
    if (week && (!orgData.leagueWeek || orgData.leagueWeek < week)) {
      if (orgData.leagueWeek) movedInLeague += await closeWeek(org.id, orgData.leagueWeek, people);
      await startWeek(org.id, week, people);
      await org.ref.update({ leagueWeek: week });
    }
    // Par so far this week for everyone whose day just started, then fresh points.
    const weeks = new Set<string>();
    for (const day of toJudge) {
      const person = people.find((p) => p.id === day.userId);
      if (!person || !playsInLeague(person)) continue;
      const today = addDays(day.date, 1);
      await refreshPar(org.id, person, today);
      weeks.add(isoWeekId(today));
    }
    for (const w of weeks) await rerankLeague(org.id, w);
    // The company dashboard, if its admin has opened it: a full rebuild, with each project's top 3.
    if (orgData.dashboardOn) await buildDashboard(org.id, now, people);
  }
  // Open leagues (between companies) turn over once a week is over everywhere.
  const open = await runOpenLeague(now);
  // Reports waiting to be sent on to Procore whose retry time has come.
  const retriedSends = await wakeDueSends(now);
  logger.info('Hourly tick', { removedSandboxes, created, judged, movedInLeague, open, retriedSends });
  return { removedSandboxes, created, judged, movedInLeague, movedInOpenLeague: open.moved };
}

export const hourlyTick = onSchedule('every 1 hours', async () => {
  await runHourlyTick();
  // Yesterday's usage numbers for the back-of-house tool, once a day (docs/BACK_OF_HOUSE.md).
  // Kept out of runHourlyTick so its tests, which run many days, don't count the whole emulator.
  await countUsageIfDue().catch((err: unknown) => logger.error('Counting usage failed', { err: String(err) }));
});
