import { collection, query, where } from 'firebase/firestore';
import { paths, ROLE_LABEL, taskTemplateSchema, templateBodySchema, type TemplateBody } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useQueryData } from '../data/useFirestore';
import { Button } from '../ui/Button';

/** A construction manager's own lessons, on their Assign tab: make a new one or change one. */
export function MyLessons({ orgId, uid, onEdit }: { orgId: string; uid: string; onEdit: (id: string | null, body: TemplateBody | null) => void }) {
  const q = query(collection(db, paths.taskTemplates(orgId)), where('createdById', '==', uid));
  const { data } = useQueryData(q, `${orgId}/lessons/${uid}`, taskTemplateSchema);
  const lessons = data.filter((f) => f.lesson && !f.deleted);
  return (
    <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
      <h2 className="text-lg font-black">Your lessons</h2>
      <p className="text-sm text-muted">A video and a quiz that lands on people’s paths, marked automatically. Assign it here like any task, or set it to repeat.</p>
      {lessons.map((f) => (
        <button
          key={f.id}
          type="button"
          onClick={() => onEdit(f.id, templateBodySchema.parse(f))}
          className={`press flex flex-col items-start rounded-btn border-2 bg-cream px-4 py-3 text-left shadow-chunky-locked ${f.active ? 'border-card-line' : 'border-dashed border-locked-shadow opacity-70'}`}
        >
          <span className="font-black">
            {f.name}
            {!f.active && <span className="ml-2 text-sm font-bold text-muted">off</span>}
          </span>
          <span className="text-sm text-muted">
            {[f.role, ...f.alsoRoles].map((r) => ROLE_LABEL[r]).join(', ')} · {f.lesson!.questions.length} {f.lesson!.questions.length === 1 ? 'question' : 'questions'} · up to {f.xp} XP
          </span>
        </button>
      ))}
      <Button variant="ghost" caps={false} onClick={() => onEdit(null, null)}>
        + New lesson
      </Button>
    </section>
  );
}
