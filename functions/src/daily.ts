import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { FieldValue, getFirestore, Timestamp, type DocumentReference } from 'firebase-admin/firestore';
import {
  formAppliesTo,
  localDateIn,
  localMinutesIn,
  monthEndOf,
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
import { cleanupExpiredDemos } from './demo.js';

// One hourly job does all the scheduled work, so the project uses a single Cloud Scheduler
// job (three are free per billing account). Each run, for every project in every real company:
//  1. after local midnight, creates every form's tasks, and every manager's repeating job
//     (schedules), from today to the end of the month (packages/shared/src/planner.ts),
//     skipping any that exist, so each person's path runs to month end. Once per project per day.
//  2. once a streak form's due time has passed, judges each person's day: any missed one
//     uses a streak freeze if they have one, otherwise the streak resets to 0.
// It also deletes expired demo sandboxes.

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

/** A missed day: a freeze covers it if there's one, otherwise the streak resets. Every missed task is marked. */
async function judgeDay(orgId: string, userId: string, date: string, taskRefs: DocumentReference[]) {
  const db = getFirestore();
  const userRef = db.doc(`${paths.users(orgId)}/${userId}`);
  await db.runTransaction(async (tx) => {
    const [userSnap, ...taskSnaps] = await Promise.all([tx.get(userRef), ...taskRefs.map((r) => tx.get(r))]);
    const user = userSchema.parse(userSnap.data());
    if (user.streakCheckedOn === date) return;
    const missed = taskSnaps.filter((s) => ['open', 'late'].includes(s.get('status') as string));
    if (missed.length && user.streakFreezes > 0) {
      tx.update(userRef, { streakFreezes: user.streakFreezes - 1, streakCheckedOn: date });
      for (const m of missed) tx.update(m.ref, { status: 'excused' });
    } else if (missed.length) {
      tx.update(userRef, { streak: 0, streakCheckedOn: date });
      for (const m of missed) tx.update(m.ref, { status: 'late' });
    } else {
      tx.update(userRef, { streakCheckedOn: date });
    }
  });
}

/** One pass of the scheduled work. `now` is a parameter so tests can pick the moment. */
export async function runHourlyTick(now: Date = new Date()) {
  const db = getFirestore();
  const removedSandboxes = await cleanupExpiredDemos(now);
  let created = 0;
  let judged = 0;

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
    const people = usersSnap.docs.map((d) => ({ ...userSchema.parse(d.data()), id: d.id }));
    // Managers' repeating jobs, read only on a day there's planning to do.
    let schedules: (Schedule & { id: string })[] | null = null;
    /** person|date → that day's streak-form tasks whose due time has passed. */
    const days = new Map<string, { userId: string; date: string; refs: DocumentReference[] }>();

    for (const projectDoc of projectsSnap.docs) {
      const project = projectSchema.parse(projectDoc.data());
      const date = localDateIn(project.timezone, now);
      const minutesNow = localMinutesIn(project.timezone, now);
      const projectZoneIds = zones.filter((z) => z.projectId === projectDoc.id).map((z) => z.id);
      const generate = project.tasksGeneratedFor !== date;
      // Today to the end of the month, so every path runs to month end.
      const planned: Planned[] = planTasks({
        forms: forms.filter((f) => formAppliesTo(f, projectDoc.id)),
        people,
        projectId: projectDoc.id,
        projectZoneIds,
        timezone: project.timezone,
        from: date,
        to: monthEndOf(date),
        toTimestamp: (ms) => Timestamp.fromMillis(ms),
      }).map((p) => ({ ...p, ref: db.doc(`${paths.tasks(org.id)}/${p.id}`) }));
      const toCreate = generate ? [...planned] : [];
      if (generate) {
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
      }

      // Streaks are judged on today's tasks, once a streak form's due time has passed.
      for (const p of planned) {
        const f = forms.find((form) => form.id === p.task.templateId);
        const person = people.find((x) => x.id === p.task.assigneeId);
        const dueMinutes = p.task.dueAt ? localMinutesIn(project.timezone, new Date(p.task.dueAt.toMillis())) : null;
        if (p.task.date !== date || !f?.countsForStreak || dueMinutes === null || minutesNow <= dueMinutes || person?.streakCheckedOn === date) continue;
        const key = `${p.task.assigneeId}|${date}`;
        const entry = days.get(key) ?? { userId: p.task.assigneeId, date, refs: [] };
        entry.refs.push(p.ref);
        days.set(key, entry);
      }
      if (generate) {
        created += await createMissing(toCreate);
        await projectDoc.ref.update({ tasksGeneratedFor: date });
      }
    }

    for (const day of days.values()) {
      await judgeDay(org.id, day.userId, day.date, day.refs);
      judged++;
    }
  }
  logger.info('Hourly tick', { removedSandboxes, created, judged });
  return { removedSandboxes, created, judged };
}

export const hourlyTick = onSchedule('every 1 hours', () => runHourlyTick().then(() => undefined));
