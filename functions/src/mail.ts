import { defineSecret } from 'firebase-functions/params';
import { CHARACTER_INFO, nextMilestone, type CharacterId } from '@site-streak/shared';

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

/**
 * Invisible characters after the preview line. Without them the inbox preview carries on into the
 * email itself, starting with the logo's address ("[https://sitestreak.app/logo.png] Site Streak…").
 */
const PREVIEW_FILLER = '&#847;&zwnj;&nbsp;'.repeat(120);

function layout(o: { title: string; preheader: string; body: string; footer: string }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(o.title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg};">${escapeHtml(o.preheader)}${PREVIEW_FILLER}</div>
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

// Email reminders (packages/shared/src/reminders.ts, functions/src/reminders.ts): today's tasks in
// the morning, a streak warning before knock-off, and tasks for today handed out later. Written in
// the game's voice: the person's own guide character does the talking, with their streak, the XP
// up for grabs and the lunchboxes in chunky tiles. No emoji (house style); the fun is in the words.

export type ReminderLine = { title: string; project: string; due: string | null; xp: number; by?: string | null; day?: string | null };
export type ReminderWho = { name: string; avatar: CharacterId; streak: number };
/** Longer lists stop here, with "and N more". */
const REMINDER_LIST_MAX = 15;
const TEAL = '#2BB3A3';
const TEAL_SHADOW = '#17766C';
const CORAL_SHADOW = '#C2410C';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] || 'there';
const guideOf = (who: { avatar: CharacterId }) => CHARACTER_INFO[who.avatar]?.name ?? 'Brix';
const xpOf = (lines: ReminderLine[]) => lines.reduce((n, l) => n + l.xp, 0);

/** The same pick all day for a person (so a retry reads the same), different from day to day. */
function pick<T>(options: readonly T[], seed: string): T {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return options[h % options.length]!;
}

/** Finishing today reaches a streak milestone (7, 30, 100): a gold lunchbox. */
function milestoneLine(streak: number) {
  const next = nextMilestone(streak);
  return next !== null && next === streak + 1 ? `Finish today and you hit a ${next}-day streak. That’s a gold lunchbox.` : null;
}

const facts = (l: ReminderLine) => [l.project, l.day ? `due ${l.day}` : null, l.due ? `by ${l.due}` : null, l.by ? `from ${l.by}` : null].filter((x): x is string => !!x);
const lineText = (l: ReminderLine) => `- ${l.title}${l.xp ? ` (+${l.xp} XP)` : ''}: ${facts(l).join(', ')}`;

function linesText(lines: ReminderLine[]) {
  const shown = lines.slice(0, REMINDER_LIST_MAX).map(lineText);
  if (lines.length > REMINDER_LIST_MAX) shown.push(`…and ${lines.length - REMINDER_LIST_MAX} more`);
  return shown.join('\n');
}

/** The tasks as chunky stops on a path, each with its XP in a teal pill. */
function linesHtml(lines: ReminderLine[]) {
  const rows = lines.slice(0, REMINDER_LIST_MAX).map(
    (l) =>
      `<tr><td style="padding:0 0 10px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.white};border:2px solid ${C.line};border-bottom-width:4px;border-radius:14px;"><tr>` +
      `<td width="14" style="padding:12px 0 12px 12px;vertical-align:top;"><div style="width:14px;height:14px;border-radius:7px;background:${C.yellow};border-bottom:3px solid ${C.yellowShadow};"></div></td>` +
      `<td style="padding:10px 10px 10px 12px;${FONT}font-size:16px;line-height:22px;font-weight:900;color:${C.ink};">${escapeHtml(l.title)}<div style="font-size:14px;font-weight:600;color:${C.muted};">${escapeHtml(facts(l).join(' · '))}</div></td>` +
      (l.xp
        ? `<td align="right" style="padding:10px 12px 10px 0;vertical-align:middle;white-space:nowrap;"><span style="display:inline-block;background:${TEAL};border-bottom:3px solid ${TEAL_SHADOW};border-radius:999px;padding:4px 10px;${FONT}font-size:13px;font-weight:900;color:${C.white};">+${l.xp} XP</span></td>`
        : '') +
      `</tr></table></td></tr>`,
  );
  if (lines.length > REMINDER_LIST_MAX) rows.push(`<tr><td style="padding:0 0 12px;${FONT}font-size:15px;font-weight:700;color:${C.muted};">…and ${lines.length - REMINDER_LIST_MAX} more in the app</td></tr>`);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px;">${rows.join('')}</table>`;
}

