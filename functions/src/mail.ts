import { defineSecret } from 'firebase-functions/params';

// Email, through Resend's web API (plain fetch, no library). Used for replies to support
// tickets (docs/BACK_OF_HOUSE.md, step 3).
//
// Switched on by two settings:
// - MAIL_FROM in functions/.env.<project> (not secret), e.g. "Site Streak <help@yourdomain.com>".
//   Resend only sends from a domain you've verified with them; until then, its test address
//   onboarding@resend.dev can only send to the email on your Resend account.
// - The RESEND_API_KEY secret: `firebase functions:secrets:set RESEND_API_KEY` (in Secret
//   Manager, never in the repo).
// MAIL_REPLY_TO (optional) is where people's email replies go.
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
