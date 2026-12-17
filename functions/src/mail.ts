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

export type Mail = {
  to: string;
  subject: string;
  /** Always sent: some people read plain text only. */
  text: string;
  /** The branded version most mail apps show. */
  html?: string;
  /** Resend sends one email per key, so a retry can't double up. */
  idempotencyKey: string;
};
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
        ...(mail.html ? { html: mail.html } : {}),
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

// Branded emails: plain text plus HTML in the app's colours, with Brix. Email apps are fussy, so
// the HTML is tables and inline styles only, no web fonts needed (Nunito where the reader has it),
// and no images except the logo. Anything a person wrote is escaped.

/** Where the app lives, for the button in replies. Change with the app's own address. */
export const APP_URL = 'https://sitee-eeac7.web.app';
/** Brix, on the website (kept in apps/site/coming-soon and apps/site/public). */
const LOGO_URL = 'https://sitestreak.app/logo.png';
const C = { bg: '#FFF7E8', ink: '#24324A', muted: '#5A6478', yellow: '#FFC93C', yellowShadow: '#D69E00', coral: '#FF7A59', line: '#E6E1D6', white: '#FFFFFF' };
const FONT = "font-family:Nunito,'Segoe UI',Helvetica,Arial,sans-serif;";

export function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/** Escaped, with line breaks kept. */
const para = (s: string) => escapeHtml(s).replace(/\r?\n/g, '<br>');
const p = (inner: string, style = '') => `<p style="margin:0 0 16px;${FONT}font-size:16px;line-height:24px;font-weight:600;color:${C.ink};${style}">${inner}</p>`;

function button(href: string, label: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;"><tr><td style="background:${C.yellow};border-radius:14px;border-bottom:4px solid ${C.yellowShadow};"><a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 22px;${FONT}font-size:16px;font-weight:900;color:${C.ink};text-decoration:none;">${escapeHtml(label)}</a></td></tr></table>`;
}

/** What they wrote, in a cream box with a yellow edge. */
function quote(label: string, text: string) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr><td style="background:${C.bg};border-left:4px solid ${C.yellow};border-radius:10px;padding:12px 14px;${FONT}font-size:15px;line-height:22px;color:${C.ink};"><div style="font-weight:800;color:${C.muted};font-size:13px;margin-bottom:4px;">${escapeHtml(label)}</div><div style="font-weight:600;">${para(text)}</div></td></tr></table>`;
}

