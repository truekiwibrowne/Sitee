import { describe, expect, it } from 'vitest';
import { PROJECT_COLUMNS, PROJECT_ZONE_COLUMNS, projectsFromSheets, projectsToSheets, timeZoneOf } from './projectSheet.js';

const existing = {
  projects: [{ id: 'p1', name: 'Riverside Apartments' }],
  zones: [
    { name: 'Block A', projectId: 'p1' },
    { name: 'Block B', projectId: 'p1' },
  ],
};
const read = (projects: string[][], zones: string[][]) => projectsFromSheets(projects, zones, existing, 'Africa/Kampala');

describe('projects and zones as spreadsheets', () => {
  it('headers', () => {
    expect(PROJECT_COLUMNS).toEqual(['Project name', 'Address', 'Time zone', 'Lunch time', 'Knock-off time']);
    expect(PROJECT_ZONE_COLUMNS).toEqual(['Project name', 'Zone']);
  });

  it('time zones: real ones, any capitals, spaces for underscores', () => {
    expect(timeZoneOf('Africa/Kampala')).toBe('Africa/Kampala');
    expect(timeZoneOf('africa/dar es salaam')).toBe('Africa/Dar_es_Salaam');
    expect(timeZoneOf('Mars/Olympus')).toBeNull();
    expect(timeZoneOf('')).toBeNull();
  });

  it('the downloaded sheets read back as nothing new', () => {
    const sheets = projectsToSheets(
      [{ name: 'Riverside Apartments', address: '12 River Road', timezone: 'Africa/Kampala', lunchTime: '12:30' }],
      [{ name: 'Block A', projectName: 'Riverside Apartments' }, { name: 'Block B', projectName: 'Riverside Apartments' }],
    );
    expect(sheets.projects).toEqual([['Riverside Apartments', '12 River Road', 'Africa/Kampala', '12:30', '']]);
    expect(sheets.zones).toEqual([['Riverside Apartments', 'Block A'], ['Riverside Apartments', 'Block B']]);
    const result = read(sheets.projects.map((r) => r.map(String)), sheets.zones.map((r) => r.map(String)));
    expect(result.problems).toEqual(['Nothing new to add: every project and zone in the file is already in Site Streak.']);
  });

  it('adds new projects and zones, including zones for a project already there, and skips what exists', () => {
    const result = read(
      [
        ['Riverside Apartments', 'changed address is ignored', '', '', ''],
        [],
        ['Hilltop Clinic', 'Plot 4, Hill Rd', 'africa/nairobi', '13:00', '17:30'],
        ['Lakeview Offices', '', '', '', ''],
      ],
      [
        ['riverside apartments ', 'Block A'],
        ['Riverside Apartments', 'Block C'],
        ['Hilltop Clinic', 'Ground floor'],
        ['Hilltop Clinic', 'Ground floor'],
        ['Hilltop Clinic', 'Level 1'],
      ],
    );
    expect(result.problems).toEqual([]);
    expect(result.newProjects).toEqual([
      { name: 'Hilltop Clinic', address: 'Plot 4, Hill Rd', timezone: 'Africa/Nairobi', lunchTime: '13:00', knockOffTime: '17:30' },
      { name: 'Lakeview Offices', address: '', timezone: 'Africa/Kampala' },
    ]);
    expect(result.newZones).toEqual([
      { name: 'Block C', project: { id: 'p1' } },
      { name: 'Ground floor', project: { newIndex: 0 } },
      { name: 'Level 1', project: { newIndex: 0 } },
    ]);
    expect(result.alreadyThere).toEqual({ projects: 1, zones: 1 });
  });

  it('with one project in the file, a zone with no project name is its zone', () => {
    const result = read([['Hilltop Clinic', '', '', '', '']], [['', 'Level 1']]);
    expect(result.problems).toEqual([]);
    expect(result.newZones).toEqual([{ name: 'Level 1', project: { newIndex: 0 } }]);
  });

  it('lists every problem with its sheet and row', () => {
    const result = read(
      [
        ['Hilltop Clinic', '', 'Mars/Olympus', '1pm', '25:00'],
        ['hilltop clinic', '', '', '', ''],
        ['', 'An address with no name', '', '', ''],
      ],
      [
        ['Lakeview', 'Level 1'],
        ['', 'Level 2'],
      ],
    );
    expect(result.newProjects).toEqual([]);
    expect(result.newZones).toEqual([]);
    expect(result.problems).toEqual([
      'Projects sheet, row 2: “Mars/Olympus” isn’t a time zone. Use one like Africa/Kampala (from the drop-down).',
      'Projects sheet, row 2: lunch time should be 24-hour, like 12:30.',
      'Projects sheet, row 2: knock-off time should be 24-hour, like 17:00.',
      'Projects sheet, row 3: “hilltop clinic” is already on row 2. Give each project its own name.',
      'Projects sheet, row 4: give the project a name.',
      'Zones sheet, row 2: there’s no project called “Lakeview” on the Projects sheet or in Site Streak.',
      'Zones sheet, row 3: say which project this zone is in, in the Project name column.',
    ]);
  });

  it('too many', () => {
    const many = Array.from({ length: 51 }, (_, i) => [`Project ${i + 1}`, '', '', '', '']);
    expect(read(many, []).problems).toEqual(['Projects sheet: up to 50 new projects in one file. Split them into two files.']);
    const zones = Array.from({ length: 501 }, (_, i) => ['Riverside Apartments', `Zone ${i + 1}`]);
    expect(read([], zones).problems).toEqual(['Zones sheet: up to 500 new zones in one file. Split them into two files.']);
  });
});
