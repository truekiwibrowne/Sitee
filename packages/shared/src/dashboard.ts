import { z } from 'zod';
import { id, localDate, timestamp } from './common.js';
import { CHARACTERS, COSTUMES } from './characters.js';
import { leagueTierSchema } from './people.js';
import type { XpEvent } from './game.js';
import { addDays, isoWeekId, weekStartOf } from './time.js';

// The company dashboard and office TVs (docs/DASHBOARD.md). They never read reports: Cloud
// Functions keep one small summary up to date (orgs/{orgId}/dashboard/live), and the pages
// listen to it. Names are first names only, since a TV can sit in reception.

export const DASHBOARD_LEADERS = 10;
export const DASHBOARD_STREAKS = 5;
export const DASHBOARD_FEED = 10;
/** People shown per project in the project spotlight. */
export const DASHBOARD_PROJECT_TOP = 3;
/** Streak milestones shown at once. */
export const DASHBOARD_MILESTONES = 5;

const card = {
  /** First name only. */
  name: z.string(),
  avatar: z.enum(CHARACTERS),
  costume: z.enum(COSTUMES).nullable(),
};

export const dashboardProjectSchema = z.object({
  id,
  name: z.string(),
  /** The project's own day (its time zone). */
  date: localDate,
  /** Tasks on everyone's path today, and how many are done (sent, reviewed or excused). */
  due: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
  /** H&S forms due so far this week (Monday to today), and done. */
  hsDue: z.number().int().nonnegative(),
  hsDone: z.number().int().nonnegative(),
});
export type DashboardProject = z.infer<typeof dashboardProjectSchema>;

// orgs/{orgId}/dashboard/live, written only by Cloud Functions.
export const dashboardLiveSchema = z.object({
  updatedAt: timestamp,
  /** The company's name, for TVs (which can't read the company). */
  orgName: z.string().default(''),
  /** The leaderboard week, e.g. "2026-W45". */
  week: z.string(),
  projects: z.array(dashboardProjectSchema),
  /** This week's top 10 across the company, by XP. */
  leaders: z.array(z.object({ ...card, xp: z.number().int().nonnegative(), tier: leagueTierSchema })),
  streaks: z.array(z.object({ ...card, days: z.number().int().positive() })),
  /** Lessons (and other training) passed this week. */
  lessonsPassed: z.number().int().nonnegative(),
  /** Latest things done, newest first, for the "Just now" ticker. */
  feed: z.array(z.object({ ...card, at: timestamp, text: z.string(), xp: z.number().int() })),
  /** Project spotlight: each project's top 3 this week. Refreshed hourly. */
  projectTops: z.record(z.string(), z.array(z.object({ ...card, xp: z.number().int().nonnegative() }))).default({}),
  /** People on a streak milestone today (7, 30 or 100 days): the TVs cheer when one appears. */
  milestones: z.array(z.object({ ...card, days: z.number().int().positive() })).default([]),
  /** Last week's Diamond Cup winners, if last week was a final. Refreshed hourly. */
  cupWinners: z.array(z.object({ ...card, place: z.number().int().min(1).max(3), week: z.string() })).default([]),
});
export type DashboardLive = z.infer<typeof dashboardLiveSchema>;

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** What the ticker says for an XP event, or null for ones it leaves out (purchases, adjustments, reviews given). */
export function feedText(e: Pick<XpEvent, 'source' | 'label' | 'amount'>): string | null {
  if (e.amount <= 0) return null;
  const label = e.label?.trim();
  switch (e.source) {
    case 'review':
      return label ? `finished the ${label.charAt(0).toLowerCase()}${label.slice(1)}` : 'finished a task';
    case 'training':
      return label ? `passed “${label}”` : 'passed a lesson';
    case 'lunchbox':
      return label ? `opened a ${label.toLowerCase()}` : 'opened a lunchbox';
    default:
      return null;
  }
}

// Office TVs (docs/DASHBOARD.md, "Getting it on the TV"). A TV opens /tv, signs in
// anonymously and shows a code; the admin types it in on the dashboard, and the TV gets the
// claim displayOrgId (not orgId: it never counts as a member) and a record of its settings.

export const DASHBOARD_VIEW_IDS = ['grid', 'slides', 'all'] as const;
export type DashboardViewId = (typeof DASHBOARD_VIEW_IDS)[number];
/** Seconds a rotating tile or slide stays up. */
export const TV_SECONDS = [10, 15, 20, 30] as const;
export const TV_CODE_MINUTES = 10;
/** Paired TVs one company can have. */
export const MAX_TVS = 20;
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

// tvPairings/{code}: a TV waiting to be paired. Written only by Cloud Functions; the TV reads its own.
export const tvPairingSchema = z.object({
  uid: id,
  expiresAt: timestamp,
  /** Set when an admin pairs it: the TV then refreshes its sign-in and shows that company's dashboard. */
  pairedOrgId: z.string().nullable(),
  createdAt: timestamp,
});
export type TvPairing = z.infer<typeof tvPairingSchema>;

