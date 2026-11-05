import type { TimestampLike } from './common.js';
import { NO_ZONE } from './paths.js';
import type { Role } from './roles.js';
import { formRunsOn, type TaskTemplate } from './templates.js';
import { addDays, zonedTimeToUtc } from './time.js';
import type { Schedule, Task } from './work.js';

// Which recurring tasks a form makes for whom, on which days. The hourly job uses this for
// real companies (today to the end of the month) and the demo uses it for a whole month.

/** Recurring task ids are predictable, so re-runs are harmless and the streak check can find them. */
export const recurringTaskId = (date: string, templateId: string, dueTime: string | null, zoneId: string | null, uid: string) =>
  `${date}_${templateId}_${dueTime ? dueTime.replace(':', '') : 'day'}_${zoneId ?? NO_ZONE}_${uid}`;

/** Roles that work zone by zone; everyone else works at project level. */
export const ZONE_ROLES: readonly Role[] = ['foreman', 'siteManager'];

type Person = { id: string; role: Role; projectIds: string[]; zoneIds: string[] };
type Form = Pick<TaskTemplate, 'name' | 'role' | 'xp' | 'dueTimes' | 'allowEarly' | 'frequency' | 'weekdays' | 'monthDays' | 'yearDates' | 'onceDate'> &
  Partial<Pick<TaskTemplate, 'alsoRoles' | 'lesson'>> & {
    id: string;
  };

/** Whether a form makes tasks for this person: their role (lessons can be for several roles). */
const formIsFor = (f: Form, p: Person) => p.role === f.role || (f.alsoRoles ?? []).includes(p.role);

/** The places (zones, or the whole project) a person does a form in. */
export function placesFor(p: Person, projectZoneIds: string[]): (string | null)[] {
  if (!ZONE_ROLES.includes(p.role)) return [null];
  const mine = p.zoneIds.filter((z) => projectZoneIds.includes(z));
  return mine.length ? mine : [null];
}

export type PlannedTask = { id: string; task: Omit<Task, 'createdAt'> };

/** Every recurring task the forms make on a project between two days (inclusive). */
export function planTasks(opts: {
  forms: Form[];
  people: Person[];
  projectId: string;
  projectZoneIds: string[];
  timezone: string;
  from: string;
  to: string;
  toTimestamp: (ms: number) => TimestampLike;
}): PlannedTask[] {
  const { forms, projectId, timezone, toTimestamp } = opts;
  const onProject = opts.people.filter((p) => p.projectIds.includes(projectId));
  const planned: PlannedTask[] = [];
  forms.forEach((f, i) => {
    const slots = f.dueTimes.length ? f.dueTimes : [null];
    for (let date = opts.from; date <= opts.to; date = addDays(date, 1)) {
      if (!formRunsOn(f, date)) continue;
      for (const p of onProject.filter((p) => formIsFor(f, p))) {
        // A lesson is once per person (on their first project, not per zone); forms are per place.
        const places = f.lesson ? (p.projectIds[0] === projectId ? [null] : []) : placesFor(p, opts.projectZoneIds);
        for (const zoneId of places) {
          slots.forEach((dueTime, s) => {
            planned.push({
              id: recurringTaskId(date, f.id, dueTime, zoneId, p.id),
              task: {
                kind: 'recurring',
                title: f.name,
                templateId: f.id,
                assigneeId: p.id,
                assignedById: null,
                zoneId,
                projectId,
                date,
                dueAt: dueTime ? toTimestamp(zonedTimeToUtc(date, dueTime, timezone)) : null,
                opensAt: f.allowEarly ? null : toTimestamp(zonedTimeToUtc(date, '00:00', timezone)),
                status: 'open',
                doneOn: null,
                doneAt: null,
                dependsOn: [],
                parentTaskId: null,
                scheduleId: null,
                quiz: null,
                order: 10 + i * 12 + s,
                xp: f.xp,
                submissionId: null,
              },
            });
          });
        }
      }
    }
  });
  return planned;
}

/** A schedule's task ids, so re-runs find the same tasks. */
export const scheduleTaskId = (date: string, scheduleId: string, dueTime: string | null, zoneId: string | null, uid: string) =>
  recurringTaskId(date, `s_${scheduleId}`, dueTime, zoneId, uid);

/** The tasks a manager's repeating job makes between two days (inclusive), within its own dates. */
export function planSchedule(opts: {
  schedule: Omit<Schedule, 'createdAt'> & { id: string };
  form: Pick<TaskTemplate, 'name' | 'xp' | 'allowEarly'>;
  timezone: string;
  from: string;
  to: string;
  toTimestamp: (ms: number) => TimestampLike;
}): PlannedTask[] {
  const { schedule: s, form, timezone, toTimestamp } = opts;
  const runs = { frequency: s.repeat, weekdays: s.weekdays, monthDays: s.monthDays, yearDates: [], onceDate: null };
  const first = opts.from > s.from ? opts.from : s.from;
  const last = opts.to < s.to ? opts.to : s.to;
  const planned: PlannedTask[] = [];
  for (let date = first; date <= last; date = addDays(date, 1)) {
    if (!formRunsOn(runs, date)) continue;
    planned.push({
      id: scheduleTaskId(date, s.id, s.dueTime, s.zoneId, s.assigneeId),
      task: {
        kind: 'assigned',
        title: form.name,
        templateId: s.formId,
        assigneeId: s.assigneeId,
        assignedById: s.assignedById,
        zoneId: s.zoneId,
        projectId: s.projectId,
        date,
        dueAt: s.dueTime ? toTimestamp(zonedTimeToUtc(date, s.dueTime, timezone)) : null,
        opensAt: form.allowEarly ? null : toTimestamp(zonedTimeToUtc(date, '00:00', timezone)),
        status: 'open',
        doneOn: null,
        doneAt: null,
        dependsOn: [],
        parentTaskId: null,
        scheduleId: s.id,
        quiz: null,
        order: 5,
        xp: form.xp,
        submissionId: null,
      },
    });
  }
  return planned;
}
