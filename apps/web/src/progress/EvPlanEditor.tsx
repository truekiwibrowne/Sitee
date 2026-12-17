import { useRef, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import {
  COMMON_CURRENCIES,
  evPlanSchema,
  localDateIn,
  mergeProcoreBudget,
  needsDates,
  paths,
  procoreConnectionSchema,
  plannedShare,
  plannedValue,
  planSpan,
  totalBudget,
  withPackageIds,
  type EvPlanInput,
  type ProcoreBudget,
  type ProcoreChange,
  type WorkPackage,
} from '@site-streak/shared';
import { functions } from '../lib/firebase';
import { useDocData } from '../data/useFirestore';
import { messageOf } from '../admin/api';
import { Button } from '../ui/Button';
import { ErrorNote, inputClass, TextField } from '../ui/Field';
import { downloadEvPlan, readEvPlan } from './evPlanExcel';
import { AiPromptHelp } from '../ui/AiPromptHelp';
import { DateField } from '../ui/DateField';

// A project's earned value plan (docs/EARNED_VALUE.md): its work packages, each with a budget
// and planned dates. Each change is saved by the saveEvPlan Cloud Function, which checks it; an
// Excel upload or a Procore import is a draft until saved. Only admins, construction managers
// and the project's project managers see this (it holds money).

const saveEvPlan = httpsCallable<EvPlanInput, { packages: number }>(functions, 'saveEvPlan');
const procoreBudget = httpsCallable<{ projectId: string }, ProcoreBudget>(functions, 'procoreBudget');

/** What the last Procore import changed, to check before saving. */
type FromProcore = { added: string[]; changed: ProcoreChange[]; gone: string[]; skipped: number; datesFromProcore: boolean; currency: string | null };

const newId = () => `wp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const pct = (share: number) => `${Math.round(share * 100)}%`;

/** Money in the plan's currency, without cents. */
export function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString()}`;
  }
}

type Zone = { id: string; name: string };
type Draft = { currency: string; packages: WorkPackage[] };

