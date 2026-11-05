import { useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  ANSWER_KINDS,
  CHART_COLOURS,
  CHART_KIND_LABEL,
  CHART_KINDS,
  MAX_CHARTS,
  paths,
  projectSchema,
  taskTemplateSchema,
  type ChartColour,
  type ChartSettings,
} from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useQueryData } from '../data/useFirestore';
import { messageOf } from '../admin/api';
import { Button } from '../ui/Button';
import { ErrorNote, Select, TextField } from '../ui/Field';
import type { ChartDoc } from './ChartTile';

// The admin's chart builder, on the dashboard: pick one of your forms, a question on it (a
// pick list or a number), then a kind of chart. Saving it counts the last 12 weeks of that
// form's reports (Cloud Functions), and from then on it keeps up as reports come in.

const SWATCH: Record<ChartColour, string> = { teal: '#2BB3A3', coral: '#FF7A59', sky: '#8EC9F2', yellow: '#FFC93C' };
const seg = (on: boolean) => `min-h-11 rounded-btn border-2 px-3 text-left text-sm font-black ${on ? 'border-ink bg-ink text-white' : 'border-card-line bg-white'}`;

type Draft = Omit<ChartSettings, 'fieldLabel' | 'fieldType'>;
const BLANK: Draft = { title: '', formId: '', fieldId: '', kind: 'weekly', answer: null, sum: 'total', projectId: null, colour: 'teal' };

