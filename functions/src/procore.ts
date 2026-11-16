import { randomBytes } from 'node:crypto';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall, onRequest, type CallableRequest } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import {
  dailyLogEntries,
  EV_MAX_PACKAGES,
  isDocId,
  outboxSchema,
  paths,
  photoPath,
  procoreConnectionSchema,
  projectSchema,
  SEND_RETRY_MINUTES,
  submissionSchema,
  taskSchema,
  taskTemplateSchema,
  userSchema,
  zoneSchema,
  type ProcoreBudget,
  type ProcoreBudgetPackage,
  type ProcoreConnection,
} from '@site-streak/shared';
import { requireAdmin } from './admin.js';
import { caller, canPlan, type Who } from './earnedValue.js';

// Sending reports on to Procore (docs/INTEGRATIONS.md). Site Streak is one Procore "data
// connection" app; each company's Procore admin installs it, which gives it a service account
// in their Procore with the permissions it asks for. We sign in as the app (client credentials)
// and send to whichever company a report belongs to.
//
// Because one app reaches every company that installed it, linking needs proof: the Site
// Streak admin signs in with Procore once (authorization code), which tells us the Procore
// companies they belong to. Their Procore login isn't kept.
//
// Reports go through an outbox (orgs/{orgId}/outbox): one job per report, sent by onOutboxWrite,
// retried by the hourly job (which only bumps `wake`, so it doesn't need the secret).

/**
 * Set with `firebase functions:secrets:set PROCORE_CLIENT_SECRET` (locally: functions/.secret.local).
 * Only declared once PROCORE_CLIENT_ID is in functions/.env: the deploy checks every declared
 * secret exists, so until Procore is set up the functions deploy without it and just say
 * "Procore isn't set up yet".
 */
const procoreClientSecret = process.env.PROCORE_CLIENT_ID ? defineSecret('PROCORE_CLIENT_SECRET') : null;

/** Not secret: functions/.env (PROCORE_CLIENT_ID, PROCORE_REDIRECT_URI; the bases only to point at Procore's sandbox). */
function procoreConfig() {
  const clientId = process.env.PROCORE_CLIENT_ID;
  const clientSecret = process.env.PROCORE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return {
    clientId,
    clientSecret,
    login: process.env.PROCORE_LOGIN_BASE ?? 'https://login.procore.com',
    api: process.env.PROCORE_API_BASE ?? 'https://api.procore.com',
    redirectUri: process.env.PROCORE_REDIRECT_URI ?? '',
  };
}
type ProcoreConfig = NonNullable<ReturnType<typeof procoreConfig>>;

/** `retry`: worth trying again later (Procore busy or down), rather than something to fix. */
export class ProcoreError extends Error {
  constructor(
    message: string,
    readonly retry: boolean,
    /** Procore's HTTP status, when it answered. */
    readonly status?: number,
  ) {
    super(message);
  }
}

let appToken: { key: string; token: string; expiresAt: number } | null = null;

