import { formatTimeOfDay, localMinutesIn, weekStartOf, type Task } from '@site-streak/shared';
import { locale } from '../lib/dates';

// Someone's tasks for this week or month as a list grouped by day (week) or by week (month).
// Managers see it when assigning, to check what the person already has on.

type Item = Task & { id: string };

/** "Thu 5 Nov" for a "YYYY-MM-DD" day. */
export function dayLabel(date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale(), { ...opts, timeZone: 'UTC' });
}

function statusChip(t: Item, today: string, readOnly: boolean): { label: string; className: string } {
  if (t.status === 'submitted' || t.status === 'reviewed') return { label: 'Done', className: 'bg-teal text-white' };
  if (t.status === 'late') return { label: 'Late', className: 'bg-coral text-white' };
  if (t.status === 'excused') return { label: 'Excused', className: 'bg-locked text-muted' };
  if (t.status === 'locked') return { label: 'Locked', className: 'bg-locked text-muted' };
  if (t.date < today) return { label: 'Overdue', className: 'bg-coral text-white' };
  return readOnly ? { label: 'To do', className: 'bg-cream text-ink' } : { label: 'Do it', className: 'bg-ink text-white' };
}

type Props = {
  tasks: Item[];
  groupBy: 'day' | 'week';
  today: string;
  timezone: string;
  zoneName: (zoneId: string | null) => string | null;
  /** Shown when there's nothing to list. */
  empty: string;
  /** Without these the list is read-only. */
  onOpen?: (task: Item) => void;
  onView?: (submissionId: string) => void;
};

export function TaskList({ tasks, groupBy, today, timezone, zoneName, empty, onOpen, onView }: Props) {
  if (tasks.length === 0) return <p className="rounded-card border-2 border-dashed border-card-line px-4 py-5 text-center text-muted">{empty}</p>;

  const groups = new Map<string, Item[]>();
  for (const t of [...tasks].sort((a, b) => a.date.localeCompare(b.date) || (a.dueAt?.toMillis() ?? 0) - (b.dueAt?.toMillis() ?? 0))) {
    const key = groupBy === 'day' ? t.date : weekStartOf(t.date);
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const time = (t: Item) => {
    if (!t.dueAt) return null;
    const minutes = localMinutesIn(timezone, new Date(t.dueAt.toMillis()));
    return formatTimeOfDay(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
  };

  return (
    <div className="flex flex-col gap-4">
      {[...groups].map(([key, items]) => (
        <section key={key} className="flex flex-col gap-2">
          <h3 className="text-sm font-black tracking-wider text-muted uppercase">
            {groupBy === 'day' ? (key === today ? 'Today' : dayLabel(key)) : weekStartOf(today) === key ? 'This week' : `Week of ${dayLabel(key, { day: 'numeric', month: 'short' })}`}
          </h3>
          {items.map((t) => {
            const chip = statusChip(t, today, !onOpen);
            const done = t.status === 'submitted' || t.status === 'reviewed';
            const canOpen = !!onOpen && (t.status === 'open' || (t.status === 'late' && !t.submissionId));
            const detail = [groupBy === 'week' ? dayLabel(t.date) : null, time(t) && `due ${time(t)}`, zoneName(t.zoneId), `+${t.xp} XP`].filter(Boolean).join(' · ');
            return (
              <button
                key={t.id}
                type="button"
                disabled={!canOpen && !(done && t.submissionId && onView)}
                onClick={() => (canOpen ? onOpen?.(t) : t.submissionId && onView?.(t.submissionId))}
                className="press flex min-h-14 w-full items-center justify-between gap-3 rounded-btn border-2 border-card-line bg-white px-4 py-2 text-left shadow-chunky-locked disabled:opacity-70"
              >
                <span>
                  <span className="block font-black">{t.title}</span>
                  <span className="block text-sm text-muted">{detail}</span>
                </span>
                <span className={`shrink-0 rounded-btn px-3 py-1.5 text-sm font-black ${chip.className}`}>{chip.label}</span>
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
}
