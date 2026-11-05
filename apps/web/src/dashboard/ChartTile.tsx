import { motion, useReducedMotion } from 'framer-motion';
import { chartValue, localDateIn, recentWeeks, type ChartColour, type DashChart } from '@site-streak/shared';
import { Brix } from '../ui/Brix';
import { useCountUp } from '../ui/useCountUp';
import { Tile } from './tiles';

// One of the admin's own charts (docs/DASHBOARD.md), drawn from the weekly counts Cloud
// Functions keep on it: bars or a line over 12 weeks, a big number, a split of this week's
// answers, or the days since an answer last came up.

export type ChartDoc = DashChart & { id: string };

const COLOUR: Record<ChartColour, { fill: string; dark: string; soft: string }> = {
  teal: { fill: '#2BB3A3', dark: '#17766C', soft: '#BFE8E2' },
  coral: { fill: '#FF7A59', dark: '#C2410C', soft: '#FFD3C6' },
  sky: { fill: '#8EC9F2', dark: '#4F93C4', soft: '#D6ECFB' },
  yellow: { fill: '#FFC93C', dark: '#D69E00', soft: '#FFEDB8' },
};
/** For the split of answers: the chart's colour first, then the others. */
const SPLIT_ORDER: ChartColour[] = ['teal', 'coral', 'sky', 'yellow'];
const EXTRA = ['#B8A1E3', '#E3A268', '#9AA4B2', '#7FD08A'];

const weekLabel = (weekId: string, last: boolean) => (last ? 'This wk' : `W${Number(weekId.slice(-2))}`);

