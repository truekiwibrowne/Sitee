import { onCall } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { FieldValue, getFirestore, type Query } from 'firebase-admin/firestore';
import {
  DASHBOARD_FEED,
  DASHBOARD_LEADERS,
  DASHBOARD_MILESTONES,
  DASHBOARD_PROJECT_TOP,
  DASHBOARD_STREAKS,
  STREAK_MILESTONES,
  addDays,
  feedText,
  firstName,
  isoWeekId,
  isoWeekStart,
  localDateIn,
  orgSchema,
  paths,
  projectSchema,
  userSchema,
  weekStartOf,
  xpEventSchema,
  type DashboardLive,
  type DashboardProject,
  type UserDoc,
} from '@site-streak/shared';
import { requireAdmin } from './admin.js';

// The company dashboard's summary, orgs/{orgId}/dashboard/live (docs/DASHBOARD.md). The
// dashboard page and office TVs listen to this one document and never read reports, so a TV
// costs one read per update. Built from counts (aggregation queries: one read per 1,000
// tasks) and a few short lists. Kept up to date only for companies whose admin has opened
// the dashboard (org.dashboardOn):
//  - after reports, reviews and lessons, at most once per REFRESH_MS (queueDashboardRefresh);
//  - every hour by the hourly job, which also works out each project's top 3.

const DONE = ['submitted', 'reviewed', 'excused'];
const liveRef = (orgId: string) => getFirestore().doc(`${paths.dashboard(orgId)}/live`);
/** When the summary was last built, or is next due to be (Cloud Functions only). */
const stateRef = (orgId: string) => getFirestore().doc(`${paths.dashboard(orgId)}/state`);
/** At most one refresh this often per company. Tests set it lower. */
const refreshMs = () => Number(process.env.DASHBOARD_REFRESH_MS ?? 30_000);

type Person = UserDoc & { id: string };
const count = async (q: Query) => (await q.count().get()).data().count;
const cardOf = (p: { name: string; avatar?: Person['avatar']; costume?: Person['costume'] | null }) => ({
  name: firstName(p.name),
  avatar: p.avatar ?? 'brix',
  costume: p.costume ?? null,
});

/** Counts of the `templateIds` tasks matching `q`, in chunks of 30 (the `in` limit). */
async function countForms(q: Query, templateIds: string[]) {
  let total = 0;
  for (let i = 0; i < templateIds.length; i += 30) total += await count(q.where('templateId', 'in', templateIds.slice(i, i + 30)));
  return total;
}

/**
 * Rebuilds the summary. With `people` (the hourly job has them already) it also works out
 * each project's top 3 this week; without, it leaves the last ones in place.
 */
