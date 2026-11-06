import { useRef, useState } from 'react';
import { collection } from 'firebase/firestore';
import {
  CATEGORY_LABEL,
  FREQUENCY_LABEL,
  formatTimeOfDay,
  paths,
  projectSchema,
  ROLE_LABEL,
  STARTER_FORMS,
  taskTemplateSchema,
  templateBodySchema,
  type TaskTemplate,
  type TemplateBody,
} from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useQueryData } from '../data/useFirestore';
import { Button } from '../ui/Button';
import { ErrorNote } from '../ui/Field';
import { BLANK_FORM, FormEditor } from './FormEditor';
import { blankLesson, LessonEditor } from '../lessons/LessonEditor';
import { LessonAssign } from '../lessons/LessonAssign';
import { downloadFormExcel, readFormExcel } from './formExcel';

// Admin: the Tasks tab. Everything people do on their path: forms (toolbox talks, inspections,
// audits…, with the starter library) and lessons (a video and a quiz).

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** e.g. "Weekly · Mon, Thu · 10 am" */
function scheduleSummary(t: TemplateBody): string {
  const days =
    t.frequency === 'weekly' ? t.weekdays.map((d) => WEEKDAYS[d]).join(', ')
    : t.frequency === 'monthly' ? t.monthDays.map(ordinal).join(', ')
    : t.frequency === 'yearly' ? t.yearDates.join(', ')
    : t.frequency === 'once' ? t.onceDate
    : null;
  const label = t.frequency === 'workday' ? 'Every work day' : FREQUENCY_LABEL[t.frequency].replace(' (assigned by hand)', '');
  return [label, days, t.dueTimes.map(formatTimeOfDay).join(', ')].filter(Boolean).join(' · ');
}

type Editing = { id: string | null; isNew: boolean; body: TemplateBody } | 'pick' | null;
type EditingLesson = { id: string | null; body: TemplateBody } | null;

