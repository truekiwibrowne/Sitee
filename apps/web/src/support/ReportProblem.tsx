import { useState } from 'react';
import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';
import {
  paths,
  platformOf,
  SEVERITY_LABEL,
  SUPPORT_MESSAGE_MAX,
  SUPPORT_SEVERITIES,
  orgSchema,
  supportScreenshotPath,
  userSchema,
  type SupportContext,
  type SupportSeverity,
} from '@site-streak/shared';
import { db, storage } from '../lib/firebase';
import { useAuth } from '../auth/AuthProvider';
import { useDocData } from '../data/useFirestore';
import { compressPhoto } from '../report/compress';
import { Button } from '../ui/Button';
import { ErrorNote, inputClass } from '../ui/Field';
import { APP_VERSION, recentErrors } from './errorLog';

// "Report a problem": a short form; the app adds the details we need to look into it
// (packages/shared/src/support.ts). Works offline: the ticket goes when the phone is back online.

/** What they were looking at: the tab and the screen's heading. */
function currentScreen() {
  const tab = document.querySelector('nav [aria-current="page"]')?.textContent?.trim();
  const heading = document.querySelector('main h1, [role="dialog"] h1, h1')?.textContent?.trim();
  return [...new Set([tab, heading].filter(Boolean))].join(' · ').slice(0, 120) || 'Unknown';
}

/** `start` fills the form in, e.g. for asking to change the company name. */
export function ReportProblem({ onClose, start }: { onClose: () => void; start?: { message: string; severity: SupportSeverity } }) {
  const { user, claims } = useAuth();
  const { data: me } = useDocData(user && claims ? `${paths.users(claims.orgId)}/${user.uid}` : null, userSchema);
  const { data: org } = useDocData(claims ? paths.org(claims.orgId) : null, orgSchema);
  const name = me?.name ?? user?.displayName ?? '';
  const [screen] = useState(currentScreen);
  const [message, setMessage] = useState(start?.message ?? '');
  const [severity, setSeverity] = useState<SupportSeverity>(start?.severity ?? 'annoying');
  const [shot, setShot] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!user || !message.trim()) return;
    setSending(true);
    setError(null);
    const ticketRef = doc(collection(db, paths.supportTickets));
    const online = navigator.onLine;
    try {
      let screenshotPath: string | null = null;
      if (shot && online) {
        screenshotPath = supportScreenshotPath(user.uid, ticketRef.id);
        await uploadBytes(ref(storage, screenshotPath), await compressPhoto(shot), { contentType: 'image/jpeg' });
      }
      const context: SupportContext = {
        appVersion: APP_VERSION.slice(0, 60),
        platform: platformOf(navigator.userAgent),
        userAgent: navigator.userAgent.slice(0, 400),
        screen,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        online,
        language: navigator.language.slice(0, 20),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone.slice(0, 60),
        recentErrors: recentErrors(),
      };
      // Replies are emailed to this address: the rules only take the sign-in's own confirmed
      // email (or none), so the token decides, not what the app happens to show.
      const token = (await user.getIdTokenResult().catch(() => null))?.claims;
      const email = token?.email_verified === true && typeof token.email === 'string' ? token.email : '';
      const write = setDoc(ticketRef, {
        uid: user.uid,
        orgId: claims?.orgId ?? null,
        orgName: org?.name.slice(0, 80) ?? null,
        role: claims?.role ?? null,
        name: name.slice(0, 80),
        email,
        message: message.trim().slice(0, SUPPORT_MESSAGE_MAX),
        severity,
        screenshotPath,
        context,
        status: 'new',
        createdAt: serverTimestamp(),
      });
      // Offline, the write waits on the phone and goes when it's back online.
      if (online) await write;
      else void write.catch(() => undefined);
      setSent(online ? 'Thanks, we’ve got it. We’ll look into it and get back to you.' : 'Saved. It’ll be sent when you’re back online.');
    } catch (err) {
      console.error(err);
      setError('Couldn’t send it. Check your signal and try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Report a problem" className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40 sm:items-center">
      <div className="flex max-h-[90dvh] w-full max-w-[430px] flex-col gap-3 overflow-y-auto rounded-t-card border-2 border-card-line bg-cream p-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:rounded-card">
        <h2 className="text-2xl font-black">Report a problem</h2>
        {sent ? (
          <>
            <p role="status" className="font-bold text-teal-shadow">
              {sent}
            </p>
            <Button onClick={onClose}>Done</Button>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-1.5 text-sm">
              What happened?
              <textarea
                rows={5}
                maxLength={SUPPORT_MESSAGE_MAX}
                className={`${inputClass} py-2 text-base font-normal`}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="e.g. The report won’t send when I add a third photo."
              />
            </label>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1 text-sm">How bad is it?</legend>
              {SUPPORT_SEVERITIES.map((s) => (
                <label key={s} className={`flex min-h-11 items-center gap-3 rounded-btn border-2 px-3 font-bold ${severity === s ? 'border-ink bg-yellow/30' : 'border-card-line bg-white'}`}>
                  <input type="radio" name="severity" checked={severity === s} onChange={() => setSeverity(s)} className="size-5 accent-ink" />
                  {SEVERITY_LABEL[s]}
                </label>
              ))}
            </fieldset>
            <label className="flex flex-col gap-1.5 text-sm">
              A screenshot helps (optional)
              <input type="file" accept="image/*" onChange={(e) => setShot(e.target.files?.[0] ?? null)} className="text-sm" />
            </label>
            <p className="text-xs text-muted">
              We’ll also send which screen you were on ({screen}), your phone type and the app version, so we can find the problem. Nothing else.
            </p>
            <ErrorNote>{error}</ErrorNote>
            <div className="flex gap-2">
              <Button variant="ink" className="flex-1" disabled={sending || !message.trim()} onClick={() => void send()}>
                {sending ? 'Sending…' : 'Send'}
              </Button>
              <Button variant="ghost" disabled={sending} onClick={onClose}>
                Cancel
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
