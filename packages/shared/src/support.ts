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

/** `seen` is "looking into it". */
export const SUPPORT_STATUSES = ['new', 'seen', 'fixed', 'wontfix'] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
/** How the back-of-house tool names each status. */
export const STATUS_LABEL: Record<SupportStatus, string> = { new: 'New', seen: 'Looking into it', fixed: 'Fixed', wontfix: 'Won’t fix' };
/** How the person who sent it sees each status, in the app. */
export const STATUS_FOR_SENDER: Record<SupportStatus, string> = { new: 'Sent', seen: 'We’re looking at it', fixed: 'Fixed', wontfix: 'We won’t change this' };
export const SUPPORT_MESSAGE_MAX = 2000;
export const SUPPORT_REPLY_MAX = 2000;
/** Replies kept on one ticket. */
export const SUPPORT_REPLIES_MAX = 50;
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

/** A reply from the Site Streak team, written by the staffTicket Cloud Function. */
export const supportReplySchema = z.object({
  text: z.string().min(1).max(SUPPORT_REPLY_MAX),
  /** The staff member's uid, for our records. The app shows "Site Streak team". */
  by: z.string(),
  at: timestamp,
});
export type SupportReply = z.infer<typeof supportReplySchema>;

// supportTickets/{ticketId}
export const supportTicketSchema = z.object({
  uid: id,
  /** Null for someone not in a company yet. */
  orgId: z.string().nullable(),
  role: roleSchema.nullable(),
  /** The company's name as the app showed it, so the tool can show it without opening the company. */
  orgName: z.string().max(80).nullable().default(null),
  /** So we can reply. */
  name: z.string().max(80),
  email: z.string().max(200),
  message: z.string().min(1).max(SUPPORT_MESSAGE_MAX),
  severity: z.enum(SUPPORT_SEVERITIES),
  /** support/{uid}/{ticketId}.jpg in Storage, if they added a screenshot. */
  screenshotPath: z.string().nullable(),
  context: supportContextSchema,
  /** Changed only by the back-of-house tool (the staffTicket Cloud Function). */
  status: z.enum(SUPPORT_STATUSES),
  createdAt: timestamp,
  /**
   * The same problem as another ticket: the id of the first ticket about it (the group's
   * main ticket), or null. Set only by staffTicket.
   */
  linkedTo: z.string().nullable().default(null),
  replies: z.array(supportReplySchema).max(SUPPORT_REPLIES_MAX).default([]),
  /** A reply the sender hasn't seen yet. staffTicket sets it; the sender can only clear it. */
  unread: z.boolean().default(false),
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

/** What staff can do to a ticket, through the staffTicket Cloud Function. */
export const staffTicketInputSchema = z.discriminatedUnion('action', [
  /** On a main ticket, the whole group changes with it. */
  z.object({ action: z.literal('status'), id, status: z.enum(SUPPORT_STATUSES) }),
  /** The same problem: the oldest becomes the main ticket. Up to 20 at once. */
  z.object({ action: z.literal('link'), ids: z.array(id).min(2).max(20) }),
  z.object({ action: z.literal('unlink'), id }),
  /** `toAll`: also to every ticket in its group. */
  z.object({ action: z.literal('reply'), id, text: z.string().trim().min(1).max(SUPPORT_REPLY_MAX), toAll: z.boolean() }),
]);
export type StaffTicketInput = z.infer<typeof staffTicketInputSchema>;

/**
 * ops/mail/log/{id}: one line per email we tried to send, written by Cloud Functions so the
 * back-of-house tool can show whether a reply also went by email.
 */
export const mailLogSchema = z.object({
  /** ticketReply: our reply, to the sender. newTicket: the heads-up to our support inbox. */
  kind: z.enum(['ticketReply', 'newTicket']).default('ticketReply'),
  ticketId: z.string(),
  to: z.string(),
  /** sent; failed (the email service said no); skipped (no address, email not set up, or the emulators). */
  status: z.enum(['sent', 'failed', 'skipped']),
  detail: z.string().nullable(),
  at: timestamp,
});
export type MailLog = z.infer<typeof mailLogSchema>;
