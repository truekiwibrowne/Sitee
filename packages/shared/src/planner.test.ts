import { describe, expect, it } from 'vitest';
import { jobRunsOn, jobsFromForm, planJob, type Job } from './planner.js';
import { STARTER_FORMS } from './formLibrary.js';

const toTimestamp = (ms: number) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0, toMillis: () => ms });
const job = (over: Partial<Job>): Job => ({
  id: 'j',
  formId: 'walk',
  assigneeId: null,
  role: 'siteManager',
  assignedById: null,
  projectId: null,
  zoneId: null,
  repeat: 'daily',
  weekdays: [],
  monthDays: [],
  weekOfMonth: null,
  yearDates: [],
  dueTime: null,
  from: '2026-01-01',
  to: null,
  ...over,
});
const people = [
  { id: 'grace', role: 'foreman' as const, projectIds: ['riverside', 'harbour'], zoneIds: ['a', 'b'] },
  { id: 'sam', role: 'siteManager' as const, projectIds: ['riverside'], zoneIds: ['a'] },
  { id: 'pat', role: 'projectManager' as const, projectIds: ['riverside'], zoneIds: [] },
];
const form = { name: 'Site walk', xp: 30, allowEarly: true };
const days = (j: Job, from: string, to: string) => {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const date = d.toISOString().slice(0, 10);
    if (jobRunsOn(j, date)) out.push(date);
  }
  return out;
};

describe('which days a job runs on', () => {
  it('the nth weekday of the month, and the last one', () => {
    // November 2026: Tuesdays 3, 10, 17, 24; Fridays 6, 13, 20, 27.
    expect(days(job({ repeat: 'monthlyWeekday', weekdays: [2], weekOfMonth: 2 }), '2026-11-01', '2026-12-31')).toEqual(['2026-11-10', '2026-12-08']);
    expect(days(job({ repeat: 'monthlyWeekday', weekdays: [5], weekOfMonth: 5 }), '2026-11-01', '2026-12-31')).toEqual(['2026-11-27', '2026-12-25']);
  });

  it('dates in the month (31 = the last day), years, and its own start and end', () => {
    expect(days(job({ repeat: 'monthly', monthDays: [5, 31] }), '2026-11-01', '2026-11-30')).toEqual(['2026-11-05', '2026-11-30']);
    expect(days(job({ repeat: 'yearly', yearDates: ['11-15'] }), '2026-11-01', '2027-11-30')).toEqual(['2026-11-15', '2027-11-15']);
    expect(days(job({ repeat: 'workday', from: '2026-11-06', to: '2026-11-09' }), '2026-11-01', '2026-11-30')).toEqual(['2026-11-06', '2026-11-07', '2026-11-09']);
  });
});

describe('planning a job', () => {
  const plan = (j: Job, projectId: string, zones: string[], extra: { form?: object; notBefore?: number; from?: string; to?: string } = {}) =>
    planJob({ job: j, form: { ...form, ...extra.form }, projectId, people, projectZoneIds: zones, timezone: 'UTC', from: extra.from ?? '2026-11-10', to: extra.to ?? '2026-11-10', toTimestamp, notBefore: extra.notBefore });

  it('a role job: everyone with the role on the project, zone roles once per zone they cover', () => {
    expect(plan(job({ role: 'foreman' }), 'riverside', ['a', 'b']).map((t) => [t.task.assigneeId, t.task.zoneId, t.task.kind])).toEqual([
      ['grace', 'a', 'recurring'],
      ['grace', 'b', 'recurring'],
    ]);
    expect(plan(job({ role: 'projectManager' }), 'riverside', ['a', 'b']).map((t) => [t.task.assigneeId, t.task.zoneId])).toEqual([['pat', null]]);
  });

  it('only on its own project, unless it is for every project', () => {
    expect(plan(job({ role: 'foreman', projectId: 'riverside' }), 'harbour', ['h1'])).toEqual([]);
    expect(plan(job({ role: 'foreman' }), 'harbour', ['h1']).map((t) => t.task.zoneId)).toEqual([null]);
  });

  it('a person job: just them, in its place, and only while they are on the project', () => {
    const mine = job({ role: null, assigneeId: 'sam', assignedById: 'pat', zoneId: 'a', projectId: 'riverside' });
    expect(plan(mine, 'riverside', ['a']).map((t) => [t.id, t.task.kind, t.task.assignedById, t.task.scheduleId])).toEqual([
      ['2026-11-10_s_j_day_a_sam', 'assigned', 'pat', 'j'],
    ]);
    expect(plan({ ...mine, assigneeId: 'nobody' }, 'riverside', ['a'])).toEqual([]);
  });

  it('a lesson for a role: once per person, on their first project', () => {
    const lesson = { lesson: { videoUrl: 'x', questions: [], passMark: 1, xpPerCorrect: 10, failMovesTo: 'nextDay' } };
    expect(plan(job({ role: 'foreman' }), 'riverside', ['a', 'b'], { form: lesson }).map((t) => [t.task.assigneeId, t.task.zoneId])).toEqual([['grace', null]]);
    expect(plan(job({ role: 'foreman' }), 'harbour', ['h1'], { form: lesson })).toEqual([]);
  });

  it('saved during the day: skips what is already due', () => {
    const twice = [job({ role: 'projectManager', dueTime: '09:00', id: 'am' }), job({ role: 'projectManager', dueTime: '16:00', id: 'pm' })];
    const noon = Date.UTC(2026, 10, 10, 12);
    expect(twice.flatMap((j) => plan(j, 'riverside', [], { notBefore: noon })).map((t) => t.task.dueAt?.toMillis())).toEqual([Date.UTC(2026, 10, 10, 16)]);
  });
});

describe('moving a form’s own schedule to jobs', () => {
  it('one role job per role, project and due time, with fixed ids', () => {
    const report = STARTER_FORMS['daily-site-report']!;
    const jobs = jobsFromForm({ ...report, dueTimes: ['12:00', '18:00'], projectIds: ['riverside'] }, 'daily-site-report', '2026-11-09');
    expect(jobs.map((j) => [j.id, j.role, j.projectId, j.repeat, j.dueTime, j.from, j.to])).toEqual([
      ['f_daily-site-report_foreman_riverside_1200', 'foreman', 'riverside', 'workday', '12:00', '2026-11-09', null],
      ['f_daily-site-report_foreman_riverside_1800', 'foreman', 'riverside', 'workday', '18:00', '2026-11-09', null],
    ]);
  });

  it('as needed makes none; once is that day only; a lesson covers its other roles', () => {
    expect(jobsFromForm({ ...STARTER_FORMS['rebar-hold-point']! }, 'rebar', '2026-11-09')).toEqual([]);
    const once = { ...STARTER_FORMS['daily-site-report']!, frequency: 'once' as const, onceDate: '2026-11-12', dueTimes: [], role: 'foreman' as const, alsoRoles: ['siteManager' as const] };
    expect(jobsFromForm(once, 'height', '2026-11-09').map((j) => [j.role, j.repeat, j.from, j.to])).toEqual([
      ['foreman', 'daily', '2026-11-12', '2026-11-12'],
      ['siteManager', 'daily', '2026-11-12', '2026-11-12'],
    ]);
    expect(jobsFromForm({ ...once, onceDate: '2026-11-01' }, 'height', '2026-11-09')).toEqual([]);
  });
});
