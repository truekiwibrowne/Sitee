import { z } from 'zod';
import { CHARACTERS, COSTUMES, PRIZE_CHARACTERS } from './characters.js';
import { gps, id, timeOfDay, timestamp } from './common.js';
import { openedLunchboxSchema } from './lunchbox.js';
import { emailRemindersSchema } from './reminders.js';
import { ROLES } from './roles.js';
import { streakDayResultSchema } from './streak.js';
import { DATE_ORDERS } from './time.js';

// Company (org) → Projects → Zones. A project is one construction site; zones are
// areas within it (Block A, Level 2…). People are assigned to projects and zones.

export const roleSchema = z.enum(ROLES);

// orgs/{orgId}
export const orgSchema = z.object({
  name: z.string().min(1),
  /** Max XP one person can earn per project-local day. */
  dailyXpCap: z.number().int().positive(),
  createdAt: timestamp,
  /**
   * True for "Try the demo" sandboxes, false for real companies. Always set, so the
   * hourly job can list real orgs without reading every sandbox.
   */
  demo: z.boolean(),
  /** Sandboxes only: the hourly job deletes them after this. */
  expiresAt: timestamp.optional(),
  /** The league week (e.g. "2026-W45") running now. The hourly job closes it once it's over on every project. */
  leagueWeek: z.string().optional(),
  /** The admin's switch: everyone in the company also plays in the open leagues, against other companies. */
  openLeague: z.boolean().default(false),
  /** A company of one: someone playing on their own, without their company (docs/SOLO_PLAY.md). */
  solo: z.boolean().default(false),
  /** The admin's "Get set up" checklist (setup.ts): forms looked at, or the card hidden. Admins write it. */
  setup: z.object({ forms: z.boolean().optional(), hidden: z.boolean().optional() }).default({}),
  /** Set once an admin opens the company dashboard: from then on Cloud Functions keep its summary up to date. */
  dashboardOn: z.boolean().default(false),
  /** What things cost in XP: one quiz retry, one streak freeze. */
  prices: z
    .object({ lessonRetry: z.number().int().min(0).max(1000), streakFreeze: z.number().int().min(0).max(5000) })
    .default({ lessonRetry: 50, streakFreeze: 200 }),
  /**
   * Paid add-ons the company has (docs/PLAN.md item 19). Switched on by the Site Streak team in the
   * back-of-house tool; only Cloud Functions write it. Demo sandboxes have every one.
   */
  addOns: z.object({ export: z.boolean().default(false) }).default({ export: false }),
});
export type Org = z.infer<typeof orgSchema>;

export const ADD_ONS = ['export'] as const;
export type AddOn = (typeof ADD_ONS)[number];
export const ADD_ON_LABEL: Record<AddOn, string> = { export: 'Exporting' };

// orgs/{orgId}/projects/{projectId}
export const projectSchema = z.object({
  name: z.string().min(1),
  /** IANA timezone, e.g. "Africa/Kampala". Due times and streak days in all its zones use it. */
  timezone: z.string().min(1),
  address: z.string(),
  /** BoQ baseline import (Phase 3). */
  baselineId: id.nullable(),
  /** Lunchbox 1 is measured against lunch, lunchbox 2 against knock-off (DEFAULT_LUNCH_TIME etc. if unset). */
  lunchTime: timeOfDay.optional(),
  knockOffTime: timeOfDay.optional(),
  /** Set by the hourly job once it has created this project's project-level tasks for that day. */
  tasksGeneratedFor: z.iso.date().optional(),
  createdAt: timestamp,
});
export type Project = z.infer<typeof projectSchema>;

// orgs/{orgId}/zones/{zoneId}
export const zoneSchema = z.object({
  name: z.string().min(1),
  projectId: id,
  /** Photos taken outside this circle get flagged. */
  geofence: gps.pick({ lat: true, lng: true }).extend({ radiusM: z.number().positive() }).nullable(),
  /** Set by the hourly job once it has created this zone's tasks for that local day. */
  tasksGeneratedFor: z.iso.date().optional(),
  /** Imported from Procore: the location it came from, so a refresh can follow renames. */
  procoreLocationId: z.number().int().positive().optional(),
  createdAt: timestamp,
});
export type Zone = z.infer<typeof zoneSchema>;

export const LEAGUE_TIERS = ['bronze', 'silver', 'gold', 'diamond'] as const;
export const leagueTierSchema = z.enum(LEAGUE_TIERS);
export type LeagueTier = z.infer<typeof leagueTierSchema>;

/** A Diamond final trophy: which final (by week) and the place, 1st to 3rd. */
export const trophySchema = z.object({
  weekId: z.string(),
  place: z.number().int().min(1).max(3),
  points: z.number().int().nonnegative(),
});
export type Trophy = z.infer<typeof trophySchema>;

// orgs/{orgId}/users/{uid}
// orgs/{orgId}/formerMembers/{uid} — someone who deleted their account: just what the company's
// work records (their reports, photos, reviews) still show. Written by Cloud Functions.
export const formerMemberSchema = z.object({
  name: z.string(),
  role: roleSchema,
  leftAt: timestamp,
});
export type FormerMember = z.infer<typeof formerMemberSchema>;

