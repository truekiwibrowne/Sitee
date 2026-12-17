import { ASSIGN_COLUMNS, MAX_ASSIGN_ROWS, REPEAT_LABEL } from './assignSheet.js';
import { EV_PLAN_COLUMNS } from './earnedValue.js';
import { FIELD_TYPE_LABEL, FORM_QUESTION_COLUMNS, FORM_SETTINGS, MAX_FORMS_PER_FILE, MAX_QUESTIONS_PER_FORM } from './formSheet.js';
import { MAX_PEOPLE_ROWS, PEOPLE_COLUMNS } from './peopleSheet.js';
import { MAX_PROJECTS_PER_FILE, MAX_ZONES_PER_FILE, PROJECT_COLUMNS, PROJECT_ZONE_COLUMNS } from './projectSheet.js';
import { ROLES, ROLE_LABEL } from './roles.js';

// Prompts an admin copies into their own AI chat (ChatGPT, Claude, Copilot, Gemini…) with their
// own files and our Excel template, so the AI fills the template in for them. Nothing here is
// sent anywhere by Site Streak. Built from the templates' own columns and choices, so a change
// to a template changes its prompt (aiPrompts.test.ts checks every column and choice is named).

export type AiPromptFor = 'forms' | 'workPackages' | 'people' | 'assign' | 'projects';

/** Prompts that need names and emails in the admin's files, so the app warns before they're used. */
export const AI_PROMPT_SHARES_PERSONAL: Record<AiPromptFor, boolean> = { forms: false, workPackages: false, people: true, assign: true, projects: false };

const quoted = (items: string[]) => items.map((i) => `“${i}”`).join(', ');
const setting = (key: string) => FORM_SETTINGS.find((s) => s.key === key)!;
const settingChoices = (key: string) => quoted(setting(key).choices ?? []);

function prompt(parts: { mine: string; template: string; sheets: string[]; perRow: string; columns: string[]; extra?: string[]; dates?: boolean }): string {
  const sheets = quoted(parts.sheets).replace(/, ([^,]*)$/, ' and $1');
  return [
    'I’m setting up Site Streak, an app for construction site reports and tasks. I’ve attached:',
    `1. ${parts.mine}, in the format we use now.`,
    `2. The Site Streak ${parts.template} template (an .xlsx Excel file).`,
    '',
    `Copy what’s in my files into the template. Read its “How to use” sheet first. Fill in only the ${sheets} ${parts.sheets.length > 1 ? 'sheets' : 'sheet'}, starting on row 2, ${parts.perRow}.`,
    '',
    'Columns:',
    ...parts.columns.map((c) => `- ${c}`),
    ...(parts.extra?.length ? ['', ...parts.extra] : []),
    '',
    'Rules:',
    '- Keep every sheet name, header and column exactly as they are. Don’t add, rename, move or delete sheets or columns, and don’t add notes, totals or blank rows between rows.',
    '- Where a column has a list of choices, use one of them, spelled exactly as written here.',
    ...(parts.dates ? ['- Write dates as YYYY-MM-DD, like 2026-11-30.'] : []),
    '- If something isn’t in my files, leave the cell blank. Don’t make anything up.',
    '- Give me back the filled-in template as an .xlsx file to download. If you can’t make files, give me each sheet as a table with the same columns, in the same order, so I can paste it into the template.',
    '- After the file, list anything from my files you couldn’t fit, anything you weren’t sure about, and the cells you left blank that I should fill in.',
  ].join('\n');
}

