import { Fragment, useState } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  finalMonthOf,
  finalWinners,
  firstGroup,
  isFinalWeek,
  isoWeekId,
  LEAGUE_MIN_POINTS,
  LEAGUE_TIERS,
  leagueMemberSchema,
  leagueMoves,
  localDateIn,
  movedTier,
  orgSchema,
  paths,
  projectSchema,
  rankGroup,
  TIER_LABEL,
  userSchema,
  weekdayOf,
  type LeagueMember,
  type OpenedLunchbox,
  type Trophy,
  type UserDoc,
} from '@site-streak/shared';
import { db, functions } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';
import { useNow } from '../data/useNow';
import { tapHaptic } from '../device/haptics';
import { messageOf } from '../admin/api';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { ErrorNote } from '../ui/Field';
import { OpenLunchbox, TIER_COLOUR } from './Lunchbox';
import { LunchboxReveal } from './LunchboxReveal';
import { TierShield } from './StatusChips';
import { OpenLeague } from './OpenLeague';
import { TrophyIcon } from '../ui/Icons';

// This week's league: your group (up to 30 from your company in your tier), ranked by points,
// with the move-up and move-down zones, and how last week ended. The last week of each month
// is the Diamond Cup: the top 3 in Diamond win a trophy and a gold lunchbox, opened here.
// Rules: packages/shared/src/league.ts.

const callOpenFinalBox = httpsCallable<{ weekId: string }, OpenedLunchbox>(functions, 'openFinalBox');

