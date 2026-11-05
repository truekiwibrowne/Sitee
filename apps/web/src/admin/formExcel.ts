import { FIELD_TYPE_LABEL, FORM_SETTINGS, formFromSheets, formToSheets, QUESTION_COLUMNS, YES_NO, type TemplateBody } from '@site-streak/shared';
import { addHelpSheet, dropdown, newWorkbook, openWorkbook, rowsOf, saveWorkbook, styleHeader, textOf } from '../lib/excel';

// Forms as Excel workbooks: download one (or a blank template), edit it in Excel, upload it
// to make a new form. The rows ↔ form logic is in packages/shared/src/formSheet.ts; this
// file only reads and writes .xlsx.

type Project = { id: string; name: string };

const QUESTION_ROWS = 100;

/** Downloads a form (or the blank one) as an Excel file. */
export async function downloadFormExcel(form: TemplateBody, projects: Project[]) {
  const book = await newWorkbook();
  const { settings, questions } = formToSheets(form, projects);

  addHelpSheet(book, 'Site Streak form template', [
    '1. On the Form sheet, fill in column B. Use the drop-down lists where there is one.',
    '2. On the Questions sheet, add one question per row. Leave a row’s Question blank to skip it.',
    '   Answer type: Text, Number, Pick from a list or Photos.',
    '   Pick from a list: put the choices in column C, separated by ;  e.g.  Yes; No; N/A',
    '   Number: optional unit (e.g. mm) and lowest allowed value.',
    '   Photos: the fewest photos needed.',
    '3. Save, then in Site Streak go to Tasks → New form → From an Excel file.',
    '   The form opens in the form builder so you can check it before saving. It’s always saved as a new form.',
  ]);

  const sheet = book.addWorksheet('Form');
  sheet.columns = [
    { header: 'Setting', width: 30 },
    { header: 'Value', width: 45 },
    { header: 'Help', width: 60 },
  ];
  styleHeader(sheet);
  settings.forEach(([label, value], i) => {
    const row = sheet.getRow(i + 2);
    row.getCell(1).value = label;
    row.getCell(1).font = { bold: true };
    const cell = row.getCell(2);
    // Text, so Excel doesn't turn 08:00 or 2026-12-01 into its own times and dates.
    cell.numFmt = '@';
    cell.value = typeof value === 'number' ? value : String(value);
    const setting = FORM_SETTINGS[i]!;
    if (setting.choices) cell.dataValidation = dropdown(setting.choices);
    row.getCell(3).value = setting.help;
    row.getCell(3).font = { color: { argb: 'FF5A6478' } };
  });

  const qs = book.addWorksheet('Questions');
  qs.columns = QUESTION_COLUMNS.map((header, i) => ({ header, width: [44, 18, 36, 18, 10, 14, 14][i] }));
  styleHeader(qs);
  for (let r = 2; r <= QUESTION_ROWS + 1; r++) {
    const row = qs.getRow(r);
    for (let c = 1; c <= QUESTION_COLUMNS.length; c++) row.getCell(c).numFmt = '@';
    row.getCell(2).dataValidation = dropdown(Object.values(FIELD_TYPE_LABEL));
    row.getCell(4).dataValidation = dropdown(YES_NO);
  }
  questions.forEach((q, i) => q.forEach((v, c) => (qs.getCell(i + 2, c + 1).value = v === '' ? null : v)));
  await saveWorkbook(book, form.name.trim() || 'Form template');
}

/** Reads an uploaded workbook into a new form, or the list of problems to fix. */
export async function readFormExcel(file: File, projects: Project[]): Promise<{ form: TemplateBody | null; problems: string[] }> {
  const book = await openWorkbook(file);
  if (!book) return { form: null, problems: ['That file isn’t an Excel workbook (.xlsx). Download the template and fill that in.'] };
  const formSheet = book.getWorksheet('Form');
  const questionSheet = book.getWorksheet('Questions');
  if (!formSheet || !questionSheet) {
    return { form: null, problems: ['The workbook needs the Form and Questions sheets from the Site Streak template.'] };
  }
  const settings: Record<string, string> = {};
  formSheet.eachRow((row, n) => {
    if (n > 1) settings[textOf(row.getCell(1))] = textOf(row.getCell(2));
  });
  return formFromSheets(settings, rowsOf(questionSheet, QUESTION_COLUMNS.length), projects);
}
