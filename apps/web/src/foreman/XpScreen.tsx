import { collection, orderBy, query, where } from 'firebase/firestore';
import {
  levelFor,
  localDateIn,
  orgSchema,
  paths,
  projectSchema,
  userSchema,
  weekStartOf,
  xpEventSchema,
  type XpEvent,
} from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';
import { useNow } from '../data/useNow';
import { GemIcon } from './StatusChips';
import { dayLabel } from './TaskList';

// XP: the total and level, today against the daily cap, this week, and what each award
// was for, with the sum behind it. Awards are made only by Cloud Functions (packages/shared/src/xp.ts).

const SOURCE_LABEL: Record<XpEvent['source'], string> = {
  review: 'Task',
  reviewGiven: 'Review',
  lunchbox: 'Lunchbox',
  training: 'Lesson',
  quest: 'Team quest',
  adjustment: 'Adjustment',
  purchase: 'Spent',
};

const STARS: Record<number, number> = { 0.5: 1, 1: 2, 1.5: 3 };
const times = (n: number) => `×${Number(n.toFixed(2))}`;

/** The sum behind an award, e.g. "50 × 3 stars ×1.5 × early ×1.25 × quick ×1.1". */
export function explainXp(e: Pick<XpEvent, 'source' | 'base' | 'multiplier' | 'breakdown' | 'amount' | 'reviewId'>): string {
  const parts: string[] = [];
  if (e.source === 'review' && e.breakdown) {
    const { stars = 1, earliness = 1, speed = 1 } = e.breakdown;
    parts.push(`${e.base}`, `${STARS[stars] ?? '?'} ${STARS[stars] === 1 ? 'star' : 'stars'}${e.reviewId ? '' : ' (no review)'} ${times(stars)}`);
    if (earliness > 1) parts.push(`early ${times(earliness)}`);
    if (earliness < 1) parts.push(`late ${times(earliness)}`);
    if (speed > 1) parts.push(`quick ${times(speed)}`);
  } else if (e.source === 'reviewGiven') {
    parts.push('For checking a report');
  } else if (e.source === 'lunchbox') {
    parts.push('Out of the box');
  } else if (e.source === 'purchase') {
    parts.push('Spent in the shop');
  } else if (e.source === 'training') {
    const earliness = e.breakdown?.earliness ?? e.multiplier;
    parts.push(`${e.base} for right answers`);
    if (earliness > 1) parts.push(`early ${times(earliness)}`);
    if (earliness < 1) parts.push(`late ${times(earliness)}`);
  } else if (e.multiplier !== 1) {
    parts.push(`${e.base}`, times(e.multiplier));
  }
  const full = Math.round(e.base * e.multiplier);
  const sum = parts.length > 1 ? `${parts.join(' × ')} = ${full}` : parts.join('');
  return [sum, e.amount < full ? 'daily cap reached' : null].filter(Boolean).join(' · ');
}

