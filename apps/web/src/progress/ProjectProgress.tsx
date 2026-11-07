import { useState } from 'react';
import { collection, limit, orderBy, query } from 'firebase/firestore';
import {
  daysBetween,
  evPlanSchema,
  evSnapshotSchema,
  evStatus,
  forecastFinish,
  localDateIn,
  paths,
  plannedCurve,
  plannedValue,
  planSpan,
  type EvSnapshot,
  type WorkPackage,
} from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';
import { Button } from '../ui/Button';
import { EvPlanEditor } from './EvPlanEditor';
import { scheduleWords } from './EvAnswerView';

// A project's earned value at a glance (docs/EARNED_VALUE.md, step 3): where it stands at the
// last report, the plan line against the reports over time, a rough forecast finish, and each
// work package. Only admins, construction managers and the project's project managers get here
// (the rules stop anyone else reading the plan or the snapshots).

/** Short money for cards and the chart: "UGX 868M". */
function shortMoney(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString()}`;
  }
}

const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const niceDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

function Card({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-card border-2 border-card-line bg-white px-4 py-3">
      <span className="block text-sm font-bold text-muted">{label}</span>
      <span className={`block text-xl font-black ${tone === 'bad' ? 'text-coral-shadow' : tone === 'good' ? 'text-teal-shadow' : ''}`}>{value}</span>
      {sub && <span className="block text-sm text-muted">{sub}</span>}
    </div>
  );
}

/** The plan line (planned value) and each report's earned value, as % of the budget over time. */
function EvChart({ packages, snapshots, today, currency }: { packages: WorkPackage[]; snapshots: EvSnapshot[]; today: string; currency: string }) {
  const curve = plannedCurve(packages);
  const bac = packages.reduce((s, p) => s + p.budget, 0);
  if (curve.length === 0 || bac <= 0) return null;
  const first = [curve[0]!.date, ...snapshots.map((s) => s.date)].sort()[0]!;
  const last = [curve.at(-1)!.date, today, ...snapshots.map((s) => s.date)].sort().at(-1)!;
  const span = Math.max(1, daysBetween(first, last));

  const W = 360;
  const H = 190;
  const left = 34;
  const right = 10;
  const top = 12;
  const bottom = 26;
  const x = (date: string) => left + (daysBetween(first, date) / span) * (W - left - right);
  // Earned value can't pass the budget, but a reshuffled plan can leave old reports above it.
  const yMax = Math.max(1, ...snapshots.map((s) => s.ev / bac));
  const y = (share: number) => top + (1 - share / yMax) * (H - top - bottom);
  const planPath = curve.map((c, i) => `${i ? 'L' : 'M'}${x(c.date).toFixed(1)} ${y(c.pv / bac).toFixed(1)}`).join('');
  const evPoints = snapshots.map((s) => ({ date: s.date, x: x(s.date), y: y(s.ev / bac), share: s.ev / bac }));
  const evPath = evPoints.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  const todayX = x(today);
  const lastPoint = evPoints.at(-1);
  const label = `Plan line from ${niceDate(curve[0]!.date)} to ${niceDate(curve.at(-1)!.date)}. ${
    lastPoint ? `Last report ${niceDate(lastPoint.date)}: ${Math.round(lastPoint.share * 100)}% earned, against ${pctOf(plannedValue(packages, lastPoint.date), bac)}% planned.` : 'No reports yet.'
  }`;

  return (
    <figure className="flex flex-col gap-2 rounded-card border-2 border-card-line bg-white p-4">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-bold text-muted">
        <span className="flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden="true">
            <path d="M1 4H21" stroke="#5A6478" strokeWidth="2.5" strokeDasharray="5 4" />
          </svg>
          Planned
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="22" height="10" aria-hidden="true">
            <path d="M1 5H21" stroke="#2BB3A3" strokeWidth="3" />
            <circle cx="11" cy="5" r="4" fill="#2BB3A3" stroke="#17766C" strokeWidth="1.5" />
          </svg>
          Earned (each report)
        </span>
        <span className="ml-auto">100% = {shortMoney(bac, currency)}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="max-h-72 w-full" role="img" aria-label={label}>
        {[0, 0.5, 1].map((share) => (
          <g key={share}>
            <path d={`M${left} ${y(share)}H${W - right}`} stroke="#E6E1D6" strokeWidth="1.5" />
            <text x={left - 6} y={y(share) + 4} textAnchor="end" fontSize="11" fontWeight="800" fill="#5A6478">
              {share * 100}%
            </text>
          </g>
        ))}
        {today >= first && today <= last && (
          <g>
            <path d={`M${todayX} ${top}V${H - bottom}`} stroke="#FFC93C" strokeWidth="2" strokeDasharray="3 3" />
            <text x={todayX} y={H - 8} textAnchor="middle" fontSize="11" fontWeight="900" fill="#24324A">
              Today
            </text>
          </g>
        )}
        <text x={left} y={H - 8} fontSize="11" fontWeight="800" fill="#5A6478">
          {shortDate(first)}
        </text>
        <text x={W - right} y={H - 8} textAnchor="end" fontSize="11" fontWeight="800" fill="#5A6478">
          {shortDate(last)}
        </text>
        <path d={planPath} fill="none" stroke="#5A6478" strokeWidth="2.5" strokeDasharray="6 5" strokeLinejoin="round" />
        {evPoints.length > 1 && <path d={evPath} fill="none" stroke="#2BB3A3" strokeWidth="3" strokeLinejoin="round" />}
        {evPoints.map((p) => (
          <circle key={p.date} cx={p.x} cy={p.y} r="4.5" fill="#2BB3A3" stroke="#17766C" strokeWidth="1.5" />
        ))}
      </svg>
    </figure>
  );
}

function PackageRow({ p, currency }: { p: ReturnType<typeof evStatus>['packages'][number]; currency: string }) {
  const sv = p.ev - p.pv;
  const behind = p.pct + 2 < p.plannedPct;
  return (
    <li className="flex flex-col gap-1.5 rounded-card border-2 border-card-line bg-white px-4 py-3">
      <span className="flex justify-between gap-3">
        <span className="min-w-0 font-black">
          <span className="text-muted">{p.code}</span> {p.name}
        </span>
        <span className="shrink-0 font-black">{p.pct}%</span>
      </span>
      {/* Done so far, with a mark where the plan says it should be. */}
      <span className="relative block h-3 rounded-full bg-locked" aria-hidden="true">
        <span className={`absolute inset-y-0 left-0 rounded-full ${behind ? 'bg-coral' : 'bg-teal'}`} style={{ width: `${Math.min(100, p.pct)}%` }} />
        <span className="absolute -inset-y-1 w-1 -translate-x-1/2 rounded-full bg-ink" style={{ left: `${Math.min(100, p.plannedPct)}%` }} />
      </span>
      <span className="text-sm text-muted">
        Planned {Math.round(p.plannedPct)}% · earned {shortMoney(p.ev, currency)} of {shortMoney(p.budget, currency)} ·{' '}
        <span className={sv < 0 ? 'font-bold text-coral-shadow' : ''}>
          {sv < 0 ? `${shortMoney(-sv, currency)} behind` : sv > 0 ? `${shortMoney(sv, currency)} ahead` : 'on plan'}
        </span>
      </span>
    </li>
  );
}

export function ProjectProgress({
  orgId,
  projectId,
  projectName,
  timezone,
  zones,
}: {
  orgId: string;
  projectId: string;
  projectName: string;
  timezone: string;
  zones: { id: string; name: string }[];
}) {
  const { data: plan, loading } = useDocData(`${paths.evPlans(orgId)}/${projectId}`, evPlanSchema);
  const { data: newestFirst } = useQueryData(
    query(collection(db, paths.evSnapshots(orgId, projectId)), orderBy('date', 'desc'), limit(120)),
    `evsnaps/${orgId}/${projectId}`,
    evSnapshotSchema,
  );
  const [editing, setEditing] = useState(false);
  const [order, setOrder] = useState<'plan' | 'behind'>('plan');

  if (loading) return <p className="text-muted">Loading…</p>;
  const editor = <EvPlanEditor orgId={orgId} projectId={projectId} projectName={projectName} timezone={timezone} zones={zones} onDone={() => setEditing(false)} />;
  if (!plan || plan.packages.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-muted">No earned value plan for {projectName} yet. Add its work packages below, and the weekly Earned value report fills in the rest.</p>
        {editor}
      </div>
    );
  }
  if (editing) return editor;

  const today = localDateIn(timezone);
  const snapshots = [...newestFirst].reverse();
  const last = newestFirst[0] ?? null;
  const status = evStatus(plan, last, last?.date ?? today);
  const span = planSpan(plan.packages);
  const forecast = forecastFinish(span, status.spi);
  const late = forecast && span ? daysBetween(span.finish, forecast) : 0;
  const sorted = order === 'behind' ? [...status.packages].sort((a, b) => a.ev - a.pv - (b.ev - b.pv)) : status.packages;
  const flagged = last ? last.packages.filter((p) => p.flags.some((f) => f !== 'notReported')).length : 0;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        {last ? `As at the last report, ${niceDate(last.date)}.` : 'No Earned value report yet: everything shows 0% done.'} Planned value spreads each package’s budget evenly between its planned dates.
      </p>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Card label="Done" value={`${pctOf(status.ev, status.bac)}%`} sub={`Plan said ${pctOf(status.pv, status.bac)}%`} />
        <Card
          label="Schedule"
          value={status.spi === null ? 'Not started' : (scheduleWords(status.spi).split(' (')[0] ?? '').replace(/^\w/, (c) => c.toUpperCase())}
          sub={status.spi === null ? 'Nothing planned yet' : `SPI ${status.spi.toFixed(2)}`}
          tone={status.spi === null ? undefined : status.spi < 0.98 ? 'bad' : 'good'}
        />
        <Card label="Earned value" value={shortMoney(status.ev, plan.currency)} sub={`${status.sv < 0 ? '' : '+'}${shortMoney(status.sv, plan.currency)} against plan`} tone={status.sv < 0 ? 'bad' : undefined} />
        <Card
          label="Forecast finish"
          value={forecast ? niceDate(forecast) : '–'}
          sub={forecast && span ? (late > 0 ? `${late} days after the plan` : late < 0 ? `${-late} days early` : 'On the planned day') : span ? `Planned ${niceDate(span.finish)}` : undefined}
          tone={forecast ? (late > 0 ? 'bad' : 'good') : undefined}
        />
      </div>
      {forecast && <p className="-mt-2 text-xs text-muted">The forecast is rough: the planned length ÷ SPI, from the start ({span ? niceDate(span.start) : ''}).</p>}

      <EvChart packages={plan.packages} snapshots={snapshots} today={today} currency={plan.currency} />

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-black">
            Work packages <span className="text-muted">· budget {shortMoney(status.bac, plan.currency)}</span>
          </h3>
          <button type="button" onClick={() => setOrder(order === 'plan' ? 'behind' : 'plan')} className="min-h-11 shrink-0 text-sm font-bold text-muted underline">
            {order === 'plan' ? 'Most behind first' : 'Plan order'}
          </button>
        </div>
        <p className="text-sm text-muted">The bar is what’s done; the dark mark is where the plan says it should be.</p>
        <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
          {sorted.map((p) => (
            <PackageRow key={p.id} p={p} currency={plan.currency} />
          ))}
        </ul>
      </section>

      {newestFirst.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-black">Reports</h3>
          {flagged > 0 && <p className="text-sm font-bold text-coral-shadow">The last report flagged {flagged === 1 ? '1 package' : `${flagged} packages`}: see it in the reviews.</p>}
          <ul className="flex flex-col divide-y-2 divide-card-line rounded-card border-2 border-card-line bg-white">
            {newestFirst.slice(0, 8).map((s, i) => {
              const before = newestFirst[i + 1];
              const done = pctOf(s.ev, s.bac);
              const change = before ? done - pctOf(before.ev, before.bac) : null;
              return (
                <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="font-bold">{niceDate(s.date)}</span>
                  <span className="text-right text-sm">
                    <span className="font-black">{done}% done</span>
                    {change !== null && <span className="text-muted"> ({change >= 0 ? '+' : ''}{change})</span>}
                    {s.spi !== null && <span className={`block ${s.spi < 0.98 ? 'text-coral-shadow' : 'text-muted'}`}>SPI {s.spi.toFixed(2)}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <Button variant="ghost" caps={false} onClick={() => setEditing(true)}>
        Edit the plan
      </Button>
    </div>
  );
}
