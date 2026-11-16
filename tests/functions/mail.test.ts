import { describe, expect, it } from 'vitest';
import { escapeHtml, newTicketEmail, ticketReplyEmail } from '../../functions/src/mail.js';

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
});
