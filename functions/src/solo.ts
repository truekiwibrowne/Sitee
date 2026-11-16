import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { isWorkRole, jobsFromForm, paths, soloTemplates, type WorkRole } from '@site-streak/shared';
import { alreadyInCompany, cleanName, keptClaims, newMember, signedInWithEmail } from './admin.js';
import { fillNow } from './jobs.js';

// Playing without a company (docs/SOLO_PLAY.md): a personal site diary is a "company of one".

/**
 * New personal diaries per day (UTC), counted apart from real companies so a burst of sign-ups
 * can't stop companies from starting. Each is ~15 writes.
 */
const DAILY_SOLO_CAP = 200;

/** The person's time zone if it's a real IANA zone. */
function timeZoneOf(value: unknown): string {
  if (typeof value === 'string' && value.length <= 64) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return value;
    } catch {
      // falls through
    }
  }
  throw new HttpsError('invalid-argument', 'Pick your time zone.');
}

export async function createSoloDiaryFor(
  me: { uid: string; email: string; claims: { orgId?: string } },
  data: { firstName?: unknown; role?: unknown; timeZone?: unknown; over16?: unknown },
) {
  if (me.claims.orgId || (await alreadyInCompany(me.uid))) throw new HttpsError('failed-precondition', 'You’re already in a company.');
  if (data.over16 !== true) throw new HttpsError('failed-precondition', 'You need to be 16 or over to use Site Streak on your own.');
  const firstName = cleanName(data.firstName, 'your first name');
  if (!isWorkRole(data.role)) throw new HttpsError('invalid-argument', 'Pick your role.');
  const role: WorkRole = data.role;
  const timezone = timeZoneOf(data.timeZone);

  const db = getFirestore();
  const counter = db.doc(`soloStats/${new Date().toISOString().slice(0, 10)}`);
  const orgRef = db.collection('orgs').doc();
  const orgId = orgRef.id;
  const projectRef = db.collection(paths.projects(orgId)).doc();
  const zoneRef = db.collection(paths.zones(orgId)).doc();
  await db.runTransaction(async (tx) => {
    const made = ((await tx.get(counter)).get('diaries') as number | undefined) ?? 0;
    if (made >= DAILY_SOLO_CAP) throw new HttpsError('resource-exhausted', 'Lots of people are signing up today. Please try again tomorrow.');
    tx.set(counter, { diaries: made + 1 }, { merge: true });
    const now = FieldValue.serverTimestamp();
    // Open leaderboards on: a company leaderboard of one is empty. They join the open boards
    // once they've had a few full days (soloReadyForOpen), see openLeague.ts.
    tx.set(orgRef, { name: `${firstName}’s site diary`, dailyXpCap: 300, demo: false, solo: true, openLeague: true, createdAt: now });
    tx.set(projectRef, { name: 'My site', timezone, address: '', baselineId: null, createdAt: now });
    tx.set(zoneRef, { name: 'My site', projectId: projectRef.id, geofence: null, createdAt: now });
    const today = new Date().toISOString().slice(0, 10);
    for (const [id, template] of Object.entries(soloTemplates(role))) {
      tx.set(db.doc(`${paths.taskTemplates(orgId)}/${id}`), { ...template, jobsMade: true, createdAt: now });
      for (const { id: jobId, ...job } of jobsFromForm(template, id, today)) {
        tx.set(db.doc(`${paths.schedules(orgId)}/${jobId}`), { ...job, createdAt: now });
      }
    }
    // Their own admin too, so they can rename their site and pick which forms are on their path.
    tx.set(db.doc(`${paths.users(orgId)}/${me.uid}`), {
      ...newMember({ name: firstName, email: me.email, role, projectIds: [projectRef.id], zoneIds: [zoneRef.id] }),
      admin: true,
    });
  });
  await getAuth().setCustomUserClaims(me.uid, { ...(await keptClaims(me.uid)), orgId, role, admin: true });
  // Their path starts today, not after the next hourly run.
  await fillNow(orgId, { userId: me.uid });
  return { orgId };
}

/** "Just me": anyone signed in with an email, 16 or over and not in a company, starts a personal site diary. */
export const createSoloDiary = onCall(async (request) =>
  createSoloDiaryFor(signedInWithEmail(request), (request.data ?? {}) as Record<string, unknown>),
);
