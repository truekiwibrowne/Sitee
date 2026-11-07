import { daysBetween, type DashboardProject, type EvDashboardProject } from '@site-streak/shared';
import { EvLegend, EvLines } from '../progress/EvLines';
import { Tile } from './tiles';

// Earned value on the company dashboard (docs/EARNED_VALUE.md): one project's plan line against
// its weekly reports, as % of its budget, with % done, schedule and forecast finish. No money
// here: the office TVs show it too.

const niceDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function schedule(spi: number | null) {
  if (spi === null) return { word: 'Not started', tone: 'text-muted' };
  if (spi >= 1.02) return { word: 'Ahead', tone: 'text-teal-shadow' };
  if (spi >= 0.98) return { word: 'On plan', tone: 'text-teal-shadow' };
  return { word: 'Behind', tone: 'text-coral-shadow' };
}

function Figure({ label, value, sub, tone = '', compact }: { label: string; value: string; sub?: string; tone?: string; compact: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-sm font-black tracking-wide text-muted uppercase">{label}</p>
      <p className={`leading-tight font-black tabular-nums ${compact ? 'text-2xl' : 'text-4xl'} ${tone}`}>{value}</p>
      {sub && <p className={`font-bold text-muted ${compact ? 'text-sm' : 'text-base'}`}>{sub}</p>}
    </div>
  );
}

export function EvTile({ project, ev, compact = false, className }: { project: DashboardProject; ev: EvDashboardProject; compact?: boolean; className?: string }) {
  const s = schedule(ev.spi);
  const late = ev.forecast ? daysBetween(ev.finish, ev.forecast) : 0;
  const figures = [
    <Figure key="done" compact={compact} label="Done" value={`${Math.round(ev.donePct)}%`} sub={`plan said ${Math.round(ev.plannedPct)}%`} />,
    <Figure key="schedule" compact={compact} label="Schedule" value={s.word} sub={ev.spi === null ? undefined : `SPI ${ev.spi.toFixed(2)}`} tone={s.tone} />,
    <Figure
      key="finish"
      compact={compact}
      label="Forecast finish"
      value={ev.forecast ? niceDate(ev.forecast) : niceDate(ev.finish)}
      sub={!ev.forecast ? 'as planned' : late > 0 ? `${late} days late` : late < 0 ? `${-late} days early` : 'on the planned day'}
      tone={ev.forecast && late > 0 ? 'text-coral-shadow' : ''}
    />,
  ];
  return (
    <Tile
      kicker="Earned value"
      title={project.name}
      aside={ev.reports.length ? `last report ${new Date(`${ev.asOf}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : 'no reports yet'}
      className={className}
    >
      <div className={`flex min-h-0 flex-1 gap-5 ${compact ? 'flex-col' : 'flex-row'}`}>
        <div className={compact ? 'grid grid-cols-3 gap-3' : 'flex w-64 shrink-0 flex-col justify-center gap-5'}>{figures}</div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          <EvLegend className={compact ? 'text-xs' : 'text-sm'} />
          <EvLines plan={ev.plan} reports={ev.reports} today={project.date} width={compact ? 360 : 640} height={compact ? 170 : 260} className="min-h-0 w-full flex-1" />
        </div>
      </div>
    </Tile>
  );
}

/** The projects on the dashboard that have an earned value plan, in the dashboard's order. */
export const evProjects = (projects: DashboardProject[], ev: Record<string, EvDashboardProject>) =>
  projects.flatMap((p) => (ev[p.id] ? [{ project: p, ev: ev[p.id]! }] : []));
