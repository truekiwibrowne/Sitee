import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  addDays,
  localDateIn,
  paths,
  projectSchema,
  ROLE_LADDER,
  taskTemplateSchema,
  userSchema,
  zonedTimeToUtc,
  zoneSchema,
  type Role,
  type Task,
} from '@site-streak/shared';

// Managers hand a form to someone below them, e.g. a rebar hold point "as needed" or an
// extra inspection. Tasks are server-only, so this checks who may assign what to whom.

/** How far ahead a task can be assigned. */
const MAX_DAYS_AHEAD = 62;

const rank = (role: Role) => ROLE_LADDER.indexOf(role as (typeof ROLE_LADDER)[number]);

export const assignTask = onCall(async (request) => {
  const claims = request.auth?.token as { orgId?: string; role?: Role } | undefined;
  if (!request.auth || !claims?.orgId || !claims.role) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { orgId, role: myRole } = claims;
  const myId = request.auth.uid;

  const d = (request.data ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 128 ? v : null);
  const formId = str(d.formId);
  const assigneeId = str(d.assigneeId);
  const projectId = str(d.projectId);
  const zoneId = d.zoneId === null ? null : str(d.zoneId);
  const date = typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : null;
  const dueTime = d.dueTime === null ? null : typeof d.dueTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.dueTime) ? d.dueTime : undefined;
  if (!formId || !assigneeId || !projectId || zoneId === undefined || !date || dueTime === undefined) {
    throw new HttpsError('invalid-argument', 'Pick a person, a form, a place and a day.');
  }

  const db = getFirestore();
  const [meSnap, assigneeSnap, formSnap, projectSnap, zoneSnap] = await Promise.all([
    db.doc(`${paths.users(orgId)}/${myId}`).get(),
    db.doc(`${paths.users(orgId)}/${assigneeId}`).get(),
    db.doc(`${paths.taskTemplates(orgId)}/${formId}`).get(),
    db.doc(`${paths.projects(orgId)}/${projectId}`).get(),
    zoneId ? db.doc(`${paths.zones(orgId)}/${zoneId}`).get() : Promise.resolve(null),
  ]);
  if (!meSnap.exists || !assigneeSnap.exists || !formSnap.exists || !projectSnap.exists || (zoneSnap && !zoneSnap.exists)) {
    throw new HttpsError('not-found', 'That person, form or place isn’t in your company.');
  }
  const me = userSchema.parse(meSnap.data());
  const assignee = userSchema.parse(assigneeSnap.data());
  const form = taskTemplateSchema.parse(formSnap.data());
  const project = projectSchema.parse(projectSnap.data());
  const zone = zoneSnap ? zoneSchema.parse(zoneSnap.data()) : null;

  if (myRole !== 'admin' && rank(assignee.role) >= rank(myRole)) {
    throw new HttpsError('permission-denied', 'You can only assign tasks to people below you.');
  }
  if (form.role !== assignee.role) throw new HttpsError('invalid-argument', `That form is for a different role.`);
  if (!assignee.projectIds.includes(projectId) || (myRole !== 'admin' && !me.projectIds.includes(projectId))) {
    throw new HttpsError('permission-denied', 'You both need to be on that project.');
  }
  if (zone) {
    if (zone.projectId !== projectId) throw new HttpsError('invalid-argument', 'That zone is on a different project.');
    if (!assignee.zoneIds.includes(zoneId!)) throw new HttpsError('permission-denied', `${assignee.name} doesn’t work in ${zone.name}.`);
    if (myRole === 'siteManager' && !me.zoneIds.includes(zoneId!)) throw new HttpsError('permission-denied', `You don’t cover ${zone.name}.`);
  }

  const today = localDateIn(project.timezone);
  if (date < today || date > addDays(today, MAX_DAYS_AHEAD)) {
    throw new HttpsError('invalid-argument', 'Pick a day from today to two months ahead.');
  }

  const task: Omit<Task, 'createdAt'> & { createdAt: FieldValue } = {
    kind: 'assigned',
    title: form.name,
    templateId: formId,
    assigneeId,
    assignedById: myId,
    zoneId,
    projectId,
    date,
    dueAt: dueTime ? Timestamp.fromMillis(zonedTimeToUtc(date, dueTime, project.timezone)) : null,
    opensAt: form.allowEarly ? null : Timestamp.fromMillis(zonedTimeToUtc(date, '00:00', project.timezone)),
    status: 'open',
    doneOn: null,
    doneAt: null,
    dependsOn: [],
    parentTaskId: null,
    order: 5,
    xp: form.xp,
    submissionId: null,
    createdAt: FieldValue.serverTimestamp(),
  };
  const ref = await db.collection(paths.tasks(orgId)).add(task);
  return { taskId: ref.id };
});
