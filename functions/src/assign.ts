import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  addDays,
  ASSIGNS_TO,
  localDateIn,
  MAX_ASSIGN_ROWS,
  monthEndOf,
  paths,
  planSchedule,
  projectSchema,
  REPEATS,
  taskTemplateSchema,
  userSchema,
  zonedTimeToUtc,
  zoneSchema,
  ZONE_ROLES,
  type AssignRow,
  type Project,
  type Role,
  type Schedule,
  type Task,
  type TaskTemplate,
  type UserDoc,
  type Zone,
} from '@site-streak/shared';
import { createMissing } from './daily.js';

// Managers hand forms to people in the roles below them (ASSIGNS_TO; admins to anyone): one
// task at a time (assignTask), or many from the Excel sheet (assignBulk), once or repeating.
// Tasks are server-only, so both check who may assign what to whom with the same rules.

/** How far ahead a one-off task can be assigned. */
const MAX_DAYS_AHEAD = 62;
/** How long a repeating job can run: a long project. */
const MAX_SCHEDULE_DAYS = 3 * 366;

type Ctx = {
  orgId: string;
  myId: string;
  myRole: Role;
  me: UserDoc;
  people: Map<string, UserDoc>;
  forms: Map<string, TaskTemplate>;
  projects: Map<string, Project>;
  zones: Map<string, Zone>;
};

function caller(request: CallableRequest) {
  const claims = request.auth?.token as { orgId?: string; role?: Role; admin?: boolean } | undefined;
  if (!request.auth || !claims?.orgId || !claims.role) throw new HttpsError('unauthenticated', 'Sign in first.');
  // Someone who is also company admin assigns as the admin (to anyone), from either screen.
  return { orgId: claims.orgId, myRole: claims.admin === true ? ('admin' as const) : claims.role, myId: request.auth.uid };
}

/** A job from the request, if it's the right shape. */
function rowFrom(d: Record<string, unknown>): AssignRow | null {
  const str = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 128 ? v : null);
  const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const ints = (v: unknown, lo: number, hi: number) =>
    Array.isArray(v) && v.length <= 31 && v.every((n) => Number.isInteger(n) && n >= lo && n <= hi) ? (v as number[]) : null;
  const repeat = REPEATS.find((r) => r === d.repeat) ?? 'once';
  const row = {
    assigneeId: str(d.assigneeId),
    formId: str(d.formId),
    projectId: str(d.projectId),
    zoneId: d.zoneId === null || d.zoneId === undefined ? null : str(d.zoneId),
    from: date(d.from ?? d.date),
    to: d.to === null || d.to === undefined ? null : date(d.to),
    repeat,
    weekdays: ints(d.weekdays ?? [], 0, 6),
    monthDays: ints(d.monthDays ?? [], 1, 31),
    dueTime: d.dueTime === null || d.dueTime === undefined ? null : typeof d.dueTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.dueTime) ? d.dueTime : undefined,
  };
  if (!row.assigneeId || !row.formId || !row.projectId || row.zoneId === undefined || !row.from || !row.weekdays || !row.monthDays || row.dueTime === undefined) return null;
  return row as AssignRow;
}

