import { describe, expect, it } from 'vitest';
import { peopleRowsFromSheet, type PeopleLists } from './peopleSheet.js';

const lists: PeopleLists = {
  projects: [
    { id: 'riverside', name: 'Riverside Apartments' },
    { id: 'harbour', name: 'Harbour Tower' },
  ],
  zones: [
    { id: 'zone-a', name: 'Block A', projectId: 'riverside' },
    { id: 'zone-b', name: 'Block B', projectId: 'riverside' },
    { id: 'h-a', name: 'Block A', projectId: 'harbour' },
    { id: 'h-podium', name: 'Podium', projectId: 'harbour' },
  ],
  memberEmails: ['grace@demo.test'],
};

describe('inviting people from a spreadsheet', () => {
  it('reads people, roles, projects and zones by name; a zone brings its project', () => {
    const { rows, problems } = peopleRowsFromSheet(
      [
        ['Nia Okoth', 'NIA@demo.test ', 'Foreman', '', 'Block B · Riverside Apartments; Podium'],
        ['Tom Kato', 'tom@demo.test', 'Project manager', 'Riverside Apartments;Harbour Tower', ''],
        ['', '', '', '', ''],
        ['Ana Admin', 'ana@demo.test', 'admin', '', ''],
      ],
      lists,
    );
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      { line: 2, name: 'Nia Okoth', email: 'nia@demo.test', role: 'foreman', projectIds: ['riverside', 'harbour'], zoneIds: ['zone-b', 'h-podium'] },
      { line: 3, name: 'Tom Kato', email: 'tom@demo.test', role: 'projectManager', projectIds: ['riverside', 'harbour'], zoneIds: [] },
      { line: 5, name: 'Ana Admin', email: 'ana@demo.test', role: 'admin', projectIds: [], zoneIds: [] },
    ]);
  });

  it('lists every problem with its row, and invites nobody if there are any', () => {
    const { rows, problems } = peopleRowsFromSheet(
      [
        ['Grace Again', 'grace@demo.test', 'Foreman', '', 'Block A · Riverside Apartments'],
        ['No Email', 'not-an-email', 'Boss', 'Moon Base', 'Block A'],
        ['Sam', 'sam@demo.test', 'Site manager', 'Riverside Apartments', ''],
        ['Sam Two', 'sam@demo.test', 'Project manager', 'Riverside Apartments', ''],
        ['Pat', 'pat@demo.test', 'Project manager', '', ''],
      ],
      lists,
    );
    expect(rows).toEqual([]);
    expect(problems).toEqual([
      'Row 2: grace@demo.test is already in your company.',
      'Row 3: “not-an-email” doesn’t look like an email address.',
      'Row 3: role “Boss” isn’t one of the choices.',
      'Row 3: there’s no project called “Moon Base”.',
      'Row 3: more than one project has a zone called “Block A”. Write it as “Block A · Project name”.',
      'Row 4: site managers work in zones. Which zone(s)?',
      'Row 5: sam@demo.test is also on row 4.',
      'Row 6: which project(s) are they on?',
    ]);
    expect(peopleRowsFromSheet([], lists).problems).toEqual(['The People sheet is empty. Add one person per row under the headings.']);
  });
});
