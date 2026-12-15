import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  dayHalves,
  formatTimeOfDay,
  isCleared,
  isoWeekId,
  leagueMemberSchema,
  localDateIn,
  localMinutesIn,
  lunchboxState,
  monthEndOf,
  paths,
  projectSchema,
  taskSchema,
  taskTemplateSchema,
  userSchema,
  zoneSchema,
  type OpenedLunchbox,
  type Task,
  type TaskTemplate,
} from '@site-streak/shared';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';
import { useNow } from '../data/useNow';
import { tapHaptic } from '../device/haptics';
import { forgetSentReport } from '../report/ReportForm';
import { usePendingPhotoCount } from '../report/uploader';
import { Character, type BrixMood } from '../ui/Brix';
import { Confetti } from '../ui/Confetti';
import { useCountUp } from '../ui/useCountUp';
import { Lunchbox } from './Lunchbox';
import { LunchboxReveal } from './LunchboxReveal';
import { StatusChips } from './StatusChips';
import { TaskNode, type NodeIcon, type NodeState, type NodeTone } from './TaskNode';

// One winding path for the whole month, as in docs/mockups/foreman-today.dc.html, for every
// role: earlier days at the top, then today, then later days in sky blue. Each day is split
// into two halves that each end in a lunchbox (packages/shared/src/lunchbox.ts). Reviews of
// other people's reports are stops on the path like any other task. Tasks can be done in any
// order, early (unless the form says not) or late (less XP, and the day's lunchboxes after
// it are lost). Opening the app scrolls to today's next task.

// Indents that wind the path left and right.
const PATH_OFFSETS = [10, 64, 104, 64];
const offsetAt = (i: number) => PATH_OFFSETS[i % PATH_OFFSETS.length]!;

/** The guide starts worrying this close to the next due time. */
const WORRY_MINUTES = 120;

/** `gain` is XP that has actually arrived; null when none has yet (e.g. waiting for review). */
type Celebration = { gain: string | null; message: string } | null;
type Item = Task & { id: string };

const callOpenLunchbox = httpsCallable<{ date: string; box: 1 | 2 }, OpenedLunchbox>(functions, 'openLunchbox');

const isDone = (t: Task) => t.status === 'submitted' || t.status === 'reviewed';

function iconFor(task: Task, template: TaskTemplate | undefined): NodeIcon {
  if (task.kind === 'review') return 'review';
  switch (template?.category) {
    case 'dailyReport':
    case 'audit':
      return 'report';
    case 'quality':
    case 'healthSafety':
    case 'environment':
      return 'holdPoint';
    default:
      return 'task';
  }
}

/** Inspections and audits are coral on the path; everything else yellow. */
const toneOf = (template: TaskTemplate | undefined): NodeTone =>
  template && ['quality', 'healthSafety', 'environment', 'audit'].includes(template.category) ? 'coral' : 'yellow';

type Props = {
  orgId: string;
  uid: string;
  /** False while a form or another screen covers Today. */
  visible: boolean;
  onOpenTask: (task: Item) => void;
  /** Opens what was sent for a finished task. */
  onViewSubmission: (submissionId: string) => void;
  /** Opens a report someone sent you to review. */
  onReview: (reviewTask: Item) => void;
  /** Open the streak and XP screens (the chips at the top). */
  onStreak: () => void;
  onXp: () => void;
  onLeague: () => void;
};

