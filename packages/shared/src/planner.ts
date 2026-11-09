import type { TimestampLike } from './common.js';
import { NO_ZONE } from './paths.js';
import type { Role } from './roles.js';
import type { TaskTemplate } from './templates.js';
import { addDays, weekdayOf, zonedTimeToUtc } from './time.js';
import type { Schedule, Task } from './work.js';

// Which tasks a job (orgs/{orgId}/schedules) makes for whom, on which days. The hourly job uses
// this for real companies (today to the end of the month), saving a job uses it for the rest of
// the month straight away, and the demo uses it for a whole month.

/** Recurring task ids are predictable, so re-runs are harmless and the streak check can find them. */
export const recurringTaskId = (date: string, templateId: string, dueTime: string | null, zoneId: string | null, uid: string) =>
  `${date}_${templateId}_${dueTime ? dueTime.replace(':', '') : 'day'}_${zoneId ?? NO_ZONE}_${uid}`;

/** Roles that work zone by zone; everyone else works at project level. */
export const ZONE_ROLES: readonly Role[] = ['foreman', 'siteManager'];

type Person = { id: string; role: Role; projectIds: string[]; zoneIds: string[] };
type Form = Pick<TaskTemplate, 'name' | 'xp' | 'allowEarly'> & Partial<Pick<TaskTemplate, 'lesson'>>;
export type Job = Omit<Schedule, 'createdAt'> & { id: string };

/** The places (zones, or the whole project) a person does a form in. */
export function placesFor(p: Person, projectZoneIds: string[]): (string | null)[] {
  if (!ZONE_ROLES.includes(p.role)) return [null];
  const mine = p.zoneIds.filter((z) => projectZoneIds.includes(z));
  return mine.length ? mine : [null];
}

export type PlannedTask = { id: string; task: Omit<Task, 'createdAt'> };

