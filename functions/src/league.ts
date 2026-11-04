import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import {
  addDays,
  finalWinners,
  firstGroup,
  formGroups,
  isFinalWeek,
  isoWeekId,
  leagueMemberSchema,
  leaguePoints,
  movedTier,
  paths,
  rankGroup,
  weekMoves,
  weekPar,
  weekStartOf,
  type LeagueMember,
  type LeagueTier,
  type Task,
  type UserDoc,
} from '@site-streak/shared';
import { syncOpenPoints } from './openLeague.js';

// Weekly company leagues (rules in packages/shared/src/league.ts). Written only here:
//  - after every award, the week's table is re-ranked by points (rerankLeague);
//  - once a day the hourly job works out each person's par so far this week (refreshPar);
//  - once a week is over on every project, it moves people up and down (closeWeek) and
//    puts everyone into next week's groups (startWeek). In the last week of the month the
//    top of each Diamond group also wins a trophy and a gold lunchbox (the Diamond final).

type Person = UserDoc & { id: string };

/** Who plays: everyone with work on a project. Admins don't have a path. */
export const playsInLeague = (p: Person) => p.role !== 'admin' && p.projectIds.length > 0;

/** Points from XP and par, and each person's place in their group. Small tables, so a full pass is fine. */
export async function rerankLeague(orgId: string, weekId: string) {
  const db = getFirestore();
  const snap = await db.collection(paths.leagueMembers(orgId, weekId)).get();
  const members = snap.docs.map((d) => {
    const weeklyXp = (d.get('weeklyXp') as number | undefined) ?? 0;
    const par = (d.get('par') as number | undefined) ?? 0;
    const tier = (d.get('tier') as LeagueTier | undefined) ?? 'bronze';
    return {
      ref: d.ref,
      userId: d.id,
      weeklyXp,
      points: leaguePoints(weeklyXp, par),
      group: (d.get('group') as string | undefined) ?? firstGroup(tier),
      open: (d.get('open') as LeagueMember['open'] | undefined) ?? null,
      was: { rank: d.get('rank') as unknown, points: d.get('points') as unknown, group: d.get('group') as unknown },
    };
  });
  const batch = db.batch();
  for (const group of new Set(members.map((m) => m.group))) {
    rankGroup(members.filter((m) => m.group === group)).forEach((m, i) => {
      if (m.was.rank !== i + 1 || m.was.points !== m.points || m.was.group !== m.group) {
        batch.set(m.ref, { rank: i + 1, points: m.points, group: m.group }, { merge: true });
      }
    });
  }
  await batch.commit();
  // Companies in the open leagues: the same points there.
  await syncOpenPoints(
    weekId,
    members.flatMap((m) => (m.open && m.was.points !== m.points ? [{ open: m.open, points: m.points }] : [])),
  );
}

/** This person's par for the week of `today`: their tasks due so far, plus ones done early. */
export async function refreshPar(orgId: string, person: Person, today: string) {
  const db = getFirestore();
  const start = weekStartOf(today);
  const end = addDays(start, 6);
  const mine = db.collection(paths.tasks(orgId)).where('assigneeId', '==', person.id);
  const [byDay, byDone] = await Promise.all([
    mine.where('date', '>=', start).where('date', '<=', end).get(),
    mine.where('doneOn', '>=', start).where('doneOn', '<=', end).get(),
  ]);
  const tasks = new Map([...byDay.docs, ...byDone.docs].map((d) => [d.id, d.data() as Task]));
  await db.doc(`${paths.leagueMembers(orgId, isoWeekId(today))}/${person.id}`).set(
    {
      userId: person.id,
      name: person.name,
      avatar: person.avatar,
      costume: person.costume,
      tier: person.league,
      par: weekPar([...tasks.values()], today),
      weeklyXp: FieldValue.increment(0),
    },
    { merge: true },
  );
}

/**
 * The end of a week: final places, then the top of each group moves up a tier and the
 * bottom (and anyone under 20 points) down; in a final week the top of Diamond win trophies.
 * Updates `people` with their new tiers. Safe to run twice: anyone already done for this
 * week is skipped.
 */
export async function closeWeek(orgId: string, weekId: string, people: Person[]) {
  const db = getFirestore();
  await rerankLeague(orgId, weekId);
  const snap = await db.collection(paths.leagueMembers(orgId, weekId)).get();
  const members = snap.docs.flatMap((d) => {
    const parsed = leagueMemberSchema.safeParse(d.data());
    return parsed.success ? [{ ...parsed.data, group: parsed.data.group ?? firstGroup(parsed.data.tier) }] : [];
  });
  const final = isFinalWeek(weekId);
  const batch = db.batch();
  let moved = 0;
  for (const group of new Set(members.map((m) => m.group))) {
    const ranked = rankGroup(members.filter((m) => m.group === group));
    const moves = weekMoves(ranked);
    const winners = final ? finalWinners(ranked.filter((m) => m.tier === 'diamond')) : new Map<string, number>();
    for (const m of ranked) {
      const person = people.find((p) => p.id === m.userId);
      if (!person || person.lastLeague?.weekId === weekId) continue;
      const move = moves.get(m.userId) ?? 'stay';
      person.league = movedTier(m.tier, move);
      person.lastLeague = { weekId, tier: m.tier, rank: m.rank, points: m.points, move };
      const place = winners.get(m.userId);
      // Added, not rewritten, so a box opened while this runs can't come back.
      const trophy = { weekId, place, points: m.points };
      const prize = place ? { trophies: FieldValue.arrayUnion(trophy), finalBoxes: FieldValue.arrayUnion(weekId) } : {};
      batch.update(db.doc(`${paths.users(orgId)}/${person.id}`), { league: person.league, lastLeague: person.lastLeague, ...prize });
      if (move !== 'stay') moved++;
    }
  }
  await batch.commit();
  return moved;
}

/** Puts everyone who plays into this week's groups, keeping any XP they've already earned in it. */
export async function startWeek(orgId: string, weekId: string, people: Person[]) {
  const db = getFirestore();
  const players = people.filter(playsInLeague);
  const groups = formGroups(
    players.map((p) => ({ userId: p.id, tier: p.league })),
    weekId,
  );
  const batch = db.batch();
  for (const p of players) {
    batch.set(
      db.doc(`${paths.leagueMembers(orgId, weekId)}/${p.id}`),
      { userId: p.id, name: p.name, avatar: p.avatar, costume: p.costume, tier: p.league, group: groups.get(p.id), weeklyXp: FieldValue.increment(0), par: FieldValue.increment(0) },
      { merge: true },
    );
  }
  await batch.commit();
}
