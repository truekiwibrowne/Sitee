import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { fillNow } from './jobs.js';
import { leaveCompany } from './account.js';
import { inviteEmail, resendMailer, withMail, type Mailer, type MailResult } from './mail.js';
import {
  DEFAULT_TEMPLATES,
  invitePath,
  inviteSchema,
  isDocId,
  isEmail,
  isRole,
  jobsFromForm,
  MAX_PEOPLE_ROWS,
  paths,
  ROLE_LABEL,
  type Role,
  type UserDoc,
  isCompanyAdmin,
} from '@site-streak/shared';

// Companies and their people. Roles live in Auth custom claims, which only the Admin SDK
// can set, so every change to who's in a company and what they can do goes through here.

/** New companies per day (UTC), so a bot can't fill the database. */
const DAILY_COMPANY_CAP = 50;

type Claims = { orgId?: string; role?: Role; admin?: boolean };

export function signedInWithEmail(request: CallableRequest) {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (auth.token.firebase.sign_in_provider === 'anonymous') {
    throw new HttpsError('failed-precondition', 'Create an account first. Demo visitors can’t do this.');
  }
  const email = auth.token.email?.toLowerCase();
  if (!email) throw new HttpsError('failed-precondition', 'Your account needs an email address.');
  return { uid: auth.uid, email, verified: auth.token.email_verified === true, claims: auth.token as Claims };
}

export function requireAdmin(request: CallableRequest): { uid: string; orgId: string; demo: boolean } {
  const claims = request.auth?.token as (Claims & { demo?: boolean }) | undefined;
  if (!request.auth || !claims?.orgId || !isCompanyAdmin(claims)) {
    throw new HttpsError('permission-denied', 'Only your company admin can do this.');
  }
  return { uid: request.auth.uid, orgId: claims.orgId, demo: claims.demo === true };
}

/**
 * The admin of a real company. Demo visitors are anonymous, so they mustn't reach anything that
 * touches real people or accounts: an invite from a sandbox would pull a real person into it (and
 * block their own company from inviting them).
 */
function requireRealAdmin(request: CallableRequest, what: string) {
  const admin = requireAdmin(request);
  if (admin.demo) throw new HttpsError('failed-precondition', `${what} isn’t part of the demo. Create your company to try it.`);
  return admin;
}

/** The claims that aren't about the company (the Site Streak team's own), kept when a role changes. */
export async function keptClaims(uid: string): Promise<{ staff?: true }> {
  const user = await getAuth().getUser(uid).catch(() => null);
  return user?.customClaims?.staff === true ? { staff: true } : {};
}

/** Whether this sign-in is already in a company, from the account itself (a token can be up to an hour old). */
export async function alreadyInCompany(uid: string): Promise<string | null> {
  const orgId = (await getAuth().getUser(uid).catch(() => null))?.customClaims?.orgId;
  return typeof orgId === 'string' ? orgId : null;
}

