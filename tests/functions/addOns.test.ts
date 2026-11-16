import { beforeAll, describe, expect, it } from 'vitest';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { orgSchema, paths } from '@site-streak/shared';
import { staffCompaniesFor, staffSetAddOnFor } from '../../functions/src/companies.js';

// Paid add-ons, switched by the Site Streak team in the back-of-house tool (docs/PLAN.md items 13, 19).

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run these inside the emulators: npm run test:emulators');
  process.env.GCLOUD_PROJECT ??= 'demo-site-streak';
  if (getApps().length === 0) initializeApp({ projectId: 'demo-site-streak' });
});

const staff = { uid: 'staff-1', email: 'staff@example.test' };

async function company(id: string, demo = false) {
  await getFirestore().doc(paths.org(id)).set({ name: `Co ${id}`, dailyXpCap: 300, createdAt: Timestamp.now(), demo });
}

describe('staffSetAddOn', () => {
  it('switches exporting on and off, and logs each change', async () => {
    await company('addon-co');
    const read = async () => orgSchema.parse((await getFirestore().doc(paths.org('addon-co')).get()).data()).addOns.export;
    expect(await read()).toBe(false);

    await staffSetAddOnFor(staff, { orgId: 'addon-co', addOn: 'export', on: true });
    expect(await read()).toBe(true);
    const row = (await staffCompaniesFor()).companies.find((c) => c.id === 'addon-co');
    expect(row?.addOns).toEqual(['export']);

    await staffSetAddOnFor(staff, { orgId: 'addon-co', addOn: 'export', on: false });
    expect(await read()).toBe(false);

    const log = await getFirestore().collection(paths.looks).where('orgId', '==', 'addon-co').get();
    expect(log.docs.map((d) => d.get('change')).sort()).toEqual(['export add-on off', 'export add-on on']);
  });

  it('not for demo sandboxes or companies that don’t exist', async () => {
    await company('demo-addon', true);
    await expect(staffSetAddOnFor(staff, { orgId: 'demo-addon', addOn: 'export', on: false })).rejects.toThrow(/Demo/);
    await expect(staffSetAddOnFor(staff, { orgId: 'nobody', addOn: 'export', on: true })).rejects.toThrow(/No such/);
  });
});
