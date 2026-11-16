import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { SERVICES_PATH, STARTER_SERVICES } from '@site-streak/shared';
import { staffServiceFor } from '../../functions/src/services.js';

// The back-of-house Accounts page (functions/src/services.ts): staff add, edit and remove the
// services Site Streak runs on. Never secrets.

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run these inside the emulators: npm run test:emulators');
  process.env.GCLOUD_PROJECT ??= 'demo-site-streak';
  if (getApps().length === 0) initializeApp({ projectId: 'demo-site-streak' });
  await clear();
});
afterAll(clear);

async function clear() {
  const snap = await getFirestore().collection(SERVICES_PATH).get();
  await Promise.all(snap.docs.map((d) => d.ref.delete()));
}

const fields = { service: 'Test service', usedFor: 'Testing', signIn: 'me@example.test', consoleUrl: 'https://example.test/', plan: 'Free', renews: '2027-01-31', twoFactor: '', notes: '' };

describe('staffService', () => {
  it('adds the starters once, never over what was filled in', async () => {
    expect(await staffServiceFor('staff-1', { action: 'addStarters' })).toEqual({ added: STARTER_SERVICES.length });
    await staffServiceFor('staff-1', { action: 'save', id: 'resend', fields: { ...STARTER_SERVICES.find((s) => s.id === 'resend')!.fields, signIn: 'me@example.test' } });
    await staffServiceFor('staff-1', { action: 'delete', id: 'github' });
    expect(await staffServiceFor('staff-1', { action: 'addStarters' })).toEqual({ added: 1 });
    const resend = await getFirestore().collection(SERVICES_PATH).doc('resend').get();
    expect(resend.get('signIn')).toBe('me@example.test');
  });

  it('adds, edits and removes an entry', async () => {
    const { id } = (await staffServiceFor('staff-1', { action: 'save', fields })) as { id: string };
    const ref = getFirestore().collection(SERVICES_PATH).doc(id);
    expect((await ref.get()).get('updatedBy')).toBe('staff-1');

    await staffServiceFor('staff-2', { action: 'save', id, fields: { ...fields, plan: 'US$5 a month' } });
    expect((await ref.get()).data()).toMatchObject({ plan: 'US$5 a month', updatedBy: 'staff-2', signIn: 'me@example.test' });

    await staffServiceFor('staff-1', { action: 'delete', id });
    expect((await ref.get()).exists).toBe(false);
    await expect(staffServiceFor('staff-1', { action: 'save', id, fields })).rejects.toThrow(/removed/);
  });

  it('turns away passwords and keys', async () => {
    await expect(staffServiceFor('staff-1', { action: 'save', fields: { ...fields, notes: 'password: hunter2!' } })).rejects.toThrow(/Notes.*password/);
    await expect(staffServiceFor('staff-1', { action: 'save', fields: { ...fields, twoFactor: 're_123456789abcdefABCDEF' } })).rejects.toThrow(/API key/);
    const snap = await getFirestore().collection(SERVICES_PATH).where('service', '==', 'Test service').get();
    expect(snap.empty).toBe(true);
  });
});