export const userSchema = z.object({
  name: z.string().min(1),
  email: z.email(),
  /** The character people see on leaderboards and profiles. The person picks it. */
  avatar: z.enum(CHARACTERS),
  /** A costume their character wears, from the ones they've won. */
  costume: z.enum(COSTUMES).nullable().default(null),
  /** Day or month first in dates. Set from the country they sign up in; they can change it on Me. */
  dateOrder: z.enum(DATE_ORDERS).optional(),
  /** Seen (or skipped) the first-time tour. They can watch it again from Me. */
  tourDone: z.boolean().optional(),
  /** Which email reminders they get (packages/shared/src/reminders.ts). Missing = all on. They change it on Me. */
  emailReminders: emailRemindersSchema.optional(),
  // Set by admins (through Cloud Functions).
  role: roleSchema,
  /** Also company admin, on top of their work role (see isCompanyAdmin). Set by Cloud Functions. */
  admin: z.boolean().default(false),
  projectIds: z.array(id),
  zoneIds: z.array(id),
  // Game state below is written only by Cloud Functions.
  xpTotal: z.number().int().nonnegative(),
  streak: z.number().int().nonnegative(),
  streakFreezes: z.number().int().nonnegative(),
  league: leagueTierSchema,
  /** How last week's league ended for this person. */
  lastLeague: z
    .object({
      weekId: z.string(),
      tier: leagueTierSchema,
      rank: z.number().int().positive(),
      points: z.number().int().nonnegative(),
      move: z.enum(['up', 'down', 'stay']),
    })
    .nullable()
    .default(null),
  /** Tier in the open leagues (between companies), separate from the company league. */
  openTier: leagueTierSchema.default('bronze'),
  /** How last week's open league ended for this person. */
  lastOpenLeague: z
    .object({
      weekId: z.string(),
      tier: leagueTierSchema,
      rank: z.number().int().positive(),
      points: z.number().int().nonnegative(),
      move: z.enum(['up', 'down', 'stay']),
    })
    .nullable()
    .default(null),
  /** Diamond final trophies won, oldest first. */
  trophies: z.array(trophySchema).default([]),
  /** Gold lunchboxes won in Diamond finals (by week), waiting to be opened. */
  finalBoxes: z.array(z.string()).default([]),
  /** Share of this person's reviews that held up under audit, 0–1. Null until audited. */
  reviewAccuracy: z.number().min(0).max(1).nullable(),
  /** Local day of the last on-time daily report that counted towards the streak. */
  lastReportDate: z.iso.date().nullable().optional(),
  /** The last day the hourly job judged for this person's streak. */
  streakCheckedOn: z.iso.date().nullable().optional(),
  /** Longest streak so far. */
  bestStreak: z.number().int().nonnegative().default(0),
  /** How each day went (kept, frozen or missed), this month and last. Days with nothing due aren't here. */
  streakDays: z.record(z.iso.date(), streakDayResultSchema).default({}),
  /** Gold lunchboxes won at streak milestones (7, 30, 100 days), waiting to be opened. */
  streakBoxes: z.array(z.number().int().positive()).default([]),
  /** Day this person last opened their lunchbox (the old one-a-day box). */
  lunchboxOpenedOn: z.iso.date().nullable().optional(),
  /** Lunchboxes opened this month by day, with what was in them. */
  lunchboxes: z.record(z.iso.date(), z.array(openedLunchboxSchema)).default({}),
  /** Characters and costumes won in lunchboxes. */
  unlockedCharacters: z.array(z.enum(PRIZE_CHARACTERS)).default([]),
  unlockedCostumes: z.array(z.enum(COSTUMES)).default([]),
  createdAt: timestamp,
});
export type UserDoc = z.infer<typeof userSchema>;

/** The only user fields people may change themselves. Everything else is server-only. */
export const SELF_EDITABLE_USER_FIELDS = ['name', 'avatar', 'costume'] as const satisfies readonly (keyof UserDoc)[];

/** Fields on a user doc that only Cloud Functions may change. Used by rules tests. */
export const SERVER_ONLY_USER_FIELDS = [
  'role',
  'projectIds',
  'zoneIds',
  'xpTotal',
  'streak',
  'streakFreezes',
  'league',
  'lastLeague',
  'openTier',
  'lastOpenLeague',
  'trophies',
  'finalBoxes',
  'reviewAccuracy',
  'lastReportDate',
  'streakCheckedOn',
  'bestStreak',
  'streakDays',
  'streakBoxes',
  'lunchboxOpenedOn',
  'lunchboxes',
  'unlockedCharacters',
  'unlockedCostumes',
] as const satisfies readonly (keyof UserDoc)[];

// invites/{email} — a root collection: the invitee doesn't know the org yet. Written and
// read only by Cloud Functions; the invitee claims it when they first sign in.
export const inviteSchema = z.object({
  orgId: id,
  orgName: z.string().min(1),
  email: z.email(),
  name: z.string().min(1),
  role: roleSchema,
  projectIds: z.array(id),
  zoneIds: z.array(id),
  invitedById: id,
  createdAt: timestamp,
  /** The last time we emailed them this invite, and how it went (functions/src/admin.ts). */
  lastEmail: z.object({ status: z.enum(['sent', 'failed', 'skipped']), at: timestamp }).optional(),
});
export type Invite = z.infer<typeof inviteSchema>;
