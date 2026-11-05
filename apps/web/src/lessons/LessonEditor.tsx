import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  answerKeySchema,
  ASSIGNS_TO,
  lessonXp,
  paths,
  ROLE_PLURAL,
  ROLES,
  templateBodySchema,
  videoEmbedUrl,
  type Lesson,
  type Project,
  type QuizQuestion,
  type Role,
  type TemplateBody,
} from '@site-streak/shared';
import { db, functions } from '../lib/firebase';
import { deleteForm, messageOf } from '../admin/api';
import { ProjectsSection, scheduleProblem, Section, tidySchedule, WhenSection } from '../admin/FormEditor';
import { Button } from '../ui/Button';
import { Check, ErrorNote, inputClass, Select, TextField } from '../ui/Field';

// Build or change a lesson: a YouTube or Vimeo video and a multiple-choice quiz, for one
// role, on the days you set (or assigned by hand). The right answers are sent to saveLesson,
// which keeps them where the people taking the quiz can't read them.

const saveLesson = httpsCallable<{ formId: string | null; body: TemplateBody; correct: Record<string, number> }, { formId: string }>(functions, 'saveLesson');

const PASS_MARKS = ['0.5', '0.6', '0.7', '0.8', '0.9', '1'] as const;

const newQuestion = (id: string): QuizQuestion => ({ id, question: '', options: ['', ''] });

export const blankLesson = (role: Role): TemplateBody => ({
  name: '',
  category: 'lesson',
  role,
  projectIds: [],
  frequency: 'onDemand',
  dueTimes: [],
  weekdays: [],
  monthDays: [],
  yearDates: [],
  onceDate: null,
  xp: 0,
  reviewRule: 'none',
  countsForStreak: false,
  allowEarly: true,
  unlockRules: [],
  fields: [],
  procore: null,
  alsoRoles: [],
  active: true,
  lesson: { videoUrl: '', questions: [newQuestion('q1')], passMark: 0.8, xpPerCorrect: 10, failMovesTo: 'nextDay' },
});

function QuestionEditor({
  q,
  n,
  right,
  onChange,
  onRight,
  onRemove,
}: {
  q: QuizQuestion;
  n: number;
  right: number | undefined;
  onChange: (q: QuizQuestion) => void;
  onRight: (i: number) => void;
  onRemove: (() => void) | null;
}) {
  return (
    <fieldset className="flex flex-col gap-2 rounded-btn border-2 border-card-line bg-cream p-3">
      <legend className="px-1 text-sm font-black">Question {n}</legend>
      <TextField label="Question" value={q.question} onChange={(e) => onChange({ ...q, question: e.target.value })} placeholder="e.g. When must you clip on?" />
      <span className="text-sm">Choices: tap the circle next to the right one.</span>
      {q.options.map((o, i) => (
        <div key={i} className="flex items-center gap-2">
          <input
            type="radio"
            name={`right-${q.id}`}
            aria-label={`Choice ${i + 1} is the right answer`}
            checked={right === i}
            onChange={() => onRight(i)}
            className="size-6 shrink-0 accent-teal"
          />
          <input
            aria-label={`Choice ${i + 1}`}
            className={inputClass}
            value={o}
            onChange={(e) => onChange({ ...q, options: q.options.map((x, j) => (j === i ? e.target.value : x)) })}
          />
          {q.options.length > 2 && (
            <button
              type="button"
              className="min-h-11 px-1 text-sm font-bold text-coral-shadow underline"
              onClick={() => {
                onChange({ ...q, options: q.options.filter((_, j) => j !== i) });
                if (right !== undefined && right >= i) onRight(right === i ? -1 : right - 1);
              }}
            >
              Remove
            </button>
          )}
        </div>
      ))}
      <div className="flex justify-between">
        {q.options.length < 6 ? (
          <button type="button" className="min-h-11 text-sm font-bold text-muted underline" onClick={() => onChange({ ...q, options: [...q.options, ''] })}>
            + Add a choice
          </button>
        ) : (
          <span />
        )}
        {onRemove && (
          <button type="button" className="min-h-11 text-sm font-bold text-coral-shadow underline" onClick={onRemove}>
            Remove question
          </button>
        )}
      </div>
    </fieldset>
  );
}