function ChartEditor({ orgId, uid, chart, onDone }: { orgId: string; uid: string; chart: ChartDoc | null; onDone: () => void }) {
  const { data: forms } = useQueryData(collection(db, paths.taskTemplates(orgId)), `${orgId}/taskTemplates`, taskTemplateSchema);
  const { data: projects } = useQueryData(collection(db, paths.projects(orgId)), `${orgId}/projects`, projectSchema);
  const [d, setD] = useState<Draft>(chart ? { title: chart.title, formId: chart.formId, fieldId: chart.fieldId, kind: chart.kind, answer: chart.answer, sum: chart.sum, projectId: chart.projectId, colour: chart.colour } : BLANK);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Forms with something to chart: a pick list or a number question.
  const chartable = forms
    .filter((f) => !f.deleted && !f.lesson)
    .map((f) => ({ ...f, fields: f.fields.filter((q) => q.type === 'number' || q.type === 'pickList') }))
    .filter((f) => f.fields.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
  const form = chartable.find((f) => f.id === d.formId);
  const field = form?.fields.find((q) => q.id === d.fieldId);
  const kinds = field ? CHART_KINDS[field.type as 'number' | 'pickList'] : [];
  const needsAnswer = field?.type === 'pickList' && ANSWER_KINDS.includes(d.kind);
  const options = field?.type === 'pickList' ? field.options : [];
  const ready = Boolean(form && field && (kinds as readonly string[]).includes(d.kind) && (!needsAnswer || d.answer) && d.title.trim());

  function pickField(fieldId: string) {
    const q = form?.fields.find((x) => x.id === fieldId);
    setD((x) => ({
      ...x,
      fieldId,
      kind: q?.type === 'pickList' ? 'split' : 'weekly',
      answer: null,
      title: !x.title || x.title === form?.fields.find((y) => y.id === x.fieldId)?.label ? (q?.label ?? '') : x.title,
    }));
  }

  async function save() {
    if (!form || !field) return;
    setBusy(true);
    setError(null);
    const settings: ChartSettings = {
      ...d,
      title: d.title.trim(),
      fieldLabel: field.label,
      fieldType: field.type as 'number' | 'pickList',
      answer: needsAnswer ? d.answer : null,
    };
    try {
      if (chart) await updateDoc(doc(db, paths.dashCharts(orgId), chart.id), settings);
      else await addDoc(collection(db, paths.dashCharts(orgId)), { ...settings, createdById: uid, createdAt: serverTimestamp() });
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  async function remove() {
    if (!chart) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, paths.dashCharts(orgId), chart.id));
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-card border-2 border-yellow bg-white p-4">
      <h3 className="font-black">{chart ? 'Change chart' : 'New chart'}</h3>
      <Select
        label="1 · Form"
        value={d.formId}
        options={[{ value: '', label: 'Pick a form' }, ...chartable.map((f) => ({ value: f.id, label: f.name }))]}
        onChange={(formId) => setD((x) => ({ ...x, formId, fieldId: '', answer: null }))}
      />
      {form && (
        <Select
          label="2 · Question"
          value={d.fieldId}
          options={[{ value: '', label: 'Pick a question' }, ...form.fields.map((q) => ({ value: q.id, label: `${q.label} (${q.type === 'number' ? 'number' : 'pick list'})` }))]}
          onChange={pickField}
        />
      )}
      {chartable.length === 0 && <p className="text-sm text-muted">None of your forms has a pick-list or number question yet. Add one under Tasks.</p>}
      {form && <p className="-mt-2 text-xs text-muted">Text and photo questions can’t be charted.</p>}
      {field && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-bold text-muted">3 · Chart</span>
          {kinds.map((k) => (
            <button key={k} type="button" aria-pressed={d.kind === k} onClick={() => setD((x) => ({ ...x, kind: k }))} className={seg(d.kind === k)}>
              {CHART_KIND_LABEL[k]}
            </button>
          ))}
        </div>
      )}
      {needsAnswer && (
        <Select
          label="Which answer?"
          value={d.answer ?? ''}
          options={[{ value: '', label: 'Pick an answer' }, ...options.map((o) => ({ value: o, label: o }))]}
          onChange={(answer) => setD((x) => ({ ...x, answer: answer || null }))}
        />
      )}
      {field?.type === 'number' && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-bold text-muted">Add the week up as</span>
          <div className="flex gap-1.5">
            {(['total', 'average'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={d.sum === s} onClick={() => setD((x) => ({ ...x, sum: s }))} className={seg(d.sum === s)}>
                {s === 'total' ? 'Total' : 'Average'}
              </button>
            ))}
          </div>
        </div>
      )}
      {field && (
        <>
          <Select
            label="Projects"
            value={d.projectId ?? ''}
            options={[{ value: '', label: 'All projects' }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
            onChange={(projectId) => setD((x) => ({ ...x, projectId: projectId || null }))}
          />
          <TextField label="Title on the screen" value={d.title} maxLength={60} onChange={(e) => setD((x) => ({ ...x, title: e.target.value }))} />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-bold text-muted">Colour</span>
            <div className="flex gap-2">
              {CHART_COLOURS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  aria-pressed={d.colour === c}
                  onClick={() => setD((x) => ({ ...x, colour: c }))}
                  className={`size-11 rounded-full border-4 ${d.colour === c ? 'border-ink' : 'border-white'}`}
                  style={{ background: SWATCH[c] }}
                />
              ))}
            </div>
          </div>
        </>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div className="flex flex-wrap gap-2">
        <Button variant="ink" caps={false} disabled={busy || !ready} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save chart'}
        </Button>
        <Button variant="ghost" caps={false} disabled={busy} onClick={onDone}>
          Cancel
        </Button>
        <span className="flex-1" />
        {chart &&
          (confirm ? (
            <Button variant="ghost" caps={false} disabled={busy} className="text-coral-shadow" onClick={() => void remove()}>
              Yes, delete it
            </Button>
          ) : (
            <Button variant="ghost" caps={false} disabled={busy} onClick={() => setConfirm(true)}>
              Delete
            </Button>
          ))}
      </div>
      {!chart && <p className="text-xs text-muted">Saving counts the last 12 weeks of reports from this form; it takes a few seconds. After that it keeps up as reports come in.</p>}
    </div>
  );
}

export function ChartsPanel({ orgId, uid, charts, onClose }: { orgId: string; uid: string; charts: ChartDoc[]; onClose: () => void }) {
  const [editing, setEditing] = useState<string | 'new' | null>(charts.length === 0 ? 'new' : null);
  const shown = charts.slice().sort((a, b) => a.title.localeCompare(b.title));
  return (
    <aside className="flex h-full w-[420px] max-w-full shrink-0 flex-col gap-4 overflow-y-auto border-l-2 border-card-line bg-white p-5" aria-label="Charts">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-black">Your charts</h2>
        <button type="button" onClick={onClose} className="min-h-11 rounded-btn border-2 border-card-line px-3 font-black">
          Close
        </button>
      </div>
      <p className="text-sm text-muted">Make charts from your own forms, like near misses per week or days since an incident. They take turns in the big tile and on the slides, and each TV can leave any out.</p>
      {editing === 'new' ? (
        <ChartEditor orgId={orgId} uid={uid} chart={null} onDone={() => setEditing(null)} />
      ) : (
        <Button caps={false} disabled={charts.length >= MAX_CHARTS} onClick={() => setEditing('new')}>
          {charts.length >= MAX_CHARTS ? `Up to ${MAX_CHARTS} charts` : '+ New chart'}
        </Button>
      )}
      <ul className="flex flex-col gap-2">
        {shown.map((c) => (
          <li key={c.id}>
            {editing === c.id ? (
              <ChartEditor orgId={orgId} uid={uid} chart={c} onDone={() => setEditing(null)} />
            ) : (
              <button type="button" onClick={() => setEditing(c.id)} className="flex w-full items-center gap-3 rounded-card border-2 border-card-line bg-cream p-3 text-left">
                <span className="size-4 shrink-0 rounded-full" style={{ background: SWATCH[c.colour] }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-black">{c.title}</span>
                  <span className="block truncate text-sm text-muted">
                    {c.fieldLabel} · {CHART_KIND_LABEL[c.kind]}
                    {c.answer ? `: “${c.answer}”` : ''}
                  </span>
                </span>
                <span className="text-sm font-black text-muted">{c.stats ? 'Edit' : 'Counting…'}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </aside>
  );
}
