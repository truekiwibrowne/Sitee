import { useEffect, useState } from 'react';
import { onIdTokenChanged, signInAnonymously, signOut, type User } from 'firebase/auth';
import { collection, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { motion, useReducedMotion } from 'framer-motion';
import { dashboardLiveSchema, dashChartSchema, displaySchema, evDashboardSchema, paths, tvAwake, tvPairingSchema, type DashboardLive, type Display, type ZodType } from '@site-streak/shared';
import type { ChartDoc } from '../dashboard/ChartTile';
import { useNow } from '../data/useNow';
import { Brix } from '../ui/Brix';
import { FullScreenIcon } from '../ui/Icons';
import { Stage } from '../dashboard/Stage';
import { DashboardPicture } from '../dashboard/layouts';
import { tvAuth, tvDb, tvFunctions } from './tvFirebase';

// The office TV page, /tv (docs/DASHBOARD.md). Opened in a TV's browser, on a computer
// plugged into the TV, or on a TV stick. Not paired: it signs in anonymously and shows a
// code for the admin to type on the dashboard. Paired: it shows the company dashboard in the
// layout the admin chose for this TV, and sleeps outside its work hours (reading nothing).

const startTvPairing = httpsCallable<void, { code: string; expiresAt: number }>(tvFunctions, 'startTvPairing');
/** How often a TV that's on says so, for the admin's list. */
const SEEN_EVERY_MS = 30 * 60_000;

/** One document from the TV's own connection. `gone` once it's missing or can't be read. */
function useTvDoc<T>(path: string | null, schema: ZodType<T>) {
  const [state, setState] = useState<{ path: string | null; data: T | null; gone: boolean }>({ path: null, data: null, gone: false });
  useEffect(() => {
    if (!path) return;
    return onSnapshot(
      doc(tvDb, path),
      (snap) => {
        const parsed = schema.safeParse(snap.data());
        setState({ path, data: parsed.success ? parsed.data : null, gone: !snap.exists() });
      },
      () => setState({ path, data: null, gone: true }),
    );
  }, [path, schema]);
  return state.path === path ? state : { data: null, gone: false };
}

/** The admin's charts, while `on` (asleep, the TV reads nothing). */
function useTvCharts(orgId: string, on: boolean) {
  const [charts, setCharts] = useState<ChartDoc[]>([]);
  useEffect(() => {
    if (!on) return;
    return onSnapshot(
      collection(tvDb, paths.dashCharts(orgId)),
      (snap) =>
        setCharts(
          snap.docs.flatMap((d) => {
            const parsed = dashChartSchema.safeParse(d.data());
            return parsed.success ? [{ ...parsed.data, id: d.id }] : [];
          }),
        ),
      () => setCharts([]),
    );
  }, [orgId, on]);
  return charts;
}

/** The TV's anonymous sign-in, and which company it's paired to (if any). */
function useTvSignIn() {
  const [state, setState] = useState<{ user: User | null; orgId: string | null; ready: boolean }>({ user: null, orgId: null, ready: false });
  useEffect(
    () =>
      onIdTokenChanged(tvAuth, async (user) => {
        if (!user) {
          setState({ user: null, orgId: null, ready: false });
          void signInAnonymously(tvAuth).catch(() => undefined);
          return;
        }
        const { claims } = await user.getIdTokenResult();
        setState({ user, orgId: typeof claims.displayOrgId === 'string' ? claims.displayOrgId : null, ready: true });
      }),
    [],
  );
  return state;
}

function useFullScreenButton() {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    let timer = setTimeout(() => setShown(false), 5000);
    const wake = () => {
      setShown(true);
      clearTimeout(timer);
      timer = setTimeout(() => setShown(false), 4000);
    };
    window.addEventListener('mousemove', wake);
    window.addEventListener('keydown', wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('mousemove', wake);
      window.removeEventListener('keydown', wake);
    };
  }, []);
  return shown && Boolean(document.fullscreenEnabled) && !document.fullscreenElement;
}

