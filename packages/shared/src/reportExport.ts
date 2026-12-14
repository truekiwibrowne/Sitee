import type { Gps } from './common.js';
import { isCompanyAdmin, ROLE_LABEL, type Role } from './roles.js';
import { CATEGORY_LABEL, type AnswerValue, type Answers, type TaskTemplate } from './templates.js';
import { isEvAnswer } from './earnedValue.js';
import { dateLocale, type DateOrder } from './time.js';

// Exporting reports (docs/PLAN.md item 13, the exporting add-on). The app gathers the reports a
// manager can see, then these turn them into spreadsheet rows, CSV and PDF text. Built in the
// browser from what the rules already let managers read: no Cloud Function, nothing stored.

export type ExportReview = { stars: 1 | 2 | 3; by: string; comment: string; at: number; crossSite: boolean };

export type ExportPhoto = { id: string; fieldId: string; storagePath: string; capturedAt: number; gps: Gps | null };

/** One report with everything an export shows, names already looked up. Times are milliseconds. */
export type ExportReport = {
  id: string;
  formId: string | null;
  /** Null when the task had no form (it was just marked as done). */
  form: Pick<TaskTemplate, 'name' | 'category' | 'standardRef' | 'fields'> | null;
  title: string;
  /** The project-local day the report is for. */
  day: string;
  dueAt: number | null;
  capturedAt: number;
  syncedAt: number;
  timezone: string;
  projectId: string;
  project: string;
  zone: string | null;
  author: { name: string; role: Role | null };
  gps: Gps | null;
  answers: Answers;
  photos: ExportPhoto[];
  reviews: ExportReview[];
};

export type Cell = string | number | null;

// Who can export: company admins every project; project and construction managers their own.

/** Project and construction managers export their own projects' reports; admins every project. */
export const EXPORT_ROLES: readonly Role[] = ['projectManager', 'constructionManager'];

export function canExport(claims: { role?: Role | null; admin?: boolean | null } | null | undefined) {
  return !!claims && (isCompanyAdmin(claims) || (!!claims.role && EXPORT_ROLES.includes(claims.role)));
}

/** The projects someone may export from. */
export function exportProjectIds(
  claims: { role?: Role | null; admin?: boolean | null },
  myProjectIds: readonly string[],
  allProjectIds: readonly string[],
): string[] {
  if (isCompanyAdmin(claims)) return [...allProjectIds];
  if (!canExport(claims)) return [];
  return allProjectIds.filter((p) => myProjectIds.includes(p));
}

// Dates and times.

const DAY_MS = 86_400_000;

/**
 * The window of send times to ask Firestore for, so every report whose day is from `from` to
 * `to` (inclusive, in any project's timezone) is in it; the exact days are checked after.
 * Reports sent up to a week after their day are included.
 */
export function captureWindow(from: string, to: string): { start: number; end: number } {
  return { start: Date.parse(`${from}T00:00:00Z`) - DAY_MS, end: Date.parse(`${to}T00:00:00Z`) + 8 * DAY_MS };
}

export const dayInRange = (day: string, from: string, to: string) => day >= from && day <= to;

/** "2026-11-16 14:05" in the project's timezone. */
export function localDateTime(ms: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}

