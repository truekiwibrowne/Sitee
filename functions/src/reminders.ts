import { logger } from 'firebase-functions';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  COMPANY_REMINDER_DOC,
  DEFAULT_KNOCK_OFF_TIME,
  REMINDER_EMAILS_PER_DAY,
  REMINDER_EMAILS_RESERVED_FOR_MORNING,
  companyReminderStateSchema,
  dayLabel,
  formatTimeOfDay,
  handedOut,
  localDateIn,
  localMinutesIn,
  paths,
  reminderStateSchema,
  reminderWindowOpen,
  remindersOf,
  stillToDo,
  taskSchema,
  userSchema,
  type ReminderKind,
  type ReminderState,
  type Task,
  type UserDoc,
} from '@site-streak/shared';
import { morningEmail, newTodayEmail, resendMailer, streakEmail, type Mailer, type ReminderLine } from './mail.js';

// Email reminders (packages/shared/src/reminders.ts), run by the hourly job for each real company
// (never demo sandboxes). Each person's reminders follow their first project's time zone, like
// their streak. Most hours there's nothing to do: one small document and one query that finds no
// new tasks. What's been sent is kept in orgs/{orgId}/reminders, so a retry never sends twice.

export type ReminderProject = { id: string; name: string; timezone: string; knockOffTime?: string };
type Person = UserDoc & { id: string };
type TaskWithId = Task & { id: string };

const toMillis = (t: unknown) => (t as { toMillis?: () => number } | null)?.toMillis?.() ?? 0;
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Counts one email against today's reminder budget (UTC day, shared doc with the other emails); false once it's used up. */
async function takeSlot(kind: ReminderKind, now: Date) {
  const db = getFirestore();
  const ref = db.doc(`ops/mail/days/${now.toISOString().slice(0, 10)}`);
  const limit = kind === 'morning' ? REMINDER_EMAILS_PER_DAY : REMINDER_EMAILS_PER_DAY - REMINDER_EMAILS_RESERVED_FOR_MORNING;
  return db.runTransaction(async (tx) => {
    const count = ((await tx.get(ref)).get('reminders') as number | undefined) ?? 0;
    if (count >= limit) return false;
    tx.set(ref, { reminders: count + 1 }, { merge: true });
    return true;
  });
}

