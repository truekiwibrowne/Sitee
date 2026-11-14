import { defineSecret } from 'firebase-functions/params';

// Email, through Resend's web API (plain fetch, no library). Used for replies to support
// tickets (docs/BACK_OF_HOUSE.md, step 3), and to tell our support inbox about each new ticket.
//
// Switched on by two settings:
// - MAIL_FROM in functions/.env.<project> (not secret), e.g. "Site Streak <help@yourdomain.com>".
//   Resend only sends from a domain you've verified with them; until then, its test address
//   onboarding@resend.dev can only send to the email on your Resend account.
// - The RESEND_API_KEY secret: `firebase functions:secrets:set RESEND_API_KEY` (in Secret
//   Manager, never in the repo).
// MAIL_REPLY_TO (optional) is where people's email replies go.
// MAIL_TICKETS_TO (optional) is our support inbox: each new ticket is emailed there, a few a day.
//
// The secret is only declared once MAIL_FROM is set: the deploy checks every declared secret
// exists, so until email is set up the functions deploy without it and replies stay in the app.
// The emulators never send.

export const resendKey = process.env.MAIL_FROM ? defineSecret('RESEND_API_KEY') : null;
/** Spread into a function's options when it sends email. */
export const withMail = resendKey ? { secrets: [resendKey] } : {};

export type Mail = { to: string; subject: string; text: string; /** Resend sends one email per key, so a retry can't double up. */ idempotencyKey: string };
export type MailResult = { status: 'sent' | 'failed' | 'skipped'; detail: string | null };
export type Mailer = (mail: Mail) => Promise<MailResult>;

export const resendMailer: Mailer = async (mail) => {
  if (process.env.FUNCTIONS_EMULATOR === 'true') return { status: 'skipped', detail: 'Running on the emulators: not sent.' };
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) return { status: 'skipped', detail: 'Email isn’t set up yet.' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': mail.idempotencyKey.slice(0, 256) },
      body: JSON.stringify({
        from,
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
        ...(process.env.MAIL_REPLY_TO ? { reply_to: process.env.MAIL_REPLY_TO } : {}),
      }),
    });
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { id?: string };
      return { status: 'sent', detail: body.id ? `Resend id ${body.id}` : null };
    }
    return { status: 'failed', detail: `${res.status}: ${(await res.text()).slice(0, 300)}` };
  } catch (err) {
    return { status: 'failed', detail: String(err).slice(0, 300) };
  }
};

const EXCERPT = 300;

/** The email for a reply to a support ticket. Plain text: it reads fine everywhere. */
export function ticketReplyEmail(ticket: { name: string; message: string }, reply: string) {
  const first = ticket.name.trim().split(/\s+/)[0] || 'there';
  const asked = ticket.message.length > EXCERPT ? `${ticket.message.slice(0, EXCERPT).trimEnd()}…` : ticket.message;
  return {
    subject: 'Site Streak: a reply about the problem you reported',
    text: [`Hi ${first},`, reply, 'The Site Streak team', `You reported:\n“${asked}”`, 'You can also read this in the Site Streak app, on Me → Help.'].join('\n\n'),
  };
}

const SEVERITY_SHORT = { blocking: 'Blocking', annoying: 'Annoying', idea: 'Idea' } as const;

/**
 * The heads-up to our own support inbox about a new ticket. Just enough to see what it is:
 * no email address or device details (they're in the back-of-house tool, which is where we reply,
 * so the reply is kept with the ticket and emailed from there).
 */
export function newTicketEmail(
  id: string,
  t: { name: string; orgId: string | null; orgName: string | null; roleLabel: string | null; message: string; severity: keyof typeof SEVERITY_SHORT; severityLabel: string; screen: string; screenshot: boolean },
  opsUrl = 'https://sitee-ops.web.app',
) {
  const who = t.name.trim() || 'Someone';
  const demo = t.orgId?.startsWith('demo-') === true;
  const where = [t.roleLabel, demo ? 'demo' : t.orgName ?? 'not in a company yet'].filter(Boolean).join(', ');
  const asked = t.message.length > 1000 ? `${t.message.slice(0, 1000).trimEnd()}…` : t.message;
  return {
    subject: `Help request (${SEVERITY_SHORT[t.severity]}): ${who.split(/\s+/)[0]}${demo ? ', demo' : t.orgName ? `, ${t.orgName}` : ''}`,
    text: [
      `${who} (${where}) asked for help:`,
      `“${asked}”`,
      [`How bad: ${t.severityLabel}`, `Screen: ${t.screen || 'not known'}`, `Screenshot: ${t.screenshot ? 'yes, in the tool' : 'no'}`].join('\n'),
      `Reply in the back-of-house tool, so it's kept with the ticket and emailed to them:\n${opsUrl}/tickets/${id}`,
    ].join('\n\n'),
  };
}
