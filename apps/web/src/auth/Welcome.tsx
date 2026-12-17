import { useState, type FormEvent } from 'react';
import { ROLE_LABEL, ROLE_LADDER, SOLO_MIN_AGE, type WorkRole } from '@site-streak/shared';
import { claimInvite, createCompany, createSoloDiary, messageOf, refreshClaims } from '../admin/api';
import { auth } from '../lib/firebase';
import { Brix } from '../ui/Brix';
import { Button } from '../ui/Button';
import { Check, ErrorNote, Select, TextField } from '../ui/Field';
import { accountEmailError, sendConfirmation } from './accountEmail';
import { useAuth } from './AuthProvider';

/** Signed in, but not in a company yet: claim an invite, set up a new company, or play on your own (a personal site diary). */
export function Welcome() {
  const { user, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Set when there's no invite, which usually means they're the first from their company. */
  const [noInvite, setNoInvite] = useState(false);
  const [needsVerify, setNeedsVerify] = useState(false);
  const [verifySent, setVerifySent] = useState<'sent' | 'already' | null>(null);
  const [sending, setSending] = useState(false);
  const [setup, setSetup] = useState(false);
  const [companyName, setCompanyName] = useState('');
  // Null until edited, so it picks up the account name even if that arrives a moment late.
  const [editedName, setYourName] = useState<string | null>(null);
  // "Just me": a personal site diary, a company of one (docs/SOLO_PLAY.md).
  const [solo, setSolo] = useState(false);
  const [editedFirst, setFirstName] = useState<string | null>(null);
  const [soloRole, setSoloRole] = useState<WorkRole>('foreman');
  const [over16, setOver16] = useState(false);

  if (!user) return null;
  const firstName = (user.displayName ?? '').split(' ')[0];
  const yourName = editedName ?? user.displayName ?? '';
  const soloFirst = editedFirst ?? firstName ?? '';

  async function checkInvite() {
    setBusy(true);
    setError('');
    setNoInvite(false);
    try {
      // A just-verified email only shows up in the token after a reload.
      await user!.reload();
      await auth.currentUser?.getIdToken(true);
      await claimInvite();
      await refreshClaims();
    } catch (err) {
      if ((err as { details?: { reason?: string } }).details?.reason === 'unverified') {
        setNeedsVerify(true);
        setError('');
      } else if ((err as { code?: string }).code === 'functions/not-found') {
        setNoInvite(true);
        setSetup(true);
      } else {
        setError(messageOf(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function sendVerify() {
    setError('');
    setSending(true);
    try {
      setVerifySent((await sendConfirmation(user!)) === 'already' ? 'already' : 'sent');
    } catch (err) {
      setError(accountEmailError(err));
    } finally {
      setSending(false);
    }
  }

  async function makeCompany(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await createCompany({ companyName: companyName.trim(), yourName: yourName.trim() });
      await refreshClaims();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  async function makeDiary(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      await createSoloDiary({ firstName: soloFirst.trim(), role: soloRole, timeZone, over16 });
      await refreshClaims();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-[390px] flex-col gap-5 px-5 pt-[max(40px,env(safe-area-inset-top))] pb-10">
      <div className="flex flex-col items-center gap-2 text-center">
        <Brix size={100} />
        <h1 className="text-2xl font-black">Welcome{firstName ? `, ${firstName}` : ''}!</h1>
      </div>

      <section className={`flex flex-col gap-3 rounded-card border-2 bg-white p-4 ${setup ? 'border-yellow' : 'border-card-line'}`}>
        <h2 className="text-lg font-black">First from your company?</h2>
        <p className="text-muted">Create your company. You’ll be its admin: you add projects, zones and forms, and invite your team by email.</p>
        {noInvite && (
          <p role="status" className="rounded-btn bg-cream p-3 font-bold">
            There’s no invite for {user.email} yet. If nobody from your company uses Site Streak yet, create it here.
          </p>
        )}
        {setup ? (
          <form onSubmit={(e) => void makeCompany(e)} className="flex flex-col gap-3">
            <TextField label="Company name" value={companyName} onChange={(e) => setCompanyName(e.target.value)} autoComplete="organization" />
            <TextField label="Your name" value={yourName} onChange={(e) => setYourName(e.target.value)} autoComplete="name" />
            <Button type="submit" variant="ink" disabled={busy || !companyName.trim() || !yourName.trim()}>
              {busy ? 'Setting up…' : 'Create company'}
            </Button>
          </form>
        ) : (
          <Button onClick={() => setSetup(true)}>Create my company</Button>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
        <h2 className="text-lg font-black">Joining your team?</h2>
        <p className="text-muted">
          Ask your company admin to invite <strong className="font-black text-ink">{user.email}</strong>, then tap below.
        </p>
        {needsVerify && (
          <div className="flex flex-col gap-2 rounded-btn bg-cream p-3">
            <p className="font-bold">First, confirm this email is yours.</p>
            {verifySent === 'already' ? (
              <p className="text-sm text-muted">It’s already confirmed. Tap “Check for my invite”.</p>
            ) : verifySent ? (
              <p className="text-sm text-muted">Sent. Open the link in the email from Site Streak (check junk too), then tap “Check for my invite”.</p>
            ) : (
              <>
                <p className="text-sm text-muted">We emailed you a link when you signed up. Open it (check your junk folder too), then tap “Check for my invite”.</p>
                <Button variant="ghost" caps={false} disabled={sending} onClick={() => void sendVerify()}>
                  {sending ? 'Sending…' : 'Send the email again'}
                </Button>
              </>
            )}
          </div>
        )}
        <Button variant="ghost" onClick={() => void checkInvite()} disabled={busy}>
          {busy && !setup ? 'Checking…' : 'Check for my invite'}
        </Button>
      </section>

      <section className={`flex flex-col gap-3 rounded-card border-2 bg-white p-4 ${solo ? 'border-yellow' : 'border-card-line'}`}>
        <h2 className="text-lg font-black">Company not on Site Streak?</h2>
        <p className="text-muted">Play on your own: keep a daily site diary, earn XP, keep your streak and climb the open leaderboards. Free.</p>
        {solo ? (
          <form onSubmit={(e) => void makeDiary(e)} className="flex flex-col gap-3">
            <TextField label="Your first name" value={soloFirst} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" />
            <Select label="Your role" value={soloRole} options={ROLE_LADDER.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} onChange={setSoloRole} />
            <Check checked={over16} onChange={setOver16}>
              I’m {SOLO_MIN_AGE} or over
            </Check>
            <p className="text-sm text-muted">Check your employer is happy for you to record site details and photos in your own app.</p>
            <Button type="submit" variant="ink" disabled={busy || !soloFirst.trim() || !over16}>
              {busy ? 'Setting up…' : 'Start my site diary'}
            </Button>
          </form>
        ) : (
          <Button variant="ghost" onClick={() => setSolo(true)}>
            Just me
          </Button>
        )}
      </section>

      <ErrorNote>{error}</ErrorNote>

      <Button variant="ghost" onClick={signOut}>
        Sign out
      </Button>
    </main>
  );
}