function formsPrompt(): string {
  const types = Object.values(FIELD_TYPE_LABEL).filter((l) => l !== FIELD_TYPE_LABEL.earnedValue);
  return prompt({
    mine: 'Our own forms and checklists (inspection sheets, toolbox talks, audits, daily reports…)',
    template: 'forms',
    sheets: ['Forms', 'Questions'],
    perRow: 'one form per row on “Forms” and one question per row on “Questions”',
    columns: [
      `Forms sheet, “${setting('name').label}”: the form’s name, different for each form.`,
      `“${setting('category').label}”: one of ${settingChoices('category')}. Pick the closest; Other if none fits.`,
      `“${setting('standardRef').label}”: only if my form names a standard or clause, like ISO 45001 §9.1.1.`,
      `“${setting('xp').label}”, “${setting('reviewRule').label}” (${settingChoices('reviewRule')}), “${setting('allowEarly').label}” and “${setting('active').label}” (Yes or No): leave blank unless my files say otherwise. The app fills in its usual values.`,
      `Questions sheet, “${FORM_QUESTION_COLUMNS[0]}”: the name of the form the question is on, exactly as on the Forms sheet.`,
      `“${FORM_QUESTION_COLUMNS[1]}”: the question, in my form’s own words. Keep my forms’ order.`,
      `“${FORM_QUESTION_COLUMNS[2]}”: one of ${quoted(types)}.`,
      `“${FORM_QUESTION_COLUMNS[3]}”: for Pick from a list only, the choices separated by ; like Yes; No; N/A`,
      `“${FORM_QUESTION_COLUMNS[4]}”: Yes, unless my form marks the question optional.`,
      `“${FORM_QUESTION_COLUMNS[5]}” and “${FORM_QUESTION_COLUMNS[6]}”: for Number only, the unit (mm, °C, m³…) and a minimum if my form gives one.`,
      `“${FORM_QUESTION_COLUMNS[7]}”: for Photos only, how many photos are needed (usually 1).`,
    ],
    extra: [
      'Turning my checklists into questions:',
      '- Each separate form or checklist in my files is one form.',
      '- Tick boxes, Yes/No, Pass/Fail, OK/Not OK, Compliant/Not compliant: Pick from a list, with my form’s own choices (add N/A if my form has it).',
      '- A measurement, reading or count: Number, with its unit.',
      '- “Photo of…”, “attach a photo”: Photos.',
      '- Anything written in (comments, actions, descriptions): Text.',
      '- Leave out signature boxes, and the name, date and time of whoever fills it in: the app records those itself.',
      '- Section headings aren’t questions. Put the heading at the start of each question under it if it’s needed for sense, like “Scaffold: tags in date”.',
      `- Up to ${MAX_FORMS_PER_FILE} forms in one file and ${MAX_QUESTIONS_PER_FORM} questions per form. If there are more, tell me and make a second file.`,
    ],
  });
}

function workPackagesPrompt(currency: string): string {
  const [code, name, budget, start, finish, zone] = EV_PLAN_COLUMNS as [string, string, string, string, string, string];
  return prompt({
    mine: 'Our budget, bill of quantities and programme (schedule) for this project',
    template: 'earned value plan',
    sheets: ['Plan'],
    perRow: 'one work package per row (a part of the job with its own budget and planned dates)',
    columns: [
      `“${code}”: our own reference for the package, like the BoQ section or item number (1.1, 2.3…).`,
      `“${name}”: what the package is, like “Ground floor slab”.`,
      `“${budget}”: what the package is worth in ${currency}, as a plain number with no currency sign.`,
      `“${start}” and “${finish}”: from our programme, as dates.`,
      `“${zone}”: only if my files clearly put the package in one of the zones in that column’s drop-down list. Otherwise blank.`,
    ],
    extra: [
      'Choosing the packages:',
      '- Use the level of our budget that has its own dates in the programme (often a BoQ section or a programme activity). Don’t list every small BoQ line.',
      '- Leave out total and subtotal rows.',
      '- The packages’ budgets should add up to our total budget. At the end, tell me both totals.',
    ],
    dates: true,
  });
}

