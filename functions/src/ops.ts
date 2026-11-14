import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { applicationDefault } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { newTicketEmail, resendMailer, ticketReplyEmail, withMail, type Mailer } from './mail.js';
import { DEVICE_KEEP_DAYS, paths, ROLE_LABEL, SEVERITY_LABEL, peopleUsage, staffEmails, utcDayStart, type UsageAccount, staffTicketInputSchema, SUPPORT_REPLIES_MAX, supportTicketSchema, type StaffTicketInput, type SupportTicket } from '@site-streak/shared';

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

// Each new ticket is emailed to our support inbox (MAIL_TICKETS_TO), so we hear about it without
// keeping the tool open. Capped a day: anyone signed in (demo visitors too) can send tickets, and
// Resend's free plan sends 100 emails a day, shared with replies. Past the cap they still arrive
// in the tool as usual.
export const NEW_TICKET_EMAILS_PER_DAY = 20;

export async function tellSupportInbox(ticketId: string, mailer: Mailer = resendMailer, to = process.env.MAIL_TICKETS_TO?.trim(), now = new Date()) {
  const db = getFirestore();
  const snap = await db.doc(`${paths.supportTickets}/${ticketId}`).get();
  const parsed = supportTicketSchema.safeParse(snap.data());
  if (!parsed.success) return { status: 'skipped' as const, detail: 'Not a ticket.' };
  const t = parsed.data;
  const day = db.doc(`ops/mail/days/${now.toISOString().slice(0, 10)}`);
  const underCap = !to
    ? false
    : await db.runTransaction(async (tx) => {
        const count = ((await tx.get(day)).get('newTicket') as number | undefined) ?? 0;
        if (count >= NEW_TICKET_EMAILS_PER_DAY) return false;
        tx.set(day, { newTicket: count + 1 }, { merge: true });
        return true;
      });
  const result = !to
    ? ({ status: 'skipped', detail: 'No support inbox set (MAIL_TICKETS_TO).' } as const)
    : !underCap
      ? ({ status: 'skipped', detail: `Over ${NEW_TICKET_EMAILS_PER_DAY} today.` } as const)
      : await mailer({
          to,
          ...newTicketEmail(ticketId, {
            name: t.name,
            orgId: t.orgId,
            orgName: t.orgName,
            roleLabel: t.role ? ROLE_LABEL[t.role] : null,
            message: t.message,
            severity: t.severity,
            severityLabel: SEVERITY_LABEL[t.severity],
            screen: t.context.screen,
            screenshot: t.screenshotPath !== null,
          }),
          idempotencyKey: `new-${ticketId}`,
        });
  await db.collection(paths.mailLog).add({ kind: 'newTicket', ticketId, to: to ?? '', status: result.status, detail: result.detail, at: Timestamp.now() });
  return result;
}

