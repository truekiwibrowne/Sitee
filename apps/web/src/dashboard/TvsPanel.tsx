import { useState } from 'react';
import { collection, doc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { displaySchema, MAX_TVS, paths, TV_SECONDS, tvAwake, type Display } from '@site-streak/shared';
import { db, functions } from '../lib/firebase';
import { useQueryData } from '../data/useFirestore';
import { useNow } from '../data/useNow';
import { messageOf } from '../admin/api';
import { Button } from '../ui/Button';
import { ErrorNote, TextField } from '../ui/Field';
import { chartTileKey, DASHBOARD_VIEWS, OPTIONAL_TILES } from './layouts';
import type { ChartDoc } from './ChartTile';
import { Check } from '../ui/Field';

// The admin's office TVs, on the dashboard: pair one with the code it shows, then choose how
// it shows the dashboard (layout, seconds per slide, work hours). Changes reach the TV at once.

const pairTv = httpsCallable<{ code: string; name: string }, { tvId: string }>(functions, 'pairTv');
const unpairTv = httpsCallable<{ tvId: string }, { tvId: string }>(functions, 'unpairTv');

const ON_WITHIN_MS = 35 * 60_000;

function TvPicture() {
  return (
    <svg width="44" height="34" viewBox="0 0 44 34" aria-hidden="true" className="shrink-0">
      <rect x="2" y="2" width="40" height="24" rx="4" fill="#24324A" stroke="#0F1726" strokeWidth="2" />
      <rect x="6" y="6" width="11" height="16" rx="2" fill="#FFC93C" />
      <rect x="19" y="6" width="19" height="7" rx="2" fill="#2BB3A3" />
      <rect x="19" y="15" width="19" height="7" rx="2" fill="#8EC9F2" />
      <path d="M16 31h12M22 26v5" stroke="#0F1726" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/** Small pictures for the four ways to get the dashboard on a TV. */
function WayPicture({ kind }: { kind: 'hdmi' | 'browser' | 'stick' | 'cast' }) {
  return (
    <svg width="96" height="44" viewBox="0 0 96 44" aria-hidden="true" className="shrink-0">
      <rect x="44" y="4" width="48" height="30" rx="4" fill="#24324A" stroke="#0F1726" strokeWidth="2" />
      <rect x="48" y="8" width="12" height="22" rx="2" fill="#FFC93C" />
      <rect x="62" y="8" width="26" height="10" rx="2" fill="#2BB3A3" />
      <rect x="62" y="20" width="26" height="10" rx="2" fill="#8EC9F2" />
      <path d="M62 40h12M68 34v6" stroke="#0F1726" strokeWidth="2.5" strokeLinecap="round" />
      {kind === 'hdmi' && (
        <>
          <rect x="2" y="16" width="28" height="18" rx="3" fill="#5A6478" stroke="#24324A" strokeWidth="2" />
          <rect x="6" y="20" width="20" height="10" rx="1.5" fill="#8EC9F2" />
          <path d="M30 26c8 0 6-6 14-6" fill="none" stroke="#FF7A59" strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      {kind === 'browser' && (
        <>
          <rect x="6" y="10" width="26" height="22" rx="3" fill="#fff" stroke="#24324A" strokeWidth="2" />
          <path d="M6 16h26" stroke="#24324A" strokeWidth="2" />
          <circle cx="10" cy="13" r="1.2" fill="#FF7A59" />
          <circle cx="14" cy="13" r="1.2" fill="#FFC93C" />
          <path d="M11 22h16M11 27h10" stroke="#C9C2B3" strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}
      {kind === 'stick' && (
        <>
          <rect x="8" y="20" width="22" height="9" rx="3" fill="#24324A" />
          <path d="M30 24.5h14" stroke="#24324A" strokeWidth="3" />
        </>
      )}
      {kind === 'cast' && (
        <>
          <rect x="2" y="16" width="28" height="18" rx="3" fill="#5A6478" stroke="#24324A" strokeWidth="2" />
          <rect x="6" y="20" width="20" height="10" rx="1.5" fill="#8EC9F2" />
          <path d="M33 14q5 5 0 10M37 10q9 9 0 18" fill="none" stroke="#2BB3A3" strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

const WAYS = [
  {
    kind: 'hdmi',
    title: 'A computer plugged into the TV',
    tag: 'Most reliable',
    steps: ['Plug an old laptop or a small PC into the TV with an HDMI cable.', 'On it, open the TV address below in Chrome or Edge and pair it with the code.', 'Press Full screen. Set the computer to open the page when it starts, so it comes back after a power cut.'],
  },
  {
    kind: 'browser',
    title: 'The TV’s own web browser',
    tag: 'Nothing extra to buy',
    steps: ['Most smart TVs (Samsung, LG, Google TV, Fire TV) have a web browser app.', 'Open it, type the TV address below once with the remote, and pair it with the code. No passwords on the remote.'],
  },
  {
    kind: 'stick',
    title: 'A TV stick',
    tag: 'Cheap and tidy',
    steps: ['A Fire TV Stick or Chromecast with Google TV, with a web browser app.', 'Open the TV address below and pair it with the code, as for a TV browser. (Apple TV has no browser: cast from a Mac instead.)'],
  },
  {
    kind: 'cast',
    title: 'Cast from your computer',
    tag: 'Your computer must stay on',
    steps: ['Press Full screen on this dashboard, then cast this tab: Chrome’s three-dot menu → Cast, AirPlay on a Mac, or Windows key + K.', 'No code needed: it uses your sign-in.'],
  },
] as const;

/** The four ways to get the dashboard on a TV, folded away once there's a TV paired. */
function HowToConnect({ open }: { open: boolean }) {
  return (
    <details open={open} className="group rounded-card border-2 border-card-line bg-white">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 font-black">
        How to show this on a TV
        <span className="text-sm font-bold text-muted group-open:hidden">Show</span>
        <span className="hidden text-sm font-bold text-muted group-open:inline">Hide</span>
      </summary>
      <div className="flex flex-col gap-3 px-4 pb-4">
        <p className="text-sm text-muted">
          The TV address is <b className="text-ink">{window.location.host}/tv</b>. It shows a 6-digit code: type it under “Add a TV”. A paired TV can only ever show this dashboard.
        </p>
        <ol className="flex flex-col gap-3">
          {WAYS.map((w, i) => (
            <li key={w.kind} className="flex flex-col gap-2 rounded-btn bg-cream p-3">
              <div className="flex items-center gap-3">
                <WayPicture kind={w.kind} />
                <span>
                  <span className="block font-black">
                    {i + 1}. {w.title}
                  </span>
                  <span className="text-xs font-black text-teal-shadow">{w.tag}</span>
                </span>
              </div>
              <ul className="ml-4 list-disc text-sm">
                {w.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}

function status(d: Display, now: Date) {
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (!tvAwake(d.from, d.to, minutes)) return { text: `Asleep until ${d.from}`, on: false };
  const seen = d.lastSeenAt?.toMillis();
  if (seen && now.getTime() - seen < ON_WITHIN_MS) return { text: 'On now', on: true };
  if (!seen) return { text: 'Not switched on yet', on: false };
  return { text: `Last on ${new Date(seen).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`, on: false };
}

const seg = (on: boolean) => `min-h-11 rounded-btn border-2 px-3 text-sm font-black ${on ? 'border-ink bg-ink text-white' : 'border-card-line bg-white'}`;

function TvSettings({ orgId, tv, charts, onDone }: { orgId: string; tv: Display & { id: string }; charts: ChartDoc[]; onDone: () => void }) {
  const [draft, setDraft] = useState({ name: tv.name, view: tv.view, seconds: tv.seconds, from: tv.from, to: tv.to, hidden: tv.hidden });
  const tiles = [...OPTIONAL_TILES.map((t) => ({ key: t.key as string, label: t.label as string })), ...charts.map((c) => ({ key: chartTileKey(c.id), label: `Your chart: ${c.title}` }))];
  const toggle = (key: string, on: boolean) => setDraft((d) => ({ ...d, hidden: on ? d.hidden.filter((k) => k !== key) : [...d.hidden, key] }));
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await updateDoc(doc(db, paths.displays(orgId), tv.id), { ...draft, name: draft.name.trim() });
      onDone();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function unpair() {
    setBusy(true);
    try {
      await unpairTv({ tvId: tv.id });
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t-2 border-card-line pt-3">
      <TextField label="Name" value={draft.name} maxLength={40} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-bold text-muted">Layout</span>
        <div className="flex flex-wrap gap-1.5">
          {DASHBOARD_VIEWS.map((v) => (
            <button key={v.id} type="button" aria-pressed={draft.view === v.id} title={v.hint} onClick={() => setDraft((d) => ({ ...d, view: v.id }))} className={seg(draft.view === v.id)}>
              {v.label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-bold text-muted">Each rotating tile or slide</span>
        <div className="flex flex-wrap gap-1.5">
          {TV_SECONDS.map((s) => (
            <button key={s} type="button" aria-pressed={draft.seconds === s} onClick={() => setDraft((d) => ({ ...d, seconds: s }))} className={seg(draft.seconds === s)}>
              {s} s
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-bold text-muted">Tiles on this TV</span>
        <p className="text-xs text-muted">The leaderboard, today and streaks always show.</p>
        {tiles.map((t) => (
          <Check key={t.key} checked={!draft.hidden.includes(t.key)} onChange={(on) => toggle(t.key, on)}>
            <span className="font-normal">{t.label}</span>
          </Check>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <TextField label="On from" type="time" value={draft.from} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} />
        <TextField label="Asleep from" type="time" value={draft.to} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} />
      </div>
      <p className="text-xs text-muted">Outside these hours the TV shows Brix asleep and reads nothing, so it costs nothing. Same times for all day: always on.</p>
      <ErrorNote>{error}</ErrorNote>
      <div className="flex flex-wrap gap-2">
        <Button variant="ink" caps={false} disabled={busy || !draft.name.trim()} onClick={() => void save()}>
          Save
        </Button>
        <Button variant="ghost" caps={false} disabled={busy} onClick={onDone}>
          Cancel
        </Button>
        <span className="flex-1" />
        {confirm ? (
          <Button variant="ghost" caps={false} disabled={busy} className="text-coral-shadow" onClick={() => void unpair()}>
            Yes, unpair it
          </Button>
        ) : (
          <Button variant="ghost" caps={false} disabled={busy} onClick={() => setConfirm(true)}>
            Unpair
          </Button>
        )}
      </div>
    </div>
  );
}

export function TvsPanel({ orgId, charts, onClose }: { orgId: string; charts: ChartDoc[]; onClose: () => void }) {
  const { data: tvs } = useQueryData(collection(db, paths.displays(orgId)), `${orgId}/displays`, displaySchema);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const now = useNow(60_000);
  const digits = code.replace(/\D/g, '');

  async function pair() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await pairTv({ code: digits, name: name.trim() });
      setDone(`“${name.trim()}” is paired. It shows the dashboard in a moment.`);
      setCode('');
      setName('');
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="flex h-full w-[420px] max-w-full shrink-0 flex-col gap-4 overflow-y-auto border-l-2 border-card-line bg-white p-5" aria-label="TVs">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-black">TVs</h2>
        <button type="button" onClick={onClose} className="min-h-11 rounded-btn border-2 border-card-line px-3 font-black">
          Close
        </button>
      </div>

      <HowToConnect open={tvs.length === 0} />

      <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-cream p-4">
        <h3 className="font-black">Add a TV</h3>
        <p className="text-sm text-muted">
          On the TV, open <b className="text-ink">{window.location.host}/tv</b> in its web browser (or on the computer plugged into it). It shows a 6-digit code: type it here.
        </p>
        <TextField label="Code on the TV" inputMode="numeric" autoComplete="off" value={code} maxLength={7} placeholder="123 456" onChange={(e) => setCode(e.target.value)} />
        <TextField label="Name it" value={name} maxLength={40} placeholder="Reception" onChange={(e) => setName(e.target.value)} />
        <ErrorNote>{error}</ErrorNote>
        {done && (
          <p role="status" className="font-bold text-teal-shadow">
            {done}
          </p>
        )}
        <Button variant="ink" caps={false} disabled={busy || digits.length !== 6 || !name.trim() || tvs.length >= MAX_TVS} onClick={() => void pair()}>
          {busy ? 'Pairing…' : 'Pair this TV'}
        </Button>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="font-black">Your TVs</h3>
        {tvs.length === 0 && <p className="text-sm text-muted">None yet. To show the dashboard on this screen instead, use Full screen.</p>}
        {tvs
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((tv) => {
            const s = status(tv, now);
            return (
              <div key={tv.id} className="flex flex-col gap-2 rounded-card border-2 border-card-line p-3">
                <div className="flex items-center gap-3">
                  <TvPicture />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-black">{tv.name}</span>
                    <span className="block text-sm text-muted">
                      {DASHBOARD_VIEWS.find((v) => v.id === tv.view)?.label} · {tv.from}–{tv.to}
                    </span>
                    <span className={`flex items-center gap-1.5 text-sm font-black ${s.on ? 'text-teal-shadow' : 'text-muted'}`}>
                      <span className={`size-2.5 rounded-full ${s.on ? 'bg-teal' : 'bg-locked-shadow'}`} />
                      {s.text}
                    </span>
                  </span>
                  {editing !== tv.id && (
                    <button type="button" onClick={() => setEditing(tv.id)} className="min-h-11 rounded-btn border-2 border-card-line px-3 font-black">
                      Edit
                    </button>
                  )}
                </div>
                {editing === tv.id && <TvSettings orgId={orgId} tv={tv} charts={charts} onDone={() => setEditing(null)} />}
              </div>
            );
          })}
      </section>
    </aside>
  );
}
