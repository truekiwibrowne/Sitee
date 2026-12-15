import { describe, expect, it } from 'vitest';
import { setupSteps, showSetup, type SetupState } from './setup.js';

const fresh: SetupState = { projectWithZone: false, formsSeen: false, invited: false, assigned: false, hidden: false, solo: false, demo: false };
const done = (s: SetupState) => setupSteps(s).filter((x) => x.done).map((x) => x.id);

describe('admin setup checklist', () => {
  it('a new company starts with nothing ticked and the card showing', () => {
    expect(done(fresh)).toEqual([]);
    expect(showSetup(fresh)).toBe(true);
  });
  it('ticks each step from what is really there', () => {
    expect(done({ ...fresh, projectWithZone: true, formsSeen: true })).toEqual(['project', 'forms']);
    expect(done({ ...fresh, invited: true, assigned: true })).toEqual(['people', 'assign']);
  });
  it('goes away once everything is done', () => {
    expect(showSetup({ ...fresh, projectWithZone: true, formsSeen: true, invited: true, assigned: true })).toBe(false);
  });
  it('a company already up and running never sees it, forms looked at or not', () => {
    expect(showSetup({ ...fresh, projectWithZone: true, invited: true, assigned: true })).toBe(false);
  });
  it('stays away when hidden, and for solo diaries and demos', () => {
    expect(showSetup({ ...fresh, hidden: true })).toBe(false);
    expect(showSetup({ ...fresh, solo: true })).toBe(false);
    expect(showSetup({ ...fresh, demo: true })).toBe(false);
  });
});
