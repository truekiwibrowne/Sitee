import { AggregateField, FieldValue, getFirestore, type Transaction } from 'firebase-admin/firestore';
import { capXp, isoWeekId, paths, type LeagueTier, type XpEvent } from '@site-streak/shared';

// XP is only ever written here, by Cloud Functions. Clients can't touch it (see firestore.rules).

/** XP this person has already earned on a project-local day, for the daily cap. */
export async function xpEarnedOn(orgId: string, userId: string, date: string): Promise<number> {
  const snap = await getFirestore()
    .collection(paths.xpEvents(orgId))
    .where('userId', '==', userId)
    .where('date', '==', date)
    .aggregate({ total: AggregateField.sum('amount') })
    .get();
  return snap.data().total ?? 0;
}

type Award = {
  orgId: string;
  /** Deterministic, so a retried trigger can't award twice. */
  eventId: string;
  userId: string;
  tier: LeagueTier;
  source: XpEvent['source'];
  base: number;
  multiplier: number;
  /** For reports: stars × earliness × speed, kept on the ledger entry. */
  breakdown?: Record<string, number>;
  /** What it was for, shown in the person's XP history. */
  label?: string;
  /** Project-local day the XP counts towards. */
  date: string;
  dailyCap: number;
  earnedToday: number;
  taskId: string | null;
  reviewId: string | null;
};

/**
 * Inside a transaction (after all its reads): writes the ledger entry and bumps the
 * person's total and this week's league XP. Returns the XP actually awarded.
 */
export function awardXp(tx: Transaction, a: Award): number {
  const db = getFirestore();
  const amount = capXp(Math.round(a.base * a.multiplier), a.earnedToday, a.dailyCap);
  const event: Omit<XpEvent, 'createdAt'> & { createdAt: FieldValue } = {
    userId: a.userId,
    source: a.source,
    base: a.base,
    multiplier: a.multiplier,
    ...(a.breakdown ? { breakdown: a.breakdown } : {}),
    ...(a.label ? { label: a.label } : {}),
    amount,
    date: a.date,
    taskId: a.taskId,
    reviewId: a.reviewId,
    createdAt: FieldValue.serverTimestamp(),
  };
  // create(): fails the transaction if this award was already made.
  tx.create(db.doc(`${paths.xpEvents(a.orgId)}/${a.eventId}`), event);
  if (amount > 0) {
    tx.update(db.doc(`${paths.users(a.orgId)}/${a.userId}`), { xpTotal: FieldValue.increment(amount) });
    tx.set(
      db.doc(`${paths.leagueMembers(a.orgId, isoWeekId(a.date))}/${a.userId}`),
      { userId: a.userId, tier: a.tier, weeklyXp: FieldValue.increment(amount) },
      { merge: true },
    );
  }
  return amount;
}

type Spend = {
  orgId: string;
  eventId: string;
  userId: string;
  price: number;
  /** e.g. "Retry: Working at height". */
  label: string;
  /** Project-local today. */
  date: string;
  /** This week's league XP as read in the transaction: the league can't go below 0. */
  weeklyXp: number;
  taskId: string | null;
};

/**
 * Inside a transaction (after all its reads; the caller checks they can afford it): XP spent in
 * the shop comes off the person's total and this week's league XP, as a negative ledger entry.
 * It also lowers what counts as earned today, but only by what was spent, so the daily cap
 * still holds on what they keep.
 */
export function spendXp(tx: Transaction, s: Spend) {
  const db = getFirestore();
  const event: Omit<XpEvent, 'createdAt'> & { createdAt: FieldValue } = {
    userId: s.userId,
    source: 'purchase',
    base: -s.price,
    multiplier: 1,
    label: s.label,
    amount: -s.price,
    date: s.date,
    taskId: s.taskId,
    reviewId: null,
    createdAt: FieldValue.serverTimestamp(),
  };
  tx.create(db.doc(`${paths.xpEvents(s.orgId)}/${s.eventId}`), event);
  tx.update(db.doc(`${paths.users(s.orgId)}/${s.userId}`), { xpTotal: FieldValue.increment(-s.price) });
  const fromLeague = Math.min(s.price, s.weeklyXp);
  if (fromLeague > 0) {
    tx.set(db.doc(`${paths.leagueMembers(s.orgId, isoWeekId(s.date))}/${s.userId}`), { weeklyXp: FieldValue.increment(-fromLeague) }, { merge: true });
  }
}
