import { ASSIGN_COLUMNS, assignRowsFromSheet, personLabel, REPEAT_LABEL, REPEATS, type AssignRow } from '@site-streak/shared';
import { addHelpSheet, dropdown, dropdownFrom, newWorkbook, openWorkbook, rowsOf, saveWorkbook, styleHeader } from '../lib/excel';

// Bulk assigning as Excel: a Tasks sheet with drop-downs for the people, forms and places this
// manager can use. The rows → jobs logic is in packages/shared/src/assignSheet.ts; this file
// only reads and writes .xlsx.

export type AssignLists = {
  people: { id: string; name: string; email: string }[];
  forms: { id: string; name: string }[];
  places: { label: string; projectId: string; zoneId: string | null }[];
};

const TASK_ROWS = 300;

export async function downloadAssignTemplate(lists: AssignLists, today: string) {
  const book = await newWorkbook();
  addHelpSheet(book, 'Site Streak: assign tasks', [
    'One job per row on the Tasks sheet. Use the drop-down lists for Person, Form, Where and Repeat.',
    '',
    'Start date: the first day, like 2026-11-30. Once: that’s the day it’s due (up to two months ahead).',
    'End date: the last day for repeating jobs. Use the end of the week, the month or the whole project.',
    'Repeat: Once, Every day, Every work day (Mon–Sat), Weekly or Monthly.',
    'Days: weekly, the days, like Mon, Thu. Monthly, the dates, like 1, 15 (31 = last day of the month).',
    'Due time: optional, 24-hour, like 14:30. Blank = any time that day.',
    '',
    `Example: Grace Foreman (grace@company.com) | Daily site walk | Block A · Riverside | ${today} | 2027-06-30 | Weekly | Mon, Thu | 09:00`,
    '',
    'Save, then in Site Streak: Assign a task → Upload the Excel file. You’ll see a summary before anything is assigned.',
    'Repeating jobs appear on people’s paths a month at a time; nothing is assigned if any row has a problem.',
  ]);

  // Lists for the drop-downs, on a hidden sheet so they can be longer than Excel's 255-character limit.
  const listSheet = book.addWorksheet('Lists', { state: 'hidden' });
  const columns = [lists.people.map(personLabel), lists.forms.map((f) => f.name), lists.places.map((p) => p.label)];
  columns.forEach((values, c) => values.forEach((v, r) => (listSheet.getCell(r + 1, c + 1).value = v)));
  const range = (c: number, n: number) => `Lists!$${'ABC'[c]}$1:$${'ABC'[c]}$${Math.max(n, 1)}`;

  const sheet = book.addWorksheet('Tasks');
  sheet.columns = ASSIGN_COLUMNS.map((header, i) => ({ header, width: [36, 30, 32, 13, 13, 24, 14, 10][i] }));
  styleHeader(sheet);
  for (let r = 2; r <= TASK_ROWS + 1; r++) {
    const row = sheet.getRow(r);
    // Text, so Excel doesn't turn dates and times into its own.
    for (let c = 1; c <= ASSIGN_COLUMNS.length; c++) row.getCell(c).numFmt = '@';
    row.getCell(1).dataValidation = dropdownFrom(range(0, columns[0]!.length));
    row.getCell(2).dataValidation = dropdownFrom(range(1, columns[1]!.length));
    row.getCell(3).dataValidation = dropdownFrom(range(2, columns[2]!.length));
    row.getCell(6).dataValidation = dropdown(REPEATS.map((r) => REPEAT_LABEL[r]));
  }
  // Tasks first when the file opens.
  book.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 2, visibility: 'visible' }];
  await saveWorkbook(book, 'Assign tasks');
}

/** Reads an uploaded Tasks sheet into jobs, or the list of problems to fix. */
export async function readAssignExcel(file: File, lists: AssignLists): Promise<{ rows: (AssignRow & { line: number })[]; problems: string[] }> {
  const book = await openWorkbook(file);
  if (!book) return { rows: [], problems: ['That file isn’t an Excel workbook (.xlsx). Download the template and fill that in.'] };
  const sheet = book.getWorksheet('Tasks');
  if (!sheet) return { rows: [], problems: ['The workbook needs the Tasks sheet from the Site Streak template.'] };
  return assignRowsFromSheet(rowsOf(sheet, ASSIGN_COLUMNS.length), lists);
}
