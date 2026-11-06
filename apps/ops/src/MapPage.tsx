import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AREAS, MAP_UPDATED, ROLES, SCREENS, type Who } from './mapScreens';
import { field, link } from './ui';

// The app map (/map): every screen, who sees it, and what each button does. Click a screen to
// see its buttons, with arrows to the screens they open. The list lives in mapScreens.ts.

const byId = Object.fromEntries(SCREENS.map((s) => [s.id, s]));
const short = (w: Who) => ROLES[w].split(' (')[0];
/** Screens with a button that opens the given one. */
const incoming = (id: string) => SCREENS.filter((s) => s.buttons.some((b) => b.to === id));

function useSelected() {
  const first = window.location.hash.slice(1);
  const [selected, setSelected] = useState(byId[first] ? first : 'today');
  const select = useCallback((id: string) => {
    setSelected(id);
    window.history.replaceState(null, '', `#${id}`);
  }, []);
  return [selected, select] as const;
}

type Arrow = { key: string; d: string };

export function AppMapPage() {
  const [selected, select] = useSelected();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<Who | ''>('');
  const [arrows, setArrows] = useState<Arrow[]>([]);
  const mapRef = useRef<HTMLDivElement>(null);
  const boxes = useRef(new Map<string, HTMLButtonElement>());
  const screen = byId[selected]!;
  const targets = new Set(screen.buttons.map((b) => b.to).filter((t): t is string => Boolean(t)));

  const matches = (id: string) => {
    const s = byId[id]!;
    const q = search.trim().toLowerCase();
    const text = [s.name, s.what, ...s.buttons.map((b) => `${b.label} ${b.does ?? ''}`)].join(' ').toLowerCase();
    const seen = !role || s.who.includes(role) || s.who.includes('anyone');
    return (!q || text.includes(q)) && seen;
  };

  // Arrows from the selected screen to every screen its buttons open.
  const drawArrows = useCallback(() => {
    const map = mapRef.current;
    if (!map || window.matchMedia('(max-width: 800px)').matches) return setArrows([]);
    const origin = map.getBoundingClientRect();
    const box = (id: string) => {
      const r = boxes.current.get(id)?.getBoundingClientRect();
      return r ? { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height } : null;
    };
    const a = box(selected);
    if (!a) return setArrows([]);
    const next: Arrow[] = [];
    for (const t of new Set(byId[selected]!.buttons.map((b) => b.to).filter((x): x is string => Boolean(x) && x !== selected))) {
      const b = box(t);
      if (!b) continue;
      const sameCol = Math.abs(b.x - a.x) < 20;
      const right = b.x > a.x + a.w / 2;
      const x1 = sameCol || right ? a.x + a.w : a.x;
      const x2 = sameCol ? b.x + b.w : right ? b.x : b.x + b.w;
      const y1 = a.y + a.h / 2;
      const y2 = b.y + b.h / 2;
      // Within a column, a short loop into the gap beside it; across columns, an S-curve.
      const bend = sameCol ? 16 + Math.min(Math.abs(y2 - y1) / 40, 4) : (x2 - x1) / 2;
      next.push({ key: t, d: `M${x1},${y1} C${x1 + bend},${y1} ${x2 + (sameCol ? bend : -bend)},${y2} ${x2},${y2}` });
    }
    setArrows(next);
  }, [selected]);

  useLayoutEffect(drawArrows, [drawArrows]);
  useEffect(() => {
    window.addEventListener('resize', drawArrows);
    return () => window.removeEventListener('resize', drawArrows);
  }, [drawArrows]);

  const go = (id: string) => {
    select(id);
    boxes.current.get(id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const from = incoming(selected);

  return (
    <section>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="text-base font-semibold">App map</h2>
        <label className="flex items-center gap-1.5">
          Search
          <input type="search" className={field} placeholder="Screen or button" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label className="flex items-center gap-1.5">
          Show what this person sees
          <select className={field} value={role} onChange={(e) => setRole(e.target.value as Who | '')}>
            <option value="">Everyone</option>
            {Object.entries(ROLES).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <span className="text-muted">
          Click a screen to see its buttons and where they go. Dashed: planned, not built. Checked against the app {MAP_UPDATED}.
        </span>
      </div>

      <div className="mt-4 grid gap-6 min-[801px]:grid-cols-[1fr_340px]">
        <div ref={mapRef} className="relative">
          <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
            <defs>
              <marker id="map-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" className="fill-accent" />
              </marker>
            </defs>
            {arrows.map((a) => (
              <path key={a.key} d={a.d} fill="none" className="stroke-accent" strokeWidth={1.5} strokeOpacity={0.7} markerEnd="url(#map-arrow)" />
            ))}
          </svg>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-x-5 gap-y-6">
            {AREAS.map((area) => (
              <section key={area.id}>
                <h3 className="text-[13px] font-semibold">{area.name}</h3>
                <p className="mb-2 text-xs text-muted">{area.about}</p>
                {SCREENS.filter((s) => s.area === area.id).map((s) => {
                  const on = s.id === selected;
                  return (
                    <button
                      key={s.id}
                      ref={(el) => {
                        if (el) boxes.current.set(s.id, el);
                        else boxes.current.delete(s.id);
                      }}
                      type="button"
                      aria-pressed={on}
                      onClick={() => select(s.id)}
                      className={[
                        'relative mb-1.5 block w-full border bg-white px-2 py-1.5 text-left hover:border-accent',
                        s.planned ? 'border-dashed bg-[#fff8e1]' : '',
                        on ? 'border-2 border-accent bg-[#e8f0fe] px-[7px] py-[5px]' : targets.has(s.id) ? 'border-accent' : 'border-line',
                        matches(s.id) ? '' : 'opacity-25',
                      ].join(' ')}
                    >
                      {s.name}
                      <span className="block text-[11px] text-muted">{s.who.map(short).join(', ')}</span>
                    </button>
                  );
                })}
              </section>
            ))}
          </div>
        </div>

        <aside className="min-[801px]:sticky min-[801px]:top-4 min-[801px]:max-h-[calc(100dvh-2rem)] min-[801px]:self-start min-[801px]:overflow-auto border-line min-[801px]:border-l min-[801px]:pl-4" aria-live="polite">
          <h3 className="text-base font-semibold">{screen.name}</h3>
          {screen.planned && <span className="mt-1 inline-block border border-[#8a6d00] px-1 text-[11px] text-[#8a6d00]">Planned: {screen.planned}</span>}
          <p className="mt-1">{screen.what}</p>
          <h4 className="mt-4 font-semibold">Who sees it</h4>
          <div className="mt-1 flex flex-wrap gap-1">
            {screen.who.map((w) => (
              <span key={w} className="border border-line px-1 text-[11px]">
                {ROLES[w]}
              </span>
            ))}
          </div>
          <h4 className="mt-4 font-semibold">Buttons</h4>
          {screen.buttons.length === 0 ? (
            <p className="text-muted">Nothing to tap: it’s for reading.</p>
          ) : (
            <ul className="mt-1 list-disc pl-5">
              {screen.buttons.map((b) => (
                <li key={b.label} className="my-1">
                  <b className="font-semibold">{b.label}</b>
                  {b.to && (
                    <>
                      {' → '}
                      <button type="button" className={link} onClick={() => go(b.to!)}>
                        {byId[b.to]?.name ?? b.to}
                      </button>
                    </>
                  )}
                  {b.does && <span className="block text-muted">{b.does}</span>}
                </li>
              ))}
            </ul>
          )}
          <h4 className="mt-4 font-semibold">Reached from</h4>
          {from.length === 0 ? (
            <p className="text-muted">Its tab or address.</p>
          ) : (
            <ul className="mt-1 list-disc pl-5">
              {from.map((f) => (
                <li key={f.id}>
                  <button type="button" className={link} onClick={() => go(f.id)}>
                    {f.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </section>
  );
}
