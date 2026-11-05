import { useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import {
  addDays,
  localDateIn,
  MAX_STREAK_FREEZES,
  monthEndOf,
  nextMilestone,
  orgSchema,
  paths,
  projectSchema,
  STREAK_MILESTONES,
  userSchema,
  weekdayOf,
  type OpenedLunchbox,
  type StreakDayResult,
} from '@site-streak/shared';
import { functions } from '../lib/firebase';
import { useDocData } from '../data/useFirestore';
import { useNow } from '../data/useNow';
import { tapHaptic } from '../device/haptics';
import { messageOf } from '../admin/api';
import { Button } from '../ui/Button';
import { ErrorNote } from '../ui/Field';
import { OpenLunchbox, TIER_COLOUR } from './Lunchbox';
import { LunchboxReveal } from './LunchboxReveal';
import { FlameIcon } from './StatusChips';
import { CheckIcon } from '../ui/Icons';

// The streak: how long, the best so far, rain days held (streak freezes in the code), this month day by day, and the
// milestones (each a gold lunchbox). The rules are in packages/shared/src/streak.ts.

const callOpenStreakBox = httpsCallable<{ days: number }, OpenedLunchbox>(functions, 'openStreakBox');
const callBuyFreeze = httpsCallable<void, { price: number; streakFreezes: number }>(functions, 'buyStreakFreeze');

const DAY_STYLE: Record<StreakDayResult, { cell: string; label: string }> = {
  kept: { cell: 'bg-coral text-white border-coral-shadow', label: 'kept' },
  frozen: { cell: 'bg-sky text-white border-sky-shadow', label: 'rain day' },
  missed: { cell: 'bg-locked text-locked-ink border-locked-shadow line-through', label: 'missed' },
};

/** A rain day (in the code, a streak freeze): a cloud with rain. */
function RainDayIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true" fill={filled ? '#8EC9F2' : '#E6E1D6'} stroke={filled ? '#4F93C4' : '#C9C2B3'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 15a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 7.5a3.75 3.75 0 0 1 .5 7.5z" />
      <path d="M8 18.5l-1 2M12 18.5l-1 2M16 18.5l-1 2" fill="none" />
    </svg>
  );
}

