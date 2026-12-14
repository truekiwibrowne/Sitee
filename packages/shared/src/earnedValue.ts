import { z } from 'zod';
import { id, localDate, timestamp } from './common.js';
import { numericDate, type DateOrder } from './time.js';

// Planned value and earned value (docs/EARNED_VALUE.md). Each project has one plan: work
// packages with a budget and planned dates. Planned value spreads each package's budget evenly
// over the days from its planned start to its planned finish. Money is only ever seen by project
// managers on the project, construction managers and admins (firestore.rules).

export const EV_MAX_PACKAGES = 200;
/** Offered first in the currency list; any three-letter ISO code is allowed. */
export const COMMON_CURRENCIES = ['UGX', 'KES', 'TZS', 'RWF', 'ZAR', 'USD', 'EUR', 'GBP', 'NZD', 'AUD', 'THB'] as const;

const currency = z.string().regex(/^[A-Z]{3}$/, 'Use a three-letter currency code, like UGX or USD.');

export const workPackageSchema = z
  .object({
    /** Stable across edits and uploads, so weekly progress keeps pointing at the same package. */
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    code: z.string().trim().min(1).max(20),
    name: z.string().trim().min(1).max(80),
    budget: z.number().positive().max(1e13),
    start: localDate,
    finish: localDate,
    /** Optional: where on site it is. */
    zoneId: z.string().nullable().default(null),
    /** The Procore cost code it was brought in from (procoreBudget), so a refresh finds it again. */
    procoreCostCodeId: z.number().int().positive().nullable().default(null),
  })
  .refine((p) => p.finish >= p.start, { message: 'A package can’t finish before it starts.' });
export type WorkPackage = z.infer<typeof workPackageSchema>;

const packagesSchema = z
  .array(workPackageSchema)
  .max(EV_MAX_PACKAGES)
  .superRefine((packages, ctx) => {
    const codes = new Set<string>();
    const ids = new Set<string>();
    for (const p of packages) {
      const code = p.code.toLowerCase();
      if (codes.has(code)) ctx.addIssue({ code: 'custom', message: `The code ${p.code} is used twice.` });
      if (ids.has(p.id)) ctx.addIssue({ code: 'custom', message: 'Two packages share an id.' });
      codes.add(code);
      ids.add(p.id);
    }
  });

/** What saveEvPlan takes. */
export const evPlanInputSchema = z.object({ projectId: id, currency, packages: packagesSchema });
export type EvPlanInput = z.infer<typeof evPlanInputSchema>;

// orgs/{orgId}/evPlans/{projectId}
export const evPlanSchema = z.object({
  currency,
  packages: packagesSchema,
  updatedAt: timestamp,
  updatedById: id,
});
export type EvPlan = z.infer<typeof evPlanSchema>;

const DAY = 86_400_000;
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);

/** How much of a package should be done by the end of `date` (0 to 1), spread evenly by day. */
export function plannedShare(p: Pick<WorkPackage, 'start' | 'finish'>, date: string) {
  if (date < p.start) return 0;
  if (date >= p.finish) return 1;
  return (dayNumber(date) - dayNumber(p.start) + 1) / (dayNumber(p.finish) - dayNumber(p.start) + 1);
}

export const totalBudget = (packages: Pick<WorkPackage, 'budget'>[]) => packages.reduce((sum, p) => sum + p.budget, 0);

/** Planned value by the end of `date`: each package's budget × its planned share. */
export const plannedValue = (packages: Pick<WorkPackage, 'budget' | 'start' | 'finish'>[], date: string) =>
  packages.reduce((sum, p) => sum + p.budget * plannedShare(p, date), 0);

/** The whole plan's first start and last finish, or null with no packages. */
export function planSpan(packages: Pick<WorkPackage, 'start' | 'finish'>[]) {
  if (packages.length === 0) return null;
  return { start: packages.map((p) => p.start).sort()[0]!, finish: packages.map((p) => p.finish).sort().at(-1)! };
}

