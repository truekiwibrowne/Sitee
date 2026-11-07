import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { buildEvSnapshot, evPlanInputSchema, evPlanSchema, isCompanyAdmin, paths, type EvAnswer, type Role } from '@site-streak/shared';

// Earned value plans (docs/EARNED_VALUE.md). The plan holds budgets, so it's written only here,
// after checking it, and read only by those who may see money (firestore.rules).

type Who = { uid: string; orgId: string; role: Role; admin: boolean };

/** Admins, construction managers, and project managers on that project. */
async function canPlan(who: Who, projectId: string) {
  if (isCompanyAdmin(who) || who.role === 'constructionManager') return true;
  if (who.role !== 'projectManager') return false;
  const me = await getFirestore().doc(`${paths.users(who.orgId)}/${who.uid}`).get();
  return ((me.get('projectIds') as string[] | undefined) ?? []).includes(projectId);
}

export async function saveEvPlanFor(who: Who, data: unknown) {
  const input = evPlanInputSchema.safeParse(data);
  if (!input.success) throw new HttpsError('invalid-argument', input.error.issues[0]?.message ?? 'That plan isn’t right.');
  const { projectId, currency, packages } = input.data;
  const db = getFirestore();
  if (!(await db.doc(`${paths.projects(who.orgId)}/${projectId}`).get()).exists) throw new HttpsError('not-found', 'That project no longer exists.');
  if (!(await canPlan(who, projectId))) {
    throw new HttpsError('permission-denied', 'Only admins, construction managers and this project’s project managers can change its plan.');
  }
  const zoneIds = [...new Set(packages.flatMap((p) => (p.zoneId ? [p.zoneId] : [])))];
  if (zoneIds.length) {
    const zones = await db.getAll(...zoneIds.map((z) => db.doc(`${paths.zones(who.orgId)}/${z}`)));
    if (zones.some((z) => !z.exists || z.get('projectId') !== projectId)) throw new HttpsError('invalid-argument', 'A package’s zone isn’t on this project.');
  }
  await db.doc(`${paths.evPlans(who.orgId)}/${projectId}`).set({ currency, packages, updatedAt: Timestamp.now(), updatedById: who.uid });
  return { packages: packages.length };
}

export const saveEvPlan = onCall(async (request) => {
  const token = request.auth?.token as { orgId?: string; role?: Role; admin?: boolean } | undefined;
  if (!request.auth || !token?.orgId || !token.role) throw new HttpsError('unauthenticated', 'Sign in first.');
  return saveEvPlanFor({ uid: request.auth.uid, orgId: token.orgId, role: token.role, admin: token.admin === true }, request.data);
});

/**
 * After an earned value report arrives: works out its snapshot from the project's plan and the
 * last report's %s (orgs/{orgId}/evPlans/{projectId}/snapshots/{date}). No plan: nothing to do.
 */
export async function recordEvSnapshot(orgId: string, projectId: string, date: string, submissionId: string, authorId: string, answer: EvAnswer) {
  const db = getFirestore();
  const planSnap = await db.doc(`${paths.evPlans(orgId)}/${projectId}`).get();
  const plan = planSnap.exists ? evPlanSchema.safeParse(planSnap.data()) : null;
  if (!plan?.success) {
    logger.warn('Earned value report without a plan', { orgId, projectId, submissionId });
    return null;
  }
  const snapshots = db.collection(paths.evSnapshots(orgId, projectId));
  const last = await snapshots.where('date', '<', date).orderBy('date', 'desc').limit(1).get();
  const previous: Record<string, number> = Object.fromEntries(
    ((last.docs[0]?.get('packages') as { id: string; pct: number }[] | undefined) ?? []).map((p) => [p.id, p.pct]),
  );
  const snapshot = { ...buildEvSnapshot(plan.data, answer, previous, date), submissionId, authorId, currency: plan.data.currency, createdAt: Timestamp.now() };
  await snapshots.doc(date).set(snapshot);
  return snapshot;
}
