import { describe, expect, it } from 'vitest';
import { accountEmail, escapeHtml, inviteEmail, newTicketEmail, ticketReplyEmail } from '../../functions/src/mail.js';

// The branded emails (functions/src/mail.ts). No emulators needed.

const ticket = {
  name: 'Grace <b>Foreman</b>',
  orgId: 'org-1',
  orgName: 'Acme & Sons',
  roleLabel: 'Foreman',
  message: 'The camera <script>alert(1)</script> won’t open\nat all',
  severity: 'blocking' as const,
  severityLabel: 'I can’t do my work',
  screen: 'Today',
  screenshot: false,
};

describe('branded emails', () => {
  it('escapes everything a person wrote', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    const alert = newTicketEmail('t1', ticket);
    expect(alert.html).not.toContain('<script>');
    expect(alert.html).toContain('&lt;script&gt;');
    expect(alert.html).toContain('Grace &lt;b&gt;Foreman&lt;/b&gt;');
    expect(alert.html).toContain('Acme &amp; Sons');
    expect(alert.html).toContain('won’t open<br>at all');
    const reply = ticketReplyEmail({ name: 'Grace', message: ticket.message }, 'Fixed <i>now</i>\nThanks');
    expect(reply.html).toContain('Fixed &lt;i&gt;now&lt;/i&gt;<br>Thanks');
    expect(reply.html).not.toContain('<script>');
  });

  it('puts "don’t reply here" and the ticket link first in the alert', () => {
    const { text, html } = newTicketEmail('t1', ticket);
    expect(text.startsWith('Don\'t reply to this email')).toBe(true);
    expect(text.indexOf('https://sitee-ops.web.app/tickets/t1')).toBeLessThan(text.indexOf('asked for help'));
    expect(html.indexOf('Don’t reply to this email')).toBeLessThan(html.indexOf('asked for help'));
    expect(html.indexOf('href="https://sitee-ops.web.app/tickets/t1"')).toBeLessThan(html.indexOf('asked for help'));
  });

  it('gives replies Brix, the reply, what they reported and a button to the app', () => {
    const { text, html } = ticketReplyEmail({ name: 'Grace Foreman', message: 'Camera' }, 'On it.');
    expect(text).toContain('Hi Grace,\n\nOn it.');
    expect(html).toContain('https://sitestreak.app/logo.png');
    expect(html).toContain('Hi Grace,');
    expect(html).toContain('You reported');
    expect(html).toContain('href="https://sitee-eeac7.web.app"');
  });

  it('invites: who invited them, the company, the role, the steps and a button, all escaped', () => {
    const invite = { name: 'Nia <b>Otieno</b>', email: 'nia@x.test', orgName: 'Acme & Sons', roleLabel: 'Site manager' };
    const { subject, text, html } = inviteEmail(invite, 'Sam Admin', 'https://app.test');
    expect(subject).toBe('Sam invited you to Site Streak');
    expect(text).toContain('Sam invited you to join Acme & Sons on Site Streak as site manager.');
    expect(text).toContain('1. Open https://app.test');
    expect(text).toContain('sign up with this email: nia@x.test');
    expect(text).toContain('Check for my invite');
    expect(html).toContain('Acme &amp; Sons');
    expect(html).not.toContain('<b>Otieno</b>');
    expect(html).toContain('href="https://app.test"');
    // No inviter name: the company stands in.
    expect(inviteEmail(invite, '  ').subject).toBe('Acme & Sons invited you to Site Streak');
  });

  it('account emails: a button and the link written out, all escaped', () => {
    const link = 'https://sitee-eeac7.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=abc';
    const c = accountEmail('confirm', { name: 'Nia <b>Otieno</b>', email: 'nia@x.test' }, link);
    expect(c.subject).toBe('Confirm your email for Site Streak');
    expect(c.text).toContain('Hi Nia,');
    expect(c.text).toContain(link);
    expect(c.text).toContain('Check for my invite');
    expect(c.html).toContain('href="https://sitee-eeac7.firebaseapp.com/__/auth/action?mode=verifyEmail&amp;oobCode=abc"');
    expect(c.html).toContain('Confirm my email');
    expect(c.html).not.toContain('<b>Otieno</b>');
    const r = accountEmail('reset', { name: '', email: 'nia@x.test' }, link);
    expect(r.subject).toBe('Set a new Site Streak password');
    expect(r.text).toContain('Hi there,');
    expect(r.html).toContain('Set a new password');
  });
});

describe('account email links', () => {
  it('open our own page in the app, with just the code it needs', async () => {
    const { appActionLink } = await import('../../functions/src/accountEmail.js');
    expect(appActionLink('https://sitee-eeac7.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=a-b_c&apiKey=k&continueUrl=x&lang=en', 'https://app.test')).toBe(
      'https://app.test/account-action?mode=verifyEmail&oobCode=a-b_c&lang=en',
    );
  });
});
