import { describe, expect, it } from 'vitest';
import {
  answerText,
  canExport,
  captureWindow,
  dayInRange,
  exportFileName,
  exportProjectIds,
  groupByForm,
  localDateTime,
  mainReview,
  pdfSafeText,
  reportCells,
  reportHeaders,
  sheetName,
  toCsv,
  type ExportReport,
} from './reportExport.js';
import { orgSchema } from './people.js';

const form: ExportReport['form'] = {
  name: 'Daily site report',
  category: 'dailyReport',
  standardRef: 'ISO 9001 §7.5',
  fields: [
    { id: 'weather', label: 'Weather', type: 'pickList', options: ['Fine', 'Rain'], required: true },
    { id: 'crew', label: 'Crew on site', type: 'number', unit: 'people', required: true },
    { id: 'notes', label: 'Notes', type: 'text', required: false },
    { id: 'pics', label: 'Photos', type: 'photo', minPhotos: 1, required: true },
  ],
};

const report = (over: Partial<ExportReport> = {}): ExportReport => ({
  id: 'r1',
  formId: 'daily',
  form,
  title: 'Daily site report',
  day: '2026-11-16',
  dueAt: Date.parse('2026-11-16T04:00:00Z'),
  capturedAt: Date.parse('2026-11-16T03:00:00Z'),
  syncedAt: Date.parse('2026-11-16T03:01:00Z'),
  timezone: 'Africa/Kampala',
  projectId: 'p1',
  project: 'Riverside Apartments',
  zone: 'Block A',
  author: { name: 'Amina', role: 'foreman' },
  gps: { lat: 0.31361, lng: 32.58111, accuracyM: 7.6 },
  answers: { weather: 'Fine', crew: 12, notes: '=HYPERLINK("x")', pics: ['a', 'b'] },
  photos: [],
  reviews: [],
  ...over,
});

describe('who can export', () => {
  it('admins and project and construction managers, not foremen or site managers', () => {
    expect(canExport({ role: 'admin' })).toBe(true);
    expect(canExport({ role: 'siteManager', admin: true })).toBe(true);
    expect(canExport({ role: 'projectManager' })).toBe(true);
    expect(canExport({ role: 'constructionManager' })).toBe(true);
    expect(canExport({ role: 'siteManager' })).toBe(false);
    expect(canExport({ role: 'foreman' })).toBe(false);
    expect(canExport(null)).toBe(false);
  });

  it('managers only their own projects; admins every one', () => {
    const all = ['p1', 'p2', 'p3'];
    expect(exportProjectIds({ role: 'admin' }, [], all)).toEqual(all);
    expect(exportProjectIds({ role: 'projectManager' }, ['p2', 'gone'], all)).toEqual(['p2']);
    expect(exportProjectIds({ role: 'foreman' }, ['p1'], all)).toEqual([]);
  });

  it('companies start without the add-on', () => {
    const org = orgSchema.parse({ name: 'X', dailyXpCap: 300, createdAt: { seconds: 0, nanoseconds: 0, toMillis: () => 0 }, demo: false });
    expect(org.addOns.export).toBe(false);
  });
});

describe('dates', () => {
  it('asks for a window wide enough for every timezone and late sends', () => {
    const w = captureWindow('2026-11-01', '2026-11-30');
    expect(w.start).toBe(Date.parse('2026-10-31T00:00:00Z'));
    expect(w.end).toBe(Date.parse('2026-12-08T00:00:00Z'));
    expect(dayInRange('2026-11-30', '2026-11-01', '2026-11-30')).toBe(true);
    expect(dayInRange('2026-12-01', '2026-11-01', '2026-11-30')).toBe(false);
  });

  it("shows times in the project's timezone", () => {
    expect(localDateTime(Date.parse('2026-11-16T03:00:00Z'), 'Africa/Kampala')).toBe('2026-11-16 06:00');
    expect(localDateTime(Date.parse('2026-11-16T03:00:00Z'), 'Pacific/Auckland')).toBe('2026-11-16 16:00');
  });
});

