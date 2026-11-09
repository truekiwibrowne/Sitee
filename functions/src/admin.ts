import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { fillNow } from './jobs.js';
import {
  DEFAULT_TEMPLATES,
  invitePath,
  inviteSchema,
  isEmail,
  isRole,
  MAX_PEOPLE_ROWS,
  paths,
  type Role,
  type UserDoc,
  isCompanyAdmin,
} from '@site-streak/shared';

// Companies and their people. Roles live in Auth custom claims, which only the Admin SDK
// can set, so every change to who's in a company and what they can do goes through here.

/** New companies per day (UTC), so a bot can't fill the database. */
const DAILY_COMPANY_CAP = 50;

type Claims = { orgId?: string; role?: Role; admin?: boolean };

function signedInWithEmail(request: CallableRequest) {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (auth.token.firebase.sign_in_provider === 'anonymous') {
    throw new HttpsError('failed-precondition', 'Create an account first. Demo visitors can’t do this.');
  }
  const email = auth.token.email?.toLowerCase();
  if (!email) throw new HttpsError('failed-precondition', 'Your account needs an email address.');
  return { uid: auth.uid, email, verified: auth.token.email_verified === true, claims: auth.token as Claims };
}

export function requireAdmin(request: CallableRequest): { uid: string; orgId: string } {
  const claims = request.auth?.token as Claims | undefined;
  if (!request.auth || !claims?.orgId || !isCompanyAdmin(claims)) {
    throw new HttpsError('permission-denied', 'Only your company admin can do this.');
  }
  return { uid: request.auth.uid, orgId: claims.orgId };
}

function cleanName(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 80) {
    throw new HttpsError('invalid-argument', `Enter ${what} (up to 80 characters).`);
  }
  return value.trim();
}

/** Checks every project and zone id belongs to this company. */
async function checkPlaces(orgId: string, projectIds: unknown, zoneIds: unknown): Promise<{ projectIds: string[]; zoneIds: string[] }> {
  const asIds = (v: unknown) => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : null);
  const projects = asIds(projectIds);
  const zones = asIds(zoneIds);
  if (!projects || !zones || projects.length > 50 || zones.length > 100) {
    throw new HttpsError('invalid-argument', 'Pick projects and zones from the list.');
  }
  const db = getFirestore();
  const refs = [
    ...projects.map((id) => db.doc(`${paths.projects(orgId)}/${id}`)),
    ...zones.map((id) => db.doc(`${paths.zones(orgId)}/${id}`)),
  ];
  const snaps = refs.length ? await db.getAll(...refs) : [];
  if (snaps.some((s) => !s.exists)) throw new HttpsError('invalid-argument', 'One of those projects or zones no longer exists.');
  return { projectIds: projects, zoneIds: zones };
}

function newMember(fields: Pick<UserDoc, 'name' | 'email' | 'role' | 'projectIds' | 'zoneIds'>) {
  return {
    ...fields,
    avatar: 'brix',
    xpTotal: 0,
    streak: 0,
    streakFreezes: 0,
    league: 'bronze',
    reviewAccuracy: null,
    createdAt: FieldValue.serverTimestamp(),
  };
}

/** Anyone signed in (not a demo visitor, not already in a company) can start a company and becomes its admin. */
export const createCompany = onCall(async (request) => {
  const me = signedInWithEmail(request);
  if (me.claims.orgId) throw new HttpsError('failed-precondition', 'You’re already in a company.');
  const data = (request.data ?? {}) as { companyName?: unknown; yourName?: unknown };
  const companyName = cleanName(data.companyName, 'your company name');
  const yourName = cleanName(data.yourName, 'your name');

  const db = getFirestore();
  const counter = db.doc(`companyStats/${new Date().toISOString().slice(0, 10)}`);
  const orgRef = db.collection('orgs').doc();
  await db.runTransaction(async (tx) => {
    const made = ((await tx.get(counter)).get('companies') as number | undefined) ?? 0;
    if (made >= DAILY_COMPANY_CAP) throw new HttpsError('resource-exhausted', 'Too many new companies today. Please try tomorrow.');
    tx.set(counter, { companies: made + 1 }, { merge: true });
    tx.set(orgRef, { name: companyName, dailyXpCap: 300, demo: false, createdAt: FieldValue.serverTimestamp() });
    for (const [id, template] of Object.entries(DEFAULT_TEMPLATES)) {
      tx.set(db.doc(`${paths.taskTemplates(orgRef.id)}/${id}`), { ...template, createdAt: FieldValue.serverTimestamp() });
    }
    tx.set(
      db.doc(`${paths.users(orgRef.id)}/${me.uid}`),
      newMember({ name: yourName, email: me.email, role: 'admin', projectIds: [], zoneIds: [] }),
    );
  });
  await getAuth().setCustomUserClaims(me.uid, { orgId: orgRef.id, role: 'admin' });
  return { orgId: orgRef.id };
});

