import { createHash } from 'node:crypto';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAuth, type UserRecord } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { isEmail, paths } from '@site-streak/shared';
import { signedInWithEmail } from './admin.js';
import { accountEmail, APP_URL, resendMailer, withMail, type Mailer } from './mail.js';

// Account emails from our own address (Resend, sitestreak.app) instead of Firebase's built-in
// ones from noreply@<project>.firebaseapp.com, which look unbranded and land in junk.
// Firebase Auth still makes the link; we only send it.
//
// Limits: one email a minute and a few a day per address, so tapping "Send" twice or a bot
// can't flood anyone, and a daily cap so these can't use up Resend's free 100 a day
// (shared with invites, support replies and ticket alerts).
// When we can't send it ourselves (email not set up, the emulators, over the day's cap, or Resend
// said no) the answer is 'fallback' and the app asks Firebase to send its own plain email instead.

export const ACCOUNT_EMAILS_PER_DAY = 30;
export const ACCOUNT_EMAIL_GAP_MS = 60_000;
export const ACCOUNT_EMAILS_PER_ADDRESS_PER_DAY = 5;

export type AccountEmailKind = 'confirm' | 'reset';
/** sent: on its way from us. already: the email is already confirmed. fallback: the app should ask Firebase to send it. */
export type AccountEmailStatus = 'sent' | 'already' | 'fallback';

const dayOf = (now: Date) => now.toISOString().slice(0, 10);

/** One email a minute, a few a day, per address and kind. Throws with a message people can read. */
async function throttle(kind: AccountEmailKind, email: string, now: Date) {
  const db = getFirestore();
  const key = createHash('sha256').update(`${kind}/${email}`).digest('hex').slice(0, 32);
  const ref = db.doc(`ops/mail/throttle/${key}`);
  const day = dayOf(now);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const lastAt = (snap.get('lastAt') as Timestamp | undefined)?.toMillis() ?? 0;
    const count = snap.get('day') === day ? ((snap.get('count') as number | undefined) ?? 0) : 0;
    if (now.getTime() - lastAt < ACCOUNT_EMAIL_GAP_MS) {
      throw new HttpsError('resource-exhausted', 'We just sent you one. Check your inbox and junk folder, or try again in a minute.');
    }
    if (count >= ACCOUNT_EMAILS_PER_ADDRESS_PER_DAY) {
      throw new HttpsError('resource-exhausted', 'We’ve sent you a few today already. Check your junk folder, or try again tomorrow.');
    }
    tx.set(ref, { kind, day, count: count + 1, lastAt: Timestamp.fromDate(now) });
  });
}

/** Counts one against the day's cap for account emails; false once it's used up. */
async function underDailyCap(now: Date) {
  const db = getFirestore();
  const ref = db.doc(`ops/mail/days/${dayOf(now)}`);
  return db.runTransaction(async (tx) => {
    const count = ((await tx.get(ref)).get('account') as number | undefined) ?? 0;
    if (count >= ACCOUNT_EMAILS_PER_DAY) return false;
    tx.set(ref, { account: count + 1 }, { merge: true });
    return true;
  });
}

async function findUser(target: { uid?: string; email: string }): Promise<UserRecord | null> {
  try {
    return target.uid ? await getAuth().getUser(target.uid) : await getAuth().getUserByEmail(target.email);
  } catch (err) {
    if ((err as { code?: string }).code === 'auth/user-not-found') return null;
    throw err;
  }
}

export async function accountEmailFor(
  kind: AccountEmailKind,
  target: { uid?: string; email: string },
  mailer: Mailer = resendMailer,
  now = new Date(),
): Promise<AccountEmailStatus> {
  const email = target.email.trim().toLowerCase();
  await throttle(kind, email, now);
  const user = await findUser(target);
  // No account with that email: say it's sent anyway, so nobody can test which emails have accounts.
  if (!user?.email) return 'sent';
  if (kind === 'confirm' && user.emailVerified) return 'already';
  if (!(await underDailyCap(now))) return 'fallback';

  const settings = { url: APP_URL };
  let link: string;
  try {
    link = kind === 'confirm' ? await getAuth().generateEmailVerificationLink(user.email, settings) : await getAuth().generatePasswordResetLink(user.email, settings);
  } catch (err) {
    console.error(`Couldn't make the ${kind} link`, err);
    return 'fallback';
  }
  link = appActionLink(link);
  const result = await mailer({
    to: user.email,
    ...accountEmail(kind, { name: user.displayName ?? '', email: user.email }, link),
    idempotencyKey: `${kind}-${user.uid}-${now.getTime()}`,
  });
  await getFirestore()
    .collection(paths.mailLog)
    .add({ kind, to: user.email, status: result.status, detail: result.detail, at: Timestamp.fromDate(now) })
    .catch(() => undefined);
  return result.status === 'sent' ? 'sent' : 'fallback';
}

/**
 * Firebase's link opens its own plain page on <project>.firebaseapp.com. Point it at our page in
 * the app instead (apps/web/src/auth/AccountAction.tsx), keeping the code it needs.
 */
export function appActionLink(firebaseLink: string, appUrl = APP_URL) {
  const from = new URL(firebaseLink).searchParams;
  const to = new URL('/account-action', appUrl);
  for (const key of ['mode', 'oobCode', 'lang']) {
    const v = from.get(key);
    if (v) to.searchParams.set(key, v);
  }
  return to.toString();
}

/** Signed in with an email and password: send me the link that confirms my email. */
export const sendConfirmEmail = onCall(withMail, async (request) => {
  const me = signedInWithEmail(request);
  if (me.verified) return { status: 'already' satisfies AccountEmailStatus };
  return { status: await accountEmailFor('confirm', { uid: me.uid, email: me.email }) };
});

/** Forgot password: send a link to set a new one. Works signed out; never says whether the account exists. */
export const sendPasswordReset = onCall(withMail, async (request) => {
  const email = String((request.data as { email?: unknown } | null)?.email ?? '').trim().toLowerCase();
  if (!isEmail(email)) throw new HttpsError('invalid-argument', 'That email address doesn’t look right.');
  return { status: await accountEmailFor('reset', { email }) };
});
