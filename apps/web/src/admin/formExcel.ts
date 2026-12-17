import {
  FIELD_TYPE_LABEL,
  FORM_QUESTION_COLUMNS,
  FORM_SETTINGS,
  formFromSheets,
  FORMS_COLUMNS,
  formsFromSheets,
  formsToSheets,
  MAX_FORMS_PER_FILE,
  QUESTION_COLUMNS,
  YES_NO,
  type TemplateBody,
} from '@site-streak/shared';
import { addHelpSheet, dropdown, dropdownFrom, newWorkbook, openWorkbook, rowsOf, saveWorkbook, styleHeader, textOf } from '../lib/excel';

// Forms as Excel workbooks: download one form, several, or the blank template; fill it in (by
// hand or with an AI chat); upload it to add them as new forms. One form per row on the Forms
// sheet, one question per row on the Questions sheet. The rows ↔ forms logic is in
// packages/shared/src/formSheet.ts; this file only reads and writes .xlsx.

const QUESTION_ROWS = 2000;

/** Downloads forms as an Excel file; no forms gives the blank template. */
export async function downloadFormsExcel(forms: TemplateBody[], fileName: string) {
  const book = await newWorkbook();
  const sheets = formsToSheets(forms);

  addHelpSheet(book, 'Site Streak forms template', [
    'One file can hold many forms (up to 50).',
    '',
    '1. Forms sheet: one form per row. Give each form its own name in column A.',
    '   Type, Checked by, Can be done early and Switched on: use the drop-down lists.',
    '   XP: 0 to 500. Checked by: the role above rates it 1–3 stars; Nobody pays the XP straight away.',
    '   Blank cells get the usual values: Type Other, XP 30, Checked by The role above, Can be done early Yes, Switched on Yes.',
    '2. Questions sheet: one question per row, in the order they’re asked.',
    '   Form name: which form the question is on, exactly as on the Forms sheet.',
    '   Answer type: Text, Number, Pick from a list or Photos.',
    '   Pick from a list: put the choices in column D, separated by ;  e.g.  Yes; No; N/A',
    '   Number: optional unit (e.g. mm) and lowest allowed value.',
    '   Photos: the fewest photos needed.',
    '   Leave a row’s Question blank to skip it.',
    '3. Save, then in Site Streak go to Tasks → New form → From an Excel file.',
    '   With one form it opens in the form builder. With several you get a list to check: open any of them, or save them all.',
    '   They’re always saved as new forms. Nothing is added if the file has a problem; you’ll see what to fix and where.',
  ]);

  const formSheet = book.addWorksheet('Forms');
  formSheet.columns = FORMS_COLUMNS.map((header, i) => ({ header, width: [36, 22, 26, 8, 18, 18, 14][i] }));
  styleHeader(formSheet);
  for (let r = 2; r <= MAX_FORMS_PER_FILE + 1; r++) {
    const row = formSheet.getRow(r);
    FORM_SETTINGS.forEach((setting, c) => {
      const cell = row.getCell(c + 1);
      // Text, so Excel doesn't turn values into its own numbers and dates. XP stays a number.
      if (setting.key !== 'xp') cell.numFmt = '@';
      if (setting.choices) cell.dataValidation = dropdown(setting.choices);
    });
  }
  sheets.forms.forEach((values, i) => values.forEach((v, c) => (formSheet.getCell(i + 2, c + 1).value = v === '' ? null : v)));

  const qs = book.addWorksheet('Questions');
  qs.columns = FORM_QUESTION_COLUMNS.map((header, i) => ({ header, width: [30, 44, 18, 36, 18, 10, 14, 14][i] }));
  styleHeader(qs);
  const typeColumn = 1 + QUESTION_COLUMNS.indexOf('Answer type') + 1;
  const requiredColumn = 1 + QUESTION_COLUMNS.indexOf('Must be answered') + 1;
  for (let r = 2; r <= QUESTION_ROWS + 1; r++) {
    const row = qs.getRow(r);
    for (let c = 1; c <= FORM_QUESTION_COLUMNS.length; c++) row.getCell(c).numFmt = '@';
    row.getCell(1).dataValidation = dropdownFrom(`Forms!$A$2:$A$${MAX_FORMS_PER_FILE + 1}`);
    row.getCell(typeColumn).dataValidation = dropdown(Object.values(FIELD_TYPE_LABEL));
    row.getCell(requiredColumn).dataValidation = dropdown(YES_NO);
  }
  sheets.questions.forEach((q, i) => q.forEach((v, c) => (qs.getCell(i + 2, c + 1).value = v === '' ? null : v)));

  // Open on the Forms sheet.
  book.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 1, visibility: 'visible' }];
  await saveWorkbook(book, fileName);
}

/** Downloads one form as an Excel file. */
export async function downloadFormExcel(form: TemplateBody) {
  await downloadFormsExcel([form], form.name.trim() || 'Forms template');
}

/**
 * Reads an uploaded workbook into new forms, or the list of problems to fix. Reads the Forms
 * and Questions sheets; files saved before December 2026 (a Form sheet, one form) still work.
 */
export async function readFormsExcel(file: File): Promise<{ forms: TemplateBody[]; problems: string[] }> {
  const book = await openWorkbook(file);
  if (!book) return { forms: [], problems: ['That file isn’t an Excel workbook (.xlsx). Download the template and fill that in.'] };
  const questionSheet = book.getWorksheet('Questions');
  const formsSheet = book.getWorksheet('Forms');
  if (formsSheet && questionSheet) {
    return formsFromSheets(rowsOf(formsSheet, FORMS_COLUMNS.length), rowsOf(questionSheet, FORM_QUESTION_COLUMNS.length));
  }
  const oldSheet = book.getWorksheet('Form');
  if (oldSheet && questionSheet) {
    const settings: Record<string, string> = {};
    oldSheet.eachRow((row, n) => {
      if (n > 1) settings[textOf(row.getCell(1))] = textOf(row.getCell(2));
    });
    const { form, problems } = formFromSheets(settings, rowsOf(questionSheet, QUESTION_COLUMNS.length));
    return { forms: form ? [form] : [], problems };
  }
  return { forms: [], problems: ['The workbook needs the Forms and Questions sheets from the Site Streak template.'] };
}