function peoplePrompt(): string {
  const [person, email, role, projects, zones] = PEOPLE_COLUMNS as [string, string, string, string, string];
  return prompt({
    mine: 'Our staff list',
    template: 'invite people',
    sheets: ['People'],
    perRow: 'one person per row',
    columns: [
      `“${person}”: their full name.`,
      `“${email}”: their email address. Leave out anyone without one, and list them at the end.`,
      `“${role}”: one of ${quoted(ROLES.map((r) => ROLE_LABEL[r]))}. Pick the closest to their job title (a supervisor or leading hand is usually a Foreman), and list the ones you weren’t sure of.`,
      `“${projects}”: the projects they work on, copied exactly from the “Projects and zones” sheet, separated by ;`,
      `“${zones}”: for foremen and site managers, the zones they work in, copied exactly from the “Projects and zones” sheet, separated by ;`,
    ],
    extra: [`Up to ${MAX_PEOPLE_ROWS} people in one file. Use only the projects and zones on the “Projects and zones” sheet.`],
  });
}

function assignPrompt(): string {
  const [person, form, where, start, end, repeat, days, due] = ASSIGN_COLUMNS as [string, string, string, string, string, string, string, string];
  return prompt({
    mine: 'Our rosters or lists of who does which checks, where and how often',
    template: 'assign tasks',
    sheets: ['Tasks'],
    perRow: 'one job per row',
    columns: [
      `“${person}”, “${form}” and “${where}”: copied exactly from the hidden “Lists” sheet (column A people, B forms, C places). Use only what’s there.`,
      `“${start}”: the first day. For a one-off job, the day it’s due.`,
      `“${end}”: the last day of a repeating job. Blank means it keeps going until it’s stopped.`,
      `“${repeat}”: one of ${quoted(Object.values(REPEAT_LABEL))}.`,
      `“${days}”: Weekly: the days, like Mon, Thu. Monthly: the dates, like 1, 15 (31 = last day of the month). Monthly on a weekday: like 2nd Tue or last Fri. Yearly: month-day, like 01-15, 07-15. Otherwise blank.`,
      `“${due}”: optional, 24-hour, like 14:30. Blank = any time that day.`,
    ],
    extra: [`Up to ${MAX_ASSIGN_ROWS} jobs in one file. If a check in my files has no matching form on the Lists sheet, list it at the end instead.`],
    dates: true,
  });
}

function projectsPrompt(): string {
  const [name, address, tz, lunch, knockOff] = PROJECT_COLUMNS as [string, string, string, string, string];
  return prompt({
    mine: 'Our list of projects (sites) and their blocks, levels or areas',
    template: 'projects and zones',
    sheets: ['Projects', 'Zones'],
    perRow: 'one project per row on “Projects” and one zone per row on “Zones”. Rows already in the template are what Site Streak has now: leave them, and add the new ones underneath',
    columns: [
      `Projects sheet, “${name}”: the project’s name, different for each project.`,
      `“${address}”: the site address, if my files give it.`,
      `“${tz}”: the site’s time zone, like Africa/Kampala or Pacific/Auckland, from the hidden “Lists” sheet. Blank if you can’t tell where the site is.`,
      `“${lunch}” and “${knockOff}”: 24-hour, like 12:30 and 17:00, only if my files give them.`,
      `Zones sheet, “${PROJECT_ZONE_COLUMNS[0]}”: the project the zone is on, exactly as on the Projects sheet.`,
      `“${PROJECT_ZONE_COLUMNS[1]}”: the block, level or area, like “Block A” or “Level 2”, as people on site call it.`,
    ],
    extra: [`Up to ${MAX_PROJECTS_PER_FILE} new projects and ${MAX_ZONES_PER_FILE} new zones in one file.`],
  });
}

/** The prompt for one Excel template. `currency` is the project's, for work packages. */
export function aiPrompt(kind: AiPromptFor, opts: { currency?: string } = {}): string {
  if (kind === 'forms') return formsPrompt();
  if (kind === 'workPackages') return workPackagesPrompt(opts.currency ?? 'the project’s currency');
  if (kind === 'people') return peoplePrompt();
  if (kind === 'projects') return projectsPrompt();
  return assignPrompt();
}