/**
 * `role` is who's editing: the admin can make lessons for anyone on any project; a construction
 * manager for the roles they assign to, on their own projects (`projects` is already just those).
 */
export function LessonEditor({
  orgId,
  role,
  formId,
  initial,
  projects,
  onDone,
}: {
  orgId: string;
  role: Role;
  formId: string | null;
  initial: TemplateBody;
  projects: (Project & { id: string })[];
  onDone: () => void;
}) {
  const [form, setForm] = useState<TemplateBody>(initial);
  const [correct, setCorrect] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isAdmin = role === 'admin';
  const lesson = form.lesson!;

  // The right answers of a lesson already saved.
  useEffect(() => {
    if (!formId) return;
    void getDoc(doc(db, paths.taskTemplates(orgId), formId, 'private', 'answerKey')).then((snap) => {
      const key = answerKeySchema.safeParse(snap.data());
      if (key.success) setCorrect(key.data.correct);
    });
  }, [orgId, formId]);

  const set = <K extends keyof TemplateBody>(key: K, value: TemplateBody[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setLesson = <K extends keyof Lesson>(key: K, value: Lesson[K]) => setForm((f) => ({ ...f, lesson: { ...f.lesson!, [key]: value } }));
  const setQuestion = (i: number, q: QuizQuestion) => setLesson('questions', lesson.questions.map((x, j) => (j === i ? q : x)));
  function addQuestion() {
    const next = Math.max(0, ...lesson.questions.map((q) => Number(q.id.slice(1)))) + 1;
    setLesson('questions', [...lesson.questions, newQuestion(`q${next}`)]);
  }

  const roles = isAdmin ? ROLES.filter((r) => r !== 'admin') : ASSIGNS_TO[role];
  const embed = videoEmbedUrl(lesson.videoUrl);

  async function save() {
    const questions = lesson.questions.map((q) => ({ ...q, question: q.question.trim(), options: q.options.map((o) => o.trim()) }));
    const tidy = tidySchedule({ ...form, name: form.name.trim(), lesson: { ...lesson, videoUrl: lesson.videoUrl.trim(), questions }, xp: lessonXp(lesson) });
    const blank = questions.findIndex((q) => !q.question || q.options.some((o) => !o));
    const unmarked = questions.findIndex((q) => {
      const right = correct[q.id] ?? -1;
      return right < 0 || right >= q.options.length;
    });
    const problem =
      (!tidy.name && 'Give the lesson a name.') ||
      (!embed && 'Paste a YouTube or Vimeo link to the video.') ||
      (blank >= 0 && `Fill in question ${blank + 1} and all its choices.`) ||
      (unmarked >= 0 && `Tap the right answer to question ${unmarked + 1}.`) ||
      (!isAdmin && tidy.projectIds.length === 0 && 'Pick at least one project.') ||
      scheduleProblem(tidy);
    const parsed = templateBodySchema.safeParse(tidy);
    if (problem || !parsed.success) {
      const issue = parsed.success ? null : parsed.error.issues[0];
      setError(problem || (issue ? `${issue.path.join(' › ')}: ${issue.message}` : 'Check the lesson.'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      await saveLesson({ formId, body: parsed.data, correct: Object.fromEntries(questions.map((q) => [q.id, correct[q.id]!])) });
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setSaving(false);
    }
  }

  async function remove() {
    if (!formId) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    try {
      await deleteForm({ formId });
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-5 pt-[max(16px,env(safe-area-inset-top))] pb-8">
      <button type="button" onClick={onDone} className="min-h-11 self-start font-bold text-muted underline">
        ← Back
      </button>
      <h1 className="text-3xl font-black">{formId ? 'Edit lesson' : 'New lesson'}</h1>

      <Section title="Video">
        <TextField label="Lesson name" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Working at height" />
        <TextField
          label="YouTube or Vimeo link"
          inputMode="url"
          value={lesson.videoUrl}
          onChange={(e) => setLesson('videoUrl', e.target.value)}
          placeholder="https://youtu.be/…"
        />
        {embed ? (
          <iframe src={embed} title="Lesson video" className="aspect-video w-full rounded-btn border-2 border-card-line" allow="encrypted-media; picture-in-picture; fullscreen" />
        ) : (
          <p className="-mt-1 text-sm text-muted">Unlisted videos work too: anyone with the link can watch, but it doesn’t show in searches.</p>
        )}
      </Section>

      <Section title={`Quiz (${lesson.questions.length})`}>
        {lesson.questions.map((q, i) => (
          <QuestionEditor
            key={q.id}
            q={q}
            n={i + 1}
            right={correct[q.id]}
            onChange={(next) => setQuestion(i, next)}
            onRight={(r) => setCorrect((c) => ({ ...c, [q.id]: r }))}
            onRemove={lesson.questions.length > 1 ? () => setLesson('questions', lesson.questions.filter((_, j) => j !== i)) : null}
          />
        ))}
        {lesson.questions.length < 20 && (
          <Button variant="ghost" caps={false} onClick={addQuestion}>
            + Add a question
          </Button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Select
            label="Pass mark"
            value={String(lesson.passMark) as (typeof PASS_MARKS)[number]}
            options={PASS_MARKS.map((m) => ({ value: m, label: `${Number(m) * 100}% right` }))}
            onChange={(v) => setLesson('passMark', Number(v))}
          />
          <TextField
            label="XP per right answer"
            type="number"
            min={1}
            max={100}
            value={lesson.xpPerCorrect}
            onChange={(e) => setLesson('xpPerCorrect', Math.min(100, Math.max(1, Number(e.target.value) || 1)))}
          />
        </div>
        <p className="-mt-1 text-sm text-muted">Worth up to {lessonXp(lesson)} XP. The right answers are never shown to the people taking it.</p>
      </Section>

      <Section title="Who">
        <fieldset className="flex flex-col">
          <legend className="mb-1 text-sm">Taken by (when it runs on a schedule; you can assign it to anyone)</legend>
          {roles.map((r) => {
            const chosen = [form.role, ...form.alsoRoles];
            return (
              <Check
                key={r}
                checked={chosen.includes(r)}
                onChange={(on) => {
                  const next = on ? [...chosen, r] : chosen.filter((x) => x !== r);
                  // Always at least one role: the first is the lesson's main role.
                  if (next.length === 0) return;
                  setForm((f) => ({ ...f, role: next[0]!, alsoRoles: next.slice(1) }));
                }}
              >
                <span className="font-normal">{ROLE_PLURAL[r]}</span>
              </Check>
            );
          })}
        </fieldset>
        <Select
          label="If they fail, try again"
          value={lesson.failMovesTo}
          options={[
            { value: 'nextDay', label: 'The next day' },
            { value: 'nextWeek', label: 'The next week' },
          ]}
          onChange={(v) => setLesson('failMovesTo', v)}
        />
        <p className="-mt-1 text-sm text-muted">Straight after a fail they can buy one retry with XP. Otherwise it moves, and keeps coming back until it’s passed.</p>
        <Check checked={form.active} onChange={(v) => set('active', v)}>
          Switched on (creates tasks)
        </Check>
      </Section>

      <ProjectsSection projectIds={form.projectIds} projects={projects} onChange={(ids) => set('projectIds', ids)} allowAll={isAdmin} />

      <WhenSection form={form} set={set} />

      <ErrorNote>{error}</ErrorNote>
      <Button variant="ink" className="w-full" disabled={saving} onClick={() => void save()}>
        {saving ? 'Saving…' : 'Save lesson'}
      </Button>
      {formId && (
        <>
          <button type="button" disabled={saving} onClick={() => void remove()} className="min-h-11 font-bold text-coral-shadow underline">
            {confirmDelete ? 'Tap again to delete this lesson' : 'Delete lesson'}
          </button>
          {confirmDelete && <p className="text-center text-sm text-muted">It comes off everyone’s path. Lessons already passed stay on their record.</p>}
        </>
      )}
    </div>
  );
}