// The Excel sheet: one package per row.
export const EV_PLAN_COLUMNS = ['Code', 'Work package', 'Budget', 'Planned start', 'Planned finish', 'Zone (optional)'];

/**
 * "2026-11-06", or "6/11/2026" / "6.11.2026" read in the person's date order (day first unless
 * they write the month first), as YYYY-MM-DD, or null.
 */
export function sheetDate(text: string, order: DateOrder = 'dmy'): string | null {
  const t = text.trim();
  let y: number, m: number, d: number;
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const slashed = t.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (slashed && order === 'mdy') [m, d, y] = [Number(slashed[1]), Number(slashed[2]), Number(slashed[3])];
  else if (slashed) [d, m, y] = [Number(slashed[1]), Number(slashed[2]), Number(slashed[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** "1,250,000", "UGX 1 250 000" or "1250000.50" as a number, or null. */
export function sheetMoney(text: string): number | null {
  const cleaned = text.replace(/[^\d.-]/g, '');
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

export type SheetPackage = Omit<WorkPackage, 'id' | 'procoreCostCodeId'> & { line: number };

/** The Plan sheet's rows as packages (without ids yet), or what to fix. Empty rows are skipped. */
export function evPlanFromSheet(
  rows: string[][],
  zones: { id: string; name: string }[],
  order: DateOrder = 'dmy',
): { packages: SheetPackage[]; problems: string[] } {
  const packages: SheetPackage[] = [];
  const problems: string[] = [];
  const codes = new Set<string>();
  rows.forEach((row, i) => {
    const [code = '', name = '', budgetText = '', startText = '', finishText = '', zoneText = ''] = row.map((c) => (c ?? '').trim());
    if (![code, name, budgetText, startText, finishText, zoneText].some(Boolean)) return;
    const at = `Row ${i + 2}`;
    const before = problems.length;
    const budget = sheetMoney(budgetText);
    const start = sheetDate(startText, order);
    const finish = sheetDate(finishText, order);
    const zone = zoneText ? zones.find((z) => z.name.toLowerCase() === zoneText.toLowerCase()) : null;
    if (!code || code.length > 20) problems.push(`${at}: give it a code of up to 20 characters (e.g. 3.1).`);
    else if (codes.has(code.toLowerCase())) problems.push(`${at}: the code ${code} is used twice.`);
    if (!name || name.length > 80) problems.push(`${at}: name the work package (up to 80 characters).`);
    if (budget === null || budget <= 0) problems.push(`${at}: the budget should be a number above 0.`);
    if (!start) problems.push(`${at}: the planned start should be a date, like 2026-11-30 or ${numericDate('2026-11-30', order)}.`);
    if (!finish) problems.push(`${at}: the planned finish should be a date, like 2026-11-30 or ${numericDate('2026-11-30', order)}.`);
    if (start && finish && finish < start) problems.push(`${at}: it finishes before it starts.`);
    if (zoneText && !zone) problems.push(`${at}: there’s no zone called “${zoneText}” on this project.`);
    codes.add(code.toLowerCase());
    if (problems.length === before) packages.push({ line: i + 2, code, name, budget: budget!, start: start!, finish: finish!, zoneId: zone?.id ?? null });
  });
  if (packages.length + problems.length === 0) problems.push('The Plan sheet is empty. Add one work package per row.');
  if (packages.length > EV_MAX_PACKAGES) problems.push(`A plan can have up to ${EV_MAX_PACKAGES} work packages.`);
  return { packages, problems };
}

/** Gives uploaded packages ids: the same id as an existing package with the same code, else a new one. */
export function withPackageIds(rows: Omit<WorkPackage, 'id' | 'procoreCostCodeId'>[], existing: WorkPackage[], newId: () => string): WorkPackage[] {
  const byCode = new Map(existing.map((p) => [p.code.toLowerCase(), p]));
  return rows.map(({ code, name, budget, start, finish, zoneId }) => {
    const same = byCode.get(code.toLowerCase());
    return { id: same?.id ?? newId(), code, name, budget, start, finish, zoneId, procoreCostCodeId: same?.procoreCostCodeId ?? null };
  });
}

// ---- From Procore's Budget ---------------------------------------------------------------------
// A project matched to Procore can bring its packages and budgets in from Procore's Budget tool
// (functions/src/procore.ts, procoreBudget): one package per cost code, its revised budget (the
// original plus approved changes), and its dates when Procore's forecasting has them. It lands as
// a draft to check and save, and stays editable here.

export const procoreBudgetPackageSchema = z.object({
  costCodeId: z.number().int().positive(),
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(80),
  budget: z.number().positive(),
  start: localDate.nullable(),
  finish: localDate.nullable(),
});
export type ProcoreBudgetPackage = z.infer<typeof procoreBudgetPackageSchema>;

/** What procoreBudget returns. `skipped`: cost codes with no budget, left out. */
export type ProcoreBudget = { currency: string | null; packages: ProcoreBudgetPackage[]; skipped: number; datesFromProcore: boolean };

/** A package that needs its planned dates filled in (a Procore cost code without forecasting dates). */
export const needsDates = (p: Pick<WorkPackage, 'start' | 'finish'>) => !p.start || !p.finish;

export type ProcoreChange = { id: string; label: string; budget?: [number, number]; dates?: [string, string] };

/**
 * Brings Procore's budget into the plan. A package already linked to the cost code (or, the
 * first time, with the same code) takes Procore's budget, and its dates when Procore has them;
 * its code, name and zone stay as they are here. New cost codes are added at the end, without
 * dates if Procore has none. Nothing is removed: packages whose cost code has gone from Procore
 * are listed in `gone` for the person to decide.
 */
export function mergeProcoreBudget(current: WorkPackage[], incoming: ProcoreBudgetPackage[], newId: () => string) {
  const byCostCode = new Map(current.flatMap((p) => (p.procoreCostCodeId ? [[p.procoreCostCodeId, p] as const] : [])));
  const byCode = new Map(current.filter((p) => !p.procoreCostCodeId).map((p) => [p.code.toLowerCase(), p]));
  const matched = new Set<string>();
  const next = new Map(current.map((p) => [p.id, p]));
  const added: WorkPackage[] = [];
  const changed: ProcoreChange[] = [];
  for (const inc of incoming) {
    const found = byCostCode.get(inc.costCodeId) ?? byCode.get(inc.code.toLowerCase());
    if (found && !matched.has(found.id)) {
      matched.add(found.id);
      const start = inc.start ?? found.start;
      const finish = inc.finish ?? found.finish;
      const change: ProcoreChange = { id: found.id, label: `${found.code} ${found.name}` };
      if (found.budget !== inc.budget) change.budget = [found.budget, inc.budget];
      if (found.start !== start || found.finish !== finish) change.dates = [`${found.start} → ${found.finish}`, `${start} → ${finish}`];
      if (change.budget || change.dates) changed.push(change);
      next.set(found.id, { ...found, budget: inc.budget, start, finish, procoreCostCodeId: inc.costCodeId });
    } else if (!found) {
      added.push({ id: newId(), code: inc.code, name: inc.name, budget: inc.budget, start: inc.start ?? '', finish: inc.finish ?? '', zoneId: null, procoreCostCodeId: inc.costCodeId });
    }
  }
  const gone = current.filter((p) => p.procoreCostCodeId && !matched.has(p.id)).map((p) => `${p.code} ${p.name}`);
  return { packages: [...next.values(), ...added], added: added.map((p) => `${p.code} ${p.name}`), changed, gone };
}

// ---- The weekly report (step 2) --------------------------------------------------------------
// The project manager's "Earned value" question: % complete per work package, with a note when
// a % goes down. The report itself holds no money; the server works out the snapshot.

/** A rise bigger than this in one report is flagged for the reviewer. */
export const EV_JUMP_POINTS = 25;
export const EV_NOTE_MAX = 300;

/** The answer to an "Earned value" question: package id → % complete (0–100) and an optional note. */
export const evAnswerSchema = z.record(
  z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  z.object({ pct: z.number().int().min(0).max(100), note: z.string().trim().max(EV_NOTE_MAX).optional() }),
);
export type EvAnswer = z.infer<typeof evAnswerSchema>;

/** Packages whose % went down since last time without a note to say why. */
export function evMissingNotes(answer: EvAnswer, previous: Record<string, number>) {
  return Object.entries(answer)
    .filter(([id, a]) => a.pct < (previous[id] ?? 0) && !a.note?.trim())
    .map(([id]) => id);
}

const flagSchema = z.enum(['down', 'jump', 'notReported']);
export type EvFlag = z.infer<typeof flagSchema>;
export const EV_FLAG_LABEL: Record<EvFlag, string> = { down: 'Went down', jump: `Jumped over ${EV_JUMP_POINTS} points`, notReported: 'Not reported: kept last time’s %' };

// orgs/{orgId}/evPlans/{projectId}/snapshots/{date}: one per report, written by Cloud Functions.
export const evSnapshotSchema = z.object({
  date: localDate,
  submissionId: id,
  authorId: id,
  currency,
  packages: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      budget: z.number(),
      /** % complete reported (or carried over), and last report's. */
      pct: z.number(),
      previousPct: z.number(),
      /** % that should be done by `date`, from the plan. */
      plannedPct: z.number(),
      ev: z.number(),
      pv: z.number(),
      note: z.string().nullable(),
      flags: z.array(flagSchema),
    }),
  ),
  /** Budget at completion, planned value, earned value, schedule variance (EV − PV). */
  bac: z.number(),
  pv: z.number(),
  ev: z.number(),
  sv: z.number(),
  /** EV ÷ PV, or null before anything was planned. */
  spi: z.number().nullable(),
  createdAt: timestamp,
});
export type EvSnapshot = z.infer<typeof evSnapshotSchema>;

/** Works out a report's snapshot from the plan, the answer and the last report's %s. */
export function buildEvSnapshot(plan: Pick<EvPlan, 'packages'>, answer: EvAnswer, previous: Record<string, number>, date: string) {
  const packages = plan.packages.map((p) => {
    const reported = answer[p.id];
    const previousPct = previous[p.id] ?? 0;
    const pct = reported ? reported.pct : previousPct;
    const share = plannedShare(p, date);
    const flags: EvFlag[] = [];
    if (!reported) flags.push('notReported');
    else if (pct < previousPct) flags.push('down');
    else if (pct - previousPct > EV_JUMP_POINTS) flags.push('jump');
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      budget: p.budget,
      pct,
      previousPct,
      plannedPct: Math.round(share * 1000) / 10,
      ev: (p.budget * pct) / 100,
      pv: p.budget * share,
      note: reported?.note?.trim() || null,
      flags,
    };
  });
  const bac = totalBudget(plan.packages);
  const pv = packages.reduce((s, p) => s + p.pv, 0);
  const ev = packages.reduce((s, p) => s + p.ev, 0);
  return { date, packages, bac, pv, ev, sv: ev - pv, spi: pv > 0 ? ev / pv : null };
}

/** True for an answer shaped like an "Earned value" answer (a map, not a list or a value). */
export const isEvAnswer = (value: unknown): value is EvAnswer => !!value && typeof value === 'object' && !Array.isArray(value);

// ---- Seeing it (step 3) -----------------------------------------------------------------------
// The earned value view (admin's project page): where the project stands at the last report, the plan line and the
// reports over time, and a rough forecast finish.

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/**
 * Where the project stands: the current plan's packages with the last report's %s (0 before
 * any report), valued at `date` (the last report's day, or today with no report yet).
 */
export function evStatus(plan: Pick<EvPlan, 'packages'>, last: Pick<EvSnapshot, 'packages'> | null, date: string) {
  const previous = Object.fromEntries((last?.packages ?? []).map((p) => [p.id, p.pct]));
  const { packages, ...totals } = buildEvSnapshot(plan, {}, previous, date);
  return { ...totals, packages: packages.map((p) => ({ id: p.id, code: p.code, name: p.name, budget: p.budget, pct: p.pct, plannedPct: p.plannedPct, ev: p.ev, pv: p.pv })) };
}

/**
 * The plan line: planned value at the plan's start, each week after it and at its finish
 * (at most `maxPoints`, spaced out evenly for a long job).
 */
export function plannedCurve(packages: Pick<WorkPackage, 'budget' | 'start' | 'finish'>[], maxPoints = 60) {
  const span = planSpan(packages);
  if (!span) return [];
  const days = dayNumber(span.finish) - dayNumber(span.start);
  const step = Math.max(7, Math.ceil(days / (maxPoints - 1)));
  const dates: string[] = [addDays(span.start, -1)];
  for (let d = step - 1; d < days; d += step) dates.push(addDays(span.start, d));
  dates.push(span.finish);
  return dates.map((date) => ({ date, pv: plannedValue(packages, date) }));
}

/**
 * A rough forecast finish: the plan's length ÷ SPI, counted from its start. Null without an SPI,
 * or when it's so low the forecast means nothing (more than 10× the plan).
 */
export function forecastFinish(span: { start: string; finish: string } | null, spi: number | null) {
  if (!span || spi === null || spi < 0.1) return null;
  const length = dayNumber(span.finish) - dayNumber(span.start) + 1;
  return addDays(span.start, Math.round(length / spi) - 1);
}

/** Days between two dates: positive when `b` is later. */
export const daysBetween = (a: string, b: string) => dayNumber(b) - dayNumber(a);

// ---- The company dashboard (step 3b) ----------------------------------------------------------
// orgs/{orgId}/dashboard/earnedValue: each project's plan line and reports as % of its budget,
// kept by Cloud Functions. No money: paired office TVs read it too.

export const EV_DASHBOARD_REPORTS = 52;

const pctPoint = z.object({ date: localDate, pct: z.number() });
export const evDashboardProjectSchema = z.object({
  /** The plan line, % of the budget planned by each date. */
  plan: z.array(pctPoint),
  /** Each report's earned value as % of the budget, oldest first (the last year). */
  reports: z.array(pctPoint),
  start: localDate,
  finish: localDate,
  /** As at the last report (or today, before any): % done, % planned, SPI, forecast finish. */
  asOf: localDate,
  donePct: z.number(),
  plannedPct: z.number(),
  spi: z.number().nullable(),
  forecast: localDate.nullable(),
  updatedAt: timestamp,
});
export type EvDashboardProject = z.infer<typeof evDashboardProjectSchema>;
export const evDashboardSchema = z.object({ projects: z.record(z.string(), evDashboardProjectSchema).default({}) });
export type EvDashboard = z.infer<typeof evDashboardSchema>;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** A project's dashboard entry from its plan and reports (oldest first), or null with no packages. */
export function evDashboardEntry(plan: Pick<EvPlan, 'packages'>, reports: Pick<EvSnapshot, 'date' | 'packages' | 'ev' | 'bac'>[], today: string): Omit<EvDashboardProject, 'updatedAt'> | null {
  const span = planSpan(plan.packages);
  const bac = totalBudget(plan.packages);
  if (!span || bac <= 0) return null;
  const last = reports.at(-1) ?? null;
  const asOf = last?.date ?? today;
  const status = evStatus(plan, last, asOf);
  return {
    plan: plannedCurve(plan.packages).map((c) => ({ date: c.date, pct: round1((c.pv / bac) * 100) })),
    reports: reports.slice(-EV_DASHBOARD_REPORTS).map((r) => ({ date: r.date, pct: round1(r.bac > 0 ? (r.ev / r.bac) * 100 : 0) })),
    start: span.start,
    finish: span.finish,
    asOf,
    // Exact, so the dashboard rounds the same way as the project page.
    donePct: (status.ev / bac) * 100,
    plannedPct: (status.pv / bac) * 100,
    spi: status.spi === null ? null : Math.round(status.spi * 1000) / 1000,
    forecast: forecastFinish(span, status.spi),
  };
}