// orgs/{orgId}/displays/{tvUid}: a paired TV and how it shows the dashboard. Created and deleted by
// Cloud Functions; the admin changes the settings, and the TV says when it was last on.
export const displaySchema = z.object({
  name: z.string().min(1).max(40),
  view: z.enum(DASHBOARD_VIEW_IDS),
  seconds: z.union([z.literal(10), z.literal(15), z.literal(20), z.literal(30)]),
  /** Work hours, the TV's own local time: outside them it sleeps (and reads nothing). */
  from: clock,
  to: clock,
  /** Tiles this TV leaves out: 'safety', 'lessons', 'spotlight', 'feed', or 'chart:{id}'. */
  hidden: z.array(z.string().max(60)).max(40).default([]),
  pairedAt: timestamp,
  pairedById: id,
  lastSeenAt: timestamp.nullable(),
});
export type Display = z.infer<typeof displaySchema>;
export const DISPLAY_SETTINGS = ['name', 'view', 'seconds', 'from', 'to', 'hidden'] as const;

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Whether a TV with these work hours is awake at `minutes` past midnight. Hours may run past midnight. */
export function tvAwake(from: string, to: string, minutes: number): boolean {
  const a = minutesOf(from);
  const b = minutesOf(to);
  if (a === b) return true; // All day.
  return a < b ? minutes >= a && minutes < b : minutes >= a || minutes < b;
}

// Admin charts (docs/DASHBOARD.md): the admin picks one of their forms, a pick-list or number
// question on it, and a kind of chart. The admin writes the settings; Cloud Functions keep
// `stats`, weekly counts going back CHART_WEEKS weeks (worked out once when the chart is made,
// then added to as reports arrive), so screens never read reports.

export const CHART_WEEKS = 12;
export const MAX_CHARTS = 12;
export const CHART_KINDS = {
  number: ['weekly', 'line', 'big'],
  pickList: ['split', 'count', 'daysSince'],
} as const;
export type ChartKind = (typeof CHART_KINDS)[keyof typeof CHART_KINDS][number];
export const CHART_KIND_LABEL: Record<ChartKind, string> = {
  weekly: 'Bars per week',
  line: 'Line per week',
  big: 'Big number this week',
  split: 'Split of the answers this week',
  count: 'How often one answer comes up, per week',
  daysSince: 'Days since one answer',
};
/** Kinds that count one chosen answer of a pick list. */
export const ANSWER_KINDS: ChartKind[] = ['count', 'daysSince'];
export const CHART_COLOURS = ['teal', 'coral', 'sky', 'yellow'] as const;
export type ChartColour = (typeof CHART_COLOURS)[number];

/** One week's counts: reports with an answer, their total (numbers) or how many gave the chosen answer, and each answer's count. */
export const chartWeekSchema = z.object({
  n: z.number().int().nonnegative().default(0),
  total: z.number().default(0),
  answers: z.record(z.string(), z.number().int().nonnegative()).default({}),
});
export type ChartWeek = z.infer<typeof chartWeekSchema>;

export const chartSettingsSchema = z.object({
  title: z.string().min(1).max(60),
  formId: id,
  fieldId: z.string().min(1),
  fieldLabel: z.string(),
  fieldType: z.enum(['number', 'pickList']),
  kind: z.enum(['weekly', 'line', 'big', 'split', 'count', 'daysSince']),
  /** For `count` and `daysSince`: the answer being counted. */
  answer: z.string().max(100).nullable(),
  /** For numbers: add the week up, or average it. */
  sum: z.enum(['total', 'average']),
  /** Null for every project. */
  projectId: id.nullable(),
  colour: z.enum(CHART_COLOURS),
});
export type ChartSettings = z.infer<typeof chartSettingsSchema>;
export const CHART_SETTINGS = ['title', 'formId', 'fieldId', 'fieldLabel', 'fieldType', 'kind', 'answer', 'sum', 'projectId', 'colour'] as const;

// orgs/{orgId}/dashCharts/{chartId}
export const dashChartSchema = chartSettingsSchema.extend({
  createdById: id,
  createdAt: timestamp,
  /** Written only by Cloud Functions. Missing until the first count is done. */
  stats: z
    .object({
      weeks: z.record(z.string(), chartWeekSchema),
      /** When the chosen answer last came up (for "days since"). */
      lastAt: timestamp.nullable(),
      /** The settings these counts are for: a change of form, question, answer or project starts them again. */
      key: z.string(),
    })
    .optional(),
});
export type DashChart = z.infer<typeof dashChartSchema>;

/** The settings that decide what's counted: when they change, the counts are worked out again. */
export const chartCountKey = (c: Pick<ChartSettings, 'formId' | 'fieldId' | 'answer' | 'projectId'>) => [c.formId, c.fieldId, c.answer ?? '', c.projectId ?? ''].join('|');

/** What one report adds to a chart: null if it doesn't answer the question. */
export function chartContribution(c: Pick<ChartSettings, 'fieldType' | 'answer'>, value: unknown): { n: 1; total: number; answer: string | null; matches: boolean } | null {
  if (c.fieldType === 'number') {
    return typeof value === 'number' && Number.isFinite(value) ? { n: 1, total: value, answer: null, matches: false } : null;
  }
  if (typeof value !== 'string' || !value) return null;
  const matches = c.answer !== null && value === c.answer;
  return { n: 1, total: matches ? 1 : 0, answer: value, matches };
}

/** The last `count` week ids, oldest first, ending with the week of `today`. */
export function recentWeeks(today: string, count = CHART_WEEKS): string[] {
  const start = weekStartOf(today);
  return Array.from({ length: count }, (_, i) => isoWeekId(addDays(start, -7 * (count - 1 - i))));
}

/** A week's figure for a number chart, or a count chart: the total, or the average to 1 decimal. */
export function chartValue(c: Pick<ChartSettings, 'fieldType' | 'sum'>, w: ChartWeek | undefined): number {
  if (!w) return 0;
  if (c.fieldType === 'number' && c.sum === 'average') return w.n ? Math.round((w.total / w.n) * 10) / 10 : 0;
  return Math.round(w.total * 10) / 10;
}
