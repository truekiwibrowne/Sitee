import type { Cell, Workbook, Worksheet } from 'exceljs';
import { saveFile } from '../device/files';

// Shared bits for the Excel templates (forms, bulk assigning). ExcelJS is loaded when first
// needed, not with the app, and kept out of the offline cache (vite.config.ts).

export async function newWorkbook(): Promise<Workbook> {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.creator = 'Site Streak';
  return book;
}

/** Opens an uploaded .xlsx, or null if it isn't one. */
export async function openWorkbook(file: File): Promise<Workbook | null> {
  const book = await newWorkbook();
  try {
    await book.xlsx.load(await file.arrayBuffer());
    return book;
  } catch {
    return null;
  }
}

export async function saveWorkbook(book: Workbook, fileName: string) {
  const data = await book.xlsx.writeBuffer();
  const name = fileName.replace(/[\\/:*?"<>|]/g, '-');
  saveFile(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${name}.xlsx`);
}

/** A drop-down list of fixed choices (Excel caps the list text at 255 characters). */
export const dropdown = (choices: string[]) => ({ type: 'list' as const, allowBlank: true, formulae: [`"${choices.join(',')}"`] });

/** A drop-down list from a range on another sheet, for longer lists like people. */
export const dropdownFrom = (range: string) => ({ type: 'list' as const, allowBlank: true, formulae: [range] });

/** Bold yellow header row that stays put while scrolling. */
export function styleHeader(sheet: Worksheet) {
  const header = sheet.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC93C' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

/** A "How to use" sheet: a bold title, then one line per row. */
export function addHelpSheet(book: Workbook, title: string, lines: string[]) {
  const help = book.addWorksheet('How to use');
  help.getColumn(1).width = 110;
  [title, '', ...lines].forEach((line, i) => {
    help.getCell(i + 1, 1).value = line;
    if (i === 0) help.getCell(1, 1).font = { bold: true, size: 14 };
  });
}

/** A cell as the text someone typed, even when Excel stored a number, date or time. */
export function textOf(cell: Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    const iso = v.toISOString();
    // Excel keeps a time on its own as a date in 1899.
    return iso.startsWith('1899-12-30') || iso.startsWith('1899-12-31') ? iso.slice(11, 16) : iso.slice(0, 10);
  }
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return String(v.result ?? '');
    if ('text' in v) return String(v.text);
  }
  return String(v).trim();
}

/** Every row under a sheet's header, as text, keeping row positions. */
export function rowsOf(sheet: Worksheet, columns: number): string[][] {
  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, n) => {
    if (n > 1) rows[n - 2] = Array.from({ length: columns }, (_, c) => textOf(row.getCell(c + 1)));
  });
  return Array.from(rows, (r) => r ?? []);
}
