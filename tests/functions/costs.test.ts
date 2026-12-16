import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { COST_BUDGET_PATH, COSTS_PATH, STARTER_COSTS, type CostFields } from '@site-streak/shared';
import { staffCostFor } from '../../functions/src/costs.js';

// The back-of-house Costs page (functions/src/costs.ts): staff add, edit and remove costs and
// set the budget. Never card or bank details.

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run these inside the emulators: npm run test:emulators');
  process.env.GCLOUD_PROJECT ??= 'demo-site-streak';
  if (getApps().length === 0) initializeApp({ projectId: 'demo-site-streak' });
  await clear();
});
afterAll(clear);

async function clear() {
  const db = getFirestore();
  const snap = await db.collection(COSTS_PATH).get();
  await Promise.all([...snap.docs.map((d) => d.ref.delete()), db.doc(COST_BUDGET_PATH).delete()]);
}

const fields: CostFields = {
  what: 'Test cost',
  serviceId: 'resend',
  category: 'tools',
  amount: 20,
  currency: 'USD',
  every: 'monthly',
  date: '2027-01-10',
  ends: '',
  paidThrough: '',
  chargedNzd: null,
  notes: '',
};

describe('staffCost', () => {
  it('adds the starters once, never over what was filled in', async () => {
    expect(await staffCostFor('staff-1', { action: 'addStarters' })).toEqual({ added: STARTER_COSTS.length });
    const name = STARTER_COSTS.find((c) => c.id === 'nz-name')!.fields;
    await staffCostFor('staff-1', { action: 'save', id: 'nz-name', fields: { ...name, paidThrough: '2026-12-16', chargedNzd: 11.5 } });
    await staffCostFor('staff-1', { action: 'delete', id: 'lawyer' });
    expect(await staffCostFor('staff-1', { action: 'addStarters' })).toEqual({ added: 1 });
    const saved = await getFirestore().collection(COSTS_PATH).doc('nz-name').get();
    expect(saved.data()).toMatchObject({ paidThrough: '2026-12-16', chargedNzd: 11.5 });
  });

  it('adds, edits and removes a cost', async () => {
    const { id } = (await staffCostFor('staff-1', { action: 'save', fields })) as { id: string };
    const ref = getFirestore().collection(COSTS_PATH).doc(id);
    expect((await ref.get()).data()).toMatchObject({ what: 'Test cost', amount: 20, updatedBy: 'staff-1' });

    await staffCostFor('staff-2', { action: 'save', id, fields: { ...fields, ends: '2027-06-10', amount: null } });
    expect((await ref.get()).data()).toMatchObject({ ends: '2027-06-10', amount: null, updatedBy: 'staff-2', serviceId: 'resend' });

    await staffCostFor('staff-1', { action: 'delete', id });
    expect((await ref.get()).exists).toBe(false);
    await expect(staffCostFor('staff-1', { action: 'save', id, fields })).rejects.toThrow(/removed/);
  });

  it('saves the whole budget, so a removed rate goes', async () => {
    const ref = getFirestore().doc(COST_BUDGET_PATH);
    await staffCostFor('staff-1', { action: 'saveBudget', fields: { launchBudgetNzd: 500, yearBudgetNzd: 1200, launchDate: '2027-01-31', rates: { USD: 1.75, AUD: 1.1 } } });
    expect((await ref.get()).data()).toMatchObject({ launchBudgetNzd: 500, rates: { USD: 1.75, AUD: 1.1 }, updatedBy: 'staff-1' });
    await staffCostFor('staff-1', { action: 'saveBudget', fields: { launchBudgetNzd: 600, yearBudgetNzd: null, launchDate: '2027-02-14', rates: { USD: 1.8 } } });
    expect((await ref.get()).data()).toMatchObject({ launchBudgetNzd: 600, yearBudgetNzd: null, launchDate: '2027-02-14', rates: { USD: 1.8 } });
    expect((await ref.get()).get('rates.AUD')).toBeUndefined();
  });

  it('turns away card and bank details', async () => {
    await expect(staffCostFor('staff-1', { action: 'save', fields: { ...fields, notes: 'card 4111 1111 1111 1111' } })).rejects.toThrow(/Notes.*card number/);
    await expect(staffCostFor('staff-1', { action: 'save', fields: { ...fields, what: 'Refund to 12-3456-0123456-00' } })).rejects.toThrow(/What.*bank account/);
    const snap = await getFirestore().collection(COSTS_PATH).where('what', '==', 'Test cost').get();
    expect(snap.empty).toBe(true);
  });
});
