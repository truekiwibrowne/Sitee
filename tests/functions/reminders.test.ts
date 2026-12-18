import { beforeAll, describe, expect, it } from 'vitest';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { COMPANY_REMINDER_DOC, paths, userSchema, zonedTimeToUtc } from '@site-streak/shared';
import { sendReminders, type ReminderProject } from '../../functions/src/reminders.js';
import type { Mail, Mailer } from '../../functions/src/mail.js';

// Email reminders (functions/src/reminders.ts): the morning list, the streak warning and new
// tasks for today, each once a day, following the person's own project time and tick boxes.

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run these inside the emulators: npm run test:emulators');
  process.env.GCLOUD_PROJECT ??= 'demo-site-streak';
  if (getApps().length === 0) initializeApp({ projectId: 'demo-site-streak' });
});

const db = () => getFirestore();
const TZ = 'Pacific/Auckland';
const DAY = '2026-12-18';
const at = (time: string, day = DAY) => new Date(zonedTimeToUtc(day, time, TZ));
let n = 0;

function recorder() {
  const sent: Mail[] = [];
  const mailer: Mailer = async (mail) => {
    sent.push(mail);
    return { status: 'sent', detail: null };
  };
  return { sent, mailer };
}

const person = (name: string, over: Record<string, unknown> = {}) =>
  userSchema.parse({
    name,
    email: `${name.toLowerCase()}-${Date.now()}@example.test`,
    avatar: 'brix',
    role: 'foreman',
    projectIds: ['p1'],
    zoneIds: ['z1'],
    xpTotal: 0,
    streak: 6,
    streakFreezes: 1,
    league: 'bronze',
    reviewAccuracy: null,
    createdAt: Timestamp.fromDate(at('00:00', '2026-12-01')),
    ...over,
  });

async function seed() {
  const orgId = `reminders-${++n}-${Date.now()}`;
  const project: ReminderProject = { id: 'p1', name: 'Riverside', timezone: TZ };
  const people = { grace: person('Grace'), sam: person('Sam', { role: 'siteManager' }), quiet: person('Quinn', { emailReminders: { morning: false, streak: false, newToday: false } }) };
  const batch = db().batch();
  for (const [id, data] of Object.entries(people)) batch.set(db().doc(`${paths.users(orgId)}/${id}`), data);
  // Looking for new tasks starts before the day's tasks were made.
  batch.set(db().doc(`${paths.reminders(orgId)}/${COMPANY_REMINDER_DOC}`), { checkedAt: Timestamp.fromDate(at('00:00')) });
  await batch.commit();
  return { orgId, project };
}

async function addTask(orgId: string, id: string, over: Record<string, unknown> = {}) {
  await db().doc(`${paths.tasks(orgId)}/${id}`).set({
    kind: 'recurring',
    title: id,
    templateId: null,
    assigneeId: 'grace',
    assignedById: null,
    zoneId: 'z1',
    projectId: 'p1',
    date: DAY,
    dueAt: Timestamp.fromMillis(zonedTimeToUtc(DAY, '10:00', TZ)),
    status: 'open',
    dependsOn: [],
    parentTaskId: null,
    order: 1,
    xp: 10,
    submissionId: null,
    createdAt: Timestamp.fromDate(at('00:05')),
    ...over,
  });
}

describe('email reminders', () => {
  it('sends the morning list once, from 6 am, only to people with tasks who want it', async () => {
    const { orgId, project } = await seed();
    await addTask(orgId, 'Daily site report');
    await addTask(orgId, 'Quinn report', { assigneeId: 'quiet' });
    const { sent, mailer } = recorder();

    expect((await sendReminders(orgId, [project], at('05:30'), mailer)).morning).toBe(0);
    expect((await sendReminders(orgId, [project], at('06:10'), mailer)).morning).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toMatch(/10 XP/);
    expect(sent[0]!.text).toContain('Daily site report (+10 XP): Riverside, by 10 am');
    expect(sent[0]!.text).toContain('Brix: ');
    expect(sent[0]!.text).toContain('Streak: 6 days');
    // The next hour: already done.
    await sendReminders(orgId, [project], at('07:10'), mailer);
    expect(sent).toHaveLength(1);
  });

  it('lists work a manager handed out since the last morning email', async () => {
    const { orgId, project } = await seed();
    await addTask(orgId, 'Rebar hold point', { kind: 'assigned', assignedById: 'sam', date: '2026-12-21', createdAt: Timestamp.fromDate(at('05:00')) });
    const { sent, mailer } = recorder();
    await sendReminders(orgId, [project], at('06:10'), mailer);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toBe('Fresh off the truck: 1 new task on your path');
    expect(sent[0]!.text).toContain('from Sam');
  });

  it('emails once about a task for today handed out after the morning list', async () => {
    const { orgId, project } = await seed();
    await addTask(orgId, 'Daily site report');
    const { sent, mailer } = recorder();
    await sendReminders(orgId, [project], at('06:10'), mailer);
    await addTask(orgId, 'Toolbox talk', { kind: 'assigned', assignedById: 'sam', createdAt: Timestamp.fromDate(at('09:00')) });
    await addTask(orgId, 'Tidy the yard', { kind: 'assigned', assignedById: 'sam', date: '2026-12-22', createdAt: Timestamp.fromDate(at('09:01')) });
    expect((await sendReminders(orgId, [project], at('09:10'), mailer)).newToday).toBe(1);
    expect(sent.at(-1)!.subject).toBe('Fresh off the truck: Toolbox talk (+10 XP)');
    // Another for today: shown in the app and tomorrow's list, not another email today.
    await addTask(orgId, 'Second job', { kind: 'assigned', assignedById: 'sam', createdAt: Timestamp.fromDate(at('10:00')) });
    expect((await sendReminders(orgId, [project], at('10:10'), mailer)).newToday).toBe(0);
    expect(sent).toHaveLength(2);
  });

  it('warns two hours before knock-off only while tasks are left and there’s a streak', async () => {
    const { orgId, project } = await seed();
    await addTask(orgId, 'Daily site report');
    await addTask(orgId, 'Sam report', { assigneeId: 'sam', status: 'submitted' });
    const { sent, mailer } = recorder();
    expect((await sendReminders(orgId, [project], at('14:30'), mailer)).streak).toBe(0);
    expect((await sendReminders(orgId, [project], at('15:10'), mailer)).streak).toBe(1);
    expect(sent.at(-1)!.text).toContain('Streak on the line: 6 days · 1 task left · knock-off 5 pm');
    expect(sent.at(-1)!.text).toContain('your one rain day will cover it');
    await sendReminders(orgId, [project], at('16:10'), mailer);
    expect(sent.filter((m) => m.text.includes('Streak on the line'))).toHaveLength(1);
  });

  it('leaves a quiet hour alone: no people read, nothing written', async () => {
    const { orgId, project } = await seed();
    const { sent, mailer } = recorder();
    const counts = await sendReminders(orgId, [project], at('12:00'), mailer);
    expect(counts).toEqual({ morning: 0, streak: 0, newToday: 0, capped: 0 });
    expect(sent).toHaveLength(0);
  });
});
