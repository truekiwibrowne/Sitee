import { describe, expect, it } from 'vitest';
import { STARTER_FORMS } from './formLibrary.js';
import { fieldIdFor, formFromSheets, formToSheets } from './formSheet.js';

/** What Excel gives back: column A → column B, and every cell as text. */
function asUploaded(sheets: ReturnType<typeof formToSheets>) {
  return {
    settings: Object.fromEntries(sheets.settings.map(([k, v]) => [k, String(v)])),
    questions: sheets.questions.map((row) => row.map(String)),
  };
}

describe('forms as spreadsheets', () => {
  it('every starter form comes back the same, apart from who and how often (that’s Assign)', () => {
    for (const [id, form] of Object.entries(STARTER_FORMS)) {
      const { settings, questions } = asUploaded(formToSheets(form));
      const { form: back, problems } = formFromSheets(settings, questions);
      expect(problems, id).toEqual([]);
      // countsForStreak isn't on the sheet any more: every task due counts for the streak.
      const schedule = { role: 'foreman', projectIds: [], frequency: 'onDemand', dueTimes: [], weekdays: [], monthDays: [], yearDates: [], onceDate: null };
      const withoutIds = (f: typeof form) => ({ ...f, ...schedule, countsForStreak: false, fields: f.fields.map((field) => ({ ...field, id: '' })) });
      expect(withoutIds(back!), id).toEqual(withoutIds(form));
    }
  });

  it('lists every problem with where it is', () => {
    const { settings, questions } = asUploaded(formToSheets(STARTER_FORMS['hs-site-inspection']!));
    settings['Checked by'] = 'The client';
    questions[0] = ['Scaffold tagged', 'Tickbox', '', 'Yes'];
    questions[1] = ['Condition', 'Pick from a list', 'Good', 'Yes'];
    const { form, problems } = formFromSheets(settings, questions);
    expect(form).toBeNull();
    expect(problems).toEqual([
      'Questions sheet, row 2: answer type “Tickbox” isn’t one of Text, Number, Pick from a list, Photos, Earned value (% per work package).',
      'Questions sheet, row 3: a list needs at least two choices, separated by ;',
      'Form sheet, “Checked by”: “The client” isn’t one of the choices.',
    ]);
  });

  it('a blank row is skipped, and an older sheet’s schedule rows are ignored', () => {
    const { settings, questions } = asUploaded(formToSheets(STARTER_FORMS['toolbox-talk']!));
    settings['How often'] = 'Weekly';
    settings['Due times'] = '8am';
    const { form, problems } = formFromSheets(settings, [[], ...questions]);
    expect(problems).toEqual([]);
    expect(form).toMatchObject({ frequency: 'onDemand', dueTimes: [] });
  });

  it('makes unique field ids from questions', () => {
    expect(fieldIdFor('Bar size & spacing', [])).toBe('barSizeSpacing');
    expect(fieldIdFor('Notes', ['notes'])).toBe('notes2');
    expect(fieldIdFor('2nd check', [])).toBe('f2ndCheck');
  });
});
