import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { CharacterId, CostumeId, DashboardLive, DashboardProject } from '@site-streak/shared';
import { Avatar } from '../ui/Avatar';
import { useCountUp } from '../ui/useCountUp';
import { StarIcon } from '../ui/Icons';
import { FlameIcon } from '../foreman/StatusChips';

// The company dashboard's tiles (docs/DASHBOARD.md), drawn from the live summary. Each fills
// the box its layout gives it and cuts off rather than growing, so a screen never scrolls.

type Card = { name: string; avatar: CharacterId; costume: CostumeId | null };

export function Tile({ kicker, title, aside, className = '', children }: { kicker: string; title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-hidden rounded-[24px] border-2 border-card-line bg-white p-5 ${className}`}>
      <div className="shrink-0">
        <p className="text-xs font-black tracking-widest text-muted uppercase">{kicker}</p>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="truncate text-xl font-black">{title}</h2>
          {aside && <span className="shrink-0 text-sm font-bold text-muted">{aside}</span>}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

const MEDAL = ['bg-yellow shadow-[0_3px_0_var(--color-yellow-shadow)]', 'bg-[#D9DEE6] shadow-[0_3px_0_#9AA4B2]', 'bg-[#E8B07A] shadow-[0_3px_0_#B0753F]'];
const PODIUM = ['bg-yellow shadow-[0_6px_0_var(--color-yellow-shadow)]', 'bg-[#D9DEE6] shadow-[0_6px_0_#9AA4B2]', 'bg-[#E8B07A] shadow-[0_6px_0_#B0753F]'];

function Rank({ n }: { n: number }) {
  return <span className={`grid size-9 shrink-0 place-items-center rounded-full text-sm font-black ${MEDAL[n - 1] ?? 'bg-cream'}`}>{n}</span>;
}

/** Keys for people in the summary, which has no ids: name and character, numbered if two match. */
function keysFor(cards: Card[]) {
  const seen = new Map<string, number>();
  return cards.map((c) => {
    const k = `${c.name}-${c.avatar}-${c.costume ?? ''}`;
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return n === 1 ? k : `${k}-${n}`;
  });
}

function Xp({ value }: { value: number }) {
  return <span className="tabular-nums">{useCountUp(value)} XP</span>;
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-muted">{children}</p>;

export function LeaderboardTile({ live, className }: { live: DashboardLive; className?: string }) {
  const still = useReducedMotion() ?? false;
  const keys = keysFor(live.leaders);
  return (
    <Tile kicker="This week" title="Leaderboard" aside="resets Monday" className={className}>
      {live.leaders.length === 0 && <Empty>Nobody has earned XP this week yet.</Empty>}
      <ol className="flex flex-1 flex-col justify-around gap-1">
        {live.leaders.map((l, i) => (
          <motion.li
            key={keys[i]}
            layout={!still}
            transition={{ type: 'spring', stiffness: 400, damping: 35 }}
            className={`flex items-center gap-3 rounded-btn px-2 py-1 text-lg font-black ${i < 3 ? 'bg-yellow/20' : ''}`}
          >
            <Rank n={i + 1} />
            <Avatar id={l.avatar} costume={l.costume} size={38} />
            <span className="min-w-0 flex-1 truncate">{l.name}</span>
            <Xp value={l.xp} />
          </motion.li>
        ))}
      </ol>
    </Tile>
  );
}

/** The top three on a podium, then the rest in a line: the leaderboard as a slide. */
export function PodiumTile({ live, className }: { live: DashboardLive; className?: string }) {
  const [first, second, third] = live.leaders;
  const step = (l: (typeof live.leaders)[number] | undefined, place: number, height: string) =>
    l && (
      <div className="flex w-56 flex-col items-center gap-2">
        <Avatar id={l.avatar} costume={l.costume} size={80} />
        <span className="max-w-full truncate text-2xl font-black">{l.name}</span>
        <span className="text-xl font-bold text-muted">
          <Xp value={l.xp} />
        </span>
        <div className={`grid w-full place-items-center rounded-t-[24px] text-6xl font-black ${PODIUM[place - 1]} ${height}`}>{place}</div>
      </div>
    );
  return (
    <Tile kicker="This week" title="Leaderboard" aside="resets Monday" className={className}>
      {live.leaders.length === 0 && <Empty>Nobody has earned XP this week yet.</Empty>}
      <div className="flex flex-1 items-end justify-center gap-6">
        {step(second, 2, 'h-24')}
        {step(first, 1, 'h-32')}
        {step(third, 3, 'h-16')}
      </div>
      {live.leaders.length > 3 && (
        <p className="mt-3 text-center text-lg font-bold text-muted">
          Then: {live.leaders.slice(3, 8).map((l, i) => `${i + 4}. ${l.name}`).join(' · ')}
        </p>
      )}
    </Tile>
  );
}

function Ring({ pct, size }: { pct: number; size: number }) {
  const r = 70;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 180 180" width={size} height={size} className="shrink-0" role="img" aria-label={`${pct}% done`}>
      <circle cx="90" cy="90" r={r} fill="none" stroke="var(--color-cream)" strokeWidth="22" />
      <motion.circle
        cx="90"
        cy="90"
        r={r}
        fill="none"
        stroke="var(--color-teal)"
        strokeWidth="22"
        strokeLinecap="round"
        transform="rotate(-90 90 90)"
        strokeDasharray={c}
        initial={false}
        animate={{ strokeDashoffset: c * (1 - pct / 100) }}
        transition={{ duration: 1 }}
      />
      <text x="90" y="104" textAnchor="middle" fontSize="40" fontWeight="900" fill="currentColor">
        {pct}%
      </text>
    </svg>
  );
}

function Bar({ label, done, due, tone = 'teal' }: { label: string; done: number; due: number; tone?: 'teal' | 'coral' }) {
  const pct = due ? Math.min(100, (done / due) * 100) : 0;
  return (
    <div className="min-w-0">
      <div className="flex justify-between gap-2 font-black">
        <span className="truncate">{label}</span>
        <span className="shrink-0 text-muted tabular-nums">{due ? `${done}/${due}` : 'nothing due'}</span>
      </div>
      <div className="mt-1 h-4 overflow-hidden rounded-full border-2 border-card-line bg-cream">
        <motion.div
          className={`h-full rounded-full ${tone === 'teal' ? 'bg-teal' : 'bg-coral'}`}
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.8 }}
        />
      </div>
    </div>
  );
}

const total = (projects: DashboardProject[], key: 'due' | 'done' | 'hsDue' | 'hsDone') => projects.reduce((a, p) => a + p[key], 0);
const pctOf = (done: number, due: number) => (due ? Math.round((done / due) * 100) : 0);

/** Today's tasks: a ring for the company and a bar per project. `ring` sets its size. */
export function TodayTile({ live, ring = 150, className }: { live: DashboardLive; ring?: number; className?: string }) {
  const due = total(live.projects, 'due');
  const done = total(live.projects, 'done');
  return (
    <Tile kicker="Today" title="Tasks done" aside={`${done} of ${due}`} className={className}>
      <div className="flex flex-1 flex-wrap content-center items-center gap-x-6 gap-y-3">
        <Ring pct={pctOf(done, due)} size={ring} />
        <div className="flex min-w-52 flex-1 flex-col gap-3">
          {live.projects.map((p) => (
            <Bar key={p.id} label={p.name} done={p.done} due={p.due} />
          ))}
          {live.projects.length === 0 && <Empty>Add a project to see it here.</Empty>}
        </div>
      </div>
    </Tile>
  );
}

export function StreaksTile({ live, className }: { live: DashboardLive; className?: string }) {
  const keys = keysFor(live.streaks);
  return (
    <Tile kicker="Keep it going" title="Longest streaks" className={className}>
      {live.streaks.length === 0 && <Empty>No streaks going yet.</Empty>}
      <ul className="flex flex-1 flex-col justify-around gap-1">
        {live.streaks.map((s, i) => (
          <li key={keys[i]} className="flex items-center gap-3 text-lg font-black">
            <Avatar id={s.avatar} costume={s.costume} size={36} />
            <span className="min-w-0 flex-1 truncate">{s.name}</span>
            <span className="flex items-center gap-1 rounded-full border-2 border-card-line bg-white px-3 py-0.5 whitespace-nowrap">
              <FlameIcon size={22} /> {s.days} days
            </span>
          </li>
        ))}
      </ul>
    </Tile>
  );
}

export function SafetyTile({ live, className }: { live: DashboardLive; className?: string }) {
  const due = total(live.projects, 'hsDue');
  const done = total(live.projects, 'hsDone');
  return (
    <Tile kicker="Health & safety" title="H&S forms done" aside="this week" className={className}>
      {due === 0 ? (
        <Empty>No H&S forms due this week. Make one under Tasks, with the type “Health & safety”.</Empty>
      ) : (
        <div className="flex flex-1 flex-col justify-center gap-4">
          <p className={`text-5xl font-black tabular-nums ${done < due ? 'text-coral-shadow' : 'text-teal-shadow'}`}>{pctOf(done, due)}%</p>
          {live.projects
            .filter((p) => p.hsDue > 0)
            .map((p) => (
              <Bar key={p.id} label={p.name} done={p.hsDone} due={p.hsDue} tone={p.hsDone < p.hsDue ? 'coral' : 'teal'} />
            ))}
        </div>
      )}
    </Tile>
  );
}

export function LessonsTile({ live, className }: { live: DashboardLive; className?: string }) {
  const shown = useCountUp(live.lessonsPassed);
  return (
    <Tile kicker="Learning" title="Lessons passed" aside="this week" className={className}>
      <div className="flex flex-1 items-center">
        <p className="text-7xl font-black text-sky-shadow tabular-nums">{shown}</p>
      </div>
    </Tile>
  );
}

/** One project: today's progress, H&S this week, and its top 3 this week. */
export function SpotlightTile({ live, project, compact = false, className }: { live: DashboardLive; project: DashboardProject | undefined; compact?: boolean; className?: string }) {
  if (!project) {
    return (
      <Tile kicker="Project spotlight" title="Projects" className={className}>
        <Empty>Add a project to see it here.</Empty>
      </Tile>
    );
  }
  const top = live.projectTops[project.id] ?? [];
  const keys = keysFor(top);
  return (
    <Tile kicker="Project spotlight" title={project.name} aside={compact ? undefined : `${project.done} of ${project.due} done today`} className={className}>
      <div className={`flex flex-1 flex-col justify-center ${compact ? 'gap-2' : 'gap-4'}`}>
        <div className={`grid [grid-template-columns:repeat(auto-fit,minmax(180px,1fr))] ${compact ? 'gap-1.5' : 'gap-4'}`}>
          {top.map((t, i) => (
            <div key={keys[i]} className={`flex min-w-0 items-center gap-3 rounded-btn bg-cream ${compact ? 'px-2 py-1' : 'p-3'}`}>
              <Rank n={i + 1} />
              <Avatar id={t.avatar} costume={t.costume} size={compact ? 32 : 48} />
              <span className="min-w-0 font-black">
                <span className="block truncate text-lg">{t.name}</span>
                <span className="text-muted tabular-nums">{t.xp} XP</span>
              </span>
            </div>
          ))}
          {top.length === 0 && <Empty>No XP earned on this project yet this week.</Empty>}
        </div>
        <Bar label="Today’s tasks" done={project.done} due={project.due} />
        {project.hsDue > 0 && !compact && <Bar label="H&S forms this week" done={project.hsDone} due={project.hsDue} tone={project.hsDone < project.hsDue ? 'coral' : 'teal'} />}
      </div>
    </Tile>
  );
}

/** Every project with its top 3: for the phone layout, where nothing rotates. */
export function ProjectsTile({ live, className }: { live: DashboardLive; className?: string }) {
  return (
    <Tile kicker="Projects" title="Who’s leading where" aside="top 3 this week" className={className}>
      <div className="grid gap-3">
        {live.projects.map((p) => {
          const top = live.projectTops[p.id] ?? [];
          const keys = keysFor(top);
          return (
            <div key={p.id} className="flex flex-col gap-2 rounded-btn bg-cream p-3">
              <div className="flex justify-between gap-2 font-black">
                <span className="truncate">{p.name}</span>
                <span className="shrink-0 text-sm text-muted tabular-nums">
                  {p.done}/{p.due} today
                </span>
              </div>
              {top.length === 0 && <p className="text-sm text-muted">No XP earned here yet this week.</p>}
              {top.map((t, i) => (
                <div key={keys[i]} className="flex items-center gap-2 font-black">
                  <Rank n={i + 1} />
                  <Avatar id={t.avatar} costume={t.costume} size={34} />
                  <span className="min-w-0 flex-1 truncate">{t.name}</span>
                  <span className="text-sm text-muted tabular-nums">{t.xp} XP</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </Tile>
  );
}

/** "5 min ago", "2 h ago", "Tue". */
export function ago(ms: number, now: number) {
  const min = Math.max(0, Math.round((now - ms) / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { weekday: 'short' });
}

export function FeedTile({ live, now, max = 6, className }: { live: DashboardLive; now: number; max?: number; className?: string }) {
  return (
    <Tile kicker="Just now" title="Latest" className={className}>
      {live.feed.length === 0 && <Empty>Finished tasks and passed lessons show up here.</Empty>}
      <ul className="flex flex-col gap-2.5">
        {live.feed.slice(0, max).map((f) => (
          <li key={`${f.at.toMillis()}-${f.name}-${f.text}`} className="flex items-center gap-3">
            <Avatar id={f.avatar} costume={f.costume} size={34} />
            <span className="min-w-0 flex-1 leading-tight">
              <b>{f.name}</b> {f.text}
              <span className="block text-sm text-muted">{ago(f.at.toMillis(), now)}</span>
            </span>
            <span className="shrink-0 font-black text-teal-shadow tabular-nums">+{f.xp}</span>
          </li>
        ))}
      </ul>
    </Tile>
  );
}

/** The "Just now" strip along the bottom of the TV picture, scrolling slowly. */
export function FeedTicker({ live }: { live: DashboardLive }) {
  const still = useReducedMotion() ?? false;
  const items = live.feed.map((f) => (
    <span key={`${f.at.toMillis()}-${f.name}-${f.text}`} className="whitespace-nowrap">
      <StarIcon size={18} className="mr-1 inline-block align-[-3px]" /> <b>{f.name}</b> {f.text} · <span className="text-yellow">+{f.xp} XP</span>
    </span>
  ));
  return (
    <div className="flex h-14 shrink-0 items-center gap-4 overflow-hidden rounded-[18px] bg-ink px-5 text-lg font-bold text-cream">
      <span className="shrink-0 rounded-btn bg-yellow px-3 py-1 font-black text-ink">Just now</span>
      <div className="min-w-0 flex-1 overflow-hidden">
        {items.length === 0 ? (
          <span className="text-cream/70">Finished tasks and passed lessons show up here.</span>
        ) : still ? (
          <div className="flex gap-12">{items}</div>
        ) : (
          <motion.div
            className="flex w-max gap-12 pr-12"
            animate={{ x: ['0%', '-50%'] }}
            transition={{ duration: 8 * items.length, ease: 'linear', repeat: Infinity }}
          >
            {items}
            {items.map((item) => (
              <span key={`again-${item.key}`} className="whitespace-nowrap" aria-hidden="true">
                {item.props.children}
              </span>
            ))}
          </motion.div>
        )}
      </div>
    </div>
  );
}
