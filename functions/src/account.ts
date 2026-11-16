import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import {
  isCompanyAdmin,
  isoWeekId,
  localDateIn,
  orgSchema,
  paths,
  submissionSchema,
  taskSchema,
  userSchema,
  type Role,
  type UserDoc,
} from '@site-streak/shared';
import { findReviewer, NO_REVIEW_STARS, scoreReport, xpDay } from './work.js';
import { awardXp, xpEarnedOn } from './xp.js';
import { rerankLeague } from './league.js';
import { queueDashboardRefresh } from './dashboard.js';

// Me → Delete my account (backlog item 8; the App Store and Google Play require it). Decided
// 10 Nov 2026:
//  - Deleted: the sign-in account, the user doc (email, character, XP, streak, lunchboxes,
//    trophies), their leaderboard places (company and open), XP history, tasks still to do,
//    jobs given to them, device check-ins, and support tickets with their screenshots.
//  - Kept, as the company's work records: reports, photos and reviews they made, under their
//    name (orgs/{orgId}/formerMembers/{uid} keeps just the name and role for that).
//  - Reviews waiting for them go to the next person up on that project; with nobody there,
//    the report is paid as if unchecked (2 stars).
//  - The company's only admin must make someone else admin first, unless they're the only
//    person in it: then the whole company is deleted (they confirm that separately).
//  - A demo visitor's sandbox is deleted with them.

type Caller = { uid: string; orgId: string | null; demo: boolean };

async function deleteWhere(query: FirebaseFirestore.Query) {
  const snap = await query.get();
  const writer = getFirestore().bulkWriter();
  for (const d of snap.docs) void writer.delete(d.ref);
  await writer.close();
  return snap.size;
}

/** Their company and open leaderboard places, every week. */
async function deleteLeaguePlaces(orgId: string | null, uid: string) {
  const db = getFirestore();
  const weeks = [
    ...(orgId ? await db.collection(`${paths.org(orgId)}/leagues`).listDocuments() : []).map((w) => db.doc(`${paths.leagueMembers(orgId!, w.id)}/${uid}`)),
    ...(await db.collection('openLeagues').listDocuments()).map((w) => db.doc(`${paths.openLeagueMembers(w.id)}/${uid}`)),
  ];
  const writer = db.bulkWriter();
  for (const ref of weeks) void writer.delete(ref);
  await writer.close();
}

/** Things kept outside any company: device check-ins and support tickets (with screenshots). */
async function deletePersonalExtras(uid: string) {
  const db = getFirestore();
  await deleteWhere(db.collection(paths.devices).where('uid', '==', uid));
  await deleteWhere(db.collection(paths.supportTickets).where('uid', '==', uid));
  await getStorage().bucket().deleteFiles({ prefix: `support/${uid}/` }).catch(() => undefined);
}

/**
 * Each review still waiting for them goes to the next person up on that project; with nobody
 * there, the report scores straight away at two stars, as if nobody checks it.
 */
export async function passOnReviews(orgId: string, uid: string) {
  const db = getFirestore();
  const waiting = (await db.collection(paths.tasks(orgId)).where('assigneeId', '==', uid).get()).docs.filter(
    (d) => d.get('kind') === 'review' && ['open', 'late'].includes(d.get('status') as string),
  );
  let passed = 0;
  let scored = 0;
  const weeks = new Set<string>();
  for (const reviewTask of waiting) {
    const submissionId = reviewTask.get('submissionId') as string | null;
    const subSnap = submissionId ? await db.doc(`${paths.submissions(orgId)}/${submissionId}`).get() : null;
    const sub = subSnap?.exists ? submissionSchema.safeParse(subSnap.data()) : null;
    if (!sub?.success) {
      await reviewTask.ref.delete();
      continue;
    }
    const taskRef = db.doc(`${paths.tasks(orgId)}/${sub.data.taskId}`);
    const task = taskSchema.parse((await taskRef.get()).data());
    const authorSnap = await db.doc(`${paths.users(orgId)}/${sub.data.authorId}`).get();
    const members = (await db.collection(paths.users(orgId)).where('projectIds', 'array-contains', task.projectId).get()).docs.filter((m) => m.id !== uid);
    const author = authorSnap.exists ? userSchema.parse(authorSnap.data()) : null;
    const next = author ? findReviewer(members, { ...task, assignedById: task.assignedById === uid ? null : task.assignedById }, sub.data.authorId, author.role) : null;
    if (next) {
      await reviewTask.ref.update({ assigneeId: next });
      passed++;
      continue;
    }
    // Nobody left to check it: paid as if unchecked.
    const { xpDate: date } = await xpDay(orgId, task, new Date(sub.data.capturedAt.toMillis()));
    const earnedToday = author ? await xpEarnedOn(orgId, sub.data.authorId, date) : 0;
    await db.runTransaction(async (tx) => {
      const [fresh, orgSnap] = await Promise.all([tx.get(taskRef), tx.get(db.doc(paths.org(orgId)))]);
      if (fresh.get('status') !== 'submitted') {
        tx.delete(reviewTask.ref);
        return;
      }
      if (author) {
        const xp = scoreReport(sub.data, task, NO_REVIEW_STARS);
        awardXp(tx, {
          orgId,
          eventId: `auto_${sub.data.taskId}`,
          userId: sub.data.authorId,
          tier: author.league,
          source: 'review',
          base: task.xp,
          multiplier: xp.multiplier,
          breakdown: xp.breakdown,
          label: task.title,
          date,
          dailyCap: orgSchema.parse(orgSnap.data()).dailyXpCap,
          earnedToday,
          taskId: sub.data.taskId,
          reviewId: null,
        });
      }
      tx.update(taskRef, { status: 'reviewed' });
      tx.delete(reviewTask.ref);
    });
    weeks.add(isoWeekId(date));
    scored++;
  }
  for (const w of weeks) await rerankLeague(orgId, w);
  return { passed, scored };
}

