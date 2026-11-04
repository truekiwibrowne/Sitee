import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getFirestore } from 'firebase-admin/firestore';
import { isoWeekId, localDateIn, MAX_STREAK_FREEZES, orgSchema, paths, projectSchema, userSchema } from '@site-streak/shared';
import { rerankLeague } from './league.js';
import { spendXp } from './xp.js';

// The XP shop. Prices are company settings (org.prices, set by the admin). A quiz retry is
// bought in functions/src/lessons.ts, straight after a fail; a streak freeze is bought here.

/** Buys one streak freeze with XP, if they have room for it (up to 3) and enough XP. */
export async function buyStreakFreezeFor(orgId: string, uid: string, now: Date = new Date()): Promise<{ price: number; streakFreezes: number }> {
  const db = getFirestore();
  const userRef = db.doc(`${paths.users(orgId)}/${uid}`);
  const user = userSchema.parse((await userRef.get()).data());
  const projectId = user.projectIds[0];
  const timezone = projectId ? projectSchema.parse((await db.doc(`${paths.projects(orgId)}/${projectId}`).get()).data()).timezone : 'UTC';
  const today = localDateIn(timezone, now);
  const memberRef = db.doc(`${paths.leagueMembers(orgId, isoWeekId(today))}/${uid}`);

  const bought = await db.runTransaction(async (tx) => {
    const [userSnap, orgSnap, memberSnap] = await Promise.all([tx.get(userRef), tx.get(db.doc(paths.org(orgId))), tx.get(memberRef)]);
    const fresh = userSchema.parse(userSnap.data());
    const price = orgSchema.parse(orgSnap.data()).prices.streakFreeze;
    if (fresh.streakFreezes >= MAX_STREAK_FREEZES) throw new HttpsError('failed-precondition', `You already have ${MAX_STREAK_FREEZES} streak freezes, the most you can hold.`);
    if (fresh.xpTotal < price) throw new HttpsError('failed-precondition', `A streak freeze costs ${price} XP and you have ${fresh.xpTotal}.`);
    spendXp(tx, {
      orgId,
      eventId: `freeze_${uid}_${now.getTime()}`,
      userId: uid,
      price,
      label: 'Streak freeze',
      date: today,
      weeklyXp: (memberSnap.get('weeklyXp') as number | undefined) ?? 0,
      taskId: null,
    });
    // spendXp has already queued the XP change on this doc; this adds the freeze.
    tx.update(userRef, { streakFreezes: fresh.streakFreezes + 1 });
    return { price, streakFreezes: fresh.streakFreezes + 1 };
  });
  await rerankLeague(orgId, isoWeekId(today));
  return bought;
}

export const buyStreakFreeze = onCall(async (request) => {
  const orgId = request.auth?.token.orgId as string | undefined;
  if (!request.auth || !orgId) throw new HttpsError('unauthenticated', 'Sign in first.');
  return buyStreakFreezeFor(orgId, request.auth.uid);
});
