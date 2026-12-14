import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { DashboardLive, DashboardViewId, EvDashboardProject } from '@site-streak/shared';
import { Zoomed } from './Stage';
import { Celebrate } from './Celebrate';
import { ChartTile, type ChartDoc } from './ChartTile';
import { EvTile, evProjects } from './EvTile';
import { FeedTile, FeedTicker, LeaderboardTile, LessonsTile, PodiumTile, SafetyTile, SpotlightTile, StreaksTile, TodayTile } from './tiles';
import { locale } from '../lib/dates';

// The three ways to show the dashboard on a 16:9 screen (docs/DASHBOARD.md), each drawn on
// the 1600 × 900 stage:
//  - grid: the leaderboard, today and streaks stay put; one big tile rotates;
//  - slides: one thing at a time, full screen and bigger;
//  - all: every tile at once, nothing rotates.

export const DASHBOARD_VIEWS = [
  { id: 'grid', label: 'Grid + rotating', hint: 'Main tiles stay, one rotates' },
  { id: 'slides', label: 'Slides', hint: 'One at a time, full screen' },
  { id: 'all', label: 'All tiles', hint: 'Everything at once' },
] as const satisfies readonly { id: DashboardViewId; label: string; hint: string }[];
export type DashboardView = DashboardViewId;

/** Seconds each rotating tile or slide stays up: 15 unless a TV's settings say otherwise. */
const RotateSeconds = createContext(15);

/** Which of `count` things is showing, moving on every `seconds`. */
function useRotation(count: number, seconds: number) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (count < 2) return;
    const id = setInterval(() => setN((x) => x + 1), seconds * 1000);
    return () => clearInterval(id);
  }, [count, seconds]);
  return count ? n % count : 0;
}

type Panel = { key: string; render: () => ReactNode };

/** One panel at a time, fading between them, with dots showing where it is in the loop. */
function Rotator({ panels }: { panels: Panel[] }) {
  const still = useReducedMotion() ?? false;
  const at = useRotation(panels.length, useContext(RotateSeconds));
  const panel = panels[at];
  return (
    <div className="relative h-full min-h-0">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={panel?.key}
          className="h-full"
          initial={still ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={still ? { opacity: 1 } : { opacity: 0, y: -16 }}
          transition={{ duration: 0.45 }}
        >
          {panel?.render()}
        </motion.div>
      </AnimatePresence>
      {panels.length > 1 && (
        <div className="pointer-events-none absolute right-6 bottom-5 flex gap-1.5" aria-hidden="true">
          {panels.map((p, i) => (
            <span key={p.key} className={`h-2.5 rounded-full transition-all ${i === at ? 'w-7 bg-yellow' : 'w-2.5 bg-card-line'}`} />
          ))}
        </div>
      )}
    </div>
  );
}

const spotlights = (live: DashboardLive, compact = false): Panel[] =>
  live.projects.map((p) => ({ key: `project-${p.id}`, render: () => <SpotlightTile live={live} project={p} compact={compact} /> }));

/** The company name, week and clock across the top of the picture. */
export function StageHeader({ name, live, now }: { name: string; live: DashboardLive; now: Date }) {
  const week = live.week.replace(/^\d{4}-W0?/, 'Week ');
  const date = now.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <header className="flex h-16 shrink-0 items-center gap-4">
      <span className="grid size-14 shrink-0 place-items-center rounded-btn bg-yellow text-3xl font-black shadow-chunky-yellow">{name.charAt(0).toUpperCase()}</span>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-3xl leading-tight font-black">{name}</h1>
        <p className="text-lg font-bold text-muted">
          {week} · {date}
        </p>
      </div>
      <span className="flex items-center gap-2 text-lg font-black text-teal-shadow">
        <span className="size-3 animate-pulse rounded-full bg-teal motion-reduce:animate-none" />
        LIVE
      </span>
      <span className="text-4xl font-black tabular-nums">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
    </header>
  );
}

/** Tiles a TV can leave out (display.hidden), and the admin's charts. */
export const OPTIONAL_TILES = [
  { key: 'spotlight', label: 'Project spotlight' },
  { key: 'earnedValue', label: 'Earned value (plan against progress, no money)' },
  { key: 'safety', label: 'H&S forms done' },
  { key: 'lessons', label: 'Lessons passed' },
  { key: 'feed', label: 'Latest (the “Just now” strip)' },
] as const;
export const chartTileKey = (id: string) => `chart:${id}`;

type Extras = { live: DashboardLive; now: Date; charts: ChartDoc[]; hidden: string[]; ev: Record<string, EvDashboardProject> };
const shows = (x: Extras, key: string) => !x.hidden.includes(key);

