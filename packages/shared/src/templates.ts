import { z } from 'zod';
import { id, localDate, timestamp, timeOfDay } from './common.js';
import { roleSchema } from './people.js';
import { addDays, weekdayOf } from './time.js';
import { procoreSendSchema } from './connections.js';
import { evAnswerSchema, type EvAnswer } from './earnedValue.js';

// Forms (task templates): what to fill in, who fills it in, for which projects, and when.
// Company admins build these in the app (Admin → Forms).

const fieldBase = {
  /** Stable key used in submission answers. Never rename once reports exist. */
  id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/, 'Use letters and digits only'),
  label: z.string().min(1),
  required: z.boolean(),
  help: z.string().optional(),
};

export const templateFieldSchema = z.discriminatedUnion('type', [
  z.object({ ...fieldBase, type: z.literal('pickList'), options: z.array(z.string().min(1)).min(2) }),
  z.object({
    ...fieldBase,
    type: z.literal('number'),
    min: z.number().optional(),
    max: z.number().optional(),
    unit: z.string().optional(),
  }),
  z.object({ ...fieldBase, type: z.literal('text'), maxLength: z.number().int().positive().optional() }),
  z.object({
    ...fieldBase,
    type: z.literal('photo'),
    minPhotos: z.number().int().nonnegative(),
    maxPhotos: z.number().int().positive().optional(),
  }),
  /** % complete per work package of the task's project (docs/EARNED_VALUE.md). */
  z.object({ ...fieldBase, type: z.literal('earnedValue') }),
]);
export type TemplateField = z.infer<typeof templateFieldSchema>;
export type FieldType = TemplateField['type'];

export const FORM_CATEGORIES = ['dailyReport', 'toolboxTalk', 'quality', 'healthSafety', 'environment', 'audit', 'lesson', 'other'] as const;
export type FormCategory = (typeof FORM_CATEGORIES)[number];
export const CATEGORY_LABEL: Record<FormCategory, string> = {
  dailyReport: 'Daily report',
  toolboxTalk: 'Toolbox talk',
  quality: 'Quality inspection',
  healthSafety: 'Health & safety inspection',
  environment: 'Environmental inspection',
  audit: 'Audit',
  lesson: 'Lesson',
  other: 'Other',
};

/**
 * How often tasks are created from a form. daily/workday run every (work) day; weekly on
 * `weekdays`; monthly on `monthDays`; yearly on `yearDates`; once on `onceDate`;
 * onDemand forms are assigned by hand (e.g. a hold point when the rebar is ready).
 */
export const FREQUENCIES = ['daily', 'workday', 'weekly', 'monthly', 'yearly', 'once', 'onDemand'] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const FREQUENCY_LABEL: Record<Frequency, string> = {
  daily: 'Every day',
  workday: 'Every work day (Mon–Sat)',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
  once: 'Once',
  onDemand: 'As needed (assigned by hand)',
};

/** levelAbove: reviewed by the role above (foreman → site manager → project manager …). none: XP straight away. */
export const REVIEW_RULES = ['levelAbove', 'none'] as const;

/** A task from this template stays locked until a same-day task from `templateId` reaches `status`. */
export const unlockRuleSchema = z.object({
  templateId: id,
  status: z.enum(['submitted', 'reviewed']),
});
export type UnlockRule = z.infer<typeof unlockRuleSchema>;

/** The YouTube or Vimeo player for a lesson's video link, or null if it isn't one. */
export function videoEmbedUrl(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, '');
  const youtube =
    host === 'youtu.be' ? url.pathname.slice(1)
    : host === 'youtube.com' && url.pathname === '/watch' ? url.searchParams.get('v')
    : host === 'youtube.com' ? /^\/(shorts|embed|live)\/([\w-]+)/.exec(url.pathname)?.[2]
    : null;
  if (youtube && /^[\w-]{6,20}$/.test(youtube)) return `https://www.youtube-nocookie.com/embed/${youtube}`;
  const vimeo = host === 'vimeo.com' || host === 'player.vimeo.com' ? /\/(\d{5,12})(?:\/|$)/.exec(url.pathname)?.[1] : null;
  return vimeo ? `https://player.vimeo.com/video/${vimeo}` : null;
}

export const quizQuestionSchema = z.object({
  id: z.string().regex(/^q\d+$/),
  question: z.string().min(1).max(300),
  options: z.array(z.string().min(1).max(200)).min(2).max(6),
});
export type QuizQuestion = z.infer<typeof quizQuestionSchema>;

