import { describe, expect, it } from 'vitest';
import { companyWeek, finalMonthOf, finalWinners, firstNameOf, formGroups, isFinalWeek, openWeekAt, leagueMoves, leaguePoints, movedTier, rankGroup, weekMoves, weekPar } from './league.js';
import { isoWeekStart } from './time.js';
import type { LeagueTier } from './people.js';

describe('league points', () => {
  it('XP against par: 100 is every task at two stars, on time', () => {
    expect(leaguePoints(150, 150)).toBe(100);
    expect(leaguePoints(206, 100)).toBe(206);
    expect(leaguePoints(50, 0)).toBe(0);
  });

  it('par counts this week’s tasks up to today, early ones done already, but not excused ones', () => {
    const t = (date: string, xp: number, status = 'open', doneOn: string | null = null) => ({ date, xp, status: status as 'open', doneOn });
    // Wednesday 4 Nov 2026; the week is Mon 2 – Sun 8.
    const tasks = [
      t('2026-11-02', 50, 'reviewed', '2026-11-02'),
      t('2026-11-04', 30),
      t('2026-11-05', 40), // Tomorrow: not yet.
      t('2026-11-06', 25, 'submitted', '2026-11-03'), // Done early: counts.
      t('2026-11-30', 100, 'reviewed', '2026-11-03'), // Monthly, done early this week: counts here.
      t('2026-11-03', 60, 'excused'),
      t('2026-11-01', 70), // Last week.
    ];
    expect(weekPar(tasks, '2026-11-04')).toBe(50 + 30 + 25 + 100);
  });
});

describe('end of the week', () => {
  const group = (tier: LeagueTier, points: number[]) =>
    rankGroup(points.map((p, i) => ({ userId: `u${i}`, tier, points: p, weeklyXp: p, par: 100 })));

  it('up to 3 move each way, fewer in small groups', () => {
    expect([2, 3, 8, 9, 30].map(leagueMoves)).toEqual([0, 1, 2, 3, 3]);
  });

  it('the top move up, the bottom (and anyone under 20) move down', () => {
    const moves = weekMoves(group('silver', [120, 110, 100, 90, 80, 70, 60, 50, 15]));
    expect([...moves.values()]).toEqual(['up', 'up', 'up', 'stay', 'stay', 'stay', 'down', 'down', 'down']);
    expect(weekMoves(group('silver', [90, 19, 18])).get('u1')).toBe('down');
  });

  it('nobody moves past the top or bottom tier, and under 20 never moves up', () => {
    expect([...weekMoves(group('diamond', [120, 100, 80])).values()]).toEqual(['stay', 'stay', 'down']);
    expect([...weekMoves(group('bronze', [120, 100, 10])).values()]).toEqual(['up', 'stay', 'stay']);
    expect(weekMoves(group('silver', [10, 5, 0])).get('u0')).toBe('down');
  });

  it('people with no tasks all week stay put and don’t take a spot', () => {
    const ranked = rankGroup([
      { userId: 'a', tier: 'silver' as const, points: 90, weeklyXp: 90, par: 100 },
      { userId: 'b', tier: 'silver' as const, points: 50, weeklyXp: 50, par: 100 },
      { userId: 'c', tier: 'silver' as const, points: 40, weeklyXp: 40, par: 100 },
      { userId: 'off', tier: 'silver' as const, points: 0, weeklyXp: 0, par: 0 },
    ]);
    expect(Object.fromEntries(weekMoves(ranked))).toEqual({ a: 'up', b: 'stay', c: 'down', off: 'stay' });
    expect(movedTier('gold', 'up')).toBe('diamond');
    expect(movedTier('bronze', 'down')).toBe('bronze');
  });
});

describe('groups', () => {
  it('up to 30 per group, split evenly, by tier', () => {
    const people = Array.from({ length: 40 }, (_, i) => ({ userId: `u${i}`, tier: (i < 35 ? 'silver' : 'gold') as LeagueTier }));
    const groups = formGroups(people, '2026-W45');
    const sizes = (g: string) => [...groups.values()].filter((v) => v === g).length;
    expect([sizes('silver-1'), sizes('silver-2'), sizes('gold-1')]).toEqual([18, 17, 5]);
  });

  it('a week is over once it’s over on every project', () => {
    expect(companyWeek(['2026-11-09', '2026-11-08'])).toBe('2026-W45');
    expect(companyWeek([])).toBeNull();
  });
});

describe('the Diamond final', () => {
  it('is the week ending on the last Sunday of the month', () => {
    expect(isoWeekStart('2026-W45')).toBe('2026-11-02');
    expect(isoWeekStart('2026-W01')).toBe('2025-12-29');
    // November 2026 ends on Monday the 30th: the final is 23–29 Nov.
    expect(['2026-W47', '2026-W48', '2026-W49'].map(isFinalWeek)).toEqual([false, true, false]);
    expect(finalMonthOf('2026-W48')).toBe('2026-11');
    // December's is 21–27 Dec; 28 Dec – 3 Jan isn't January's.
    expect(['2026-W52', '2026-W53'].map(isFinalWeek)).toEqual([true, false]);
  });

  it('the top 3 win, fewer in small groups but always the winner, and only with 20 points or more', () => {
    const group = (points: number[]) => rankGroup(points.map((p, i) => ({ userId: `u${i}`, points: p, weeklyXp: p, par: 100 })));
    expect(Object.fromEntries(finalWinners(group([140, 120, 110, 90, 80, 70, 60, 50, 40])))).toEqual({ u0: 1, u1: 2, u2: 3 });
    expect(Object.fromEntries(finalWinners(group([90, 80])))).toEqual({ u0: 1 });
    expect(Object.fromEntries(finalWinners(group([90, 80, 15, 10, 5, 0])))).toEqual({ u0: 1, u1: 2 });
    expect(finalWinners(group([10])).size).toBe(0);
  });
});

describe('open leagues', () => {
  it('the week turns at Monday noon UTC, once Sunday is over everywhere', () => {
    expect(openWeekAt(new Date('2026-11-09T11:59:00Z'))).toBe('2026-W45');
    expect(openWeekAt(new Date('2026-11-09T12:00:00Z'))).toBe('2026-W46');
  });

  it('other companies only see a first name', () => {
    expect(['Grace Foreman', '  Moses  Okello ', 'Cher'].map(firstNameOf)).toEqual(['Grace', 'Moses', 'Cher']);
  });
});
