import { describe, expect, it } from 'vitest';
import { assignRowsFromSheet, personLabel } from './assignSheet.js';
import { planJob } from './planner.js';

const lists = {
  people: [
    { id: 'g', name: 'Grace Foreman', email: 'grace@co.test' },
    { id: 'g2', name: 'Grace Foreman', email: 'grace2@co.test' },
    { id: 's', name: 'Sam Site', email: 'sam@co.test' },
  ],
  forms: [{ id: 'walk', name: 'Daily site walk' }],
  places: [
    { label: 'Block A · Riverside', projectId: 'r', zoneId: 'a' },
    { label: 'Riverside (whole project)', projectId: 'r', zoneId: null },
  ],
};

describe('the bulk assigning sheet', () => {
  it('reads once and repeating jobs, skipping blank rows', () => {
    const { rows, problems } = assignRowsFromSheet(
      [
        [personLabel(lists.people[0]!), 'Daily site walk', 'Block A · Riverside', '2026-11-05', '', 'Once', '', '09:00'],
        [],
        ['sam@co.test', 'daily site walk', 'Riverside (whole project)', '2026-11-02', '2027-06-30', 'Weekly', 'Mon, thursday', ''],
        ['Sam Site', 'Daily site walk', 'Riverside (whole project)', '2026-11-01', '2026-12-31', 'Monthly', '15, 1', ''],
      ],
      lists,
    );
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      { line: 2, assigneeId: 'g', formId: 'walk', projectId: 'r', zoneId: 'a', from: '2026-11-05', to: null, repeat: 'once', weekdays: [], monthDays: [], weekOfMonth: null, yearDates: [], dueTime: '09:00' },
      { line: 4, assigneeId: 's', formId: 'walk', projectId: 'r', zoneId: null, from: '2026-11-02', to: '2027-06-30', repeat: 'weekly', weekdays: [1, 4], monthDays: [], weekOfMonth: null, yearDates: [], dueTime: null },
      { line: 5, assigneeId: 's', formId: 'walk', projectId: 'r', zoneId: null, from: '2026-11-01', to: '2026-12-31', repeat: 'monthly', weekdays: [], monthDays: [1, 15], weekOfMonth: null, yearDates: [], dueTime: null },
    ]);
  });

  it('lists every problem with its row', () => {
    const { rows, problems } = assignRowsFromSheet(
      [
        ['Grace Foreman', 'Daily site walk', 'Block A · Riverside', '2026-11-05'],
        ['Nobody', 'Toolbox', 'Mars', '5/11/26', '', 'Fortnightly'],
        ['Sam Site', 'Daily site walk', 'Block A · Riverside', '2026-11-05', '2026-11-01', 'Weekly', '', '9am'],
      ],
      lists,
    );
    expect(rows).toEqual([]);
    expect(problems).toEqual([
      'Row 2: “Grace Foreman” isn’t someone you can assign to (two people have that name: add their email).',
      'Row 3: “Nobody” isn’t someone you can assign to.',
      'Row 3: there’s no form called “Toolbox”.',
      'Row 3: “Mars” isn’t a zone or project you can use.',
      'Row 3: repeat “Fortnightly” isn’t one of the choices.',
      'Row 3: start date should look like 2026-11-30.',
      'Row 4: the end date is before the start date.',
      'Row 4: say which days, e.g. Mon, Thu.',
      'Row 4: due time should be 24-hour, like 14:30.',
    ]);
  });

  it('reads "2nd Tue" and "last Fri", and a blank end date runs until stopped', () => {
    const { rows, problems } = assignRowsFromSheet(
      [
        ['Sam Site', 'Daily site walk', 'Riverside (whole project)', '2026-11-01', '', 'Monthly on a weekday', '2nd Tue', '10:00'],
        ['Sam Site', 'Daily site walk', 'Riverside (whole project)', '2026-11-01', '', 'monthlyWeekday', 'last friday', ''],
        ['Sam Site', 'Daily site walk', 'Riverside (whole project)', '2026-11-01', '', 'Monthly on a weekday', 'Tue', ''],
      ],
      lists,
    );
    expect(rows.map((r) => [r.repeat, r.weekOfMonth, r.weekdays, r.to])).toEqual([
      ['monthlyWeekday', 2, [2], null],
      ['monthlyWeekday', 5, [5], null],
    ]);
    expect(problems).toEqual(['Row 4: say which week and day, e.g. 2nd Tue or last Fri.']);
  });

  it('an empty sheet says so', () => {
    expect(assignRowsFromSheet([[], []], lists).problems).toEqual(['The Tasks sheet is empty: add one job per row.']);
  });
});

describe('planning a repeating job', () => {
  it('makes tasks only on its days, inside both its dates and the window asked for', () => {
    const planned = planJob({
      job: { id: 'x', formId: 'walk', assigneeId: 's', role: null, assignedById: 'pm', projectId: 'r', zoneId: null, repeat: 'weekly', weekdays: [1, 4], monthDays: [], weekOfMonth: null, yearDates: [], dueTime: '09:00', from: '2026-11-04', to: '2026-11-30' },
      form: { name: 'Daily site walk', xp: 30, allowEarly: true },
      projectId: 'r',
      people: [{ id: 's', role: 'siteManager', projectIds: ['r'], zoneIds: [] }],
      projectZoneIds: [],
      timezone: 'UTC',
      from: '2026-11-01',
      to: '2026-11-12',
      toTimestamp: (ms) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0, toMillis: () => ms }),
    });
    expect(planned.map((p) => p.task.date)).toEqual(['2026-11-05', '2026-11-09', '2026-11-12']);
    expect(planned[0]!.task).toMatchObject({ kind: 'assigned', assignedById: 'pm', title: 'Daily site walk', xp: 30 });
    expect(planned[0]!.task.dueAt?.toMillis()).toBe(Date.UTC(2026, 10, 5, 9));
  });
});
