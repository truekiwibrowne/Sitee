import { useRef, useState, type ReactNode } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  addDays,
  ASSIGNS_TO,
  localDateIn,
  monthEndOf,
  paths,
  placeLabel,
  projectSchema,
  formatTimeOfDay,
  ROLE_LABEL,
  ROLE_LADDER,
  taskTemplateSchema,
  taskSchema,
  userSchema,
  weekStartOf,
  ZONE_ROLES,
  zoneSchema,
  type AssignRow,
  type UserDoc,
} from '@site-streak/shared';
import { db, functions } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';
import { messageOf } from '../admin/api';
import { Button } from '../ui/Button';
import { ErrorNote, Select, TextField } from '../ui/Field';
import { RepeatingJobs } from './RepeatingJobs';
import { dayLabel, TaskList } from './TaskList';
import { downloadAssignTemplate, readAssignExcel, type AssignLists } from './assignExcel';
import { AiPromptHelp } from '../ui/AiPromptHelp';
import { DateField } from '../ui/DateField';

// The one place work is handed out (docs/PLAN.md "Assigning"): who (someone in the roles below
// you, ASSIGNS_TO; admins: anyone, or everyone in a role), what (any form or lesson), where and
// how often, once or repeating until a day or until stopped. Forms only say what the work is.
// The assignBulk function checks it's allowed and puts the tasks on paths straight away.
const callAssignBulk = httpsCallable<{ rows: (AssignRow & { line: number })[] }, { problems: string[]; tasks: number; schedules: number }>(functions, 'assignBulk');