export async function buildDashboard(orgId: string, now: Date = new Date(), people?: Person[]) {
  const db = getFirestore();
  const tasks = db.collection(paths.tasks(orgId));
  const [orgSnap, projectsSnap, hsSnap] = await Promise.all([
    db.doc(paths.org(orgId)).get(),
    db.collection(paths.projects(orgId)).get(),
    db.collection(paths.taskTemplates(orgId)).where('category', '==', 'healthSafety').get(),
  ]);
  const org = orgSchema.parse(orgSnap.data());
  const hsIds = hsSnap.docs.map((d) => d.id);

  const projects: DashboardProject[] = await Promise.all(
    projectsSnap.docs.map(async (d) => {
      const project = projectSchema.parse(d.data());
      const date = localDateIn(project.timezone, now);
      const today = tasks.where('projectId', '==', d.id).where('date', '==', date);
      const week = tasks.where('projectId', '==', d.id).where('date', '>=', weekStartOf(date)).where('date', '<=', date);
      const [due, done, hsDue, hsDone] = await Promise.all([
        count(today),
        count(today.where('status', 'in', DONE)),
        countForms(week, hsIds),
        countForms(week.where('status', 'in', DONE), hsIds),
      ]);
      return { id: d.id, name: project.name, date, due, done, hsDue, hsDone };
    }),
  );
  projects.sort((a, b) => a.name.localeCompare(b.name));

  const week = org.leagueWeek ?? isoWeekId(projects[0]?.date ?? localDateIn('UTC', now));
  const members = db.collection(paths.leagueMembers(orgId, week));
  const [leadersSnap, streaksSnap, milestonesSnap, lessonsPassed, eventsSnap] = await Promise.all([
    members.orderBy('weeklyXp', 'desc').limit(DASHBOARD_LEADERS).get(),
    db.collection(paths.users(orgId)).where('streak', '>', 0).orderBy('streak', 'desc').limit(DASHBOARD_STREAKS).get(),
    db.collection(paths.users(orgId)).where('streak', 'in', [...STREAK_MILESTONES]).limit(DASHBOARD_MILESTONES).get(),
    count(db.collection(paths.xpEvents(orgId)).where('source', '==', 'training').where('date', '>=', isoWeekStart(week))),
    // A few spare, since purchases and the like are left out.
    db.collection(paths.xpEvents(orgId)).orderBy('createdAt', 'desc').limit(DASHBOARD_FEED * 2).get(),
  ]);

  const leaders = leadersSnap.docs.map((d) => ({
    ...cardOf({ name: (d.get('name') as string | undefined) ?? '', avatar: d.get('avatar'), costume: d.get('costume') }),
    xp: (d.get('weeklyXp') as number | undefined) ?? 0,
    tier: (d.get('tier') as DashboardLive['leaders'][number]['tier'] | undefined) ?? 'bronze',
  }));
  const streaks = streaksSnap.docs.map((d) => {
    const u = userSchema.parse(d.data());
    return { ...cardOf(u), days: u.streak };
  });

  const milestones = milestonesSnap.docs.map((d) => {
    const u = userSchema.parse(d.data());
    return { ...cardOf(u), days: u.streak };
  });

  // The ticker: the latest things done, with who did them.
  const events = eventsSnap.docs.flatMap((d) => {
    const parsed = xpEventSchema.safeParse(d.data());
    const text = parsed.success ? feedText(parsed.data) : null;
    return parsed.success && text ? [{ ...parsed.data, text }] : [];
  }).slice(0, DASHBOARD_FEED);
  const authorIds = [...new Set(events.map((e) => e.userId))];
  const authors = new Map(
    authorIds.length
      ? (await db.getAll(...authorIds.map((id) => db.doc(`${paths.users(orgId)}/${id}`)))).flatMap((s) => {
          const parsed = userSchema.safeParse(s.data());
          return parsed.success ? [[s.id, parsed.data] as const] : [];
        })
      : [],
  );
  const feed = events.flatMap((e) => {
    const who = authors.get(e.userId);
    return who ? [{ ...cardOf(who), at: e.createdAt, text: e.text, xp: e.amount }] : [];
  });

  const live: Omit<DashboardLive, 'updatedAt' | 'projectTops' | 'orgName' | 'cupWinners'> & { orgName: string } & {
    updatedAt: FieldValue;
    projectTops?: DashboardLive['projectTops'];
    cupWinners?: DashboardLive['cupWinners'];
  } = {
    updatedAt: FieldValue.serverTimestamp(),
    orgName: org.name,
    week,
    projects,
    leaders,
    streaks,
    lessonsPassed,
    feed,
    milestones,
  };

  if (people) {
    // Everyone's XP this week, then the top 3 of each project's people.
    const xp = new Map((await members.get()).docs.map((d) => [d.id, (d.get('weeklyXp') as number | undefined) ?? 0]));
    live.projectTops = Object.fromEntries(
      projects.map((p) => [
        p.id,
        people
          .filter((person) => person.projectIds.includes(p.id) && (xp.get(person.id) ?? 0) > 0)
          .sort((a, b) => (xp.get(b.id) ?? 0) - (xp.get(a.id) ?? 0))
          .slice(0, DASHBOARD_PROJECT_TOP)
          .map((person) => ({ ...cardOf(person), xp: xp.get(person.id) ?? 0 })),
      ]),
    );
    // Last week's Diamond Cup, if it was a final: its winners hold their trophies for that week.
    const lastWeek = isoWeekId(addDays(isoWeekStart(week), -1));
    live.cupWinners = people
      .flatMap((person) => person.trophies.filter((t) => t.weekId === lastWeek).map((t) => ({ ...cardOf(person), place: t.place, week: t.weekId })))
      .sort((a, b) => a.place - b.place)
      .slice(0, 9);
  }
  await liveRef(orgId).set(live, { merge: true });
  return live;
}

/**
 * After a report, review or lesson: refreshes the summary, but at most once per REFRESH_MS
 * per company. The first event in a window claims the next slot and waits for it; events
 * while a refresh is waiting leave it to that one, which runs after their writes.
 * `canWait: false` (callables, where a person is waiting for the answer) refreshes only if
 * it can straight away; otherwise the next report or the hourly job catches it up.
 */
export async function queueDashboardRefresh(orgId: string, { canWait = true } = {}) {
  const db = getFirestore();
  const window = refreshMs();
  const wait = await db.runTransaction(async (tx) => {
    const [orgSnap, state] = await Promise.all([tx.get(db.doc(paths.org(orgId))), tx.get(stateRef(orgId))]);
    if (orgSnap.get('dashboardOn') !== true) return null;
    const now = Date.now();
    const last = (state.get('nextAt') as number | undefined) ?? 0;
    if (last > now) return null; // A refresh is already waiting.
    const at = Math.max(now, last + window);
    if (at > now && !canWait) return null;
    tx.set(stateRef(orgId), { nextAt: at });
    return at - now;
  });
  if (wait === null) return false;
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  try {
    await buildDashboard(orgId);
  } catch (err) {
    // The hourly job rebuilds it anyway; a failed refresh mustn't fail the report.
    logger.error('Dashboard refresh failed', { orgId, err });
  }
  return true;
}

/** Admin opens the dashboard: switches the summary on for the company and builds it now. */
export async function openDashboardFor(orgId: string) {
  const db = getFirestore();
  const orgRef = db.doc(paths.org(orgId));
  const [orgSnap, state] = await Promise.all([orgRef.get(), stateRef(orgId).get()]);
  if (orgSnap.get('dashboardOn') !== true) await orgRef.update({ dashboardOn: true });
  // Opened again straight after a refresh: what's there is up to date.
  else if (((state.get('nextAt') as number | undefined) ?? 0) > Date.now() - refreshMs()) return;
  const people = (await db.collection(paths.users(orgId)).get()).docs.map((d) => ({ ...userSchema.parse(d.data()), id: d.id }));
  await buildDashboard(orgId, new Date(), people);
  await stateRef(orgId).set({ nextAt: Date.now() });
}

export const openDashboard = onCall(async (request) => {
  const { orgId } = requireAdmin(request);
  await openDashboardFor(orgId);
  return { ok: true };
});