export function StreakScreen({ orgId, uid, onBack }: { orgId: string; uid: string; onBack: () => void }) {
  const now = useNow();
  const { data: user } = useDocData(`${paths.users(orgId)}/${uid}`, userSchema);
  const projectId = user?.projectIds[0];
  const { data: project } = useDocData(projectId ? `${paths.projects(orgId)}/${projectId}` : null, projectSchema);
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  const [opening, setOpening] = useState(false);
  const [buying, setBuying] = useState(false);
  const [bought, setBought] = useState<string | null>(null);
  const [reveal, setReveal] = useState<OpenedLunchbox | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;
  const today = localDateIn(project?.timezone ?? 'UTC', now);
  const monthStart = `${today.slice(0, 8)}01`;
  const monthName = new Date(`${monthStart}T12:00:00Z`).toLocaleString(undefined, { month: 'long', timeZone: 'UTC' });
  // Monday-first grid: blanks before the 1st.
  const lead = (weekdayOf(monthStart) + 6) % 7;
  const dates: string[] = [];
  for (let d = monthStart; d <= monthEndOf(today); d = addDays(d, 1)) dates.push(d);
  const kept = dates.filter((d) => user.streakDays[d] === 'kept').length;
  const next = nextMilestone(user.streak);
  const waitingBox = user.streakBoxes[0];

  async function buyFreeze() {
    setBuying(true);
    setError(null);
    setBought(null);
    try {
      const { data } = await callBuyFreeze();
      tapHaptic();
      setBought(`Bought for ${data.price} XP. You have ${data.streakFreezes} of ${MAX_STREAK_FREEZES}.`);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBuying(false);
    }
  }

  async function openBox(days: number) {
    setOpening(true);
    setError(null);
    try {
      const { data } = await callOpenStreakBox({ days });
      tapHaptic();
      setReveal(data);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setOpening(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-[430px] flex-col gap-5 px-5 pt-[max(16px,env(safe-area-inset-top))] pb-8">
      <button type="button" onClick={onBack} className="min-h-11 self-start font-bold text-muted underline">
        ← Back
      </button>

      <div className="flex items-center gap-4">
        <FlameIcon size={72} />
        <div>
          <h1 className="text-4xl font-black text-coral-shadow">{user.streak}-day streak</h1>
          <p className="font-bold text-muted">Best: {Math.max(user.bestStreak, user.streak)} days</p>
        </div>
      </div>
      <p className="text-[15px] leading-snug">
        Finish everything due on your path by the end of its day to keep it going. Days with nothing due don’t count against you.
      </p>

      {waitingBox && (
        <div className="flex items-center gap-3 rounded-card border-2 border-yellow-shadow bg-white p-4">
          <OpenLunchbox tin={TIER_COLOUR.gold} />
          <div className="flex flex-1 flex-col gap-2">
            <p className="font-black">You won a gold lunchbox for a {waitingBox}-day streak!</p>
            <Button disabled={opening} onClick={() => void openBox(waitingBox)}>
              {opening ? 'Opening…' : 'Open it'}
            </Button>
          </div>
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>

      <section className="flex flex-col gap-2 rounded-card border-2 border-card-line bg-white p-4">
        <h2 className="text-lg font-black">Rain days</h2>
        <div className="flex gap-2" aria-label={`${user.streakFreezes} of ${MAX_STREAK_FREEZES} rain days`}>
          {Array.from({ length: MAX_STREAK_FREEZES }, (_, i) => (
            <RainDayIcon key={i} filled={i < user.streakFreezes} />
          ))}
        </div>
        <p className="text-sm text-muted">A rain day covers a day you miss (weather, sick, a day off) so your streak carries on. You can hold {MAX_STREAK_FREEZES}; win them in lunchboxes or buy them with XP.</p>
        {org && user.streakFreezes < MAX_STREAK_FREEZES && (
          <>
            <Button variant="ghost" caps={false} disabled={buying || user.xpTotal < org.prices.streakFreeze} onClick={() => void buyFreeze()}>
              {buying ? 'Buying…' : `Buy a rain day · ${org.prices.streakFreeze} XP`}
            </Button>
            <p className="text-xs text-muted">
              {user.xpTotal < org.prices.streakFreeze
                ? `You have ${user.xpTotal} XP: not enough yet.`
                : 'Comes off your XP and this week’s leaderboard.'}
            </p>
          </>
        )}
        {bought && (
          <p role="status" className="text-sm font-bold text-teal-shadow">
            {bought}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-black">{monthName}</h2>
          <span className="text-sm font-bold text-muted">{kept} {kept === 1 ? 'day' : 'days'} kept</span>
        </div>
        <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-bold text-muted" aria-hidden="true">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <ol className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: lead }, (_, i) => (
            <li key={`blank-${i}`} aria-hidden="true" />
          ))}
          {dates.map((d) => {
            const result = user.streakDays[d];
            const style = result ? DAY_STYLE[result] : null;
            const day = Number(d.slice(8));
            const label = result ? style!.label : d === today ? 'today' : d > today ? 'to come' : 'nothing due';
            return (
              <li
                key={d}
                aria-label={`${monthName} ${day}: ${label}`}
                className={`flex aspect-square items-center justify-center rounded-full border-2 text-sm font-black ${
                  style ? style.cell : d === today ? 'border-coral bg-white text-ink' : d > today ? 'border-transparent text-muted/60' : 'border-transparent text-muted'
                }`}
              >
                {day}
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold text-muted">
          <span className="flex items-center gap-1"><span className="size-3 rounded-full bg-coral" /> Kept</span>
          <span className="flex items-center gap-1"><span className="size-3 rounded-full bg-sky" /> Rain day</span>
          <span className="flex items-center gap-1"><span className="size-3 rounded-full bg-locked" /> Missed</span>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
        <h2 className="text-lg font-black">Milestones</h2>
        {STREAK_MILESTONES.map((m) => {
          const reached = user.streak >= m;
          return (
            <div key={m} className="flex flex-col gap-1">
              <div className="flex justify-between text-sm font-bold">
                <span>{m} days: a gold lunchbox</span>
                <span className={reached ? 'text-teal-shadow' : 'text-muted'}>{reached ? <>Reached <CheckIcon /></> : `${user.streak}/${m}`}</span>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-locked">
                <div className={`h-full rounded-full ${reached ? 'bg-teal' : 'bg-coral'}`} style={{ width: `${Math.min(100, (user.streak / m) * 100)}%` }} />
              </div>
            </div>
          );
        })}
        <p className="text-sm text-muted">
          {next ? `${next - user.streak} more ${next - user.streak === 1 ? 'day' : 'days'} to the next one.` : 'Every milestone reached. Legend.'} Lose the streak and they can be won again.
        </p>
      </section>

      {reveal && <LunchboxReveal reward={reveal} avatar={user.avatar} onClose={() => setReveal(null)} />}
    </div>
  );
}