/**
 * Takes someone out of a company, whether they deleted their account or an admin removed them:
 * reviews waiting for them pass on, their tasks still to do and the jobs given to them go, and so
 * do their XP history and leaderboard places. The company keeps their reports, photos and reviews,
 * with their name and role (formerMembers).
 */
export async function leaveCompany(orgId: string, uid: string, person: Pick<UserDoc, 'name' | 'role'>) {
  const db = getFirestore();
  const reviews = await passOnReviews(orgId, uid);
  const tasks = (await db.collection(paths.tasks(orgId)).where('assigneeId', '==', uid).get()).docs.filter((d) =>
    ['open', 'locked', 'late'].includes(d.get('status') as string),
  );
  const writer = db.bulkWriter();
  for (const t of tasks) void writer.delete(t.ref);
  await writer.close();
  await deleteWhere(db.collection(paths.schedules(orgId)).where('assigneeId', '==', uid));
  await deleteWhere(db.collection(paths.xpEvents(orgId)).where('userId', '==', uid));
  await deleteLeaguePlaces(orgId, uid);

  // What the company's records still show: just the name and role they had.
  const record: Pick<UserDoc, 'name'> & { role: Role; leftAt: FieldValue } = { name: person.name, role: person.role, leftAt: FieldValue.serverTimestamp() };
  await db.doc(`${paths.formerMembers(orgId)}/${uid}`).set(record);
  await db.doc(`${paths.users(orgId)}/${uid}`).delete();

  // Leaderboards and the dashboard without them.
  await rerankLeague(orgId, isoWeekId(localDateIn('UTC'))).catch(() => undefined);
  await queueDashboardRefresh(orgId, { canWait: false }).catch(() => undefined);
  return { reviewsPassed: reviews.passed, reviewsScored: reviews.scored, tasksRemoved: tasks.length };
}

/** The whole company, when its only person deletes their account (they confirmed it). */
async function deleteCompany(orgId: string, members: string[]) {
  const db = getFirestore();
  for (const uid of members) await deleteLeaguePlaces(null, uid);
  await deleteWhere(db.collection('invites').where('orgId', '==', orgId));
  await deleteWhere(db.collection(paths.tvPairings).where('pairedOrgId', '==', orgId));
  await db.recursiveDelete(db.doc(paths.org(orgId)));
  await getStorage().bucket().deleteFiles({ prefix: `orgs/${orgId}/` }).catch(() => undefined);
}

export async function deleteMyAccountFor(me: Caller, data: { deleteCompany?: unknown }) {
  const db = getFirestore();
  const auth = getAuth();

  // A demo visitor: their sandbox goes with them.
  if (me.demo && me.orgId) {
    await db.recursiveDelete(db.doc(paths.org(me.orgId)));
    await getStorage().bucket().deleteFiles({ prefix: `orgs/${me.orgId}/` }).catch(() => undefined);
    await auth.deleteUser(me.uid).catch(() => undefined);
    return { deleted: 'demo' as const };
  }

  // Signed in but never joined a company.
  if (!me.orgId) {
    await deletePersonalExtras(me.uid);
    await auth.deleteUser(me.uid).catch(() => undefined);
    return { deleted: 'account' as const };
  }

  const orgId = me.orgId;
  const people = (await db.collection(paths.users(orgId)).get()).docs.map((d) => ({ ...userSchema.parse(d.data()), id: d.id }));
  const mine = people.find((p) => p.id === me.uid);
  if (!mine) throw new HttpsError('not-found', 'Your account isn’t in a company any more. Sign out and back in.');
  const admins = people.filter((p) => isCompanyAdmin(p));
  if (isCompanyAdmin(mine) && admins.length === 1) {
    if (people.length > 1) {
      throw new HttpsError('failed-precondition', 'You’re the company’s only admin. Make someone else company admin on People first, then delete your account.', { reason: 'onlyAdmin' });
    }
    if (data.deleteCompany !== true) {
      throw new HttpsError('failed-precondition', 'You’re the only person in your company, so deleting your account deletes the whole company.', { reason: 'onlyMember' });
    }
    await deleteCompany(orgId, [me.uid]);
    await deletePersonalExtras(me.uid);
    await auth.deleteUser(me.uid).catch(() => undefined);
    logger.info('Deleted a company with its only member', { orgId });
    return { deleted: 'company' as const };
  }

  const left = await leaveCompany(orgId, me.uid, mine);
  await deletePersonalExtras(me.uid);
  await auth.deleteUser(me.uid).catch(() => undefined);
  logger.info('Deleted an account', { orgId, ...left });
  return { deleted: 'account' as const };
}

export const deleteMyAccount = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const token = request.auth.token as { orgId?: string; demo?: boolean };
  return deleteMyAccountFor({ uid: request.auth.uid, orgId: token.orgId ?? null, demo: token.demo === true }, (request.data ?? {}) as { deleteCompany?: unknown });
});
