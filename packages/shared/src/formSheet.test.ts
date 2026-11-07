import { describe, expect, it } from 'vitest';
import { STARTER_FORMS } from './formLibrary.js';
import { fieldIdFor, formFromSheets, formToSheets } from './formSheet.js';

const projects = [
  { id: 'riverside', name: 'Riverside Apartments' },
  { id: 'hill', name: 'Hill Street' },
];

/** What Excel gives back: column A → column B, and every cell as text. */
function asUploaded(sheets: ReturnType<typeof formToSheets>) {
  return {
    settings: Object.fromEntries(sheets.settings.map(([k, v]) => [k, String(v)])),
    questions: sheets.questions.map((row) => row.map(String)),
  };
}

describe('forms as spreadsheets', () => {
  it('every starter form comes back the same (field ids are made from the questions)', () => {
    for (const [id, form] of Object.entries({ ...STARTER_FORMS, withProjects: { ...STARTER_FORMS['site-walk']!, projectIds: ['hill'] } })) {
      const { settings, questions } = asUploaded(formToSheets(form, projects));
      const { form: back, problems } = formFromSheets(settings, questions, projects);
      expect(problems, id).toEqual([]);
      // countsForStreak isn't on the sheet any more: every task due counts for the streak.
      const withoutIds = (f: typeof form) => ({ ...f, countsForStreak: false, fields: f.fields.map((field) => ({ ...field, id: '' })) });
      expect(withoutIds(back!), id).toEqual(withoutIds(form));
    }
  });

  it('lists every problem with where it is', () => {
    const { settings, questions } = asUploaded(formToSheets(STARTER_FORMS['hs-site-inspection']!, projects));
    settings['How often'] = 'Fortnightly';
    settings['Projects'] = 'Nowhere Towers';
    questions[0] = ['Scaffold tagged', 'Tickbox', '', 'Yes'];
    questions[1] = ['Condition', 'Pick from a list', 'Good', 'Yes'];
    const { form, problems } = formFromSheets(settings, questions, projects);
    expect(form).toBeNull();
    expect(problems).toEqual([
      'Form sheet, “How often”: “Fortnightly” isn’t one of the choices.',
      'Form sheet, “Projects”: there’s no project called “Nowhere Towers”.',
      'Questions sheet, row 2: answer type “Tickbox” isn’t one of Text, Number, Pick from a list, Photos, Earned value (% per work package).',
      'Questions sheet, row 3: a list needs at least two choices, separated by ;',
    ]);
  });

  it('a blank row is skipped, and bad times are caught', () => {
    const { settings, questions } = asUploaded(formToSheets(STARTER_FORMS['toolbox-talk']!, projects));
    settings['Due times'] = '8am';
    const { problems } = formFromSheets(settings, [[], ...questions], projects);
    expect(problems).toEqual(['Form sheet, “Due times”: Expected HH:MM.']);
  });

  it('makes unique field ids from questions', () => {
    expect(fieldIdFor('Bar size & spacing', [])).toBe('barSizeSpacing');
    expect(fieldIdFor('Notes', ['notes'])).toBe('notes2');
    expect(fieldIdFor('2nd check', [])).toBe('f2ndCheck');
  });
});
