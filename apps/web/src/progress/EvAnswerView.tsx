import { collection, limit, query, where } from 'firebase/firestore';
import { EV_FLAG_LABEL, evPlanSchema, evSnapshotSchema, paths, type EvAnswer } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';

// An "Earned value" answer, read back in history and reviews: each package's % against last
// time and the plan, with the flags and notes. From the report's snapshot when there is one;
// otherwise from the plan's package names. No money here.

/** SPI in words: within 2% of the plan counts as on plan. */
export function scheduleWords(spi: number) {
  if (spi >= 1.02) return `ahead of plan (SPI ${spi.toFixed(2)})`;
  if (spi >= 0.98) return `on plan (SPI ${spi.toFixed(2)})`;
  return `behind plan (SPI ${spi.toFixed(2)})`;
}

export function EvAnswerView({ orgId, projectId, submissionId, answer }: { orgId: string; projectId: string; submissionId: string; answer: EvAnswer }) {
  const { data: snaps } = useQueryData(
    query(collection(db, paths.evSnapshots(orgId, projectId)), where('submissionId', '==', submissionId), limit(1)),
    `evsnap/${orgId}/${projectId}/${submissionId}`,
    evSnapshotSchema,
  );
  const snap = snaps[0];
  const { data: plan } = useDocData(snap ? null : `${paths.evPlans(orgId)}/${projectId}`, evPlanSchema);

  if (snap) {
    const pct = snap.bac > 0 ? Math.round((snap.ev / snap.bac) * 100) : 0;
    const planned = snap.bac > 0 ? Math.round((snap.pv / snap.bac) * 100) : 0;
    return (
      <div className="flex flex-col gap-2">
        <p className="font-black">
          {pct}% done overall · the plan said {planned}% by {snap.date}
          {snap.spi !== null && (
            <span className={snap.spi < 0.95 ? 'text-coral-shadow' : 'text-teal-shadow'}>
              {' '}
              · {scheduleWords(snap.spi)}
            </span>
          )}
        </p>
        <ul className="flex flex-col gap-1.5">
          {snap.packages.map((p) => (
            <li key={p.id} className="rounded-btn border-2 border-card-line px-3 py-2">
              <span className="flex justify-between gap-2">
                <span className="font-bold">
                  <span className="text-muted">{p.code}</span> {p.name}
                </span>
                <span className="shrink-0 font-black">{p.pct}%</span>
              </span>
              <span className="block text-sm text-muted">
                Was {p.previousPct}% · planned {Math.round(p.plannedPct)}%
              </span>
              {p.flags.map((f) => (
                <span key={f} className={`mt-1 mr-1 inline-block rounded-full px-2 py-0.5 text-xs font-black ${f === 'notReported' ? 'bg-cream text-muted' : 'bg-coral/20 text-coral-shadow'}`}>
                  {EV_FLAG_LABEL[f]}
                </span>
              ))}
              {p.note && <span className="mt-1 block text-sm">“{p.note}”</span>}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const names = new Map((plan?.packages ?? []).map((p) => [p.id, `${p.code} ${p.name}`]));
  const entries = Object.entries(answer);
  return (
    <ul className="flex flex-col gap-1">
      {entries.map(([id, a]) => (
        <li key={id} className="flex justify-between gap-2">
          <span>
            {names.get(id) ?? 'Work package'}
            {a.note && <span className="block text-sm text-muted">“{a.note}”</span>}
          </span>
          <span className="font-black">{a.pct}%</span>
        </li>
      ))}
    </ul>
  );
}
