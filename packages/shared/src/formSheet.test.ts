import { describe, expect, it } from 'vitest';
import { STARTER_FORMS } from './formLibrary.js';
import { fieldIdFor, FORM_QUESTION_COLUMNS, formFromSheets, FORMS_COLUMNS, formsFromSheets, formsToSheets, formToSheets, MAX_FORMS_PER_FILE, QUESTION_COLUMNS } from './formSheet.js';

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

describe('many forms in one file', () => {
  /** The two sheets as Excel gives them back: every cell as text. */
  const uploaded = (forms: Parameters<typeof formsToSheets>[0]) => {
    const sheets = formsToSheets(forms);
    return { forms: sheets.forms.map((r) => r.map(String)), questions: sheets.questions.map((r) => r.map(String)) };
  };
  const toolbox = STARTER_FORMS['toolbox-talk']!;
  const inspection = STARTER_FORMS['hs-site-inspection']!;

  it('headers: Forms is the settings, Questions has the form name first', () => {
    expect(FORMS_COLUMNS).toEqual(['Form name', 'Type', 'Standard reference', 'XP', 'Checked by', 'Can be done early', 'Switched on']);
    expect(FORM_QUESTION_COLUMNS[0]).toBe('Form name');
    expect(FORM_QUESTION_COLUMNS.slice(1)).toEqual(QUESTION_COLUMNS);
  });

  it('every starter form comes back the same, all in one file', () => {
    const starters = Object.values(STARTER_FORMS);
    const { forms, problems } = formsFromSheets(...Object.values(uploaded(starters)) as [string[][], string[][]]);
    expect(problems).toEqual([]);
    expect(forms.map((f) => f.name)).toEqual(starters.map((f) => f.name));
    // Same as the single-form round trip: who and how often is Assign's.
    const single = starters.map((s) => formFromSheets(...(Object.values(asUploaded(formToSheets(s))) as [Record<string, string>, string[][]])).form);
    expect(forms).toEqual(single);
  });

  it('matches form names ignoring capitals and spaces at the ends, and skips blank rows', () => {
    const sheets = uploaded([toolbox, inspection]);
    sheets.questions = sheets.questions.map((r) => (r[0] === 'Toolbox talk' ? ['  TOOLBOX TALK ', ...r.slice(1)] : r));
    const { forms, problems } = formsFromSheets([[], ...sheets.forms], [[], ...sheets.questions]);
    expect(problems).toEqual([]);
    expect(forms.map((f) => f.fields.length)).toEqual([toolbox.fields.length, inspection.fields.length]);
  });

  it('with one form, questions with no form name are its questions', () => {
    const sheets = uploaded([toolbox]);
    const { forms, problems } = formsFromSheets(sheets.forms, sheets.questions.map((r) => ['', ...r.slice(1)]));
    expect(problems).toEqual([]);
    expect(forms[0]!.fields.length).toBe(toolbox.fields.length);
  });

  it('lists every problem with its sheet and row', () => {
    const diary = { ...toolbox, name: 'Daily diary' };
    const sheets = uploaded([toolbox, diary]);
    // Forms: row 2 Toolbox talk, row 3 Daily diary → make row 3 a duplicate, add a bad row 4 and a no-name row 5.
    sheets.forms[1] = [...sheets.forms[0]!];
    sheets.forms.push(['Site diary', 'Other', '', '30', 'The client', 'Yes', 'Yes']);
    sheets.forms.push(['', 'Other', '', '30', 'Nobody', 'Yes', 'Yes']);
    const questions = [
      ['Toolbox talk', 'Topic', 'Text', '', 'Yes'],
      ['Scafold check', 'Ladder tied off', 'Text', '', 'Yes'],
      ['', 'Who was there', 'Text', '', 'Yes'],
      ['Toolbox talk', 'Condition', 'Pick from a list', 'Good', 'Yes'],
      ['Site diary', 'Weather', 'Text', '', 'No'],
    ];
    const { forms, problems } = formsFromSheets(sheets.forms, questions);
    expect(forms).toEqual([]);
    expect(problems).toEqual([
      'Forms sheet, row 3: “Toolbox talk” is already on row 2. Give each form its own name.',
      'Forms sheet, row 5: give the form a name.',
      'Questions sheet, row 3: there’s no form called “Scafold check” on the Forms sheet.',
      'Questions sheet, row 4: say which form this question is for, in the Form name column.',
      'Questions sheet, row 5: a list needs at least two choices, separated by ;',
      'Forms sheet, row 4 (Site diary), “Checked by”: “The client” isn’t one of the choices.',
    ]);
  });

  it('a form with no questions, and too many forms', () => {
    const sheets = uploaded([toolbox, { ...toolbox, name: 'Daily diary' }]);
    const { problems } = formsFromSheets(sheets.forms, sheets.questions.filter((r) => r[0] !== 'Daily diary'));
    expect(problems).toEqual(['Questions sheet: “Daily diary” has no questions.']);

    const many = Array.from({ length: MAX_FORMS_PER_FILE + 1 }, (_, i) => ({ ...toolbox, name: `Form ${i + 1}` }));
    expect(formsFromSheets(...(Object.values(uploaded(many)) as [string[][], string[][]])).problems).toEqual([
      'Forms sheet: up to 50 forms in one file. Split them into two files.',
    ]);
  });

  it('an empty file says what to add', () => {
    expect(formsFromSheets([], []).problems).toEqual(['Forms sheet: add at least one form, one per row.']);
  });
});