/** The app's own access token (client credentials), reused until shortly before it expires. */
async function procoreAppToken(cfg: ProcoreConfig): Promise<string> {
  const key = `${cfg.login}|${cfg.clientId}`;
  if (appToken?.key === key && appToken.expiresAt > Date.now() + 60_000) return appToken.token;
  const res = await fetch(`${cfg.login}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: cfg.clientId, client_secret: cfg.clientSecret }),
  });
  if (!res.ok) throw new ProcoreError(`Procore sign-in failed (${res.status}).`, res.status >= 500, res.status);
  const body = (await res.json()) as { access_token: string; expires_in?: number };
  appToken = { key, token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return body.access_token;
}

async function procoreFetch<T>(cfg: ProcoreConfig, token: string, path: string, init: { method?: string; companyId?: number; json?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  if (init.companyId) headers['Procore-Company-Id'] = String(init.companyId);
  if (init.json !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${cfg.api}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.form ?? (init.json !== undefined ? JSON.stringify(init.json) : undefined),
  });
  if (res.ok) return (await res.json()) as T;
  if (res.status === 401) appToken = null;
  const detail = await res.text().catch(() => '');
  const why =
    res.status === 403 ? 'Site Streak’s Procore app doesn’t have permission. Check its permissions in Procore (Company Admin → App Management).'
    : res.status === 404 ? 'Not found in Procore. Check the project match in Company → Connections.'
    : res.status === 422 ? `Procore didn’t accept it: ${detail.slice(0, 200)}`
    : `Procore answered ${res.status}.`;
  throw new ProcoreError(why, res.status === 401 || res.status === 429 || res.status >= 500, res.status);
}

// ---- Linking a company -----------------------------------------------------------------

const linkRef = (orgId: string) => getFirestore().doc(`${paths.org(orgId)}/private/procoreLink`);
const connectionRef = (orgId: string) => getFirestore().doc(`${paths.connections(orgId)}/procore`);
/** The companies to pick from, readable by the admin (the link itself stays server-only). */
const choicesRef = (orgId: string) => getFirestore().doc(`${paths.connections(orgId)}/procoreChoices`);

/** Admin: where to send them to sign in with Procore. */
export async function startProcoreLinkFor(admin: { uid: string; orgId: string }) {
  const cfg = procoreConfig();
  if (!cfg || !cfg.redirectUri) throw new HttpsError('failed-precondition', 'Procore isn’t set up on this server yet.');
  const nonce = randomBytes(16).toString('hex');
  await linkRef(admin.orgId).set({ nonce, uid: admin.uid, expiresAt: Timestamp.fromMillis(Date.now() + 15 * 60_000), companies: [] });
  const url = new URL(`${cfg.login}/oauth/authorize`);
  url.search = new URLSearchParams({ response_type: 'code', client_id: cfg.clientId, redirect_uri: cfg.redirectUri, state: `${admin.orgId}.${nonce}` }).toString();
  return { url: url.toString() };
}

type ProcoreCompany = { id: number; name: string };

/** Links the company once the app can reach it (its Procore admin has installed Site Streak). */
async function linkCompany(cfg: ProcoreConfig, orgId: string, uid: string, company: ProcoreCompany) {
  try {
    await procoreFetch(cfg, await procoreAppToken(cfg), `/rest/v1.0/projects?company_id=${company.id}`, { companyId: company.id });
  } catch (err) {
    // 401/403 with the app's own login: the company hasn't installed the app, so its
    // service account can't see the company yet.
    if (err instanceof ProcoreError && (!err.retry || err.status === 401 || err.status === 403)) {
      throw new ProcoreError(`Site Streak isn’t installed in ${company.name}’s Procore yet. Ask your Procore admin to install it (Company Admin → App Management → Install Custom App), then connect again.`, false);
    }
    throw err;
  }
  const existing = await connectionRef(orgId).get();
  const same = existing.exists && existing.get('companyId') === company.id;
  await connectionRef(orgId).set({
    companyId: company.id,
    companyName: company.name,
    linkedAt: FieldValue.serverTimestamp(),
    linkedById: uid,
    projects: same ? (existing.get('projects') ?? {}) : {},
  });
  await linkRef(orgId).delete();
  await choicesRef(orgId).delete();
}

/** Procore sends the admin back here after they sign in. Returns a small page to show them. */
export async function procoreCallbackFor(query: { code?: string; state?: string; error?: string }): Promise<{ status: number; message: string }> {
  const cfg = procoreConfig();
  if (!cfg) return { status: 500, message: 'Procore isn’t set up on this server yet.' };
  if (query.error || !query.code || !query.state) return { status: 400, message: 'Procore didn’t connect. Go back to Site Streak and try again.' };
  const [orgId, nonce] = query.state.split('.');
  const link = isDocId(orgId) ? await linkRef(orgId).get() : null;
  if (!orgId || !link?.exists || link.get('nonce') !== nonce || (link.get('expiresAt') as Timestamp).toMillis() < Date.now()) {
    return { status: 400, message: 'That link has expired. Go back to Site Streak and press Connect again.' };
  }
  try {
    const res = await fetch(`${cfg.login}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: query.code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri }),
    });
    if (!res.ok) return { status: 400, message: 'Procore didn’t accept the sign-in. Go back to Site Streak and try again.' };
    const { access_token } = (await res.json()) as { access_token: string };
    // The companies this person belongs to in Procore: the proof. Their token isn't kept.
    const companies = (await procoreFetch<ProcoreCompany[]>(cfg, access_token, '/rest/v1.0/companies')).map((c) => ({ id: c.id, name: c.name }));
    if (companies.length === 0) return { status: 400, message: 'Your Procore login isn’t part of any company.' };
    if (companies.length > 1) {
      const expiresAt = Timestamp.fromMillis(Date.now() + 60 * 60_000);
      await linkRef(orgId).update({ companies, expiresAt });
      await choicesRef(orgId).set({ companies, expiresAt });
      return { status: 200, message: 'Signed in. Go back to Site Streak and pick which Procore company is yours.' };
    }
    await linkCompany(cfg, orgId, link.get('uid') as string, companies[0]!);
    return { status: 200, message: `Connected to ${companies[0]!.name} in Procore. You can close this and go back to Site Streak.` };
  } catch (err) {
    logger.warn('Procore link failed', { orgId, err: String(err) });
    return { status: 400, message: err instanceof ProcoreError ? err.message : 'Something went wrong connecting to Procore. Try again.' };
  }
}

