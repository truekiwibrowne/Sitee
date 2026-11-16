import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore, Timestamp, type DocumentReference } from 'firebase-admin/firestore';
import {
  invitePath,
  isDocId,
  localDateIn,
  localMinutesIn,
  paths,
  projectSchema,
  taskSchema,
  zonedTimeToUtc,
} from '@site-streak/shared';
import { requireAdmin } from './admin.js';
import { refreshEvDashboard } from './earnedValue.js';

// Admin changes to projects and forms that reach tasks, which are server-only: a new time
// zone moves the due times of tasks still to do; deleting a project or form clears its
// tasks still to do. Reports already sent, and done tasks, are kept as records.

const TO_DO = ['open', 'locked', 'late'];
const timeOfDay = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Deletes many docs without hitting the batch limit. */
async function deleteAll(refs: DocumentReference[]) {
  const writer = getFirestore().bulkWriter();
  for (const ref of refs) void writer.delete(ref);
  await writer.close();
}

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Admin: rename a project, change its address, time zone, lunch or knock-off time. */
export const updateProject = onCall(async (request) => {
  const admin = requireAdmin(request);
  const d = (request.data ?? {}) as Record<string, unknown>;
  const projectId = isDocId(d.projectId) ? d.projectId : '';
  const name = typeof d.name === 'string' ? d.name.trim() : '';
  const address = typeof d.address === 'string' ? d.address.trim() : '';
  const timezone = typeof d.timezone === 'string' ? d.timezone : '';
  const breaks = ['lunchTime', 'knockOffTime'] as const;
  if (!projectId || !name || name.length > 80 || address.length > 200 || !Intl.supportedValuesOf('timeZone').includes(timezone)) {
    throw new HttpsError('invalid-argument', 'Enter a name and pick a time zone.');
  }
  if (breaks.some((b) => d[b] !== undefined && (typeof d[b] !== 'string' || !timeOfDay.test(d[b] as string)))) {
    throw new HttpsError('invalid-argument', 'Break times look like 12:30.');
  }

  const db = getFirestore();
  const ref = db.doc(`${paths.projects(admin.orgId)}/${projectId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'That project no longer exists.');
  const before = projectSchema.parse(snap.data());
  await ref.update({ name, address, timezone, ...Object.fromEntries(breaks.flatMap((b) => (d[b] ? [[b, d[b]]] : []))) });

  // Same clock time on the same day, in the new zone.
  let moved = 0;
  if (timezone !== before.timezone) {
    const today = localDateIn(before.timezone);
    const tasks = await db.collection(paths.tasks(admin.orgId)).where('projectId', '==', projectId).where('date', '>=', today).get();
    const writer = db.bulkWriter();
    for (const doc of tasks.docs) {
      const t = taskSchema.parse(doc.data());
      if (!TO_DO.includes(t.status)) continue;
      const shift = (at: { toMillis(): number } | null) =>
        at ? Timestamp.fromMillis(zonedTimeToUtc(t.date, clock(localMinutesIn(before.timezone, new Date(at.toMillis()))), timezone)) : null;
      void writer.update(doc.ref, { dueAt: shift(t.dueAt), opensAt: shift(t.opensAt) });
      moved++;
    }
    await writer.close();
  }
  return { moved };
});

/** Admin: delete a project, its zones and its tasks still to do. Sent reports stay as records. */
export const deleteProject = onCall(async (request) => {
  const admin = requireAdmin(request);
  const asked = (request.data as { projectId?: unknown } | null)?.projectId;
  const projectId = isDocId(asked) ? asked : '';
  const db = getFirestore();
  const org = admin.orgId;
  if (!projectId) throw new HttpsError('not-found', 'That project no longer exists.');
  const ref = db.doc(`${paths.projects(org)}/${projectId}`);
  if (!(await ref.get()).exists) throw new HttpsError('not-found', 'That project no longer exists.');

  const [zones, tasks, members, forms, invites, jobs] = await Promise.all([
    db.collection(paths.zones(org)).where('projectId', '==', projectId).get(),
    db.collection(paths.tasks(org)).where('projectId', '==', projectId).get(),
    db.collection(paths.users(org)).where('projectIds', 'array-contains', projectId).get(),
    db.collection(paths.taskTemplates(org)).where('projectIds', 'array-contains', projectId).get(),
    db.collection('invites').where('orgId', '==', org).get(),
    // The jobs in Assign for just this project (jobs for every project carry on for the others).
    db.collection(paths.schedules(org)).where('projectId', '==', projectId).get(),
  ]);
  const zoneIds = zones.docs.map((z) => z.id);
  const toDo = tasks.docs.filter((t) => TO_DO.includes(t.get('status') as string));

  const writer = db.bulkWriter();
  for (const m of members.docs) {
    void writer.update(m.ref, {
      projectIds: FieldValue.arrayRemove(projectId),
      ...(zoneIds.length ? { zoneIds: FieldValue.arrayRemove(...zoneIds) } : {}),
    });
  }
  for (const inv of invites.docs) {
    const projectIds = (inv.get('projectIds') as string[]).filter((id) => id !== projectId);
    const invZones = (inv.get('zoneIds') as string[]).filter((id) => !zoneIds.includes(id));
    if (projectIds.length !== (inv.get('projectIds') as string[]).length) void writer.update(db.doc(invitePath(inv.id)), { projectIds, zoneIds: invZones });
  }
  // A form that only ran on this project would otherwise run on every project: switch it off.
  for (const f of forms.docs) {
    const left = (f.get('projectIds') as string[]).filter((id) => id !== projectId);
    // Forms no longer belong to projects (Assign hands them out), so the form itself stays on.
    void writer.update(f.ref, { projectIds: left });
  }
  await writer.close();
  await deleteAll([...toDo.map((t) => t.ref), ...zones.docs.map((z) => z.ref), ...jobs.docs.map((j) => j.ref), ref]);
  // Its earned value plan and reports stay as records; it just leaves the dashboard.
  await refreshEvDashboard(org, projectId);
  return { tasksRemoved: toDo.length, zonesRemoved: zoneIds.length };
});

/**
 * Admin: delete a form and its tasks still to do. It's kept, hidden, so past reports still
 * show their questions. Construction managers can delete lessons they made.
 */
export const deleteForm = onCall(async (request) => {
  const token = request.auth?.token as { orgId?: string; role?: string; admin?: boolean } | undefined;
  const isCm = !!request.auth && !!token?.orgId && token.role === 'constructionManager' && token.admin !== true;
  const who = isCm ? { uid: request.auth!.uid, orgId: token.orgId! } : requireAdmin(request);
  const asked = (request.data as { formId?: unknown } | null)?.formId;
  const formId = isDocId(asked) ? asked : '';
  const db = getFirestore();
  if (!formId) throw new HttpsError('not-found', 'That form no longer exists.');
  const ref = db.doc(`${paths.taskTemplates(who.orgId)}/${formId}`);
  const form = await ref.get();
  if (!form.exists) throw new HttpsError('not-found', 'That form no longer exists.');
  if (isCm && (form.get('category') !== 'lesson' || form.get('createdById') !== who.uid)) {
    throw new HttpsError('permission-denied', 'You can only delete lessons you made.');
  }
  await ref.update({ deleted: true, active: false });
  const tasks = await db.collection(paths.tasks(who.orgId)).where('templateId', '==', formId).get();
  const toDo = tasks.docs.filter((t) => TO_DO.includes(t.get('status') as string));
  // And the jobs in Assign that hand this form out: they'd make nothing now, but would still be listed.
  const jobs = await db.collection(paths.schedules(who.orgId)).where('formId', '==', formId).get();
  await deleteAll([...toDo.map((t) => t.ref), ...jobs.docs.map((j) => j.ref)]);
  return { tasksRemoved: toDo.length };
});
