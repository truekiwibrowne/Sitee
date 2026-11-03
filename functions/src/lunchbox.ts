import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import {
  dayHalves,
  DEFAULT_KNOCK_OFF_TIME,
  DEFAULT_LUNCH_TIME,
  isoWeekId,
  localDateIn,
  localMinutesIn,
  lunchboxState,
  lunchboxTier,
  minutesOf,
  orgSchema,
  paths,
  projectSchema,
  rollLunchbox,
  taskSchema,
  userSchema,
  type OpenedLunchbox,
} from '@site-streak/shared';
import { awardXp, rerankLeague, xpEarnedOn } from './xp.js';

// Two lunchboxes a day on everyone's path (packages/shared/src/lunchbox.ts decides when one
// can open). The tier comes from when that half was finished; the reward is rolled here so
// nobody can pick their own.

export async function openLunchboxFor(orgId: string, uid: string, date: string, box: 1 | 2, now: Date = new Date()): Promise<OpenedLunchbox> {
  const db = getFirestore();
  const userRef = db.doc(`${paths.users(orgId)}/${uid}`);
  const user = userSchema.parse((await userRef.get()).data());
  const projectId = user.projectIds[0];
  if (!projectId) throw new HttpsError('failed-precondition', 'You’re not on a project yet.');
  const project = projectSchema.parse((await db.doc(`${paths.projects(orgId)}/${projectId}`).get()).data());
  const today = localDateIn(project.timezone, now);
  const monthStart = `${today.slice(0, 8)}01`;
  if (date < monthStart || date > today) throw new HttpsError('failed-precondition', 'That lunchbox isn’t ready yet.');

  // My path from the start of the month to that day: everything before the box must be done.
  const snap = await db
    .collection(paths.tasks(orgId))
    .where('assigneeId', '==', uid)
    .where('date', '>=', monthStart)
    .where('date', '<=', date)
    .get();
  const tasks = snap.docs.map((d) => ({ ...taskSchema.parse(d.data()), id: d.id }));
  const state = lunchboxState(tasks, date, box, today);
  if (state === null) throw new HttpsError('failed-precondition', 'There’s no lunchbox there.');
  if (state === 'missed') throw new HttpsError('failed-precondition', 'That lunchbox was missed: a task before it was done late.');
  if (state !== 'ready') throw new HttpsError('failed-precondition', 'Finish the tasks before this lunchbox first.');

  // Finished when the last task in this half was done (excused ones have no time).
  const [first, second] = dayHalves(tasks, date);
  const half = box === 1 ? first : second;
  const doneTimes = half.flatMap((t) => (t.doneAt ? [t.doneAt.toMillis()] : []));
  const finishedAt = new Date(doneTimes.length ? Math.max(...doneTimes) : now.getTime());
  const breakTime = box === 1 ? (project.lunchTime ?? DEFAULT_LUNCH_TIME) : (project.knockOffTime ?? DEFAULT_KNOCK_OFF_TIME);
  // Done on an earlier day than the box's: early, so gold.
  const finishedDay = localDateIn(project.timezone, finishedAt);
  const tier = finishedDay < date ? 'gold' : lunchboxTier(localMinutesIn(project.timezone, finishedAt), minutesOf(breakTime));
  const earnedToday = await xpEarnedOn(orgId, uid, today);

  const opened = await db.runTransaction(async (tx) => {
    const [userSnap, orgSnap] = await Promise.all([tx.get(userRef), tx.get(db.doc(paths.org(orgId)))]);
    const fresh = userSchema.parse(userSnap.data());
    const already = fresh.lunchboxes[date] ?? [];
    if (already.some((o) => o.box === box)) throw new HttpsError('already-exists', 'You’ve already opened that lunchbox.');
    const org = orgSchema.parse(orgSnap.data());

    const reward: OpenedLunchbox = {
      box,
      ...rollLunchbox(tier, { characters: fresh.unlockedCharacters, costumes: fresh.unlockedCostumes, streakFreezes: fresh.streakFreezes }),
    };
    awardXp(tx, {
      orgId,
      eventId: `lunchbox_${uid}_${date}_${box}`,
      userId: uid,
      tier: fresh.league,
      source: 'lunchbox',
      base: reward.xp,
      multiplier: 1,
      date: today,
      dailyCap: org.dailyXpCap,
      earnedToday,
      taskId: null,
      reviewId: null,
    });
    // Only this month's boxes are kept.
    const thisMonth = Object.fromEntries(Object.entries(fresh.lunchboxes).filter(([d]) => d >= monthStart));
    const bonus = reward.bonus;
    tx.update(userRef, {
      lunchboxes: { ...thisMonth, [date]: [...already, reward] },
      ...(bonus?.kind === 'freeze' ? { streakFreezes: fresh.streakFreezes + 1 } : {}),
      ...(bonus?.kind === 'character' ? { unlockedCharacters: FieldValue.arrayUnion(bonus.id) } : {}),
      ...(bonus?.kind === 'costume' ? { unlockedCostumes: FieldValue.arrayUnion(bonus.id) } : {}),
    });
    return reward;
  });

  await rerankLeague(orgId, isoWeekId(today));
  return opened;
}

export const openLunchbox = onCall(async (request) => {
  const orgId = request.auth?.token.orgId as string | undefined;
  if (!request.auth || !orgId) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { date, box } = (request.data ?? {}) as { date?: unknown; box?: unknown };
  if ((box !== 1 && box !== 2) || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new HttpsError('invalid-argument', 'Which lunchbox?');
  }
  return openLunchboxFor(orgId, request.auth.uid, date, box);
});
