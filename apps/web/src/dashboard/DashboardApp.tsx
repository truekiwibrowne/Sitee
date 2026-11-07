import { useEffect, useRef, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { dashboardLiveSchema, dashChartSchema, evDashboardSchema, orgSchema, paths, type DashboardLive, type EvDashboardProject } from '@site-streak/shared';
import { functions } from '../lib/firebase';
import { collection } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';
import { useNow } from '../data/useNow';
import { messageOf } from '../admin/api';
import { Brix } from '../ui/Brix';
import { ErrorNote } from '../ui/Field';
import { Stage } from './Stage';
import { DASHBOARD_VIEWS, DashboardPicture, type DashboardView } from './layouts';
import { FeedTile, LeaderboardTile, LessonsTile, ProjectsTile, SafetyTile, StreaksTile, TodayTile } from './tiles';
import { FullScreenIcon } from '../ui/Icons';
import { TvsPanel } from './TvsPanel';
import { ChartsPanel } from './ChartsPanel';
import { ChartTile, type ChartDoc } from './ChartTile';
import { EvTile, evProjects } from './EvTile';

// The company dashboard for admins, at /dashboard (docs/DASHBOARD.md). On a computer it's the
// TV picture: a 16:9 canvas that fits the window without scrolling, in the view the admin
// picks (grid + rotating, slides, or all tiles), with a full-screen button for a screen on
// HDMI or a cast tab. On a phone the tiles stack and scroll instead. It updates live from
// the summary Cloud Functions keep; opening it switches that summary on for the company.

const openDashboard = httpsCallable<void, { ok: boolean }>(functions, 'openDashboard');

export const DASHBOARD_PATH = '/dashboard';
export const isDashboardPath = () => window.location.pathname.replace(/\/+$/, '') === DASHBOARD_PATH;

const VIEW_KEY = 'dashboardView';
function savedView(): DashboardView {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (DASHBOARD_VIEWS.some((x) => x.id === v)) return v as DashboardView;
  } catch {
    // Storage blocked: use the default.
  }
  return 'grid';
}

/** True below tablet width, where the TV picture would be too small to read. */
function useNarrow() {
  const query = '(max-width: 767px)';
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

/** Full screen for one element, keeping the screen awake while it is (where the browser allows). */
function useFullScreen() {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const changed = () => {
      const full = document.fullscreenElement === ref.current;
      setOn(full);
      if (full) {
        navigator.wakeLock
          ?.request('screen')
          .then((l) => (lock = l))
          .catch(() => undefined);
      } else {
        void lock?.release().catch(() => undefined);
      }
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void ref.current?.requestFullscreen?.().catch(() => undefined);
  };
  return { ref, on, toggle, supported: Boolean(document.fullscreenEnabled) };
}

function PhoneLayout({ live, now, charts, ev }: { live: DashboardLive; now: Date; charts: ChartDoc[]; ev: Record<string, EvDashboardProject> }) {
  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <LeaderboardTile live={live} />
      <TodayTile live={live} ring={120} />
      <StreaksTile live={live} />
      <SafetyTile live={live} />
      <LessonsTile live={live} />
      <FeedTile live={live} now={now.getTime()} />
      <ProjectsTile live={live} />
      {evProjects(live.projects, ev).map(({ project, ev: e }) => (
        <EvTile key={project.id} project={project} ev={e} compact className="min-h-96" />
      ))}
      {charts.map((c) => (
        <ChartTile key={c.id} chart={c} now={now} className="min-h-80" />
      ))}
    </div>
  );
}

