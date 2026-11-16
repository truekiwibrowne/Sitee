import { createHash } from 'node:crypto';
import { getFirestore } from 'firebase-admin/firestore';
import {
  firstNameOf,
  formGroups,
  leagueMemberSchema,
  movedTier,
  openWeekAt,
  paths,
  rankGroup,
  soloReadyForOpen,
  userSchema,
  weekMoves,
  type LeagueMember,
  type LeagueTier,
  type OpenMember,
  type UserDoc,
} from '@site-streak/shared';
import { playsInLeague } from './league.js';

// Open leagues: everyone in the companies whose admin switched them on, all roles together,
// in groups of up to 30 across companies, on their own Bronze → Diamond ladder. Points are the
// same as in their company league (copied over after every award). Other companies only ever
// see a first name, the character and costume, and the standing: rows live outside every org
// (openLeagues/{week}/members) under an id that can't be traced back to a person or company.
// The week turns at Monday 12:00 UTC, once Sunday is over everywhere (runOpenLeague, in the
// hourly job).

/** A person's anonymous row id in the open leagues. */
export const openIdFor = (orgId: string, uid: string) => createHash('sha256').update(`${orgId}/${uid}`).digest('hex').slice(0, 24);

/** Places in the given open groups, by points (ties: a fixed order). */
export async function rerankOpenGroups(weekId: string, groups: Iterable<string>) {
  const db = getFirestore();
  for (const group of new Set(groups)) {
    const snap = await db.collection(paths.openLeagueMembers(weekId)).where('group', '==', group).get();
    const ranked = rankGroup(snap.docs.map((d) => ({ ref: d.ref, userId: d.id, points: (d.get('points') as number) ?? 0, weeklyXp: 0, was: d.get('rank') as number })));
    const batch = db.batch();
    ranked.forEach((m, i) => {
      if (m.was !== i + 1) batch.update(m.ref, { rank: i + 1 });
    });
    await batch.commit();
  }
}

/** After a company's points changed (rerankLeague): copy them to the open rows, and re-rank those groups. */
export async function syncOpenPoints(weekId: string, changed: { open: NonNullable<LeagueMember['open']>; points: number }[]) {
  if (changed.length === 0) return;
  const db = getFirestore();
  const batch = db.batch();
  for (const c of changed) batch.set(db.doc(`${paths.openLeagueMembers(weekId)}/${c.open.id}`), { points: c.points }, { merge: true });
  await batch.commit();
  await rerankOpenGroups(
    weekId,
    changed.map((c) => c.open.group),
  );
}

type Player = { orgId: string; uid: string; openId: string; user: UserDoc; member: (LeagueMember & { exists: true }) | null };

/**
 * Everyone in the open leagues this week: people who play, in real companies that switched them on.
 * Solo players (a company of one, docs/SOLO_PLAY.md) join once they've had a few full days.
 */
async function openPlayers(weekId: string): Promise<Player[]> {
  const db = getFirestore();
  const orgs = await db.collection('orgs').where('openLeague', '==', true).where('demo', '==', false).get();
  const players: Player[] = [];
  for (const org of orgs.docs) {
    const solo = org.get('solo') === true;
    const [users, members] = await Promise.all([db.collection(paths.users(org.id)).get(), db.collection(paths.leagueMembers(org.id, weekId)).get()]);
    const byUid = new Map(members.docs.map((d) => [d.id, leagueMemberSchema.safeParse(d.data())]));
    for (const d of users.docs) {
      const user = { ...userSchema.parse(d.data()), id: d.id };
      if (!playsInLeague(user) || (solo && !soloReadyForOpen(user))) continue;
      const m = byUid.get(d.id);
      players.push({ orgId: org.id, uid: d.id, openId: openIdFor(org.id, d.id), user, member: m?.success ? { ...m.data, exists: true } : null });
    }
  }
  return players;
}

/** The end of an open week: the top of each group moves up their open tier, the bottom down. */
async function closeOpenWeek(weekId: string) {
  const db = getFirestore();
  const players = (await openPlayers(weekId)).filter((p) => p.member?.open && p.user.lastOpenLeague?.weekId !== weekId);
  const rows = players.map((p) => ({
    p,
    userId: p.openId,
    tier: p.member!.open!.tier,
    group: p.member!.open!.group,
    points: p.member!.points,
    weeklyXp: p.member!.weeklyXp,
    par: p.member!.par,
  }));
  const batch = db.batch();
  let moved = 0;
  for (const group of new Set(rows.map((r) => r.group))) {
    const ranked = rankGroup(rows.filter((r) => r.group === group));
    const moves = weekMoves(ranked);
    ranked.forEach((r, i) => {
      const move = moves.get(r.userId) ?? 'stay';
      const openTier: LeagueTier = movedTier(r.tier, move);
      batch.update(db.doc(`${paths.users(r.p.orgId)}/${r.p.uid}`), {
        openTier,
        lastOpenLeague: { weekId, tier: r.tier, rank: i + 1, points: r.points, move },
      });
      if (move !== 'stay') moved++;
    });
  }
  await batch.commit();
  return moved;
}

/** A new open week: everyone into groups by open tier, mixed across companies. */
async function startOpenWeek(weekId: string) {
  const db = getFirestore();
  const players = await openPlayers(weekId);
  const groups = formGroups(
    players.map((p) => ({ userId: p.openId, tier: p.user.openTier })),
    weekId,
  );
  const writer = db.bulkWriter();
  for (const p of players) {
    const group = groups.get(p.openId)!;
    const row: OpenMember = {
      firstName: firstNameOf(p.user.name),
      avatar: p.user.avatar,
      costume: p.user.costume,
      tier: p.user.openTier,
      group,
      points: p.member?.points ?? 0,
      rank: 1,
    };
    void writer.set(db.doc(`${paths.openLeagueMembers(weekId)}/${p.openId}`), row);
    // Their company row says where they are, so awards reach the open table and the app can find it.
    if (p.member) void writer.update(db.doc(`${paths.leagueMembers(p.orgId, weekId)}/${p.uid}`), { open: { id: p.openId, group, tier: p.user.openTier } });
  }
  await writer.close();
  await rerankOpenGroups(weekId, groups.values());
  return players.length;
}

/** Once an open week is over everywhere: its results, then next week's groups. Safe to run every hour. */
export async function runOpenLeague(now: Date = new Date()) {
  const db = getFirestore();
  const week = openWeekAt(now);
  const stateRef = db.doc(paths.openLeagueState);
  const state = (await stateRef.get()).get('week') as string | undefined;
  if (state === week) return { moved: 0, started: 0 };
  const moved = state && state < week ? await closeOpenWeek(state) : 0;
  const started = await startOpenWeek(week);
  await stateRef.set({ week });
  return { moved, started };
}
