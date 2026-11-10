import { useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../lib/firebase';
import { messageOf } from '../admin/api';
import { useAuth } from './AuthProvider';
import { Button } from '../ui/Button';
import { ErrorNote, TextField } from '../ui/Field';

// Me → Delete my account (the App Store and Google Play require it). The deleteMyAccount function
// does the work (functions/src/account.ts): the sign-in, character, XP, streak, leaderboard places,
// devices and support tickets go; the company keeps the reports, photos and reviews, under the
// person's name. Someone alone in their company deletes the company too, after a second warning.

const callDelete = httpsCallable<{ deleteCompany?: boolean }, { deleted: 'account' | 'company' | 'demo' }>(functions, 'deleteMyAccount');

export function DeleteAccount() {
  const { claims, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** The server said they're alone in the company: deleting the account deletes it too. */
  const [wholeCompany, setWholeCompany] = useState(false);
  const [done, setDone] = useState(false);

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await callDelete(wholeCompany ? { deleteCompany: true } : {});
      setDone(true);
      // The sign-in is gone on the server; this clears it on the phone too.
      setTimeout(() => void signOut(), 1500);
    } catch (err) {
      const reason = (err as { details?: { reason?: string } }).details?.reason;
      if (reason === 'onlyMember') {
        setWholeCompany(true);
        setTyped('');
      }
      else setError(messageOf(err));
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 self-center text-sm font-bold text-coral-shadow underline">
        Delete my account
      </button>
    );
  }
  if (done) {
    return (
      <p role="status" className="rounded-card border-2 border-card-line bg-white p-4 font-bold">
        Your account is deleted. Signing you out…
      </p>
    );
  }

  return (
    <section className="flex flex-col gap-3 rounded-card border-2 border-coral bg-white p-4">
      <h2 className="text-lg font-black">Delete my account</h2>
      {claims?.demo ? (
        <p className="text-sm">This deletes your demo account and its sample company now, instead of after a day.</p>
      ) : (
        <>
          <p className="text-sm">
            <strong className="font-black">Deleted:</strong> your sign-in and email, your character and costumes, XP, streak, lunchboxes and trophies, your places on the leaderboards, your
            tasks still to do, and your help requests. This can’t be undone.
          </p>
          <p className="text-sm">
            <strong className="font-black">Kept by your company</strong> as its work records: the reports, photos and reviews you sent, with your name on them. Ask your company if you want those
            removed too.
          </p>
          <p className="text-sm text-muted">Reviews waiting for you go to the next person up on that project.</p>
        </>
      )}
      {wholeCompany && (
        <p className="rounded-btn bg-coral/15 p-3 text-sm font-bold text-coral-shadow">
          You’re the only person in your company, so this deletes the whole company too: its projects, forms, reports and photos. Type DELETE again and press the button to go ahead.
        </p>
      )}
      <TextField label="Type DELETE to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="characters" autoComplete="off" />
      <ErrorNote>{error}</ErrorNote>
      <div className="flex gap-2">
        <Button variant="ink" className="flex-1" disabled={busy || typed.trim().toUpperCase() !== 'DELETE'} onClick={() => void remove()}>
          {busy ? 'Deleting…' : wholeCompany ? 'Delete my account and company' : 'Delete my account'}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            setTyped('');
            setWholeCompany(false);
            setError('');
          }}
        >
          Cancel
        </Button>
      </div>
    </section>
  );
}
