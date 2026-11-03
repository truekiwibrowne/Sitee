import { z } from 'zod';
import { COSTUMES, PRIZE_CHARACTERS, type CostumeId, type PrizeCharacterId } from './characters.js';
import type { Task } from './work.js';
import { MAX_STREAK_FREEZES } from './xp.js';

// Two lunchboxes a day. Each day's tasks are split into two halves along the path, each
// ending in a lunchbox that opens once every task before it is done (earlier days too).
// A task done after its day loses the lunchboxes after it that day. The box is gold, silver
// or bronze by how soon after the break its half was finished; opening it rolls a reward.

export const LUNCHBOX_TIERS = ['gold', 'silver', 'bronze'] as const;
export type LunchboxTier = (typeof LUNCHBOX_TIERS)[number];

/** The break each lunchbox is measured against, unless the project sets its own. */
export const DEFAULT_LUNCH_TIME = '12:30';
export const DEFAULT_KNOCK_OFF_TIME = '17:00';

/** Done by the break: gold. Within this many minutes after it: silver. Later: bronze. */
const SILVER_MINUTES = 60;

export function lunchboxTier(finishedMinutes: number, breakMinutes: number): LunchboxTier {
  if (finishedMinutes <= breakMinutes) return 'gold';
  return finishedMinutes <= breakMinutes + SILVER_MINUTES ? 'silver' : 'bronze';
}

/** XP range and the chances of a bonus prize for each tier. */
export const LUNCHBOX_ODDS: Record<LunchboxTier, { xp: [number, number]; character: number; costume: number; freeze: number }> = {
  gold: { xp: [40, 60], character: 0.12, costume: 0.3, freeze: 0.25 },
  silver: { xp: [25, 40], character: 0.05, costume: 0.18, freeze: 0.15 },
  bronze: { xp: [10, 20], character: 0.01, costume: 0.06, freeze: 0.08 },
};
/** Extra XP when the prize rolled is one they already have and nothing else is left. */
const CONSOLATION_XP = 15;

export const lunchboxBonusSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('freeze') }),
  z.object({ kind: z.literal('character'), id: z.enum(PRIZE_CHARACTERS) }),
  z.object({ kind: z.literal('costume'), id: z.enum(COSTUMES) }),
]);
export type LunchboxBonus = z.infer<typeof lunchboxBonusSchema>;

export const openedLunchboxSchema = z.object({
  box: z.union([z.literal(1), z.literal(2)]),
  tier: z.enum(LUNCHBOX_TIERS),
  xp: z.number().int().nonnegative(),
  bonus: lunchboxBonusSchema.nullable(),
});
export type OpenedLunchbox = z.infer<typeof openedLunchboxSchema>;

type Owned = { characters: readonly string[]; costumes: readonly string[]; streakFreezes: number };

/**
 * What's in the box: XP in the tier's range, plus maybe one prize. A prize they already
 * have becomes the next best thing they don't (character → costume → freeze → extra XP).
 */
export function rollLunchbox(tier: LunchboxTier, owned: Owned, random: () => number = Math.random): Omit<OpenedLunchbox, 'box'> {
  const odds = LUNCHBOX_ODDS[tier];
  let xp = odds.xp[0] + Math.floor(random() * (odds.xp[1] - odds.xp[0] + 1));
  const newCharacters = PRIZE_CHARACTERS.filter((c) => !owned.characters.includes(c));
  const newCostumes = COSTUMES.filter((c) => !owned.costumes.includes(c));
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;

  const r = random();
  let want: 'character' | 'costume' | 'freeze' | null =
    r < odds.character ? 'character' : r < odds.character + odds.costume ? 'costume' : r < odds.character + odds.costume + odds.freeze ? 'freeze' : null;
  if (want === 'character' && newCharacters.length === 0) want = 'costume';
  if (want === 'costume' && newCostumes.length === 0) want = 'freeze';
  if (want === 'freeze' && owned.streakFreezes >= MAX_STREAK_FREEZES) {
    want = null;
    xp += CONSOLATION_XP;
  }

  const bonus: LunchboxBonus | null =
    want === 'character'
      ? { kind: 'character', id: pick(newCharacters) as PrizeCharacterId }
      : want === 'costume'
        ? { kind: 'costume', id: pick(newCostumes) as CostumeId }
        : want === 'freeze'
          ? { kind: 'freeze' }
          : null;
  return { tier, xp, bonus };
}

/** Today's path order: by due time (tasks with none go last), then the form's order, then id. */
export function pathOrder<T extends Pick<Task, 'dueAt' | 'order'> & { id: string }>(tasks: T[]): T[] {
  const due = (t: T) => t.dueAt?.toMillis() ?? Number.MAX_SAFE_INTEGER;
  return [...tasks].sort((a, b) => due(a) - due(b) || a.order - b.order || a.id.localeCompare(b.id));
}

/** A day's tasks in path order, split into the halves before lunchbox 1 and 2 (the first gets the odd one). */
export function lunchboxHalves<T>(ordered: T[]): [T[], T[]] {
  const half = Math.ceil(ordered.length / 2);
  return [ordered.slice(0, half), ordered.slice(half)];
}

const CLEARED: Task['status'][] = ['submitted', 'reviewed', 'excused'];
/** Done, or excused (e.g. a streak freeze covered it). */
export const isCleared = (t: Pick<Task, 'status'>) => CLEARED.includes(t.status);

type PathItem = Pick<Task, 'date' | 'dueAt' | 'order' | 'status' | 'doneOn'> & { id: string };

/** One day's tasks in path order, split at its two lunchboxes. */
export function dayHalves<T extends PathItem>(tasks: T[], date: string): [T[], T[]] {
  return lunchboxHalves(pathOrder(tasks.filter((t) => t.date === date)));
}

export type LunchboxState = 'upcoming' | 'locked' | 'ready' | 'missed';

/**
 * Whether a day's lunchbox can be opened (leaving aside whether it already was), or null if
 * that day has no such box. Every task before it on the path must be done, earlier days
 * included. A task of that day done after its day loses the boxes after it; so does a past
 * day with tasks still left. Later days' boxes wait for their day.
 */
export function lunchboxState<T extends PathItem>(tasks: T[], date: string, box: 1 | 2, today: string): LunchboxState | null {
  const [first, second] = dayHalves(tasks, date);
  if ((box === 1 ? first : second).length === 0) return null;
  const sameDayBefore = box === 1 ? first : [...first, ...second];
  if (sameDayBefore.some((t) => t.doneOn !== null && t.doneOn > date)) return 'missed';
  if (date > today) return 'upcoming';
  if (date < today && sameDayBefore.some((t) => !isCleared(t))) return 'missed';
  const earlierDays = tasks.filter((t) => t.date < date);
  return [...earlierDays, ...sameDayBefore].every(isCleared) ? 'ready' : 'locked';
}
