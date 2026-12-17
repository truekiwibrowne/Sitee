import { beforeAll, describe, expect, it } from 'vitest';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { paths } from '@site-streak/shared';
import { ACCOUNT_EMAIL_GAP_MS, ACCOUNT_EMAILS_PER_ADDRESS_PER_DAY, accountEmailFor } from '../../functions/src/accountEmail.js';
import type { Mail, Mailer } from '../../functions/src/mail.js';

// Account emails from our own address (functions/src/accountEmail.ts): confirm your email and
// set a new password, with a per-address limit and Firebase's own email as the fallback.

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Run these inside the emulators: npm run test:emulators');
  process.env.GCLOUD_PROJECT ??= 'demo-site-streak';
  if (getApps().length === 0) initializeApp({ projectId: 'demo-site-streak' });
});

function recorder(status: 'sent' | 'failed' | 'skipped' = 'sent') {
  const sent: Mail[] = [];
  const mailer: Mailer = async (mail) => {
    sent.push(mail);
    return { status, detail: null };
  };
  return { sent, mailer };
}

const unique = () => `acct-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.test`;

describe('account emails', () => {
  it('sends the confirm link from us, then holds back a second tap within a minute', async () => {
    const email = unique();
    const user = await getAuth().createUser({ email, password: 'secret-123', displayName: 'Nia Otieno' });
    const { sent, mailer } = recorder();
    const now = new Date('2027-01-05T08:00:00Z');
    expect(await accountEmailFor('confirm', { uid: user.uid, email }, mailer, now)).toBe('sent');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(email);
    expect(sent[0]!.subject).toBe('Confirm your email for Site Streak');
    expect(sent[0]!.text).toContain('Hi Nia,');
    expect(sent[0]!.text).toContain('https://sitee-eeac7.web.app/account-action?mode=verifyEmail&oobCode=');
    await expect(accountEmailFor('confirm', { uid: user.uid, email }, mailer, new Date(now.getTime() + 10_000))).rejects.toThrow(/just sent you one/);
    expect(sent).toHaveLength(1);
    const log = await getFirestore().collection(paths.mailLog).where('to', '==', email).get();
    expect(log.docs.map((d) => d.get('kind'))).toEqual(['confirm']);
  });

  it('stops after a few a day per address', async () => {
    const email = unique();
    const user = await getAuth().createUser({ email, password: 'secret-123' });
    const { mailer } = recorder();
    const start = new Date('2027-01-06T01:00:00Z').getTime();
    for (let i = 0; i < ACCOUNT_EMAILS_PER_ADDRESS_PER_DAY; i++) {
      expect(await accountEmailFor('confirm', { uid: user.uid, email }, mailer, new Date(start + i * (ACCOUNT_EMAIL_GAP_MS + 1)))).toBe('sent');
    }
    await expect(accountEmailFor('confirm', { uid: user.uid, email }, mailer, new Date(start + 10 * ACCOUNT_EMAIL_GAP_MS))).rejects.toThrow(/a few today/);
  });

  it('says so when the email is already confirmed, and sends nothing', async () => {
    const email = unique();
    const user = await getAuth().createUser({ email, emailVerified: true });
    const { sent, mailer } = recorder();
    expect(await accountEmailFor('confirm', { uid: user.uid, email }, mailer, new Date('2027-01-05T09:00:00Z'))).toBe('already');
    expect(sent).toHaveLength(0);
  });

  it('password reset: sends a reset link, and never says whether an account exists', async () => {
    const email = unique();
    await getAuth().createUser({ email, password: 'secret-123' });
    const { sent, mailer } = recorder();
    expect(await accountEmailFor('reset', { email: email.toUpperCase() }, mailer, new Date('2027-01-05T10:00:00Z'))).toBe('sent');
    expect(sent[0]!.subject).toBe('Set a new Site Streak password');
    expect(sent[0]!.text).toContain('/account-action?mode=resetPassword&oobCode=');
    expect(await accountEmailFor('reset', { email: unique() }, mailer, new Date('2027-01-05T10:00:00Z'))).toBe('sent');
    expect(sent).toHaveLength(1);
  });

  it('falls back to Firebase’s own email when ours doesn’t go', async () => {
    const email = unique();
    const user = await getAuth().createUser({ email, password: 'secret-123' });
    const { mailer } = recorder('skipped');
    expect(await accountEmailFor('confirm', { uid: user.uid, email }, mailer, new Date('2027-01-05T11:00:00Z'))).toBe('fallback');
  });
});