export function FormsScreen({ orgId }: { orgId: string }) {
  const { data: forms } = useQueryData(collection(db, paths.taskTemplates(orgId)), `${orgId}/templates`, taskTemplateSchema);
  const { data: projects } = useQueryData(collection(db, paths.projects(orgId)), `${orgId}/projects`, projectSchema);
  const [editing, setEditing] = useState<Editing>(null);
  const [lesson, setLesson] = useState<EditingLesson>(null);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  /** Which list shows: forms or lessons. */
  const [kind, setKind] = useState<'forms' | 'lessons'>('forms');
  const fileInput = useRef<HTMLInputElement>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    setReading(true);
    setProblems([]);
    const { form, problems } = await readFormExcel(file, projects);
    setReading(false);
    if (fileInput.current) fileInput.current.value = '';
    if (form) setEditing({ id: null, isNew: true, body: form });
    else setProblems(problems);
  }

  if (lesson) {
    return (
      <LessonEditor
        orgId={orgId}
        role="admin"
        formId={lesson.id}
        initial={lesson.body}
        projects={projects}
        onDone={() => {
          setLesson(null);
          setEditing(null);
        }}
      />
    );
  }
  if (editing && editing !== 'pick') {
    return <FormEditor orgId={orgId} formId={editing.id} isNew={editing.isNew} initial={editing.body} projects={projects} onDone={() => setEditing(null)} />;
  }

  const projectNames = (t: TaskTemplate) =>
    t.projectIds.length === 0 ? 'All projects' : t.projectIds.map((id) => projects.find((p) => p.id === id)?.name).filter(Boolean).join(', ');
  const shown = forms.filter((f) => !f.deleted && !f.lesson);
  const lessons = forms.filter((f) => !f.deleted && f.lesson);
  const used = new Set(shown.map((f) => f.id));
  // The body schema drops id and createdAt, leaving what the editor changes.
  const bodyOf = (f: TaskTemplate): TemplateBody => templateBodySchema.parse(f);

  return (
    <div className="flex flex-col gap-5 px-5 pt-[max(20px,env(safe-area-inset-top))] pb-8">
      <h1 className="text-3xl font-black">Tasks</h1>
      <p className="text-muted">Everything people do on their path. Each runs on the projects you pick, for one role, on the days and times you set, or when you assign it.</p>

      <div className="grid grid-cols-2 gap-2">
        <Button caps={false} onClick={() => setEditing('pick')}>
          New form
        </Button>
        <Button caps={false} onClick={() => setLesson({ id: null, body: blankLesson('foreman') })}>
          New lesson
        </Button>
      </div>

      {editing === 'pick' && (
        <section className="flex flex-col gap-2 rounded-card border-2 border-yellow bg-white p-4">
          <h2 className="text-lg font-black">Start from…</h2>
          <Button variant="ghost" caps={false} onClick={() => setEditing({ id: null, isNew: true, body: BLANK_FORM })}>
            A blank form
          </Button>
          <Button variant="ghost" caps={false} disabled={reading} onClick={() => fileInput.current?.click()}>
            {reading ? 'Reading…' : 'From an Excel file'}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => void upload(e.target.files?.[0])}
          />
          <button type="button" onClick={() => void downloadFormExcel(BLANK_FORM, projects)} className="min-h-11 self-start text-sm font-bold text-muted underline">
            Download the Excel template
          </button>
          {problems.length > 0 && (
            <ErrorNote>
              <span className="block font-black">Fix these in the file, then upload it again:</span>
              <span className="mt-1 flex flex-col gap-1">
                {problems.map((p) => (
                  <span key={p}>• {p}</span>
                ))}
              </span>
            </ErrorNote>
          )}
          {Object.entries(STARTER_FORMS)
            .filter(([id]) => !used.has(id))
            .map(([id, starter]) => (
              <button
                key={id}
                type="button"
                onClick={() => setEditing({ id, isNew: true, body: starter })}
                className="press flex flex-col items-start rounded-btn border-2 border-card-line bg-cream px-4 py-3 text-left shadow-chunky-locked"
              >
                <span className="font-black">{starter.name}</span>
                <span className="text-sm text-muted">
                  {CATEGORY_LABEL[starter.category]} · {ROLE_LABEL[starter.role]}
                  {starter.standardRef ? ` · ${starter.standardRef}` : ''}
                </span>
              </button>
            ))}
          <p className="text-xs text-muted">
            Starters follow what ISO 9001, 14001 and 45001 ask sites to record. Adjust them to match your own management system.
          </p>
          <Button variant="ghost" onClick={() => setEditing(null)}>
            Cancel
          </Button>
        </section>
      )}

      <div role="tablist" aria-label="Forms or lessons" className="grid grid-cols-2 gap-1 rounded-btn border-2 border-card-line bg-white p-1">
        {(
          [
            ['forms', `Forms (${shown.length})`],
            ['lessons', `Lessons (${lessons.length})`],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={kind === v}
            onClick={() => setKind(v)}
            className={`min-h-11 rounded-[10px] font-black ${kind === v ? 'bg-ink text-white' : 'text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {kind === 'forms' && (
        <>
          <p className="-mt-2 text-sm text-muted">Reports, toolbox talks, inspections and audits.</p>
          <ul className="grid gap-2 lg:grid-cols-2">
        {shown.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              onClick={() => setEditing({ id: f.id, isNew: false, body: bodyOf(f) })}
              className={`press flex w-full flex-col items-start gap-0.5 rounded-card border-2 bg-white px-4 py-3 text-left shadow-chunky-locked ${f.active ? 'border-card-line' : 'border-dashed border-locked-shadow opacity-70'}`}
            >
              <span className="font-black">
                {f.name}
                {!f.active && <span className="ml-2 text-sm font-bold text-muted">off</span>}
              </span>
              <span className="text-sm text-muted">
                {CATEGORY_LABEL[f.category]} · {ROLE_LABEL[f.role]} · {f.xp} XP
              </span>
              <span className="text-sm text-muted">{scheduleSummary(f)}</span>
              <span className="text-sm text-muted">{projectNames(f)}</span>
              {f.standardRef && <span className="text-xs font-bold text-teal-shadow">{f.standardRef}</span>}
            </button>
          </li>
        ))}
      </ul>

        </>
      )}

      {kind === 'lessons' && (
        <>
          <p className="-mt-2 text-sm text-muted">A YouTube or Vimeo video and a quiz, marked automatically. Assign them by hand, or set them to repeat (e.g. a yearly refresher).</p>
          {lessons.length === 0 && <p className="text-muted">No lessons yet. Press New lesson to make the first.</p>}
          <ul className="grid gap-2 lg:grid-cols-2">
        {lessons.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              onClick={() => setLesson({ id: f.id, body: bodyOf(f) })}
              className={`press flex w-full flex-col items-start gap-0.5 rounded-card border-2 bg-white px-4 py-3 text-left shadow-chunky-locked ${f.active ? 'border-card-line' : 'border-dashed border-locked-shadow opacity-70'}`}
            >
              <span className="font-black">
                {f.name}
                {!f.active && <span className="ml-2 text-sm font-bold text-muted">off</span>}
              </span>
              <span className="text-sm text-muted">
                {[f.role, ...f.alsoRoles].map((r) => ROLE_LABEL[r]).join(', ')} · {f.lesson!.questions.length} {f.lesson!.questions.length === 1 ? 'question' : 'questions'} · up to {f.xp} XP
              </span>
              <span className="text-sm text-muted">{scheduleSummary(f)}</span>
              <span className="text-sm text-muted">{projectNames(f)}</span>
            </button>
            {assigning === f.id ? (
              <div className="mt-2">
                <LessonAssign orgId={orgId} lesson={{ id: f.id, name: f.name }} onDone={() => setAssigning(null)} />
              </div>
            ) : (
              <button type="button" onClick={() => setAssigning(f.id)} className="min-h-11 px-1 text-sm font-black underline">
                Assign to people…
              </button>
            )}
          </li>
        ))}
      </ul>
        </>
      )}
    </div>
  );
}