export async function sendReminders(orgId: string, projects: ReminderProject[], now: Date = new Date(), mailer: Mailer = resendMailer) {
  const db = getFirestore();
  const companyRef = db.doc(`${paths.reminders(orgId)}/${COMPANY_REMINDER_DOC}`);
  const company = companyReminderStateSchema.parse((await companyRef.get()).data() ?? {});
  const todayIn = (p: ReminderProject) => localDateIn(p.timezone, now);
  const morningDue = projects.filter((p) => reminderWindowOpen('morning', p, now) && company.morning[p.id] !== todayIn(p));
  const streakDue = projects.filter((p) => reminderWindowOpen('streak', p, now) && company.streak[p.id] !== todayIn(p));

  // Tasks made since the last look: the ones a person handed out may be "new for today".
  let newTasks: TaskWithId[] = [];
  if (!company.checkedAt) {
    await companyRef.set({ checkedAt: Timestamp.fromDate(now) }, { merge: true });
  } else {
    const snap = await db.collection(paths.tasks(orgId)).where('createdAt', '>', company.checkedAt).get();
    newTasks = snap.docs.flatMap((d) => {
      const t = taskSchema.safeParse(d.data());
      return t.success ? [{ ...t.data, id: d.id }] : [];
    });
  }
  const handed = newTasks.filter(handedOut);
  const counts = { morning: 0, streak: 0, newToday: 0, capped: 0 };
  if (morningDue.length === 0 && streakDue.length === 0 && handed.length === 0) {
    if (newTasks.length > 0) await companyRef.set({ checkedAt: Timestamp.fromMillis(Math.max(...newTasks.map((t) => toMillis(t.createdAt)))) }, { merge: true });
    return counts;
  }

  const people: Person[] = (await db.collection(paths.users(orgId)).get()).docs.flatMap((d) => {
    const u = userSchema.safeParse(d.data());
    return u.success ? [{ ...u.data, id: d.id }] : [];
  });
  const byId = new Map(people.map((p) => [p.id, p]));
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const homeOf = (person: Person) => projectById.get(person.projectIds[0] ?? '');
  const firstName = (uid: string | null) => (uid ? (byId.get(uid)?.name.trim().split(/\s+/)[0] ?? null) : null);

  const states = new Map<string, ReminderState>();
  const stateOf = async (uid: string) => {
    if (!states.has(uid)) states.set(uid, reminderStateSchema.parse((await db.doc(`${paths.reminders(orgId)}/${uid}`).get()).data() ?? {}));
    return states.get(uid)!;
  };
  const saveState = async (uid: string, change: Partial<ReminderState>) => {
    states.set(uid, { ...(await stateOf(uid)), ...change });
    await db.doc(`${paths.reminders(orgId)}/${uid}`).set(change, { merge: true });
  };
  const tasksOn = async (uid: string, date: string) =>
    (await db.collection(paths.tasks(orgId)).where('assigneeId', '==', uid).where('date', '==', date).get()).docs.flatMap((d) => {
      const t = taskSchema.safeParse(d.data());
      return t.success ? [{ ...t.data, id: d.id }] : [];
    });
  const line = (t: TaskWithId, person: Person, today: string): ReminderLine => {
    const project = projectById.get(t.projectId);
    const tz = project?.timezone ?? 'UTC';
    const due = t.dueAt ? formatTimeOfDay(hhmm(localMinutesIn(tz, new Date(toMillis(t.dueAt))))) : null;
    return { title: t.title, project: project?.name ?? '', due, xp: t.xp, by: handedOut(t) ? firstName(t.assignedById) : null, day: t.date === today ? null : dayLabel(t.date, person.dateOrder ?? 'dmy') };
  };
  /** Sends one, logs it, and says whether it went (or was meant to: the emulators never send). */
  const send = async (kind: ReminderKind, person: Person, today: string, mail: { subject: string; text: string; html: string }) => {
    if (!(await takeSlot(kind, now))) {
      counts.capped++;
      return false;
    }
    const result = await mailer({ to: person.email, ...mail, idempotencyKey: `reminder-${kind}-${orgId}-${person.id}-${today}` });
    await db
      .collection(paths.mailLog)
      .add({ kind: `reminder-${kind}`, orgId, to: person.email, status: result.status, detail: result.detail, at: Timestamp.fromDate(now) })
      .catch(() => undefined);
    counts[kind]++;
    return true;
  };

  // 1. Morning lists.
  for (const project of morningDue) {
    const today = todayIn(project);
    let finished = true;
    for (const person of people.filter((p) => homeOf(p)?.id === project.id && remindersOf(p).morning)) {
      const state = await stateOf(person.id);
      if (state.morning === today) continue;
      const since = state.morningAt ? toMillis(state.morningAt) : now.getTime() - 86_400_000;
      const todays = stillToDo(await tasksOn(person.id, today), today).sort((a, b) => a.order - b.order);
      const addedSnap = await db.collection(paths.tasks(orgId)).where('assigneeId', '==', person.id).where('createdAt', '>', Timestamp.fromMillis(since)).get();
      const added = addedSnap.docs
        .flatMap((d) => {
          const t = taskSchema.safeParse(d.data());
          return t.success ? [{ ...t.data, id: d.id }] : [];
        })
        .filter((t) => handedOut(t) && t.date >= today && stillToDo([t], t.date).length > 0)
        .sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
      if (todays.length + added.length > 0) {
        const sent = await send('morning', person, today, morningEmail(person, todays.map((t) => line(t, person, today)), added.map((t) => line(t, person, today)), today));
        if (!sent) {
          finished = false;
          break;
        }
      }
      await saveState(person.id, { morning: today, morningAt: Timestamp.fromDate(now) });
    }
    if (finished) company.morning[project.id] = today;
  }

  // 2. Streak warnings, two hours before knock-off.
  for (const project of streakDue) {
    const today = todayIn(project);
    let finished = true;
    for (const person of people.filter((p) => homeOf(p)?.id === project.id && remindersOf(p).streak && p.streak > 0)) {
      const state = await stateOf(person.id);
      if (state.streak === today) continue;
      const left = stillToDo(await tasksOn(person.id, today), today).sort((a, b) => a.order - b.order);
      if (left.length > 0) {
        const mail = streakEmail({ ...person, freezes: person.streakFreezes }, left.map((t) => line(t, person, today)), formatTimeOfDay(project.knockOffTime ?? DEFAULT_KNOCK_OFF_TIME), today);
        if (!(await send('streak', person, today, mail))) {
          finished = false;
          break;
        }
      }
      await saveState(person.id, { streak: today });
    }
    if (finished) company.streak[project.id] = today;
  }

  // 3. Tasks for today handed out after the morning email went: one email a day at most.
  let lookedAt = company.checkedAt ? toMillis(company.checkedAt) : now.getTime();
  const byPerson = new Map<string, TaskWithId[]>();
  for (const t of handed) byPerson.set(t.assigneeId, [...(byPerson.get(t.assigneeId) ?? []), t]);
  let allDone = true;
  for (const [uid, tasks] of byPerson) {
    const person = byId.get(uid);
    const home = person && homeOf(person);
    if (!person || !home || !remindersOf(person).newToday || !reminderWindowOpen('newToday', home, now)) continue;
    const today = todayIn(home);
    const state = await stateOf(uid);
    if (state.newToday === today) continue;
    // Before the morning email, it will list them; after it, only ones made since it went.
    const morningOn = remindersOf(person).morning;
    if (morningOn && state.morning !== today) continue;
    const after = morningOn && state.morningAt ? toMillis(state.morningAt) : 0;
    const fresh = stillToDo(tasks, today).filter((t) => toMillis(t.createdAt) > after);
    if (fresh.length === 0) continue;
    if (!(await send('newToday', person, today, newTodayEmail(person, fresh.map((t) => line(t, person, today)), today)))) {
      allDone = false;
      break;
    }
    await saveState(uid, { newToday: today });
  }
  // Move on past these tasks, unless the day's budget ran out (then look again next hour).
  if (allDone && newTasks.length > 0) lookedAt = Math.max(lookedAt, ...newTasks.map((t) => toMillis(t.createdAt)));

  await companyRef.set({ checkedAt: Timestamp.fromMillis(lookedAt), morning: company.morning, streak: company.streak }, { merge: true });
  if (counts.capped > 0) logger.warn('Email reminders: over today’s budget', { orgId, capped: counts.capped });
  return counts;
}
