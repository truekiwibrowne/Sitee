import {
  groupByForm,
  reportCells,
  reportHeaders,
  sheetName,
  toCsv,
  type ExportReport,
} from '@site-streak/shared';
import { saveFile } from '../device/files';
import { addHelpSheet, newWorkbook, saveWorkbook, styleHeader } from '../lib/excel';
import { photoLink } from './loadReports';

// Reports to Excel (a sheet per form, since each form asks different questions) or CSV (one form).

type Progress = (text: string) => void;

/** A link for every photo in each report, in report order. */
async function linksFor(reports: ExportReport[], progress: Progress) {
  const total = reports.reduce((n, r) => n + r.photos.length, 0);
  let done = 0;
  const links = new Map<string, string[]>();
  for (const r of reports) {
    const list: string[] = [];
    for (const p of r.photos) {
      list.push(await photoLink(p.storagePath));
      progress(`Getting photo links: ${++done} of ${total}`);
    }
    links.set(r.id, list);
  }
  return links;
}

const maxPhotos = (reports: ExportReport[]) => Math.max(0, ...reports.map((r) => r.photos.length));

export async function saveReportsExcel(reports: ExportReport[], fileName: string, about: string[], progress: Progress) {
  const links = await linksFor(reports, progress);
  progress('Making the spreadsheet…');
  const book = await newWorkbook();
  addHelpSheet(book, 'Site Streak reports', [
    ...about,
    '',
    'One sheet per form, one row per report. Times are in each project’s own time zone.',
    'Stars are from the reviewer (the role above); "Other reviews" are cross-site checks and spot checks.',
    'Photo links open the photo for anyone who has this file, so share it with care.',
  ]);
  const used = new Set(['how to use']);
  for (const group of groupByForm(reports)) {
    const photoCols = maxPhotos(group.reports);
    const headers = reportHeaders(group.form, photoCols);
    const sheet = book.addWorksheet(sheetName(group.name, used));
    sheet.addRow(headers);
    styleHeader(sheet);
    const firstPhotoCol = headers.length - photoCols + 1;
    for (const r of group.reports) {
      const urls = links.get(r.id) ?? [];
      const row = sheet.addRow(reportCells(r, urls));
      urls.forEach((url, i) => {
        if (url) row.getCell(firstPhotoCol + i).value = { text: `Photo ${i + 1}`, hyperlink: url };
      });
    }
    sheet.columns.forEach((col, i) => {
      col.width = i < 3 ? 18 : Math.min(40, Math.max(12, (headers[i]?.length ?? 10) + 2));
    });
  }
  await saveWorkbook(book, fileName);
}

/** One form's reports as CSV. */
export async function saveReportsCsv(reports: ExportReport[], fileName: string, progress: Progress) {
  const [group] = groupByForm(reports);
  if (!group) return;
  const links = await linksFor(group.reports, progress);
  const photoCols = maxPhotos(group.reports);
  const rows = [reportHeaders(group.form, photoCols), ...group.reports.map((r) => reportCells(r, links.get(r.id) ?? []))];
  // The byte-order mark tells Excel it's UTF-8, so names with accents open right.
  saveFile(new Blob(['﻿', toCsv(rows)], { type: 'text/csv;charset=utf-8' }), `${fileName}.csv`);
}