export function TodayScreen({ orgId, uid, visible, onOpenTask, onViewSubmission, onReview, onStreak, onXp, onLeague }: Props) {
  const now = useNow();
  const { data: user } = useDocData(`${paths.users(orgId)}/${uid}`, userSchema);
  // Due times and "today" follow the project's timezone.
  const projectId = user?.projectIds[0];
  const { data: project } = useDocData(projectId ? `${paths.projects(orgId)}/${projectId}` : null, projectSchema);
  const { data: zones } = useQueryData(collection(db, paths.zones(orgId)), `${orgId}/zones`, zoneSchema);
  const today = project ? localDateIn(project.timezone, now) : null;
  const monthStart = today ? `${today.slice(0, 8)}01` : null;

  // My whole month: the hourly job makes every task up to the end of it.
  const tasksQuery = monthStart
    ? query(collection(db, paths.tasks(orgId)), where('assigneeId', '==', uid), where('date', '>=', monthStart))
    : null;
  const { data: rawTasks, loading: tasksLoading } = useQueryData(tasksQuery, `${orgId}/${uid}/from/${monthStart}`, taskSchema);
  const { data: templates } = useQueryData(collection(db, paths.taskTemplates(orgId)), `${orgId}/templates`, taskTemplateSchema);
  const { data: league } = useDocData(today ? `${paths.leagueMembers(orgId, isoWeekId(today))}/${uid}` : null, leagueMemberSchema);

  // My reports for tasks still to do, including ones waiting for signal. A sent report counts
  // as done straight away; Cloud Functions catch the task status up when it syncs.
  const [sent, setSent] = useState<Map<string, boolean>>(new Map()); // taskId → still pending sync
  const taskIds = rawTasks
    .filter((t) => t.kind !== 'review' && (t.status === 'open' || t.status === 'late'))
    .sort((a, b) => Math.abs(a.date.localeCompare(today ?? '')) - Math.abs(b.date.localeCompare(today ?? '')) || a.date.localeCompare(b.date))
    .map((t) => t.id)
    .slice(0, 30)
    .join(',');
  useEffect(() => {
    if (!taskIds) return;
    const q = query(collection(db, paths.submissions(orgId)), where('authorId', '==', uid), where('taskId', 'in', taskIds.split(',')));
    return onSnapshot(q, { includeMetadataChanges: true }, (snap) => setSent(new Map(snap.docs.map((d) => [d.id, d.metadata.hasPendingWrites]))));
  }, [orgId, uid, taskIds]);

  // Once the server has a report, its local draft and photo records can go.
  useEffect(() => {
    for (const [taskId, pending] of sent) if (!pending) forgetSentReport(orgId, taskId);
  }, [orgId, sent]);

  const mine = useMemo(
    () =>
      rawTasks
        .filter((t) => today && t.date <= monthEndOf(today))
        .map((t) => (sent.has(t.id) && (t.status === 'open' || t.status === 'late') ? { ...t, status: 'submitted' as const, doneOn: today } : t)),
    [rawTasks, sent, today],
  );
  const days = [...new Set(mine.map((t) => t.date))].sort();
  const todays = mine.filter((t) => t.date === today);
  const overdue = mine.filter((t) => today && t.date < today && !isCleared(t) && t.status !== 'locked');
  const templateById = new Map(templates.map((t) => [t.id, t]));
  const pendingPhotos = usePendingPhotoCount();
  const notYetOpen = (t: Task) => t.opensAt !== null && t.opensAt.toMillis() > now.getTime();
  const todo = (t: Item) => (t.status === 'open' || t.status === 'late') && !notYetOpen(t);

  // Every lunchbox on the path, day by day.
  const boxes = days.flatMap((date) =>
    ([1, 2] as const).flatMap((box) => {
      const state = today ? lunchboxState(mine, date, box, today) : null;
      if (!state) return [];
      const [first, second] = dayHalves(mine, date);
      const before = [...mine.filter((t) => t.date < date), ...(box === 1 ? first : [...first, ...second])];
      return [{ date, box, state, left: before.filter((t) => !isCleared(t)).length, opened: user?.lunchboxes[date]?.find((o) => o.box === box) ?? null }];
    }),
  );
  const readyBox = boxes.find((b) => b.state === 'ready' && !b.opened);

  // Where the path opens: today's next task, else a lunchbox to open, else something overdue, else what's next.
  const ordered = days.flatMap((d) => dayHalves(mine, d).flat());
  const current =
    ordered.find((t) => t.date === today && todo(t)) ?? (readyBox ? null : (overdue.find(todo) ?? ordered.find((t) => t.date > today! && todo(t)) ?? null));
  const focusId = current?.id ?? (readyBox ? `box-${readyBox.date}-${readyBox.box}` : null);

  const xp = useCountUp(user?.xpTotal);
  const [celebration, setCelebration] = useState<Celebration>(null);
  const [note, setNote] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [reveal, setReveal] = useState<OpenedLunchbox | null>(null);

  async function openBox(date: string, box: 1 | 2) {
    setOpening(`${date}-${box}`);
    setNote(null);
    try {
      const { data } = await callOpenLunchbox({ date, box });
      tapHaptic();
      setReveal(data);
    } catch (err) {
      console.error('Lunchbox did not open', err);
      setNote('The lunchbox lid is stuck! Check your signal and tap it again.');
    } finally {
      setOpening(null);
    }
  }

  // Celebrate when a task flips to done or XP arrives (both are written by Cloud Functions).
  const openedCount = Object.values(user?.lunchboxes ?? {}).flat().length;
  const seen = useRef<{ statuses: Map<string, Task['status']>; xp?: number; boxes: number } | null>(null);
  useEffect(() => {
    if (!user || tasksLoading) return;
    const previous = seen.current;
    seen.current = { statuses: new Map(mine.map((t) => [t.id, t.status])), xp: user.xpTotal, boxes: openedCount };
    if (!previous) return; // First load: nothing to celebrate.
    if (openedCount > previous.boxes) return; // The lunchbox reveal does its own celebrating.

    const finished = mine.find((t) => isDone(t) && previous.statuses.has(t.id) && !['submitted', 'reviewed'].includes(previous.statuses.get(t.id)!));
    const dayDone = finished?.date === today && mine.filter((t) => t.date === today).every(isCleared);
    const xpGain = previous.xp !== undefined ? user.xpTotal - previous.xp : 0;
    if (!finished && xpGain <= 0) return;

    tapHaptic();
    // Only XP that has really arrived is shown: a report waiting for review earns nothing until it's checked.
    const waiting = finished?.status === 'submitted' && xpGain <= 0;
    setCelebration({
      gain: xpGain > 0 ? `+${xpGain} XP` : null,
      message: finished
        ? sent.get(finished.id)
          ? `${finished.title} saved! It sends the moment you have signal.`
          : waiting
            ? dayDone
              ? `${finished.title} sent for checking. That’s today done: your streak is safe.`
              : `${finished.title} sent for checking. Your XP lands once it’s checked.`
            : dayDone
              ? `${finished.title} in! That’s today done: your streak is safe.`
              : `${finished.title} done. Nice work!`
        : `+${xpGain} XP landed. Nice work!`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, mine, sent, tasksLoading, openedCount]);

  useEffect(() => {
    if (!celebration) return;
    const timer = setTimeout(() => setCelebration(null), 1700);
    return () => clearTimeout(timer);
  }, [celebration]);

  // Opening the app, or coming back from a form, scrolls to today's next stop.
  const focusRef = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  useEffect(() => {
    if (!visible) {
      focused.current = false;
      return;
    }
    if (focused.current || tasksLoading) return;
    // After the app's own scroll-to-top for the screen change, once the path has drawn.
    const frame = requestAnimationFrame(() => {
      if (!focusRef.current) return;
      focused.current = true;
      focusRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  });

  // The path follows a project's days, so with no project there's nothing to show yet.
  if (user && !projectId) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
        <Character id={user.avatar ?? 'brix'} mood="sleeping" costume={user.costume} />
        <p className="text-lg font-black">You’re not on a project yet, {user.name.split(' ')[0]}.</p>
        <p className="text-muted">
          {user.admin ? 'Tick your projects on People (in Admin), and your path starts the next day.' : 'Once your company admin adds you to a project, your path starts the next day.'}
        </p>
      </div>
    );
  }

  if (!user || !project || !today) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Character id={user?.avatar ?? 'brix'} mood="idle" costume={user?.costume} />
      </div>
    );
  }

  // The guide's message and mood, led by today and the next task due. Everything due today keeps the streak.
  const firstName = user.name.split(' ')[0];
  const report = todays.filter((t) => !isCleared(t) && t.dueAt).sort((a, b) => a.dueAt!.toMillis() - b.dueAt!.toMillis())[0];
  const streakNote = user.streak > 0 ? `to keep your ${user.streak}-day streak` : 'to start a streak';
  const minutesLeft = report?.dueAt ? Math.floor((report.dueAt.toMillis() - now.getTime()) / 60_000) : null;
  const dueLabel = (t: Task) => (t.dueAt ? timeLabel(t.dueAt.toMillis()) : null);
  function timeLabel(ms: number) {
    const minutes = localMinutesIn(project!.timezone, new Date(ms));
    return formatTimeOfDay(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
  }
  const left = todays.filter((t) => !isCleared(t)).length;
  const reviewsLeft = todays.filter((t) => t.kind === 'review' && !isCleared(t)).length;

  let mood: BrixMood = 'idle';
  let message: string;
  if (tasksLoading) {
    message = 'Getting your day ready…';
  } else if (readyBox) {
    mood = 'cheer';
    message = `A lunchbox is ready, ${firstName}! Tap it to see what’s inside.`;
  } else if (report && (report.status === 'late' || (minutesLeft !== null && minutesLeft <= 0))) {
    mood = 'worried';
    message = `Your ${report.title.toLowerCase()} is past its due time! Finish it today ${streakNote}.`;
  } else if (overdue.length > 0) {
    mood = 'worried';
    message = `${overdue.length} overdue ${overdue.length === 1 ? 'task' : 'tasks'}, ${firstName}. Finish ${overdue.length === 1 ? 'it' : 'them'} to unlock your lunchboxes (late earns less XP).`;
  } else if (todays.length === 0) {
    mood = mine.some((t) => !isCleared(t)) ? 'idle' : 'sleeping';
    message = mine.some((t) => !isCleared(t)) ? `Nothing due today, ${firstName}. Get ahead on what’s coming up.` : `No tasks today, ${firstName}. Enjoy the quiet!`;
  } else if (left === 0) {
    mood = 'cheer';
    const counted = user.streakDays[today] === 'kept' ? `that’s a ${user.streak}-day streak!` : 'your streak is safe.';
    message = `All done for today, ${firstName}: ${counted} Get ahead on what’s coming up, or see you tomorrow.`;
  } else if (report) {
    if (minutesLeft !== null && minutesLeft <= WORRY_MINUTES) mood = 'worried';
    message = `${left} ${left === 1 ? 'task' : 'tasks'} to go today, ${firstName}! Next: ${report.title.toLowerCase()} by ${dueLabel(report)}. Finish them all today ${streakNote}.`;
  } else if (reviewsLeft > 0) {
    message = `${left} ${left === 1 ? 'task' : 'tasks'} to go today, including ${reviewsLeft} ${reviewsLeft === 1 ? 'review' : 'reviews'}. Your stars set their XP.`;
  } else {
    message = `${left} ${left === 1 ? 'task' : 'tasks'} to go today, ${firstName}. Finish them all ${streakNote}.`;
  }
  if (celebration) {
    mood = 'cheer';
    message = celebration.message;
  } else if (note) {
    message = note;
  }

  function nodeState(t: Item): NodeState {
    if (isDone(t)) return 'done';
    if (t.status === 'locked' || notYetOpen(t)) return 'locked';
    if (t.status === 'excused') return 'excused';
    if (t.status === 'late' || t.date < today!) return 'late';
    return t.id === current?.id ? 'current' : 'open';
  }

  const zoneName = (zoneId: string | null) => zones.find((z) => z.id === zoneId)?.name ?? null;

  // Build the path: each stop gets the next indent; the focus stop gets the ref.
  const stops: ReactNode[] = [];
  const addTask = (t: Item) => {
    const template = templateById.get(t.templateId ?? '');
    const later = t.date > today;
    stops.push(
      <div key={t.id} ref={t.id === focusId ? focusRef : undefined} data-tour={t.id === focusId ? 'path' : undefined}>
        <TaskNode
          task={t}
          state={nodeState(t)}
          tone={later ? 'sky' : toneOf(template)}
          icon={iconFor(t, template)}
          dueLabel={later ? null : dueLabel(t)}
          upcoming={later}
          lockedNote={notYetOpen(t) ? 'Opens on its day' : null}
          offset={offsetAt(stops.length)}
          waitingOn={t.dependsOn.map((id) => mine.find((d) => d.id === id)?.title).find(Boolean) ?? null}
          pendingSync={sent.get(t.id) === true}
          zoneName={user.zoneIds.length > 1 ? zoneName(t.zoneId) : null}
          onOpen={() => (t.kind === 'review' ? onReview(t) : onOpenTask(t))}
          onView={t.kind !== 'review' && (sent.has(t.id) || t.submissionId) ? () => onViewSubmission(t.submissionId ?? t.id) : undefined}
        />
      </div>,
    );
  };
  const addBox = (b: (typeof boxes)[number]) => {
    const key = `box-${b.date}-${b.box}`;
    stops.push(
      <div key={key} ref={key === focusId ? focusRef : undefined} data-tour="lunchbox">
        <Lunchbox
          box={b.box}
          state={b.state}
          left={b.left}
          opened={b.opened}
          opening={opening === `${b.date}-${b.box}`}
          offset={offsetAt(stops.length)}
          onOpen={() => void openBox(b.date, b.box)}
        />
      </div>,
    );
  };
  for (const date of days) {
    const [first, second] = dayHalves(mine, date);
    first.forEach(addTask);
    const box1 = boxes.find((b) => b.date === date && b.box === 1);
    if (box1) addBox(box1);
    second.forEach(addTask);
    const box2 = boxes.find((b) => b.date === date && b.box === 2);
    if (box2) addBox(box2);
  }

  return (
    <div className="flex flex-col gap-3.5 px-5 pb-8">
      {/* Stays in view while the path scrolls. */}
      <div className="sticky top-[env(safe-area-inset-top)] z-10 -mx-5 flex flex-col gap-3 bg-cream px-5 pt-4 pb-3">
        <StatusChips streak={user.streak} xp={xp} tier={league?.tier ?? user.league} rank={league?.rank ?? null} onStreak={onStreak} onXp={onXp} onLeague={onLeague} />
        <div className="relative flex items-center gap-2.5">
          <Character id={user.avatar} mood={mood} costume={user.costume} size={76} />
          <p className="flex-1 rounded-card border-2 border-card-line bg-white px-3.5 py-2.5 text-[15px] leading-snug" aria-live="polite">
            {message}
          </p>
          {celebration?.gain && (
            <span className="absolute -top-1.5 left-12 animate-pop rounded-full bg-teal px-2.5 py-1 text-[15px] font-black text-white shadow-[0_3px_0_var(--color-teal-shadow)]">
              {celebration.gain}
            </span>
          )}
        </div>
      </div>

      {pendingPhotos > 0 && (
        <p className="self-center rounded-full bg-white px-3 py-1 text-sm font-bold text-muted" role="status">
          {pendingPhotos} {pendingPhotos === 1 ? 'photo' : 'photos'} waiting to upload
        </p>
      )}

      <div className="flex flex-col gap-4 pt-1">{stops}</div>

      {celebration && <Confetti />}
      {reveal && <LunchboxReveal reward={reveal} avatar={user.avatar} onClose={() => setReveal(null)} />}
    </div>
  );
}
