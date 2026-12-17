import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  MAX_PROJECTS_PER_FILE,
  MAX_ZONES_PER_FILE,
  paths,
  PROJECT_COLUMNS,
  PROJECT_ZONE_COLUMNS,
  projectsFromSheets,
  projectsToSheets,
  type ExistingPlaces,
  type NewZone,
  type SheetProject,
} from '@site-streak/shared';
import { db } from '../lib/firebase';
import { addHelpSheet, dropdownFrom, newWorkbook, openWorkbook, rowsOf, saveWorkbook, styleHeader } from '../lib/excel';

// Projects and zones as Excel, on the Company tab: download what's there, add rows (by hand or
// with an AI chat), upload to add the new ones. The rows ↔ projects logic is in
// packages/shared/src/projectSheet.ts; this file reads and writes .xlsx and saves.

const PROJECT_ROWS = 100;
const ZONE_ROWS = 1000;

export type Places = {
  projects: (SheetProject & { id: string })[];
  zones: { name: string; projectId: string }[];
};

export async function downloadProjectsTemplate(places: Places) {
  const book = await newWorkbook();
  addHelpSheet(book, 'Site Streak: projects and zones', [
    'A project is one construction site. Zones are the blocks, levels or areas inside it that people report on.',
    'Your projects and zones are already filled in. Add new ones underneath; uploading only adds, it never changes or removes anything.',
    '',
    `1. Projects sheet: one project per row (up to ${MAX_PROJECTS_PER_FILE} new ones).`,
    '   Time zone: from the drop-down, like Africa/Kampala. Due times and streak days follow it. Blank = your computer’s time zone.',
    '   Lunch time and Knock-off time: optional, 24-hour, like 12:30 and 17:00. The two lunchboxes are judged against them.',
    `2. Zones sheet: one zone per row (up to ${MAX_ZONES_PER_FILE} new ones). Project name: from the drop-down.`,
    '   A zone can go on a new project from the Projects sheet, or on one you already have.',
    '3. Save, then in Site Streak go to Company → Lots of projects? Use Excel → Upload the filled-in file.',
    '   You’ll see what will be added before anything is. Nothing is added if any row has a problem; you’ll see what to fix and where.',
    '   To change a project’s address or times later, open it on the Company tab.',
  ]);

  // Time zones on a hidden sheet, for the drop-down (too long for Excel's 255-character list).
  const lists = book.addWorksheet('Lists', { state: 'hidden' });
  const zones = Intl.supportedValuesOf('timeZone');
  zones.forEach((tz, i) => (lists.getCell(i + 1, 1).value = tz));

  const sheets = projectsToSheets(
    places.projects,
    places.zones.map((z) => ({ name: z.name, projectName: places.projects.find((p) => p.id === z.projectId)?.name ?? '' })).filter((z) => z.projectName),
  );

  const ps = book.addWorksheet('Projects');
  ps.columns = PROJECT_COLUMNS.map((header, i) => ({ header, width: [34, 40, 26, 14, 16][i] }));
  styleHeader(ps);
  for (let r = 2; r <= PROJECT_ROWS + 1; r++) {
    const row = ps.getRow(r);
    for (let c = 1; c <= PROJECT_COLUMNS.length; c++) row.getCell(c).numFmt = '@';
    row.getCell(3).dataValidation = dropdownFrom(`Lists!$A$1:$A$${zones.length}`);
  }
  sheets.projects.forEach((values, i) => values.forEach((v, c) => (ps.getCell(i + 2, c + 1).value = v === '' ? null : v)));

  const zs = book.addWorksheet('Zones');
  zs.columns = PROJECT_ZONE_COLUMNS.map((header, i) => ({ header, width: [34, 34][i] }));
  styleHeader(zs);
  for (let r = 2; r <= ZONE_ROWS + 1; r++) {
    const row = zs.getRow(r);
    row.getCell(1).numFmt = '@';
    row.getCell(2).numFmt = '@';
    row.getCell(1).dataValidation = dropdownFrom(`Projects!$A$2:$A$${PROJECT_ROWS + 1}`);
  }
  sheets.zones.forEach((values, i) => values.forEach((v, c) => (zs.getCell(i + 2, c + 1).value = v)));

  // Open on the Projects sheet.
  book.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 2, visibility: 'visible' }];
  await saveWorkbook(book, 'Projects and zones');
}

export type ProjectsUpload = ReturnType<typeof projectsFromSheets>;

/** Reads an uploaded workbook into the new projects and zones, or the problems to fix. */
export async function readProjectsExcel(file: File, existing: ExistingPlaces, defaultTimezone: string): Promise<ProjectsUpload> {
  const none = { newProjects: [], newZones: [], alreadyThere: { projects: 0, zones: 0 } };
  const book = await openWorkbook(file);
  if (!book) return { ...none, problems: ['That file isn’t an Excel workbook (.xlsx). Download the template and fill that in.'] };
  const ps = book.getWorksheet('Projects');
  const zs = book.getWorksheet('Zones');
  if (!ps || !zs) return { ...none, problems: ['The workbook needs the Projects and Zones sheets from the Site Streak template.'] };
  return projectsFromSheets(rowsOf(ps, PROJECT_COLUMNS.length), rowsOf(zs, PROJECT_ZONE_COLUMNS.length), existing, defaultTimezone);
}

/**
 * Adds the new projects, then their zones. Two saves, because the rules check a zone's
 * project already exists (firestore.rules, zones).
 */
export async function saveProjectsAndZones(orgId: string, newProjects: SheetProject[], newZones: NewZone[]): Promise<void> {
  const ids: string[] = [];
  if (newProjects.length) {
    const batch = writeBatch(db);
    for (const p of newProjects) {
      const ref = doc(collection(db, paths.projects(orgId)));
      ids.push(ref.id);
      batch.set(ref, { ...p, baselineId: null, createdAt: serverTimestamp() });
    }
    await batch.commit();
  }
  if (newZones.length) {
    const batch = writeBatch(db);
    for (const z of newZones) {
      const projectId = 'id' in z.project ? z.project.id : ids[z.project.newIndex]!;
      batch.set(doc(collection(db, paths.zones(orgId))), { name: z.name, projectId, geofence: null, createdAt: serverTimestamp() });
    }
    await batch.commit();
  }
}