export function XpScreen({ orgId, uid, onBack }: { orgId: string; uid: string; onBack: () => void }) {
  const now = useNow();
  const { data: user } = useDocData(`${paths.users(orgId)}/${uid}`, userSchema);
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  const projectId = user?.projectIds[0];
  const { data: project } = useDocData(projectId ? `${paths.projects(orgId)}/${projectId}` : null, projectSchema);
  const today = localDateIn(project?.timezone ?? 'UTC', now);
  const weekStart = weekStartOf(today);
  const monthStart = `${today.slice(0, 8)}01`;
  // This month's awards (and the start of a week that began last month).
  const from = weekStart < monthStart ? weekStart : monthStart;
  const q = query(collection(db, paths.xpEvents(orgId)), where('userId', '==', uid), where('date', '>=', from), orderBy('date', 'desc'));
  const { data: events, loading } = useQueryData(q, `${orgId}/${uid}/xp/${from}`, xpEventSchema);

  if (!user) return null;
  const { level, into, needed } = levelFor(user.xpTotal);
  const sum = (list: XpEvent[]) => list.reduce((n, e) => n + e.amount, 0);
  const todayXp = sum(events.filter((e) => e.date === today));
  const weekXp = sum(events.filter((e) => e.date >= weekStart));
  const cap = org?.dailyXpCap ?? null;
  const shown = events
    .filter((e) => e.date >= monthStart && e.amount !== 0)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.toMillis() - a.createdAt.toMillis());
  const byDay = [...new Set(shown.map((e) => e.date))].map((date) => ({ date, items: shown.filter((e) => e.date === date) }));

  return (
    <div className="mx-auto flex min-h-dvh max-w-[430px] flex-col gap-5 px-5 pt-[max(16px,env(safe-area-inset-top))] pb-8">
      <button type="button" onClick={onBack} className="min-h-11 self-start font-bold text-muted underline">
        ← Back
      </button>

      <div className="flex items-center gap-4">
        <GemIcon size={72} />
        <div>
          <h1 className="text-4xl font-black text-teal-shadow">{user.xpTotal.toLocaleString('en-US')} XP</h1>
          <p className="font-bold text-muted">Level {level}</p>
        </div>
      </div>

      <section className="flex flex-col gap-2 rounded-card border-2 border-card-line bg-white p-4">
        <div className="flex justify-between text-sm font-bold">
          <span>Level {level + 1}</span>
          <span className="text-muted">
            {into.toLocaleString('en-US')} / {needed.toLocaleString('en-US')} XP
          </span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-locked" role="progressbar" aria-label={`Level ${level + 1}`} aria-valuemin={0} aria-valuemax={needed} aria-valuenow={into}>
          <div className="h-full rounded-full bg-teal" style={{ width: `${(into / needed) * 100}%` }} />
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <section className="flex flex-col rounded-card border-2 border-card-line bg-white p-4">
          <span className="text-sm font-bold text-muted">Today</span>
          <span className="text-2xl font-black">{todayXp}</span>
          {cap && <span className="text-sm text-muted">of {cap} a day</span>}
          {cap && (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-locked">
              <div className="h-full rounded-full bg-yellow" style={{ width: `${Math.min(100, (todayXp / cap) * 100)}%` }} />
            </div>
          )}
        </section>
        <section className="flex flex-col rounded-card border-2 border-card-line bg-white p-4">
          <span className="text-sm font-bold text-muted">This week</span>
          <span className="text-2xl font-black">{weekXp}</span>
          <span className="text-sm text-muted">since Monday</span>
        </section>
      </div>

      <section className="flex flex-col gap-2 rounded-card border-2 border-card-line bg-white p-4 text-sm">
        <h2 className="text-lg font-black">How XP works</h2>
        <p>
          Each task’s XP × the stars your checker gives (1 star ×0.5, 2 stars ×1, 3 stars ×1.5) × how early you sent it (4 hours early ×1.25, 2 hours ×1.1, late ×0.5) × quick (done
          within 10 minutes of opening ×1.1). Checking someone’s report and lunchboxes earn XP too.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-black">This month</h2>
        {loading && <p className="text-muted">Loading your XP…</p>}
        {!loading && byDay.length === 0 && <p className="text-muted">No XP yet this month. Finish a task to get some.</p>}
        {byDay.map(({ date, items }) => (
          <div key={date} className="flex flex-col gap-1.5">
            <h3 className="text-sm font-black text-muted">
              {date === today ? 'Today' : dayLabel(date)} · {sum(items) < 0 ? `−${-sum(items)}` : sum(items)} XP
            </h3>
            <ul className="flex flex-col gap-1.5">
              {items.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 rounded-btn border-2 border-card-line bg-white px-4 py-2.5">
                  <span className="min-w-0">
                    <span className="block font-black">{e.label ?? SOURCE_LABEL[e.source]}</span>
                    <span className="block text-sm text-muted">{explainXp(e)}</span>
                  </span>
                  <span className={`shrink-0 font-black ${e.amount < 0 ? 'text-coral-shadow' : 'text-teal-shadow'}`}>
                    {e.amount < 0 ? `−${-e.amount}` : `+${e.amount}`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