/** Why this job can't be assigned, or null if it can. */
function problemWith(ctx: Ctx, row: AssignRow): string | null {
  const assignee = ctx.people.get(row.assigneeId);
  const form = ctx.forms.get(row.formId);
  const project = ctx.projects.get(row.projectId);
  const zone = row.zoneId ? ctx.zones.get(row.zoneId) : null;
  if (!assignee || !form || !project || zone === undefined) return 'That person, form or place isn’t in your company.';
  if (!ASSIGNS_TO[ctx.myRole].includes(assignee.role)) return 'You can only assign tasks to the roles below you.';
  if (form.deleted) return `The form “${form.name}” was deleted.`;
  // Lessons can go to anyone; forms only to the role they're for.
  if (!form.lesson && form.role !== assignee.role) return `“${form.name}” is a form for a different role than ${assignee.name}’s.`;
  if (!assignee.projectIds.includes(row.projectId) || (ctx.myRole !== 'admin' && !ctx.me.projectIds.includes(row.projectId))) {
    return `You and ${assignee.name} both need to be on ${project.name}.`;
  }
  if (zone) {
    if (zone.projectId !== row.projectId) return 'That zone is on a different project.';
    if (ctx.myRole === 'siteManager' && !ctx.me.zoneIds.includes(row.zoneId!)) return `You don’t cover ${zone.name}.`;
  } else if (ctx.myRole === 'siteManager' && ZONE_ROLES.includes(assignee.role)) {
    return 'Pick one of your zones, not the whole project.';
  }

  const today = localDateIn(project.timezone);
  if (row.repeat === 'once') {
    if (row.from < today || row.from > addDays(today, MAX_DAYS_AHEAD)) return 'Pick a day from today to two months ahead.';
    return null;
  }
  if (!row.to || row.to < row.from) return 'A repeating job needs an end date on or after its start.';
  if (row.to < today) return 'That job has already ended.';
  if (row.to > addDays(row.from, MAX_SCHEDULE_DAYS)) return 'A repeating job can run for up to three years.';
  if (row.repeat === 'weekly' && row.weekdays.length === 0) return 'Say which days of the week.';
  if (row.repeat === 'monthly' && row.monthDays.length === 0) return 'Say which days of the month.';
  return null;
}

function oneOffTask(ctx: Ctx, row: AssignRow): Omit<Task, 'createdAt'> & { createdAt: FieldValue } {
  const form = ctx.forms.get(row.formId)!;
  const project = ctx.projects.get(row.projectId)!;
  return {
    kind: 'assigned',
    title: form.name,
    templateId: row.formId,
    assigneeId: row.assigneeId,
    assignedById: ctx.myId,
    zoneId: row.zoneId,
    projectId: row.projectId,
    date: row.from,
    dueAt: row.dueTime ? Timestamp.fromMillis(zonedTimeToUtc(row.from, row.dueTime, project.timezone)) : null,
    opensAt: form.allowEarly ? null : Timestamp.fromMillis(zonedTimeToUtc(row.from, '00:00', project.timezone)),
    status: 'open',
    doneOn: null,
    doneAt: null,
    dependsOn: [],
    parentTaskId: null,
    scheduleId: null,
    quiz: null,
    order: 5,
    xp: form.xp,
    submissionId: null,
    createdAt: FieldValue.serverTimestamp(),
  };
}

/** Everything the checks need, read once. */
async function loadCtx(orgId: string, myId: string, myRole: Role): Promise<Ctx> {
  const db = getFirestore();
  const [meSnap, users, forms, projects, zones] = await Promise.all([
    db.doc(`${paths.users(orgId)}/${myId}`).get(),
    db.collection(paths.users(orgId)).get(),
    db.collection(paths.taskTemplates(orgId)).get(),
    db.collection(paths.projects(orgId)).get(),
    db.collection(paths.zones(orgId)).get(),
  ]);
  if (!meSnap.exists) throw new HttpsError('permission-denied', 'You’re not in this company.');
  return {
    orgId,
    myId,
    myRole,
    me: userSchema.parse(meSnap.data()),
    people: new Map(users.docs.map((d) => [d.id, userSchema.parse(d.data())])),
    forms: new Map(forms.docs.flatMap((d) => {
      const f = taskTemplateSchema.safeParse(d.data());
      return f.success ? [[d.id, f.data] as const] : [];
    })),
    projects: new Map(projects.docs.map((d) => [d.id, projectSchema.parse(d.data())])),
    zones: new Map(zones.docs.map((d) => [d.id, zoneSchema.parse(d.data())])),
  };
}

/** One task for one day. */
export const assignTask = onCall(async (request) => {
  const { orgId, myRole, myId } = caller(request);
  const row = rowFrom({ ...((request.data ?? {}) as Record<string, unknown>), repeat: 'once' });
  if (!row) throw new HttpsError('invalid-argument', 'Pick a person, a form, a place and a day.');
  const ctx = await loadCtx(orgId, myId, myRole);
  const problem = problemWith(ctx, row);
  if (problem) throw new HttpsError('failed-precondition', problem);
  const ref = await getFirestore().collection(paths.tasks(orgId)).add(oneOffTask(ctx, row));
  return { taskId: ref.id };
});

