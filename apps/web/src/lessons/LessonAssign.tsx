import { useState } from 'react';
import { collection } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { localDateIn, paths, projectSchema, ROLE_LABEL, ROLE_PLURAL, ROLES, userSchema, type AssignRow, type Role } from '@site-streak/shared';
import { db, functions } from '../lib/firebase';
import { useQueryData } from '../data/useFirestore';
import { messageOf } from '../admin/api';
import { Button } from '../ui/Button';
import { Check, ErrorNote, Select, TextField } from '../ui/Field';
import { formatDay } from '../lib/dates';
import { DateField } from '../ui/DateField';

// Admin: give one lesson to many people at once, of any roles, for a day. Uses the same
// assignBulk function as the Excel sheet, so permissions are checked there.

const callAssignBulk = httpsCallable<{ rows: (AssignRow & { line: number })[] }, { problems: string[]; tasks: number; schedules: number }>(functions, 'assignBulk');

export function LessonAssign({ orgId, lesson, onDone }: { orgId: string; lesson: { id: string; name: string }; onDone: () => void }) {
  const { data: people } = useQueryData(collection(db, paths.users(orgId)), `${orgId}/users`, userSchema);
  const { data: projects } = useQueryData(collection(db, paths.projects(orgId)), `${orgId}/projects`, projectSchema);
  const [projectId, setProjectId] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);

  const today = localDateIn(projects[0]?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const day = date || today;
  // Everyone who does work, on the chosen project (or any).
  const pool = people
    .filter((p) => p.role !== 'admin' && p.projectIds.length > 0 && (!projectId || p.projectIds.includes(projectId)))
    .sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name));
  const roles = ROLES.filter((r) => pool.some((p) => p.role === r));
  const ofRole = (r: Role) => pool.filter((p) => p.role === r).map((p) => p.id);
  const picked = pool.filter((p) => chosen.includes(p.id));

  function toggleRole(r: Role, on: boolean) {
    const ids = ofRole(r);
    setChosen((c) => (on ? [...new Set([...c, ...ids])] : c.filter((id) => !ids.includes(id))));
  }

  async function assign() {
    setBusy(true);
    setProblems([]);
    setDone(null);
    try {
      const rows = picked.map((p, i) => ({
        line: i + 1,
        assigneeId: p.id,
        formId: lesson.id,
        projectId: projectId || p.projectIds[0]!,
        zoneId: null,
        from: day,
        to: null,
        repeat: 'once' as const,
        weekdays: [],
        monthDays: [],
        dueTime: time || null,
      }));
      const { data } = await callAssignBulk({ rows });
      if (data.problems.length) setProblems(data.problems.map((p) => p.replace(/^Row (\d+)/, (_, n: string) => picked[Number(n) - 1]?.name ?? `Person ${n}`)));
      else {
        const when = formatDay(day, { weekday: 'short', day: 'numeric', month: 'short' });
        setDone(`“${lesson.name}” is on ${data.tasks} ${data.tasks === 1 ? 'person’s' : 'people’s'} path for ${when}.`);
        setChosen([]);
      }
    } catch (err) {
      setProblems([messageOf(err)]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-card border-2 border-yellow bg-white p-4">
      <h3 className="text-lg font-black">Assign “{lesson.name}”</h3>
      <Select
        label="Project"
        value={projectId}
        options={[{ value: '', label: 'All projects' }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
        onChange={(v) => {
          setProjectId(v);
          setChosen([]);
        }}
      />
      <div className="flex flex-wrap gap-1.5" aria-label="Whole roles">
        {roles.map((r) => {
          const all = ofRole(r).every((id) => chosen.includes(id));
          return (
            <button
              key={r}
              type="button"
              aria-pressed={all}
              onClick={() => toggleRole(r, !all)}
              className={`min-h-11 rounded-btn border-2 px-3 text-sm font-black ${all ? 'border-ink bg-ink text-white' : 'border-card-line bg-white'}`}
            >
              All {ROLE_PLURAL[r].toLowerCase()} ({ofRole(r).length})
            </button>
          );
        })}
      </div>
      <div className="flex max-h-72 flex-col overflow-y-auto rounded-btn border-2 border-card-line bg-cream px-2">
        {pool.map((p) => (
          <Check key={p.id} checked={chosen.includes(p.id)} onChange={(on) => setChosen((c) => (on ? [...c, p.id] : c.filter((id) => id !== p.id)))}>
            <span className="font-normal">
              {p.name} <span className="text-sm text-muted">· {ROLE_LABEL[p.role]}</span>
            </span>
          </Check>
        ))}
        {pool.length === 0 && <p className="py-3 text-sm text-muted">Nobody on this project yet.</p>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <DateField label="Day" className="col-span-2" min={today} value={day} onChange={setDate} />
        <TextField label="Due by (optional)" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      <div className="flex gap-2">
        <Button variant="ink" className="flex-1" disabled={busy || picked.length === 0} onClick={() => void assign()}>
          {busy ? 'Assigning…' : picked.length ? `Assign to ${picked.length} ${picked.length === 1 ? 'person' : 'people'}` : 'Pick people'}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onDone}>
          Close
        </Button>
      </div>
      {done && (
        <p role="status" className="font-bold text-teal-shadow">
          {done}
        </p>
      )}
      {problems.length > 0 && (
        <ErrorNote>
          <span className="block font-black">Nothing was assigned:</span>
          {problems.map((p) => (
            <span key={p} className="block">
              • {p}
            </span>
          ))}
        </ErrorNote>
      )}
      <p className="text-xs text-muted">To repeat it, set a schedule in the lesson itself. For lots of different lessons and days, use the Excel sheet on the Assign tab.</p>
    </div>
  );
}
