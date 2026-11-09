import { logger } from 'firebase-functions';
import { FieldValue, getFirestore, Timestamp, type DocumentReference } from 'firebase-admin/firestore';
import {
  jobsFromForm,
  localDateIn,
  monthEndOf,
  paths,
  planJob,
  projectSchema,
  scheduleSchema,
  taskTemplateSchema,
  userSchema,
  zoneSchema,
  type Job,
  type PlannedTask,
  type Project,
  type TaskTemplate,
  type UserDoc,
} from '@site-streak/shared';

// Standing jobs (orgs/{orgId}/schedules): the one place work is handed out, on the Assign
// screen. A job is one person or everyone in a role, one form, one project or all of them, and
// how often. Forms used to carry their own role and schedule; those moved here (9 Nov 2026).

export type Planned = PlannedTask & { ref: DocumentReference };

/** Creates the tasks that don't exist yet (once each), so made-ahead ones already done aren't reset. */
export async function createMissing(planned: Planned[]) {
  const db = getFirestore();
  // Two jobs can ask the same person for the same form at the same time: one task.
  const tasks = [...new Map(planned.map((t) => [t.id, t])).values()];
  let created = 0;
  for (let i = 0; i < tasks.length; i += 400) {
    const chunk = tasks.slice(i, i + 400);
    const snaps = await db.getAll(...chunk.map((t) => t.ref));
    const batch = db.batch();
    chunk.forEach((t, j) => {
      if (!snaps[j]!.exists) {
        batch.create(t.ref, { ...t.task, createdAt: FieldValue.serverTimestamp() });
        created++;
      }
    });
    await batch.commit();
  }
  return created;
}

export type Planning = {
  projects: (Project & { id: string; zoneIds: string[] })[];
  people: (UserDoc & { id: string })[];
  forms: Map<string, TaskTemplate>;
  jobs: Job[];
  /** Forms that still carry their own schedule, to move to jobs (moveFormSchedules). */
  unmoved: { id: string; form: TaskTemplate }[];
};

/** Everything planning a company's jobs needs, read once. Forms switched off or deleted make nothing. */
export async function loadPlanning(orgId: string): Promise<Planning> {
  const db = getFirestore();
  const [projectsSnap, zonesSnap, formsSnap, usersSnap, jobsSnap] = await Promise.all([
    db.collection(paths.projects(orgId)).get(),
    db.collection(paths.zones(orgId)).get(),
    db.collection(paths.taskTemplates(orgId)).get(),
    db.collection(paths.users(orgId)).get(),
    db.collection(paths.schedules(orgId)).get(),
  ]);
  const zones = zonesSnap.docs.map((d) => ({ ...zoneSchema.parse(d.data()), id: d.id }));
  const forms = new Map<string, TaskTemplate>();
  const unmoved: Planning['unmoved'] = [];
  for (const d of formsSnap.docs) {
    const parsed = taskTemplateSchema.safeParse(d.data());
    if (!parsed.success) logger.warn('Skipping malformed form', { orgId, formId: d.id });
    else {
      if (parsed.data.active && !parsed.data.deleted) forms.set(d.id, parsed.data);
      if (!parsed.data.deleted && d.get('jobsMade') !== true) unmoved.push({ id: d.id, form: parsed.data });
    }
  }
  return {
    projects: projectsSnap.docs.map((d) => ({ ...projectSchema.parse(d.data()), id: d.id, zoneIds: zones.filter((z) => z.projectId === d.id).map((z) => z.id) })),
    people: usersSnap.docs.map((d) => ({ ...userSchema.parse(d.data()), id: d.id })),
    forms,
    jobs: jobsSnap.docs.flatMap((d) => {
      const parsed = scheduleSchema.safeParse(d.data());
      if (!parsed.success) logger.warn('Skipping malformed job', { orgId, jobId: d.id });
      return parsed.success ? [{ ...parsed.data, id: d.id }] : [];
    }),
    unmoved,
  };
}