/** Big number tiles across the top: streak, XP, tasks. */
function tilesHtml(tiles: { value: string; label: string; bg: string; shadow: string; ink: string }[]) {
  const cells = tiles
    .map(
      (t) =>
        `<td width="${Math.floor(100 / tiles.length)}%" style="padding:0 4px;vertical-align:top;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="background:${t.bg};border-bottom:4px solid ${t.shadow};border-radius:16px;padding:12px 6px;${FONT}color:${t.ink};"><div style="font-size:28px;line-height:32px;font-weight:900;">${escapeHtml(t.value)}</div><div style="font-size:12px;line-height:16px;font-weight:800;">${escapeHtml(t.label)}</div></td></tr></table></td>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;"><tr>${cells}</tr></table>`;
}

/** The guide character says it, in a speech bubble. */
function speechHtml(guide: string, line: string, edge = C.yellow) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;"><tr><td style="background:${C.bg};border:2px dashed ${edge};border-radius:16px;padding:12px 14px;${FONT}font-size:16px;line-height:23px;font-weight:700;color:${C.ink};"><span style="font-weight:900;">${escapeHtml(guide)}:</span> ${escapeHtml(line)}</td></tr></table>`;
}

const yellowTile = (value: string, label: string) => ({ value, label, bg: C.yellow, shadow: C.yellowShadow, ink: C.ink });
const tealTile = (value: string, label: string) => ({ value, label, bg: TEAL, shadow: TEAL_SHADOW, ink: C.white });
const coralTile = (value: string, label: string) => ({ value, label, bg: C.coral, shadow: CORAL_SHADOW, ink: C.white });
const plainTile = (value: string, label: string) => ({ value, label, bg: C.white, shadow: C.line, ink: C.ink });

const REMINDER_FOOTER_TEXT = 'You get this because email reminders are on in Site Streak. Turn them off in the app: Me → Email reminders.';
const reminderFooter = `You get this because email reminders are on in Site Streak. Turn them off in the app: <b>Me → Email reminders</b>.<br>Site Streak · <a href="https://sitestreak.app" style="color:${C.muted};">sitestreak.app</a>`;

const MORNING_SUBJECTS = [
  (first: string, n: number, xp: number) => `Boots on, ${first}: ${xp} XP on today’s path`,
  (first: string, n: number, xp: number) => `${first}, your path is laid out: ${plural(n, 'task')}, ${xp} XP`,
  (_first: string, n: number, xp: number) => `Rise and build: ${plural(n, 'task')} between you and ${xp} XP`,
  (first: string, _n: number, xp: number) => `Smoko’s a while off, ${first}. ${xp} XP is not.`,
];
const MORNING_LINES = [
  'Hard hat on, kettle on. Your path is ready to walk.',
  'Fresh slab, fresh day. Let’s put some XP in the bank before smoko.',
  'Finish a task four hours before it’s due and it’s worth a quarter more. Just saying.',
  'Two lunchboxes up for grabs today. Clear each half early and they come up gold.',
  'Measure twice, report once. I’ll be cheering from the path.',
];
const STREAK_SUBJECTS = [
  (first: string, s: number) => `Your ${s}-day streak is wobbling, ${first}`,
  (_first: string, s: number, left: number) => `Don’t let ${s} days crumble: ${plural(left, 'task')} to go`,
  (_first: string, s: number, _left: number, knockOff: string) => `${knockOff} knock-off. Your ${s}-day streak needs you.`,
];
const STREAK_LINES = [
  'Don’t leave me hanging! We’ve built this streak brick by brick.',
  'I’m biting my nails over here. Knock these off and we’re sweet.',
  'A streak is like scaffolding: much easier to keep up than to put back up.',
];
const NEW_LINES = ['Fresh off the truck. More XP for the taking.', 'Something new just landed on your path. Go get it.', 'Hot off the press. The early finisher gets the bonus.'];