/** Admin: invite someone by email with a role, projects and zones. They join when they next sign in. */
export const inviteMember = onCall(async (request) => {
  const admin = requireAdmin(request);
  const data = (request.data ?? {}) as Record<string, unknown>;
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpsError('invalid-argument', 'That email address doesn’t look right.');
  if (!isRole(data.role)) throw new HttpsError('invalid-argument', 'Pick a role.');
  const name = cleanName(data.name, 'their name');
  const places = await checkPlaces(admin.orgId, data.projectIds, data.zoneIds);

  const db = getFirestore();
  const existing = await db.doc(invitePath(email)).get();
  if (existing.exists && existing.get('orgId') !== admin.orgId) {
    throw new HttpsError('already-exists', 'That person already has an invite from another company.');
  }
  const org = await db.doc(paths.org(admin.orgId)).get();
  const invite = inviteSchema.omit({ createdAt: true }).parse({
    orgId: admin.orgId,
    orgName: org.get('name') as string,
    email,
    name,
    role: data.role,
    ...places,
    invitedById: admin.uid,
  });
  await db.doc(invitePath(email)).set({ ...invite, createdAt: FieldValue.serverTimestamp() });
  return { email };
});

/**
 * Admin: invite many people at once (the People sheet, packages/shared/src/peopleSheet.ts).
 * Everything is checked again here; if any row has a problem, nobody is invited and the
 * problems come back. Someone already invited by this company gets their invite updated.
 */
export const inviteBulk = onCall(async (request) => {
  const admin = requireAdmin(request);
  const rows = (request.data as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_PEOPLE_ROWS) {
    throw new HttpsError('invalid-argument', `Upload between 1 and ${MAX_PEOPLE_ROWS} people.`);
  }
  const db = getFirestore();
  const [org, projects, zones, members] = await Promise.all([
    db.doc(paths.org(admin.orgId)).get(),
    db.collection(paths.projects(admin.orgId)).get(),
    db.collection(paths.zones(admin.orgId)).get(),
    db.collection(paths.users(admin.orgId)).get(),
  ]);
  const memberEmails = new Set(members.docs.map((d) => String(d.get('email')).toLowerCase()));
  const zoneProject = new Map(zones.docs.map((z) => [z.id, z.get('projectId') as string]));
  const projectIds = new Set(projects.docs.map((p) => p.id));

  const problems: string[] = [];
  const invites: (Pick<UserDoc, 'name' | 'email' | 'role' | 'projectIds' | 'zoneIds'>)[] = [];
  const seen = new Set<string>();
  for (const [i, raw] of rows.entries()) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const at = `Row ${typeof r.line === 'number' ? r.line : i + 2}`;
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    const email = typeof r.email === 'string' ? r.email.trim().toLowerCase() : '';
    const ids = (v: unknown) => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : null);
    const p = ids(r.projectIds);
    const z = ids(r.zoneIds);
    const before = problems.length;
    if (!name || name.length > 80) problems.push(`${at}: enter their name (up to 80 characters).`);
    if (!isEmail(email)) problems.push(`${at}: that email address doesn’t look right.`);
    else if (memberEmails.has(email)) problems.push(`${at}: ${email} is already in your company.`);
    else if (seen.has(email)) problems.push(`${at}: ${email} is on the sheet twice.`);
    seen.add(email);
    if (!isRole(r.role)) problems.push(`${at}: pick a role.`);
    if (!p || !z || p.some((id) => !projectIds.has(id)) || z.some((id) => !zoneProject.has(id))) problems.push(`${at}: one of those projects or zones isn’t in your company.`);
    if (problems.length === before && isRole(r.role) && p && z) {
      // A zone's project always comes with it.
      invites.push({ name, email, role: r.role, projectIds: [...new Set([...p, ...z.map((id) => zoneProject.get(id)!)])], zoneIds: z });
    }
  }
  // Someone with an invite from another company can't be taken over.
  const existing = invites.length ? await db.getAll(...invites.map((v) => db.doc(invitePath(v.email)))) : [];
  existing.forEach((snap, i) => {
    if (snap.exists && snap.get('orgId') !== admin.orgId) problems.push(`${invites[i]!.email} already has an invite from another company.`);
  });
  if (problems.length) return { problems, invited: 0 };

  const batch = db.batch();
  for (const v of invites) {
    const invite = inviteSchema.omit({ createdAt: true }).parse({ orgId: admin.orgId, orgName: org.get('name') as string, ...v, invitedById: admin.uid });
    batch.set(db.doc(invitePath(v.email)), { ...invite, createdAt: FieldValue.serverTimestamp() });
  }
  await batch.commit();
  return { problems: [], invited: invites.length };
});

