import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { resendMailer, ticketReplyEmail, withMail, type Mailer } from './mail.js';
import { DEVICE_KEEP_DAYS, paths, staffEmails, staffTicketInputSchema, SUPPORT_REPLIES_MAX, supportTicketSchema, type StaffTicketInput, type SupportTicket } from '@site-streak/shared';

// The back-of-house tool's door (docs/BACK_OF_HOUSE.md). Staff get a `staff: true` claim,
// which Firestore rules check. Only this function gives it, and only to an account whose
// verified email is on STAFF_EMAILS (functions/.env.<project>, not in the repo). Other claims
// (a company and role, if the same account uses the app) are kept.
//
// Other functions that set claims (joining a company, say) replace them all and so drop
// `staff`; the tool asks for it again at the next sign-in.

export async function claimStaffFor(uid: string, email: string | undefined, emailVerified: boolean, list = process.env.STAFF_EMAILS) {
  const allowed = staffEmails(list);
  if (!email || !emailVerified || !allowed.includes(email.toLowerCase())) {
    throw new HttpsError('permission-denied', 'Not on the staff list.');
  }
  const user = await getAuth().getUser(uid);
  if (user.customClaims?.staff === true) return { changed: false };
  await getAuth().setCustomUserClaims(uid, { ...user.customClaims, staff: true });
  return { changed: true };
}

export const claimStaff = onCall(async (request) => {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (auth.token.firebase.sign_in_provider === 'anonymous') throw new HttpsError('permission-denied', 'Not on the staff list.');
  return claimStaffFor(auth.uid, auth.token.email, auth.token.email_verified === true);
});

// Support tickets, from the back-of-house tool: status, linking the same problem, and replies.
// Tickets are otherwise read-only to everyone but their sender (firestore.rules).

type Ticket = SupportTicket & { ref: DocumentReference };

async function getTickets(tx: Transaction, ids: string[]): Promise<Ticket[]> {
  const db = getFirestore();
  const snaps = await tx.getAll(...ids.map((id) => db.collection(paths.supportTickets).doc(id)));
  return snaps.map((snap) => {
    if (!snap.exists) throw new HttpsError('not-found', `No ticket ${snap.id}.`);
    return { ...supportTicketSchema.parse(snap.data()), ref: snap.ref };
  });
}

async function getTicket(tx: Transaction, id: string): Promise<Ticket> {
  const [ticket] = await getTickets(tx, [id]);
  if (!ticket) throw new HttpsError('not-found', `No ticket ${id}.`);
  return ticket;
}

/** The tickets linked to a main ticket (not the main ticket itself). */
async function linkedTo(tx: Transaction, mainId: string): Promise<Ticket[]> {
  const snap = await tx.get(getFirestore().collection(paths.supportTickets).where('linkedTo', '==', mainId));
  return snap.docs.map((d) => ({ ...supportTicketSchema.parse(d.data()), ref: d.ref }));
}

const oldestFirst = (a: Ticket, b: Ticket) => a.createdAt.toMillis() - b.createdAt.toMillis() || a.ref.id.localeCompare(b.ref.id);

/** Emails a reply to each ticket's sender, and logs every try in ops/mail/log. Returns how many went. */
async function mailReply(tickets: Ticket[], text: string, at: Timestamp, mailer: Mailer) {
  const db = getFirestore();
  let sent = 0;
  await Promise.all(
    tickets.map(async (t) => {
      const to = t.email.trim();
      const result = /^[^\s@]+@[^\s@]+$/.test(to)
        ? await mailer({ to, ...ticketReplyEmail(t, text), idempotencyKey: `reply-${t.ref.id}-${at.toMillis()}` })
        : ({ status: 'skipped', detail: 'No email address on the ticket.' } as const);
      if (result.status === 'sent') sent += 1;
      await db.collection(paths.mailLog).add({ kind: 'ticketReply', ticketId: t.ref.id, to, status: result.status, detail: result.detail, at: Timestamp.now() });
    }),
  );
  return sent;
}

