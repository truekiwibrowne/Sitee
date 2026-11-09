import { useEffect, useState } from 'react';
import { collection, limit, orderBy, query } from 'firebase/firestore';
import { EV_JUMP_POINTS, EV_NOTE_MAX, evMissingNotes, evPlanSchema, evSnapshotSchema, localDateIn, paths, plannedShare, type EvAnswer } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';
import { inputClass } from '../ui/Field';

// The "Earned value" question in a report (docs/EARNED_VALUE.md): % complete for each work
// package in the project's plan, starting from the last report's figures. A % that goes down
// needs a note. Only %s are saved with the report; the server works out the money.

const today = () => localDateIn(Intl.DateTimeFormat().resolvedOptions().timeZone);

/** The last report's % per package, from the project's newest snapshot. */
export function useLastPercents(orgId: string, projectId: string) {
  const { data, loading } = useQueryData(
    query(collection(db, paths.evSnapshots(orgId, projectId)), orderBy('date', 'desc'), limit(1)),
    `evlast/${orgId}/${projectId}`,
    evSnapshotSchema,
  );
  const last = data[0];
  return { loading, date: last?.date ?? null, previous: Object.fromEntries((last?.packages ?? []).map((p) => [p.id, p.pct])) as Record<string, number> };
}

export function EvField({
  orgId,
  projectId,
  value,
  onChange,
  onBlocked,
}: {
  orgId: string;
  projectId: string;
  value: EvAnswer | null;
  onChange: (answer: EvAnswer) => void;
  /** True while a % went down without a note: the report can't be sent yet. */
  onBlocked: (blocked: boolean) => void;
}) {
  const { data: plan, loading } = useDocData(`${paths.evPlans(orgId)}/${projectId}`, evPlanSchema);
  const last = useLastPercents(orgId, projectId);
  const ready = !loading && !last.loading && !!plan;

  // Start from last report's figures, so only what moved needs changing.
  useEffect(() => {
    if (ready && !value) onChange(Object.fromEntries(plan.packages.map((p) => [p.id, { pct: last.previous[p.id] ?? 0 }])));
  }, [ready, value, plan, last.previous, onChange]);

  const blocked = value ? evMissingNotes(value, last.previous).length > 0 : false;
  useEffect(() => onBlocked(blocked), [blocked, onBlocked]);

  if (loading || last.loading) return <p className="text-muted">Loading the plan…</p>;
  if (!plan || plan.packages.length === 0) {
    return (
      <p className="text-muted">
        This project has no earned value plan yet, or you can’t see it. Plans are added by an admin, a construction manager or the project’s project manager.
      </p>
    );
  }

  const date = today();
  const set = (id: string, patch: { pct?: number; note?: string }) => {
    const current = value?.[id] ?? { pct: last.previous[id] ?? 0 };
    onChange({ ...value, [id]: { ...current, ...patch } });
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">
        % complete for each work package{last.date ? `, starting from the last report (${last.date})` : ''}. Change only what moved. A % that goes down needs a note.
      </p>
      {plan.packages.map((p) => {
        const before = last.previous[p.id] ?? 0;
        const pct = value?.[p.id]?.pct ?? before;
        const down = pct < before;
        const jump = pct - before > EV_JUMP_POINTS;
        return (
          <div key={p.id} className={`flex flex-col gap-2 rounded-btn border-2 px-3 py-2 ${down && !value?.[p.id]?.note?.trim() ? 'border-coral' : 'border-card-line'}`}>
            <div className="flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block font-black">
                  <span className="text-muted">{p.code}</span> {p.name}
                </span>
                <span className="block text-sm text-muted">
                  Planned by today {Math.round(plannedShare(p, date) * 100)}% · last report {before}%
                </span>
              </span>
              <label className="flex shrink-0 items-center gap-1 font-black">
                <PctInput label={`${p.code} ${p.name}, % complete`} value={pct} onChange={(n) => set(p.id, { pct: n })} />
                %
              </label>
            </div>
            {jump && !down && <p className="text-sm font-bold text-muted">Up {pct - before} points since last time: your reviewer will see that.</p>}
            {down && (
              <label className="flex flex-col gap-1 text-sm">
                Why did it go down from {before}%?
                <textarea
                  rows={2}
                  maxLength={EV_NOTE_MAX}
                  className={`${inputClass} py-2 text-base font-normal`}
                  value={value?.[p.id]?.note ?? ''}
                  onChange={(e) => set(p.id, { note: e.target.value })}
                  placeholder="e.g. Rework after the slab was rejected"
                />
              </label>
            )}
          </div>
        );
      })}
      {blocked && <p className="text-sm font-bold text-coral-shadow">Add a note for each % that went down.</p>}
    </div>
  );
}

/**
 * A whole-number % from 0 to 100. Typed as text so the box can be cleared while editing (an empty
 * box counts as 0 but stays empty until you leave it) and never shows a leading zero like "065".
 */
function PctInput({ label, value, onChange }: { label: string; value: number; onChange: (pct: number) => void }) {
  // What's being typed, while the box has focus; otherwise it shows the value.
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={3}
      aria-label={label}
      className={`${inputClass.replace('w-full', 'w-20')} text-right`}
      value={text ?? String(value)}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
        const n = digits === '' ? 0 : Math.min(100, Number(digits));
        setText(digits === '' ? '' : String(n));
        onChange(n);
      }}
      onBlur={() => setText(null)}
    />
  );
}
