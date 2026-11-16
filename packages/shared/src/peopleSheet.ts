import { ROLES, ROLE_LABEL, ROLE_PLURAL, type Role } from './roles.js';

// Inviting many people at once as a spreadsheet: the admin downloads a People sheet
// (apps/web/src/admin/peopleExcel.ts does the .xlsx), fills in one person per row and
// uploads it. Rows use project and zone names, not ids; reading back reports every problem
// with its row. The inviteBulk function checks everything again before inviting anyone.

export const PEOPLE_COLUMNS = ['Name', 'Email', 'Role', 'Projects', 'Zones'];
/** Most people one upload can invite. */
export const MAX_PEOPLE_ROWS = 200;

/** A zone as written in the sheet, e.g. "Block A · Riverside Apartments". */
export const zoneLabel = (zoneName: string, projectName: string) => `${zoneName} · ${projectName}`;

export type PeopleLists = {
  projects: { id: string; name: string }[];
  zones: { id: string; name: string; projectId: string }[];
  /** Emails already in the company: they can't be invited again. */
  memberEmails: string[];
};

export type InviteRow = { line: number; name: string; email: string; role: Role; projectIds: string[]; zoneIds: string[] };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Several names in one cell, separated by ; or new lines (commas can be part of a name). */
const split = (cell: string) =>
  cell
    .split(/[;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
/** An email address we can invite. No "/": invites are kept under the address, as a document id. */
export const isEmail = (v: string) => v.length <= 200 && /^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/.test(v);

/** Reads the People sheet rows (under the header). Returns the invites, or every problem. */
export function peopleRowsFromSheet(sheetRows: string[][], lists: PeopleLists): { rows: InviteRow[]; problems: string[] } {
  const rows: InviteRow[] = [];
  const problems: string[] = [];
  const seen = new Map<string, number>();
  const projectName = (id: string) => lists.projects.find((p) => p.id === id)?.name ?? '';

  sheetRows.forEach((cells, i) => {
    const [name = '', emailText = '', roleText = '', projectsText = '', zonesText = ''] = cells.map((c) => String(c ?? '').trim());
    if (![name, emailText, roleText, projectsText, zonesText].some(Boolean)) return;
    const line = i + 2;
    const at = `Row ${line}`;
    const before = problems.length;
    const email = emailText.toLowerCase();

    if (!name) problems.push(`${at}: what’s their name?`);
    else if (name.length > 80) problems.push(`${at}: the name is too long (80 characters at most).`);
    if (!email) problems.push(`${at}: what’s their email address?`);
    else if (!isEmail(email)) problems.push(`${at}: “${emailText}” doesn’t look like an email address.`);
    else if (lists.memberEmails.some((m) => same(m, email))) problems.push(`${at}: ${email} is already in your company.`);
    else if (seen.has(email)) problems.push(`${at}: ${email} is also on row ${seen.get(email)}.`);
    if (email) seen.set(email, line);

    const role = ROLES.find((r) => same(ROLE_LABEL[r], roleText) || same(r, roleText));
    if (!roleText) problems.push(`${at}: which role?`);
    else if (!role) problems.push(`${at}: role “${roleText}” isn’t one of the choices.`);

    const projectIds = new Set<string>();
    for (const p of split(projectsText)) {
      const project = lists.projects.find((x) => same(x.name, p));
      if (project) projectIds.add(project.id);
      else problems.push(`${at}: there’s no project called “${p}”.`);
    }
    // A zone by "Zone · Project", or just its name when only one project has it. Its project comes with it.
    const zoneIds = new Set<string>();
    for (const z of split(zonesText)) {
      const exact = lists.zones.filter((x) => same(zoneLabel(x.name, projectName(x.projectId)), z));
      const byName = lists.zones.filter((x) => same(x.name, z));
      const zone = exact[0] ?? (byName.length === 1 ? byName[0] : undefined);
      if (zone) {
        zoneIds.add(zone.id);
        projectIds.add(zone.projectId);
      } else if (byName.length > 1) problems.push(`${at}: more than one project has a zone called “${z}”. Write it as “${z} · Project name”.`);
      else problems.push(`${at}: there’s no zone called “${z}”.`);
    }
    if (role && role !== 'admin' && projectIds.size === 0) problems.push(`${at}: which project(s) are they on?`);
    if ((role === 'foreman' || role === 'siteManager') && projectIds.size > 0 && zoneIds.size === 0) {
      problems.push(`${at}: ${ROLE_PLURAL[role].toLowerCase()} work in zones. Which zone(s)?`);
    }

    if (problems.length === before && role) rows.push({ line, name, email, role, projectIds: [...projectIds], zoneIds: [...zoneIds] });
  });

  if (rows.length === 0 && problems.length === 0) problems.push('The People sheet is empty. Add one person per row under the headings.');
  if (rows.length + problems.length > MAX_PEOPLE_ROWS) problems.push(`Upload up to ${MAX_PEOPLE_ROWS} people at a time.`);
  return { rows: problems.length ? [] : rows, problems };
}
