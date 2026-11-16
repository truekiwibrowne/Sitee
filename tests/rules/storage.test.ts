import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import 'firebase/compat/storage';
import { logoPath, paths, photoPath } from '@site-streak/shared';

const ORG = 'demo-org';
const SANDBOX = 'demo-visitor1';
const KB = 1024;
const jpeg = { contentType: 'image/jpeg' };

let env: RulesTestEnvironment;

const storageAs = (uid: string, claims: Record<string, unknown>) => env.authenticatedContext(uid, claims).storage();
const foreman = () => storageAs('f1', { orgId: ORG, role: 'foreman' });
const otherForeman = () => storageAs('f2', { orgId: ORG, role: 'foreman' });
const siteManager = () => storageAs('sm1', { orgId: ORG, role: 'siteManager' });
const outsider = () => storageAs('x1', { orgId: 'other-org', role: 'admin' });
const demoVisitor = () => storageAs('visitor1', { orgId: SANDBOX, role: 'foreman', demo: true });

const bytes = (size: number) => new Uint8Array(size);
// .then() turns the compat UploadTask into a real Promise for assertSucceeds/assertFails.
const upload = (storage: ReturnType<typeof foreman>, path: string, size: number, meta = jpeg) =>
  storage.ref(path).put(bytes(size), meta).then((snapshot) => snapshot);

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-site-streak',
    storage: { rules: readFileSync(new URL('../../storage.rules', import.meta.url), 'utf8') },
    // Storage rules look up the task in Firestore.
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});

afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearStorage();
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`${paths.tasks(ORG)}/t1`).set({ assigneeId: 'f1', zoneId: 'zone-a' });
    await db.doc(`${paths.tasks(SANDBOX)}/t1`).set({ assigneeId: 'visitor1', zoneId: 'zone-a' });
    await ctx.storage().ref(photoPath(ORG, 'zone-a', 't1', 'existing')).put(bytes(10 * KB), jpeg);
  });
});

describe('photo uploads', () => {
  const myPhoto = photoPath(ORG, 'zone-a', 't1', 'p1');

  it('a foreman can upload a JPEG for their own task', async () => {
    await assertSucceeds(upload(foreman(), myPhoto, 300 * KB));
  });

  it('only JPEGs', async () => {
    await assertFails(upload(foreman(), myPhoto, 300 * KB, { contentType: 'image/png' }));
    await assertFails(upload(foreman(), photoPath(ORG, 'zone-a', 't1', 'p1').replace('.jpg', '.exe'), 300 * KB));
  });

  it('max 1 MB', async () => {
    await assertFails(upload(foreman(), myPhoto, 1100 * KB));
  });

  it("not for someone else's task, the wrong zone or another org", async () => {
    await assertFails(upload(otherForeman(), myPhoto, 300 * KB));
    await assertFails(upload(foreman(), photoPath(ORG, 'zone-b', 't1', 'p1'), 300 * KB));
    await assertFails(upload(outsider(), myPhoto, 300 * KB));
  });

  it('photos cannot be overwritten or deleted', async () => {
    const existing = photoPath(ORG, 'zone-a', 't1', 'existing');
    await assertFails(upload(foreman(), existing, 300 * KB));
    await assertFails(foreman().ref(existing).delete());
  });

  it('project-level tasks (no zone) put photos under zones/project', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`${paths.tasks(ORG)}/audit1`).set({ assigneeId: 'pm1', zoneId: null });
    });
    const pm = storageAs('pm1', { orgId: ORG, role: 'projectManager' });
    await assertSucceeds(upload(pm, photoPath(ORG, null, 'audit1', 'p1'), 100 * KB));
    await assertFails(upload(pm, photoPath(ORG, 'zone-a', 'audit1', 'p2'), 100 * KB));
  });

  it('demo visitors are capped at 500 KB and stay in their sandbox', async () => {
    await assertSucceeds(upload(demoVisitor(), photoPath(SANDBOX, 'zone-a', 't1', 'p1'), 300 * KB));
    await assertFails(upload(demoVisitor(), photoPath(SANDBOX, 'zone-a', 't1', 'p2'), 700 * KB));
    await assertFails(upload(demoVisitor(), myPhoto, 300 * KB));
  });

  it('only paths for site photos are writable', async () => {
    await assertFails(upload(foreman(), 'anything/else.jpg', 10 * KB));
  });
});

describe('photo reads', () => {
  const existing = photoPath(ORG, 'zone-a', 't1', 'existing');

  it('members of the org can view photos', async () => {
    await assertSucceeds(siteManager().ref(existing).getMetadata());
  });

  it('outsiders and demo visitors cannot', async () => {
    await assertFails(outsider().ref(existing).getMetadata());
    await assertFails(demoVisitor().ref(existing).getMetadata());
  });
});

describe('support screenshots', () => {
  it('go only in your own folder, as an image up to 1 MB, once; only staff read them', async () => {
    await assertSucceeds(upload(foreman(), 'support/f1/t1.jpg', 200 * KB));
    await assertFails(upload(foreman(), 'support/f1/t1.jpg', 200 * KB)); // Not replaced.
    await assertFails(upload(foreman(), 'support/f2/t2.jpg', 200 * KB));
    await assertFails(upload(foreman(), 'support/f1/t3.jpg', 1100 * KB));
    await assertFails(upload(foreman(), 'support/f1/t4.jpg', 10 * KB, { contentType: 'text/plain' }));
    await assertFails(foreman().ref('support/f1/t1.jpg').getDownloadURL());
    await assertSucceeds(storageAs('staff-1', { staff: true }).ref('support/f1/t1.jpg').getDownloadURL());
    await assertFails(storageAs('a1', { orgId: ORG, role: 'admin' }).ref('support/f1/t1.jpg').getDownloadURL());
    await assertFails(env.unauthenticatedContext().storage().ref('support/anon/t5.jpg').put(bytes(KB), jpeg).then((s) => s));
  });
});

describe('company logo', () => {
  const logo = logoPath(ORG);
  const png = { contentType: 'image/png' };
  const admin = () => storageAs('a1', { orgId: ORG, role: 'admin' });
  const alsoAdmin = () => storageAs('cm1', { orgId: ORG, role: 'constructionManager', admin: true });

  it('company admins upload, replace and remove it: PNG or JPEG, up to 500 KB', async () => {
    await assertSucceeds(upload(admin(), logo, 100 * KB, png));
    await assertSucceeds(upload(alsoAdmin(), logo, 100 * KB, jpeg));
    await assertFails(upload(admin(), logo, 600 * KB, png));
    await assertFails(upload(admin(), logo, 10 * KB, { contentType: 'image/svg+xml' }));
    await assertSucceeds(admin().ref(logo).delete());
  });

  it('nobody else changes it, and demo visitors can’t add one', async () => {
    await assertFails(upload(siteManager(), logo, 10 * KB, png));
    await assertFails(upload(storageAs('pm1', { orgId: ORG, role: 'projectManager' }), logo, 10 * KB, png));
    await assertFails(upload(outsider(), logo, 10 * KB, png));
    await assertFails(upload(storageAs('visitor1', { orgId: SANDBOX, role: 'admin', demo: true }), logoPath(SANDBOX), 10 * KB, png));
  });

  it('everyone in the company can read it, nobody outside', async () => {
    await upload(admin(), logo, 10 * KB, png);
    await assertSucceeds(foreman().ref(logo).getMetadata());
    await assertFails(outsider().ref(logo).getMetadata());
    await assertFails(siteManager().ref(logo).delete());
  });
});