/** Admin: withdraw an invite that hasn't been claimed. */
export const cancelInvite = onCall(async (request) => {
  const admin = requireAdmin(request);
  const email = String((request.data as { email?: unknown } | null)?.email ?? '').toLowerCase();
  const ref = getFirestore().doc(invitePath(email));
  const snap = await ref.get();
  if (snap.get('orgId') !== admin.orgId) throw new HttpsError('not-found', 'No invite for that email.');
  await ref.delete();
  return { email };
});

/** First sign-in: if there's an invite for my (verified) email, join that company. */
export const claimInvite = onCall(async (request) => {
  const me = signedInWithEmail(request);
  if (me.claims.orgId) return { orgId: me.claims.orgId, already: true };
  if (!me.verified) throw new HttpsError('failed-precondition', 'Confirm your email first.', { reason: 'unverified' });

  const db = getFirestore();
  const inviteRef = db.doc(invitePath(me.email));
  const joined = await db.runTransaction(async (tx) => {
    const snap = await tx.get(inviteRef);
    if (!snap.exists) throw new HttpsError('not-found', 'No invite for your email yet.');
    const invite = inviteSchema.parse(snap.data());
    tx.set(
      db.doc(`${paths.users(invite.orgId)}/${me.uid}`),
      newMember({ name: invite.name, email: me.email, role: invite.role, projectIds: invite.projectIds, zoneIds: invite.zoneIds }),
    );
    tx.delete(inviteRef);
    return { orgId: invite.orgId, role: invite.role };
  });
  await getAuth().setCustomUserClaims(me.uid, joined);
  // Their path starts today, not after midnight: the rest of today's and this month's tasks.
  await fillNow(joined.orgId, { userId: me.uid });
  return { orgId: joined.orgId, already: false };
});

/**
 * Admin: change someone's role, projects or zones, and whether they're also company admin
 * (`admin`, only with a work role: role 'admin' already runs the company). Nobody can take
 * away their own admin rights, so a company always keeps at least one admin.
 */
export async function updateMemberFor(admin: { uid: string; orgId: string }, data: Record<string, unknown>) {
  const uid = typeof data.uid === 'string' ? data.uid : '';
  if (!isRole(data.role)) throw new HttpsError('invalid-argument', 'Pick a role.');
  const alsoAdmin = data.role !== 'admin' && data.admin === true;
  if (uid === admin.uid && data.role !== 'admin' && !alsoAdmin) {
    throw new HttpsError('failed-precondition', 'You can’t take away your own admin rights. Make someone else admin first.');
  }
  const places = await checkPlaces(admin.orgId, data.projectIds, data.zoneIds);
  const ref = getFirestore().doc(`${paths.users(admin.orgId)}/${uid}`);
  if (!(await ref.get()).exists) throw new HttpsError('not-found', 'That person isn’t in your company.');
  // Sign-in claims first: the app watches the user doc and renews its sign-in when the role there
  // changes (AuthProvider), so the new claims must already be in place by then.
  await getAuth().setCustomUserClaims(uid, { orgId: admin.orgId, role: data.role, ...(alsoAdmin ? { admin: true } : {}) });
  await ref.update({ role: data.role, admin: alsoAdmin, ...places });
  // A new role or project counts from today: the jobs that now apply to them, made straight away.
  await fillNow(admin.orgId, { userId: uid });
  return { uid };
}

export const updateMember = onCall(async (request) => updateMemberFor(requireAdmin(request), (request.data ?? {}) as Record<string, unknown>));

/** Admin: remove someone from the company. Their past reports stay. */
export const removeMember = onCall(async (request) => {
  const admin = requireAdmin(request);
  const uid = String((request.data as { uid?: unknown } | null)?.uid ?? '');
  if (uid === admin.uid) throw new HttpsError('failed-precondition', 'You can’t remove yourself.');
  const ref = getFirestore().doc(`${paths.users(admin.orgId)}/${uid}`);
  if (!(await ref.get()).exists) throw new HttpsError('not-found', 'That person isn’t in your company.');
  await ref.delete();
  await getAuth().setCustomUserClaims(uid, null);
  return { uid };
});