/** A failed lesson moves to the next day or the next week, until it's passed. */
export const FAIL_MOVES = ['nextDay', 'nextWeek'] as const;

/**
 * A lesson's video and quiz (forms of type "lesson"). The right answers aren't here: they're
 * in taskTemplates/{id}/private/answerKey, which the people taking it can't read.
 */
export const lessonSchema = z.object({
  videoUrl: z.string().refine((v) => videoEmbedUrl(v) !== null, 'Use a YouTube or Vimeo link'),
  questions: z.array(quizQuestionSchema).min(1).max(20),
  /** Share of questions to get right to pass, 0–1. */
  passMark: z.number().min(0).max(1),
  xpPerCorrect: z.number().int().min(1).max(100),
  failMovesTo: z.enum(FAIL_MOVES),
});
export type Lesson = z.infer<typeof lessonSchema>;

/** taskTemplates/{id}/private/answerKey: the right option for each question. */
export const answerKeySchema = z.object({ correct: z.record(z.string(), z.number().int().nonnegative()) });

export type QuizResult = { correct: number; total: number; wrong: string[]; passed: boolean };

/** Marks a quiz against its answer key. Unanswered questions are wrong. */
export function markQuiz(lesson: Pick<Lesson, 'questions' | 'passMark'>, correct: Record<string, number>, answers: Record<string, unknown>): QuizResult {
  const wrong = lesson.questions.filter((q) => answers[q.id] !== correct[q.id]).map((q) => q.id);
  const total = lesson.questions.length;
  const right = total - wrong.length;
  // A small allowance so 80% of 5 (= 4) isn't lost to rounding.
  return { correct: right, total, wrong, passed: right / total >= lesson.passMark - 1e-9 };
}

/** The day a failed lesson moves to. */
export const lessonRetryDate = (today: string, failMovesTo: Lesson['failMovesTo']) => addDays(today, failMovesTo === 'nextDay' ? 1 : 7);

/** What a lesson is worth with every answer right (its tasks' XP, and par for the league). */
export const lessonXp = (lesson: Pick<Lesson, 'questions' | 'xpPerCorrect'>) => lesson.questions.length * lesson.xpPerCorrect;

const monthDate = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Expected MM-DD');

/** Forms saved before the forms builder (single dueTime, older names) still read correctly. */
function upgradeLegacy(input: unknown): unknown {
  if (typeof input !== 'object' || input === null) return input;
  const v = { ...(input as Record<string, unknown>) };
  if (!('dueTimes' in v)) v.dueTimes = typeof v.dueTime === 'string' ? [v.dueTime] : [];
  delete v.dueTime;
  if (v.frequency === 'perHoldPoint') v.frequency = 'onDemand';
  if (v.reviewRule === 'siteManager' || v.reviewRule === 'siteManagerPlusCrossSite') v.reviewRule = 'levelAbove';
  if (!('category' in v)) {
    const name = String(v.name ?? '');
    v.category = /daily.*report/i.test(name) ? 'dailyReport' : /hold point|inspection/i.test(name) ? 'quality' : 'other';
  }
  v.projectIds ??= [];
  v.weekdays ??= [];
  v.monthDays ??= [];
  v.yearDates ??= [];
  v.onceDate ??= null;
  v.allowEarly ??= true;
  v.lesson ??= null;
  v.countsForStreak ??=
    v.category === 'dailyReport' && (v.frequency === 'daily' || v.frequency === 'workday') && (v.dueTimes as unknown[]).length > 0;
  return v;
}

