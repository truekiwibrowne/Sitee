import { useState } from 'react';
import { ROLE_LABEL, type Invite } from '@site-streak/shared';
import { useAuth } from '../auth/AuthProvider';

// People → Waiting to join → Send invite. Site Streak doesn't email invites yet (that needs the
// sitestreak.app domain, docs/PLAN.md), so the admin sends the invite themselves: the phone's
// share sheet, WhatsApp, a text message, or copied to paste anywhere. Nothing leaves the
// admin's device except through the app they pick.

/** Where people open Site Streak. Local builds point at themselves; the store apps at the live site. */
const APP_URL = /^https?:/.test(window.location.origin) ? window.location.origin : 'https://sitee-eeac7.web.app';

export function inviteMessage(invite: Pick<Invite, 'name' | 'email' | 'role' | 'orgName'>, from: string) {
  const first = invite.name.trim().split(/\s+/)[0];
  return [
    `Hi ${first}, you’re invited to join ${invite.orgName} on Site Streak as ${ROLE_LABEL[invite.role].toLowerCase()}.`,
    ``,
    `1. Open ${APP_URL}`,
    `2. Tap “New here? Create account” and sign up with this email: ${invite.email}`,
    `3. Open the confirmation link we email you (check junk too), then tap “Check for my invite”.`,
    ...(from ? [``, `– ${from}`] : []),
  ].join('\n');
}

export function ShareInvite({ invite }: { invite: Pick<Invite, 'name' | 'email' | 'role' | 'orgName'> }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = inviteMessage(invite, (user?.displayName ?? '').split(' ')[0] ?? '');
  const canShare = typeof navigator.share === 'function';

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const link = 'flex min-h-11 items-center rounded-btn border-2 border-card-line bg-white px-3 text-sm font-black';

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 shrink-0 text-sm font-black text-teal-shadow underline">
        Send invite
      </button>
    );
  }
  return (
    <div className="flex basis-full flex-col gap-2 rounded-btn bg-cream p-3">
      <p className="text-sm text-muted">Send {invite.name.trim().split(/\s+/)[0]} this so they know how to join:</p>
      <p className="whitespace-pre-line rounded-btn bg-white p-3 text-sm">{text}</p>
      <div className="flex flex-wrap gap-2">
        {canShare && (
          <button type="button" className={link} onClick={() => void navigator.share({ text }).catch(() => undefined)}>
            Share…
          </button>
        )}
        <a className={link} href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
          WhatsApp
        </a>
        <a className={link} href={`sms:?&body=${encodeURIComponent(text)}`}>
          Text message
        </a>
        <button type="button" className={link} onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className="min-h-11 px-2 text-sm font-bold text-muted underline" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
    </div>
  );
}