function layout(o: { title: string; preheader: string; body: string; footer: string }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(o.title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg};">${escapeHtml(o.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="padding:0 4px 14px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td><img src="${LOGO_URL}" width="44" height="44" alt="" style="display:block;border:0;border-radius:12px;"></td>
<td style="padding-left:10px;${FONT}font-size:21px;font-weight:900;color:${C.ink};">Site Streak</td>
</tr></table></td></tr>
<tr><td style="background:${C.white};border:2px solid ${C.line};border-bottom-width:5px;border-radius:20px;padding:24px 22px 8px;">${o.body}</td></tr>
<tr><td style="padding:16px 8px 0;${FONT}font-size:12px;line-height:18px;font-weight:600;color:${C.muted};text-align:center;">${o.footer}</td></tr>
</table></td></tr></table>
</body></html>`;
}

const EXCERPT = 300;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

/** The email for a reply to a support ticket. */
export function ticketReplyEmail(ticket: { name: string; message: string }, reply: string, appUrl = APP_URL) {
  const first = ticket.name.trim().split(/\s+/)[0] || 'there';
  const asked = cut(ticket.message, EXCERPT);
  const subject = 'Site Streak: a reply about the problem you reported';
  return {
    subject,
    text: [`Hi ${first},`, reply, 'The Site Streak team', `You reported:\n“${asked}”`, `You can also read this in the Site Streak app, on Me → Help: ${appUrl}`].join('\n\n'),
    html: layout({
      title: subject,
      preheader: cut(reply.replace(/\s+/g, ' '), 120),
      body: [
        p(`Hi ${escapeHtml(first)},`),
        p(para(reply)),
        p('The Site Streak team', `font-weight:800;`),
        quote('You reported', asked),
        p('You can also read this in the app, on <b>Me → Help</b>.', `color:${C.muted};font-size:15px;`),
        button(appUrl, 'Open Site Streak'),
      ].join(''),
      footer: 'You’re getting this because you asked for help in Site Streak. Reply to this email if you want to tell us more.<br>Site Streak · <a href="https://sitestreak.app" style="color:' + C.muted + ';">sitestreak.app</a>',
    }),
  };
}

const SEVERITY_SHORT = { blocking: 'Blocking', annoying: 'Annoying', idea: 'Idea' } as const;

/**
 * The heads-up to our own support inbox about a new ticket. Just enough to see what it is:
 * no email address or device details. It starts with the link to the ticket, because replying to
 * this email only reaches our own inbox: replies go from the back-of-house tool, which keeps
 * them with the ticket and emails them to the person.
 */
export function newTicketEmail(
  id: string,
  t: { name: string; orgId: string | null; orgName: string | null; roleLabel: string | null; message: string; severity: keyof typeof SEVERITY_SHORT; severityLabel: string; screen: string; screenshot: boolean },
  opsUrl = 'https://sitee-ops.web.app',
) {
  const who = t.name.trim() || 'Someone';
  const demo = t.orgId?.startsWith('demo-') === true;
  const where = [t.roleLabel, demo ? 'demo' : t.orgName ?? 'not in a company yet'].filter(Boolean).join(', ');
  const asked = cut(t.message, 1000);
  const link = `${opsUrl}/tickets/${id}`;
  const subject = `Help request (${SEVERITY_SHORT[t.severity]}): ${who.split(/\s+/)[0]}${demo ? ', demo' : t.orgName ? `, ${t.orgName}` : ''}`;
  const details: [string, string][] = [
    ['How bad', t.severityLabel],
    ['Screen', t.screen || 'not known'],
    ['Screenshot', t.screenshot ? 'yes, in the tool' : 'no'],
  ];
  return {
    subject,
    text: [
      `Don't reply to this email: it only comes back to our own inbox. Reply in back-of-house, so it's saved on the ticket and emailed to them:\n${link}`,
      `${who} (${where}) asked for help:`,
      `“${asked}”`,
      details.map(([k, v]) => `${k}: ${v}`).join('\n'),
    ].join('\n\n'),
    html: layout({
      title: subject,
      preheader: `${who}: ${cut(t.message.replace(/\s+/g, ' '), 100)}`,
      body: [
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;"><tr><td style="background:${C.bg};border:2px dashed ${C.coral};border-radius:12px;padding:10px 14px;${FONT}font-size:14px;line-height:20px;font-weight:700;color:${C.ink};"><b>Don’t reply to this email.</b> It only comes back to our own inbox. Reply in back-of-house, so it’s saved on the ticket and emailed to them.</td></tr></table>`,
        button(link, 'Open the ticket and reply'),
        p(`<b>${escapeHtml(who)}</b> <span style="color:${C.muted};">(${escapeHtml(where)})</span> asked for help:`, 'margin-bottom:10px;'),
        quote('They wrote', asked),
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">${details
          .map(([k, v]) => `<tr><td style="padding:2px 14px 2px 0;${FONT}font-size:14px;font-weight:800;color:${C.muted};vertical-align:top;">${escapeHtml(k)}</td><td style="padding:2px 0;${FONT}font-size:14px;font-weight:700;color:${C.ink};">${escapeHtml(v)}</td></tr>`)
          .join('')}</table>`,
      ].join(''),
      footer: 'Sent to the Site Streak support inbox for each new help request (up to 20 a day).',
    }),
  };
}

/**
 * The invite to join a company. Same steps as the message admins can share themselves
 * (apps/web/src/admin/ShareInvite.tsx): sign up with this email, confirm it, check for the invite.
 */
export function inviteEmail(
  invite: { name: string; email: string; orgName: string; roleLabel: string },
  from: string,
  appUrl = APP_URL,
) {
  const first = invite.name.trim().split(/\s+/)[0] || 'there';
  const by = from.trim().split(/\s+/)[0] || '';
  const role = invite.roleLabel.toLowerCase();
  const subject = `${by || invite.orgName} invited you to Site Streak`;
  const steps = [
    `Open ${appUrl}`,
    `Tap “New here? Create account” and sign up with this email: ${invite.email}`,
    'Open the confirmation link we email you (check junk too), then tap “Check for my invite”.',
  ];
  const stepsHtml = [
    'Open Site Streak with the button below.',
    `Tap <b>New here? Create account</b> and sign up with this email: <b>${escapeHtml(invite.email)}</b>`,
    'Open the confirmation link we email you (check junk too), then tap <b>Check for my invite</b>.',
  ];
  return {
    subject,
    text: [
      `Hi ${first},`,
      `${by ? `${by} invited you` : 'You’re invited'} to join ${invite.orgName} on Site Streak as ${role}.`,
      steps.map((s, i) => `${i + 1}. ${s}`).join('\n'),
      'The Site Streak team',
      'Not expecting this? You can ignore this email.',
    ].join('\n\n'),
    html: layout({
      title: subject,
      preheader: `Join ${invite.orgName} on Site Streak as ${role}.`,
      body: [
        p(`Hi ${escapeHtml(first)},`),
        p(`${by ? `${escapeHtml(by)} invited you` : 'You’re invited'} to join <b>${escapeHtml(invite.orgName)}</b> on Site Streak as ${escapeHtml(role)}.`),
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;">${stepsHtml
          .map((s, i) => `<tr><td style="padding:0 10px 10px 0;${FONT}font-size:16px;font-weight:900;color:${C.ink};vertical-align:top;">${i + 1}.</td><td style="padding:0 0 10px;${FONT}font-size:16px;line-height:24px;font-weight:600;color:${C.ink};">${s}</td></tr>`)
          .join('')}</table>`,
        button(appUrl, `Join ${invite.orgName}`),
      ].join(''),
      footer: `You’re getting this because someone at ${escapeHtml(invite.orgName)} invited ${escapeHtml(invite.email)} to Site Streak. Not expecting it? Ignore this email.<br>Site Streak · <a href="https://sitestreak.app" style="color:${C.muted};">sitestreak.app</a>`,
    }),
  };
}