/** The tasks some jobs make on one project between two days. */
export function planProject(orgId: string, p: Planning, project: Planning['projects'][number], jobs: Job[], from: string, to: string, notBefore?: number): Planned[] {
  const db = getFirestore();
  return jobs.flatMap((job) => {
    const form = p.forms.get(job.formId);
    if (!form) return [];
    return planJob({
      job,
      form,
      projectId: project.id,
      people: p.people,
      projectZoneIds: project.zoneIds,
      timezone: project.timezone,
      from,
      to,
      toTimestamp: (ms) => Timestamp.fromMillis(ms),
      notBefore,
    }).map((t) => ({ ...t, ref: db.doc(`${paths.tasks(orgId)}/${t.id}`) }));
  });
}

/**
 * Makes the rest of the month's tasks now, for some jobs or for one person, from today on every
 * project (anything already due today is skipped). Used when a job is saved and when someone
 * joins or moves projects, so changes show the same day rather than after midnight.
 */
export async function fillNow(orgId: string, which: { jobIds?: string[]; userId?: string }, now: Date = new Date()) {
  const p = await loadPlanning(orgId);
  const jobs = which.jobIds ? p.jobs.filter((j) => which.jobIds!.includes(j.id)) : p.jobs;
  let planned: Planned[] = [];
  for (const project of p.projects) {
    const today = localDateIn(project.timezone, now);
    planned.push(...planProject(orgId, p, project, jobs, today, monthEndOf(today), now.getTime()));
  }
  if (which.userId) planned = planned.filter((t) => t.task.assigneeId === which.userId);
  return createMissing(planned);
}

/**
 * Forms that still carry their own schedule (from before 9 Nov 2026, and a new company's
 * starter forms) become standing jobs: everyone in the form's role, on its projects, at each due
 * time. The tasks those schedules already made use the same ids, so they're kept and linked to
 * their job (so stopping the job removes them). Each form is moved once (`jobsMade`).
 */
export async function moveFormSchedules(orgId: string, planning: Planning, now: Date = new Date()): Promise<Planning> {
  if (planning.unmoved.length === 0) return planning;
  const db = getFirestore();
  // A company's projects can be in different time zones; the earliest "today" is safe.
  const today = planning.projects.map((p) => localDateIn(p.timezone, now)).sort()[0] ?? localDateIn('UTC', now);
  let made = 0;
  const batch = db.batch();
  for (const { id: formId, form } of planning.unmoved) {
    const jobs = jobsFromForm(form, formId, today);
    for (const { id, ...job } of jobs) batch.set(db.doc(`${paths.schedules(orgId)}/${id}`), { ...job, createdAt: FieldValue.serverTimestamp() });
    batch.update(db.doc(`${paths.taskTemplates(orgId)}/${formId}`), { jobsMade: true });
    made += jobs.length;
  }
  await batch.commit();
  const p = await loadPlanning(orgId);
  if (made === 0) return p;

  // Link the tasks those schedules already made (today on) to their new jobs.
  const moved = p.jobs.filter((j) => j.id.startsWith('f_'));
  for (const project of p.projects) {
    const today = localDateIn(project.timezone, now);
    const planned = planProject(orgId, p, project, moved, today, monthEndOf(today));
    for (let i = 0; i < planned.length; i += 300) {
      const chunk = planned.slice(i, i + 300);
      const snaps = await db.getAll(...chunk.map((t) => t.ref));
      const batch = db.batch();
      let writes = 0;
      chunk.forEach((t, j) => {
        const snap = snaps[j]!;
        if (snap.exists && !snap.get('scheduleId')) {
          batch.update(t.ref, { scheduleId: t.task.scheduleId });
          writes++;
        }
      });
      if (writes) await batch.commit();
    }
  }
  logger.info('Moved form schedules to jobs', { orgId, forms: planning.unmoved.length, jobs: made });
  return p;
}
