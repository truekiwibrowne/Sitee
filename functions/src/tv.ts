import { randomInt } from 'node:crypto';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { isDocId, MAX_TVS, paths, TV_CODE_MINUTES, tvPairingSchema, type Display } from '@site-streak/shared';
import { requireAdmin } from './admin.js';

// Pairing office TVs (docs/DASHBOARD.md). The TV opens /tv, signs in anonymously and asks for
// a code (startTvPairing). The admin types the code on the dashboard (pairTv): the TV gets the
// claim displayOrgId, which lets it read only its company's dashboard and its own settings,
// and a record under orgs/{orgId}/displays. Unpairing deletes both the record and the TV's
// anonymous sign-in, so it's cut off at once and goes back to showing a code.

/** Codes handed out per day across all companies: anyone can open /tv, so it's capped. */
const DAILY_CODES = 500;
const CODE = /^\d{6}$/;

const pairingRef = (code: string) => getFirestore().doc(`${paths.tvPairings}/${code}`);

/** A TV asks for a code: its current one if it hasn't run out, otherwise a new one. */
export async function startTvPairingFor(uid: string, now: Date = new Date()) {
  const db = getFirestore();
  const mine = await db.collection(paths.tvPairings).where('uid', '==', uid).get();
  const live = mine.docs.find((d) => (d.get('expiresAt') as Timestamp).toMillis() > now.getTime() + 60_000 && !d.get('pairedOrgId'));
  if (live) return { code: live.id, expiresAt: (live.get('expiresAt') as Timestamp).toMillis() };

  const day = now.toISOString().slice(0, 10);
  const counter = db.doc('system/tvPairing');
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(counter);
    const count = snap.get('day') === day ? ((snap.get('count') as number | undefined) ?? 0) : 0;
    if (count >= DAILY_CODES) throw new HttpsError('resource-exhausted', 'Too many TVs are pairing today. Try again tomorrow.');
    tx.set(counter, { day, count: count + 1 });
  });

  const expiresAt = Timestamp.fromMillis(now.getTime() + TV_CODE_MINUTES * 60_000);
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    try {
      await pairingRef(code).create({ uid, expiresAt, pairedOrgId: null, createdAt: Timestamp.fromDate(now) });
      // Its older codes are no use now.
      await Promise.all(mine.docs.map((d) => d.ref.delete()));
      return { code, expiresAt: expiresAt.toMillis() };
    } catch (err) {
      // Taken by another TV (ALREADY_EXISTS): try another number.
      if ((err as { code?: number }).code !== 6) throw err;
    }
  }
  throw new HttpsError('unavailable', 'Couldn’t make a code. Try again.');
}

/** The admin types the TV's code and a name for it. */
export async function pairTvFor(admin: { uid: string; orgId: string }, data: Record<string, unknown>, now: Date = new Date()) {
  const db = getFirestore();
  const code = typeof data.code === 'string' ? data.code.replace(/\s/g, '') : '';
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!CODE.test(code)) throw new HttpsError('invalid-argument', 'Type the 6 numbers the TV shows.');
  if (!name || name.length > 40) throw new HttpsError('invalid-argument', 'Give the TV a name, like “Reception” (up to 40 letters).');

  const wrong = new HttpsError('not-found', 'That code isn’t right or has run out. Check the TV: it shows a new one every 10 minutes.');
  const snap = await pairingRef(code).get();
  const parsed = tvPairingSchema.safeParse(snap.data());
  if (!parsed.success || parsed.data.pairedOrgId || parsed.data.expiresAt.toMillis() < now.getTime()) throw wrong;
  const tvUid = parsed.data.uid;
  const displays = db.collection(paths.displays(admin.orgId));
  if ((await displays.count().get()).data().count >= MAX_TVS) throw new HttpsError('resource-exhausted', `A company can have up to ${MAX_TVS} TVs. Unpair one first.`);

  // The claim first: the TV refreshes its sign-in as soon as it sees it's paired.
  const tvUser = await getAuth().getUser(tvUid).catch(() => null);
  if (!tvUser || tvUser.providerData.length > 0) throw wrong; // Only a TV's anonymous sign-in can be paired.
  await getAuth().setCustomUserClaims(tvUid, { displayOrgId: admin.orgId });

  const display: Omit<Display, 'pairedAt' | 'lastSeenAt'> & { pairedAt: Timestamp; lastSeenAt: null } = {
    name,
    view: 'grid',
    seconds: 15,
    from: '06:00',
    to: '18:00',
    hidden: [],
    pairedAt: Timestamp.fromDate(now),
    pairedById: admin.uid,
    lastSeenAt: null,
  };
  await db.runTransaction(async (tx) => {
    const again = await tx.get(pairingRef(code));
    if (again.get('pairedOrgId')) throw wrong;
    tx.set(displays.doc(tvUid), display);
    tx.update(again.ref, { pairedOrgId: admin.orgId });
  });
  return { tvId: tvUid };
}

/** The admin unpairs a TV: it loses access at once and goes back to showing a code. */
export async function unpairTvFor(admin: { orgId: string }, data: Record<string, unknown>) {
  const tvId = isDocId(data.tvId) ? data.tvId : '';
  if (!tvId) throw new HttpsError('not-found', 'That TV isn’t paired to your company.');
  const ref = getFirestore().doc(`${paths.displays(admin.orgId)}/${tvId}`);
  if (!(await ref.get()).exists) throw new HttpsError('not-found', 'That TV isn’t paired to your company.');
  await ref.delete();
  await getAuth()
    .deleteUser(tvId)
    .catch(() => undefined);
  return { tvId };
}

/** Codes past their time, for the hourly job. */
export async function cleanupTvPairings(now: Date = new Date()) {
  const db = getFirestore();
  const old = await db
    .collection(paths.tvPairings)
    .where('expiresAt', '<', Timestamp.fromMillis(now.getTime() - 60 * 60_000))
    .limit(200)
    .get();
  const batch = db.batch();
  old.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  return old.size;
}

const signedInUid = (request: CallableRequest) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Open this page again to get a code.');
  if (request.auth.token.displayOrgId) throw new HttpsError('failed-precondition', 'This TV is already paired.');
  if (request.auth.token.orgId) throw new HttpsError('failed-precondition', 'Open the TV page on the TV, not signed in to the app.');
  return request.auth.uid;
};

export const startTvPairing = onCall((request) => startTvPairingFor(signedInUid(request)));
export const pairTv = onCall((request) => pairTvFor(requireAdmin(request), (request.data ?? {}) as Record<string, unknown>));
export const unpairTv = onCall((request) => unpairTvFor(requireAdmin(request), (request.data ?? {}) as Record<string, unknown>));
