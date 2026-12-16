import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { COST_BUDGET_PATH, COST_FIELD_LABEL, COSTS_PATH, STARTER_COSTS, moneySecretInFields, staffCostInputSchema, type CostFields, type StaffCostInput } from '@site-streak/shared';

// The back-of-house Costs page (docs/BACK_OF_HOUSE.md section 7): what Site Streak costs to run,
// and the launch and first-year budgets. Costs live in ops/costs/list and the budget on
// ops/costs, which staff read and only this function writes (firestore.rules: ops/** is
// read-only to everyone).
//
// Never card numbers or bank details: anything that looks like one is turned away.

function checkNoSecrets(fields: CostFields) {
  const found = moneySecretInFields(fields);
  if (found) {
    throw new HttpsError('invalid-argument', `“${COST_FIELD_LABEL[found.field]}” looks like it holds ${found.what}. Don’t store card, bank or login details here.`);
  }
}

export async function staffCostFor(staffUid: string, input: StaffCostInput) {
  const db = getFirestore();
  const list = db.collection(COSTS_PATH);
  const now = Timestamp.now();

  if (input.action === 'delete') {
    await list.doc(input.id).delete();
    return { id: input.id };
  }

  if (input.action === 'saveBudget') {
    // The whole budget each time, so a rate taken off the page is taken off here too.
    await db.doc(COST_BUDGET_PATH).set({ ...input.fields, updatedAt: now, updatedBy: staffUid });
    return { saved: true };
  }

  if (input.action === 'addStarters') {
    // Only the starters not there already, so nothing filled in is overwritten.
    return db.runTransaction(async (tx) => {
      const snaps = await tx.getAll(...STARTER_COSTS.map((c) => list.doc(c.id)));
      const missing = STARTER_COSTS.filter((_, i) => !snaps[i]!.exists);
      for (const c of missing) tx.create(list.doc(c.id), { ...c.fields, createdAt: now, updatedAt: now, updatedBy: staffUid });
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
    if (!snap.exists) throw new HttpsError('not-found', 'That cost has been removed.');
    tx.update(ref, { ...input.fields, updatedAt: now, updatedBy: staffUid });
  });
  return { id: input.id };
}

export const staffCost = onCall(async (request) => {
  if (request.auth?.token.staff !== true) throw new HttpsError('permission-denied', 'Staff only.');
  const input = staffCostInputSchema.safeParse(request.data);
  if (!input.success) throw new HttpsError('invalid-argument', input.error.issues[0]?.message ?? 'That isn’t a cost change.');
  return staffCostFor(request.auth.uid, input.data);
});
