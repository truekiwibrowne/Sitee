import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { buildEvSnapshot, EV_DASHBOARD_REPORTS, evDashboardEntry, evPlanInputSchema, evPlanSchema, evSnapshotSchema, isCompanyAdmin, localDateIn, paths, type EvAnswer, type Role } from '@site-streak/shared';

// Earned value plans (docs/EARNED_VALUE.md). The plan holds budgets, so it's written only here,
// after checking it, and read only by those who may see money (firestore.rules).

export type Who = { uid: string; orgId: string; role: Role; admin: boolean };

/** Admins, construction managers, and project managers on that project. */
export async function canPlan(who: Who, projectId: string) {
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
  await refreshEvDashboard(who.orgId, projectId);
  return { packages: packages.length };
}

/** Who's calling, from their sign-in. */
export function caller(request: CallableRequest): Who {
  const token = request.auth?.token as { orgId?: string; role?: Role; admin?: boolean } | undefined;
  if (!request.auth || !token?.orgId || !token.role) throw new HttpsError('unauthenticated', 'Sign in first.');
  return { uid: request.auth.uid, orgId: token.orgId, role: token.role, admin: token.admin === true };
}

export const saveEvPlan = onCall(async (request) => saveEvPlanFor(caller(request), request.data));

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
  await refreshEvDashboard(orgId, projectId);
  return snapshot;
}

const evDashboardPath = (orgId: string) => `${paths.dashboard(orgId)}/earnedValue`;

/**
 * Keeps the project's entry on the company dashboard (dashboard/earnedValue) up to date: its
 * plan line and reports as % of the budget, no money. Removes it when the plan is empty or
 * gone. A failure here is logged, never passed on: the report or plan is already saved.
 */
export async function refreshEvDashboard(orgId: string, projectId: string) {
  const db = getFirestore();
  try {
    const [planSnap, projectSnap, reports] = await Promise.all([
      db.doc(`${paths.evPlans(orgId)}/${projectId}`).get(),
      db.doc(`${paths.projects(orgId)}/${projectId}`).get(),
      db.collection(paths.evSnapshots(orgId, projectId)).orderBy('date', 'desc').limit(EV_DASHBOARD_REPORTS).get(),
    ]);
    const plan = planSnap.exists ? evPlanSchema.safeParse(planSnap.data()) : null;
    const timezone = (projectSnap.get('timezone') as string | undefined) ?? 'UTC';
    const parsed = reports.docs.flatMap((d) => {
      const r = evSnapshotSchema.safeParse(d.data());
      return r.success ? [r.data] : [];
    });
    const entry = plan?.success && projectSnap.exists ? evDashboardEntry(plan.data, parsed.reverse(), localDateIn(timezone)) : null;
    await db.doc(evDashboardPath(orgId)).set({ projects: { [projectId]: entry ? { ...entry, updatedAt: Timestamp.now() } : FieldValue.delete() } }, { merge: true });
  } catch (err) {
    logger.error('Couldn’t update the earned value dashboard', { orgId, projectId, err });
  }
}
