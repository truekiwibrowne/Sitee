import { WEEKDAY_NAMES } from './formSheet.js';
import { REPEATS, type AssignRow, type Repeat } from './work.js';

// Bulk assigning as a spreadsheet: managers download a Tasks sheet for the people they can
// assign to (apps/web/src/foreman/assignExcel.ts does the .xlsx), fill in one job per row
// and upload it. Rows use names, not ids; reading back reports every problem with its row.
// The assignBulk function checks permissions again before saving anything.

export const REPEAT_LABEL: Record<Repeat, string> = {
  once: 'Once',
  daily: 'Every day',
  workday: 'Every work day (Mon–Sat)',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

export const ASSIGN_COLUMNS = ['Person', 'Form', 'Where', 'Start date', 'End date', 'Repeat', 'Days', 'Due time'];
/** Most rows one upload can have. */
export const MAX_ASSIGN_ROWS = 500;

export const personLabel = (p: { name: string; email: string }) => `${p.name} (${p.email})`;
export const placeLabel = (projectName: string, zoneName: string | null) => (zoneName ? `${zoneName} · ${projectName}` : `${projectName} (whole project)`);

type Lists = {
  people: { id: string; name: string; email: string }[];
  forms: { id: string; name: string }[];
  places: { label: string; projectId: string; zoneId: string | null }[];
};

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Reads the Tasks sheet rows (under the header). Returns the jobs, or every problem. */
export function assignRowsFromSheet(sheetRows: string[][], lists: Lists): { rows: (AssignRow & { line: number })[]; problems: string[] } {
  const rows: (AssignRow & { line: number })[] = [];
  const problems: string[] = [];
  sheetRows.forEach((cells, i) => {
    const [person = '', form = '', where = '', from = '', to = '', repeatText = '', days = '', dueTime = ''] = cells.map((c) => String(c ?? '').trim());
    if (![person, form, where, from, to, repeatText, days, dueTime].some(Boolean)) return;
    const line = i + 2;
    const at = `Row ${line}`;
    const before = problems.length;

    // A person by "Name (email)", email or name.
    const email = /\(([^)]+@[^)]+)\)/.exec(person)?.[1] ?? (person.includes('@') ? person : null);
    const byName = lists.people.filter((p) => same(p.name, person.replace(/\s*\([^)]*\)\s*$/, '')));
    const who = email ? lists.people.find((p) => same(p.email, email)) : byName.length === 1 ? byName[0] : undefined;
    if (!person) problems.push(`${at}: who is it for?`);
    else if (!who) problems.push(`${at}: “${person}” isn’t someone you can assign to${byName.length > 1 ? ' (two people have that name: add their email)' : ''}.`);

    const theForm = lists.forms.find((f) => same(f.name, form));
    if (!form) problems.push(`${at}: which form?`);
    else if (!theForm) problems.push(`${at}: there’s no form called “${form}”.`);

    const place = lists.places.find((p) => same(p.label, where));
    if (!where) problems.push(`${at}: where is it (a zone or a whole project)?`);
    else if (!place) problems.push(`${at}: “${where}” isn’t a zone or project you can use.`);

    const repeat = repeatText ? (REPEATS.find((r) => same(REPEAT_LABEL[r], repeatText) || same(r, repeatText)) ?? null) : 'once';
    if (!repeat) problems.push(`${at}: repeat “${repeatText}” isn’t one of the choices.`);

    if (!isDate(from)) problems.push(`${at}: start date should look like 2026-11-30.`);
    if (repeat && repeat !== 'once') {
      if (!isDate(to)) problems.push(`${at}: a repeating job needs an end date, like 2026-12-31.`);
      else if (isDate(from) && to < from) problems.push(`${at}: the end date is before the start date.`);
    }

    let weekdays: number[] = [];
    let monthDays: number[] = [];
    const parts = days.split(/[,;]/).map((d) => d.trim()).filter(Boolean);
    if (repeat === 'weekly') {
      weekdays = parts.flatMap((d) => {
        const n = WEEKDAY_NAMES.findIndex((w) => same(w, d.slice(0, 3)));
        if (n < 0) problems.push(`${at}: “${d}” isn’t a day (use Mon, Tue …).`);
        return n < 0 ? [] : [n];
      });
      if (parts.length === 0) problems.push(`${at}: say which days, e.g. Mon, Thu.`);
    }
    if (repeat === 'monthly') {
      monthDays = parts.map(Number);
      if (parts.length === 0 || monthDays.some((n) => !Number.isInteger(n) || n < 1 || n > 31)) problems.push(`${at}: say which days of the month, e.g. 1, 15 (31 = last day).`);
    }
    if (dueTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)) problems.push(`${at}: due time should be 24-hour, like 14:30.`);

    if (problems.length === before && who && theForm && place && repeat) {
      rows.push({
        line,
        assigneeId: who.id,
        formId: theForm.id,
        projectId: place.projectId,
        zoneId: place.zoneId,
        from,
        to: repeat === 'once' ? null : to,
        repeat,
        weekdays: [...new Set(weekdays)].sort(),
        monthDays: [...new Set(monthDays)].sort((a, b) => a - b),
        dueTime: dueTime || null,
      });
    }
  });
  if (rows.length + problems.length === 0) problems.push('The Tasks sheet is empty: add one job per row.');
  if (rows.length > MAX_ASSIGN_ROWS) problems.push(`That’s ${rows.length} rows; upload up to ${MAX_ASSIGN_ROWS} at a time.`);
  return { rows, problems };
}
