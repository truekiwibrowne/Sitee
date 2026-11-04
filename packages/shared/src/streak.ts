import { z } from 'zod';
import { isCleared } from './lunchbox.js';
import type { Task } from './work.js';

// Streaks and levels, the same for every role. A day keeps the streak when everything due
// that day on your path is done by the end of it (done early counts). Days with nothing due
// neither count nor break it. A missed day uses a streak freeze if you have one, otherwise
// the streak goes back to 0. Cloud Functions do the judging; these are the rules.

export const STREAK_DAY_RESULTS = ['kept', 'frozen', 'missed'] as const;
export const streakDayResultSchema = z.enum(STREAK_DAY_RESULTS);
export type StreakDayResult = z.infer<typeof streakDayResultSchema>;

/** Reaching one of these gives a gold lunchbox to open. */
export const STREAK_MILESTONES = [7, 30, 100] as const;

type DayTask = Pick<Task, 'date' | 'status' | 'doneOn'>;

/** Done on or before its own day (or excused). Done ones from before `doneOn` existed count. */
export const doneInTime = (t: DayTask) => isCleared(t) && (t.status === 'excused' || t.doneOn === null || t.doneOn <= t.date);

/** How a day went once it's over, or null when nothing was due. */
export function judgeStreakDay(tasks: DayTask[], date: string): 'kept' | 'missed' | null {
  const due = tasks.filter((t) => t.date === date);
  if (due.length === 0) return null;
  return due.every(doneInTime) ? 'kept' : 'missed';
}

/** The milestone a streak of `streak` days has just reached, if any. */
export function milestoneReached(streak: number): number | null {
  return (STREAK_MILESTONES as readonly number[]).includes(streak) ? streak : null;
}

/** The next milestone to aim for, or null past the last one. */
export function nextMilestone(streak: number): number | null {
  return STREAK_MILESTONES.find((m) => m > streak) ?? null;
}

/** Keeps the streak calendar to this month and last, so the user doc stays small. */
export function trimStreakDays(days: Record<string, StreakDayResult>, today: string): Record<string, StreakDayResult> {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const lastMonth = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, '0')}-01`;
  return Object.fromEntries(Object.entries(days).filter(([d]) => d >= lastMonth));
}

/** XP to go from level 1 to 2; each level after needs this much more than the one before. */
const FIRST_LEVEL_XP = 100;
const LEVEL_STEP_XP = 50;

/** The level for a total, how far into it they are, and how much the level takes. */
export function levelFor(xpTotal: number): { level: number; into: number; needed: number } {
  let level = 1;
  let floor = 0;
  let needed = FIRST_LEVEL_XP;
  while (xpTotal >= floor + needed) {
    floor += needed;
    needed += LEVEL_STEP_XP;
    level++;
  }
  return { level, into: xpTotal - floor, needed };
}
