import type { CharacterId, CostumeId } from './characters.js';
import type { TimestampLike } from './common.js';
import { leagueMemberSchema, xpEventSchema } from './game.js';
import { paths } from './paths.js';
import { orgSchema, projectSchema, userSchema, zoneSchema, type LeagueTier } from './people.js';
import type { Role } from './roles.js';
import { DEFAULT_FORM_IDS, STARTER_FORMS } from './formLibrary.js';
import { firstGroup, leaguePoints, rankGroup } from './league.js';
import type { OpenedLunchbox } from './lunchbox.js';
import { dayHalves } from './lunchbox.js';
import { jobsFromForm, planJob, type PlannedTask } from './planner.js';
import { taskTemplateSchema, type TemplateBody } from './templates.js';
import { trimStreakDays, type StreakDayResult } from './streak.js';
import { addDays, isoWeekId, isWorkday, localDateIn, monthEndOf, weekStartOf, zonedTimeToUtc } from './time.js';
import { REVIEW_XP } from './xp.js';
import { scheduleSchema, taskSchema } from './work.js';

// The demo company: used by the emulator seed (orgs/demo-org) and by every live
// "Try the demo" sandbox (orgs/demo-{uid}), so both always match.

/** Forms every new company starts with (and the demo uses). Admins add more from the library. */
export const DEFAULT_TEMPLATES: Record<string, TemplateBody> = Object.fromEntries(
  DEFAULT_FORM_IDS.map((id) => [id, STARTER_FORMS[id]!]),
);

export type DemoPerson = {
  key: string;
  name: string;
  email: string;
  role: Role;
  avatar: CharacterId;
  projectIds: string[];
  zoneIds: string[];
  // Demo game state so the Today screen has something to show.
  xpTotal: number;
  weeklyXp: number;
  /** What their tasks so far this week are worth at par, for league points. */
  par: number;
  streak: number;
  league: LeagueTier;
};

const PROJECT = 'riverside';
const ZONE_A = 'zone-a';
const ZONE_B = 'zone-b';
/** The seeded demo project's timezone. Live sandboxes use the visitor's own instead. */
export const DEMO_TIMEZONE = 'Africa/Kampala';

export const DEMO_PEOPLE: DemoPerson[] = [
  { key: 'foreman', name: 'Grace Foreman', email: 'foreman@demo.test', role: 'foreman', avatar: 'brix', projectIds: [PROJECT], zoneIds: [ZONE_A], xpTotal: 1240, weeklyXp: 310, par: 300, streak: 12, league: 'silver' },
  { key: 'siteManager', name: 'Sam Site', email: 'sitemanager@demo.test', role: 'siteManager', avatar: 'blocx', projectIds: [PROJECT], zoneIds: [ZONE_A, ZONE_B], xpTotal: 2310, weeklyXp: 420, par: 380, streak: 21, league: 'silver' },
  { key: 'projectManager', name: 'Pat Project', email: 'pm@demo.test', role: 'projectManager', avatar: 'blocx', projectIds: [PROJECT], zoneIds: [], xpTotal: 980, weeklyXp: 380, par: 400, streak: 5, league: 'silver' },
  { key: 'constructionManager', name: 'Chris Construction', email: 'cm@demo.test', role: 'constructionManager', avatar: 'brix', projectIds: [PROJECT], zoneIds: [], xpTotal: 640, weeklyXp: 150, par: 160, streak: 3, league: 'silver' },
  { key: 'admin', name: 'Alex Admin', email: 'admin@demo.test', role: 'admin', avatar: 'brix', projectIds: [], zoneIds: [], xpTotal: 0, weeklyXp: 0, par: 0, streak: 0, league: 'bronze' },
];

/** Made-up colleagues who only appear in the demo's league table, so it has a race in it. */
const DEMO_RIVALS: { id: string; name: string; avatar: CharacterId; costume?: CostumeId; weeklyXp: number; par: number }[] = [
  { id: 'rival-moses', name: 'Moses Okello', avatar: 'plank', costume: 'shades', weeklyXp: 410, par: 320 },
  { id: 'rival-aisha', name: 'Aisha Nambi', avatar: 'cona', weeklyXp: 297, par: 300 },
  { id: 'rival-peter', name: 'Peter Mugisha', avatar: 'bolt', weeklyXp: 264, par: 300 },
  { id: 'rival-joy', name: 'Joy Atim', avatar: 'mixa', weeklyXp: 216, par: 300 },
  { id: 'rival-ivan', name: 'Ivan Ssali', avatar: 'blocx', costume: 'moustache', weeklyXp: 140, par: 260 },
  { id: 'rival-ruth', name: 'Ruth Achieng', avatar: 'plank', costume: 'goggles', weeklyXp: 50, par: 160 },
];