/**
 * Account emails: confirming your email address (needed to join a company by invite) and
 * setting a new password. The link comes from Firebase Auth (functions/src/accountEmail.ts);
 * we send it from our own address so it looks like the rest of Site Streak and isn't junked.
 */
export function accountEmail(kind: 'confirm' | 'reset', who: { name: string; email: string }, link: string) {
  const first = who.name.trim().split(/\s+/)[0] || 'there';
  const confirm = kind === 'confirm';
  const subject = confirm ? 'Confirm your email for Site Streak' : 'Set a new Site Streak password';
  const lead = confirm
    ? `Tap the button to confirm ${who.email} is yours. Then go back to Site Streak and tap “Check for my invite”.`
    : `Someone (we hope you) asked to set a new password for ${who.email}. Tap the button to choose one.`;
  const leadHtml = confirm
    ? `Tap the button to confirm <b>${escapeHtml(who.email)}</b> is yours. Then go back to Site Streak and tap <b>Check for my invite</b>.`
    : `Someone (we hope you) asked to set a new password for <b>${escapeHtml(who.email)}</b>. Tap the button to choose one.`;
  const label = confirm ? 'Confirm my email' : 'Set a new password';
  const notYou = confirm ? 'Didn’t sign up for Site Streak? You can ignore this email.' : 'Didn’t ask for this? Ignore this email and your password stays the same.';
  return {
    subject,
    text: [`Hi ${first},`, lead, `${label}:\n${link}`, 'The Site Streak team', notYou].join('\n\n'),
    html: layout({
      title: subject,
      preheader: confirm ? 'One tap to confirm your email.' : 'Choose a new password.',
      body: [
        p(`Hi ${escapeHtml(first)},`),
        p(leadHtml),
        button(link, label),
        p(`Button not working? Copy this link into your browser:<br><a href="${escapeHtml(link)}" style="color:${C.muted};word-break:break-all;">${escapeHtml(link)}</a>`, `color:${C.muted};font-size:13px;line-height:19px;`),
      ].join(''),
      footer: `${notYou}<br>Site Streak · <a href="https://sitestreak.app" style="color:${C.muted};">sitestreak.app</a>`,
    }),
  };
}
