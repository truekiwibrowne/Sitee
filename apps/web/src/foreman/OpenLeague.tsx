import { Fragment } from 'react';
import { collection, query, where } from 'firebase/firestore';
import {
  LEAGUE_MIN_POINTS,
  LEAGUE_TIERS,
  leagueMemberSchema,
  leagueMoves,
  movedTier,
  openMemberSchema,
  openWeekAt,
  paths,
  rankGroup,
  SOLO_OPEN_LEAGUE_DAYS,
  soloReadyForOpen,
  TIER_LABEL,
  type UserDoc,
} from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';
import { useNow } from '../data/useNow';
import { Avatar } from '../ui/Avatar';
import { TierShield } from './StatusChips';
import { ordinal } from './LeagueScreen';

// The open league: this week's group of up to 30 people from other companies (all roles), on
// its own Bronze → Diamond ladder. Rows hold only a first name, character and standing
// (functions/src/openLeague.ts); this person's company row says which one is theirs.

/** `solo`: a company of one (docs/SOLO_PLAY.md), who joins the open boards after a few full days. */
export function OpenLeague({ orgId, uid, user, daysLeft, solo = false }: { orgId: string; uid: string; user: UserDoc; daysLeft: string; solo?: boolean }) {
  const now = useNow();
  const week = openWeekAt(now);
  const { data: me } = useDocData(`${paths.leagueMembers(orgId, week)}/${uid}`, leagueMemberSchema);
  const open = me?.open ?? null;
  const q = open ? query(collection(db, paths.openLeagueMembers(week)), where('group', '==', open.group)) : null;
  const { data: rows, loading } = useQueryData(q, `open/${week}/${open?.group}`, openMemberSchema);

  const tier = open?.tier ?? user.openTier;
  const ranked = rankGroup(rows.map((r) => ({ ...r, userId: r.id, weeklyXp: 0 })));
  const moves = leagueMoves(ranked.length);
  const upTo = tier === LEAGUE_TIERS[LEAGUE_TIERS.length - 1] ? null : movedTier(tier, 'up');
  const downTo = tier === LEAGUE_TIERS[0] ? null : movedTier(tier, 'down');
  const myRank = ranked.findIndex((r) => r.id === open?.id) + 1;
  const last = user.lastOpenLeague;
  const keptDays = Object.values(user.streakDays).filter((r) => r === 'kept').length;

  return (
    <>
      <div className="flex items-center gap-4">
        <TierShield tier={tier} size={64} />
        <div>
          <h1 className="text-3xl font-black">Open {TIER_LABEL[tier]}</h1>
          <p className="font-bold text-muted">
            Other companies · {daysLeft}
            {myRank > 0 ? ` · you’re ${ordinal(myRank)}` : ''}
          </p>
        </div>
      </div>

      {last && (
        <div className={`flex items-center gap-3 rounded-card border-2 bg-white p-4 ${last.move === 'up' ? 'border-teal' : 'border-card-line'}`}>
          <TierShield tier={movedTier(last.tier, last.move)} size={40} />
          <p className="text-[15px] leading-snug">
            <span className="font-black">
              Last week: {ordinal(last.rank)} in Open {TIER_LABEL[last.tier]} with {last.points} points.
            </span>{' '}
            {last.move === 'up' ? `You moved up to Open ${TIER_LABEL[movedTier(last.tier, 'up')]}!` : last.move === 'down' ? 'You moved down. Win it back this week.' : 'You stayed put.'}
          </p>
        </div>
      )}

      <section className="flex flex-col gap-1.5" aria-label="This week’s open table">
        {!open && !solo && (
          <p className="rounded-card border-2 border-card-line bg-white p-4 text-[15px]">
            Your company has joined the open leaderboards. You’ll be put in a group with people from other companies when the next week starts (Monday).
          </p>
        )}
        {!open && solo && (
          <p className="rounded-card border-2 border-card-line bg-white p-4 text-[15px]">
            {soloReadyForOpen(user)
              ? 'You’re in! You’ll be put in a group with people from other companies when the next week starts (Monday).'
              : `Do everything on your path on ${SOLO_OPEN_LEAGUE_DAYS} days and you’ll join the open leaderboards, against people from other companies. So far: ${Math.min(keptDays, SOLO_OPEN_LEAGUE_DAYS)} of ${SOLO_OPEN_LEAGUE_DAYS}.`}
          </p>
        )}
        {open && loading && <p className="text-muted">Loading the table…</p>}
        <ol className="flex flex-col gap-1.5">
          {ranked.map((m, i) => {
            const mine = m.id === open?.id;
            return (
              <Fragment key={m.id}>
                <li
                  className={`flex items-center gap-3 rounded-btn border-2 px-3 py-2 ${mine ? 'border-ink bg-yellow/30' : 'border-card-line bg-white'}`}
                  aria-current={mine ? 'true' : undefined}
                >
                  <span className="w-7 shrink-0 text-center font-black text-muted">{i + 1}</span>
                  <Avatar id={m.avatar} size={36} costume={m.costume} />
                  <span className="min-w-0 flex-1 truncate font-black">{mine ? 'You' : m.firstName}</span>
                  <span className="shrink-0 font-black">
                    {m.points} <span className="text-sm font-bold text-muted">pts</span>
                  </span>
                </li>
                {upTo && moves > 0 && i === moves - 1 && i < ranked.length - 1 && (
                  <li aria-hidden="true" className="flex items-center gap-2 py-1 text-xs font-black text-teal-shadow">
                    <span className="h-0.5 flex-1 bg-teal" /> ↑ Top {moves} move up to Open {TIER_LABEL[upTo]} <span className="h-0.5 flex-1 bg-teal" />
                  </li>
                )}
                {downTo && moves > 0 && i === ranked.length - moves - 1 && (
                  <li aria-hidden="true" className="flex items-center gap-2 py-1 text-xs font-black text-coral-shadow">
                    <span className="h-0.5 flex-1 bg-coral" /> ↓ Bottom {moves} move down to Open {TIER_LABEL[downTo]} <span className="h-0.5 flex-1 bg-coral" />
                  </li>
                )}
              </Fragment>
            );
          })}
        </ol>
      </section>

      <section className="flex flex-col gap-2 rounded-card border-2 border-card-line bg-white p-4 text-sm">
        <h2 className="text-lg font-black">How the open leaderboard works</h2>
        <p>
          {solo ? 'Points come from doing your own tasks well and on time' : 'Same points as your company leaderboard'}, so every role competes fairly. You’re up against up to 30 people from other companies, on a separate Bronze → Diamond
          ladder: each week the top 3 move up and the bottom 3, plus anyone under {LEAGUE_MIN_POINTS} points, move down.
        </p>
        <p>They see only your first name, your character (with its costume) and your points and place. Never your surname, company or anything else.</p>
      </section>
    </>
  );
}