export async function staffTicketFor(staffUid: string, input: StaffTicketInput, mailer: Mailer = resendMailer) {
  if (input.action === 'reply') {
    // The reply is saved first; email follows, so a slow or failed email never loses it.
    const { group, reply } = await replyTo(staffUid, input);
    const emailed = await mailReply(group, reply.text, reply.at, mailer);
    return { changed: group.length, emailed };
  }
  return changeTicket(input);
}

/** A reply: on this ticket, or on every ticket in its group. */
async function replyTo(staffUid: string, input: Extract<StaffTicketInput, { action: 'reply' }>) {
  return getFirestore().runTransaction(async (tx) => {
    const ticket = await getTicket(tx, input.id);
    let group = [ticket];
    if (input.toAll) {
      const mainId = ticket.linkedTo ?? ticket.ref.id;
      const main = mainId === ticket.ref.id ? ticket : await getTicket(tx, mainId);
      group = [main, ...(await linkedTo(tx, mainId))];
    }
    if (group.some((t) => t.replies.length >= SUPPORT_REPLIES_MAX)) throw new HttpsError('failed-precondition', `A ticket can hold ${SUPPORT_REPLIES_MAX} replies.`);
    const reply = { text: input.text, by: staffUid, at: Timestamp.now() };
    for (const t of group) {
      tx.update(t.ref, { replies: FieldValue.arrayUnion(reply), unread: true, ...(t.status === 'new' ? { status: 'seen' } : {}) });
    }
    return { group, reply };
  });
}

async function changeTicket(input: Exclude<StaffTicketInput, { action: 'reply' }>) {
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    if (input.action === 'status') {
      const ticket = await getTicket(tx, input.id);
      const group = ticket.linkedTo ? [ticket] : [ticket, ...(await linkedTo(tx, ticket.ref.id))];
      for (const t of group) tx.update(t.ref, { status: input.status });
      return { changed: group.length };
    }

    if (input.action === 'link') {
      const picked = await getTickets(tx, [...new Set(input.ids)]);
      // Whole groups join: each picked ticket's main ticket, and everything linked to it.
      const mainIds = [...new Set(picked.map((t) => t.linkedTo ?? t.ref.id))];
      const mains = await getTickets(tx, mainIds);
      const members = (await Promise.all(mainIds.map((id) => linkedTo(tx, id)))).flat();
      const all = [...mains, ...members].sort(oldestFirst);
      const [main, ...rest] = all;
      if (!main) throw new HttpsError('not-found', 'No tickets.');
      if (main.linkedTo) tx.update(main.ref, { linkedTo: null });
      for (const t of rest) if (t.linkedTo !== main.ref.id) tx.update(t.ref, { linkedTo: main.ref.id });
      return { mainId: main.ref.id, count: all.length };
    }

    // Unlink.
    const ticket = await getTicket(tx, input.id);
    if (ticket.linkedTo) {
      tx.update(ticket.ref, { linkedTo: null });
      return { changed: 1 };
    }
    // Taking the main ticket out: the oldest of the rest leads the group.
    const [next, ...rest] = (await linkedTo(tx, ticket.ref.id)).sort(oldestFirst);
    if (!next) return { changed: 0 };
    tx.update(next.ref, { linkedTo: null });
    for (const t of rest) tx.update(t.ref, { linkedTo: next.ref.id });
    return { changed: rest.length + 1 };
  });
}

export const staffTicket = onCall(withMail, async (request) => {
  if (request.auth?.token.staff !== true) throw new HttpsError('permission-denied', 'Staff only.');
  const input = staffTicketInputSchema.safeParse(request.data);
  if (!input.success) throw new HttpsError('invalid-argument', 'That isn’t a ticket change.');
  return staffTicketFor(request.auth.uid, input.data);
});

/** Devices not seen for DEVICE_KEEP_DAYS, deleted by the hourly job (up to 400 a run). */
export async function cleanupOldDevices(now: Date = new Date()) {
  const db = getFirestore();
  const old = await db
    .collection(paths.devices)
    .where('lastSeen', '<', Timestamp.fromMillis(now.getTime() - DEVICE_KEEP_DAYS * 86_400_000))
    .limit(400)
    .get();
  if (old.empty) return 0;
  const batch = db.batch();
  old.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  return old.size;
}
