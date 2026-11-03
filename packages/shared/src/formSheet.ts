import { ROLE_LABEL, ROLES, type Role } from './roles.js';
import {
  CATEGORY_LABEL,
  FORM_CATEGORIES,
  FREQUENCIES,
  FREQUENCY_LABEL,
  templateBodySchema,
  type FieldType,
  type FormCategory,
  type Frequency,
  type TemplateBody,
  type TemplateField,
} from './templates.js';

// A form as two spreadsheet tables, for the Excel template admins download, edit and upload
// (apps/web/src/admin/formExcel.ts does the .xlsx files). Labels and choices, not ids, so the
// sheet reads like the form builder. Reading back reports every problem with its row.

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: 'Text',
  number: 'Number',
  pickList: 'Pick from a list',
  photo: 'Photos',
};
const REVIEW_LABEL = { levelAbove: 'The role above', none: 'Nobody' } as const;
export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const YES_NO = ['Yes', 'No'];

type Setting = { key: string; label: string; help: string; choices?: string[] };

/** The "Form" sheet: one setting per row, label in column A, value in B, help in C. */
export const FORM_SETTINGS: Setting[] = [
  { key: 'name', label: 'Form name', help: 'e.g. Scaffold inspection' },
  { key: 'category', label: 'Type', help: 'Pick from the list', choices: FORM_CATEGORIES.map((c) => CATEGORY_LABEL[c]) },
  { key: 'standardRef', label: 'Standard reference', help: 'Optional, e.g. ISO 45001 §9.1.1' },
  { key: 'role', label: 'Filled in by', help: 'Pick from the list', choices: ROLES.map((r) => ROLE_LABEL[r]) },
  { key: 'xp', label: 'XP', help: '0 to 500' },
  { key: 'reviewRule', label: 'Checked by', help: 'The role above rates it 1–3 stars; Nobody pays XP straight away', choices: Object.values(REVIEW_LABEL) },
  { key: 'frequency', label: 'How often', help: 'Pick from the list', choices: FREQUENCIES.map((f) => FREQUENCY_LABEL[f]) },
  { key: 'weekdays', label: 'Days of the week', help: 'Weekly only, e.g. Mon, Thu' },
  { key: 'monthDays', label: 'Days of the month', help: 'Monthly only, e.g. 1, 15 (31 = last day)' },
  { key: 'yearDates', label: 'Dates each year', help: 'Yearly only, month-day, e.g. 03-31, 09-30' },
  { key: 'onceDate', label: 'Date', help: 'Once only, e.g. 2026-12-01' },
  { key: 'dueTimes', label: 'Due times', help: '24-hour, e.g. 08:00, 13:00. Blank = any time that day' },
  { key: 'projects', label: 'Projects', help: 'Project names separated by ; — blank = every project' },
  { key: 'countsForStreak', label: 'Missing it breaks the streak', help: 'Yes or No', choices: YES_NO },
  { key: 'allowEarly', label: 'Can be done early', help: 'Yes or No', choices: YES_NO },
  { key: 'active', label: 'Switched on', help: 'Yes or No', choices: YES_NO },
];

/** The "Questions" sheet: a header row, then one question per row. */
export const QUESTION_COLUMNS = ['Question', 'Answer type', 'Choices (separate with ;)', 'Must be answered', 'Unit', 'Lowest allowed', 'Fewest photos'];

type Project = { id: string; name: string };
type Cell = string | number;

const list = (v: string, sep = /[,;]/) => v.split(sep).map((s) => s.trim()).filter(Boolean);
const yes = (v: string) => /^(y|yes|true|1)$/i.test(v.trim());

/** A field id from its label: "Bar size & spacing" → "barSizeSpacing", unique among `taken`. */
export function fieldIdFor(label: string, taken: string[]): string {
  const words = label.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean);
  let base = words.map((w, i) => (i === 0 ? w : w[0]!.toUpperCase() + w.slice(1))).join('') || 'field';
  if (!/^[a-z]/.test(base)) base = `f${base}`;
  let candidate = base;
  for (let n = 2; taken.includes(candidate); n++) candidate = `${base}${n}`;
  return candidate;
}

/** A form as the two tables. */
export function formToSheets(form: TemplateBody, projects: Project[]): { settings: [string, Cell][]; questions: Cell[][] } {
  const value: Record<string, Cell> = {
    name: form.name,
    category: CATEGORY_LABEL[form.category],
    standardRef: form.standardRef ?? '',
    role: ROLE_LABEL[form.role],
    xp: form.xp,
    reviewRule: REVIEW_LABEL[form.reviewRule],
    frequency: FREQUENCY_LABEL[form.frequency],
    weekdays: form.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', '),
    monthDays: form.monthDays.join(', '),
    yearDates: form.yearDates.join(', '),
    onceDate: form.onceDate ?? '',
    dueTimes: form.dueTimes.join(', '),
    projects: form.projectIds.map((id) => projects.find((p) => p.id === id)?.name).filter(Boolean).join('; '),
    countsForStreak: form.countsForStreak ? 'Yes' : 'No',
    allowEarly: form.allowEarly ? 'Yes' : 'No',
    active: form.active ? 'Yes' : 'No',
  };
  return {
    settings: FORM_SETTINGS.map((s) => [s.label, value[s.key] ?? '']),
    questions: form.fields.map((f) => [
      f.label,
      FIELD_TYPE_LABEL[f.type],
      f.type === 'pickList' ? f.options.join('; ') : '',
      f.required ? 'Yes' : 'No',
      f.type === 'number' ? (f.unit ?? '') : '',
      f.type === 'number' && f.min !== undefined ? f.min : '',
      f.type === 'photo' ? f.minPhotos : '',
    ]),
  };
}

