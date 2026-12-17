import { describe, expect, it } from 'vitest';
import { AI_PROMPT_SHARES_PERSONAL, aiPrompt, type AiPromptFor } from './aiPrompts.js';
import { ASSIGN_COLUMNS, REPEAT_LABEL } from './assignSheet.js';
import { EV_PLAN_COLUMNS } from './earnedValue.js';
import { FIELD_TYPE_LABEL, FORM_QUESTION_COLUMNS, FORM_SETTINGS, FORMS_COLUMNS, MAX_FORMS_PER_FILE, MAX_QUESTIONS_PER_FORM } from './formSheet.js';
import { PEOPLE_COLUMNS } from './peopleSheet.js';
import { PROJECT_COLUMNS, PROJECT_ZONE_COLUMNS } from './projectSheet.js';
import { ROLES, ROLE_LABEL } from './roles.js';

const ALL: AiPromptFor[] = ['forms', 'workPackages', 'people', 'assign', 'projects'];

describe('AI prompts for the Excel templates', () => {
  it('every prompt has the shared rules', () => {
    for (const kind of ALL) {
      const p = aiPrompt(kind, { currency: 'NZD' });
      expect(p, kind).toContain('Keep every sheet name, header and column exactly as they are');
      expect(p, kind).toContain('leave the cell blank');
      expect(p, kind).toContain('Don’t make anything up');
      expect(p, kind).toContain('.xlsx');
      expect(p, kind).toContain('couldn’t fit');
    }
  });

  it('forms: names both sheets, every column, every choice and the limits', () => {
    const p = aiPrompt('forms');
    for (const text of ['“Forms”', '“Questions”', ...FORMS_COLUMNS, ...FORM_QUESTION_COLUMNS]) expect(p).toContain(text);
    for (const s of FORM_SETTINGS) for (const choice of s.choices ?? []) expect(p).toContain(choice);
    for (const label of Object.values(FIELD_TYPE_LABEL).filter((l) => !l.startsWith('Earned value'))) expect(p).toContain(label);
    expect(p).not.toContain('Lesson');
    expect(p).toContain(`${MAX_FORMS_PER_FILE} forms`);
    expect(p).toContain(`${MAX_QUESTIONS_PER_FORM} questions`);
  });

  it('work packages: the Plan sheet, every column and the currency', () => {
    const p = aiPrompt('workPackages', { currency: 'KES' });
    expect(p).toContain('“Plan”');
    for (const c of EV_PLAN_COLUMNS) expect(p).toContain(c);
    expect(p).toContain('in KES');
    expect(p).toContain('2026-11-30');
  });

  it('people: every column and role, copied from the Projects and zones sheet', () => {
    const p = aiPrompt('people');
    expect(p).toContain('“People”');
    expect(p).toContain('“Projects and zones”');
    for (const c of PEOPLE_COLUMNS) expect(p).toContain(c);
    for (const r of ROLES) expect(p).toContain(ROLE_LABEL[r]);
  });

  it('assign: every column and repeat, copied from the Lists sheet', () => {
    const p = aiPrompt('assign');
    expect(p).toContain('“Tasks”');
    expect(p).toContain('“Lists”');
    for (const c of ASSIGN_COLUMNS) expect(p).toContain(c);
    for (const label of Object.values(REPEAT_LABEL)) expect(p).toContain(label);
    expect(p).toContain('2nd Tue');
    expect(p).toContain('14:30');
  });

  it('projects and zones: both sheets, every column, keep the rows already there', () => {
    const p = aiPrompt('projects');
    for (const text of ['“Projects”', '“Zones”', '“Lists”', ...PROJECT_COLUMNS, ...PROJECT_ZONE_COLUMNS]) expect(p).toContain(text);
    expect(p).toContain('Africa/Kampala');
    expect(p).toContain('leave them, and add the new ones underneath');
  });

  it('only people and assign send personal details', () => {
    expect(AI_PROMPT_SHARES_PERSONAL).toEqual({ forms: false, workPackages: false, people: true, assign: true, projects: false });
  });
});
