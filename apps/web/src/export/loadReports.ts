import { collection, documentId, getDocs, query, where, Timestamp } from 'firebase/firestore';
import { getBlob, getDownloadURL, ref } from 'firebase/storage';
import {
  byDayThenSent,
  captureWindow,
  dayInRange,
  paths,
  reviewSchema,
  submissionSchema,
  taskSchema,
  type ExportReport,
  type ExportReview,
  type Project,
  type Role,
  type TaskTemplate,
  type Zone,
} from '@site-streak/shared';
import { db, storage } from '../lib/firebase';
import { getPhoto } from '../report/photoStore';

// Gathers the reports for an export (docs/PLAN.md item 13), straight from what the rules already
// let managers read: the reports sent in the time window, their tasks (for the project and day)
// and their reviews. A month for a small company is a few thousand reads, well inside the free tier.

export type ExportFilter = {
  /** The projects this person may export, narrowed to the ones they ticked. */
  projectIds: string[];
  /** The forms they ticked; null: every form. */
  formIds: string[] | null;
  from: string;
  to: string;
};

export type Lookups = {
  projects: (Project & { id: string })[];
  zones: (Zone & { id: string })[];
  forms: (TaskTemplate & { id: string })[];
  /** Everyone in the company, and people who have left. */
  people: Map<string, { name: string; role: Role | null }>;
};

/** Firestore takes up to 30 ids in one `in` query. */
function chunks<T>(items: T[], size = 30): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export async function loadReports(orgId: string, filter: ExportFilter, look: Lookups): Promise<ExportReport[]> {
  const window = captureWindow(filter.from, filter.to);
  const sent = await getDocs(
    query(
      collection(db, paths.submissions(orgId)),
      where('capturedAt', '>=', Timestamp.fromMillis(window.start)),
      where('capturedAt', '<', Timestamp.fromMillis(window.end)),
    ),
  );
  const subs = sent.docs
    .map((d) => ({ id: d.id, parsed: submissionSchema.safeParse(d.data()) }))
    .flatMap((s) => (s.parsed.success ? [{ id: s.id, ...s.parsed.data }] : []))
    .filter((s) => filter.formIds === null || filter.formIds.includes(s.templateId ?? ''));
  if (subs.length === 0) return [];

  // Their tasks: which project and day each report is for.
  const tasks = new Map<string, ReturnType<typeof taskSchema.parse>>();
  for (const ids of chunks(subs.map((s) => s.taskId))) {
    const snap = await getDocs(query(collection(db, paths.tasks(orgId)), where(documentId(), 'in', ids)));
    for (const d of snap.docs) {
      const t = taskSchema.safeParse(d.data());
      if (t.success) tasks.set(d.id, t.data);
    }
  }
  const forms = new Map(look.forms.map((f) => [f.id, f]));
  const kept = subs.filter((s) => {
    const t = tasks.get(s.taskId);
    if (!t || !filter.projectIds.includes(t.projectId) || !dayInRange(t.date, filter.from, filter.to)) return false;
    // Lessons are training records, exported on their own.
    return forms.get(s.templateId ?? '')?.category !== 'lesson';
  });

  // Their reviews.
  const reviews = new Map<string, ExportReview[]>();
  for (const ids of chunks(kept.map((s) => s.id))) {
    const snap = await getDocs(query(collection(db, paths.reviews(orgId)), where('submissionId', 'in', ids)));
    for (const d of snap.docs) {
      const r = reviewSchema.safeParse(d.data());
      if (!r.success) continue;
      const list = reviews.get(r.data.submissionId) ?? [];
      list.push({ stars: r.data.stars, by: look.people.get(r.data.reviewerId)?.name ?? 'Someone', comment: r.data.comment, at: r.data.createdAt.toMillis(), crossSite: r.data.crossSite });
      reviews.set(r.data.submissionId, list);
    }
  }

  const projects = new Map(look.projects.map((p) => [p.id, p]));
  const zones = new Map(look.zones.map((z) => [z.id, z]));
  return kept
    .map((s): ExportReport => {
      const t = tasks.get(s.taskId)!;
      const form = s.templateId ? forms.get(s.templateId) : undefined;
      const project = projects.get(t.projectId);
      return {
        id: s.id,
        formId: s.templateId,
        form: form ? { name: form.name, category: form.category, standardRef: form.standardRef, fields: form.fields } : null,
        title: t.title,
        day: t.date,
        dueAt: t.dueAt?.toMillis() ?? null,
        capturedAt: s.capturedAt.toMillis(),
        syncedAt: s.syncedAt.toMillis(),
        timezone: project?.timezone ?? 'UTC',
        projectId: t.projectId,
        project: project?.name ?? 'Project',
        zone: s.zoneId ? (zones.get(s.zoneId)?.name ?? null) : null,
        author: look.people.get(s.authorId) ?? { name: 'Someone', role: null },
        gps: s.gps,
        answers: s.answers,
        photos: s.photos.map((p) => ({ id: p.id, fieldId: p.fieldId, storagePath: p.storagePath, capturedAt: p.capturedAt.toMillis(), gps: p.gps })),
        reviews: reviews.get(s.id) ?? [],
      };
    })
    .sort(byDayThenSent);
}

/** A link that opens the photo (for spreadsheets). Empty if it can't be had (not uploaded yet). */
export async function photoLink(storagePath: string): Promise<string> {
  try {
    return await getDownloadURL(ref(storage, storagePath));
  } catch {
    return '';
  }
}

/** The photo itself (for PDFs): from Storage, or from this phone if it hasn't finished uploading. */
export async function photoBytes(photo: { id: string; storagePath: string }): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await (await getBlob(ref(storage, photo.storagePath))).arrayBuffer());
  } catch {
    const stored = await getPhoto(photo.id).catch(() => undefined);
    return stored && stored.blob.size > 0 ? new Uint8Array(await stored.blob.arrayBuffer()) : null;
  }
}