function Pairing({ user }: { user: User }) {
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(1000);
  const expired = code !== null && now.getTime() > code.expiresAt;
  const pairing = useTvDoc(code ? `${paths.tvPairings}/${code.code}` : null, tvPairingSchema);

  useEffect(() => {
    if (code && !expired) return;
    startTvPairing()
      .then(({ data }) => {
        setCode(data);
        setError(null);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message.replace(/ \[\d{3}\]$/, '') : 'Couldn’t get a code.'));
  }, [code, expired, user.uid]);

  // Paired: fetch the new sign-in, which carries the company.
  useEffect(() => {
    if (pairing.data?.pairedOrgId) void user.getIdToken(true);
  }, [pairing.data?.pairedOrgId, user]);

  const left = code ? Math.max(0, Math.round((code.expiresAt - now.getTime()) / 1000)) : 0;
  return (
    <div className="grid h-full grid-cols-[1.2fr_1fr] items-center gap-16 bg-cream px-24 text-ink">
      <div className="flex flex-col gap-8">
        <div className="flex items-center gap-4">
          <span className="grid size-20 place-items-center rounded-[22px] bg-yellow text-5xl font-black shadow-[0_6px_0_var(--color-yellow-shadow)]">S</span>
          <h1 className="text-6xl font-black">Site Streak TV</h1>
        </div>
        <p className="text-4xl leading-snug font-black">
          On a computer or phone, open the company dashboard, choose <span className="text-teal-shadow">TVs</span>, and type this code:
        </p>
        <div className="flex gap-4" aria-label={code ? `Code ${code.code.split('').join(' ')}` : 'Getting a code'}>
          {(code?.code ?? '······').split('').map((d, i) => (
            <span key={i} className={`grid h-40 w-32 place-items-center rounded-[28px] border-4 border-card-line bg-white text-8xl font-black tabular-nums ${i === 3 ? 'ml-8' : ''}`}>
              {d}
            </span>
          ))}
        </div>
        <p className="text-2xl font-bold text-muted">
          {error ?? (code ? `New code in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}. This screen only ever shows your dashboard.` : 'Getting a code…')}
        </p>
      </div>
      <div className="grid place-items-center">
        <Brix mood={error ? 'worried' : 'idle'} size={420} />
      </div>
    </div>
  );
}

function Asleep({ display, now }: { display: Display; now: Date }) {
  const still = useReducedMotion() ?? false;
  return (
    <div className="grid h-full place-items-center overflow-hidden bg-ink text-cream">
      <motion.div
        className="flex flex-col items-center gap-6 text-center"
        // A slow drift, so nothing stays in one place long enough to mark the screen.
        animate={still ? undefined : { x: [-160, 160, -60, 120, -160], y: [-80, 40, 90, -60, -80] }}
        transition={{ duration: 240, repeat: Infinity, ease: 'easeInOut' }}
      >
        <Brix mood="sleeping" size={260} />
        <p className="text-6xl font-black">Zzz… back at {display.from}</p>
        <p className="text-3xl font-bold text-cream/70">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
      </motion.div>
    </div>
  );
}

function Paired({ user, orgId }: { user: User; orgId: string }) {
  const displayPath = `${paths.displays(orgId)}/${user.uid}`;
  const display = useTvDoc(displayPath, displaySchema);
  const now = useNow(15_000);
  const awake = display.data ? tvAwake(display.data.from, display.data.to, now.getHours() * 60 + now.getMinutes()) : false;
  // Asleep, it doesn't listen to the dashboard at all.
  const live = useTvDoc<DashboardLive>(awake ? `${paths.dashboard(orgId)}/live` : null, dashboardLiveSchema);
  const charts = useTvCharts(orgId, awake);
  const evBoard = useTvDoc(awake ? `${paths.dashboard(orgId)}/earnedValue` : null, evDashboardSchema);

  // Unpaired (its record deleted, or its sign-in removed): start again with a new code.
  useEffect(() => {
    if (display.gone) void signOut(tvAuth);
  }, [display.gone]);

  // While on, say so now and then, for the admin's list of TVs.
  useEffect(() => {
    if (!awake) return;
    const seen = () => void updateDoc(doc(tvDb, displayPath), { lastSeenAt: serverTimestamp() }).catch(() => undefined);
    seen();
    const id = setInterval(seen, SEEN_EVERY_MS);
    return () => clearInterval(id);
  }, [awake, displayPath]);

  if (!display.data) return <Waiting text="Connecting…" />;
  if (!awake) return <Asleep display={display.data} now={now} />;
  if (!live.data) return <Waiting text="Adding up your numbers…" />;
  return (
    <DashboardPicture view={display.data.view} seconds={display.data.seconds} hidden={display.data.hidden} charts={charts} ev={evBoard.data?.projects ?? {}} name={live.data.orgName} live={live.data} now={now} />
  );
}

function Waiting({ text }: { text: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 bg-cream text-ink">
      <Brix mood="flip" size={200} />
      <p className="text-4xl font-black">{text}</p>
    </div>
  );
}

export function TvApp() {
  const { user, orgId, ready } = useTvSignIn();
  const showFullScreen = useFullScreenButton();

  useEffect(() => {
    document.title = 'Site Streak TV';
  }, []);

  return (
    <div className="relative flex h-dvh bg-cream">
      <Stage className="flex-1">{!ready || !user ? <Waiting text="Starting…" /> : orgId ? <Paired user={user} orgId={orgId} /> : <Pairing user={user} />}</Stage>
      {showFullScreen && (
        <button
          type="button"
          onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)}
          className="absolute top-3 right-3 flex min-h-11 items-center gap-2 rounded-btn bg-yellow px-4 font-black shadow-chunky-yellow"
        >
          <FullScreenIcon /> Full screen
        </button>
      )}
    </div>
  );
}