/** "2026-W48" → "November 2026": the month a final was for. */
function finalMonthName(weekId: string) {
  return new Date(`${finalMonthOf(weekId)}-15T12:00:00Z`).toLocaleString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** 1 → "1st", 2 → "2nd", 11 → "11th", 23 → "23rd". */
export function ordinal(n: number) {
  const teens = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teens ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

function LastWeek({ last, trophy }: { last: NonNullable<UserDoc['lastLeague']>; trophy: Trophy | undefined }) {
  const now = movedTier(last.tier, last.move);
  const text = trophy
    ? trophy.place === 1
      ? 'You won the Diamond Cup: a trophy and a gold lunchbox!'
      : `${ordinal(trophy.place)} in the Diamond Cup: a trophy and a gold lunchbox!`
    : last.move === 'up'
      ? `You moved up to ${TIER_LABEL[now]}!`
      : last.move === 'down'
        ? `You moved down to ${TIER_LABEL[now]}. Win it back this week.`
        : `You stayed in ${TIER_LABEL[now]}.`;
  return (
    <div className={`flex items-center gap-3 rounded-card border-2 bg-white p-4 ${trophy ? 'border-yellow-shadow' : last.move === 'up' ? 'border-teal' : 'border-card-line'}`}>
      {trophy ? <TrophyIcon place={trophy.place} /> : <TierShield tier={now} size={40} />}
      <p className="text-[15px] leading-snug">
        <span className="font-black">Last week: {ordinal(last.rank)} in {TIER_LABEL[last.tier]} with {last.points} points.</span> {text}
      </p>
    </div>
  );
}

export function LeagueScreen({ orgId, uid }: { orgId: string; uid: string }) {
  const now = useNow();
  const { data: user } = useDocData(`${paths.users(orgId)}/${uid}`, userSchema);
  const projectId = user?.projectIds[0];
  const { data: project } = useDocData(projectId ? `${paths.projects(orgId)}/${projectId}` : null, projectSchema);
  const today = project ? localDateIn(project.timezone, now) : null;
  const weekId = today ? isoWeekId(today) : null;
  const { data: me } = useDocData(weekId ? `${paths.leagueMembers(orgId, weekId)}/${uid}` : null, leagueMemberSchema);
  const tier = me?.tier ?? user?.league ?? 'bronze';
  const group = me?.group ?? firstGroup(tier);
  const q = weekId ? query(collection(db, paths.leagueMembers(orgId, weekId)), where('group', '==', group)) : null;
  const { data: members, loading } = useQueryData(q, `${orgId}/league/${weekId}/${group}`, leagueMemberSchema);
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  const [view, setView] = useState<'company' | 'open'>('company');
  const [opening, setOpening] = useState(false);
  const [reveal, setReveal] = useState<OpenedLunchbox | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;
  const ranked = rankGroup(members);
  const playing = ranked.filter((m) => m.par > 0).length;
  const moves = leagueMoves(playing);
  const upTo = tier === LEAGUE_TIERS[LEAGUE_TIERS.length - 1] ? null : movedTier(tier, 'up');
  const downTo = tier === LEAGUE_TIERS[0] ? null : movedTier(tier, 'down');
  // Days left, counting today; the week ends on Sunday night.
  const daysLeft = today ? 7 - ((weekdayOf(today) + 6) % 7) : null;
  const final = tier === 'diamond' && weekId !== null && isFinalWeek(weekId);
  const prizes = final ? finalWinners(ranked).size : 0;
  const waitingBox = user.finalBoxes[0];
  const lastTrophy = user.trophies.find((t) => t.weekId === user.lastLeague?.weekId);

  async function openBox(boxWeek: string) {
    setOpening(true);
    setError(null);
    try {
      const { data } = await callOpenFinalBox({ weekId: boxWeek });
      tapHaptic();
      setReveal(data);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setOpening(false);
    }
  }

  const row = (m: LeagueMember & { id: string }, i: number) => {
    const mine = m.userId === uid;
    return (
      <li
        className={`flex items-center gap-3 rounded-btn border-2 px-3 py-2 ${mine ? 'border-ink bg-yellow/30' : 'border-card-line bg-white'}`}
        aria-current={mine ? 'true' : undefined}
      >
        <span className="w-7 shrink-0 text-center font-black text-muted">{i + 1}</span>
        {m.avatar ? <Avatar id={m.avatar} size={36} costume={m.costume} /> : <span className="size-9 rounded-full bg-locked" aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate font-black">{mine ? 'You' : m.name || '…'}</span>
        <span className="shrink-0 font-black">
          {m.par > 0 ? m.points : '–'} <span className="text-sm font-bold text-muted">pts</span>
        </span>
      </li>
    );
  };

  const daysText = daysLeft === 1 ? 'Ends tonight' : daysLeft ? `${daysLeft} days left` : 'This week';
  // Companies in the open leagues: a switch between the company table and the open one.
  // Solo players (a company of one) only have the open one, so no switch.
  const views = org?.openLeague && !org.solo ? (
    <div role="tablist" aria-label="Which leaderboard" className="grid grid-cols-2 gap-1 rounded-btn border-2 border-card-line bg-white p-1">
      {(
        [
          ['company', 'My company'],
          ['open', 'Open'],
        ] as const
      ).map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={view === v}
          onClick={() => setView(v)}
          className={`min-h-10 rounded-[10px] text-sm font-black ${view === v ? 'bg-ink text-white' : 'text-muted'}`}
        >
          {label}
        </button>
      ))}
    </div>
  ) : null;

  if (org?.solo || (views && view === 'open')) {
    return (
      <div className="flex flex-col gap-5 px-5 pt-4 pb-8">
        {views}
        <OpenLeague orgId={orgId} uid={uid} user={user} daysLeft={daysText} solo={org?.solo === true} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 px-5 pt-4 pb-8">
      {views}
      <div className="flex items-center gap-4">
        <TierShield tier={tier} size={64} />
        <div>
          <h1 className="text-3xl font-black">{TIER_LABEL[tier]} leaderboard</h1>
          <p className="font-bold text-muted">
            {daysText}
            {me ? ` · you’re ${ordinal(me.rank)}` : ''}
          </p>
        </div>
      </div>

      {waitingBox && (
        <div className="flex items-center gap-3 rounded-card border-2 border-yellow-shadow bg-white p-4">
          <OpenLunchbox tin={TIER_COLOUR.gold} />
          <div className="flex flex-1 flex-col gap-2">
            <p className="font-black">You won a gold lunchbox in the {finalMonthName(waitingBox)} Diamond Cup!</p>
            <Button disabled={opening} onClick={() => void openBox(waitingBox)}>
              {opening ? 'Opening…' : 'Open it'}
            </Button>
          </div>
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>

      {user.lastLeague && <LastWeek last={user.lastLeague} trophy={lastTrophy} />}

      {final && (
        <div className="flex items-center gap-3 rounded-card border-2 border-yellow-shadow bg-yellow/30 p-4">
          <TrophyIcon place={1} />
          <p className="text-[15px] leading-snug">
            <span className="font-black">It’s Diamond Cup week!</span> The top 3 this week win a trophy and a gold lunchbox.
          </p>
        </div>
      )}

      <section className="flex flex-col gap-1.5" aria-label="This week’s table">
        {loading && <p className="text-muted">Loading the table…</p>}
        {!loading && ranked.length === 0 && <p className="text-muted">The table fills up once this week’s tasks start. Finish one to get on it.</p>}
        <ol className="flex flex-col gap-1.5">
          {ranked.map((m, i) => (
            <Fragment key={m.id}>
              {row(m, i)}
              {final && prizes > 0 && i === prizes - 1 && i < ranked.length - 1 && (
                <li aria-hidden="true" className="flex items-center gap-2 py-1 text-xs font-black text-yellow-shadow">
                  <span className="h-0.5 flex-1 bg-yellow" /> <TrophyIcon size={16} /> Top {prizes} win a trophy <span className="h-0.5 flex-1 bg-yellow" />
                </li>
              )}
              {upTo && moves > 0 && i === moves - 1 && i < ranked.length - 1 && (
                <li aria-hidden="true" className="flex items-center gap-2 py-1 text-xs font-black text-teal-shadow">
                  <span className="h-0.5 flex-1 bg-teal" /> ↑ Top {moves} move up to {TIER_LABEL[upTo]} <span className="h-0.5 flex-1 bg-teal" />
                </li>
              )}
              {downTo && moves > 0 && i === playing - moves - 1 && (
                <li aria-hidden="true" className="flex items-center gap-2 py-1 text-xs font-black text-coral-shadow">
                  <span className="h-0.5 flex-1 bg-coral" /> ↓ Bottom {moves} move down to {TIER_LABEL[downTo]} <span className="h-0.5 flex-1 bg-coral" />
                </li>
              )}
            </Fragment>
          ))}
        </ol>
      </section>

      {me && me.par > 0 && (
        <section className="flex flex-col gap-1 rounded-card border-2 border-card-line bg-white p-4 text-sm">
          <h2 className="text-lg font-black">Your points</h2>
          <p>
            Your tasks so far this week are worth <b>{me.par} XP</b> done well and on time. You’ve earned <b>{me.weeklyXp} XP</b>, so you have{' '}
            <b>{me.points} points</b>.
          </p>
        </section>
      )}

      {user.trophies.length > 0 && (
        <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
          <h2 className="text-lg font-black">Trophies</h2>
          <ul className="flex flex-wrap gap-4">
            {[...user.trophies].reverse().map((t) => (
              <li key={t.weekId} className="flex w-24 flex-col items-center gap-1 text-center">
                <TrophyIcon place={t.place} size={48} />
                <span className="text-sm leading-tight font-black">{ordinal(t.place)}</span>
                <span className="text-xs leading-tight font-bold text-muted">{finalMonthName(t.weekId)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-2 rounded-card border-2 border-card-line bg-white p-4 text-sm">
        <h2 className="text-lg font-black">How the leaderboard works</h2>
        <p>
          Points = the XP you earn this week ÷ what your own tasks are worth at 2 stars and on time × 100. So 100 means everything done well and on time, whatever your
          role; early, quick, three-star work scores more.
        </p>
        <p>
          You’re up against up to 30 people from your company in your tier. On Sunday night the top 3 move up a tier and the bottom 3, plus anyone under{' '}
          {LEAGUE_MIN_POINTS} points, move down. Bronze → Silver → Gold → Diamond.
        </p>
        <p>The last week of each month is the Diamond Cup: the top 3 in Diamond win a trophy and a gold lunchbox.</p>
      </section>

      {reveal && <LunchboxReveal reward={reveal} avatar={user.avatar} onClose={() => setReveal(null)} />}
    </div>
  );
}
