import { z } from 'zod';
import { timestamp } from './common.js';
import { DEFAULT_KNOCK_OFF_TIME, isCleared } from './lunchbox.js';
import { localMinutesIn, minutesOf } from './time.js';
import type { Task } from './work.js';

// Email reminders (docs/PLAN.md "Email reminders"), until push notifications work. At most a
// few a day per person, sent by the hourly job (functions/src/reminders.ts) in the time zone of
// their first project (the one their streak follows):
//  - morning: from 6 am, today's tasks on their path, plus what a manager added since the last one;
//  - streak: two hours before knock-off, if tasks due today are still to do and they have a streak;
//  - newToday: a task for today handed out after the morning email went (once a day).
// Each person turns each one off on Me. Nothing is sent from the emulators or demo sandboxes.

export const REMINDER_KINDS = ['morning', 'streak', 'newToday'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

/** On the user doc (people change their own). Missing = all on. */
export const emailRemindersSchema = z.object({ morning: z.boolean(), streak: z.boolean(), newToday: z.boolean() });
export type EmailReminders = z.infer<typeof emailRemindersSchema>;
export const DEFAULT_EMAIL_REMINDERS: EmailReminders = { morning: true, streak: true, newToday: true };

export function remindersOf(user: { emailReminders?: Partial<EmailReminders> | null }): EmailReminders {
  return { ...DEFAULT_EMAIL_REMINDERS, ...(user.emailReminders ?? {}) };
}

/** The morning email goes from this time, local to the project. */
export const MORNING_REMINDER_TIME = '06:00';
/** Not after this: a late run shouldn't send "today's tasks" at lunchtime. */
export const MORNING_REMINDER_LAST = '11:00';
/** The streak warning, this long before knock-off. */
export const STREAK_REMINDER_BEFORE_MIN = 120;

/**
 * Resend's free plan sends 100 emails a day, shared with account emails (30), invites and support.
 * Reminders stop at this many a day; the streak warning and new-task emails stop a little earlier,
 * so morning lists come first.
 */
export const REMINDER_EMAILS_PER_DAY = 60;
export const REMINDER_EMAILS_RESERVED_FOR_MORNING = 10;

/** Whether a reminder's window is open now in this project's time. */
export function reminderWindowOpen(kind: ReminderKind, project: { timezone: string; knockOffTime?: string }, now: Date): boolean {
  const m = localMinutesIn(project.timezone, now);
  const knockOff = minutesOf(project.knockOffTime ?? DEFAULT_KNOCK_OFF_TIME);
  if (kind === 'morning') return m >= minutesOf(MORNING_REMINDER_TIME) && m < minutesOf(MORNING_REMINDER_LAST);
  if (kind === 'streak') return m >= knockOff - STREAK_REMINDER_BEFORE_MIN && m < knockOff;
  return m >= minutesOf(MORNING_REMINDER_TIME) && m < knockOff;
}

type ReminderTask = Pick<Task, 'date' | 'status' | 'assigneeId' | 'assignedById' | 'kind'>;

/** Still to do today: due today and not done (or excused). */
export const stillToDo = <T extends ReminderTask>(tasks: T[], today: string) => tasks.filter((t) => t.date === today && !isCleared(t));

/** Handed out by a person (a manager or admin), not made by the daily planner or for a review. */
export const handedOut = (t: ReminderTask) => t.assignedById !== null && t.assignedById !== t.assigneeId && t.kind !== 'review';

/** Should the streak warning go? Only with a streak to lose and something still to do. */
export function streakAtRisk(streak: number, tasksToday: ReminderTask[], today: string): boolean {
  return streak > 0 && stillToDo(tasksToday, today).length > 0;
}

// orgs/{orgId}/reminders/{uid}: what's been sent to whom (Cloud Functions only).
export const reminderStateSchema = z.object({
  /** The local day each was last sent. */
  morning: z.iso.date().nullable().default(null),
  /** When the last morning email went: tasks added after it are "new". */
  morningAt: timestamp.nullable().default(null),
  streak: z.iso.date().nullable().default(null),
  newToday: z.iso.date().nullable().default(null),
});
export type ReminderState = z.infer<typeof reminderStateSchema>;

// orgs/{orgId}/reminders/_company: the company's progress (Cloud Functions only).
export const COMPANY_REMINDER_DOC = '_company';
export const companyReminderStateSchema = z.object({
  /** New tasks are looked for from here on. */
  checkedAt: timestamp.nullable().default(null),
  /** Per project: the local day its morning and streak emails were done for everyone based there. */
  morning: z.record(z.string(), z.iso.date()).default({}),
  streak: z.record(z.string(), z.iso.date()).default({}),
});
export type CompanyReminderState = z.infer<typeof companyReminderStateSchema>;
