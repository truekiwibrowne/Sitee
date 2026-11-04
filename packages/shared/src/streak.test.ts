import { describe, expect, it } from 'vitest';
import { judgeStreakDay, levelFor, milestoneReached, nextMilestone, trimStreakDays } from './streak.js';
import type { Task } from './work.js';

const t = (date: string, status: Task['status'], doneOn: string | null = null) => ({ date, status, doneOn });

describe('streak days', () => {
  it('kept when everything due that day was done by the end of it, early included', () => {
    expect(judgeStreakDay([t('2026-11-03', 'reviewed', '2026-11-03'), t('2026-11-03', 'submitted', '2026-11-01')], '2026-11-03')).toBe('kept');
  });

  it('missed when something is still to do, or was only done the day after', () => {
    expect(judgeStreakDay([t('2026-11-03', 'reviewed', '2026-11-03'), t('2026-11-03', 'open')], '2026-11-03')).toBe('missed');
    expect(judgeStreakDay([t('2026-11-03', 'reviewed', '2026-11-04')], '2026-11-03')).toBe('missed');
    expect(judgeStreakDay([t('2026-11-03', 'locked')], '2026-11-03')).toBe('missed');
  });

  it('excused tasks count as done; a day with nothing due is neither', () => {
    expect(judgeStreakDay([t('2026-11-03', 'excused')], '2026-11-03')).toBe('kept');
    expect(judgeStreakDay([t('2026-11-04', 'open')], '2026-11-03')).toBeNull();
  });

  it('milestones at 7, 30 and 100 days', () => {
    expect([6, 7, 8, 30, 100].map(milestoneReached)).toEqual([null, 7, null, 30, 100]);
    expect([0, 7, 99, 100].map(nextMilestone)).toEqual([7, 30, 100, null]);
  });

  it('keeps the calendar to this month and last', () => {
    const days = { '2026-09-30': 'kept', '2026-10-01': 'missed', '2026-11-02': 'frozen' } as const;
    expect(trimStreakDays(days, '2026-11-03')).toEqual({ '2026-10-01': 'missed', '2026-11-02': 'frozen' });
    expect(Object.keys(trimStreakDays({ '2025-11-30': 'kept', '2025-12-01': 'kept' }, '2026-01-05'))).toEqual(['2025-12-01']);
  });
});

describe('levels', () => {
  it('100 XP to level 2, then 50 more for each level after', () => {
    expect(levelFor(0)).toEqual({ level: 1, into: 0, needed: 100 });
    expect(levelFor(99).level).toBe(1);
    expect(levelFor(100)).toEqual({ level: 2, into: 0, needed: 150 });
    expect(levelFor(250)).toEqual({ level: 3, into: 0, needed: 200 });
    expect(levelFor(1240)).toEqual({ level: 6, into: 240, needed: 350 });
  });
});