/** The morning list: today's tasks, and what a manager added since the last one. */
export function morningEmail(who: ReminderWho, today: ReminderLine[], added: ReminderLine[], day: string, appUrl = APP_URL) {
  const first = firstNameOf(who.name);
  const guide = guideOf(who);
  const xp = xpOf(today);
  const subject = today.length > 0 ? pick(MORNING_SUBJECTS, `${day}${who.name}`)(first, today.length, xp) : `Fresh off the truck: ${plural(added.length, 'new task')} on your path`;
  const say =
    today.length > 0
      ? (milestoneLine(who.streak) ?? pick(MORNING_LINES, `${day}${who.name}m`))
      : 'Nothing due today, but your manager’s been busy. Here’s what’s coming.';
  const tiles = [
    ...(who.streak > 0 ? [yellowTile(String(who.streak), 'day streak')] : []),
    tealTile(String(xp), 'XP up for grabs'),
    plainTile(String(today.length), today.length === 1 ? 'task today' : 'tasks today'),
  ];
  const text = [`Morning ${first}!`, `${guide}: ${say}`];
  text.push([who.streak > 0 ? `Streak: ${who.streak} days` : null, `XP up for grabs today: ${xp}`].filter(Boolean).join(' · '));
  if (today.length > 0) text.push(`Today’s path:\n${linesText(today)}`);
  if (added.length > 0) text.push(`New since last time:\n${linesText(added)}`);
  text.push(`Open Site Streak: ${appUrl}`, REMINDER_FOOTER_TEXT);
  const body = [p(`Morning ${escapeHtml(first)}!`, 'font-size:20px;font-weight:900;'), speechHtml(guide, say)];
  if (today.length > 0) body.push(tilesHtml(tiles), p('Today’s path', 'font-weight:900;margin-bottom:10px;'), linesHtml(today));
  if (added.length > 0) body.push(p('New since last time', 'font-weight:900;margin-bottom:10px;'), linesHtml(added));
  body.push(button(appUrl, today.length > 0 ? 'Start my path' : 'Have a look'));
  return { subject, text: text.join('\n\n'), html: layout({ title: subject, preheader: `${guide}: ${say}`, body: body.join(''), footer: reminderFooter }) };
}

/** Two hours before knock-off: tasks left today and a streak to lose. */
export function streakEmail(who: ReminderWho & { freezes: number }, left: ReminderLine[], knockOff: string, day: string, appUrl = APP_URL) {
  const first = firstNameOf(who.name);
  const guide = guideOf(who);
  const subject = pick(STREAK_SUBJECTS, `${day}${who.name}s`)(first, who.streak, left.length, knockOff);
  const say = milestoneLine(who.streak) ? `${pick(STREAK_LINES, `${day}${who.name}`)} And day ${who.streak + 1} wins a gold lunchbox!` : pick(STREAK_LINES, `${day}${who.name}`);
  const freeze =
    who.freezes === 0
      ? 'No rain days left in the shed, so a miss sends your streak back to 0.'
      : who.freezes === 1
        ? 'If it all goes sideways, your one rain day will cover it. But then the shed’s empty.'
        : `If it all goes sideways, one of your ${who.freezes} rain days will cover it. Better to keep them for a real downpour.`;
  return {
    subject,
    text: [`${first}, your streak needs you!`, `${guide}: ${say}`, `Streak on the line: ${who.streak} days · ${plural(left.length, 'task')} left · knock-off ${knockOff}`, linesText(left), freeze, `Open Site Streak: ${appUrl}`, REMINDER_FOOTER_TEXT].join('\n\n'),
    html: layout({
      title: subject,
      preheader: `${guide}: ${say}`,
      body: [
        p(`${escapeHtml(first)}, your streak needs you!`, 'font-size:20px;font-weight:900;'),
        speechHtml(guide, say, C.coral),
        tilesHtml([coralTile(String(who.streak), 'day streak on the line'), plainTile(String(left.length), left.length === 1 ? 'task left' : 'tasks left'), yellowTile(knockOff, 'knock-off')]),
        linesHtml(left),
        p(escapeHtml(freeze), `color:${C.muted};font-size:15px;`),
        button(appUrl, 'Save my streak'),
      ].join(''),
      footer: reminderFooter,
    }),
  };
}

/** A task (or a few) for today handed out after the morning email went. */
export function newTodayEmail(who: ReminderWho, tasks: ReminderLine[], day: string, appUrl = APP_URL) {
  const first = firstNameOf(who.name);
  const guide = guideOf(who);
  const xp = xpOf(tasks);
  const only = tasks.length === 1 ? tasks[0]! : null;
  const subject = only ? `Fresh off the truck: ${only.title}${only.xp ? ` (+${only.xp} XP)` : ''}` : `Fresh off the truck: ${plural(tasks.length, 'new task')} for today`;
  const say = pick(NEW_LINES, `${day}${who.name}n`);
  return {
    subject,
    text: [`Heads up, ${first}!`, `${guide}: ${say}`, `New for today (+${xp} XP):\n${linesText(tasks)}`, `Open Site Streak: ${appUrl}`, REMINDER_FOOTER_TEXT].join('\n\n'),
    html: layout({
      title: subject,
      preheader: `${guide}: ${say}`,
      body: [
        p(`Heads up, ${escapeHtml(first)}!`, 'font-size:20px;font-weight:900;'),
        speechHtml(guide, say, TEAL),
        tilesHtml([tealTile(`+${xp}`, 'XP added today'), plainTile(String(tasks.length), tasks.length === 1 ? 'new task' : 'new tasks')]),
        linesHtml(tasks),
        button(appUrl, 'Go get it'),
      ].join(''),
      footer: reminderFooter,
    }),
  };
}
