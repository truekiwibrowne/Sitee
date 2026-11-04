import { LEAGUE_TIERS, type LeagueTier } from './people.js';
import { addDays, isoWeekId, isoWeekStart, weekStartOf } from './time.js';
import type { Task } from './work.js';

// Weekly leagues. Fair across roles: points = the XP you earned this week ÷ what your own
// tasks were worth at par (two stars, on time) × 100, so 100 means every task done at par
// and early, quick, three-star work goes above it. Groups of up to 30 per tier; at the end
// of the week the top few move up and the bottom few (and anyone under 20 points) move down.
// The last week of each month is the Diamond final: the top 3 in Diamond win a trophy and a
// gold lunchbox.
// Only Cloud Functions write leagues; these are pure so the app shows the same rules.

export const TIER_LABEL: Record<LeagueTier, string> = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold', diamond: 'Diamond' };

export const LEAGUE_GROUP_SIZE = 30;
/** Most people who move up (or down) from a group each week. */
export const LEAGUE_MOVES = 3;
/** Finishing the week under this many points moves you down, wherever you placed. */
export const LEAGUE_MIN_POINTS = 20;

/** Points for a week: XP earned against the par of the tasks it covered. No tasks = no points. */
export function leaguePoints(weeklyXp: number, par: number): number {
  return par > 0 ? Math.round((100 * weeklyXp) / par) : 0;
}

/** The day a task's XP counts towards: the day it was done if that was early, otherwise its own day. */
export function xpDayOf(t: Pick<Task, 'date' | 'doneOn'>): string {
  return t.doneOn && t.doneOn < t.date ? t.doneOn : t.date;
}

/**
 * Par for a week so far: the XP each of this person's tasks is worth at two stars and on time,
 * for tasks counting towards that week up to `today` (and ones already done early). Excused
 * tasks (a streak freeze) don't count.
 */
export function weekPar(tasks: Pick<Task, 'date' | 'doneOn' | 'status' | 'xp'>[], today: string): number {
  const start = weekStartOf(today);
  const end = addDays(start, 6);
  return tasks
    .filter((t) => t.status !== 'excused')
    .filter((t) => {
      const day = xpDayOf(t);
      return day >= start && day <= end && (day <= today || t.doneOn !== null);
    })
    .reduce((sum, t) => sum + t.xp, 0);
}

/** How many move up and down from a group of `size`: up to 3 each way, fewer in small groups. */
export function leagueMoves(size: number): number {
  return Math.min(LEAGUE_MOVES, Math.floor(size / 3));
}

export type Ranked = { userId: string; points: number; weeklyXp: number };

/** Best first: points, then XP, then a fixed order so ties don't shuffle. */
export function rankGroup<T extends Ranked>(members: T[]): T[] {
  return [...members].sort((a, b) => b.points - a.points || b.weeklyXp - a.weeklyXp || a.userId.localeCompare(b.userId));
}

export type LeagueMove = 'up' | 'down' | 'stay';

/**
 * End of the week for one group, already ranked. People with no tasks all week (`par` 0)
 * stay where they are and don't take anyone's spot.
 */
export function weekMoves(ranked: (Ranked & { tier: LeagueTier; par: number })[]): Map<string, LeagueMove> {
  const playing = ranked.filter((m) => m.par > 0);
  const n = leagueMoves(playing.length);
  const moves = new Map<string, LeagueMove>(ranked.map((m) => [m.userId, 'stay']));
  playing.forEach((m, i) => {
    const top = m.tier === LEAGUE_TIERS[LEAGUE_TIERS.length - 1];
    const bottom = m.tier === LEAGUE_TIERS[0];
    if (i < n && m.points >= LEAGUE_MIN_POINTS && !top) moves.set(m.userId, 'up');
    else if ((i >= playing.length - n || m.points < LEAGUE_MIN_POINTS) && !bottom) moves.set(m.userId, 'down');
  });
  return moves;
}

export function movedTier(tier: LeagueTier, move: LeagueMove): LeagueTier {
  const i = LEAGUE_TIERS.indexOf(tier) + (move === 'up' ? 1 : move === 'down' ? -1 : 0);
  return LEAGUE_TIERS[Math.max(0, Math.min(LEAGUE_TIERS.length - 1, i))]!;
}

/** Small string hash, so groups are mixed differently each week but the same on every run. */
function hash(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return h;
}

/**
 * Splits each tier into groups of up to 30, as even as possible, e.g. "silver-1", "silver-2".
 * The mix changes each week.
 */
export function formGroups(people: { userId: string; tier: LeagueTier }[], weekId: string): Map<string, string> {
  const groups = new Map<string, string>();
  for (const tier of LEAGUE_TIERS) {
    const inTier = people
      .filter((p) => p.tier === tier)
      .sort((a, b) => hash(`${weekId}${a.userId}`) - hash(`${weekId}${b.userId}`) || a.userId.localeCompare(b.userId));
    const count = Math.ceil(inTier.length / LEAGUE_GROUP_SIZE);
    inTier.forEach((p, i) => groups.set(p.userId, `${tier}-${(i % count) + 1}`));
  }
  return groups;
}

/** The group someone joining mid-week goes into. */
export const firstGroup = (tier: LeagueTier) => `${tier}-1`;

/**
 * The open-league week (between companies) at a moment. It changes at Monday 12:00 UTC, once
 * Sunday is over everywhere (the last time zones are UTC−12).
 */
export function openWeekAt(now: Date): string {
  return isoWeekId(new Date(now.getTime() - 12 * 3_600_000).toISOString().slice(0, 10));
}

/** The only name other companies see. */
export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** The earliest week across a company's projects: a week is only over once it's over everywhere. */
export function companyWeek(projectDates: string[]): string | null {
  return projectDates.map(isoWeekId).sort()[0] ?? null;
}

/** The last week of each month is the Diamond final: the week that ends on the month's last Sunday. */
export function isFinalWeek(weekId: string): boolean {
  const sunday = addDays(isoWeekStart(weekId), 6);
  return addDays(sunday, 7).slice(0, 7) !== sunday.slice(0, 7);
}

/** The month a final week is the final of, e.g. "2026-11". */
export const finalMonthOf = (weekId: string) => addDays(isoWeekStart(weekId), 6).slice(0, 7);

/**
 * Who wins the Diamond final in one group, already ranked: the top 3 (fewer in small groups,
 * but always the winner), as long as they scored at least 20 points. userId → place.
 */
export function finalWinners(ranked: (Ranked & { par: number })[]): Map<string, number> {
  const playing = ranked.filter((m) => m.par > 0);
  const places = Math.max(1, leagueMoves(playing.length));
  return new Map(
    playing
      .slice(0, places)
      .filter((m) => m.points >= LEAGUE_MIN_POINTS)
      .map((m, i) => [m.userId, i + 1]),
  );
}
