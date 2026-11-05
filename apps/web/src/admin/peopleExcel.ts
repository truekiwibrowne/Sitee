import { PEOPLE_COLUMNS, peopleRowsFromSheet, ROLE_LABEL, ROLES, zoneLabel, type InviteRow, type PeopleLists } from '@site-streak/shared';
import { addHelpSheet, dropdown, newWorkbook, openWorkbook, rowsOf, saveWorkbook, styleHeader } from '../lib/excel';

// Inviting many people as Excel: a People sheet with a Role drop-down, and the company's
// projects and zones listed to copy from. The rows → invites logic is in
// packages/shared/src/peopleSheet.ts; this file only reads and writes .xlsx.

const PEOPLE_ROWS = 200;

export async function downloadPeopleTemplate(lists: PeopleLists) {
  const book = await newWorkbook();
  const projectName = (id: string) => lists.projects.find((p) => p.id === id)?.name ?? '';
  addHelpSheet(book, 'Site Streak: invite people', [
    'One person per row on the People sheet. Each gets an invite to their email and joins when they sign in with it.',
    '',
    'Role: pick from the drop-down.',
    'Projects: the project names, separated by ; (copy them from the Projects and zones sheet). Not needed if you list zones.',
    'Zones: for foremen and site managers, the zones they work in, like “Block A · Riverside Apartments”, separated by ;',
    '',
    'Example: Nia Okoth | nia@company.com | Foreman | | Block A · Riverside Apartments; Block B · Riverside Apartments',
    '',
    'Save, then in Site Streak: People → Upload the filled-in file. You’ll see who will be invited before anything is sent.',
    'Nobody is invited if any row has a problem; you’ll see what to fix.',
  ]);

  const places = book.addWorksheet('Projects and zones');
  places.columns = [
    { header: 'Projects', width: 34 },
    { header: 'Zones', width: 44 },
  ];
  styleHeader(places);
  lists.projects.forEach((p, i) => (places.getCell(i + 2, 1).value = p.name));
  lists.zones.forEach((z, i) => (places.getCell(i + 2, 2).value = zoneLabel(z.name, projectName(z.projectId))));

  const sheet = book.addWorksheet('People');
  sheet.columns = PEOPLE_COLUMNS.map((header, i) => ({ header, width: [26, 32, 24, 36, 52][i] }));
  styleHeader(sheet);
  for (let r = 2; r <= PEOPLE_ROWS + 1; r++) {
    const row = sheet.getRow(r);
    for (let c = 1; c <= PEOPLE_COLUMNS.length; c++) row.getCell(c).numFmt = '@';
    row.getCell(3).dataValidation = dropdown(ROLES.map((role) => ROLE_LABEL[role]));
  }
  // People first when the file opens.
  book.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 2, visibility: 'visible' }];
  await saveWorkbook(book, 'Invite people');
}

/** Reads an uploaded People sheet into invites, or the list of problems to fix. */
export async function readPeopleExcel(file: File, lists: PeopleLists): Promise<{ rows: InviteRow[]; problems: string[] }> {
  const book = await openWorkbook(file);
  if (!book) return { rows: [], problems: ['That file isn’t an Excel workbook (.xlsx). Download the template and fill that in.'] };
  const sheet = book.getWorksheet('People');
  if (!sheet) return { rows: [], problems: ['The workbook needs the People sheet from the Site Streak template.'] };
  return peopleRowsFromSheet(rowsOf(sheet, PEOPLE_COLUMNS.length), lists);
}
