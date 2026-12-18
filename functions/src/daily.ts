import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { getFirestore } from 'firebase-admin/firestore';
import { addDays, companyWeek, isoWeekId, localDateIn, monthEndOf, orgSchema, paths, userSchema } from '@site-streak/shared';
import { buildDashboard } from './dashboard.js';
import { cleanupExpiredDemos } from './demo.js';
import { cleanupTvPairings } from './tv.js';
import { cleanupOldDevices, countUsageIfDue } from './ops.js';
import { closeWeek, playsInLeague, refreshPar, rerankLeague, startWeek } from './league.js';
import { runOpenLeague } from './openLeague.js';
import { wakeDueSends } from './procore.js';
import { judgeStreakDayFor } from './streak.js';
import { sendReminders } from './reminders.js';
import { withMail } from './mail.js';
import { createMissing, loadPlanning, moveFormSchedules, planProject, type Planned } from './jobs.js';

export { createMissing, type Planned } from './jobs.js';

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
// (functions/src/dashboard.ts), deletes expired demo sandboxes, and sends email reminders
// (functions/src/reminders.ts).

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
  let reminders = 0;

  const orgs = await db.collection('orgs').where('demo', '==', false).get();
  for (const org of orgs.docs) {
    const orgData = orgSchema.parse(org.data());
    // Most hours there's nothing to do for a company: only its projects are read to find out
    // (a handful of documents), not its people, forms and jobs. That keeps the hourly job inside
    // the free daily reads as companies grow.
    const projectsSnap = await db.collection(paths.projects(org.id)).get();
    /** Each project's local day now, for the league week. */
    const projectDays = projectsSnap.docs.map((d) => localDateIn((d.get('timezone') as string | undefined) ?? 'UTC', now));
    const newDay = projectsSnap.docs.some((d, i) => d.get('tasksGeneratedFor') !== projectDays[i]);
    const week = companyWeek(projectDays);
    const newWeek = !!week && (!orgData.leagueWeek || orgData.leagueWeek < week);
    // Email reminders: morning lists, streak warnings, new tasks for today (functions/src/reminders.ts).
    // Before the jobs below, so a failure there can't stop them.
    const reminderProjects = projectsSnap.docs.map((d) => ({ id: d.id, name: String(d.get('name') ?? ''), timezone: (d.get('timezone') as string | undefined) ?? 'UTC', knockOffTime: d.get('knockOffTime') as string | undefined }));
    const sent = await sendReminders(org.id, reminderProjects, now).catch((err: unknown) => {
      logger.error('Email reminders failed', { orgId: org.id, err: String(err) });
      return null;
    });
    if (sent) reminders += sent.morning + sent.streak + sent.newToday;
    if (!newDay && !newWeek && !orgData.dashboardOn) continue;

    // A project's day has started: forms that still carry their own schedule become standing
    // jobs first (docs/PLAN.md "Assigning"), then everything planning needs is read once.
    const planning = newDay ? await moveFormSchedules(org.id, await loadPlanning(org.id), now) : null;
    const people = planning?.people ?? (await db.collection(paths.users(org.id)).get()).docs.map((d) => ({ ...userSchema.parse(d.data()), id: d.id }));
    /** People whose yesterday needs judging, and which day that was. */
    const toJudge: { userId: string; date: string }[] = [];

    for (const project of planning?.projects ?? []) {
      if (!planning) break;
      const date = localDateIn(project.timezone, now);
      // Once per project per local day, in the first run after midnight.
      if (project.tasksGeneratedFor === date) continue;
      // Every job's tasks from today to the end of the month, so every path runs to month end.
      // A switched-off or deleted form, or someone who's left the project, makes nothing.
      const toCreate: Planned[] = planProject(org.id, planning, project, planning.jobs, date, monthEndOf(date));
      created += await createMissing(toCreate);
      await db.doc(`${paths.projects(org.id)}/${project.id}`).update({ tasksGeneratedFor: date });

      // Yesterday is over: judge it for the people based on this project (their first one).
      for (const person of people.filter((p) => p.projectIds[0] === project.id)) toJudge.push({ userId: person.id, date: addDays(date, -1) });
    }

    for (const day of toJudge) {
      if (await judgeStreakDayFor(org.id, day.userId, day.date)) judged++;
    }

    // A new league week once last week is over everywhere: results, then new groups.
    if (week && newWeek) {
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
  logger.info('Hourly tick', { removedSandboxes, created, judged, movedInLeague, open, retriedSends, reminders });
  return { removedSandboxes, created, judged, movedInLeague, movedInOpenLeague: open.moved, reminders };
}

// withMail: the Resend key, for the email reminders.
export const hourlyTick = onSchedule({ schedule: 'every 1 hours', ...withMail }, async () => {
  await runHourlyTick();
  // Yesterday's usage numbers for the back-of-house tool, once a day (docs/BACK_OF_HOUSE.md).
  // Kept out of runHourlyTick so its tests, which run many days, don't count the whole emulator.
  await countUsageIfDue().catch((err: unknown) => logger.error('Counting usage failed', { err: String(err) }));
});
