import { z } from 'zod';
import { id, timestamp } from './common.js';
import type { Answers, TemplateField } from './templates.js';

// Sending reports on to other programs (design: docs/INTEGRATIONS.md). Procore first: a form
// can be sent to the project's Daily Log as a Notes entry (every answer, with the photos) and,
// when the form has the numbers, a Manpower entry. Only Cloud Functions talk to Procore.

/** When a report is sent on: as soon as it's sent, or once it's been reviewed. */
export const SEND_WHEN = ['sent', 'reviewed'] as const;

/** Procore Daily Log fields a number question can fill. Everything else goes in the notes. */
export const PROCORE_MANPOWER_FIELDS = ['workers', 'hours'] as const;
export type ProcoreManpowerField = (typeof PROCORE_MANPOWER_FIELDS)[number];

/** On a form: send its reports to Procore's Daily Log. `fields`: question id → Manpower field. */
export const procoreSendSchema = z.object({
  target: z.literal('dailyLog'),
  when: z.enum(SEND_WHEN),
  fields: z.record(z.string(), z.enum(PROCORE_MANPOWER_FIELDS)),
});
export type ProcoreSend = z.infer<typeof procoreSendSchema>;

// orgs/{orgId}/connections/procore — the company's Procore account. Linked by a Cloud Function
// after the admin signs in with Procore (which proves the account is theirs); the admin then
// matches each Site Streak project to a Procore project.
export const procoreConnectionSchema = z.object({
  companyId: z.number().int().positive(),
  companyName: z.string(),
  linkedAt: timestamp,
  linkedById: id,
  /** Site Streak project id → Procore project id. */
  projects: z.record(z.string(), z.number().int().positive()).default({}),
});
export type ProcoreConnection = z.infer<typeof procoreConnectionSchema>;

// orgs/{orgId}/connections/procoreChoices — after signing in with a Procore login that belongs
// to several companies: which ones, for the admin to pick theirs (chooseProcoreCompany).
export const procoreChoicesSchema = z.object({
  companies: z.array(z.object({ id: z.number().int().positive(), name: z.string() })),
  expiresAt: timestamp,
});

// orgs/{orgId}/outbox/{submissionId}_procore — a report waiting to be sent on, or sent.
export const OUTBOX_STATUSES = ['pending', 'sent', 'failed'] as const;
export const outboxSchema = z.object({
  target: z.literal('procore'),
  submissionId: id,
  /** For the admin's send log, e.g. "Daily site report · Block A · 4 Nov · Grace Foreman". */
  label: z.string().default(''),
  status: z.enum(OUTBOX_STATUSES),
  attempts: z.number().int().nonnegative(),
  /** When to try again (the hourly job wakes it). */
  nextAttemptAt: timestamp.nullable(),
  lastError: z.string().nullable(),
  /** What's been created in the other program so far, e.g. { notes: 123, manpower: 456 }, so a retry doesn't repeat it. */
  parts: z.record(z.string(), z.number()),
  /** Bumped to make the sender try again. */
  wake: z.number().int().nonnegative(),
  createdAt: timestamp,
  sentAt: timestamp.nullable(),
});
export type OutboxJob = z.infer<typeof outboxSchema>;

/** Waits between tries, then it's marked failed (about 3 days in all). */
export const SEND_RETRY_MINUTES = [5, 15, 60, 180, 360, 720, 1440, 1440] as const;

function answerText(field: TemplateField, value: Answers[string] | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (field.type === 'photo') return null; // Photos go as attachments.
  if (field.type === 'earnedValue') return null; // Progress per package stays in Site Streak.
  if (field.type === 'number') return `${value}${field.unit ? ` ${field.unit}` : ''}`;
  return String(value);
}

export type DailyLogEntries = {
  /** The Notes entry: a heading, then every answer not used for Manpower. */
  notes: string;
  manpower: { num_workers?: number; num_hours?: string } | null;
};

/** What a report becomes in Procore's Daily Log. */
export function dailyLogEntries(
  report: { formName: string; zoneName: string | null; authorName: string; stars: number | null },
  fields: TemplateField[],
  answers: Answers,
  send: Pick<ProcoreSend, 'fields'>,
): DailyLogEntries {
  const manpower: { num_workers?: number; num_hours?: string } = {};
  const lines: string[] = [];
  for (const f of fields) {
    const target = send.fields[f.id];
    const value = answers[f.id];
    if (target && f.type === 'number' && typeof value === 'number') {
      if (target === 'workers') manpower.num_workers = Math.round(value);
      else manpower.num_hours = String(value);
      continue;
    }
    const text = answerText(f, value);
    if (text !== null) lines.push(`${f.label}: ${text}`);
  }
  const heading = [report.formName, report.zoneName, `by ${report.authorName}`, report.stars ? `reviewed ${report.stars}★` : null].filter(Boolean).join(' · ');
  return {
    notes: [`${heading} (from Site Streak)`, ...lines].join('\n'),
    manpower: Object.keys(manpower).length ? manpower : null,
  };
}