/** A form's fields and settings, as the builder edits them. */
export const templateBodySchema = z.object({
  name: z.string().min(1).max(80),
  category: z.enum(FORM_CATEGORIES),
  /** Optional standard reference, e.g. "ISO 45001 §5.4". */
  standardRef: z.string().max(80).optional(),
  role: roleSchema,
  /** Projects this form runs on. Empty = every project. */
  projectIds: z.array(id),
  frequency: z.enum(FREQUENCIES),
  /** Project-local due times. One task per time on each day the form runs. Empty = any time that day. */
  dueTimes: z.array(timeOfDay).max(12),
  /** Weekly: 0 = Sunday … 6 = Saturday. */
  weekdays: z.array(z.number().int().min(0).max(6)),
  /** Monthly: day numbers; 31 means the last day in shorter months. */
  monthDays: z.array(z.number().int().min(1).max(31)),
  /** Yearly: "MM-DD". */
  yearDates: z.array(monthDate),
  onceDate: localDate.nullable(),
  /** Base XP before stars, earliness and speed. */
  xp: z.number().int().min(0).max(500),
  reviewRule: z.enum(REVIEW_RULES),
  /** Old: only these forms used to count for the streak. Every task due now counts (streak.ts); kept so old forms still read. */
  countsForStreak: z.boolean(),
  /** Tasks made ahead can be done before their day. Off: each one opens on its day. */
  allowEarly: z.boolean(),
  unlockRules: z.array(unlockRuleSchema),
  /** At least one, except on lessons, which have a quiz instead. */
  fields: z
    .array(templateFieldSchema)
    .max(60)
    .refine((fs) => new Set(fs.map((f) => f.id)).size === fs.length, 'Field ids must be unique'),
  active: z.boolean(),
  /** Lessons only: more roles it's for besides `role`, e.g. a yearly refresher for foremen and site managers. */
  alsoRoles: z.array(roleSchema).default([]),
  /** Send its reports on to Procore (docs/INTEGRATIONS.md). */
  procore: procoreSendSchema.nullable().default(null),
  /** Lessons only: the video and quiz. */
  lesson: lessonSchema.nullable().default(null),
});

// orgs/{orgId}/taskTemplates/{templateId}
export const taskTemplateSchema = z.preprocess(
  upgradeLegacy,
  templateBodySchema.extend({
    /** Deleted by the admin: hidden and off, but kept so past reports still show their questions. */
    deleted: z.boolean().default(false),
    /** Who made it. Construction managers can change the lessons they made. */
    createdById: id.nullable().default(null),
    createdAt: timestamp,
  }),
);
export type TaskTemplate = z.infer<typeof taskTemplateSchema>;
export type TemplateBody = z.infer<typeof templateBodySchema>;

function daysInMonth(date: string): number {
  const [y = 0, m = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Whether a form creates tasks on a project-local day ("YYYY-MM-DD"). */
export function formRunsOn(t: Pick<TaskTemplate, 'frequency' | 'weekdays' | 'monthDays' | 'yearDates' | 'onceDate'>, date: string): boolean {
  switch (t.frequency) {
    case 'daily':
      return true;
    case 'workday':
      return weekdayOf(date) !== 0;
    case 'weekly':
      return t.weekdays.includes(weekdayOf(date));
    case 'monthly': {
      const day = Number(date.slice(8, 10));
      const last = daysInMonth(date);
      return t.monthDays.some((d) => Math.min(d, last) === day);
    }
    case 'yearly':
      return t.yearDates.includes(date.slice(5));
    case 'once':
      return t.onceDate === date;
    default:
      return false;
  }
}

/** Whether a form applies to a project. */
export const formAppliesTo = (t: Pick<TaskTemplate, 'projectIds'>, projectId: string) =>
  t.projectIds.length === 0 || t.projectIds.includes(projectId);

/**
 * Answers are keyed by field id. Photo fields hold the ids of entries in the
 * submission's `photos` array, so photo counts are checked like any other answer.
 */
export type AnswerValue = string | number | string[] | EvAnswer | null;
export type Answers = Record<string, AnswerValue>;

function answerSchemaFor(field: TemplateField): z.ZodType<AnswerValue> {
  switch (field.type) {
    case 'pickList': {
      const s = z.enum(field.options as [string, ...string[]]);
      return field.required ? s : s.nullable();
    }
    case 'number': {
      let s = z.number();
      if (field.min !== undefined) s = s.min(field.min);
      if (field.max !== undefined) s = s.max(field.max);
      return field.required ? s : s.nullable();
    }
    case 'text': {
      let s = z.string().trim();
      if (field.maxLength) s = s.max(field.maxLength);
      return field.required ? s.min(1) : s.nullable();
    }
    case 'photo': {
      let s = z.array(id).min(field.required ? Math.max(1, field.minPhotos) : field.minPhotos);
      if (field.maxPhotos) s = s.max(field.maxPhotos);
      return s;
    }
    case 'earnedValue': {
      const s = evAnswerSchema.refine((a) => Object.keys(a).length > 0, 'Report at least one work package.');
      return field.required ? s : s.nullable();
    }
  }
}

/** Builds the validator for a submission's answers from its template's fields. */
export function answersSchemaFor(fields: TemplateField[]) {
  return z.strictObject(Object.fromEntries(fields.map((f) => [f.id, answerSchemaFor(f)])));
}