/** "Mon 16 Nov 2026" (or "Mon, Nov 16, 2026", month first) for a "YYYY-MM-DD" day. */
export function dayLabel(day: string, order: DateOrder = 'dmy'): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(dateLocale(order), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export function gpsText(gps: Gps | null): string {
  if (!gps) return '';
  return `${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)} (±${Math.round(gps.accuracyM)} m)`;
}

/** Sent after it was due. */
export const wasLate = (r: Pick<ExportReport, 'dueAt' | 'capturedAt'>) => r.dueAt !== null && r.capturedAt > r.dueAt;

// Answers and reviews.

type Field = TaskTemplate['fields'][number];

/** An answer as a spreadsheet cell: numbers stay numbers; photos are counted (links go in their own columns). */
export function answerCell(field: Field, value: AnswerValue | undefined): Cell {
  if (value === null || value === undefined || value === '') return null;
  if (field.type === 'photo') return Array.isArray(value) ? value.length : 0;
  if (field.type === 'earnedValue') {
    if (!isEvAnswer(value)) return null;
    const n = Object.keys(value).length;
    return `${n} work package${n === 1 ? '' : 's'}`;
  }
  if (typeof value === 'number' || typeof value === 'string') return value;
  return null;
}

/** An answer as words, for the PDF. */
export function answerText(field: Field, value: AnswerValue | undefined): string {
  if (field.type === 'photo') {
    const n = Array.isArray(value) ? value.length : 0;
    return n === 0 ? 'No photos' : `${n} photo${n === 1 ? '' : 's'}`;
  }
  if (field.type === 'earnedValue' && isEvAnswer(value)) {
    return Object.values(value)
      .map((p) => `${p.pct}%${p.note ? ` (${p.note})` : ''}`)
      .join(', ') || '–';
  }
  const cell = answerCell(field, value);
  if (cell === null) return '–';
  return field.type === 'number' && field.unit ? `${cell} ${field.unit}` : String(cell);
}

/** The review that counts: the reviewer's own (not a cross-site look), earliest first. */
export function mainReview(reviews: readonly ExportReview[]): ExportReview | null {
  const sorted = [...reviews].sort((a, b) => Number(a.crossSite) - Number(b.crossSite) || a.at - b.at);
  return sorted[0] ?? null;
}

// Spreadsheet rows: one per report, a sheet (or CSV) per form, since each form asks different questions.

const BASE_HEADERS = ['Report day', 'Form', 'Project', 'Zone', 'By', 'Role', 'Due', 'Sent', 'Received', 'Late', 'GPS'];
const REVIEW_HEADERS = ['Stars', 'Reviewed by', 'Review comment', 'Reviewed at', 'Other reviews'];

/** Headers for one form's reports. `photoColumns`: how many photo link columns to add. */
export function reportHeaders(form: ExportReport['form'], photoColumns: number): string[] {
  const fields = (form?.fields ?? []).map((f) => (f.type === 'number' && f.unit ? `${f.label} (${f.unit})` : f.type === 'photo' ? `${f.label} (count)` : f.label));
  return [...BASE_HEADERS, ...fields, ...REVIEW_HEADERS, ...Array.from({ length: photoColumns }, (_, i) => `Photo ${i + 1}`)];
}

/** One report's row, in the same order as reportHeaders. `photoLinks`: one per photo. */
export function reportCells(r: ExportReport, photoLinks: readonly string[] = []): Cell[] {
  const review = mainReview(r.reviews);
  const others = r.reviews.filter((x) => x !== review);
  const t = (ms: number | null) => (ms === null ? null : localDateTime(ms, r.timezone));
  return [
    r.day,
    r.form?.name ?? r.title,
    r.project,
    r.zone,
    r.author.name,
    r.author.role ? ROLE_LABEL[r.author.role] : null,
    t(r.dueAt),
    t(r.capturedAt),
    t(r.syncedAt),
    r.dueAt === null ? null : wasLate(r) ? 'Yes' : 'No',
    gpsText(r.gps) || null,
    ...(r.form?.fields ?? []).map((f) => answerCell(f, r.answers[f.id])),
    review?.stars ?? null,
    review?.by ?? null,
    review?.comment || null,
    review ? t(review.at) : null,
    others.length ? others.map((o) => `${o.by}: ${o.stars} star${o.stars === 1 ? '' : 's'}${o.comment ? `, "${o.comment}"` : ''}`).join('; ') : null,
    ...photoLinks,
  ];
}

export type FormGroup = { key: string; name: string; form: ExportReport['form']; reports: ExportReport[] };

/** Reports grouped by form (those with no form together, last), each oldest first. */
export function groupByForm(reports: readonly ExportReport[]): FormGroup[] {
  const groups = new Map<string, FormGroup>();
  for (const r of reports) {
    const key = r.formId ?? '';
    const g = groups.get(key) ?? { key, name: r.form?.name ?? 'Other tasks', form: r.form, reports: [] };
    g.reports.push(r);
    groups.set(key, g);
  }
  for (const g of groups.values()) g.reports.sort(byDayThenSent);
  return [...groups.values()].sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.name.localeCompare(b.name)));
}

export const byDayThenSent = (a: ExportReport, b: ExportReport) => a.day.localeCompare(b.day) || a.capturedAt - b.capturedAt;

/** A sheet name Excel accepts (31 characters, none of []:*?/\), different from those already used. */
export function sheetName(name: string, used: Set<string>): string {
  const base = (name.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim() || 'Sheet').slice(0, 31);
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base.slice(0, 31 - ` (${n})`.length)} (${n})`;
  used.add(candidate.toLowerCase());
  return candidate;
}

/**
 * CSV, with every text cell that a spreadsheet would run as a formula (=, +, -, @) starting with
 * an apostrophe instead, so a report can't carry a formula into someone's Excel.
 */
export function toCsv(rows: readonly (readonly Cell[])[]): string {
  const cell = (c: Cell) => {
    if (c === null) return '';
    if (typeof c === 'number') return String(c);
    const text = /^[=+\-@\t\r]/.test(c) ? `'${c}` : c;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** A file name without characters phones and computers refuse. */
export const safeFileName = (name: string) => name.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();

export function exportFileName(parts: { project: string | null; form: string | null; from: string; to: string }): string {
  const range = parts.from === parts.to ? parts.from : `${parts.from} to ${parts.to}`;
  return safeFileName(['Site Streak reports', parts.project, parts.form, range].filter(Boolean).join(' - '));
}

// PDF text. The PDF uses the built-in Helvetica font, which only has Western European letters:
// others lose their accent (ā → a, ł → l) rather than printing as junk.

const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
/** Letters that don't split into a plain letter and an accent. */
const PLAIN: Record<string, string> = { Ł: 'L', ł: 'l', Đ: 'D', đ: 'd', Ħ: 'H', ħ: 'h', ı: 'i', Ŋ: 'N', ŋ: 'n', Ø: 'O', ø: 'o' };

export function pdfSafeText(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || CP1252_EXTRA.includes(ch)) out += ch;
    else if (ch === '\n' || ch === '\t') out += ch === '\t' ? ' ' : ch;
    else if (PLAIN[ch]) out += PLAIN[ch];
    else {
      const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      const ok = [...base].every((c) => (c.codePointAt(0) ?? 0) >= 0x20 && (c.codePointAt(0) ?? 0) <= 0xff);
      out += base && ok ? base : '?';
    }
  }
  return out;
}

/** "Quality inspection · ISO 9001 §8.6" under a report's title. */
export const formSubtitle = (form: ExportReport['form']) =>
  form ? [CATEGORY_LABEL[form.category], form.standardRef].filter(Boolean).join(' · ') : '';
