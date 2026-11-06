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
  ROLE_LABEL,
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
import { TaskList } from './TaskList';
import { downloadAssignTemplate, readAssignExcel, type AssignLists } from './assignExcel';

// A manager hands a form to someone in the roles below them (ASSIGNS_TO) for a day, e.g. a
// rebar hold point "as needed" or an extra inspection; admins to anyone. The assignTask
// function checks it's allowed.

type AssignInput = { formId: string; assigneeId: string; projectId: string; zoneId: string | null; date: string; dueTime: string | null };
const callAssignTask = httpsCallable<AssignInput, { taskId: string }>(functions, 'assignTask');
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

/**
 * Without onBack and onDone (a tab) it stays open and shows what was assigned. `lessons` is the
 * construction manager's own lessons, shown above their repeating jobs.
 */
/** `asAdmin`: opened from the admin app, so someone with a work role and the admin tick assigns as the admin. */
export function AssignScreen({ orgId, uid, onBack, onDone, lessons, asAdmin = false }: { orgId: string; uid: string; onBack?: () => void; onDone?: (message: string) => void; lessons?: ReactNode; asAdmin?: boolean }) {
  const { data: me } = useDocData(`${paths.users(orgId)}/${uid}`, userSchema);
  const { data: people } = useQueryData(collection(db, paths.users(orgId)), `${orgId}/users`, userSchema);
  const { data: forms } = useQueryData(collection(db, paths.taskTemplates(orgId)), `${orgId}/templates`, taskTemplateSchema);
  const { data: zones } = useQueryData(collection(db, paths.zones(orgId)), `${orgId}/zones`, zoneSchema);
  const { data: projects } = useQueryData(collection(db, paths.projects(orgId)), `${orgId}/projects`, projectSchema);

  const [personId, setPersonId] = useState('');
  const [formId, setFormId] = useState('');
  const [place, setPlace] = useState('');
  const [date, setDate] = useState('');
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
  const person = team.find((p) => p.id === personId) ?? team[0];
  const { data: theirTasks } = useTheirTasks(orgId, person?.id ?? null);

  if (!me) return null;

  // Forms for their role, the "as needed" ones first, then every lesson (any lesson can go to anyone).
  const theirForms = person
    ? [
        ...forms
          .filter((f) => f.active && !f.deleted && !f.lesson && f.role === person.role)
          .sort((a, b) => Number(b.frequency === 'onDemand') - Number(a.frequency === 'onDemand')),
        ...forms.filter((f) => f.active && !f.deleted && f.lesson).sort((a, b) => a.name.localeCompare(b.name)),
      ]
    : [];
  const form = theirForms.find((f) => f.id === formId) ?? theirForms[0];

  // Where someone can be given a job: on each of their projects that I'm also on, the whole
  // project and every zone in it (their own zones first). Site managers give out jobs in their
  // own zones only.
  const placesOf = (who: UserDoc) =>
    projects
      .filter((p) => who.projectIds.includes(p.id) && (isAdmin || me.projectIds.includes(p.id)))
      .flatMap((p) => {
        const projectZones = zones
          .filter((z) => z.projectId === p.id && (myRole !== 'siteManager' || me.zoneIds.includes(z.id)))
          .sort((a, b) => Number(who.zoneIds.includes(b.id)) - Number(who.zoneIds.includes(a.id)) || a.name.localeCompare(b.name))
          .map((z) => ({ value: `zone:${z.id}`, label: placeLabel(p.name, z.name), projectId: p.id, zoneId: z.id as string | null }));
        const whole = { value: `project:${p.id}`, label: placeLabel(p.name, null), projectId: p.id, zoneId: null as string | null };
        if (myRole === 'siteManager' && ZONE_ROLES.includes(who.role)) return projectZones;
        // Zone roles mostly work in a zone, so their zones come first; managers' whole project first.
        return ZONE_ROLES.includes(who.role) ? [...projectZones, whole] : [whole, ...projectZones];
      });
  const places = person ? placesOf(person) : [];
  const bulkLists: AssignLists = {
    people: team.map((p) => ({ id: p.id, name: p.name, email: p.email })),
    forms: forms.filter((f) => f.active && !f.deleted && (f.lesson || team.some((p) => p.role === f.role))).map((f) => ({ id: f.id, name: f.name })),
    places: [...new Map(team.flatMap(placesOf).map((p) => [p.value, p])).values()],
  };
  const chosenPlace = places.find((p) => p.value === place) ?? places[0];
  const project = projects.find((p) => p.id === chosenPlace?.projectId);
  const today = project ? localDateIn(project.timezone) : '';
  const day = date || today;

  async function assign() {
    if (!person || !form || !chosenPlace) return;
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      await callAssignTask({ formId: form.id, assigneeId: person.id, projectId: chosenPlace.projectId, zoneId: chosenPlace.zoneId, date: day, dueTime: time || null });
      const message = `${form.name} assigned to ${person.name.split(' ')[0]}.`;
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

  return (
    <div className="mx-auto flex min-h-dvh max-w-[430px] flex-col gap-4 px-5 pt-[max(16px,env(safe-area-inset-top))] pb-8">
      {onBack && (
        <button type="button" onClick={onBack} className="min-h-11 self-start font-bold text-muted underline">
          ← Back
        </button>
      )}
      <h1 className="text-3xl font-black">Assign a task</h1>
      {team.length === 0 ? (
        <p className="text-muted">{isAdmin ? 'Invite your team first, from People.' : 'There’s nobody in the roles below you on your projects yet.'}</p>
      ) : (
        <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
          <Select
            label="Who"
            value={person?.id ?? ''}
            options={team.map((p) => ({ value: p.id, label: `${p.name} · ${ROLE_LABEL[p.role]}` }))}
            onChange={(v) => {
              setPersonId(v);
              setFormId('');
              setPlace('');
            }}
          />
          {theirForms.length === 0 ? (
            <p className="text-sm text-muted">Your admin hasn’t made any forms or lessons for this role yet.</p>
          ) : (
            <Select label="Form or lesson" value={form?.id ?? ''} options={theirForms.map((f) => ({ value: f.id, label: f.lesson ? `Lesson: ${f.name}` : f.name }))} onChange={setFormId} />
          )}
          {places.length > 0 && <Select label="Where" value={chosenPlace?.value ?? ''} options={places} onChange={setPlace} />}
          <div className="grid grid-cols-2 gap-2">
            <TextField label="Day" type="date" min={today} value={day} onChange={(e) => setDate(e.target.value)} />
            <TextField label="Due by (optional)" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
          {form && (
            <p className="text-sm text-muted">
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
      <Button variant="ink" className="w-full" disabled={!person || !form || !chosenPlace || !day || sending} onClick={() => void assign()}>
        {sending ? 'Assigning…' : 'Assign'}
      </Button>

      {team.length > 0 && <BulkAssign lists={bulkLists} today={today || localDateIn(Intl.DateTimeFormat().resolvedOptions().timeZone)} />}
      {lessons}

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
  );
}