/** Download the Excel template, upload it filled in, check the summary, assign it all. */
function BulkAssign({ lists, today }: { lists: AssignLists; today: string }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<(AssignRow & { line: number })[] | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  async function read(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setDone(null);
    const result = await readAssignExcel(file, lists);
    if (fileInput.current) fileInput.current.value = '';
    setBusy(false);
    setProblems(result.problems);
    setRows(result.problems.length ? null : result.rows);
  }

  async function assignAll() {
    if (!rows) return;
    setBusy(true);
    try {
      const { data } = await callAssignBulk({ rows });
      if (data.problems.length) setProblems(data.problems);
      else {
        setDone(
          `Assigned: ${data.schedules} repeating ${data.schedules === 1 ? 'job' : 'jobs'} and ${rows.length - data.schedules} one-off. ${data.tasks} ${data.tasks === 1 ? 'task is' : 'tasks are'} on people’s paths up to the end of the month; the rest appear month by month.`,
        );
      }
      setRows(null);
    } catch (err) {
      setProblems([messageOf(err)]);
    } finally {
      setBusy(false);
    }
  }

  const once = rows?.filter((r) => r.repeat === 'once').length ?? 0;
  return (
    <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
      <h2 className="text-lg font-black">Lots of tasks? Use Excel</h2>
      <p className="text-sm text-muted">One row per job: who, which form, where, and when, once or repeating, for a week, a month or the whole project.</p>
      <Button variant="ghost" caps={false} disabled={busy} onClick={() => void downloadAssignTemplate(lists, today)}>
        Download the Excel template
      </Button>
      <AiPromptHelp kind="assign" />
      <Button variant="ghost" caps={false} disabled={busy} onClick={() => fileInput.current?.click()}>
        {busy && !rows ? 'Reading…' : 'Upload the filled-in file'}
      </Button>
      <input
        ref={fileInput}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        onChange={(e) => void read(e.target.files?.[0])}
      />
      {rows && (
        <div className="flex flex-col gap-2 rounded-btn bg-cream p-3">
          <p className="font-bold">
            Ready: {rows.length} {rows.length === 1 ? 'job' : 'jobs'}, {once} one-off and {rows.length - once} repeating, for{' '}
            {new Set(rows.map((r) => r.assigneeId)).size} {new Set(rows.map((r) => r.assigneeId)).size === 1 ? 'person' : 'people'}.
          </p>
          <div className="flex gap-2">
            <Button variant="ink" className="flex-1" disabled={busy} onClick={() => void assignAll()}>
              {busy ? 'Assigning…' : 'Assign all'}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setRows(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {done && (
        <p role="status" className="font-bold text-teal-shadow">
          {done}
        </p>
      )}
      {problems.length > 0 && (
        <ErrorNote>
          <span className="block font-black">Nothing was assigned. Fix these in the file, then upload it again:</span>
          <span className="mt-1 flex flex-col gap-1">
            {problems.map((p) => (
              <span key={p}>• {p}</span>
            ))}
          </span>
        </ErrorNote>
      )}
    </section>
  );
}


/** Someone's tasks from the start of this week, for the manager's week and month view. */
function useTheirTasks(orgId: string, assigneeId: string | null) {
  // The week can start in last month, so start from whichever is earlier.
  const monday = weekStartOf(localDateIn(Intl.DateTimeFormat().resolvedOptions().timeZone));
  const start = monday.slice(0, 8) + '01' < monday ? monday.slice(0, 8) + '01' : monday;
  const q = assigneeId ? query(collection(db, paths.tasks(orgId)), where('assigneeId', '==', assigneeId), where('date', '>=', start)) : null;
  return useQueryData(q, `${orgId}/${assigneeId}/from/${start}`, taskSchema);
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0] as const; // Mon first.
type HowOften = 'once' | 'daily' | 'workday' | 'weekly' | 'monthly' | 'monthlyWeekday' | 'yearly';
const HOW_OFTEN: { value: HowOften; label: string }[] = [
  { value: 'once', label: 'Once' },
  { value: 'daily', label: 'Every day' },
  { value: 'workday', label: 'Every work day (Mon–Sat)' },
  { value: 'weekly', label: 'Weekly, on chosen days' },
  { value: 'monthly', label: 'Monthly, on a date (e.g. the 5th)' },
  { value: 'monthlyWeekday', label: 'Monthly, on a weekday (e.g. 2nd Tuesday)' },
  { value: 'yearly', label: 'Yearly, on a date' },
];
const WEEK_CHOICES = [
  { value: '1', label: '1st' },
  { value: '2', label: '2nd' },
  { value: '3', label: '3rd' },
  { value: '4', label: '4th' },
  { value: '5', label: 'Last' },
];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Without onBack and onDone (a tab) it stays open and shows what was assigned. `lessons` is the
 * construction manager's own lessons, shown above the jobs.
 */
/** `asAdmin`: opened from the admin app, so someone with a work role and the admin tick assigns as the admin. */
export function AssignScreen({ orgId, uid, onBack, onDone, lessons, asAdmin = false }: { orgId: string; uid: string; onBack?: () => void; onDone?: (message: string) => void; lessons?: ReactNode; asAdmin?: boolean }) {
  const { data: me } = useDocData(`${paths.users(orgId)}/${uid}`, userSchema);
  const { data: people } = useQueryData(collection(db, paths.users(orgId)), `${orgId}/users`, userSchema);
  const { data: forms } = useQueryData(collection(db, paths.taskTemplates(orgId)), `${orgId}/templates`, taskTemplateSchema);
  const { data: zones } = useQueryData(collection(db, paths.zones(orgId)), `${orgId}/zones`, zoneSchema);
  const { data: projects } = useQueryData(collection(db, paths.projects(orgId)), `${orgId}/projects`, projectSchema);

  // The job being written: who (a person, or "role:…"), what, where, how often, when.
  const [who, setWho] = useState('');
  const [formId, setFormId] = useState('');
  const [place, setPlace] = useState('');
  const [howOften, setHowOften] = useState<HowOften>('once');
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [monthDays, setMonthDays] = useState('');
  const [weekOfMonth, setWeekOfMonth] = useState('2');
  const [weekday, setWeekday] = useState('2');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [time, setTime] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [range, setRange] = useState<'week' | 'month'>('week');
  const [notice, setNotice] = useState<string | null>(null);
  const myRole = asAdmin ? 'admin' : (me?.role ?? 'foreman');
  const isAdmin = myRole === 'admin';

  // People in the roles I assign to, on a project I'm on (admins: everyone); site managers only for their own zones.
  const team = people.filter(
    (p) =>
      !!me &&
      ASSIGNS_TO[myRole].includes(p.role) &&
      (isAdmin || p.projectIds.some((id) => me.projectIds.includes(id))) &&
      (myRole !== 'siteManager' || p.zoneIds.some((z) => me.zoneIds.includes(z))),
  );
  // Admins can also give a job to everyone in a role, including people who join later.
  const roleChoices = isAdmin ? ROLE_LADDER.map((r) => ({ value: `role:${r}`, label: `Everyone who’s a ${ROLE_LABEL[r].toLowerCase()}` })) : [];
  const whoValue = who || (roleChoices.length ? '' : (team[0]?.id ?? ''));
  const role = whoValue.startsWith('role:') ? (whoValue.slice(5) as (typeof ROLE_LADDER)[number]) : null;
  const person = role ? undefined : team.find((p) => p.id === whoValue);
  const { data: theirTasks } = useTheirTasks(orgId, person?.id ?? null);

  if (!me) return null;

  // Any form can go to anyone (forms say what the work is, not who does it); then the lessons.
  const usable = forms.filter((f) => f.active && !f.deleted);
  const formChoices = [...usable.filter((f) => !f.lesson).sort((a, b) => a.name.localeCompare(b.name)), ...usable.filter((f) => f.lesson).sort((a, b) => a.name.localeCompare(b.name))];
  const form = formChoices.find((f) => f.id === formId) ?? formChoices[0];

  // Where someone can be given a job: on each of their projects that I'm also on, the whole
  // project and every zone in it (their own zones first). Site managers give out jobs in their
  // own zones only.
  const placesOf = (them: UserDoc) =>
    projects
      .filter((p) => them.projectIds.includes(p.id) && (isAdmin || me.projectIds.includes(p.id)))
      .flatMap((p) => {
        const projectZones = zones
          .filter((z) => z.projectId === p.id && (myRole !== 'siteManager' || me.zoneIds.includes(z.id)))
          .sort((a, b) => Number(them.zoneIds.includes(b.id)) - Number(them.zoneIds.includes(a.id)) || a.name.localeCompare(b.name))
          .map((z) => ({ value: `zone:${z.id}`, label: placeLabel(p.name, z.name), projectId: p.id as string | null, zoneId: z.id as string | null }));
        const whole = { value: `project:${p.id}`, label: placeLabel(p.name, null), projectId: p.id as string | null, zoneId: null as string | null };
        if (myRole === 'siteManager' && ZONE_ROLES.includes(them.role)) return projectZones;
        // Zone roles mostly work in a zone, so their zones come first; managers' whole project first.
        return ZONE_ROLES.includes(them.role) ? [...projectZones, whole] : [whole, ...projectZones];
      });
  // A role's job goes on every project, or one project (each person works in their own zones).
  const places = role
    ? [{ value: 'all', label: 'Every project', projectId: null, zoneId: null }, ...projects.map((p) => ({ value: `project:${p.id}`, label: p.name, projectId: p.id as string | null, zoneId: null }))]
    : person
      ? placesOf(person)
      : [];
  const bulkLists: AssignLists = {
    people: team.map((p) => ({ id: p.id, name: p.name, email: p.email })),
    forms: usable.map((f) => ({ id: f.id, name: f.name })),
    places: [...new Map(team.flatMap(placesOf).map((p) => [p.value, { ...p, projectId: p.projectId! }])).values()],
  };
  const chosenPlace = places.find((p) => p.value === place) ?? places[0];
  const project = projects.find((p) => p.id === chosenPlace?.projectId) ?? projects[0];
  const today = project ? localDateIn(project.timezone) : '';
  const start = from || today;
  const repeating = howOften !== 'once';
  const days = monthDays
    .split(/[,\s]+/)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);
  const ready =
    !!form &&
    !!chosenPlace &&
    (!!role || !!person) &&
    !!start &&
    (howOften !== 'weekly' || weekdays.length > 0) &&
    (howOften !== 'monthly' || days.length > 0) &&
    (!until || until >= start);

  /** e.g. "every work day at 6 pm", for the summary line under the form. */
  function summary() {
    const at = time ? ` by ${formatTimeOfDay(time)}` : '';
    const sorted = [...weekdays].sort((a, b) => WEEKDAYS.indexOf(a as never) - WEEKDAYS.indexOf(b as never));
    const when = {
      once: `on ${dayLabel(start)}`,
      daily: 'every day',
      workday: 'every work day',
      weekly: `every ${sorted.map((d) => DAY_NAMES[d]).join(', ') || '…'}`,
      monthly: `on the ${days.join(', ') || '…'} of each month`,
      monthlyWeekday: `on the ${WEEK_CHOICES.find((w) => w.value === weekOfMonth)?.label.toLowerCase()} ${DAY_NAMES[Number(weekday)]} of each month`,
      yearly: `every year on ${dayLabel(start, { day: 'numeric', month: 'long' })}`,
    }[howOften];
    const span = repeating ? (until ? `, from ${dayLabel(start)} until ${dayLabel(until)}` : start > today ? `, from ${dayLabel(start)}, until you stop it` : ', until you stop it') : '';
    return `${when}${at}${span}`;
  }

  async function assign() {
    if (!ready || !form || !chosenPlace) return;
    setSending(true);
    setError(null);
    setNotice(null);
    const row: AssignRow & { line: number } = {
      line: 1,
      assigneeId: person?.id ?? null,
      role,
      formId: form.id,
      projectId: chosenPlace.projectId,
      zoneId: chosenPlace.zoneId,
      from: start,
      to: repeating && until ? until : null,
      repeat: howOften,
      weekdays: howOften === 'weekly' ? weekdays : howOften === 'monthlyWeekday' ? [Number(weekday)] : [],
      monthDays: howOften === 'monthly' ? [...new Set(days)].sort((a, b) => a - b) : [],
      weekOfMonth: howOften === 'monthlyWeekday' ? Number(weekOfMonth) : null,
      yearDates: howOften === 'yearly' ? [start.slice(5)] : [],
      dueTime: time || null,
    };
    try {
      const { data } = await callAssignBulk({ rows: [row] });
      if (data.problems.length) {
        setError(data.problems.map((p) => p.replace(/^Row \d+: /, '')).join(' '));
        setSending(false);
        return;
      }
      const whom = role ? `everyone who’s a ${ROLE_LABEL[role].toLowerCase()}` : person!.name.split(' ')[0];
      const message = `${form.name} for ${whom}, ${summary()}. ${data.tasks} ${data.tasks === 1 ? 'task is' : 'tasks are'} on paths now${repeating ? '; the rest come month by month' : ''}.`;
      if (onDone) onDone(message);
      else {
        setNotice(message);
        setSending(false);
      }
    } catch (err) {
      setError(messageOf(err));
      setSending(false);
    }
  }

  const chip = (on: boolean) => `min-h-11 min-w-11 rounded-btn border-2 px-2 text-sm font-black ${on ? 'border-ink bg-ink text-white' : 'border-card-line bg-white text-muted'}`;

  return (
    // A company admin on a computer gets two columns: the form on the left, the jobs on the right.
    // Everyone else (and any phone) keeps the one phone-width column; the two inner columns just
    // stack, with the same gap as before.
    <div className={`mx-auto flex min-h-dvh max-w-[430px] flex-col gap-4 px-5 pt-[16px] pb-8 ${asAdmin ? 'w-full md:max-w-2xl lg:grid lg:max-w-none lg:grid-cols-2 lg:content-start lg:items-start lg:gap-6' : ''}`}>
      <div className="flex flex-col gap-4">
      {onBack && (
        <button type="button" onClick={onBack} className="min-h-11 self-start font-bold text-muted underline">
          ← Back
        </button>
      )}
      <h1 className="text-3xl font-black">Assign</h1>
      {team.length === 0 && roleChoices.length === 0 ? (
        <p className="text-muted">{isAdmin ? 'Invite your team first, from People.' : 'There’s nobody in the roles below you on your projects yet.'}</p>
      ) : (
        <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
          <Select
            label="Who"
            value={whoValue}
            options={[
              ...(roleChoices.length ? [{ value: '', label: 'Pick a person or a role…' }] : []),
              ...roleChoices,
              ...team.map((p) => ({ value: p.id, label: `${p.name} · ${ROLE_LABEL[p.role]}` })),
            ]}
            onChange={(v) => {
              setWho(v);
              setPlace('');
            }}
          />
          {formChoices.length === 0 ? (
            <p className="text-sm text-muted">There are no forms or lessons yet: an admin makes them in Tasks.</p>
          ) : (
            <Select label="What" value={form?.id ?? ''} options={formChoices.map((f) => ({ value: f.id, label: f.lesson ? `Lesson: ${f.name}` : f.name }))} onChange={setFormId} />
          )}
          {places.length > 0 && <Select label="Where" value={chosenPlace?.value ?? ''} options={places} onChange={setPlace} />}
          {role && <p className="-mt-1 text-sm text-muted">Each of them does it where they work: foremen and site managers once in each of their zones.</p>}
          <Select label="How often" value={howOften} options={HOW_OFTEN} onChange={setHowOften} />
          {howOften === 'weekly' && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Which days">
              {WEEKDAYS.map((d) => (
                <button key={d} type="button" aria-pressed={weekdays.includes(d)} className={chip(weekdays.includes(d))} onClick={() => setWeekdays((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d]))}>
                  {DAY_NAMES[d]!.slice(0, 3)}
                </button>
              ))}
            </div>
          )}
          {howOften === 'monthly' && <TextField label="Day of the month (e.g. 5, or 1, 15; 31 = the last day)" inputMode="numeric" value={monthDays} onChange={(e) => setMonthDays(e.target.value)} />}
          {howOften === 'monthlyWeekday' && (
            <div className="grid grid-cols-2 gap-2">
              <Select label="Which week" value={weekOfMonth} options={WEEK_CHOICES} onChange={setWeekOfMonth} />
              <Select label="Which day" value={weekday} options={WEEKDAYS.map((d) => ({ value: String(d), label: DAY_NAMES[d]! }))} onChange={setWeekday} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <DateField label={howOften === 'once' ? 'Day' : howOften === 'yearly' ? 'First time (and the date each year)' : 'Starts'} className="col-span-2" min={today} value={start} onChange={setFrom} />
            <TextField label="Due by (optional)" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
          {repeating && <DateField label="Until (leave blank to keep going until you stop it)" optional min={start} value={until} onChange={setUntil} />}
          {form && (role || person) && (
            <p className="text-sm text-muted">
              {form.name} {summary()}.{' '}
              {form.lesson
                ? `A lesson: a video and ${form.lesson.questions.length} ${form.lesson.questions.length === 1 ? 'question' : 'questions'}, marked automatically. Worth up to ${form.xp} XP.`
                : `Worth ${form.xp} XP. ${form.reviewRule === 'none' ? 'Nobody checks this form; the XP is paid when it’s sent.' : isAdmin ? 'The role above them reviews it.' : 'You’ll review it when it comes in.'}`}
            </p>
          )}
        </section>
      )}
      {notice && (
        <p role="status" className="rounded-card bg-white px-4 py-3 font-bold text-teal-shadow">
          {notice}
        </p>
      )}
      <ErrorNote>{error}</ErrorNote>
      <Button variant="ink" className="w-full" disabled={!ready || sending} onClick={() => void assign()}>
        {sending ? 'Assigning…' : 'Assign'}
      </Button>

      {team.length > 0 && <BulkAssign lists={bulkLists} today={today || localDateIn(Intl.DateTimeFormat().resolvedOptions().timeZone)} />}
      {lessons}
      </div>

      {/* Lines up with the form card, under the heading, when it's the right-hand column. */}
      <div className={`flex flex-col gap-4 empty:hidden ${asAdmin ? 'lg:pt-[52px]' : ''}`}>
      <RepeatingJobs
        orgId={orgId}
        uid={uid}
        isAdmin={isAdmin}
        today={today || localDateIn(Intl.DateTimeFormat().resolvedOptions().timeZone)}
        people={people}
        forms={forms}
        projects={projects}
        zones={zones}
      />

      {person && project && today && (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-black">{person.name.split(' ')[0]}’s {range}</h2>
            <div role="tablist" className="flex gap-1 rounded-btn border-2 border-card-line bg-white p-1">
              {(['week', 'month'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  role="tab"
                  aria-selected={range === r}
                  onClick={() => setRange(r)}
                  className={`min-h-10 rounded-[10px] px-3 text-sm font-black capitalize ${range === r ? 'bg-ink text-white' : 'text-muted'}`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
          <TaskList
            tasks={theirTasks.filter((t) =>
              t.kind !== 'review' && (range === 'week' ? t.date <= addDays(weekStartOf(today), 6) : t.date <= monthEndOf(today)),
            )}
            groupBy={range === 'week' ? 'day' : 'week'}
            today={today}
            timezone={project.timezone}
            zoneName={(zoneId) => zones.find((z) => z.id === zoneId)?.name ?? null}
            empty={`Nothing on for ${person.name.split(' ')[0]} this ${range} yet.`}
          />
        </section>
      )}
      </div>
    </div>
  );
}
