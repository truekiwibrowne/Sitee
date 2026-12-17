import {
  CATEGORY_LABEL,
  FORM_CATEGORIES,
  templateBodySchema,
  type FieldType,
  type FormCategory,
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
  earnedValue: 'Earned value (% per work package)',
};
const REVIEW_LABEL = { levelAbove: 'The role above', none: 'Nobody' } as const;
export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const YES_NO = ['Yes', 'No'];

type Setting = { key: string; label: string; help: string; choices?: string[] };

/**
 * The "Form" sheet: one setting per row, label in column A, value in B, help in C. What the form
 * is only: who does it and how often is set in Assign (rows from older sheets are ignored).
 */
export const FORM_SETTINGS: Setting[] = [
  { key: 'name', label: 'Form name', help: 'e.g. Scaffold inspection' },
  { key: 'category', label: 'Type', help: 'Pick from the list', choices: FORM_CATEGORIES.filter((c) => c !== 'lesson').map((c) => CATEGORY_LABEL[c]) },
  { key: 'standardRef', label: 'Standard reference', help: 'Optional, e.g. ISO 45001 §9.1.1' },
  { key: 'xp', label: 'XP', help: '0 to 500' },
  { key: 'reviewRule', label: 'Checked by', help: 'The role above rates it 1–3 stars; Nobody pays XP straight away', choices: Object.values(REVIEW_LABEL) },
  { key: 'allowEarly', label: 'Can be done early', help: 'Yes or No', choices: YES_NO },
  { key: 'active', label: 'Switched on', help: 'Yes or No', choices: YES_NO },
];

