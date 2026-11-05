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
  type LunchboxTier,
  type OpenedLunchbox,
  type UserDoc,
} from '@site-streak/shared';
import { rerankLeague } from './league.js';
import { awardXp, xpEarnedOn } from './xp.js';

// Two lunchboxes a day on everyone's path (packages/shared/src/lunchbox.ts decides when one
// can open). The tier comes from when that half was finished; the reward is rolled here so
// nobody can pick their own.

const tierLabel = (tier: LunchboxTier) => tier[0]!.toUpperCase() + tier.slice(1);

/** What a lunchbox's prize changes on the user doc. */
function bonusUpdate(user: UserDoc, reward: Pick<OpenedLunchbox, 'bonus'>) {
  const bonus = reward.bonus;
  return {
    ...(bonus?.kind === 'freeze' ? { streakFreezes: user.streakFreezes + 1 } : {}),
    ...(bonus?.kind === 'character' ? { unlockedCharacters: FieldValue.arrayUnion(bonus.id) } : {}),
    ...(bonus?.kind === 'costume' ? { unlockedCostumes: FieldValue.arrayUnion(bonus.id) } : {}),
  };
}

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
      label: `${tierLabel(reward.tier)} lunchbox`,
      date: today,
      dailyCap: org.dailyXpCap,
      earnedToday,
      taskId: null,
      reviewId: null,
    });
    // Only this month's boxes are kept.
    const thisMonth = Object.fromEntries(Object.entries(fresh.lunchboxes).filter(([d]) => d >= monthStart));
    tx.update(userRef, { lunchboxes: { ...thisMonth, [date]: [...already, reward] }, ...bonusUpdate(fresh, reward) });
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

/** A gold lunchbox someone has won and not opened yet: a streak milestone or a Diamond final. */
type WonBox = {
  label: string;
  eventKey: string;
  missing: string;
  /** What taking it off their list changes, or null if they don't have it. */
  take: (user: UserDoc) => Partial<UserDoc> | null;
};

async function openWonBoxFor(orgId: string, uid: string, won: WonBox, now: Date): Promise<OpenedLunchbox> {
  const db = getFirestore();
  const userRef = db.doc(`${paths.users(orgId)}/${uid}`);
  const user = userSchema.parse((await userRef.get()).data());
  const projectId = user.projectIds[0];
  const timezone = projectId ? projectSchema.parse((await db.doc(`${paths.projects(orgId)}/${projectId}`).get()).data()).timezone : 'UTC';
  const today = localDateIn(timezone, now);
  const earnedToday = await xpEarnedOn(orgId, uid, today);

  const opened = await db.runTransaction(async (tx) => {
    const [userSnap, orgSnap] = await Promise.all([tx.get(userRef), tx.get(db.doc(paths.org(orgId)))]);
    const fresh = userSchema.parse(userSnap.data());
    const taken = won.take(fresh);
    if (!taken) throw new HttpsError('failed-precondition', won.missing);
    const org = orgSchema.parse(orgSnap.data());
    const reward: OpenedLunchbox = {
      box: 1,
      ...rollLunchbox('gold', { characters: fresh.unlockedCharacters, costumes: fresh.unlockedCostumes, streakFreezes: fresh.streakFreezes }),
    };
    // Taking the box off the list in this transaction is what stops it opening twice.
    awardXp(tx, {
      orgId,
      eventId: `${won.eventKey}_${now.getTime()}`,
      userId: uid,
      tier: fresh.league,
      source: 'lunchbox',
      base: reward.xp,
      multiplier: 1,
      label: won.label,
      date: today,
      dailyCap: org.dailyXpCap,
      earnedToday,
      taskId: null,
      reviewId: null,
    });
    tx.update(userRef, { ...taken, ...bonusUpdate(fresh, reward) });
    return reward;
  });
  await rerankLeague(orgId, isoWeekId(today));
  return opened;
}

/** Opens a gold lunchbox won at a streak milestone (`days`), if they have one waiting. */
export function openStreakBoxFor(orgId: string, uid: string, days: number, now: Date = new Date()) {
  return openWonBoxFor(
    orgId,
    uid,
    {
      label: `${days}-day streak lunchbox`,
      eventKey: `streakbox_${uid}_${days}`,
      missing: 'There’s no streak lunchbox to open.',
      take: (u) => {
        const at = u.streakBoxes.indexOf(days);
        return at < 0 ? null : { streakBoxes: u.streakBoxes.filter((_, i) => i !== at) };
      },
    },
    now,
  );
}

/** Opens the gold lunchbox won in the Diamond final of `weekId`, if they have it waiting. */
export function openFinalBoxFor(orgId: string, uid: string, weekId: string, now: Date = new Date()) {
  return openWonBoxFor(
    orgId,
    uid,
    {
      label: 'Diamond Cup lunchbox',
      eventKey: `finalbox_${uid}_${weekId}`,
      missing: 'There’s no Diamond Cup lunchbox to open.',
      take: (u) => (u.finalBoxes.includes(weekId) ? { finalBoxes: u.finalBoxes.filter((w) => w !== weekId) } : null),
    },
    now,
  );
}

export const openStreakBox = onCall(async (request) => {
  const orgId = request.auth?.token.orgId as string | undefined;
  if (!request.auth || !orgId) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { days } = (request.data ?? {}) as { days?: unknown };
  if (typeof days !== 'number' || !Number.isInteger(days)) throw new HttpsError('invalid-argument', 'Which streak lunchbox?');
  return openStreakBoxFor(orgId, request.auth.uid, days);
});

export const openFinalBox = onCall(async (request) => {
  const orgId = request.auth?.token.orgId as string | undefined;
  if (!request.auth || !orgId) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { weekId } = (request.data ?? {}) as { weekId?: unknown };
  if (typeof weekId !== 'string' || !/^\d{4}-W\d{2}$/.test(weekId)) throw new HttpsError('invalid-argument', 'Which Diamond Cup lunchbox?');
  return openFinalBoxFor(orgId, request.auth.uid, weekId);
});
