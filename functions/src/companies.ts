import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  ADD_ONS,
  paths,
  procoreConnectionSchema,
  staffAddOnInputSchema,
  staffCompanyInputSchema,
  type StaffAddOnInput,
  type CompaniesList,
  type CompanyDetail,
  type CompanyRow,
  type FormCategory,
  type Role,
} from '@site-streak/shared';

// Companies, read-only, for the back-of-house tool (docs/BACK_OF_HOUSE.md, part 4), except the
// paid add-on switches (staffSetAddOn), which are logged. The staff
// claim opens no company in the rules: staff see companies only through these two functions,
// and opening one logs the look first (ops/looks/log).

type Staff = { uid: string; email: string };

function requireStaff(request: CallableRequest): Staff {
  if (request.auth?.token.staff !== true) throw new HttpsError('permission-denied', 'Staff only.');
  return { uid: request.auth.uid, email: request.auth.token.email ?? '' };
}

const msOf = (time: string | undefined | null) => (time ? Date.parse(time) || 0 : 0);
const lastActiveOf = (u: { metadata: { lastRefreshTime?: string | null; lastSignInTime: string } }) => Math.max(msOf(u.metadata.lastRefreshTime), msOf(u.metadata.lastSignInTime)) || null;

/** The latest time anyone in each company had the app open, from every sign-in account. */
async function lastActiveByCompany() {
  const latest = new Map<string, number>();
  let pageToken: string | undefined;
  do {
    const page = await getAuth().listUsers(1000, pageToken);
    for (const u of page.users) {
      const orgId = u.customClaims?.orgId;
      const at = lastActiveOf(u);
      if (typeof orgId === 'string' && at && at > (latest.get(orgId) ?? 0)) latest.set(orgId, at);
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return latest;
}

async function companyRow(orgId: string, data: FirebaseFirestore.DocumentData, lastActive: Map<string, number>): Promise<CompanyRow> {
  const db = getFirestore();
  const [people, projects, procore] = await Promise.all([
    db.collection(paths.users(orgId)).count().get(),
    db.collection(paths.projects(orgId)).count().get(),
    db.doc(`${paths.connections(orgId)}/procore`).get(),
  ]);
  const link = procore.exists ? procoreConnectionSchema.safeParse(procore.data()) : null;
  return {
    id: orgId,
    name: String(data.name ?? orgId),
    createdAt: (data.createdAt as Timestamp | undefined)?.toMillis() ?? 0,
    people: people.data().count,
    projects: projects.data().count,
    lastActiveAt: lastActive.get(orgId) ?? null,
    dashboardOn: data.dashboardOn === true,
    openLeague: data.openLeague === true,
    addOns: ADD_ONS.filter((a) => (data.addOns as Record<string, unknown> | undefined)?.[a] === true),
    procore: link?.success ? link.data.companyName : null,
  };
}

/** Every real company, newest first, and how many demo sandboxes exist. Not logged: names and counts only. */
export async function staffCompaniesFor(): Promise<CompaniesList> {
  const db = getFirestore();
  const [real, demos, lastActive] = await Promise.all([
    db.collection('orgs').where('demo', '==', false).get(),
    db.collection('orgs').where('demo', '==', true).count().get(),
    lastActiveByCompany(),
  ]);
  const companies = await Promise.all(real.docs.map((d) => companyRow(d.id, d.data(), lastActive)));
  return { companies: companies.sort((a, b) => b.createdAt - a.createdAt), demoSandboxes: demos.data().count };
}

/** Recent reports listed on a company's page. */
const REPORTS = 20;

/** One company, read-only. The look is logged before anything is read. */
export async function staffCompanyFor(staff: Staff, orgId: string): Promise<CompanyDetail> {
  const db = getFirestore();
  const org = await db.doc(paths.org(orgId)).get();
  if (!org.exists) throw new HttpsError('not-found', 'No such company.');
  await db.collection(paths.looks).add({ staffUid: staff.uid, staffEmail: staff.email, orgId, orgName: String(org.get('name') ?? orgId), at: Timestamp.now() });

  const [projects, zones, users, forms, reports] = await Promise.all([
    db.collection(paths.projects(orgId)).get(),
    db.collection(paths.zones(orgId)).get(),
    db.collection(paths.users(orgId)).get(),
    db.collection(paths.taskTemplates(orgId)).get(),
    db.collection(paths.submissions(orgId)).orderBy('syncedAt', 'desc').limit(REPORTS).get(),
  ]);

  // Each person's last time in the app, from their sign-in accounts (100 at a time).
  const seen = new Map<string, number | null>();
  const ids = users.docs.map((d) => d.id);
  for (let i = 0; i < ids.length; i += 100) {
    const { users: found } = await getAuth().getUsers(ids.slice(i, i + 100).map((uid) => ({ uid })));
    for (const u of found) seen.set(u.uid, lastActiveOf(u));
  }

  const name = new Map(users.docs.map((d) => [d.id, String(d.get('name') ?? '')]));
  const zoneName = new Map(zones.docs.map((d) => [d.id, String(d.get('name') ?? '')]));
  const formName = new Map(forms.docs.map((d) => [d.id, String(d.get('name') ?? '')]));
  const latest = Math.max(0, ...[...seen.values()].map((t) => t ?? 0));
  const row = await companyRow(orgId, org.data()!, new Map(latest ? [[orgId, latest]] : []));

  return {
    company: { ...row, dailyXpCap: Number(org.get('dailyXpCap') ?? 0) },
    projects: projects.docs
      .map((p) => ({
        id: p.id,
        name: String(p.get('name') ?? ''),
        timezone: String(p.get('timezone') ?? ''),
        zones: zones.docs.filter((z) => z.get('projectId') === p.id).map((z) => String(z.get('name') ?? '')).sort(),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    people: users.docs
      .map((u) => ({ id: u.id, name: String(u.get('name') ?? ''), role: u.get('role') as Role, lastActiveAt: seen.get(u.id) ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    forms: forms.docs
      .filter((f) => f.get('deleted') !== true)
      .map((f) => ({
        id: f.id,
        name: String(f.get('name') ?? ''),
        category: (f.get('category') ?? 'other') as FormCategory,
        role: f.get('role') as Role,
        frequency: String(f.get('frequency') ?? ''),
        active: f.get('active') === true,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    // Which form, when, where and by whom: never the answers or photos.
    reports: reports.docs.map((r) => ({
      id: r.id,
      form: formName.get(String(r.get('templateId'))) || 'Task',
      zone: r.get('zoneId') ? (zoneName.get(String(r.get('zoneId'))) ?? null) : null,
      by: name.get(String(r.get('authorId'))) ?? 'Former member',
      at: (r.get('syncedAt') as Timestamp | undefined)?.toMillis() ?? 0,
    })),
  };
}

export const staffCompanies = onCall(async (request) => {
  requireStaff(request);
  return staffCompaniesFor();
});

export const staffCompany = onCall(async (request) => {
  const staff = requireStaff(request);
  const input = staffCompanyInputSchema.safeParse(request.data);
  if (!input.success) throw new HttpsError('invalid-argument', 'Which company?');
  return staffCompanyFor(staff, input.data.orgId);
});

/**
 * Switches a paid add-on on or off for a real company (never a demo sandbox, which has them all),
 * and logs who did it with the looks, so the whole team sees it.
 */
export async function staffSetAddOnFor(staff: Staff, input: StaffAddOnInput) {
  const db = getFirestore();
  const ref = db.doc(paths.org(input.orgId));
  const org = await ref.get();
  if (!org.exists) throw new HttpsError('not-found', 'No such company.');
  if (org.get('demo') === true) throw new HttpsError('failed-precondition', 'Demo sandboxes have every add-on.');
  await ref.update({ [`addOns.${input.addOn}`]: input.on });
  await db.collection(paths.looks).add({
    staffUid: staff.uid,
    staffEmail: staff.email,
    orgId: input.orgId,
    orgName: String(org.get('name') ?? input.orgId),
    at: Timestamp.now(),
    change: `${input.addOn} add-on ${input.on ? 'on' : 'off'}`,
  });
  return { on: input.on };
}

export const staffSetAddOn = onCall(async (request) => {
  const staff = requireStaff(request);
  const input = staffAddOnInputSchema.safeParse(request.data);
  if (!input.success) throw new HttpsError('invalid-argument', 'Which company and add-on?');
  return staffSetAddOnFor(staff, input.data);
});