/** The "Questions" sheet: a header row, then one question per row. */
export const QUESTION_COLUMNS = ['Question', 'Answer type', 'Choices (separate with ;)', 'Must be answered', 'Unit', 'Lowest allowed', 'Fewest photos'];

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
export function formToSheets(form: TemplateBody): { settings: [string, Cell][]; questions: Cell[][] } {
  const value: Record<string, Cell> = {
    name: form.name,
    category: CATEGORY_LABEL[form.category],
    standardRef: form.standardRef ?? '',
    xp: form.xp,
    reviewRule: REVIEW_LABEL[form.reviewRule],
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

/** Most questions one form can have (the form builder's own limit). */
export const MAX_QUESTIONS_PER_FORM = 60;

type QuestionRow = { row: number; cells: string[] };

/**
 * One form from its settings (label → text) and its question rows, or every problem.
 * `formWhere` starts each settings problem, e.g. "Form sheet" or
 * "Forms sheet, row 4 (Site diary)".
 */
function buildForm(
  settings: Record<string, string>,
  questions: QuestionRow[],
  { formWhere, noQuestions, tooManyQuestions }: { formWhere: string; noQuestions: string; tooManyQuestions: (n: number) => string },
): { form: TemplateBody | null; problems: string[] } {
  const problems: string[] = [];
  const get = (key: string) => (settings[FORM_SETTINGS.find((s) => s.key === key)!.label] ?? '').trim();
  const labelOf = (key: unknown) => FORM_SETTINGS.find((s) => s.key === key)?.label ?? String(key);
  const pick = <T extends string>(key: string, labels: Record<T, string>, fallback: T): T => {
    const v = get(key);
    if (!v) return fallback;
    const found = (Object.keys(labels) as T[]).find((k) => labels[k].toLowerCase() === v.toLowerCase() || k.toLowerCase() === v.toLowerCase());
    if (!found) problems.push(`${formWhere}, “${labelOf(key)}”: “${v}” isn’t one of the choices.`);
    return found ?? fallback;
  };


  const fields: TemplateField[] = [];
  questions.forEach(({ row: n, cells }) => {
    const [label = '', typeText = '', choices = '', required = '', unit = '', min = '', minPhotos = ''] = cells.map((c) => String(c ?? '').trim());
    if (!label) return;
    const where = `Questions sheet, row ${n}`;
    const type = (Object.keys(FIELD_TYPE_LABEL) as FieldType[]).find((t) => FIELD_TYPE_LABEL[t].toLowerCase() === typeText.toLowerCase());
    if (!type) {
      problems.push(`${where}: answer type “${typeText}” isn’t one of ${Object.values(FIELD_TYPE_LABEL).join(', ')}.`);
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
  if (fields.length === 0) problems.push(noQuestions);
  if (fields.length > MAX_QUESTIONS_PER_FORM) problems.push(tooManyQuestions(fields.length));

  const xp = get('xp') ? Number(get('xp')) : 30;
  const body = {
    name: get('name'),
    category: pick<FormCategory>('category', CATEGORY_LABEL, 'other'),
    ...(get('standardRef') ? { standardRef: get('standardRef') } : {}),
    // Not on the form any more: given out in Assign.
    role: 'foreman' as const,
    projectIds: [],
    frequency: 'onDemand' as const,
    dueTimes: [],
    weekdays: [],
    monthDays: [],
    yearDates: [],
    onceDate: null,
    xp,
    reviewRule: pick('reviewRule', REVIEW_LABEL, 'levelAbove'),
    countsForStreak: false,
    allowEarly: get('allowEarly') ? yes(get('allowEarly')) : true,
    unlockRules: [],
    fields,
    active: get('active') ? yes(get('active')) : true,
  };

  if (!body.name) problems.push(`${formWhere}: give the form a name.`);
  if (body.category === 'lesson') problems.push(`${formWhere}: lessons are built in the app (Tasks → New lesson), not in Excel.`);
  if (problems.length) return { form: null, problems };

  // Anything else (bad times, XP out of range…) from the same checks the form builder uses.
  const parsed = templateBodySchema.safeParse(body);
  if (!parsed.success) {
    return { form: null, problems: [...problems, ...parsed.error.issues.map((i) => `${formWhere}, “${labelOf(i.path[0])}”: ${i.message}.`)] };
  }
  return { form: parsed.data, problems: [] };
}


/**
 * Reads the older one-form layout back into a form. `settings` maps each label in column A of
 * the Form sheet to the text in column B; `questions` are the rows under the Questions header.
 * Returns the form, or every problem.
 */
export function formFromSheets(settings: Record<string, string>, questions: string[][]): { form: TemplateBody | null; problems: string[] } {
  return buildForm(
    settings,
    questions.map((cells, i) => ({ row: i + 2, cells })),
    {
      formWhere: 'Form sheet',
      noQuestions: 'Questions sheet: add at least one question.',
      tooManyQuestions: () => `Questions sheet: a form can have up to ${MAX_QUESTIONS_PER_FORM} questions.`,
    },
  );
}

// ——— Many forms in one file: a Forms sheet (one form per row) and a Questions sheet (one
// question per row, the form's name first). The layout the template and the AI prompt use.

/** Most forms in one file. */
export const MAX_FORMS_PER_FILE = 50;
/** The Forms sheet's header: the settings, in order. */
export const FORMS_COLUMNS = FORM_SETTINGS.map((s) => s.label);
/** The Questions sheet's header: which form, then the question. */
export const FORM_QUESTION_COLUMNS = ['Form name', ...QUESTION_COLUMNS];

/** Forms as the two tables: a row per form, and a row per question with its form's name. */
export function formsToSheets(forms: TemplateBody[]): { forms: Cell[][]; questions: Cell[][] } {
  const sheets = forms.map((f) => ({ name: f.name, ...formToSheets(f) }));
  return {
    forms: sheets.map((s) => s.settings.map(([, v]) => v)),
    questions: sheets.flatMap((s) => s.questions.map((q) => [s.name, ...q])),
  };
}

const sameName = (a: string) => a.trim().toLowerCase();

/**
 * Reads the two tables back into forms. Row i of each is Excel row i + 2 (as `rowsOf` gives
 * them); blank rows are skipped. Returns every form, or none and every problem.
 */
export function formsFromSheets(formRows: string[][], questionRows: string[][]): { forms: TemplateBody[]; problems: string[] } {
  const problems: string[] = [];
  const blank = (cells: string[]) => cells.every((c) => !String(c ?? '').trim());

  const entries: { row: number; name: string; settings: Record<string, string>; questions: QuestionRow[] }[] = [];
  formRows.forEach((cells, i) => {
    if (!cells || blank(cells)) return;
    const row = i + 2;
    const name = String(cells[0] ?? '').trim();
    if (!name) {
      problems.push(`Forms sheet, row ${row}: give the form a name.`);
      return;
    }
    const first = entries.find((e) => sameName(e.name) === sameName(name));
    if (first) {
      problems.push(`Forms sheet, row ${row}: “${name}” is already on row ${first.row}. Give each form its own name.`);
      return;
    }
    const settings = Object.fromEntries(FORMS_COLUMNS.map((label, c) => [label, String(cells[c] ?? '').trim()]));
    entries.push({ row, name, settings, questions: [] });
  });
  if (entries.length === 0 && problems.length === 0) return { forms: [], problems: ['Forms sheet: add at least one form, one per row.'] };
  if (entries.length > MAX_FORMS_PER_FILE) {
    return { forms: [], problems: [`Forms sheet: up to ${MAX_FORMS_PER_FILE} forms in one file. Split them into two files.`] };
  }

  questionRows.forEach((cells, i) => {
    if (!cells || blank(cells)) return;
    const row = i + 2;
    const [formName = '', ...question] = cells.map((c) => String(c ?? ''));
    if (!question[0]?.trim()) return;
    const owner = formName.trim() ? entries.find((e) => sameName(e.name) === sameName(formName)) : entries.length === 1 ? entries[0] : undefined;
    if (owner) owner.questions.push({ row, cells: question });
    else if (formName.trim()) problems.push(`Questions sheet, row ${row}: there’s no form called “${formName.trim()}” on the Forms sheet.`);
    else problems.push(`Questions sheet, row ${row}: say which form this question is for, in the Form name column.`);
  });

  const forms: TemplateBody[] = [];
  for (const e of entries) {
    const { form, problems: all } = buildForm(e.settings, e.questions, {
      formWhere: `Forms sheet, row ${e.row} (${e.name})`,
      noQuestions: `Questions sheet: “${e.name}” has no questions.`,
      tooManyQuestions: (n) => `Questions sheet: “${e.name}” has ${n} questions; a form can have up to ${MAX_QUESTIONS_PER_FORM}.`,
    });
    problems.push(...all);
    if (form) forms.push(form);
  }
  return problems.length ? { forms: [], problems } : { forms, problems: [] };
}
