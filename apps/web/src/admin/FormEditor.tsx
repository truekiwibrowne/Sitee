import { useState, type ReactNode } from 'react';
import { deleteField, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  CATEGORY_LABEL,
  FORM_CATEGORIES,
  fieldIdFor,
  paths,
  templateBodySchema,
  type FieldType,
  type TemplateBody,
  type TemplateField,
} from '@site-streak/shared';
import { db } from '../lib/firebase';
import { deleteForm, messageOf } from './api';
import { downloadFormExcel } from './formExcel';
import { ProcoreFormSetting, useProcoreShown } from './Connections';
import { Button } from '../ui/Button';
import { Check, ErrorNote, inputClass, Select, TextField } from '../ui/Field';

// Admin: build or change a form: what the work is (questions, XP, who checks it). Who does it,
// where and how often is set in Assign.

const FIELD_TYPES: { type: FieldType; label: string }[] = [
  { type: 'pickList', label: 'Pick from a list' },
  { type: 'number', label: 'Number' },
  { type: 'text', label: 'Text' },
  { type: 'photo', label: 'Photos' },
  { type: 'earnedValue', label: 'Earned value (% per work package)' },
];

export const BLANK_FORM: TemplateBody = {
  name: '',
  category: 'other',
  role: 'foreman',
  projectIds: [],
  // Who does it and how often is set in Assign (a job), not on the form.
  frequency: 'onDemand',
  dueTimes: [],
  weekdays: [],
  monthDays: [],
  yearDates: [],
  onceDate: null,
  xp: 30,
  reviewRule: 'levelAbove',
  countsForStreak: false,
  allowEarly: true,
  unlockRules: [],
  fields: [{ id: 'notes', label: 'Notes', type: 'text', required: true }],
  lesson: null,
  procore: null,
  alsoRoles: [],
  active: true,
};

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
      <h2 className="text-lg font-black">{title}</h2>
      {children}
    </section>
  );
}

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-11 min-w-11 rounded-btn border-2 px-2 font-black ${on ? 'border-ink bg-ink text-white' : 'border-card-line bg-white'}`}
    >
      {children}
    </button>
  );
}

export const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function FieldEditor({ field, onChange, onMove, onRemove, first, last }: { field: TemplateField; onChange: (f: TemplateField) => void; onMove: (d: -1 | 1) => void; onRemove: () => void; first: boolean; last: boolean }) {
  function changeType(type: FieldType) {
    const common = { id: field.id, label: field.label, required: field.required };
    if (type === 'pickList') onChange({ ...common, type, options: ['Yes', 'No', 'N/A'] });
    else if (type === 'number') onChange({ ...common, type, min: 0 });
    else if (type === 'photo') onChange({ ...common, type, minPhotos: 1 });
    else if (type === 'earnedValue') onChange({ ...common, type });
    else onChange({ ...common, type: 'text' });
  }
  return (
    <div className="flex flex-col gap-2 rounded-btn border-2 border-card-line bg-cream p-3">
      <TextField label="Question" value={field.label} onChange={(e) => onChange({ ...field, label: e.target.value })} />
      <Select label="Answer type" value={field.type} options={FIELD_TYPES.map((t) => ({ value: t.type, label: t.label }))} onChange={changeType} />
      {field.type === 'pickList' && (
        <label className="flex flex-col gap-1.5 text-sm">
          Choices (one per line)
          <textarea
            rows={3}
            className={`${inputClass} py-2`}
            value={field.options.join('\n')}
            onChange={(e) => onChange({ ...field, options: e.target.value.split('\n').map((o) => o.trimStart()) })}
          />
        </label>
      )}
      {field.type === 'number' && (
        <div className="grid grid-cols-2 gap-2">
          <TextField label="Unit (optional)" value={field.unit ?? ''} onChange={(e) => onChange({ ...field, unit: e.target.value || undefined })} />
          <TextField label="Lowest allowed" type="number" value={field.min ?? ''} onChange={(e) => onChange({ ...field, min: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </div>
      )}
      {field.type === 'photo' && (
        <TextField label="Fewest photos" type="number" min={0} value={field.minPhotos} onChange={(e) => onChange({ ...field, minPhotos: Math.max(0, Number(e.target.value) || 0) })} />
      )}
      <div className="flex items-center justify-between">
        <Check checked={field.required} onChange={(required) => onChange({ ...field, required })}>
          Must be answered
        </Check>
        <div className="flex gap-1">
          <button type="button" className="min-h-11 min-w-11 font-black text-muted disabled:opacity-30" disabled={first} onClick={() => onMove(-1)} aria-label="Move up">
            ↑
          </button>
          <button type="button" className="min-h-11 min-w-11 font-black text-muted disabled:opacity-30" disabled={last} onClick={() => onMove(1)} aria-label="Move down">
            ↓
          </button>
          <button type="button" className="min-h-11 px-2 text-sm font-bold text-coral-shadow underline" onClick={onRemove}>
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}

/** Drops schedule parts that don't apply to the chosen frequency. */
export function tidySchedule<T extends TemplateBody>(f: T): T {
  const scheduled = f.frequency !== 'onDemand';
  return {
    ...f,
    dueTimes: scheduled ? [...new Set(f.dueTimes)].sort() : [],
    weekdays: f.frequency === 'weekly' ? f.weekdays : [],
    monthDays: f.frequency === 'monthly' ? f.monthDays : [],
    yearDates: f.frequency === 'yearly' ? f.yearDates : [],
    onceDate: f.frequency === 'once' ? f.onceDate : null,
  };
}

/** `formId` is null for a blank form; a starter keeps its own id but is still new. */
export function FormEditor({ orgId, formId, isNew, initial, onDone }: { orgId: string; formId: string | null; isNew: boolean; initial: TemplateBody; onDone: () => void }) {
  const [form, setForm] = useState<TemplateBody>(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const procoreShown = useProcoreShown(orgId);

  async function remove() {
    if (!formId) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await deleteForm({ formId });
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setSaving(false);
    }
  }
  const set = <K extends keyof TemplateBody>(key: K, value: TemplateBody[K]) => setForm((f) => ({ ...f, [key]: value }));
  function setField(i: number, field: TemplateField) {
    set('fields', form.fields.map((f, j) => (j === i ? field : f)));
  }
  function moveField(i: number, d: -1 | 1) {
    const next = [...form.fields];
    const [moved] = next.splice(i, 1);
    next.splice(i + d, 0, moved!);
    set('fields', next);
  }
  function addField() {
    set('fields', [...form.fields, { id: fieldIdFor('New question', form.fields.map((f) => f.id)), label: 'New question', type: 'text', required: false }]);
  }

  async function save() {
    // Tidy choices. A new form has no schedule of its own: it's given out in Assign. (Forms from
    // before 9 Nov 2026 keep theirs until the hourly job has moved it to Assign.)
    const tidy: TemplateBody = tidySchedule({
      ...form,
      ...(isNew ? { frequency: 'onDemand' as const, dueTimes: [], projectIds: [] } : {}),
      name: form.name.trim(),
      fields: form.fields.map((f) => (f.type === 'pickList' ? { ...f, options: f.options.map((o) => o.trim()).filter(Boolean) } : f)),
      // Only numbers still on the form fill Manpower; with no reviewer it goes when it's sent.
      procore: form.procore && {
        ...form.procore,
        when: form.reviewRule === 'none' ? 'sent' : form.procore.when,
        fields: Object.fromEntries(Object.entries(form.procore.fields).filter(([id]) => form.fields.some((f) => f.id === id && f.type === 'number'))),
      },
    });
    const parsed = templateBodySchema.safeParse(tidy);
    const missing = tidy.fields.length === 0 && 'Add at least one question.';
    if (!parsed.success || missing) {
      const issue = parsed.success ? null : parsed.error.issues[0];
      setError(missing || (issue ? `${issue.path.join(' › ') || 'Form'}: ${issue.message}` : 'Check the form.'));
      return;
    }
    setSaving(true);
    try {
      const id = formId ?? `${fieldIdFor(tidy.name, []).toLowerCase()}-${Date.now().toString(36)}`;
      await setDoc(
        doc(db, paths.taskTemplates(orgId), id),
        {
          ...parsed.data,
          // Clearing the reference must remove the old one (merge keeps fields that aren't sent).
          standardRef: parsed.data.standardRef ?? deleteField(),
          // A starter re-added after being deleted reuses its id.
          deleted: false,
          ...(isNew ? { createdAt: serverTimestamp() } : {}),
        },
        { merge: true },
      );
      onDone();
    } catch (err) {
      console.error(err);
      setError('Couldn’t save. Check your signal and try again.');
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 px-5 pt-[16px] pb-8">
      <button type="button" onClick={onDone} className="min-h-11 self-start font-bold text-muted underline">
        ← Tasks
      </button>
      <div className="flex items-end justify-between gap-2">
        <h1 className="text-3xl font-black">{isNew ? 'New form' : 'Edit form'}</h1>
        <button type="button" onClick={() => void downloadFormExcel(form)} className="min-h-11 text-sm font-bold text-muted underline">
          Download as Excel
        </button>
      </div>

      <Section title="Basics">
        <TextField label="Form name" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Scaffold inspection" />
        <Select label="Type" value={form.category} options={FORM_CATEGORIES.filter((c) => c !== 'lesson').map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} onChange={(v) => set('category', v)} />
        <TextField label="Standard reference (optional)" value={form.standardRef ?? ''} onChange={(e) => set('standardRef', e.target.value || undefined)} placeholder="e.g. ISO 45001 §9.1.1" />
        <div className="grid grid-cols-2 gap-2">
          <TextField label="XP" type="number" min={0} max={500} value={form.xp} onChange={(e) => set('xp', Math.max(0, Number(e.target.value) || 0))} />
          <Select
            label="Checked by"
            value={form.reviewRule}
            options={[
              { value: 'levelAbove', label: 'The role above' },
              { value: 'none', label: 'Nobody' },
            ]}
            onChange={(v) => set('reviewRule', v)}
          />
        </div>
        <p className="-mt-2 text-sm text-muted">
          {form.reviewRule === 'none' ? 'XP is paid as soon as it’s sent, at two stars.' : 'The person above rates it 1–3 stars, which sets the XP.'}
        </p>
        <Check checked={form.allowEarly} onChange={(v) => set('allowEarly', v)}>
          Can be done early (before its day)
        </Check>
        <Check checked={form.active} onChange={(v) => set('active', v)}>
          Switched on (its jobs in Assign make tasks)
        </Check>
        <p className="-mt-1 text-sm text-muted">Who does it, where and how often is set in Assign: give it to a person or to everyone in a role, once or repeating.</p>
      </Section>

      <Section title={`Questions (${form.fields.length})`}>
        {form.fields.map((f, i) => (
          <FieldEditor
            key={f.id}
            field={f}
            first={i === 0}
            last={i === form.fields.length - 1}
            onChange={(next) => setField(i, next)}
            onMove={(d) => moveField(i, d)}
            onRemove={() => set('fields', form.fields.filter((_, j) => j !== i))}
          />
        ))}
        <Button variant="ghost" caps={false} onClick={addField}>
          + Add a question
        </Button>
      </Section>

      {procoreShown && (
        <Section title="Send to other programs">
          <ProcoreFormSetting orgId={orgId} form={form} onChange={(procore) => set('procore', procore)} />
        </Section>
      )}

      <ErrorNote>{error}</ErrorNote>
      {/* Not sticky: the admin bottom nav already sits there. */}
      <Button variant="ink" className="w-full" disabled={saving} onClick={() => void save()}>
        {saving ? 'Saving…' : 'Save form'}
      </Button>
      {!isNew && formId && (
        <>
          <button type="button" disabled={saving} onClick={() => void remove()} className="min-h-11 font-bold text-coral-shadow underline">
            {confirmDelete ? 'Tap again to delete this form' : 'Delete form'}
          </button>
          {confirmDelete && (
            <p className="text-center text-sm text-muted">Its tasks still to do are removed from everyone’s path. Reports already sent are kept.</p>
          )}
        </>
      )}
    </div>
  );
}
