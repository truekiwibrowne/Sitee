import { deleteField, doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { fieldIdFor, paths, type TemplateBody } from '@site-streak/shared';
import { db } from '../lib/firebase';

// Writing forms (task templates): the form builder saves one, an Excel upload can save many.
// Both write the same document. Admins write these directly (firestore.rules, taskTemplates).

let made = 0;

/** A new form's id from its name, unique even for many made in the same millisecond. */
export function newFormId(name: string): string {
  made += 1;
  return `${fieldIdFor(name, []).toLowerCase()}-${Date.now().toString(36)}${made.toString(36)}`;
}

/** What's written for a form, given a body that has passed templateBodySchema. */
function formDoc(body: TemplateBody, isNew: boolean) {
  return {
    ...body,
    // Clearing the reference must remove the old one (merge keeps fields that aren't sent).
    standardRef: body.standardRef ?? deleteField(),
    // A starter re-added after being deleted reuses its id.
    deleted: false,
    ...(isNew ? { createdAt: serverTimestamp() } : {}),
  };
}

/** Saves one form; a new one without an id gets one from its name. */
export async function saveForm(orgId: string, formId: string | null, body: TemplateBody, isNew: boolean): Promise<void> {
  await setDoc(doc(db, paths.taskTemplates(orgId), formId ?? newFormId(body.name)), formDoc(body, isNew), { merge: true });
}

/** Saves forms from an upload, all as new forms, in one go (all or none). */
export async function saveNewForms(orgId: string, forms: TemplateBody[]): Promise<void> {
  const batch = writeBatch(db);
  for (const body of forms) batch.set(doc(db, paths.taskTemplates(orgId), newFormId(body.name)), formDoc(body, true), { merge: true });
  await batch.commit();
}
