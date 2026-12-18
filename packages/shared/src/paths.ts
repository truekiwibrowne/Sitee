// Firestore paths, so the web app, functions, seed and rules tests all agree.
// Everything lives under orgs/{orgId}/ so several companies can share one project.

const org = (orgId: string) => `orgs/${orgId}`;

export const paths = {
  org,
  projects: (orgId: string) => `${org(orgId)}/projects`,
  zones: (orgId: string) => `${org(orgId)}/zones`,
  users: (orgId: string) => `${org(orgId)}/users`,
  /** People who deleted their account: just the name and role their reports, photos and reviews still show. */
  formerMembers: (orgId: string) => `${org(orgId)}/formerMembers`,
  taskTemplates: (orgId: string) => `${org(orgId)}/taskTemplates`,
  tasks: (orgId: string) => `${org(orgId)}/tasks`,
  schedules: (orgId: string) => `${org(orgId)}/schedules`,
  submissions: (orgId: string) => `${org(orgId)}/submissions`,
  reviews: (orgId: string) => `${org(orgId)}/reviews`,
  xpEvents: (orgId: string) => `${org(orgId)}/xpEvents`,
  /** Connections to other programs, e.g. connections/procore (docs/INTEGRATIONS.md). */
  connections: (orgId: string) => `${org(orgId)}/connections`,
  /** Reports waiting to be sent on to other programs, or sent. */
  outbox: (orgId: string) => `${org(orgId)}/outbox`,
  /** The company dashboard's summary (dashboard/live), written only by Cloud Functions. */
  dashboard: (orgId: string) => `${org(orgId)}/dashboard`,
  /** The admin's own charts for the dashboard, with counts kept by Cloud Functions. */
  dashCharts: (orgId: string) => `${org(orgId)}/dashCharts`,
  /** Office TVs paired to the company, and their settings. */
  displays: (orgId: string) => `${org(orgId)}/displays`,
  /** TVs waiting to be paired, by code. Outside every company. */
  tvPairings: 'tvPairings',
  /** Support tickets from the app, outside every company (packages/shared/src/support.ts). */
  supportTickets: 'supportTickets',
  /** Every email sent (or not) by Cloud Functions, for the back-of-house tool. Staff read it. */
  mailLog: 'ops/mail/log',
  /** Daily usage numbers (packages/shared/src/usage.ts), written by the hourly job. Staff read them. */
  usageDays: 'ops/metrics/days',
  /** Who opened which company in the back-of-house tool (packages/shared/src/ops.ts). Staff read it. */
  looks: 'ops/looks/log',
  /** App installs checking in once a day (packages/shared/src/devices.ts). Staff read them. */
  devices: 'devices',
  leagueMembers: (orgId: string, weekId: string) => `${org(orgId)}/leagues/${weekId}/members`,
  /** Open leagues, between companies: first name, character and standing only. Outside every org. */
  openLeagueMembers: (weekId: string) => `openLeagues/${weekId}/members`,
  /** The open-league week running now (Cloud Functions only). */
  openLeagueState: 'system/openLeague',
  /** What email reminders have gone to whom (packages/shared/src/reminders.ts). Cloud Functions only. */
  reminders: (orgId: string) => `${org(orgId)}/reminders`,
  quests: (orgId: string) => `${org(orgId)}/quests`,
  trainingModules: (orgId: string) => `${org(orgId)}/trainingModules`,
  trainingSessions: (orgId: string) => `${org(orgId)}/trainingSessions`,
  attendance: (orgId: string) => `${org(orgId)}/attendance`,
  competencies: (orgId: string) => `${org(orgId)}/competencies`,
  boqItems: (orgId: string) => `${org(orgId)}/boqItems`,
  /** Each project's earned value plan (packages/shared/src/earnedValue.ts), by project id. */
  evPlans: (orgId: string) => `${org(orgId)}/evPlans`,
  /** One earned value snapshot per report, by date (written by Cloud Functions). */
  evSnapshots: (orgId: string, projectId: string) => `${org(orgId)}/evPlans/${projectId}/snapshots`,
  progressEntries: (orgId: string) => `${org(orgId)}/progressEntries`,
} as const;

/** Root collection of pending invites, keyed by lower-case email (the invitee doesn't know the org yet). */
export const invitePath = (email: string) => `invites/${email.trim().toLowerCase()}`;

/** Path segment for project-level tasks, which have no zone. Storage rules expect it. */
export const NO_ZONE = 'project';

/** Storage path for the company logo on exported PDFs (PNG or JPEG, uploaded by an admin). */
export const logoPath = (orgId: string) => `orgs/${orgId}/branding/logo`;

/** Storage path for a report photo. Photos never go in the repo. */
export const photoPath = (orgId: string, zoneId: string | null, submissionId: string, photoId: string) =>
  `orgs/${orgId}/zones/${zoneId ?? NO_ZONE}/submissions/${submissionId}/${photoId}.jpg`;
