// Projects and zones as a spreadsheet, for the Excel template admins download, fill in (by hand
// or with an AI chat) and upload on the Company tab (apps/web/src/admin/projectsExcel.ts does
// the .xlsx). A Projects sheet (one per row) and a Zones sheet (one per row, its project's name
// first). An upload only adds: projects and zones already in Site Streak are left as they are.
// Reading back reports every problem with its sheet and row.

export const PROJECT_COLUMNS = ['Project name', 'Address', 'Time zone', 'Lunch time', 'Knock-off time'];
export const PROJECT_ZONE_COLUMNS = ['Project name', 'Zone'];
/** Most new projects and zones in one file. */
export const MAX_PROJECTS_PER_FILE = 50;
export const MAX_ZONES_PER_FILE = 500;

type Cell = string | number;

export type SheetProject = { name: string; address: string; timezone: string; lunchTime?: string; knockOffTime?: string };
/** A new zone's project: one already in Site Streak, or the nth new project in `newProjects`. */
export type NewZone = { name: string; project: { id: string } | { newIndex: number } };
export type ExistingPlaces = { projects: { id: string; name: string }[]; zones: { name: string; projectId: string }[] };

const same = (a: string) => a.trim().toLowerCase();
const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** A time zone as written ("africa/dar es salaam") → its proper name, or null if there's no such zone. */
export function timeZoneOf(text: string): string | null {
  const v = text.trim().replace(/\s+/g, '_');
  if (!v) return null;
  try {
    return new Intl.DateTimeFormat('en', { timeZone: v }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** Projects and zones as the two tables (what's already there, for the download). */
export function projectsToSheets(projects: SheetProject[], zones: { name: string; projectName: string }[]): { projects: Cell[][]; zones: Cell[][] } {
  return {
    projects: projects.map((p) => [p.name, p.address, p.timezone, p.lunchTime ?? '', p.knockOffTime ?? '']),
    zones: zones.map((z) => [z.projectName, z.name]),
  };
}

/**
 * Reads the two tables (row i is Excel row i + 2; blank rows skipped) into what's new. A blank
 * time zone is `defaultTimezone`; blank lunch and knock-off times use the app's usual ones.
 * Returns the new projects and zones, or none and every problem.
 */
export function projectsFromSheets(
  projectRows: string[][],
  zoneRows: string[][],
  existing: ExistingPlaces,
  defaultTimezone: string,
): { newProjects: SheetProject[]; newZones: NewZone[]; alreadyThere: { projects: number; zones: number }; problems: string[] } {
  const problems: string[] = [];
  const blank = (cells: string[] | undefined) => !cells || cells.every((c) => !String(c ?? '').trim());
  const none = { newProjects: [], newZones: [], alreadyThere: { projects: 0, zones: 0 } };

  // Projects: every named row, so zones can find it even if the row has a problem.
  const listed: { row: number; name: string; existingId: string | null; newIndex: number | null }[] = [];
  const newProjects: SheetProject[] = [];
  let filledRows = 0;
  projectRows.forEach((raw, i) => {
    if (blank(raw)) return;
    filledRows += 1;
    const row = i + 2;
    const [name = '', address = '', tz = '', lunch = '', knockOff = ''] = raw.map((c) => String(c ?? '').trim());
    if (!name) return void problems.push(`Projects sheet, row ${row}: give the project a name.`);
    const first = listed.find((p) => same(p.name) === same(name));
    if (first) return void problems.push(`Projects sheet, row ${row}: “${name}” is already on row ${first.row}. Give each project its own name.`);
    const there = existing.projects.find((p) => same(p.name) === same(name));
    if (there) return void listed.push({ row, name, existingId: there.id, newIndex: null });

    const timezone = tz ? timeZoneOf(tz) : defaultTimezone;
    if (!timezone) problems.push(`Projects sheet, row ${row}: “${tz}” isn’t a time zone. Use one like Africa/Kampala (from the drop-down).`);
    if (lunch && !isTime(lunch)) problems.push(`Projects sheet, row ${row}: lunch time should be 24-hour, like 12:30.`);
    if (knockOff && !isTime(knockOff)) problems.push(`Projects sheet, row ${row}: knock-off time should be 24-hour, like 17:00.`);
    listed.push({ row, name, existingId: null, newIndex: newProjects.length });
    newProjects.push({ name, address, timezone: timezone ?? defaultTimezone, ...(lunch ? { lunchTime: lunch } : {}), ...(knockOff ? { knockOffTime: knockOff } : {}) });
  });
  if (newProjects.length > MAX_PROJECTS_PER_FILE) {
    return { ...none, problems: [`Projects sheet: up to ${MAX_PROJECTS_PER_FILE} new projects in one file. Split them into two files.`] };
  }

  // Zones: on a project from the sheet, or one already in Site Streak.
  const newZones: NewZone[] = [];
  let zonesThere = 0;
  zoneRows.forEach((raw, i) => {
    if (blank(raw)) return;
    const row = i + 2;
    const [projectName = '', name = ''] = raw.map((c) => String(c ?? '').trim());
    if (!name) return;
    let project: NewZone['project'] | null = null;
    if (!projectName) {
      if (filledRows === 1 && listed.length === 1) project = listed[0]!.existingId ? { id: listed[0]!.existingId } : { newIndex: listed[0]!.newIndex! };
      else return void problems.push(`Zones sheet, row ${row}: say which project this zone is in, in the Project name column.`);
    } else {
      const onSheet = listed.find((p) => same(p.name) === same(projectName));
      const there = onSheet?.existingId ?? existing.projects.find((p) => same(p.name) === same(projectName))?.id;
      if (there) project = { id: there };
      else if (onSheet) project = { newIndex: onSheet.newIndex! };
      else return void problems.push(`Zones sheet, row ${row}: there’s no project called “${projectName}” on the Projects sheet or in Site Streak.`);
    }
    const key = (z: NewZone['project']) => ('id' in z ? `id:${z.id}` : `new:${z.newIndex}`);
    if ('id' in project && existing.zones.some((z) => z.projectId === project.id && same(z.name) === same(name))) return void (zonesThere += 1);
    if (newZones.some((z) => key(z.project) === key(project) && same(z.name) === same(name))) return;
    newZones.push({ name, project });
  });
  if (newZones.length > MAX_ZONES_PER_FILE) {
    return { ...none, problems: [`Zones sheet: up to ${MAX_ZONES_PER_FILE} new zones in one file. Split them into two files.`] };
  }

  if (problems.length) return { ...none, problems };
  if (newProjects.length === 0 && newZones.length === 0) {
    return { ...none, problems: ['Nothing new to add: every project and zone in the file is already in Site Streak.'] };
  }
  return { newProjects, newZones, alreadyThere: { projects: listed.filter((p) => p.existingId).length, zones: zonesThere }, problems: [] };
}
