import { z } from 'zod';
import { evAnswerSchema } from './earnedValue.js';
import { gps, id, localDate, timeOfDay, timestamp } from './common.js';

export const TASK_STATUSES = ['locked', 'open', 'submitted', 'reviewed', 'late', 'excused'] as const;
export const taskStatusSchema = z.enum(TASK_STATUSES);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const TASK_KINDS = ['recurring', 'assigned', 'review', 'training'] as const;

// orgs/{orgId}/tasks/{taskId}
export const taskSchema = z.object({
  kind: z.enum(TASK_KINDS),
  title: z.string().min(1),
  /** Null for one-off assigned tasks that don't come from a template. */
  templateId: id.nullable(),
  assigneeId: id,
  /** Null when the daily scheduler created it. */
  assignedById: id.nullable(),
  /** Null for project-level tasks (e.g. a project manager's monthly audit). */
  zoneId: id.nullable(),
  projectId: id,
  /** Project-local day the task is due (weekly and monthly ones are made ahead of it). */
  date: localDate,
  dueAt: timestamp.nullable(),
  /** Can't be started before this (its day starts), when the form doesn't allow doing it early. */
  opensAt: timestamp.nullable().default(null),
  status: taskStatusSchema,
  /** Set by Cloud Functions when it's done: the project-local day and the moment. Done after `date` = late. */
  doneOn: localDate.nullable().default(null),
  doneAt: timestamp.nullable().default(null),
  /** Task ids that must finish first (from unlock rules); shown as "waiting on…". */
  dependsOn: z.array(id),
  parentTaskId: id.nullable(),
  /** The manager's repeating job (schedule) that made it, if any, so cancelling it can find it. */
  scheduleId: id.nullable().default(null),
  /**
   * Lessons only: how the last try went, and after a fail on a free try, where the lesson was
   * (`retryFrom`) so a bought retry can bring it back. `retryUsed`: this try was a bought retry.
   */
  quiz: z
    .object({
      lastTry: z.object({ on: localDate, correct: z.number().int().nonnegative(), total: z.number().int().positive(), wrong: z.array(z.string()), passed: z.boolean() }).nullable(),
      retryFrom: z.object({ date: localDate, dueAt: timestamp.nullable(), opensAt: timestamp.nullable() }).nullable(),
      retryUsed: z.boolean(),
    })
    .nullable()
    .default(null),
  /** Position on the day's task path, lowest first. */
  order: z.number().int(),
  xp: z.number().int().nonnegative(),
  /** Set once submitted; for review tasks, the submission being reviewed. */
  submissionId: id.nullable(),
  createdAt: timestamp,
});
export type Task = z.infer<typeof taskSchema>;

/** How an assigned job repeats. "once" makes a single task; the rest make a schedule. */
export const REPEATS = ['once', 'daily', 'workday', 'weekly', 'monthly'] as const;
export type Repeat = (typeof REPEATS)[number];

/** One job a manager assigns: one person, one form, one place, once or repeating between two days. */
export type AssignRow = {
  assigneeId: string;
  formId: string;
  projectId: string;
  zoneId: string | null;
  from: string;
  /** Last day for repeating jobs (inclusive); ignored for once. */
  to: string | null;
  repeat: Repeat;
  /** Weekly: 0 = Sunday … 6 = Saturday. */
  weekdays: number[];
  /** Monthly: day numbers; 31 = last day. */
  monthDays: number[];
  dueTime: string | null;
};

// orgs/{orgId}/schedules/{scheduleId} — a repeating job a manager assigned to one person
// (bulk assigning). Written only by Cloud Functions; the hourly job turns it into tasks
// a month at a time.
export const scheduleSchema = z.object({
  formId: id,
  assigneeId: id,
  assignedById: id,
  projectId: id,
  zoneId: id.nullable(),
  repeat: z.enum(['daily', 'workday', 'weekly', 'monthly']),
  weekdays: z.array(z.number().int().min(0).max(6)),
  monthDays: z.array(z.number().int().min(1).max(31)),
  dueTime: timeOfDay.nullable(),
  from: localDate,
  to: localDate,
  createdAt: timestamp,
});
export type Schedule = z.infer<typeof scheduleSchema>;

export const photoSchema = z.object({
  id,
  fieldId: id,
  storagePath: z.string().min(1),
  /** Device clock at capture. Compared with syncedAt to flag late syncs. */
  capturedAt: timestamp,
  gps: gps.nullable(),
  /** For the duplicate-photo check. */
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z.number().int().positive(),
});
export type Photo = z.infer<typeof photoSchema>;

// orgs/{orgId}/submissions/{submissionId}
export const submissionSchema = z.object({
  taskId: id,
  templateId: id.nullable(),
  authorId: id,
  zoneId: id.nullable(),
  /** Validate against the template with answersSchemaFor(template.fields). */
  answers: z.record(z.string(), z.union([z.string(), z.number(), z.array(id), evAnswerSchema, z.null()])),
  photos: z.array(photoSchema),
  gps: gps.nullable(),
  /** When the person opened the form. With capturedAt, gives the speed bonus. */
  startedAt: timestamp,
  /** When the person pressed submit on the phone (may be offline). */
  capturedAt: timestamp,
  /** Server time it reached Firestore. Set by the server, not the phone. */
  syncedAt: timestamp,
});
export type Submission = z.infer<typeof submissionSchema>;

export const starsSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

// orgs/{orgId}/reviews/{reviewId}
export const reviewSchema = z.object({
  submissionId: id,
  taskId: id,
  reviewerId: id,
  /** Hidden from cross-site reviewers until they submit. */
  authorId: id,
  stars: starsSchema,
  /** Yes/unsure/no checks, e.g. { photosMatchWork: 'yes' }. */
  checks: z.record(z.string(), z.enum(['yes', 'unsure', 'no'])),
  comment: z.string(),
  crossSite: z.boolean(),
  /** Set when someone a level up spot-checks this review. */
  auditedBy: id.nullable(),
  createdAt: timestamp,
});
export type Review = z.infer<typeof reviewSchema>;
