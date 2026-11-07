import { useState } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { paths, projectSchema, zoneSchema, type UserDoc } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useQueryData } from '../data/useFirestore';
import { ProjectProgress } from './ProjectProgress';

// The Progress tab, for project managers (their projects) and construction managers (every
// project): earned value for one project at a time, and its plan to edit.

export function ProgressScreen({ orgId, user }: { orgId: string; user: UserDoc }) {
  const { data: all, loading } = useQueryData(collection(db, paths.projects(orgId)), `${orgId}/projects`, projectSchema);
  const projects = user.role === 'constructionManager' ? all : all.filter((p) => user.projectIds.includes(p.id));
  const [picked, setPicked] = useState<string | null>(null);
  const project = projects.find((p) => p.id === picked) ?? projects[0];
  const { data: zones } = useQueryData(
    project ? query(collection(db, paths.zones(orgId)), where('projectId', '==', project.id)) : null,
    `zones/${orgId}/${project?.id}`,
    zoneSchema,
  );

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-5 pt-[max(16px,env(safe-area-inset-top))] pb-8">
      <h1 className="text-3xl font-black">Progress</h1>
      {loading ? (
        <p className="text-muted">Loading…</p>
      ) : !project ? (
        <p className="text-muted">You’re not on any projects yet.</p>
      ) : (
        <>
          {projects.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Project">
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={p.id === project.id}
                  onClick={() => setPicked(p.id)}
                  className={`min-h-11 shrink-0 rounded-full border-2 px-4 font-black ${p.id === project.id ? 'border-ink bg-ink text-white' : 'border-card-line bg-white text-muted'}`}
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}
          <h2 className="text-xl font-black">{project.name}</h2>
          <ProjectProgress key={project.id} orgId={orgId} projectId={project.id} projectName={project.name} timezone={project.timezone} zones={zones} />
        </>
      )}
    </div>
  );
}
