import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  addDays,
  ASSIGNS_TO,
  localDateIn,
  MAX_ASSIGN_ROWS,
  paths,
  projectSchema,
  REPEATS,
  ROLES,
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
import { fillNow } from './jobs.js';

// The one place work is handed out (docs/PLAN.md "Assigning"). Managers hand forms to people in
// the roles below them (ASSIGNS_TO); admins to anyone, and to everyone in a role on a project
// or on every project. Once makes a task; anything repeating makes a standing job
// (orgs/{orgId}/schedules), whose tasks to the end of the month are made straight away and by
// the hourly job after that. From the Assign screen (one job) or the Excel sheet (many), both
// through assignBulk; assignTask is the older one-task call. Tasks and jobs are server-only.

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
  const nullable = <T,>(v: unknown, read: (v: unknown) => T | null) => (v === null || v === undefined ? null : (read(v) ?? undefined));
  const repeat = REPEATS.find((r) => r === d.repeat) ?? 'once';
  const yearDates = Array.isArray(d.yearDates) && d.yearDates.length <= 12 && d.yearDates.every((v) => typeof v === 'string' && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v)) ? (d.yearDates as string[]) : d.yearDates === undefined ? [] : null;
  const row = {
    assigneeId: nullable(d.assigneeId, str),
    role: nullable(d.role, (v) => ROLES.find((r) => r === v) ?? null),
    formId: str(d.formId),
    projectId: nullable(d.projectId, str),
    zoneId: nullable(d.zoneId, str),
    from: date(d.from ?? d.date),
    to: nullable(d.to, date),
    repeat,
    weekdays: ints(d.weekdays ?? [], 0, 6),
    monthDays: ints(d.monthDays ?? [], 1, 31),
    weekOfMonth: nullable(d.weekOfMonth, (v) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5 ? (v as number) : null)),
    yearDates,
    dueTime: nullable(d.dueTime, (v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null)),
  };
  if (Object.values(row).some((v) => v === undefined)) return null;
  if (!row.formId || !row.from || !row.weekdays || !row.monthDays || !row.yearDates) return null;
  // One person, or everyone in a role: exactly one of the two.
  if (!row.assigneeId === !row.role) return null;
  return row as AssignRow;
}

/** Why this job can't be assigned, or null if it can. */
function problemWith(ctx: Ctx, row: AssignRow): string | null {
  const form = ctx.forms.get(row.formId);
  const project = row.projectId ? ctx.projects.get(row.projectId) : null;
  const zone = row.zoneId ? ctx.zones.get(row.zoneId) : null;
  if (!form || project === undefined || zone === undefined) return 'That form or place isn’t in your company.';
  if (form.deleted) return `The form “${form.name}” was deleted.`;

  if (row.role) {
    // Everyone in a role: admins only, as it runs the company's routine.
    if (ctx.myRole !== 'admin') return 'Only an admin can give a job to everyone in a role.';
    if (row.role === 'admin') return 'Pick a role that does the work.';
    if (row.zoneId) return 'A job for everyone in a role goes where each of them works: leave the place as the whole project.';
  } else {
    const assignee = ctx.people.get(row.assigneeId!);
    if (!assignee) return 'That person isn’t in your company.';
    if (!project) return `Pick one project for ${assignee.name}.`;
    if (!ASSIGNS_TO[ctx.myRole].includes(assignee.role)) return 'You can only assign tasks to the roles below you.';
    if (!assignee.projectIds.includes(row.projectId!) || (ctx.myRole !== 'admin' && !ctx.me.projectIds.includes(row.projectId!))) {
      return `You and ${assignee.name} both need to be on ${project.name}.`;
    }
    if (zone) {
      if (zone.projectId !== row.projectId) return 'That zone is on a different project.';
      if (ctx.myRole === 'siteManager' && !ctx.me.zoneIds.includes(row.zoneId!)) return `You don’t cover ${zone.name}.`;
    } else if (ctx.myRole === 'siteManager' && ZONE_ROLES.includes(assignee.role)) {
      return 'Pick one of your zones, not the whole project.';
    }
  }
  if (!project && ctx.myRole !== 'admin') return 'Pick a project.';

  const today = localDateIn(project?.timezone ?? [...ctx.projects.values()][0]?.timezone ?? 'UTC');
  if (row.repeat === 'once') {
    if (row.from < today || row.from > addDays(today, MAX_DAYS_AHEAD)) return 'Pick a day from today to two months ahead.';
    return null;
  }
  if (row.to !== null) {
    if (row.to < row.from) return 'The end date is before the start.';
    if (row.to < today) return 'That job has already ended.';
    if (row.to > addDays(row.from, MAX_SCHEDULE_DAYS)) return 'A repeating job can run for up to three years (or leave the end date blank).';
  }
  if (row.repeat === 'weekly' && row.weekdays.length === 0) return 'Say which days of the week.';
  if (row.repeat === 'monthly' && row.monthDays.length === 0) return 'Say which days of the month.';
  if (row.repeat === 'monthlyWeekday' && (row.weekdays.length !== 1 || !row.weekOfMonth)) return 'Say which week and day, e.g. the 2nd Tuesday.';
  if (row.repeat === 'yearly' && (row.yearDates ?? []).length === 0) return 'Say which dates each year.';
  return null;
}

/** A one-off task for one person. */
function oneOffTask(ctx: Ctx, row: AssignRow): Omit<Task, 'createdAt'> & { createdAt: FieldValue } {
  const form = ctx.forms.get(row.formId)!;
  const project = ctx.projects.get(row.projectId!)!;
  return {
    kind: 'assigned',
    title: form.name,
    templateId: row.formId,
    assigneeId: row.assigneeId!,
    assignedById: ctx.myId,
    zoneId: row.zoneId,
    projectId: row.projectId!,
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
  if (!row || !row.assigneeId) throw new HttpsError('invalid-argument', 'Pick a person, a form, a place and a day.');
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
  const jobIds: string[] = [];
  for (const row of rows) {
    // One person, once: a task. Everything else is a job (a role once is a job for that one day).
    if (row.repeat === 'once' && row.assigneeId) {
      void writer.create(db.collection(paths.tasks(orgId)).doc(), oneOffTask(ctx, row));
      tasks++;
      continue;
    }
    const ref = db.collection(paths.schedules(orgId)).doc();
    const once = row.repeat === 'once';
    const schedule: Omit<Schedule, 'createdAt'> = {
      formId: row.formId,
      assigneeId: row.assigneeId,
      role: row.role ?? null,
      assignedById: myId,
      projectId: row.projectId,
      zoneId: row.role ? null : row.zoneId,
      repeat: row.repeat === 'once' ? 'daily' : row.repeat,
      weekdays: row.repeat === 'weekly' || row.repeat === 'monthlyWeekday' ? row.weekdays : [],
      monthDays: row.repeat === 'monthly' ? row.monthDays : [],
      weekOfMonth: row.repeat === 'monthlyWeekday' ? (row.weekOfMonth ?? null) : null,
      yearDates: row.repeat === 'yearly' ? (row.yearDates ?? []) : [],
      dueTime: row.dueTime,
      from: row.from,
      to: once ? row.from : row.to,
    };
    void writer.create(ref, { ...schedule, createdAt: FieldValue.serverTimestamp() });
    jobIds.push(ref.id);
  }
  await writer.close();
  // The rest of this month straight away (anything already due today is skipped).
  if (jobIds.length) tasks += await fillNow(orgId, { jobIds });
  return { problems: [], tasks, schedules: jobIds.length };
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
