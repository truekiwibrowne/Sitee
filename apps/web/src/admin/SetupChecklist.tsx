import { collection, doc, limit, query, updateDoc, where } from 'firebase/firestore';
import { inviteSchema, orgSchema, paths, projectSchema, setupSteps, showSetup, taskSchema, userSchema, zoneSchema, type SetupStepId } from '@site-streak/shared';
import { useDocData, useQueryData } from '../data/useFirestore';
import { db } from '../lib/firebase';
import { Clip } from '../ui/Clip';
import { ChevronIcon } from '../ui/Icons';

/**
 * "Get set up": the new admin's four steps, at the top of the Company tab (packages/shared/src/setup.ts).
 * Each step opens the real screen and ticks itself off when it's really done. Goes away when all
 * four are done, or when hidden.
 */
export function SetupChecklist({ orgId, onGo }: { orgId: string; onGo: (step: SetupStepId) => void }) {
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  const { data: projects, loading: l1 } = useQueryData(collection(db, paths.projects(orgId)), `${orgId}/projects`, projectSchema);
  const { data: zones, loading: l2 } = useQueryData(collection(db, paths.zones(orgId)), `${orgId}/zones`, zoneSchema);
  // A couple of documents at most each: enough to know whether there's anyone or anything yet.
  const { data: people, loading: l3 } = useQueryData(query(collection(db, paths.users(orgId)), limit(2)), `${orgId}/users/setup`, userSchema);
  const { data: invites, loading: l4 } = useQueryData(query(collection(db, 'invites'), where('orgId', '==', orgId), limit(1)), `${orgId}/invites/setup`, inviteSchema);
  const { data: tasks, loading: l5 } = useQueryData(query(collection(db, paths.tasks(orgId)), limit(1)), `${orgId}/tasks/setup`, taskSchema);
  if (!org || l1 || l2 || l3 || l4 || l5) return null;

  const state = {
    projectWithZone: projects.some((p) => zones.some((z) => z.projectId === p.id)),
    formsSeen: org.setup.forms === true,
    invited: people.length > 1 || invites.length > 0,
    assigned: tasks.length > 0,
    hidden: org.setup.hidden === true,
    solo: org.solo,
    demo: org.demo,
  };
  if (!showSetup(state)) return null;
  const steps = setupSteps(state);
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);

  return (
    <section aria-labelledby="setup-title" className="flex flex-col gap-3 rounded-card border-2 border-yellow bg-white p-4">
      <div className="flex items-center gap-3">
        <Clip size={56} />
        <div className="flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="setup-title" className="text-lg font-black">
              Get set up
            </h2>
            <span className="text-sm font-bold text-muted">
              {done} of {steps.length}
            </span>
          </div>
          <p className="text-[15px] leading-snug">
            {done === 0 ? 'Welcome! Four steps and your team is ready to go.' : `Nice work. Next: ${next!.title.toLowerCase()}.`}
          </p>
        </div>
      </div>
      <ol className="flex flex-col gap-2">
        {steps.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onGo(s.id)}
              className={`press flex min-h-14 w-full items-center gap-3 rounded-card border-2 px-3 py-2.5 text-left ${s.done ? 'border-card-line bg-cream' : 'border-card-line bg-white shadow-chunky-locked'}`}
            >
              <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full border-2 font-black ${s.done ? 'border-teal bg-teal text-white' : 'border-card-line text-transparent'}`}>
                ✓
              </span>
              <span className="flex-1">
                <span className={`block font-black ${s.done ? 'text-muted line-through' : ''}`}>{s.title}</span>
                {!s.done && <span className="block text-sm text-muted">{s.hint}</span>}
                <span className="sr-only">{s.done ? ', done' : ', to do'}</span>
              </span>
              <ChevronIcon className="shrink-0 text-muted" />
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() => void updateDoc(doc(db, paths.org(orgId)), { 'setup.hidden': true }).catch(console.error)}
        className="min-h-11 self-end px-2 text-sm font-black text-muted"
      >
        Hide this list
      </button>
    </section>
  );
}

/** The admin opened the Forms tab: that step's done. */
export function markFormsSeen(orgId: string) {
  void updateDoc(doc(db, paths.org(orgId)), { 'setup.forms': true }).catch(console.error);
}
