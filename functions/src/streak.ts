import { getFirestore, type Transaction } from 'firebase-admin/firestore';
import { judgeStreakDay, milestoneReached, paths, taskSchema, trimStreakDays, userSchema, type StreakDayResult, type UserDoc } from '@site-streak/shared';

// Streaks for every role (rules in packages/shared/src/streak.ts). A day is credited the
// moment its last task is done, so the flame goes up straight away; the hourly job judges
// each day after local midnight, keeping days finished early and freezing or breaking missed ones.

/** The user-doc changes for a day's result. */
function streakUpdate(user: UserDoc, date: string, result: StreakDayResult) {
  const streakDays = { ...trimStreakDays(user.streakDays, date), [date]: result };
  if (result === 'frozen') return { streakDays, streakFreezes: user.streakFreezes - 1 };
  if (result === 'missed') return { streakDays, streak: 0 };
  const streak = user.streak + 1;
  const milestone = milestoneReached(streak);
  return {
    streakDays,
    streak,
    bestStreak: Math.max(user.bestStreak, streak),
    ...(milestone ? { streakBoxes: [...user.streakBoxes, milestone] } : {}),
  };
}

async function dayTasks(tx: Transaction, orgId: string, uid: string, date: string) {
  const snap = await tx.get(getFirestore().collection(paths.tasks(orgId)).where('assigneeId', '==', uid).where('date', '==', date));
  return snap.docs.map((d) => ({ ref: d.ref, ...taskSchema.parse(d.data()) }));
}

/** After a task is done on `date` (the person's local today): credits the day if that was the last one. */
export async function creditStreakDay(orgId: string, uid: string, date: string) {
  const db = getFirestore();
  const userRef = db.doc(`${paths.users(orgId)}/${uid}`);
  await db.runTransaction(async (tx) => {
    const [userSnap, tasks] = await Promise.all([tx.get(userRef), dayTasks(tx, orgId, uid, date)]);
    if (!userSnap.exists) return;
    const user = userSchema.parse(userSnap.data());
    if (user.streakDays[date] || judgeStreakDay(tasks, date) !== 'kept') return;
    tx.update(userRef, streakUpdate(user, date, 'kept'));
  });
}

/**
 * Once `date` is over: keeps it if everything was done (and it wasn't already credited);
 * otherwise a freeze covers it and excuses what's left, or the streak resets and what's left
 * is marked late. Nothing due: nothing changes. Safe to run twice.
 */
export async function judgeStreakDayFor(orgId: string, uid: string, date: string) {
  const db = getFirestore();
  const userRef = db.doc(`${paths.users(orgId)}/${uid}`);
  return db.runTransaction(async (tx) => {
    const [userSnap, tasks] = await Promise.all([tx.get(userRef), dayTasks(tx, orgId, uid, date)]);
    if (!userSnap.exists) return null;
    const user = userSchema.parse(userSnap.data());
    if ((user.streakCheckedOn ?? '') >= date) return null;
    const judged = judgeStreakDay(tasks, date);
    if (judged === null || user.streakDays[date]) {
      tx.update(userRef, { streakCheckedOn: date });
      return judged;
    }
    const result: StreakDayResult = judged === 'kept' ? 'kept' : user.streakFreezes > 0 ? 'frozen' : 'missed';
    tx.update(userRef, { ...streakUpdate(user, date, result), streakCheckedOn: date });
    for (const t of tasks.filter((x) => ['open', 'late'].includes(x.status))) {
      tx.update(t.ref, { status: result === 'frozen' ? 'excused' : 'late' });
    }
    return result;
  });
}
