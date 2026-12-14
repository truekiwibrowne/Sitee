import { EV_PLAN_COLUMNS, evPlanFromSheet, numericDate, type SheetPackage, type WorkPackage } from '@site-streak/shared';
import { dateOrder } from '../lib/dates';
import { addHelpSheet, dropdown, newWorkbook, openWorkbook, rowsOf, saveWorkbook, styleHeader } from '../lib/excel';

// A project's earned value plan as Excel: one work package per row. The rows → packages logic
// is in packages/shared/src/earnedValue.ts; this file only reads and writes .xlsx.

const PLAN_ROWS = 200;

export async function downloadEvPlan(projectName: string, currency: string, packages: WorkPackage[], zones: { id: string; name: string }[]) {
  const book = await newWorkbook();
  addHelpSheet(book, `Site Streak: earned value plan for ${projectName}`, [
    'One work package per row on the Plan sheet: a part of the job with its own budget and planned dates.',
    '',
    'Code: your own reference, like 1.1 or the BoQ section. Keep codes the same when you update the plan, so progress already reported stays with each package.',
    `Budget: what the package is worth, in ${currency}, as a number (1,250,000 is fine).`,
    `Planned start and finish: dates, like 2026-11-30 or ${numericDate('2026-11-30', dateOrder())}. Planned value spreads each package’s budget evenly between them.`,
    'Zone: optional, from the drop-down.',
    '',
    'Save, then in Site Streak open the project and press Upload from Excel. Check the packages, then Save the plan.',
    'Nothing changes if any row has a problem; you’ll see what to fix.',
  ]);
  const sheet = book.addWorksheet('Plan');
  sheet.columns = EV_PLAN_COLUMNS.map((header, i) => ({ header, width: [10, 40, 18, 16, 16, 24][i] }));
  styleHeader(sheet);
  const zoneName = (id: string | null) => zones.find((z) => z.id === id)?.name ?? '';
  packages.forEach((p, i) => {
    const row = sheet.getRow(i + 2);
    row.values = [p.code, p.name, p.budget, p.start, p.finish, zoneName(p.zoneId)];
  });
  for (let r = 2; r <= PLAN_ROWS + 1; r++) {
    const row = sheet.getRow(r);
    [1, 2, 4, 5, 6].forEach((c) => (row.getCell(c).numFmt = '@'));
    row.getCell(3).numFmt = '#,##0';
    if (zones.length) row.getCell(6).dataValidation = dropdown(zones.map((z) => z.name));
  }
  book.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 1, visibility: 'visible' }];
  await saveWorkbook(book, `Earned value plan - ${projectName}`);
}

/** Reads an uploaded Plan sheet into packages (without ids), or the problems to fix. */
export async function readEvPlan(file: File, zones: { id: string; name: string }[]): Promise<{ packages: SheetPackage[]; problems: string[] }> {
  const book = await openWorkbook(file);
  if (!book) return { packages: [], problems: ['That file isn’t an Excel workbook (.xlsx). Download the template and fill that in.'] };
  const sheet = book.getWorksheet('Plan');
  if (!sheet) return { packages: [], problems: ['The workbook needs the Plan sheet from the Site Streak template.'] };
  return evPlanFromSheet(rowsOf(sheet, EV_PLAN_COLUMNS.length), zones, dateOrder());
}