function Bars({ values, weeks, colour }: { values: number[]; weeks: string[]; colour: ChartColour }) {
  const still = useReducedMotion() ?? false;
  const max = Math.max(1, ...values);
  const W = 720;
  const H = 260;
  const bw = W / values.length;
  const c = COLOUR[colour];
  return (
    <svg viewBox={`0 0 ${W} ${H + 34}`} className="min-h-0 w-full flex-1" preserveAspectRatio="xMidYMid meet" role="img" aria-label={`Weekly figures: ${values.join(', ')}`}>
      <path d={`M0 ${H}H${W}`} stroke="#E6E1D6" strokeWidth="2" />
      {values.map((v, i) => {
        const h = (v / max) * (H - 34);
        const last = i === values.length - 1;
        return (
          <g key={weeks[i]}>
            <motion.rect
              x={i * bw + 6}
              width={bw - 12}
              rx="8"
              fill={last ? c.fill : c.soft}
              stroke={last ? c.dark : 'none'}
              strokeWidth="2"
              initial={still ? false : { y: H, height: 0 }}
              animate={{ y: H - h, height: h }}
              transition={{ duration: 0.7, delay: still ? 0 : i * 0.04 }}
            />
            {v > 0 && (
              <text x={i * bw + bw / 2} y={H - h - 8} textAnchor="middle" fontSize="20" fontWeight="900" fill="#24324A">
                {v}
              </text>
            )}
            <text x={i * bw + bw / 2} y={H + 26} textAnchor="middle" fontSize="16" fontWeight="800" fill="#5A6478">
              {weekLabel(weeks[i]!, last)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Line({ values, weeks, colour }: { values: number[]; weeks: string[]; colour: ChartColour }) {
  const max = Math.max(1, ...values);
  const W = 720;
  const H = 260;
  const step = W / Math.max(1, values.length - 1);
  const c = COLOUR[colour];
  const pts = values.map((v, i) => [i * step, H - 20 - (v / max) * (H - 60)] as const);
  return (
    <svg viewBox={`-20 0 ${W + 40} ${H + 34}`} className="min-h-0 w-full flex-1" role="img" aria-label={`Weekly figures: ${values.join(', ')}`}>
      <path d={`M-20 ${H}H${W + 20}`} stroke="#E6E1D6" strokeWidth="2" />
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={c.fill} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      {pts.map(([x, y], i) => {
        const last = i === pts.length - 1;
        return (
          <g key={weeks[i]}>
            <circle cx={x} cy={y} r={last ? 11 : 7} fill={last ? c.fill : '#fff'} stroke={c.dark} strokeWidth="3" />
            {last && (
              <text x={x} y={y - 18} textAnchor="end" fontSize="24" fontWeight="900" fill="#24324A">
                {values[i]}
              </text>
            )}
            <text x={x} y={H + 26} textAnchor="middle" fontSize="16" fontWeight="800" fill="#5A6478">
              {weekLabel(weeks[i]!, last)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Big({ value, last, colour, unit }: { value: number; last: number; colour: ChartColour; unit: string }) {
  const shown = useCountUp(value);
  const diff = Math.round((value - last) * 10) / 10;
  return (
    <div className="flex flex-1 flex-col justify-center gap-2">
      <p className="text-8xl leading-none font-black tabular-nums" style={{ color: COLOUR[colour].dark }}>
        {shown}
        {unit && <span className="ml-2 text-3xl text-muted">{unit}</span>}
      </p>
      <p className="flex items-center gap-2 text-lg font-bold text-muted">
        {diff !== 0 && (
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className={diff > 0 ? '' : 'rotate-180'}>
            <path d="M12 4l8 10H4z" fill="#5A6478" />
          </svg>
        )}
        Last week: {last}
      </p>
    </div>
  );
}

function Split({ answers, colour }: { answers: Record<string, number>; colour: ChartColour }) {
  const parts = Object.entries(answers)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  const total = parts.reduce((a, [, n]) => a + n, 0);
  if (!total) return <p className="text-muted">No answers yet this week.</p>;
  const palette = [colour, ...SPLIT_ORDER.filter((c) => c !== colour)].map((c) => COLOUR[c].fill).concat(EXTRA);
  const r = 70;
  const circ = 2 * Math.PI * r;
  // Where each slice starts round the ring.
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((sum, [, n]) => sum + (n / total) * circ, 0));
  return (
    <div className="flex flex-1 items-center gap-6">
      <svg viewBox="0 0 180 180" className="size-44 shrink-0" role="img" aria-label={parts.map(([a, n]) => `${a}: ${n}`).join(', ')}>
        {parts.map(([a, n], i) => {
          const len = (n / total) * circ;
          return (
            <circle key={a} cx="90" cy="90" r={r} fill="none" stroke={palette[i % palette.length]} strokeWidth="34" strokeDasharray={`${Math.max(0, len - 3)} ${circ}`} strokeDashoffset={-starts[i]!} transform="rotate(-90 90 90)" />
          );
        })}
        <text x="90" y="100" textAnchor="middle" fontSize="32" fontWeight="900" fill="#24324A">
          {total}
        </text>
      </svg>
      <ul className="flex min-w-0 flex-col gap-2 text-lg font-black">
        {parts.slice(0, 6).map(([a, n], i) => (
          <li key={a} className="flex items-center gap-2">
            <span className="size-5 shrink-0 rounded-md" style={{ background: palette[i % palette.length] }} />
            <span className="truncate">{a}</span>
            <span className="text-muted tabular-nums">{n}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DaysSince({ chart, now }: { chart: ChartDoc; now: number }) {
  const at = chart.stats?.lastAt?.toMillis();
  const days = at ? Math.floor((now - at) / (24 * 60 * 60_000)) : null;
  const shown = useCountUp(days ?? 0);
  return (
    <div className="flex flex-1 flex-col justify-center gap-2">
      {days === null ? (
        <p className="text-3xl font-black text-teal-shadow">Not in the last 12 weeks</p>
      ) : (
        <p className="text-8xl leading-none font-black tabular-nums" style={{ color: COLOUR[chart.colour].dark }}>
          {shown}
          <span className="ml-3 text-3xl text-muted">{days === 1 ? 'day' : 'days'}</span>
        </p>
      )}
      <p className="text-lg font-bold text-muted">
        since “{chart.fieldLabel}” was “{chart.answer}”
      </p>
    </div>
  );
}

const SUBTITLE: Record<DashChart['kind'], (c: DashChart) => string> = {
  weekly: (c) => `${c.sum === 'average' ? 'average' : 'total'} per week`,
  line: (c) => `${c.sum === 'average' ? 'average' : 'total'} per week`,
  big: (c) => `${c.sum === 'average' ? 'average' : 'total'} this week`,
  split: () => 'this week',
  count: (c) => `“${c.answer}” per week`,
  daysSince: () => 'days since',
};

export function ChartTile({ chart, now, className }: { chart: ChartDoc; now: Date; className?: string }) {
  const weeks = recentWeeks(localDateIn(Intl.DateTimeFormat().resolvedOptions().timeZone, now));
  const stats = chart.stats;
  const values = weeks.map((w) => chartValue(chart, stats?.weeks[w]));
  const thisWeek = weeks[weeks.length - 1]!;
  return (
    <Tile kicker={`Your chart · ${chart.fieldLabel}`} title={chart.title} aside={SUBTITLE[chart.kind](chart)} className={className}>
      {!stats ? (
        <div className="flex flex-1 items-center gap-4">
          <Brix mood="idle" size={80} />
          <p className="text-lg font-black">Counting the last 12 weeks…</p>
        </div>
      ) : chart.kind === 'weekly' || chart.kind === 'count' ? (
        <Bars values={values} weeks={weeks} colour={chart.colour} />
      ) : chart.kind === 'line' ? (
        <Line values={values} weeks={weeks} colour={chart.colour} />
      ) : chart.kind === 'big' ? (
        <Big value={values[values.length - 1] ?? 0} last={values[values.length - 2] ?? 0} colour={chart.colour} unit="" />
      ) : chart.kind === 'split' ? (
        <Split answers={stats.weeks[thisWeek]?.answers ?? {}} colour={chart.colour} />
      ) : (
        <DaysSince chart={chart} now={now.getTime()} />
      )}
    </Tile>
  );
}