export function cleanName(value: unknown, what: string): string {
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

export function newMember(fields: Pick<UserDoc, 'name' | 'email' | 'role' | 'projectIds' | 'zoneIds'>) {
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
  if (me.claims.orgId || (await alreadyInCompany(me.uid))) throw new HttpsError('failed-precondition', 'You’re already in a company.');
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
    // The starter forms, and the standing jobs that hand each one out (Assign), made straight
    // away so the company's routine is there before the next hourly run.
    const today = new Date().toISOString().slice(0, 10);
    for (const [id, template] of Object.entries(DEFAULT_TEMPLATES)) {
      tx.set(db.doc(`${paths.taskTemplates(orgRef.id)}/${id}`), { ...template, jobsMade: true, createdAt: FieldValue.serverTimestamp() });
      for (const { id: jobId, ...job } of jobsFromForm(template, id, today)) {
        tx.set(db.doc(`${paths.schedules(orgRef.id)}/${jobId}`), { ...job, createdAt: FieldValue.serverTimestamp() });
      }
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
export const inviteMember = onCall(withMail, async (request) => {
  const admin = requireRealAdmin(request, 'Inviting people');
  const data = (request.data ?? {}) as Record<string, unknown>;
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  if (!isEmail(email)) throw new HttpsError('invalid-argument', 'That email address doesn’t look right.');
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
  const emailed = await emailInviteFor(admin.orgId, email, inviterName(request));
  return { email, emailed: emailed.status };
});

/**
 * Admin: invite many people at once (the People sheet, packages/shared/src/peopleSheet.ts).
 * Everything is checked again here; if any row has a problem, nobody is invited and the
 * problems come back. Someone already invited by this company gets their invite updated.
 */
export const inviteBulk = onCall({ ...withMail, timeoutSeconds: 300 }, async (request) => {
  const admin = requireRealAdmin(request, 'Inviting people');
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
  // One at a time, a little apart: Resend takes a few emails a second.
  let emailed = 0;
  for (const [i, v] of invites.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, INVITE_EMAIL_GAP_MS));
    if ((await emailInviteFor(admin.orgId, v.email, inviterName(request))).status === 'sent') emailed++;
  }
  return { problems: [], invited: invites.length, emailed };
});

/** Admin: email an invite again (or for the first time, for invites made before emails). */
export const emailInvite = onCall(withMail, async (request) => {
  const admin = requireRealAdmin(request, 'Inviting people');
  const email = String((request.data as { email?: unknown } | null)?.email ?? '').trim().toLowerCase();
  if (!isEmail(email)) throw new HttpsError('not-found', 'No invite for that email.');
  const result = await emailInviteFor(admin.orgId, email, inviterName(request));
  if (result.detail === 'No invite') throw new HttpsError('not-found', 'No invite for that email.');
  return { email, emailed: result.status };
});

// Invite emails (functions/src/mail.ts). Resend's free plan sends 100 emails a day across
// everything (support replies and ticket alerts too), so invites get most of it, capped. Past the
// cap, or if email fails, the admin still has "Send invite" to share it themselves.
export const INVITE_EMAILS_PER_DAY = 60;
const INVITE_EMAIL_GAP_MS = 600;

/** The admin's first name, for "Sam invited you". */
function inviterName(request: CallableRequest) {
  const name = (request.auth?.token as { name?: unknown } | undefined)?.name;
  return typeof name === 'string' ? name : '';
}

/**
 * Emails the invite for this address, if it's this company's: under the day's cap, logged, and
 * the outcome kept on the invite so People → Waiting to join can show it.
 */
export async function emailInviteFor(orgId: string, email: string, from: string, mailer: Mailer = resendMailer, now = new Date()): Promise<MailResult> {
  const db = getFirestore();
  const ref = db.doc(invitePath(email));
  const parsed = inviteSchema.safeParse((await ref.get()).data());
  if (!parsed.success || parsed.data.orgId !== orgId) return { status: 'skipped', detail: 'No invite' };
  const invite = parsed.data;
  const day = db.doc(`ops/mail/days/${now.toISOString().slice(0, 10)}`);
  const underCap = await db.runTransaction(async (tx) => {
    const count = ((await tx.get(day)).get('invite') as number | undefined) ?? 0;
    if (count >= INVITE_EMAILS_PER_DAY) return false;
    tx.set(day, { invite: count + 1 }, { merge: true });
    return true;
  });
  const result: MailResult = underCap
    ? await mailer({
        to: invite.email,
        ...inviteEmail({ name: invite.name, email: invite.email, orgName: invite.orgName, roleLabel: ROLE_LABEL[invite.role] }, from),
        idempotencyKey: `invite-${orgId}-${invite.email}-${now.getTime()}`,
      })
    : { status: 'skipped', detail: `Over ${INVITE_EMAILS_PER_DAY} invite emails today.` };
  const at = Timestamp.fromDate(now);
  await Promise.all([
    db.collection(paths.mailLog).add({ kind: 'invite', orgId, to: invite.email, status: result.status, detail: result.detail, at }),
    ref.update({ lastEmail: { status: result.status, at } }).catch(() => undefined),
  ]);
  return result;
}

/** Admin: withdraw an invite that hasn't been claimed. */
export const cancelInvite = onCall(async (request) => {
  const admin = requireRealAdmin(request, 'Inviting people');
  const email = String((request.data as { email?: unknown } | null)?.email ?? '').toLowerCase();
  if (!isEmail(email)) throw new HttpsError('not-found', 'No invite for that email.');
  const ref = getFirestore().doc(invitePath(email));
  const snap = await ref.get();
  if (snap.get('orgId') !== admin.orgId) throw new HttpsError('not-found', 'No invite for that email.');
  await ref.delete();
  return { email };
});

/** First sign-in: if there's an invite for my (verified) email, join that company. */
export const claimInvite = onCall(async (request) => {
  const me = signedInWithEmail(request);
  const existing = me.claims.orgId ?? (await alreadyInCompany(me.uid));
  if (existing) return { orgId: existing, already: true };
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
export async function updateMemberFor(admin: { uid: string; orgId: string; demo?: boolean }, data: Record<string, unknown>) {
  const uid = isDocId(data.uid) ? data.uid : '';
  if (!uid) throw new HttpsError('not-found', 'That person isn’t in your company.');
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
  // A demo visitor stays a demo visitor (their sandbox's made-up colleagues have no sign-in at all).
  const claims = { orgId: admin.orgId, role: data.role, ...(alsoAdmin ? { admin: true } : {}), ...(admin.demo ? { demo: true } : {}), ...(await keptClaims(uid)) };
  if (!admin.demo || uid === admin.uid) await getAuth().setCustomUserClaims(uid, claims);
  await ref.update({ role: data.role, admin: alsoAdmin, ...places });
  // A new role or project counts from today: the jobs that now apply to them, made straight away.
  await fillNow(admin.orgId, { userId: uid });
  return { uid };
}

export const updateMember = onCall(async (request) => updateMemberFor(requireAdmin(request), (request.data ?? {}) as Record<string, unknown>));

/**
 * Admin: remove someone from the company. Their reports, photos and reviews stay, under their
 * name; reviews waiting for them pass on, and their tasks still to do, XP history and leaderboard
 * places go (leaveCompany). Their sign-in loses the company at once: its sessions are ended, so a
 * phone still signed in can't keep reading the company's data until its token runs out.
 */
export async function removeMemberFor(admin: { uid: string; orgId: string; demo?: boolean }, data: { uid?: unknown } | null) {
  const uid = isDocId(data?.uid) ? data.uid : '';
  if (uid === admin.uid) throw new HttpsError('failed-precondition', 'You can’t remove yourself.');
  const snap = uid ? await getFirestore().doc(`${paths.users(admin.orgId)}/${uid}`).get() : null;
  if (!snap?.exists) throw new HttpsError('not-found', 'That person isn’t in your company.');
  await leaveCompany(admin.orgId, uid, { name: String(snap.get('name') ?? ''), role: snap.get('role') as Role });
  // A sandbox's made-up colleagues have no sign-in to change.
  if (!admin.demo) {
    const kept = await keptClaims(uid);
    await getAuth().setCustomUserClaims(uid, Object.keys(kept).length ? kept : null);
    await getAuth().revokeRefreshTokens(uid);
  }
  return { uid };
}

export const removeMember = onCall(async (request) => removeMemberFor(requireAdmin(request), request.data as { uid?: unknown } | null));
