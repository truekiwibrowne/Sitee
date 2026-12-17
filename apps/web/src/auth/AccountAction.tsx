import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { applyActionCode, confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { Brix, type BrixMood } from '../ui/Brix';
import { Button } from '../ui/Button';
import { ErrorNote, TextField } from '../ui/Field';

// /account-action: where the links in our account emails land (functions/src/accountEmail.ts):
// confirming an email address, and setting a new password. Our own page in the app's look,
// instead of Firebase's plain one. Open to everyone, signed in or not.

export const ACCOUNT_ACTION_PATH = '/account-action';
export const isAccountActionPath = () => window.location.pathname.replace(/\/+$/, '') === ACCOUNT_ACTION_PATH;

// A confirm code works once; React runs effects twice while developing, so remember the answer.
const applied = new Map<string, Promise<void>>();
const applyOnce = (code: string) => {
  if (!applied.has(code)) applied.set(code, applyActionCode(auth, code));
  return applied.get(code)!;
};

function Shell({ mood, title, children }: { mood: BrixMood; title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[390px] flex-col gap-5 px-5 pt-[max(48px,env(safe-area-inset-top))] pb-10">
      <div className="flex flex-col items-center gap-2 text-center">
        <Brix mood={mood} size={110} />
        <h1 className="text-2xl font-black">{title}</h1>
      </div>
      <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">{children}</section>
    </main>
  );
}

const openApp = () => window.location.assign('/');
const linkProblem = (code: string) =>
  code.includes('expired') || code.includes('invalid-action-code')
    ? 'This link has expired or has already been used.'
    : code.includes('network-request-failed')
      ? 'No signal. Try again when you’re back online.'
      : 'Something went wrong with this link.';

function ConfirmEmail({ code }: { code: string }) {
  const [state, setState] = useState<'working' | 'done' | string>('working');
  useEffect(() => {
    applyOnce(code)
      .then(async () => {
        // Signed in on this device too: pick up the confirmed email straight away.
        await auth.currentUser?.reload().catch(() => undefined);
        setState('done');
      })
      .catch((err: { code?: string }) => setState(linkProblem(err.code ?? '')));
  }, [code]);

  if (state === 'working') return <Shell mood="idle" title="Confirming your email…"><p className="text-muted">One moment.</p></Shell>;
  if (state === 'done') {
    return (
      <Shell mood="cheer" title="Email confirmed!">
        <p className="text-muted">
          Go back to Site Streak and tap <strong className="font-black text-ink">Check for my invite</strong> to join your team.
        </p>
        <Button onClick={openApp}>Open Site Streak</Button>
      </Shell>
    );
  }
  return (
    <Shell mood="worried" title="That link didn’t work">
      <p className="text-muted">
        {state} If your email isn’t confirmed yet, open Site Streak and tap <strong className="font-black text-ink">Send the email again</strong>.
      </p>
      <Button variant="ghost" onClick={openApp}>
        Open Site Streak
      </Button>
    </Shell>
  );
}

function NewPassword({ code }: { code: string }) {
  const [email, setEmail] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    verifyPasswordResetCode(auth, code)
      .then(setEmail)
      .catch((err: { code?: string }) => setProblem(linkProblem(err.code ?? '')));
  }, [code]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (password !== again) return setError('The two passwords don’t match.');
    setBusy(true);
    setError('');
    try {
      await confirmPasswordReset(auth, code, password);
      setDone(true);
    } catch (err) {
      const c = (err as { code?: string }).code ?? '';
      setError(c.includes('weak-password') ? 'Pick a password with at least 6 characters.' : linkProblem(c));
    } finally {
      setBusy(false);
    }
  }

  if (problem) {
    return (
      <Shell mood="worried" title="That link didn’t work">
        <p className="text-muted">
          {problem} On the sign-in screen, tap <strong className="font-black text-ink">Forgot password?</strong> to get a new one.
        </p>
        <Button variant="ghost" onClick={openApp}>
          Open Site Streak
        </Button>
      </Shell>
    );
  }
  if (done) {
    return (
      <Shell mood="cheer" title="Password changed!">
        <p className="text-muted">Sign in to Site Streak with your new password.</p>
        <Button onClick={openApp}>Open Site Streak</Button>
      </Shell>
    );
  }
  if (email === null) return <Shell mood="idle" title="Checking your link…"><p className="text-muted">One moment.</p></Shell>;
  return (
    <Shell mood="idle" title="Set a new password">
      <p className="text-muted">
        For <strong className="font-black text-ink">{email}</strong>
      </p>
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3">
        <TextField label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <TextField label="Type it again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" disabled={busy || password.length < 6 || !again}>
          {busy ? 'Saving…' : 'Save my new password'}
        </Button>
      </form>
    </Shell>
  );
}

export function AccountAction() {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode');
  const code = params.get('oobCode') ?? '';
  useEffect(() => {
    document.title = 'Site Streak';
  }, []);
  if (code && mode === 'verifyEmail') return <ConfirmEmail code={code} />;
  if (code && mode === 'resetPassword') return <NewPassword code={code} />;
  return (
    <Shell mood="worried" title="That link didn’t work">
      <p className="text-muted">This link isn’t complete. Try opening it from the email again.</p>
      <Button variant="ghost" onClick={openApp}>
        Open Site Streak
      </Button>
    </Shell>
  );
}
