import { useState } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  addDays,
  localDateIn,
  monthEndOf,
  paths,
  projectSchema,
  ROLE_LABEL,
  ROLE_LADDER,
  taskTemplateSchema,
  taskSchema,
  userSchema,
  weekStartOf,
  zoneSchema,
  type Role,
} from '@site-streak/shared';
import { db, functions } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';
import { messageOf } from '../admin/api';
import { Button } from '../ui/Button';
import { ErrorNote, Select, TextField } from '../ui/Field';
import { TaskList } from './TaskList';

// A manager hands a form to someone below them for a day, e.g. a rebar hold point
// "as needed" or an extra inspection. The assignTask function checks it's allowed.

type AssignInput = { formId: string; assigneeId: string; projectId: string; zoneId: string | null; date: string; dueTime: string | null };
const callAssignTask = httpsCallable<AssignInput, { taskId: string }>(functions, 'assignTask');

const rank = (role: Role) => ROLE_LADDER.indexOf(role as (typeof ROLE_LADDER)[number]);
/** Roles that work zone by zone, as in the hourly job. */
const ZONE_ROLES: Role[] = ['foreman', 'siteManager'];

/** Someone's tasks from the start of this week, for the manager's week and month view. */
function useTheirTasks(orgId: string, assigneeId: string | null) {
  // The week can start in last month, so start from whichever is earlier.
  const monday = weekStartOf(localDateIn(Intl.DateTimeFormat().resolvedOptions().timeZone));
  const start = monday.slice(0, 8) + '01' < monday ? monday.slice(0, 8) + '01' : monday;
  const q = assigneeId ? query(collection(db, paths.tasks(orgId)), where('assigneeId', '==', assigneeId), where('date', '>=', start)) : null;
  return useQueryData(q, `${orgId}/${assigneeId}/from/${start}`, taskSchema);
}

export function AssignScreen({ orgId, uid, onBack, onDone }: { orgId: string; uid: string; onBack: () => void; onDone: (message: string) => void }) {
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

  // People below me on a project I'm on; site managers only for their own zones.
  const team = people.filter(
    (p) =>
      !!me &&
      rank(p.role) >= 0 &&
      rank(p.role) < rank(me.role) &&
      p.projectIds.some((id) => me.projectIds.includes(id)) &&
      (me.role !== 'siteManager' || p.zoneIds.some((z) => me.zoneIds.includes(z))),
  );
  const person = team.find((p) => p.id === personId) ?? team[0];
  const { data: theirTasks } = useTheirTasks(orgId, person?.id ?? null);

  if (!me) return null;

  // Forms for their role, the "as needed" ones first.
  const theirForms = person
    ? forms.filter((f) => f.active && f.role === person.role).sort((a, b) => Number(b.frequency === 'onDemand') - Number(a.frequency === 'onDemand'))
    : [];
  const form = theirForms.find((f) => f.id === formId) ?? theirForms[0];

  const places = person
    ? ZONE_ROLES.includes(person.role)
      ? zones
          .filter((z) => person.zoneIds.includes(z.id) && me.projectIds.includes(z.projectId) && (me.role !== 'siteManager' || me.zoneIds.includes(z.id)))
          .map((z) => ({ value: `zone:${z.id}`, label: `${z.name} · ${projects.find((p) => p.id === z.projectId)?.name ?? ''}`, projectId: z.projectId, zoneId: z.id as string | null }))
      : projects
          .filter((p) => person.projectIds.includes(p.id) && me.projectIds.includes(p.id))
          .map((p) => ({ value: `project:${p.id}`, label: p.name, projectId: p.id, zoneId: null as string | null }))
    : [];
  const chosenPlace = places.find((p) => p.value === place) ?? places[0];
  const project = projects.find((p) => p.id === chosenPlace?.projectId);
  const today = project ? localDateIn(project.timezone) : '';
  const day = date || today;

  async function assign() {
    if (!person || !form || !chosenPlace) return;
    setSending(true);
    setError(null);
    try {
      await callAssignTask({ formId: form.id, assigneeId: person.id, projectId: chosenPlace.projectId, zoneId: chosenPlace.zoneId, date: day, dueTime: time || null });
      onDone(`${form.name} assigned to ${person.name.split(' ')[0]}.`);
    } catch (err) {
      setError(messageOf(err));
      setSending(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-[430px] flex-col gap-4 px-5 pt-[max(16px,env(safe-area-inset-top))] pb-8">
      <button type="button" onClick={onBack} className="min-h-11 self-start font-bold text-muted underline">
        ← Back
      </button>
      <h1 className="text-3xl font-black">Assign a task</h1>
      {team.length === 0 ? (
        <p className="text-muted">There’s nobody below you on your projects yet.</p>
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
            <p className="text-sm text-muted">Your admin hasn’t made any forms for this role yet.</p>
          ) : (
            <Select label="Form" value={form?.id ?? ''} options={theirForms.map((f) => ({ value: f.id, label: f.name }))} onChange={setFormId} />
          )}
          {places.length > 0 && <Select label="Where" value={chosenPlace?.value ?? ''} options={places} onChange={setPlace} />}
          <div className="grid grid-cols-2 gap-2">
            <TextField label="Day" type="date" min={today} value={day} onChange={(e) => setDate(e.target.value)} />
            <TextField label="Due by (optional)" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
          {form && <p className="text-sm text-muted">Worth {form.xp} XP. {form.reviewRule === 'none' ? 'Nobody checks this form; the XP is paid when it’s sent.' : 'You’ll review it when it comes in.'}</p>}
        </section>
      )}
      <ErrorNote>{error}</ErrorNote>
      <Button variant="ink" className="w-full" disabled={!person || !form || !chosenPlace || !day || sending} onClick={() => void assign()}>
        {sending ? 'Assigning…' : 'Assign'}
      </Button>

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