function PackageForm({ initial, zones, onSave, onCancel, onRemove }: { initial: WorkPackage; zones: Zone[]; onSave: (p: WorkPackage) => void; onCancel: () => void; onRemove?: () => void }) {
  const [p, setP] = useState(initial);
  const [error, setError] = useState('');
  const set = (patch: Partial<WorkPackage>) => setP({ ...p, ...patch });
  function save() {
    if (!p.code.trim() || !p.name.trim()) return setError('Give it a code and a name.');
    if (!(p.budget > 0)) return setError('The budget should be above 0.');
    if (!p.start || !p.finish) return setError('Pick the planned start and finish.');
    if (p.finish < p.start) return setError('It can’t finish before it starts.');
    onSave({ ...p, code: p.code.trim(), name: p.name.trim() });
  }
  return (
    <div className="flex flex-col gap-3 rounded-card border-2 border-yellow bg-white p-4">
      <div className="grid grid-cols-[6rem_1fr] gap-2">
        <TextField label="Code" value={p.code} maxLength={20} onChange={(e) => set({ code: e.target.value })} />
        <TextField label="Work package" value={p.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
      </div>
      <TextField label="Budget" type="number" inputMode="decimal" min={0} value={p.budget || ''} onChange={(e) => set({ budget: Number(e.target.value) })} />
      <div className="grid grid-cols-2 gap-2">
        <DateField label="Planned start" className="col-span-2" value={p.start} onChange={(start) => set({ start })} />
        <DateField label="Planned finish" className="col-span-2" value={p.finish} onChange={(finish) => set({ finish })} />
      </div>
      {zones.length > 0 && (
        <label className="flex flex-col gap-1.5 text-sm">
          Zone (optional)
          <select className={inputClass} value={p.zoneId ?? ''} onChange={(e) => set({ zoneId: e.target.value || null })}>
            <option value="">Whole project</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div className="flex gap-2">
        <Button variant="ink" className="flex-1" onClick={save}>
          Done
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {onRemove && (
        <button type="button" onClick={onRemove} className="min-h-11 font-bold text-coral-shadow underline">
          Remove this package
        </button>
      )}
    </div>
  );
}

/** `onDone`: a way back to the earned value view, offered once nothing is left unsaved. */
export function EvPlanEditor({
  orgId,
  projectId,
  projectName,
  timezone,
  zones,
  onDone,
}: {
  orgId: string;
  projectId: string;
  projectName: string;
  timezone: string;
  zones: Zone[];
  onDone?: () => void;
}) {
  const { data: saved, loading } = useDocData(`${paths.evPlans(orgId)}/${projectId}`, evPlanSchema);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fromProcore, setFromProcore] = useState<FromProcore | null>(null);
  const file = useRef<HTMLInputElement>(null);
  // Only matched projects can bring their budget in from Procore.
  const { data: procore } = useDocData(`${paths.connections(orgId)}/procore`, procoreConnectionSchema);
  const onProcore = !!procore?.projects[projectId];

  if (loading) return <p className="text-muted">Loading the plan…</p>;
  const current: Draft = draft ?? { currency: saved?.currency ?? 'UGX', packages: saved?.packages ?? [] };
  const changed = draft !== null;
  const today = localDateIn(timezone);
  const budget = totalBudget(current.packages);
  // Packages from Procore without dates count once they have them.
  const dated = current.packages.filter((p) => !needsDates(p));
  const undated = current.packages.filter(needsDates);
  const span = planSpan(dated);
  const update = (next: Draft) => {
    setDraft(next);
    setNote(null);
    setFromProcore(null);
  };

  async function importFromProcore() {
    setProblems([]);
    setNote(null);
    setBusy(true);
    try {
      const { data } = await procoreBudget({ projectId });
      const merged = mergeProcoreBudget(current.packages, data.packages, newId);
      const next = { currency: data.currency ?? current.currency, packages: merged.packages };
      // Nothing new (not even a link to a cost code): no draft to save.
      if (JSON.stringify(next) !== JSON.stringify(current)) update(next);
      setFromProcore({ ...merged, skipped: data.skipped, datesFromProcore: data.datesFromProcore, currency: data.currency && data.currency !== current.currency ? data.currency : null });
    } catch (err) {
      setProblems([messageOf(err)]);
    } finally {
      setBusy(false);
    }
  }

  async function upload(f: File | undefined) {
    if (!f) return;
    setProblems([]);
    const { packages, problems } = await readEvPlan(f, zones);
    if (file.current) file.current.value = '';
    if (problems.length) return setProblems(problems);
    // A whole sheet replaces the plan, so it waits for a look and "Save the plan".
    update({ ...current, packages: withPackageIds(packages, current.packages, newId) });
    setNote(`Read ${packages.length} work packages from the sheet. Check them, then Save the plan: they aren’t saved yet.`);
  }

  /**
   * Saves the plan as it is in `next`. Each package added, changed or removed saves straight
   * away, so nothing is lost by leaving. If saving fails, the change stays here with Save and
   * Undo, rather than vanishing.
   */
  async function persist(next: Draft, done: string) {
    setDraft(next);
    setNote(null);
    setProblems([]);
    const missing = next.packages.filter(needsDates);
    if (missing.length) {
      // It can't be saved yet; it stays here as a draft.
      setNote(`${missing.length === 1 ? '1 package still needs' : `${missing.length} packages still need`} planned dates. The plan saves once every package has them.`);
      return;
    }
    setFromProcore(null);
    setBusy(true);
    try {
      await saveEvPlan({ projectId, currency: next.currency, packages: next.packages });
      setDraft(null);
      setNote(done);
    } catch (err) {
      setProblems([messageOf(err)]);
    } finally {
      setBusy(false);
    }
  }
  const save = () => persist(current, `Plan saved: ${current.packages.length} work ${current.packages.length === 1 ? 'package' : 'packages'}.`);
  const label = (p: WorkPackage) => `${p.code} ${p.name}`;

  const zoneName = (id: string | null) => zones.find((z) => z.id === id)?.name;
  const blank: WorkPackage = { id: newId(), code: '', name: '', budget: 0, start: today, finish: today, zoneId: null, procoreCostCodeId: null };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Split the job into work packages, each with a budget and planned dates. Planned value spreads each budget evenly between its dates; weekly progress reports then show whether
        the project is ahead or behind. Only admins, construction managers and this project’s project managers see these amounts.
      </p>

      <div className="grid grid-cols-2 gap-2 rounded-card border-2 border-card-line bg-white p-4 sm:grid-cols-4">
        <div>
          <span className="block text-sm text-muted">Budget</span>
          <span className="font-black">{money(budget, current.currency)}</span>
        </div>
        <div>
          <span className="block text-sm text-muted">Planned by today</span>
          <span className="font-black">{budget && !undated.length ? pct(plannedValue(dated, today) / budget) : '–'}</span>
        </div>
        <div>
          <span className="block text-sm text-muted">Runs</span>
          <span className="font-black">{span ? `${span.start} → ${span.finish}` : '–'}</span>
        </div>
        <label className="flex flex-col text-sm text-muted">
          Currency
          <select className={`${inputClass} mt-0.5`} value={current.currency} disabled={busy} onChange={(e) => void persist({ ...current, currency: e.target.value }, `Saved: amounts are in ${e.target.value}.`)}>
            {[...new Set([current.currency, ...COMMON_CURRENCIES])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </div>

      {problems.length > 0 && (
        <ErrorNote>
          <span className="block font-black">{problems.length > 1 ? 'Fix these, then try again:' : 'That didn’t work:'}</span>
          <span className="mt-1 flex flex-col gap-1">
            {problems.map((p) => (
              <span key={p}>• {p}</span>
            ))}
          </span>
        </ErrorNote>
      )}
      {(note || busy) && (
        <p role="status" className="rounded-card bg-white px-4 py-3 font-bold">
          {busy ? 'Working…' : note}
        </p>
      )}
      {fromProcore && !busy && <ProcoreSummary from={fromProcore} undated={undated.length} currency={current.currency} />}
      {changed && !busy && (
        <div className="flex gap-2">
          <Button variant="ink" className="flex-1" disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save the plan'}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setDraft(null);
              setNote(null);
              setProblems([]);
              setFromProcore(null);
            }}
          >
            Undo changes
          </Button>
        </div>
      )}
      {current.packages.length === 0 && editing !== 'new' && <p className="text-muted">No work packages yet. Add them one by one, or fill in the Excel template.</p>}
      <ul className="flex flex-col gap-2">
        {current.packages.map((p, i) =>
          editing === p.id ? (
            <li key={p.id}>
              <PackageForm
                initial={p}
                zones={zones}
                onCancel={() => setEditing(null)}
                onSave={(next) => {
                  setEditing(null);
                  void persist({ ...current, packages: current.packages.map((q, j) => (j === i ? next : q)) }, `Saved ${label(next)}.`);
                }}
                onRemove={() => {
                  setEditing(null);
                  void persist({ ...current, packages: current.packages.filter((_, j) => j !== i) }, `Removed ${label(p)}.`);
                }}
              />
            </li>
          ) : (
            <li key={p.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(p.id)}
                className="press flex w-full flex-col gap-0.5 rounded-card border-2 border-card-line bg-white px-4 py-3 text-left shadow-chunky-locked"
              >
                <span className="flex justify-between gap-3">
                  <span className="font-black">
                    <span className="text-muted">{p.code}</span> {p.name}
                  </span>
                  <span className="shrink-0 font-black">{money(p.budget, current.currency)}</span>
                </span>
                <span className="text-sm text-muted">
                  {needsDates(p) ? (
                    <span className="font-bold text-coral-shadow">Needs planned dates: tap to add them</span>
                  ) : (
                    `${p.start} → ${p.finish} · ${pct(plannedShare(p, today))} planned by today`
                  )}
                  {zoneName(p.zoneId) ? ` · ${zoneName(p.zoneId)}` : ''}
                  {p.procoreCostCodeId ? ' · from Procore' : ''}
                </span>
              </button>
            </li>
          ),
        )}
      </ul>
      {editing === 'new' ? (
        <PackageForm
          initial={blank}
          zones={zones}
          onCancel={() => setEditing(null)}
          onSave={(p) => {
            setEditing(null);
            void persist({ ...current, packages: [...current.packages, p] }, `Added ${label(p)}.`);
          }}
        />
      ) : (
        <Button variant="ghost" caps={false} disabled={busy} onClick={() => setEditing('new')}>
          + Add a work package
        </Button>
      )}

      <div className="flex flex-wrap gap-x-4">
        {onProcore && (
          <button type="button" disabled={busy} onClick={() => void importFromProcore()} className="min-h-11 text-sm font-bold text-muted underline">
            {current.packages.some((p) => p.procoreCostCodeId) ? 'Update from Procore' : 'Import from Procore'}
          </button>
        )}
        <button type="button" onClick={() => void downloadEvPlan(projectName, current.currency, current.packages, zones)} className="min-h-11 text-sm font-bold text-muted underline">
          {current.packages.length ? 'Download as Excel' : 'Download the Excel template'}
        </button>
        <button type="button" onClick={() => file.current?.click()} className="min-h-11 text-sm font-bold text-muted underline">
          Upload from Excel
        </button>
        <input ref={file} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
      </div>
      <AiPromptHelp kind="workPackages" currency={current.currency} />

      {!changed && onDone && current.packages.length > 0 && (
        <Button variant="ghost" onClick={onDone}>
          Back to progress
        </Button>
      )}
    </div>
  );
}

/** What an import from Procore changed, as a draft to check before saving. */
function ProcoreSummary({ from, undated, currency }: { from: FromProcore; undated: number; currency: string }) {
  const nothing = !from.added.length && !from.changed.length && !from.currency;
  return (
    <div className="flex flex-col gap-1.5 rounded-card border-2 border-teal bg-white px-4 py-3 text-sm">
      <span className="font-black">{nothing ? 'Already the same as Procore’s budget.' : 'From Procore’s budget. Check it, then Save the plan: it isn’t saved yet.'}</span>
      {from.currency && <span>Amounts are in {from.currency}, as in Procore.</span>}
      {from.added.length > 0 && <span>Added: {from.added.join(', ')}.</span>}
      {from.changed.map((c) => (
        <span key={c.id}>
          {c.label}: {c.budget ? `${money(c.budget[0], currency)} → ${money(c.budget[1], currency)}` : ''}
          {c.budget && c.dates ? '; ' : ''}
          {c.dates ? `${c.dates[0]} becomes ${c.dates[1]}` : ''}.
        </span>
      ))}
      {from.gone.length > 0 && <span>No longer in Procore’s budget (kept here; remove them if they’re finished with): {from.gone.join(', ')}.</span>}
      {from.skipped > 0 && <span className="text-muted">{from.skipped === 1 ? '1 cost code has' : `${from.skipped} cost codes have`} no budget in Procore, so {from.skipped === 1 ? 'it was' : 'they were'} left out.</span>}
      {undated > 0 && (
        <span className="font-bold text-coral-shadow">
          {undated === 1 ? '1 package needs' : `${undated} packages need`} planned dates{from.datesFromProcore ? '' : ' (Procore’s budget has no forecast dates for them)'}: tap each to add them.
        </span>
      )}
      <span className="text-muted">Codes, names and zones you change here stay as you set them; budgets follow Procore each time you update.</span>
    </div>
  );
}