/** Admin: after signing in with a login that belongs to several Procore companies, pick theirs. */
export async function chooseProcoreCompanyFor(admin: { uid: string; orgId: string }, companyId: number) {
  const cfg = procoreConfig();
  if (!cfg) throw new HttpsError('failed-precondition', 'Procore isn’t set up on this server yet.');
  const link = await linkRef(admin.orgId).get();
  const company = ((link.get('companies') as ProcoreCompany[] | undefined) ?? []).find((c) => c.id === companyId);
  if (!link.exists || !company || (link.get('expiresAt') as Timestamp).toMillis() < Date.now()) {
    throw new HttpsError('failed-precondition', 'Sign in with Procore again, then pick your company.');
  }
  try {
    await linkCompany(cfg, admin.orgId, admin.uid, company);
  } catch (err) {
    throw new HttpsError('failed-precondition', err instanceof Error ? err.message : 'Couldn’t connect.');
  }
  return { companyName: company.name };
}

/** Admin: the linked company's Procore projects, to match with Site Streak's. */
export async function procoreProjectsFor(admin: { uid: string; orgId: string }) {
  const cfg = procoreConfig();
  if (!cfg) throw new HttpsError('failed-precondition', 'Procore isn’t set up on this server yet.');
  const conn = await connectionRef(admin.orgId).get();
  if (!conn.exists) throw new HttpsError('failed-precondition', 'Connect Procore first.');
  const { companyId } = procoreConnectionSchema.parse(conn.data());
  try {
    const projects = await procoreFetch<{ id: number; name: string; active?: boolean }[]>(cfg, await procoreAppToken(cfg), `/rest/v1.0/projects?company_id=${companyId}`, { companyId });
    return { projects: projects.filter((p) => p.active !== false).map((p) => ({ id: p.id, name: p.name })) };
  } catch (err) {
    throw new HttpsError('unavailable', err instanceof Error ? err.message : 'Couldn’t reach Procore.');
  }
}

// ---- Importing projects ----------------------------------------------------------------

type ProcoreProject = {
  id: number;
  name: string;
  address?: string | null;
  city?: string | null;
  state_code?: string | null;
  zip?: string | null;
  country_code?: string | null;
  time_zone?: string | null;
  tz_name?: string | null;
};
type ProcoreLocation = { id: number; name: string; node_name?: string | null; parent_id: number | null };

/** A time zone Site Streak can use (IANA, e.g. "Africa/Kampala"), from Procore's, or null. */
function usableTimeZone(...candidates: (string | null | undefined)[]): string | null {
  for (const tz of candidates) {
    if (!tz) continue;
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone;
    } catch {
      // Not an IANA name, e.g. "Eastern Time (US & Canada)".
    }
  }
  return null;
}

/** A Procore project and its top-level locations (those become zones). */
async function procoreProjectWithLocations(cfg: ProcoreConfig, token: string, companyId: number, projectId: number) {
  const project = await procoreFetch<ProcoreProject>(cfg, token, `/rest/v1.0/projects/${projectId}?company_id=${companyId}`, { companyId });
  const locations: ProcoreLocation[] = [];
  for (let page = 1; page <= 20; page++) {
    const batch = await procoreFetch<ProcoreLocation[]>(cfg, token, `/rest/v1.0/projects/${projectId}/locations?page=${page}&per_page=100`, { companyId });
    locations.push(...batch);
    if (batch.length < 100) break;
  }
  const address = [project.address, project.city, project.state_code, project.zip, project.country_code].filter(Boolean).join(', ');
  const zones = locations
    .filter((l) => l.parent_id === null)
    .map((l) => ({ procoreLocationId: l.id, name: (l.node_name || l.name).trim() }))
    .filter((z) => z.name);
  return { project, address, zones };
}

async function linkedConnection(orgId: string) {
  const conn = await connectionRef(orgId).get();
  if (!conn.exists) throw new HttpsError('failed-precondition', 'Connect Procore first.');
  return procoreConnectionSchema.parse(conn.data());
}

/**
 * Admin: brings Procore projects in as Site Streak projects (name, address, time zone), with
 * their top-level locations as zones, matched for sending reports. Already-imported ones are skipped.
 */