export const onTicketCreated = onDocumentCreated({ document: 'supportTickets/{ticketId}', ...withMail }, async (event) => {
  const result = await tellSupportInbox(event.params.ticketId);
  if (result.status === 'failed') logger.warn('New-ticket email failed', { ticketId: event.params.ticketId, detail: result.detail });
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

// Usage numbers (docs/BACK_OF_HOUSE.md, part 2): once a day, for the UTC day just finished.
// People come from Firebase Auth (free to read, no Firestore reads); reports and lessons are
// count queries, one per real company each.

const DAY_MS = 86_400_000;
const msOf = (time: string | undefined | null) => (time ? Date.parse(time) || 0 : 0);

/** Every sign-in account, in pages of 1,000. */
async function usageAccounts(): Promise<UsageAccount[]> {
  const accounts: UsageAccount[] = [];
  let pageToken: string | undefined;
  do {
    const page = await getAuth().listUsers(1000, pageToken);
    for (const u of page.users) {
      accounts.push({
        createdAt: msOf(u.metadata.creationTime),
        lastActiveAt: Math.max(msOf(u.metadata.lastRefreshTime), msOf(u.metadata.lastSignInTime)),
        // Demo visitors and office TVs sign in anonymously: no providers.
        anonymous: u.providerData.length === 0,
        orgId: typeof u.customClaims?.orgId === 'string' ? u.customClaims.orgId : null,
        demo: u.customClaims?.demo === true,
      });
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return accounts;
}

/**
 * Cloud Storage use, from Cloud Monitoring (a plain REST call with the functions' own
 * credentials): bytes stored (measured by Google once a day) and bytes downloaded in the calendar
 * month up to `now` (the end of the day being counted). Null on the emulators, or if Monitoring can't be read; the tool then says so.
 */
export async function storageUsage(now: Date = new Date()): Promise<{ storageBytes: number | null; downloadBytesMonth: number | null }> {
  const none = { storageBytes: null, downloadBytesMonth: null };
  if (process.env.FUNCTIONS_EMULATOR === 'true' || process.env.FIRESTORE_EMULATOR_HOST) return none;
  const project = process.env.GCLOUD_PROJECT;
  if (!project) return none;
  try {
    const bucket = getStorage().bucket().name;
    const { access_token } = await applicationDefault().getAccessToken();
    /** The sum across the bucket's series of one metric, aligned over the whole window. */
    const read = async (metric: string, start: Date) => {
      const seconds = Math.max(60, Math.round((now.getTime() - start.getTime()) / 1000));
      const params = new URLSearchParams({
        filter: `metric.type="${metric}" AND resource.type="gcs_bucket" AND resource.label.bucket_name="${bucket}"`,
        'interval.startTime': start.toISOString(),
        'interval.endTime': now.toISOString(),
        'aggregation.alignmentPeriod': `${seconds}s`,
        'aggregation.perSeriesAligner': metric.endsWith('total_bytes') ? 'ALIGN_MAX' : 'ALIGN_SUM',
        'aggregation.crossSeriesReducer': 'REDUCE_SUM',
      });
      const res = await fetch(`https://monitoring.googleapis.com/v3/projects/${project}/timeSeries?${params}`, { headers: { Authorization: `Bearer ${access_token}` } });
      if (!res.ok) throw new Error(`Monitoring ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const body = (await res.json()) as { timeSeries?: { points?: { value: { int64Value?: string; doubleValue?: number } }[] }[] };
      const point = body.timeSeries?.[0]?.points?.[0]?.value;
      // No series yet means nothing stored or downloaded in the window.
      return point ? Number(point.int64Value ?? point.doubleValue ?? 0) : 0;
    };
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [storageBytes, downloadBytesMonth] = await Promise.all([
      // Measured once a day, so look back two days for the latest.
      read('storage.googleapis.com/storage/v2/total_bytes', new Date(now.getTime() - 2 * DAY_MS)),
      read('storage.googleapis.com/network/sent_bytes_count', monthStart),
    ]);
    return { storageBytes, downloadBytesMonth };
  } catch (err) {
    logger.warn('Couldn’t read Cloud Storage use from Monitoring', { err: String(err) });
    return none;
  }
}

/** Counts the UTC day `date` (YYYY-MM-DD) into ops/metrics/days/{date}. */
export async function countUsageFor(date: string) {
  const db = getFirestore();
  const start = Timestamp.fromMillis(utcDayStart(date));
  const end = Timestamp.fromMillis(utcDayStart(date) + DAY_MS);
  const orgs = await db.collection('orgs').where('demo', '==', false).get();
  let reports = 0;
  let lessons = 0;
  let newCompanies = 0;
  for (const org of orgs.docs) {
    const [sent, passed] = await Promise.all([
      db.collection(paths.submissions(org.id)).where('syncedAt', '>=', start).where('syncedAt', '<', end).count().get(),
      db.collection(paths.xpEvents(org.id)).where('source', '==', 'training').where('createdAt', '>=', start).where('createdAt', '<', end).count().get(),
    ]);
    reports += sent.data().count;
    lessons += passed.data().count;
    const created = org.get('createdAt') as Timestamp | undefined;
    if (created && created.toMillis() >= start.toMillis() && created.toMillis() < end.toMillis()) newCompanies += 1;
  }
  const day = { date, ...peopleUsage(await usageAccounts(), date), companies: orgs.size, newCompanies, reports, lessons, ...(await storageUsage(new Date(Math.min(Date.now(), utcDayStart(date) + DAY_MS)))), countedAt: Timestamp.now() };
  await db.doc(`${paths.usageDays}/${date}`).set(day);
  return day;
}

/** In the hourly job: counts yesterday (UTC) once, in the first run after midnight. */
export async function countUsageIfDue(now: Date = new Date()) {
  const yesterday = new Date(now.getTime() - DAY_MS).toISOString().slice(0, 10);
  if ((await getFirestore().doc(`${paths.usageDays}/${yesterday}`).get()).exists) return null;
  return countUsageFor(yesterday);
}