function daysInMonth(date: string): number {
  const [y = 0, m = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Whether a job makes tasks on a project-local day ("YYYY-MM-DD"), within its own dates. */
export function jobRunsOn(job: Pick<Job, 'repeat' | 'weekdays' | 'monthDays' | 'weekOfMonth' | 'yearDates' | 'from' | 'to'>, date: string): boolean {
  if (date < job.from || (job.to !== null && date > job.to)) return false;
  const day = Number(date.slice(8, 10));
  switch (job.repeat) {
    case 'daily':
      return true;
    case 'workday':
      return weekdayOf(date) !== 0;
    case 'weekly':
      return job.weekdays.includes(weekdayOf(date));
    case 'monthly':
      return job.monthDays.some((d) => Math.min(d, daysInMonth(date)) === day);
    case 'monthlyWeekday': {
      if (!job.weekdays.includes(weekdayOf(date)) || !job.weekOfMonth) return false;
      // Week 5 means the last one in the month, whether that's the 4th or the 5th.
      return job.weekOfMonth === 5 ? day + 7 > daysInMonth(date) : Math.ceil(day / 7) === job.weekOfMonth;
    }
    case 'yearly':
      return job.yearDates.includes(date.slice(5));
  }
}

/** A person job's task ids, so re-runs find the same tasks. */
export const scheduleTaskId = (date: string, scheduleId: string, dueTime: string | null, zoneId: string | null, uid: string) =>
  recurringTaskId(date, `s_${scheduleId}`, dueTime, zoneId, uid);

/**
 * The tasks a job makes on one project between two days (inclusive). A person job makes that
 * person's; a role job makes one for everyone with the role on the project (zone roles once per
 * zone they cover; lessons once per person, on their first project). Role jobs use the same task
 * ids that forms' own schedules used, so moving those over makes no duplicates, and two jobs
 * asking the same person for the same form at the same time make one task. `notBefore` (epoch
 * ms) skips anything already due, for jobs saved during the day.
 */
export function planJob(opts: {
  job: Job;
  form: Form;
  projectId: string;
  /** Everyone in the company (role jobs pick theirs; person jobs check the person's still here). */
  people: Person[];
  projectZoneIds: string[];
  timezone: string;
  from: string;
  to: string;
  toTimestamp: (ms: number) => TimestampLike;
  notBefore?: number;
}): PlannedTask[] {
  const { job, form, projectId, timezone, toTimestamp } = opts;
  if (job.projectId !== null && job.projectId !== projectId) return [];
  const onProject = opts.people.filter((p) => p.projectIds.includes(projectId));
  const doers: { person: Person; zoneId: string | null }[] = job.role
    ? onProject
        .filter((p) => p.role === job.role)
        .flatMap((p) => (form.lesson ? (p.projectIds[0] === projectId ? [null] : []) : placesFor(p, opts.projectZoneIds)).map((zoneId) => ({ person: p, zoneId })))
    : onProject.filter((p) => p.id === job.assigneeId).map((p) => ({ person: p, zoneId: job.zoneId }));
  const planned: PlannedTask[] = [];
  for (let date = opts.from; date <= opts.to; date = addDays(date, 1)) {
    if (!jobRunsOn(job, date)) continue;
    const dueMs = job.dueTime ? zonedTimeToUtc(date, job.dueTime, timezone) : null;
    if (opts.notBefore !== undefined && dueMs !== null && dueMs < opts.notBefore) continue;
    for (const { person, zoneId } of doers) {
      planned.push({
        id: job.role ? recurringTaskId(date, job.formId, job.dueTime, zoneId, person.id) : scheduleTaskId(date, job.id, job.dueTime, zoneId, person.id),
        task: {
          kind: job.role ? 'recurring' : 'assigned',
          title: form.name,
          templateId: job.formId,
          assigneeId: person.id,
          // A role job is the company's routine: reviewed by the role above, like forms' own
          // schedules were. A person job is reviewed by whoever set it (if they rank above).
          assignedById: job.role ? null : job.assignedById,
          zoneId,
          projectId,
          date,
          dueAt: dueMs !== null ? toTimestamp(dueMs) : null,
          opensAt: form.allowEarly ? null : toTimestamp(zonedTimeToUtc(date, '00:00', timezone)),
          status: 'open',
          doneOn: null,
          doneAt: null,
          dependsOn: [],
          parentTaskId: null,
          scheduleId: job.id,
          quiz: null,
          order: job.role ? 10 : 5,
          xp: form.xp,
          submissionId: null,
        },
      });
    }
  }
  return planned;
}

/**
 * The standing jobs a form's own schedule stood for, before scheduling moved to Assign (9 Nov
 * 2026): everyone in its role (and a lesson's other roles), on its projects (none = all), at
 * each due time. Used to move existing forms over, and for the starter forms of a new company
 * and the demo. Ids are fixed, so moving twice changes nothing.
 */
export function jobsFromForm(
  form: Pick<TaskTemplate, 'role' | 'frequency' | 'weekdays' | 'monthDays' | 'yearDates' | 'onceDate' | 'dueTimes' | 'projectIds'> & Partial<Pick<TaskTemplate, 'alsoRoles'>>,
  formId: string,
  today: string,
): Job[] {
  if (form.frequency === 'onDemand') return [];
  if (form.frequency === 'once' && (!form.onceDate || form.onceDate < today)) return [];
  const roles = [form.role, ...(form.alsoRoles ?? [])].filter((r) => r !== 'admin');
  const projects = form.projectIds.length ? form.projectIds : [null];
  const times = form.dueTimes.length ? form.dueTimes : [null];
  return roles.flatMap((role) =>
    projects.flatMap((projectId) =>
      times.map((dueTime) => ({
        id: `f_${formId}_${role}_${projectId ?? 'all'}_${dueTime ? dueTime.replace(':', '') : 'day'}`,
        formId,
        assigneeId: null,
        role,
        assignedById: null,
        projectId,
        zoneId: null,
        // onDemand made nothing (above); once is a daily job that starts and ends that day.
        repeat: (form.frequency === 'once' ? 'daily' : form.frequency) as Job['repeat'],
        weekdays: form.frequency === 'weekly' ? form.weekdays : [],
        monthDays: form.frequency === 'monthly' ? form.monthDays : [],
        weekOfMonth: null,
        yearDates: form.frequency === 'yearly' ? form.yearDates : [],
        dueTime,
        from: form.frequency === 'once' ? form.onceDate! : today,
        to: form.frequency === 'once' ? form.onceDate : null,
      })),
    ),
  );
}