/** Each project's earned value, as rotating panels, unless this screen leaves it out. */
const evPanels = (x: Extras, compact = false): Panel[] =>
  shows(x, 'earnedValue')
    ? evProjects(x.live.projects, x.ev).map(({ project, ev }) => ({ key: `ev-${project.id}`, render: () => <EvTile project={project} ev={ev} compact={compact} /> }))
    : [];

/** The admin's charts this screen shows, as rotating panels. */
const chartPanels = (x: Extras): Panel[] =>
  x.charts.filter((c) => shows(x, chartTileKey(c.id))).map((c) => ({ key: `chart-${c.id}`, render: () => <ChartTile chart={c} now={x.now} /> }));

function GridView(x: Extras) {
  const { live } = x;
  const chosen: Panel[] = [
    ...(shows(x, 'spotlight') ? spotlights(live) : []),
    ...evPanels(x),
    ...(shows(x, 'safety') ? [{ key: 'safety', render: () => <SafetyTile live={live} /> }] : []),
    ...(shows(x, 'lessons') ? [{ key: 'lessons', render: () => <LessonsTile live={live} /> }] : []),
    ...chartPanels(x),
  ];
  // Something has to fill the big tile.
  const panels = chosen.length ? chosen : spotlights(live);
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[400px_1fr_1fr_1fr] grid-rows-[1fr_1.15fr] gap-5">
      <LeaderboardTile live={live} className="row-span-2" />
      <TodayTile live={live} className="col-span-2" ring={150} />
      <StreaksTile live={live} />
      <div className="col-span-3 min-h-0">
        <Rotator panels={panels} />
      </div>
    </div>
  );
}

function SlidesView(x: Extras) {
  const { live, now } = x;
  const panels: Panel[] = [
    { key: 'leaders', render: () => <PodiumTile live={live} /> },
    { key: 'today', render: () => <TodayTile live={live} ring={220} /> },
    ...(shows(x, 'spotlight') ? spotlights(live) : []),
    ...evPanels(x),
    { key: 'streaks', render: () => <StreaksTile live={live} /> },
    ...(shows(x, 'safety') ? [{ key: 'safety', render: () => <SafetyTile live={live} /> }] : []),
    ...(shows(x, 'lessons') ? [{ key: 'lessons', render: () => <LessonsTile live={live} /> }] : []),
    ...chartPanels(x),
    ...(shows(x, 'feed') ? [{ key: 'feed', render: () => <FeedTile live={live} now={now.getTime()} max={5} /> }] : []),
  ];
  return (
    <div className="min-h-0 flex-1">
      <Zoomed zoom={1.45}>
        <Rotator panels={panels} />
      </Zoomed>
    </div>
  );
}

function AllView(x: Extras) {
  const { live, now } = x;
  const rotating = [...(shows(x, 'spotlight') ? spotlights(live, true) : []), ...evPanels(x, true), ...chartPanels(x)];
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[380px_1fr_1fr_1fr] grid-rows-2 gap-5">
      <LeaderboardTile live={live} className="row-span-2" />
      <TodayTile live={live} ring={110} />
      <StreaksTile live={live} />
      <SafetyTile live={live} />
      <div className="min-h-0">
        <Rotator panels={rotating.length ? rotating : spotlights(live, true)} />
      </div>
      <LessonsTile live={live} />
      <FeedTile live={live} now={now.getTime()} max={4} />
    </div>
  );
}

/** The whole TV picture in one of the three views: header, tiles, and the "Just now" strip. */
export function DashboardPicture({
  view,
  name,
  live,
  now,
  seconds = 15,
  charts = [],
  hidden = [],
  ev = {},
}: {
  view: DashboardView;
  name: string;
  live: DashboardLive;
  now: Date;
  seconds?: number;
  charts?: ChartDoc[];
  hidden?: string[];
  /** Each project's earned value (dashboard/earnedValue), by project id. */
  ev?: Record<string, EvDashboardProject>;
}) {
  const x: Extras = { live, now, charts, hidden, ev };
  return (
    <RotateSeconds.Provider value={seconds}>
    <div className="relative flex h-full flex-col gap-5 bg-cream px-8 pt-6 pb-6 text-ink">
      <StageHeader name={name} live={live} now={now} />
      {view === 'grid' && <GridView {...x} />}
      {view === 'slides' && <SlidesView {...x} />}
      {view === 'all' && <AllView {...x} />}
      {view !== 'all' && shows(x, 'feed') && <FeedTicker live={live} />}
      <Celebrate live={live} />
    </div>
    </RotateSeconds.Provider>
  );
}
