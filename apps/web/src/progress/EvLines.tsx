import { daysBetween } from '@site-streak/shared';

// The earned value chart (docs/EARNED_VALUE.md): the plan line against each report's earned
// value, both as % of the budget, with today marked. Used on the admin's project page and
// the company dashboard. Plain SVG.

type Point = { date: string; pct: number };

const niceDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function EvLegend({ className = '' }: { className?: string }) {
  return (
    <span className={`flex flex-wrap items-center gap-x-4 gap-y-1 font-bold text-muted ${className}`}>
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
    </span>
  );
}

/** `width`/`height`: the drawing's shape; it scales to fit its box. */
export function EvLines({ plan, reports, today, width = 360, height = 190, className = '' }: { plan: Point[]; reports: Point[]; today: string; width?: number; height?: number; className?: string }) {
  if (plan.length === 0) return null;
  const first = [plan[0]!.date, ...reports.map((s) => s.date)].sort()[0]!;
  const last = [plan.at(-1)!.date, today, ...reports.map((s) => s.date)].sort().at(-1)!;
  const span = Math.max(1, daysBetween(first, last));

  const W = width;
  const H = height;
  const left = 34;
  const right = 10;
  const top = 12;
  const bottom = 26;
  const x = (date: string) => left + (daysBetween(first, date) / span) * (W - left - right);
  // Earned value can't pass the budget, but a reshuffled plan can leave old reports above it.
  const yMax = Math.max(100, ...reports.map((s) => s.pct));
  const y = (pct: number) => top + (1 - pct / yMax) * (H - top - bottom);
  const planPath = plan.map((c, i) => `${i ? 'L' : 'M'}${x(c.date).toFixed(1)} ${y(c.pct).toFixed(1)}`).join('');
  const points = reports.map((s) => ({ date: s.date, x: x(s.date), y: y(s.pct), pct: s.pct }));
  const evPath = points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  const todayX = x(today);
  const lastPoint = points.at(-1);
  const label = `Plan line from ${niceDate(plan[0]!.date)} to ${niceDate(plan.at(-1)!.date)}. ${
    lastPoint ? `${reports.length} reports; the last, ${niceDate(lastPoint.date)}, ${Math.round(lastPoint.pct)}% earned.` : 'No reports yet.'
  }`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} role="img" aria-label={label}>
      {[0, 50, 100].map((pct) => (
        <g key={pct}>
          <path d={`M${left} ${y(pct)}H${W - right}`} stroke="#E6E1D6" strokeWidth="1.5" />
          <text x={left - 6} y={y(pct) + 4} textAnchor="end" fontSize="11" fontWeight="800" fill="#5A6478">
            {pct}%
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
      {points.length > 1 && <path d={evPath} fill="none" stroke="#2BB3A3" strokeWidth="3" strokeLinejoin="round" />}
      {points.map((p) => (
        <circle key={p.date} cx={p.x} cy={p.y} r="4.5" fill="#2BB3A3" stroke="#17766C" strokeWidth="1.5" />
      ))}
    </svg>
  );
}