export async function importProcoreProjectsFor(admin: { uid: string; orgId: string }, procoreProjectIds: number[]) {
  const cfg = procoreConfig();
  if (!cfg) throw new HttpsError('failed-precondition', 'Procore isn’t set up on this server yet.');
  const conn = await linkedConnection(admin.orgId);
  const db = getFirestore();
  const linked = new Set(Object.values(conn.projects));
  const existing = await db.collection(paths.projects(admin.orgId)).limit(1).get();
  // When Procore's time zone isn't one we can read, use the company's other projects' (or UTC), and say so.
  const fallbackTz = (existing.docs[0]?.get('timezone') as string | undefined) ?? 'UTC';
  const token = await procoreAppToken(cfg);
  let imported = 0;
  const checkTimeZone: string[] = [];
  for (const procoreId of [...new Set(procoreProjectIds)]) {
    if (linked.has(procoreId)) continue;
    let p: Awaited<ReturnType<typeof procoreProjectWithLocations>>;
    try {
      p = await procoreProjectWithLocations(cfg, token, conn.companyId, procoreId);
    } catch (err) {
      throw new HttpsError('unavailable', err instanceof Error ? err.message : 'Couldn’t reach Procore.');
    }
    const timezone = usableTimeZone(p.project.tz_name, p.project.time_zone) ?? fallbackTz;
    if (!usableTimeZone(p.project.tz_name, p.project.time_zone)) checkTimeZone.push(p.project.name);
    const projectRef = db.collection(paths.projects(admin.orgId)).doc();
    const batch = db.batch();
    batch.set(projectRef, { name: p.project.name.trim(), address: p.address, timezone, baselineId: null, createdAt: FieldValue.serverTimestamp() });
    for (const z of p.zones) {
      batch.set(db.collection(paths.zones(admin.orgId)).doc(), { name: z.name, projectId: projectRef.id, geofence: null, procoreLocationId: z.procoreLocationId, createdAt: FieldValue.serverTimestamp() });
    }
    batch.update(connectionRef(admin.orgId), { [`projects.${projectRef.id}`]: procoreId });
    await batch.commit();
    linked.add(procoreId);
    imported++;
  }
  return { imported, checkTimeZone };
}

/**
 * Admin: picks up changes from Procore for matched projects: new names and addresses, renamed
 * locations, new top-level locations. Zones are never deleted (tasks may use them), and the
 * time zone isn't changed here (that moves due times: change it in the project's settings).
 */
export async function refreshFromProcoreFor(admin: { uid: string; orgId: string }) {
  const cfg = procoreConfig();
  if (!cfg) throw new HttpsError('failed-precondition', 'Procore isn’t set up on this server yet.');
  const conn = await linkedConnection(admin.orgId);
  const db = getFirestore();
  const token = await procoreAppToken(cfg);
  const summary = { projects: 0, projectsRenamed: 0, zonesAdded: 0, zonesRenamed: 0, missing: [] as string[] };
  for (const [projectId, procoreId] of Object.entries(conn.projects)) {
    const projectRef = db.doc(`${paths.projects(admin.orgId)}/${projectId}`);
    const project = await projectRef.get();
    if (!project.exists) continue;
    let p: Awaited<ReturnType<typeof procoreProjectWithLocations>>;
    try {
      p = await procoreProjectWithLocations(cfg, token, conn.companyId, procoreId);
    } catch (err) {
      // 401/403 with the app's own login: the company hasn't installed the app, so its
    // service account can't see the company yet.
    if (err instanceof ProcoreError && (!err.retry || err.status === 401 || err.status === 403)) {
        summary.missing.push(project.get('name') as string);
        continue;
      }
      throw new HttpsError('unavailable', err instanceof Error ? err.message : 'Couldn’t reach Procore.');
    }
    summary.projects++;
    const batch = db.batch();
    const name = p.project.name.trim();
    if (name !== project.get('name') || p.address !== project.get('address')) {
      batch.update(projectRef, { name, address: p.address });
      if (name !== project.get('name')) summary.projectsRenamed++;
    }
    const zones = await db.collection(paths.zones(admin.orgId)).where('projectId', '==', projectId).get();
    for (const z of p.zones) {
      const byLocation = zones.docs.find((d) => d.get('procoreLocationId') === z.procoreLocationId);
      // A zone made in Site Streak with the same name gets linked rather than doubled.
      const byName = zones.docs.find((d) => d.get('procoreLocationId') === undefined && String(d.get('name')).toLowerCase() === z.name.toLowerCase());
      if (byLocation) {
        if (byLocation.get('name') !== z.name) {
          batch.update(byLocation.ref, { name: z.name });
          summary.zonesRenamed++;
        }
      } else if (byName) {
        batch.update(byName.ref, { procoreLocationId: z.procoreLocationId });
      } else {
        batch.set(db.collection(paths.zones(admin.orgId)).doc(), { name: z.name, projectId, geofence: null, procoreLocationId: z.procoreLocationId, createdAt: FieldValue.serverTimestamp() });
        summary.zonesAdded++;
      }
    }
    await batch.commit();
  }
  return summary;
}

