import { sendEmailVerification, sendPasswordResetEmail, type User } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '../lib/firebase';
import { messageOf } from '../admin/api';

// Account emails go from our own address (functions/src/accountEmail.ts). When the server can't
// send one (email not set up, the emulators, over the day's cap) it says 'fallback' and we ask
// Firebase to send its own plain email instead.

type Status = 'sent' | 'already' | 'fallback';
const sendConfirmEmail = httpsCallable<void, { status: Status }>(functions, 'sendConfirmEmail');
const sendPasswordReset = httpsCallable<{ email: string }, { status: Status }>(functions, 'sendPasswordReset');

/** Emails the link that confirms this account's email. 'already' if it's confirmed. */
export async function sendConfirmation(user: User): Promise<Status> {
  const { data } = await sendConfirmEmail();
  if (data.status === 'fallback') await sendEmailVerification(user);
  return data.status;
}

/** Emails a link to set a new password. */
export async function sendReset(email: string): Promise<void> {
  const { data } = await sendPasswordReset({ email });
  if (data.status === 'fallback') await sendPasswordResetEmail(auth, email);
}

/** Readable message for a failed send, including Firebase's own limit on its fallback email. */
export function accountEmailError(err: unknown): string {
  const code = (err as { code?: string }).code ?? '';
  if (code.includes('too-many-requests')) return 'We just sent you one. Check your inbox and junk folder, or try again in a few minutes.';
  if (code.includes('network-request-failed')) return 'No signal. Try again when you’re back online.';
  return messageOf(err);
}
