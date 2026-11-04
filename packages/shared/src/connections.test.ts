import { describe, expect, it } from 'vitest';
import { dailyLogEntries } from './connections.js';
import type { TemplateField } from './templates.js';

describe('sending to Procore', () => {
  const fields: TemplateField[] = [
    { id: 'weather', label: 'Weather', type: 'pickList', required: true, options: ['Sunny', 'Rain'] },
    { id: 'labour', label: 'Labour on site', type: 'number', required: true, min: 0 },
    { id: 'hours', label: 'Hours worked', type: 'number', required: false, unit: 'h' },
    { id: 'concrete', label: 'Concrete poured', type: 'number', required: false, unit: 'm³' },
    { id: 'notes', label: 'Notes', type: 'text', required: false },
    { id: 'photos', label: 'Photos', type: 'photo', required: true, minPhotos: 1 },
  ];
  const report = { formName: 'Daily site report', zoneName: 'Block A', authorName: 'Grace Foreman', stars: 3 };

  it('matched numbers go to Manpower; every other answer goes in the Notes entry', () => {
    const entries = dailyLogEntries(report, fields, { weather: 'Rain', labour: 12, hours: 8.5, concrete: 14, notes: 'Pour delayed by rain', photos: ['p1'] }, { fields: { labour: 'workers', hours: 'hours' } });
    expect(entries.manpower).toEqual({ num_workers: 12, num_hours: '8.5' });
    expect(entries.notes).toBe(
      ['Daily site report · Block A · by Grace Foreman · reviewed 3★ (from Site Streak)', 'Weather: Rain', 'Concrete poured: 14 m³', 'Notes: Pour delayed by rain'].join('\n'),
    );
  });

  it('nothing matched: no Manpower entry, and empty answers are left out', () => {
    const entries = dailyLogEntries({ ...report, zoneName: null, stars: null }, fields, { weather: 'Sunny', labour: 4, hours: null, notes: '' }, { fields: {} });
    expect(entries.manpower).toBeNull();
    expect(entries.notes).toBe(['Daily site report · by Grace Foreman (from Site Streak)', 'Weather: Sunny', 'Labour on site: 4'].join('\n'));
  });
});