describe('rows', () => {
  it('one column per question, with the review and a link per photo', () => {
    const headers = reportHeaders(form, 2);
    expect(headers).toContain('Crew on site (people)');
    expect(headers).toContain('Photos (count)');
    expect(headers.slice(-2)).toEqual(['Photo 1', 'Photo 2']);
    const r = report({
      reviews: [
        { stars: 2, by: 'Peer', comment: '', at: 2, crossSite: true },
        { stars: 3, by: 'Sam', comment: 'Good', at: 5, crossSite: false },
      ],
    });
    const cells = reportCells(r, ['https://a', 'https://b']);
    expect(cells).toHaveLength(headers.length);
    const at = (h: string) => cells[headers.indexOf(h)];
    expect(at('Crew on site (people)')).toBe(12);
    expect(at('Photos (count)')).toBe(2);
    expect(at('Stars')).toBe(3);
    expect(at('Reviewed by')).toBe('Sam');
    expect(at('Other reviews')).toBe('Peer: 2 stars');
    expect(at('Late')).toBe('No');
    expect(at('Sent')).toBe('2026-11-16 06:00');
    expect(at('GPS')).toBe('0.31361, 32.58111 (±8 m)');
    expect(at('Photo 2')).toBe('https://b');
  });

  it('the main review is the reviewer’s own, not a cross-site look', () => {
    expect(mainReview([{ stars: 1, by: 'X', comment: '', at: 1, crossSite: true }])?.by).toBe('X');
    expect(mainReview([])).toBeNull();
  });

  it('groups by form, oldest first, tasks without a form last', () => {
    const groups = groupByForm([
      report({ id: 'b', day: '2026-11-17' }),
      report({ id: 'none', formId: null, form: null, title: 'Tidy up' }),
      report({ id: 'a', day: '2026-11-15' }),
      report({ id: 'h', formId: 'hold', form: { ...form, name: 'Hold point' } }),
    ]);
    expect(groups.map((g) => g.name)).toEqual(['Daily site report', 'Hold point', 'Other tasks']);
    expect(groups[0]!.reports.map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('PDF answers read as words', () => {
    expect(answerText(form!.fields[1]!, 12)).toBe('12 people');
    expect(answerText(form!.fields[3]!, ['a'])).toBe('1 photo');
    expect(answerText(form!.fields[2]!, undefined)).toBe('–');
  });
});

describe('files', () => {
  it('CSV quotes what needs it and never carries a formula', () => {
    expect(toCsv([['a,b', 'say "hi"', 3, null, '=SUM(A1)', '-1 m', '@x']])).toBe('"a,b","say ""hi""",3,,\'=SUM(A1),\'-1 m,\'@x\r\n');
  });

  it('sheet names fit Excel and never repeat', () => {
    const used = new Set<string>();
    expect(sheetName('Hold point: rebar [Level 2]', used)).toBe('Hold point rebar Level 2');
    const long = 'A very long form name that goes on and on';
    expect(sheetName(long, used)).toHaveLength(31);
    const again = sheetName(long, used);
    expect(again).toHaveLength(31);
    expect(again.endsWith(' (2)')).toBe(true);
  });

  it('file names', () => {
    expect(exportFileName({ project: 'Riverside', form: null, from: '2026-11-01', to: '2026-11-30' })).toBe('Site Streak reports - Riverside - 2026-11-01 to 2026-11-30');
    expect(exportFileName({ project: null, form: 'Hold/point', from: '2026-11-16', to: '2026-11-16' })).toBe('Site Streak reports - Hold-point - 2026-11-16');
  });

  it('PDF text keeps Western letters and drops accents it cannot print', () => {
    expect(pdfSafeText('Café “site” – Tāmaki Łódź 北')).toBe('Café “site” – Tamaki Lódz ?');
  });
});