// ---- An earned value plan from Procore's Budget ------------------------------------------
// docs/EARNED_VALUE.md, "From Procore". Read-only: one package per cost code (its budget lines,
// e.g. labour and materials, added together), the revised budget, and dates from Procore's
// Advanced Forecasting where it's set up. The person checks it as a draft and saves it as usual.

type BudgetView = { id: number; name?: string | null };
type DetailRow = {
  id?: number | null;
  cost_code_id?: number | null;
  cost_code?: string | null;
  original_budget_amount?: string | number | null;
  budget_modifications?: string | number | null;
  approved_cos?: string | number | null;
  revised_budget?: string | number | null;
  currency_configuration?: { currency_iso_code?: string | null } | null;
};
type ForecastRow = { budget_line_item_id?: number | null; start_date?: string | null; end_date?: string | null };

/** Procore sends amounts as numbers or strings ("20000.00"). */
function amount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  const n = Number(value.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** The revised budget: Procore's own column when the view has it, else original + changes. */
function revisedBudget(row: DetailRow) {
  return amount(row.revised_budget) ?? (amount(row.original_budget_amount) ?? 0) + (amount(row.budget_modifications) ?? 0) + (amount(row.approved_cos) ?? 0);
}

/** "03-300 - Cast-in-Place Concrete" as code and name. */
export function splitCostCode(text: string, costCodeId: number) {
  const t = text.trim();
  const m = t.match(/^(\S+)\s+[-–]\s+(.+)$/) ?? t.match(/^(\S*\d\S*)\s+(.+)$/);
  const [code, name] = m ? [m[1]!, m[2]!.trim()] : [String(costCodeId), t || `Cost code ${costCodeId}`];
  return { code: code.slice(0, 20), name: name.slice(0, 80) };
}

const isDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d);

