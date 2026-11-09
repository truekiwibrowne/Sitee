import { useState } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  formatTimeOfDay,
  paths,
  placeLabel,
  REPEAT_LABEL,
  ROLE_LABEL,
  scheduleSchema,
  WEEK_OF_MONTH_LABEL,
  WEEKDAY_NAMES,
  type Project,
  type Schedule,
  type TaskTemplate,
  type UserDoc,
  type Zone,
} from '@site-streak/shared';
import { db, functions } from '../lib/firebase';
import { useQueryData } from '../data/useFirestore';
import { messageOf } from '../admin/api';
import { ErrorNote } from '../ui/Field';
import { dayLabel } from './TaskList';

// The repeating jobs a manager has assigned (admins: everyone's), with a way to cancel each.
// Cancelling removes the job and its tasks still to do; done ones stay.

const callCancelSchedule = httpsCallable<{ scheduleId: string }, { tasksRemoved: number }>(functions, 'cancelSchedule');

type Named<T> = (T & { id: string })[];

/** e.g. "Weekly · Mon, Thu · 9 am", "Monthly · 2nd Tue", "Once · 12 Nov". */
function howOften(s: Schedule) {
  const days =
    s.repeat === 'weekly'
      ? s.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', ')
      : s.repeat === 'monthly'
        ? s.monthDays.join(', ')
        : s.repeat === 'monthlyWeekday'
          ? `${WEEK_OF_MONTH_LABEL[s.weekOfMonth ?? 0]} ${WEEKDAY_NAMES[s.weekdays[0] ?? 0]}`
          : s.repeat === 'yearly'
            ? s.yearDates.join(', ')
            : null;
  const label = s.to === s.from ? 'Once' : s.repeat === 'monthlyWeekday' ? 'Monthly' : REPEAT_LABEL[s.repeat];
  return [label, days, s.dueTime && formatTimeOfDay(s.dueTime)].filter(Boolean).join(' · ');
}

export function RepeatingJobs(props: {
  orgId: string;
  uid: string;
  isAdmin: boolean;
  today: string;
  people: Named<UserDoc>;
  forms: Named<TaskTemplate>;
  projects: Named<Project>;
  zones: Named<Zone>;
}) {
  const { orgId, uid, isAdmin, today, people, forms, projects, zones } = props;
  const q = isAdmin ? collection(db, paths.schedules(orgId)) : query(collection(db, paths.schedules(orgId)), where('assignedById', '==', uid));
  const { data: schedules } = useQueryData(q, `${orgId}/schedules/${isAdmin ? 'all' : uid}`, scheduleSchema);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const running = schedules.filter((s) => s.to === null || s.to >= today).sort((a, b) => a.from.localeCompare(b.from));
  if (running.length === 0 && !note) return null;

  async function cancel(id: string) {
    if (confirm !== id) {
      setConfirm(id);
      return;
    }
    setBusy(id);
    setError(null);
    try {
      const { data } = await callCancelSchedule({ scheduleId: id });
      setNote(`Cancelled. ${data.tasksRemoved} ${data.tasksRemoved === 1 ? 'task' : 'tasks'} still to do came off their path.`);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  const nameOf = (id: string | null) => (id ? (people.find((p) => p.id === id)?.name ?? 'Someone who’s left') : 'the company');
  const whoOf = (s: Schedule) => (s.role ? `Everyone who’s a ${ROLE_LABEL[s.role].toLowerCase()}` : nameOf(s.assigneeId));
  const placeOf = (s: Schedule) => {
    if (!s.projectId) return 'Every project';
    const project = projects.find((p) => p.id === s.projectId)?.name ?? '';
    return placeLabel(project, s.zoneId ? (zones.find((z) => z.id === s.zoneId)?.name ?? '') : null);
  };
  const datesOf = (s: Schedule) =>
    s.to === s.from ? dayLabel(s.from) : s.to === null ? (s.from > today ? `From ${dayLabel(s.from)}, until stopped` : 'Until stopped') : s.from > today ? `From ${dayLabel(s.from)} until ${dayLabel(s.to)}` : `Until ${dayLabel(s.to)}`;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-black">{isAdmin ? 'Repeating jobs' : 'Your repeating jobs'}</h2>
      {note && (
        <p role="status" className="font-bold text-teal-shadow">
          {note}
        </p>
      )}
      <ErrorNote>{error}</ErrorNote>
      {running.map((s) => (
        <div key={s.id} className="flex flex-col gap-1 rounded-btn border-2 border-card-line bg-white px-4 py-3">
          <span className="font-black">
            {forms.find((f) => f.id === s.formId)?.name ?? 'A deleted form'} · {whoOf(s)}
          </span>
          <span className="text-sm text-muted">
            {howOften(s)} · {placeOf(s)}
          </span>
          <span className="text-sm text-muted">
            {datesOf(s)}
            {isAdmin && s.assignedById !== uid ? ` · set by ${nameOf(s.assignedById)}` : ''}
          </span>
          <button
            type="button"
            disabled={busy === s.id}
            onClick={() => void cancel(s.id)}
            className="min-h-11 self-start font-bold text-coral-shadow underline"
          >
            {busy === s.id ? 'Cancelling…' : confirm === s.id ? 'Tap again to cancel it and its tasks still to do' : 'Cancel this job'}
          </button>
        </div>
      ))}
    </section>
  );
}
