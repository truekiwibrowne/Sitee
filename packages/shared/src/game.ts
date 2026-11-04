import { z } from 'zod';
import { id, localDate, timestamp } from './common.js';
import { CHARACTERS, COSTUMES } from './characters.js';
import { leagueTierSchema } from './people.js';

/** `purchase` is XP spent in the shop (a quiz retry, a streak freeze): a negative amount. */
export const XP_SOURCES = ['review', 'reviewGiven', 'lunchbox', 'training', 'quest', 'adjustment', 'purchase'] as const;

// orgs/{orgId}/xpEvents/{eventId} — append-only ledger, written only by Cloud Functions.
export const xpEventSchema = z.object({
  userId: id,
  source: z.enum(XP_SOURCES),
  /** Base XP before the multiplier. */
  base: z.number().int(),
  multiplier: z.number().nonnegative(),
  /** For reports: the parts of the multiplier (stars × earliness × speed). */
  breakdown: z.record(z.string(), z.number()).optional(),
  /** What it was for, e.g. "Daily site report" or "Gold lunchbox". */
  label: z.string().optional(),
  /** What was actually awarded, after the multiplier and the daily cap. */
  amount: z.number().int(),
  /** Site-local day it counts towards, for the daily cap. */
  date: localDate,
  taskId: id.nullable(),
  reviewId: id.nullable(),
  createdAt: timestamp,
});
export type XpEvent = z.infer<typeof xpEventSchema>;

/** ISO week, e.g. "2026-W44". Leagues reset weekly. */
export const weekId = z.string().regex(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/, 'Expected YYYY-Www');

// orgs/{orgId}/leagues/{weekId}/members/{uid} — one company's week. Rules in league.ts.
export const leagueMemberSchema = z.object({
  userId: id,
  /** Shown in the company's table. */
  name: z.string().default(''),
  avatar: z.enum(CHARACTERS).optional(),
  /** The costume their character is wearing, so people can tell each other apart. */
  costume: z.enum(COSTUMES).nullable().default(null),
  tier: leagueTierSchema,
  /** e.g. "silver-1": the up-to-30 people you're up against this week. */
  group: z.string().optional(),
  weeklyXp: z.number().int().nonnegative(),
  /** What this person's tasks so far this week are worth at two stars, on time. */
  par: z.number().int().nonnegative().default(0),
  /** weeklyXp ÷ par × 100. */
  points: z.number().int().nonnegative().default(0),
  /** Place in the group. */
  rank: z.number().int().positive(),
});
export type LeagueMember = z.infer<typeof leagueMemberSchema>;

// orgs/{orgId}/quests/{questId}
export const questSchema = z.object({
  title: z.string().min(1),
  scope: z.enum(['zone', 'project', 'org']),
  scopeId: id,
  target: z.number().int().positive(),
  progress: z.number().int().nonnegative(),
  /** What the team gets, e.g. "Site lunch". Set by the admin. */
  reward: z.string().min(1),
  createdById: id,
  endsAt: timestamp,
  createdAt: timestamp,
});
export type Quest = z.infer<typeof questSchema>;
