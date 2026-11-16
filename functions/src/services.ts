import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { SERVICE_FIELD_LABEL, SERVICES_PATH, STARTER_SERVICES, secretInFields, staffServiceInputSchema, type ServiceFields, type StaffServiceInput } from '@site-streak/shared';

// The back-of-house Accounts page (docs/BACK_OF_HOUSE.md): the outside services Site Streak runs
// on and the login used for each. Entries live in ops/services/list, which staff read and only
// this function writes (firestore.rules: ops/** is read-only to everyone).
//
// Never passwords, keys, tokens or recovery codes: anything that obviously looks like one is
// turned away.

function checkNoSecrets(fields: ServiceFields) {
  const found = secretInFields(fields);
  if (found) {
    throw new HttpsError(
      'invalid-argument',
      `“${SERVICE_FIELD_LABEL[found.field]}” looks like it holds ${found.what}. Don’t store passwords, keys, tokens or recovery codes here: keep them in a password manager.`,
    );
  }
}

export async function staffServiceFor(staffUid: string, input: StaffServiceInput) {
  const db = getFirestore();
  const list = db.collection(SERVICES_PATH);
  const now = Timestamp.now();

  if (input.action === 'delete') {
    await list.doc(input.id).delete();
    return { id: input.id };
  }

  if (input.action === 'addStarters') {
    // Only the starters not there already, so nothing filled in is overwritten.
    return db.runTransaction(async (tx) => {
      const snaps = await tx.getAll(...STARTER_SERVICES.map((s) => list.doc(s.id)));
      const missing = STARTER_SERVICES.filter((_, i) => !snaps[i]!.exists);
      for (const s of missing) tx.create(list.doc(s.id), { ...s.fields, createdAt: now, updatedAt: now, updatedBy: staffUid });
      return { added: missing.length };
    });
  }

  checkNoSecrets(input.fields);
  if (!input.id) {
    const ref = await list.add({ ...input.fields, createdAt: now, updatedAt: now, updatedBy: staffUid });
    return { id: ref.id };
  }
  const ref = list.doc(input.id);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'That entry has been removed.');
    tx.update(ref, { ...input.fields, updatedAt: now, updatedBy: staffUid });
  });
  return { id: input.id };
}

export const staffService = onCall(async (request) => {
  if (request.auth?.token.staff !== true) throw new HttpsError('permission-denied', 'Staff only.');
  const input = staffServiceInputSchema.safeParse(request.data);
  if (!input.success) throw new HttpsError('invalid-argument', input.error.issues[0]?.message ?? 'That isn’t an account change.');
  return staffServiceFor(request.auth.uid, input.data);
});
