import { z } from 'zod';
import { id, timestamp } from './common.js';
import { roleSchema } from './people.js';

// Support tickets: anyone signed in can report a problem from inside the app. The app adds
// what we need to look into it (version, device, screen, recent errors). Tickets live
// outside every company (supportTickets/{id}) so the back-of-house tool can see them all;
// people can read only their own, and nobody can change one after sending it.

export const SUPPORT_SEVERITIES = ['blocking', 'annoying', 'idea'] as const;
export type SupportSeverity = (typeof SUPPORT_SEVERITIES)[number];
export const SEVERITY_LABEL: Record<SupportSeverity, string> = {
  blocking: 'I can’t do my work',
  annoying: 'Something’s wrong, but I can carry on',
  idea: 'An idea or a question',
};

export const SUPPORT_STATUSES = ['new', 'seen', 'fixed'] as const;
export const SUPPORT_MESSAGE_MAX = 2000;
/** Most recent errors sent with a ticket, and how long each can be. */
export const SUPPORT_ERRORS_MAX = 5;
export const SUPPORT_ERROR_LENGTH = 300;

export const supportContextSchema = z.object({
  /** e.g. "b08f042 · 2026-11-05". */
  appVersion: z.string().max(60),
  platform: z.enum(['ios', 'android', 'desktop', 'other']),
  userAgent: z.string().max(400),
  /** What they were looking at, e.g. "Assign · Assign a task". */
  screen: z.string().max(120),
  viewport: z.string().max(20),
  online: z.boolean(),
  language: z.string().max(20),
  timezone: z.string().max(60),
  recentErrors: z.array(z.string().max(SUPPORT_ERROR_LENGTH)).max(SUPPORT_ERRORS_MAX),
});
export type SupportContext = z.infer<typeof supportContextSchema>;

// supportTickets/{ticketId}
export const supportTicketSchema = z.object({
  uid: id,
  /** Null for someone not in a company yet. */
  orgId: z.string().nullable(),
  role: roleSchema.nullable(),
  /** So we can reply. */
  name: z.string().max(80),
  email: z.string().max(200),
  message: z.string().min(1).max(SUPPORT_MESSAGE_MAX),
  severity: z.enum(SUPPORT_SEVERITIES),
  /** support/{uid}/{ticketId}.jpg in Storage, if they added a screenshot. */
  screenshotPath: z.string().nullable(),
  context: supportContextSchema,
  /** Changed only by the back-of-house tool. */
  status: z.enum(SUPPORT_STATUSES),
  createdAt: timestamp,
});
export type SupportTicket = z.infer<typeof supportTicketSchema>;

/** The kind of device, from the browser's user agent. */
export function platformOf(userAgent: string): SupportContext['platform'] {
  if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/.test(userAgent) && /Mobile/.test(userAgent))) return 'ios';
  if (/Android/i.test(userAgent)) return 'android';
  if (/Windows|Macintosh|Linux|CrOS/i.test(userAgent)) return 'desktop';
  return 'other';
}

export const supportScreenshotPath = (uid: string, ticketId: string) => `support/${uid}/${ticketId}.jpg`;
