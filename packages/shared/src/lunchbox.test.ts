import { describe, expect, it } from 'vitest';
import { COSTUMES, PRIZE_CHARACTERS } from './characters.js';
import { lunchboxHalves, lunchboxState, lunchboxTier, rollLunchbox } from './lunchbox.js';
import { STARTER_FORMS } from './formLibrary.js';
import { jobsFromForm, planJob } from './planner.js';
import { MAX_STREAK_FREEZES } from './xp.js';

/** A fake Math.random that returns these values in turn. */
const rolls = (...values: number[]) => () => values.shift() ?? 0;
const nothingOwned = { characters: [], costumes: [], streakFreezes: 0 };

describe('lunchboxes', () => {
  it('gold by the break, silver within the hour, bronze after', () => {
    const lunch = 12 * 60 + 30;
    expect(lunchboxTier(lunch, lunch)).toBe('gold');
    expect(lunchboxTier(lunch + 60, lunch)).toBe('silver');
    expect(lunchboxTier(lunch + 61, lunch)).toBe('bronze');
  });

  it('splits the day in two, the first half taking the odd task', () => {
    expect(lunchboxHalves([1, 2, 3, 4, 5])).toEqual([[1, 2, 3], [4, 5]]);
    expect(lunchboxHalves([1])).toEqual([[1], []]);
  });

  it('rolls XP in the tier’s range and maybe a prize', () => {
    // XP roll, then the prize roll: 0.05 is under gold's 12% character chance.
    expect(rollLunchbox('gold', nothingOwned, rolls(0, 0.05, 0))).toEqual({ tier: 'gold', xp: 40, bonus: { kind: 'character', id: PRIZE_CHARACTERS[0] } });
    expect(rollLunchbox('bronze', nothingOwned, rolls(0.99, 0.99))).toEqual({ tier: 'bronze', xp: 20, bonus: null });
  });

  it('a prize they already have becomes the next best thing', () => {
    const allOwned = { characters: [...PRIZE_CHARACTERS], costumes: [...COSTUMES], streakFreezes: MAX_STREAK_FREEZES };
    // Character → costume → freeze → extra XP when they have everything.
    expect(rollLunchbox('gold', allOwned, rolls(0, 0.05))).toEqual({ tier: 'gold', xp: 55, bonus: null });
    expect(rollLunchbox('gold', { ...allOwned, streakFreezes: 0 }, rolls(0, 0.05)).bonus).toEqual({ kind: 'freeze' });
  });
});

describe('lunchbox states along the path', () => {
  const task = (id: string, date: string, status: 'open' | 'reviewed' = 'open', doneOn: string | null = null) => ({
    id,
    date,
    dueAt: null,
    order: Number(id.slice(-1)),
    status,
    doneOn,
  });
  const today = '2026-11-04';

  it('ready once everything before it is done, earlier days included', () => {
    const tasks = [task('a1', '2026-11-03', 'reviewed', '2026-11-03'), task('b1', today, 'reviewed', today), task('b2', today)];
    expect(lunchboxState(tasks, today, 1, today)).toBe('ready');
    expect(lunchboxState(tasks, today, 2, today)).toBe('locked');
    expect(lunchboxState(tasks, '2026-11-05', 1, today)).toBeNull();
  });

  it('an overdue task locks later boxes; done late, it loses its own day’s', () => {
    const overdue = [task('a1', '2026-11-03'), task('b1', today, 'reviewed', today)];
    expect(lunchboxState(overdue, today, 1, today)).toBe('locked');
    expect(lunchboxState(overdue, '2026-11-03', 1, today)).toBe('missed');
    const doneLate = [task('a1', '2026-11-03', 'reviewed', today), task('b1', today, 'reviewed', today)];
    expect(lunchboxState(doneLate, '2026-11-03', 1, today)).toBe('missed');
    expect(lunchboxState(doneLate, today, 1, today)).toBe('ready');
  });

  it('later days wait for their day, even when done early', () => {
    expect(lunchboxState([task('c1', '2026-11-06', 'reviewed', today)], '2026-11-06', 1, today)).toBe('upcoming');
  });
});

describe('planning a month', () => {
  it('makes each starter form’s jobs’ tasks for the right people and days, locked till their day if the form says', () => {
    const forms = [{ ...STARTER_FORMS['site-walk']!, id: 'site-walk' }, { ...STARTER_FORMS['weekly-progress-report']!, id: 'weekly-progress-report' }];
    const people = [
      { id: 'sm', role: 'siteManager' as const, projectIds: ['p'], zoneIds: ['a', 'b'] },
      { id: 'pm', role: 'projectManager' as const, projectIds: ['p'], zoneIds: [] },
    ];
    const planned = forms.flatMap((form) =>
      jobsFromForm(form, form.id, '2026-11-02').flatMap((job) =>
        planJob({
          job,
          form,
          projectId: 'p',
          people,
          projectZoneIds: ['a', 'b'],
          timezone: 'UTC',
          from: '2026-11-02',
          to: '2026-11-08',
          toTimestamp: (ms) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0, toMillis: () => ms }),
        }),
      ),
    );
    // Site walk: Mon–Sat in both zones. Progress report: Friday.
    expect(planned.filter((p) => p.task.assigneeId === 'sm')).toHaveLength(12);
    expect(planned.filter((p) => p.task.assigneeId === 'pm').map((p) => p.task.date)).toEqual(['2026-11-06']);
    const walk = planned.find((p) => p.task.assigneeId === 'sm')!.task;
    expect(walk.opensAt?.toMillis()).toBe(Date.UTC(2026, 10, 2));
    expect(planned.find((p) => p.task.assigneeId === 'pm')!.task.opensAt).toBeNull();
  });
});