/** Pages through a Procore list (100 at a time, up to 50 pages). */
async function allPages<T>(cfg: ProcoreConfig, token: string, path: string, companyId: number) {
  const out: T[] = [];
  for (let page = 1; page <= 50; page++) {
    const batch = await procoreFetch<T[]>(cfg, token, `${path}&page=${page}&per_page=100`, { companyId });
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

/** PMs on the project, construction managers and admins: the project's budget, as work packages. */
export async function procoreBudgetFor(who: Who, projectId: string): Promise<ProcoreBudget> {
  const cfg = procoreConfig();
  if (!cfg) throw new HttpsError('failed-precondition', 'Procore isn’t set up on this server yet.');
  if (!(await canPlan(who, projectId))) {
    throw new HttpsError('permission-denied', 'Only admins, construction managers and this project’s project managers can change its plan.');
  }
  const conn = await linkedConnection(who.orgId);
  const procoreId = conn.projects[projectId];
  if (!procoreId) throw new HttpsError('failed-precondition', 'This project isn’t matched to a Procore project yet. Your company admin can match it in Company → Connections.');
  const { companyId } = conn;
  const at = `project_id=${procoreId}`;
  try {
    const token = await procoreAppToken(cfg);
    const views = await procoreFetch<BudgetView[]>(cfg, token, `/rest/v1.0/budget_views?${at}`, { companyId });
    const view = views.find((v) => /standard/i.test(v.name ?? '')) ?? views[0];
    if (!view) throw new HttpsError('failed-precondition', 'This project has no budget in Procore yet.');
    const rows = await allPages<DetailRow>(cfg, token, `/rest/v1.0/budget_views/${view.id}/detail_rows?${at}`, companyId);

    // Dates, when the company uses Procore's Advanced Forecasting. Not there or not allowed: no dates.
    const datesByLine = new Map<number, { start: string; finish: string }>();
    try {
      const body = await procoreFetch<ForecastRow[] | { data?: ForecastRow[] }>(
        cfg,
        token,
        `/rest/v2.0/companies/${companyId}/projects/${procoreId}/advanced_forecastings/rows?budget_view_id=${view.id}`,
        { companyId },
      );
      for (const r of Array.isArray(body) ? body : (body.data ?? [])) {
        if (r.budget_line_item_id && isDate(r.start_date) && isDate(r.end_date) && r.end_date >= r.start_date) {
          datesByLine.set(r.budget_line_item_id, { start: r.start_date.slice(0, 10), finish: r.end_date.slice(0, 10) });
        }
      }
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      logger.info('No Advanced Forecasting dates from Procore', { orgId: who.orgId, projectId, err: err instanceof Error ? err.message : err });
    }

    const byCostCode = new Map<number, { text: string; budget: number; start: string | null; finish: string | null; undated: boolean }>();
    let currency: string | null = null;
    for (const row of rows) {
      if (!row.cost_code_id || !row.id) continue;
      const iso = row.currency_configuration?.currency_iso_code;
      if (!currency && iso && /^[A-Z]{3}$/.test(iso)) currency = iso;
      const dates = datesByLine.get(row.id);
      const sum = byCostCode.get(row.cost_code_id) ?? { text: row.cost_code ?? '', budget: 0, start: null, finish: null, undated: false };
      sum.budget += revisedBudget(row);
      // A cost code's dates run from its earliest line's start to its latest's finish; one line without dates leaves it without.
      if (!dates) sum.undated = true;
      else {
        sum.start = !sum.start || dates.start < sum.start ? dates.start : sum.start;
        sum.finish = !sum.finish || dates.finish > sum.finish ? dates.finish : sum.finish;
      }
      byCostCode.set(row.cost_code_id, sum);
    }
    const packages: ProcoreBudgetPackage[] = [];
    let skipped = 0;
    for (const [costCodeId, s] of byCostCode) {
      const budget = Math.round(s.budget * 100) / 100;
      if (!(budget > 0)) {
        skipped++;
        continue;
      }
      packages.push({ costCodeId, ...splitCostCode(s.text, costCodeId), budget, start: s.undated ? null : s.start, finish: s.undated ? null : s.finish });
    }
    packages.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    if (packages.length === 0) throw new HttpsError('failed-precondition', 'Procore’s budget for this project has no cost codes with money on them yet.');
    if (packages.length > EV_MAX_PACKAGES) throw new HttpsError('failed-precondition', `Procore’s budget has ${packages.length} cost codes; a plan can have up to ${EV_MAX_PACKAGES}.`);
    return { currency, packages, skipped, datesFromProcore: packages.some((p) => p.start) };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    if (err instanceof ProcoreError && err.status === 403) {
      throw new HttpsError('permission-denied', 'Site Streak’s Procore app can’t read this project’s Budget. Your company’s Procore admin can give it Budget access (Company Admin → App Management).');
    }
    throw new HttpsError('unavailable', err instanceof Error ? err.message : 'Couldn’t reach Procore.');
  }
}

// ---- Sending reports -------------------------------------------------------------------

const jobId = (submissionId: string) => `${submissionId}_procore`;

/** After a report is sent or reviewed: queues it for Procore if its form says so and Procore is connected. */
export async function queueProcoreSend(orgId: string, submissionId: string, moment: 'sent' | 'reviewed') {
  const db = getFirestore();
  const sub = submissionSchema.safeParse((await db.doc(`${paths.submissions(orgId)}/${submissionId}`).get()).data());
  if (!sub.success || !sub.data.templateId) return false;
  const template = taskTemplateSchema.safeParse((await db.doc(`${paths.taskTemplates(orgId)}/${sub.data.templateId}`).get()).data());
  if (!template.success || template.data.procore?.when !== moment) return false;
  if (!(await connectionRef(orgId).get()).exists) return false;
  const [task, author, zone] = await Promise.all([
    db.doc(`${paths.tasks(orgId)}/${sub.data.taskId}`).get(),
    db.doc(`${paths.users(orgId)}/${sub.data.authorId}`).get(),
    sub.data.zoneId ? db.doc(`${paths.zones(orgId)}/${sub.data.zoneId}`).get() : null,
  ]);
  const date = task.get('date') as string | undefined;
  const day = date ? new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : undefined;
  const label = [template.data.name, zone?.get('name') as string | undefined, day, author.get('name') as string | undefined]
    .filter(Boolean)
    .join(' · ');
  try {
    await db.doc(`${paths.outbox(orgId)}/${jobId(submissionId)}`).create({
      target: 'procore',
      submissionId,
      label,
      status: 'pending',
      attempts: 0,
      nextAttemptAt: null,
      lastError: null,
      parts: {},
      wake: 0,
      createdAt: FieldValue.serverTimestamp(),
      sentAt: null,
    });
    return true;
  } catch {
    return false; // Already queued.
  }
}

/** Everything about a report that goes into Procore. */
async function reportFor(orgId: string, submissionId: string) {
  const db = getFirestore();
  const sub = submissionSchema.parse((await db.doc(`${paths.submissions(orgId)}/${submissionId}`).get()).data());
  const task = taskSchema.parse((await db.doc(`${paths.tasks(orgId)}/${sub.taskId}`).get()).data());
  const template = taskTemplateSchema.parse((await db.doc(`${paths.taskTemplates(orgId)}/${sub.templateId}`).get()).data());
  const author = userSchema.parse((await db.doc(`${paths.users(orgId)}/${sub.authorId}`).get()).data());
  const zone = sub.zoneId ? zoneSchema.safeParse((await db.doc(`${paths.zones(orgId)}/${sub.zoneId}`).get()).data()) : null;
  const project = projectSchema.parse((await db.doc(`${paths.projects(orgId)}/${task.projectId}`).get()).data());
  const review = await db.collection(paths.reviews(orgId)).where('submissionId', '==', submissionId).limit(1).get();
  return { sub, task, template, author, project, zoneName: zone?.success ? zone.data.name : null, stars: (review.docs[0]?.get('stars') as number | undefined) ?? null };
}

/** Sends one report: a Notes entry with every answer and the photos, then a Manpower entry if matched. */
async function sendToProcore(cfg: ProcoreConfig, orgId: string, conn: ProcoreConnection, submissionId: string, parts: Record<string, number>, saveParts: (p: Record<string, number>) => Promise<void>) {
  const r = await reportFor(orgId, submissionId);
  const procoreProject = conn.projects[r.task.projectId];
  if (!procoreProject) throw new ProcoreError(`Match ${r.project.name} to a Procore project in Company → Connections, then try again.`, false);
  const send = r.template.procore ?? { target: 'dailyLog' as const, when: 'sent' as const, fields: {} };
  const entries = dailyLogEntries({ formName: r.template.name, zoneName: r.zoneName, authorName: r.author.name, stars: r.stars }, r.template.fields, r.sub.answers, send);
  const token = await procoreAppToken(cfg);
  const at = `/rest/v1.0/projects/${procoreProject}`;
  const done = { ...parts };

  if (!done.notes) {
    const form = new FormData();
    form.append('notes_log[comment]', entries.notes);
    form.append('notes_log[date]', r.task.date);
    const bucket = getStorage().bucket();
    for (const photo of r.sub.photos) {
      // The path comes from the phone: only this report's own photo folder is ever read, so a
      // report can't name another company's photo (or anything else in the bucket) to be sent on.
      if (photo.storagePath !== photoPath(orgId, r.sub.zoneId, r.sub.taskId, photo.id)) {
        logger.warn('Skipping a photo outside its report’s folder', { orgId, submissionId, path: photo.storagePath.slice(0, 200) });
        continue;
      }
      const [bytes] = await bucket.file(photo.storagePath).download();
      form.append('attachments[]', new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), `${photo.id}.jpg`);
    }
    const created = await procoreFetch<{ id: number }>(cfg, token, `${at}/notes_logs`, { method: 'POST', companyId: conn.companyId, form });
    done.notes = created.id;
    await saveParts(done);
  }
  if (entries.manpower && !done.manpower) {
    const created = await procoreFetch<{ id: number }>(cfg, token, `${at}/manpower_logs`, {
      method: 'POST',
      companyId: conn.companyId,
      json: { manpower_log: { date: r.task.date, ...entries.manpower, notes: `${r.template.name}${r.zoneName ? ` · ${r.zoneName}` : ''} (from Site Streak)` } },
    });
    done.manpower = created.id;
    await saveParts(done);
  }
}

/** Tries a queued job once: sent, or when to try again, or failed with why. */
export async function deliverProcore(orgId: string, id: string, now: Date = new Date()) {
  const cfg = procoreConfig();
  if (!cfg) {
    // No app keys on this server (e.g. local emulators): leave it queued.
    logger.warn('Procore not set up; leaving job queued', { orgId, id });
    return null;
  }
  const db = getFirestore();
  const ref = db.doc(`${paths.outbox(orgId)}/${id}`);
  const job = outboxSchema.parse((await ref.get()).data());
  if (job.status !== 'pending') return job.status;
  try {
    const conn = await connectionRef(orgId).get();
    if (!conn.exists) throw new ProcoreError('Procore isn’t connected. Connect it in Company → Connections.', false);
    await sendToProcore(cfg, orgId, procoreConnectionSchema.parse(conn.data()), job.submissionId, job.parts, (parts) => ref.update({ parts }).then(() => undefined));
    await ref.update({ status: 'sent', sentAt: FieldValue.serverTimestamp(), lastError: null, nextAttemptAt: null, attempts: job.attempts + 1 });
    return 'sent';
  } catch (err) {
    const attempts = job.attempts + 1;
    const retry = err instanceof ProcoreError ? err.retry : true;
    const wait = SEND_RETRY_MINUTES[attempts - 1];
    const giveUp = !retry || wait === undefined;
    logger.warn('Procore send failed', { orgId, id, attempts, err: String(err) });
    await ref.update({
      status: giveUp ? 'failed' : 'pending',
      attempts,
      lastError: err instanceof Error ? err.message : String(err),
      nextAttemptAt: giveUp ? null : Timestamp.fromMillis(now.getTime() + wait * 60_000),
    });
    return giveUp ? 'failed' : 'pending';
  }
}

/** Hourly: wakes jobs whose retry time has come. Only bumps `wake`, so the hourly job needs no secret. */
export async function wakeDueSends(now: Date = new Date()) {
  const due = await getFirestore()
    .collectionGroup('outbox')
    .where('status', '==', 'pending')
    .where('nextAttemptAt', '<=', Timestamp.fromDate(now))
    .get();
  for (const d of due.docs) await d.ref.update({ wake: FieldValue.increment(1), nextAttemptAt: null });
  return due.size;
}

/** Admin: try a failed (or waiting) job again now. */
export async function retrySendFor(admin: { orgId: string }, id: string) {
  const ref = getFirestore().doc(`${paths.outbox(admin.orgId)}/${id}`);
  const snap = await ref.get();
  if (!snap.exists || snap.get('status') === 'sent') throw new HttpsError('failed-precondition', 'Nothing to send again.');
  await ref.update({ status: 'pending', attempts: 0, nextAttemptAt: null, wake: FieldValue.increment(1) });
}

// ---- Cloud Functions -------------------------------------------------------------------

const withSecret = procoreClientSecret ? { secrets: [procoreClientSecret] } : {};
/** The company admin, in a real company: demo sandboxes can't link a real Procore company. */
const asAdmin = (request: CallableRequest) => {
  const admin = requireAdmin(request);
  if (request.auth?.token.demo === true) throw new HttpsError('permission-denied', 'Procore isn’t available in the demo. Create your company to connect it.');
  return admin;
};

export const startProcoreLink = onCall(withSecret, (request) => startProcoreLinkFor(asAdmin(request)));

export const procoreCallback = onRequest(withSecret, async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  const { status, message } = await procoreCallbackFor({ code: q.code, state: q.state, error: q.error });
  const safe = message.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);
  res
    .status(status)
    .type('html')
    .send(
      `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Site Streak · Procore</title><body style="font:700 18px system-ui;background:#FFF7E8;color:#24324A;padding:32px;max-width:420px;margin:auto">${safe}</body>`,
    );
});

