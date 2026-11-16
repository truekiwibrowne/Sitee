import { beforeAll, describe, expect, it } from 'vitest';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { orgSchema, paths } from '@site-streak/shared';
import { createSoloDiaryFor } from '../../functions/src/solo.js';

// Playing without a company: a personal site diary is a company of one (docs/SOLO_PLAY.md).

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run these inside the emulators: npm run test:emulators');
  process.env.GCLOUD_PROJECT ??= 'demo-site-streak';
  if (getApps().length === 0) initializeApp({ projectId: 'demo-site-streak' });
});

let n = 0;
async function account() {
  n++;
  const email = `solo${n}-${Date.now()}@demo.test`;
  const user = await getAuth().createUser({ email, emailVerified: true });
  return { uid: user.uid, email, claims: {} };
}
const get = async (path: string) => (await getFirestore().doc(path).get()).data() ?? {};
const ok = { firstName: 'Grace', role: 'foreman', timeZone: 'Pacific/Auckland', over16: true };

describe('createSoloDiary', () => {
  it('makes a company of one: My site, the basic forms for the role checked by nobody, open leaderboards on', async () => {
    const me = await account();
    const { orgId } = await createSoloDiaryFor(me, ok);

    const org = orgSchema.parse(await get(paths.org(orgId)));
    expect(org).toMatchObject({ name: 'Grace’s site diary', solo: true, openLeague: true, demo: false });

    const projects = await getFirestore().collection(paths.projects(orgId)).get();
    expect(projects.docs.map((d) => d.data())).toMatchObject([{ name: 'My site', timezone: 'Pacific/Auckland' }]);
    const zones = await getFirestore().collection(paths.zones(orgId)).get();
    expect(zones.docs.map((d) => d.data())).toMatchObject([{ name: 'My site', projectId: projects.docs[0]!.id }]);

    const forms = await getFirestore().collection(paths.taskTemplates(orgId)).get();
    expect(forms.docs.map((d) => d.id).sort()).toEqual(['daily-site-report', 'toolbox-talk']);
    for (const f of forms.docs) {
      expect(f.data()).toMatchObject({ role: 'foreman', reviewRule: 'none', jobsMade: true, procore: null });
      // The free basic templates carry no ISO reference (ISO forms are a paid add-on).
      expect(f.data().standardRef).toBeUndefined();
    }
    expect((await getFirestore().collection(paths.schedules(orgId)).get()).size).toBeGreaterThan(0);

    expect(await get(`${paths.users(orgId)}/${me.uid}`)).toMatchObject({
      name: 'Grace',
      role: 'foreman',
      admin: true,
      projectIds: [projects.docs[0]!.id],
      zoneIds: [zones.docs[0]!.id],
    });
    expect((await getAuth().getUser(me.uid)).customClaims).toEqual({ orgId, role: 'foreman', admin: true });
  });

  it('each role gets its own forms', async () => {
    const me = await account();
    const { orgId } = await createSoloDiaryFor(me, { ...ok, role: 'projectManager' });
    const forms = await getFirestore().collection(paths.taskTemplates(orgId)).get();
    expect(forms.docs.map((d) => d.id).sort()).toEqual(['daily-site-report', 'weekly-progress-report']);
    expect(forms.docs.every((d) => d.get('role') === 'projectManager')).toBe(true);
  });

  it('16 or over, a work role, a real time zone, and only once', async () => {
    const me = await account();
    await expect(createSoloDiaryFor(me, { ...ok, over16: false })).rejects.toThrow(/16 or over/);
    await expect(createSoloDiaryFor(me, { ...ok, role: 'admin' })).rejects.toThrow(/role/);
    await expect(createSoloDiaryFor(me, { ...ok, timeZone: 'Mars/Olympus' })).rejects.toThrow(/time zone/);
    await expect(createSoloDiaryFor(me, { ...ok, firstName: '  ' })).rejects.toThrow(/first name/);
    await createSoloDiaryFor(me, ok);
    // A sign-in whose token is out of date (no company in it yet) still can't make a second one.
    await expect(createSoloDiaryFor(me, ok)).rejects.toThrow(/already in a company/);
  });
});