export type DemoDoc = { path: string; data: Record<string, unknown> };

/**
 * Every document in a demo org, parsed through the shared schemas.
 * `uidFor` decides each person's user id (a seeded account, or the visitor for their chosen role).
 */
export function buildDemoOrg(opts: {
  orgId: string;
  now: TimestampLike;
  uidFor: (person: DemoPerson) => string;
  /** Set for live sandboxes; the cleanup job deletes the org after this time. */
  expiresAt?: TimestampLike;
  /** IANA timezone for the project, so due times and "late" match where the visitor is. */
  timeZone?: string;
  /** Makes a Timestamp from epoch ms (the caller's SDK), for the tasks' due times. */
  toTimestamp?: (ms: number) => TimestampLike;
  /** Fill the whole month for every role (needs toTimestamp): past days done, the rest to come. */
  planMonth?: boolean;
}): DemoDoc[] {
  const { orgId, now, uidFor, toTimestamp } = opts;
  const timeZone = opts.timeZone ?? DEMO_TIMEZONE;
  const docs: DemoDoc[] = [];
  const add = (path: string, data: Record<string, unknown>) => docs.push({ path, data });
  const today = localDateIn(timeZone, new Date(now.toMillis()));
  const foreman = DEMO_PEOPLE.find((p) => p.role === 'foreman')!;
  const siteManager = DEMO_PEOPLE.find((p) => p.role === 'siteManager')!;

  // Forms for every role's path, plus an "as needed" inspection the site manager books.
  const demoTemplates: Record<string, TemplateBody> = Object.fromEntries(
    [
      ...DEFAULT_FORM_IDS,
      'quality-inspection',
      'hs-site-inspection',
      'environmental-inspection',
      'internal-audit',
      'management-review',
    ].map((id) => [id, STARTER_FORMS[id]!]),
  );

  // The standing jobs (Assign), one per starter form's usual schedule: everyone in its role.
  const monthStart = `${today.slice(0, 8)}01`;
  const jobs = Object.entries(demoTemplates).flatMap(([id, f]) => jobsFromForm(f, id, monthStart).map((job) => ({ job, form: f })));
  // A month of their tasks: earlier days done (with their lunchboxes opened), the rest to come.
  // The foreman's today is hand-made below, as in the Today mockup.
  const demoPeople = DEMO_PEOPLE.map((p) => ({ id: uidFor(p), role: p.role, projectIds: p.projectIds, zoneIds: p.zoneIds }));
  const planned: PlannedTask[] =
    opts.planMonth && toTimestamp
      ? jobs
          .flatMap(({ job, form }) =>
            planJob({ job, form, projectId: PROJECT, people: demoPeople, projectZoneIds: [ZONE_A, ZONE_B], timezone: timeZone, from: monthStart, to: monthEndOf(today), toTimestamp }),
          )
          .filter((p) => !(p.task.assigneeId === uidFor(foreman) && p.task.date === today))
          .map((p) =>
            p.task.date < today ? { ...p, task: { ...p.task, status: 'reviewed', doneOn: p.task.date, doneAt: p.task.dueAt } } : p,
          )
      : [];
  const pastLunchboxes = (uid: string): Record<string, OpenedLunchbox[]> => {
    const mine = planned.filter((p) => p.task.assigneeId === uid).map((p) => ({ ...p.task, id: p.id }));
    const days = [...new Set(mine.filter((t) => t.date < today).map((t) => t.date))];
    return Object.fromEntries(
      days.map((d, i) => [
        d,
        dayHalves(mine, d).flatMap((half, h) => (half.length ? [{ box: (h + 1) as 1 | 2, tier: i % 3 ? 'gold' : 'silver', xp: i % 3 ? 45 : 30, bonus: null }] : [])),
      ]),
    );
  };

  /** The streak calendar: the last `streak` work days were kept. */
  const pastStreakDays = (p: DemoPerson): Record<string, StreakDayResult> => {
    const days: Record<string, StreakDayResult> = {};
    let kept = 0;
    for (let d = addDays(today, -1), n = 0; kept < p.streak && n < 62; d = addDays(d, -1), n++) {
      if (!isWorkday(d)) continue;
      days[d] = 'kept';
      kept++;
    }
    return trimStreakDays(days, today);
  };

  add(paths.org(orgId), {
    ...orgSchema.parse({
      name: 'Demo Construction Ltd',
      dailyXpCap: 300,
      createdAt: now,
      demo: opts.expiresAt !== undefined,
      ...(opts.expiresAt ? { expiresAt: opts.expiresAt } : {}),
      // The demo shows every add-on (and is App Review's way in).
      addOns: { export: true },
    }),
  });

  add(
    `${paths.projects(orgId)}/${PROJECT}`,
    projectSchema.parse({ name: 'Riverside Apartments', timezone: timeZone, address: '12 River Road', baselineId: null, createdAt: now }),
  );

  for (const [id, name] of [
    [ZONE_A, 'Block A'],
    [ZONE_B, 'Block B'],
  ] as const) {
    add(`${paths.zones(orgId)}/${id}`, zoneSchema.parse({ name, projectId: PROJECT, geofence: null, createdAt: now }));
  }

  for (const p of DEMO_PEOPLE) {
    add(
      `${paths.users(orgId)}/${uidFor(p)}`,
      userSchema.parse({
        name: p.name,
        email: p.email,
        avatar: p.avatar,
        role: p.role,
        projectIds: p.projectIds,
        zoneIds: p.zoneIds,
        xpTotal: p.xpTotal,
        streak: p.streak,
        bestStreak: p.streak + 4,
        streakDays: pastStreakDays(p),
        // Grace passed 7 days a while ago and hasn't opened that lunchbox yet.
        streakBoxes: p.key === 'foreman' ? [7] : [],
        streakFreezes: p.key === 'foreman' ? 1 : 0,
        league: p.league,
        // Grace came second in Bronze last week and moved up.
        lastLeague: p.key === 'foreman' ? { weekId: isoWeekId(addDays(today, -7)), tier: 'bronze', rank: 2, points: 112, move: 'up' } : null,
        reviewAccuracy: null,
        lunchboxes: pastLunchboxes(uidFor(p)),
        createdAt: now,
      }),
    );
  }

  for (const [id, template] of Object.entries(demoTemplates)) {
    // Its schedule is already the jobs below (jobsMade), so the hourly job doesn't move it again.
    add(`${paths.taskTemplates(orgId)}/${id}`, { ...taskTemplateSchema.parse({ ...template, createdAt: now }), jobsMade: true });
  }
  for (const { job } of jobs) {
    const { id, ...data } = job;
    add(`${paths.schedules(orgId)}/${id}`, scheduleSchema.parse({ ...data, createdAt: now }));
  }

  // This week's league: everyone in Silver 1 with some made-up rivals, ranked by points.
  const players = [
    ...DEMO_PEOPLE.filter((p) => p.role !== 'admin').map((p) => ({ userId: uidFor(p), name: p.name, avatar: p.avatar, costume: undefined, weeklyXp: p.weeklyXp, par: p.par })),
    ...DEMO_RIVALS.map((r) => ({ ...r, userId: r.id })),
  ].map((m) => ({ ...m, points: leaguePoints(m.weeklyXp, m.par) }));
  rankGroup(players).forEach((m, i) => {
    add(
      `${paths.leagueMembers(orgId, isoWeekId(today))}/${m.userId}`,
      leagueMemberSchema.parse({ userId: m.userId, name: m.name, avatar: m.avatar, costume: m.costume ?? null, tier: 'silver', group: firstGroup('silver'), weeklyXp: m.weeklyXp, par: m.par, points: m.points, rank: i + 1 }),
    );
  });

  // The foreman's day, as in the Today mockup. In real companies the hourly job creates these.
  const task = (key: string, fields: Record<string, unknown>) =>
    add(
      `${paths.tasks(orgId)}/${(fields.date as string | undefined) ?? today}-${key}`,
      taskSchema.parse({
        kind: 'recurring',
        assigneeId: uidFor(foreman),
        assignedById: null,
        zoneId: ZONE_A,
        projectId: PROJECT,
        date: today,
        dueAt: null,
        status: 'open',
        dependsOn: [],
        parentTaskId: null,
        submissionId: null,
        createdAt: now,
        ...fields,
      }),
    );
  // Due times order the path: two before lunch (lunchbox 1), two after (lunchbox 2).
  const dueAt = (time: string) => toTimestamp?.(zonedTimeToUtc(today, time, timeZone)) ?? null;
  task('toolbox', { kind: 'assigned', title: 'Toolbox talk', templateId: null, assignedById: uidFor(siteManager), status: 'reviewed', dueAt: dueAt('07:30'), order: 0, xp: 10 });
  task('report', { title: 'Daily site report', templateId: 'daily-site-report', dueAt: dueAt('18:00'), order: 1, xp: 50 });
  task('rebar', { kind: 'assigned', title: 'Rebar check', templateId: 'rebar-hold-point', assignedById: uidFor(siteManager), dueAt: dueAt('11:00'), order: 2, xp: 30 });
  task('pour', {
    dueAt: dueAt('14:00'),
    kind: 'assigned',
    title: 'Pour slab B',
    templateId: null,
    assignedById: uidFor(siteManager),
    status: 'locked',
    dependsOn: [`${today}-rebar`],
    order: 3,
    xp: 40,
  });
  // Inspections the site manager has booked for later.
  for (const ahead of [2, 9]) {
    const date = addDays(today, ahead);
    task(`inspection`, {
      kind: 'assigned',
      title: STARTER_FORMS['quality-inspection']!.name,
      templateId: 'quality-inspection',
      assignedById: uidFor(siteManager),
      date,
      dueAt: toTimestamp?.(zonedTimeToUtc(date, '15:00', timeZone)) ?? null,
      order: 5,
      xp: STARTER_FORMS['quality-inspection']!.xp,
    });
  }

  for (const p of planned) add(`${paths.tasks(orgId)}/${p.id}`, taskSchema.parse({ ...p.task, createdAt: now }));

  // XP history for this week's earlier days (3★, on time), so the XP screen has something to explain.
  for (const p of planned.filter((x) => x.task.date < today && x.task.date >= weekStartOf(today))) {
    add(
      `${paths.xpEvents(orgId)}/demo_${p.id}`,
      xpEventSchema.parse({
        userId: p.task.assigneeId,
        source: 'review',
        base: p.task.xp,
        multiplier: 1.5,
        breakdown: { stars: 1.5, earliness: 1, speed: 1 },
        label: p.task.title,
        amount: Math.round(p.task.xp * 1.5),
        date: p.task.date,
        taskId: p.id,
        reviewId: 'demo',
        createdAt: now,
      }),
    );
  }

  // The foreman's last report, waiting on the site manager's path to be reviewed.
  const lastReport = planned.filter((p) => p.task.assigneeId === uidFor(foreman) && p.task.date < today && p.task.templateId === 'daily-site-report').at(-1);
  if (lastReport) {
    const reportPath = `${paths.tasks(orgId)}/${lastReport.id}`;
    const done = docs.find((d) => d.path === reportPath)!;
    done.data = { ...done.data, status: 'submitted', submissionId: lastReport.id };
    add(`${paths.submissions(orgId)}/${lastReport.id}`, {
      taskId: lastReport.id,
      templateId: 'daily-site-report',
      authorId: uidFor(foreman),
      zoneId: ZONE_A,
      answers: { weather: 'Sunny', labour: 14, photos: [], delays: 'None', tomorrow: 'Block A level 2 slab: finish rebar, book the pour.' },
      photos: [],
      gps: null,
      startedAt: lastReport.task.dueAt,
      capturedAt: lastReport.task.dueAt,
      syncedAt: lastReport.task.dueAt,
    });
    add(
      `${paths.tasks(orgId)}/review_${lastReport.id}`,
      taskSchema.parse({
        kind: 'review',
        title: `Review ${foreman.name.split(' ')[0]}'s daily site report`,
        templateId: null,
        assigneeId: uidFor(siteManager),
        assignedById: null,
        zoneId: ZONE_A,
        projectId: PROJECT,
        date: today,
        dueAt: null,
        status: 'open',
        dependsOn: [],
        parentTaskId: null,
        order: 0,
        xp: REVIEW_XP,
        submissionId: lastReport.id,
        createdAt: now,
      }),
    );
  }

  return docs;
}