export const chooseProcoreCompany = onCall(withSecret, (request) => {
  const companyId = (request.data as { companyId?: unknown })?.companyId;
  if (typeof companyId !== 'number') throw new HttpsError('invalid-argument', 'Which company?');
  return chooseProcoreCompanyFor(asAdmin(request), companyId);
});

export const procoreProjects = onCall(withSecret, (request) => procoreProjectsFor(asAdmin(request)));

export const importFromProcore = onCall(withSecret, (request) => {
  const ids = (request.data as { procoreProjectIds?: unknown })?.procoreProjectIds;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 50 || !ids.every((x) => Number.isInteger(x))) {
    throw new HttpsError('invalid-argument', 'Pick the Procore projects to bring in.');
  }
  return importProcoreProjectsFor(asAdmin(request), ids as number[]);
});

export const refreshFromProcore = onCall(withSecret, (request) => refreshFromProcoreFor(asAdmin(request)));

export const procoreBudget = onCall(withSecret, (request) => {
  const who = caller(request);
  if (request.auth?.token.demo === true) throw new HttpsError('permission-denied', 'Procore isn’t available in the demo. Create your company to connect it.');
  const projectId = (request.data as { projectId?: unknown })?.projectId;
  if (!isDocId(projectId)) throw new HttpsError('invalid-argument', 'Which project?');
  return procoreBudgetFor(who, projectId);
});

export const disconnectProcore = onCall(async (request) => {
  const admin = asAdmin(request);
  await connectionRef(admin.orgId).delete();
  await choicesRef(admin.orgId).delete();
  return { ok: true };
});

export const retrySend = onCall((request) => {
  const id = (request.data as { jobId?: unknown })?.jobId;
  if (!isDocId(id)) throw new HttpsError('invalid-argument', 'Which report?');
  return retrySendFor(asAdmin(request), id);
});

/** Sends a job when it's queued, and again whenever its `wake` is bumped (retries). */
export const onOutboxWrite = onDocumentWritten({ document: 'orgs/{orgId}/outbox/{jobId}', ...withSecret }, async (event) => {
  const before = event.data?.before;
  const after = event.data?.after;
  if (!after?.exists || after.get('status') !== 'pending') return;
  if (before?.exists && before.get('wake') === after.get('wake')) return;
  await deliverProcore(event.params.orgId, event.params.jobId);
});