export function DashboardApp({ orgId, uid }: { orgId: string; uid: string }) {
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  const { data: live, loading } = useDocData(`${paths.dashboard(orgId)}/live`, dashboardLiveSchema);
  const { data: evBoard } = useDocData(`${paths.dashboard(orgId)}/earnedValue`, evDashboardSchema);
  const ev = evBoard?.projects ?? {};
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<DashboardView>(savedView);
  const [panel, setPanel] = useState<'tvs' | 'charts' | null>(null);
  const tvsOpen = panel === 'tvs';
  const { data: charts } = useQueryData(collection(db, paths.dashCharts(orgId)), `${orgId}/dashCharts`, dashChartSchema);
  const now = useNow(15_000);
  const narrow = useNarrow();
  const { ref: fullRef, on: fullOn, toggle: toggleFull, supported: canFull } = useFullScreen();

  useEffect(() => {
    openDashboard().catch((err: unknown) => setError(messageOf(err)));
    document.title = 'Dashboard · Site Streak';
  }, []);

  function pick(v: DashboardView) {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Storage blocked: it just won't be remembered.
    }
  }

  return (
    <div className="flex h-dvh flex-col bg-cream">
      <nav className="flex shrink-0 flex-wrap items-center gap-2 border-b-2 border-card-line bg-white px-4 py-2" aria-label="Dashboard">
        <span className="mr-2 font-black">Dashboard</span>
        {!narrow && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="View">
            {DASHBOARD_VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                title={v.hint}
                aria-pressed={view === v.id}
                onClick={() => pick(v.id)}
                className={`min-h-11 rounded-btn border-2 px-3 text-sm font-black ${view === v.id ? 'border-ink bg-ink text-white' : 'border-card-line bg-white'}`}
              >
                {v.label}
              </button>
            ))}
          </div>
        )}
        <span className="flex-1" />
        {live && (
          <span className="hidden text-sm font-bold text-muted lg:inline">
            Updated {new Date(live.updatedAt.toMillis()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        )}
        <button
          type="button"
          aria-pressed={panel === 'charts'}
          onClick={() => setPanel((p) => (p === 'charts' ? null : 'charts'))}
          className={`min-h-11 rounded-btn border-2 px-3 text-sm font-black ${panel === 'charts' ? 'border-ink bg-ink text-white' : 'border-card-line bg-white'}`}
        >
          Your charts
        </button>
        <button
          type="button"
          aria-pressed={tvsOpen}
          onClick={() => setPanel((p) => (p === 'tvs' ? null : 'tvs'))}
          className={`min-h-11 rounded-btn border-2 px-3 text-sm font-black ${tvsOpen ? 'border-ink bg-ink text-white' : 'border-card-line bg-white'}`}
        >
          Show on a TV
        </button>
        {!narrow && canFull && (
          <button type="button" onClick={toggleFull} className="flex min-h-11 items-center gap-2 rounded-btn bg-yellow px-4 text-sm font-black shadow-chunky-yellow">
            <FullScreenIcon /> Full screen
          </button>
        )}
        <a href="/" className="flex min-h-11 items-center rounded-btn border-2 border-card-line bg-white px-3 text-sm font-black">
          ← Back to the app
        </a>
      </nav>

      <ErrorNote>{error}</ErrorNote>
      <div className="flex min-h-0 flex-1">
      {panel && narrow ? null : !live ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <Brix mood={loading || !error ? 'idle' : 'worried'} size={120} />
          <p className="text-xl font-black">{error ? 'The dashboard couldn’t load.' : 'Adding up your numbers…'}</p>
        </div>
      ) : narrow ? (
        <div className="flex-1 overflow-y-auto">
          <PhoneLayout live={live} now={now} charts={charts} ev={ev} />
        </div>
      ) : (
        <div ref={fullRef} className="flex min-h-0 flex-1 bg-cream">
          <Stage className="flex-1">
            <DashboardPicture view={view} name={org?.name ?? ''} live={live} now={now} charts={charts} ev={ev} />
          </Stage>
          {fullOn && <span className="sr-only">Full screen. Press Escape to leave.</span>}
        </div>
      )}
      {panel === 'tvs' && <TvsPanel orgId={orgId} charts={charts} onClose={() => setPanel(null)} />}
      {panel === 'charts' && <ChartsPanel orgId={orgId} uid={uid} charts={charts} onClose={() => setPanel(null)} />}
      </div>
    </div>
  );
}