/**
 * Reads the two tables back into a form. `settings` maps each label in column A to the text
 * in column B; `questions` are the rows under the header. Returns the form, or every problem.
 */
export function formFromSheets(settings: Record<string, string>, questions: string[][], projects: Project[]): { form: TemplateBody | null; problems: string[] } {
  const problems: string[] = [];
  const get = (key: string) => (settings[FORM_SETTINGS.find((s) => s.key === key)!.label] ?? '').trim();
  const pick = <T extends string>(key: string, labels: Record<T, string>, fallback: T): T => {
    const v = get(key);
    if (!v) return fallback;
    const found = (Object.keys(labels) as T[]).find((k) => labels[k].toLowerCase() === v.toLowerCase() || k.toLowerCase() === v.toLowerCase());
    if (!found) problems.push(`Form sheet, “${FORM_SETTINGS.find((s) => s.key === key)!.label}”: “${v}” isn’t one of the choices.`);
    return found ?? fallback;
  };

  const frequency = pick<Frequency>('frequency', FREQUENCY_LABEL, 'workday');
  const weekdays = list(get('weekdays')).flatMap((d) => {
    const i = WEEKDAY_NAMES.findIndex((n) => n.toLowerCase() === d.slice(0, 3).toLowerCase());
    if (i < 0) problems.push(`Form sheet, “Days of the week”: “${d}” isn’t a day (use Mon, Tue …).`);
    return i < 0 ? [] : [i];
  });
  const monthDays = list(get('monthDays')).map(Number);
  const projectIds = list(get('projects'), /;/).flatMap((name) => {
    const p = projects.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!p) problems.push(`Form sheet, “Projects”: there’s no project called “${name}”.`);
    return p ? [p.id] : [];
  });

  const fields: TemplateField[] = [];
  questions.forEach((row, i) => {
    const [label = '', typeText = '', choices = '', required = '', unit = '', min = '', minPhotos = ''] = row.map((c) => String(c ?? '').trim());
    if (!label) return;
    const where = `Questions sheet, row ${i + 2}`;
    const type = (Object.keys(FIELD_TYPE_LABEL) as FieldType[]).find((t) => FIELD_TYPE_LABEL[t].toLowerCase() === typeText.toLowerCase());
    if (!type) {
      problems.push(`${where}: answer type “${typeText}” isn’t one of Text, Number, Pick from a list, Photos.`);
      return;
    }
    const base = { id: fieldIdFor(label, fields.map((f) => f.id)), label, required: yes(required) };
    if (type === 'pickList') {
      const options = list(choices, /;/);
      if (options.length < 2) problems.push(`${where}: a list needs at least two choices, separated by ;`);
      fields.push({ ...base, type, options });
    } else if (type === 'number') {
      if (min && Number.isNaN(Number(min))) problems.push(`${where}: “Lowest allowed” should be a number.`);
      fields.push({ ...base, type, ...(unit ? { unit } : {}), ...(min && !Number.isNaN(Number(min)) ? { min: Number(min) } : {}) });
    } else if (type === 'photo') {
      const fewest = minPhotos ? Number(minPhotos) : base.required ? 1 : 0;
      if (!Number.isInteger(fewest) || fewest < 0) problems.push(`${where}: “Fewest photos” should be a whole number.`);
      fields.push({ ...base, type, minPhotos: Number.isInteger(fewest) && fewest >= 0 ? fewest : 0 });
    } else {
      fields.push({ ...base, type });
    }
  });
  if (fields.length === 0) problems.push('Questions sheet: add at least one question.');

  const xp = get('xp') ? Number(get('xp')) : 30;
  const body = {
    name: get('name'),
    category: pick<FormCategory>('category', CATEGORY_LABEL, 'other'),
    ...(get('standardRef') ? { standardRef: get('standardRef') } : {}),
    role: pick<Role>('role', ROLE_LABEL, 'foreman'),
    projectIds,
    frequency,
    dueTimes: [...new Set(list(get('dueTimes')))].sort(),
    weekdays: frequency === 'weekly' ? weekdays : [],
    monthDays: frequency === 'monthly' ? monthDays : [],
    yearDates: frequency === 'yearly' ? list(get('yearDates')) : [],
    onceDate: frequency === 'once' ? get('onceDate') || null : null,
    xp,
    reviewRule: pick('reviewRule', REVIEW_LABEL, 'levelAbove'),
    countsForStreak: get('countsForStreak') ? yes(get('countsForStreak')) : false,
    allowEarly: get('allowEarly') ? yes(get('allowEarly')) : true,
    unlockRules: [],
    fields,
    active: get('active') ? yes(get('active')) : true,
  };

  if (!body.name) problems.push('Form sheet: give the form a name.');
  if (frequency === 'weekly' && weekdays.length === 0) problems.push('Form sheet: a weekly form needs days of the week.');
  if (frequency === 'monthly' && monthDays.length === 0) problems.push('Form sheet: a monthly form needs days of the month.');
  if (frequency === 'yearly' && body.yearDates.length === 0) problems.push('Form sheet: a yearly form needs dates.');
  if (frequency === 'once' && !body.onceDate) problems.push('Form sheet: a one-off form needs a date.');
  if (problems.length) return { form: null, problems };

  // Anything else (bad times, XP out of range…) from the same checks the form builder uses.
  const parsed = templateBodySchema.safeParse(body);
  if (!parsed.success) {
    const labelOf = (key: unknown) => FORM_SETTINGS.find((s) => s.key === key)?.label ?? String(key);
    return { form: null, problems: parsed.error.issues.map((i) => `Form sheet, “${labelOf(i.path[0])}”: ${i.message}.`) };
  }
  return { form: parsed.data, problems: [] };
}