/**
 * Many jobs at once (the Excel sheet). All or nothing: if any row has a problem, nothing is
 * saved and every problem comes back with its row. One-off rows become tasks; repeating rows
 * become schedules, with their tasks made now up to the end of the month and by the hourly
 * job after that.
 */
export const assignBulk = onCall(async (request) => {
  const { orgId, myRole, myId } = caller(request);
  const input = (request.data as { rows?: unknown })?.rows;
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_ASSIGN_ROWS) {
    throw new HttpsError('invalid-argument', `Upload between 1 and ${MAX_ASSIGN_ROWS} rows.`);
  }
  const ctx = await loadCtx(orgId, myId, myRole);
  const problems: string[] = [];
  const rows: AssignRow[] = [];
  input.forEach((raw, i) => {
    const line = typeof (raw as { line?: unknown }).line === 'number' ? (raw as { line: number }).line : i + 2;
    const row = rowFrom((raw ?? {}) as Record<string, unknown>);
    const problem = row ? problemWith(ctx, row) : 'Something’s missing on this row.';
    if (problem) problems.push(`Row ${line}: ${problem}`);
    else rows.push(row!);
  });
  if (problems.length) return { problems, tasks: 0, schedules: 0 };

  const db = getFirestore();
  const writer = db.bulkWriter();
  let tasks = 0;
  const planned: Parameters<typeof createMissing>[0] = [];
  for (const row of rows) {
    if (row.repeat === 'once') {
      void writer.create(db.collection(paths.tasks(orgId)).doc(), oneOffTask(ctx, row));
      tasks++;
      continue;
    }
    const ref = db.collection(paths.schedules(orgId)).doc();
    const schedule: Omit<Schedule, 'createdAt'> = {
      formId: row.formId,
      assigneeId: row.assigneeId,
      assignedById: myId,
      projectId: row.projectId,
      zoneId: row.zoneId,
      repeat: row.repeat,
      weekdays: row.repeat === 'weekly' ? row.weekdays : [],
      monthDays: row.repeat === 'monthly' ? row.monthDays : [],
      dueTime: row.dueTime,
      from: row.from,
      to: row.to!,
    };
    void writer.create(ref, { ...schedule, createdAt: FieldValue.serverTimestamp() });
    const project = ctx.projects.get(row.projectId)!;
    const today = localDateIn(project.timezone);
    planned.push(
      ...planSchedule({ schedule: { ...schedule, id: ref.id }, form: ctx.forms.get(row.formId)!, timezone: project.timezone, from: today, to: monthEndOf(today), toTimestamp: (ms) => Timestamp.fromMillis(ms) }).map(
        (p) => ({ ...p, ref: db.doc(`${paths.tasks(orgId)}/${p.id}`) }),
      ),
    );
  }
  await writer.close();
  tasks += await createMissing(planned);
  return { problems: [], tasks, schedules: rows.filter((r) => r.repeat !== 'once').length };
});

/** Stops a repeating job: deletes it and its tasks still to do; done ones stay. Whoever assigned it, or an admin. */
export const cancelSchedule = onCall(async (request) => {
  const { orgId, myRole, myId } = caller(request);
  const scheduleId = (request.data as { scheduleId?: unknown })?.scheduleId;
  if (typeof scheduleId !== 'string' || !scheduleId) throw new HttpsError('invalid-argument', 'Which job?');
  const db = getFirestore();
  const ref = db.doc(`${paths.schedules(orgId)}/${scheduleId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'That job was already cancelled.');
  if (myRole !== 'admin' && snap.get('assignedById') !== myId) {
    throw new HttpsError('permission-denied', 'Only whoever assigned it, or an admin, can cancel it.');
  }
  const tasks = await db.collection(paths.tasks(orgId)).where('scheduleId', '==', scheduleId).get();
  const toDo = tasks.docs.filter((t) => ['open', 'locked', 'late'].includes(t.get('status') as string));
  const writer = db.bulkWriter();
  for (const t of toDo) void writer.delete(t.ref);
  void writer.delete(ref);
  await writer.close();
  return { tasksRemoved: toDo.length };
});
