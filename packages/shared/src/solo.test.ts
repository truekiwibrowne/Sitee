import { describe, expect, it } from 'vitest';
import { SOLO_FORM_IDS, soloReadyForOpen, soloTemplates } from './solo.js';
import { STARTER_FORMS } from './formLibrary.js';

describe('solo play', () => {
  it('every role keeps a daily diary, and every form exists', () => {
    for (const ids of Object.values(SOLO_FORM_IDS)) {
      expect(ids).toContain('daily-site-report');
      for (const id of ids) expect(STARTER_FORMS[id]).toBeDefined();
    }
  });

  it('solo forms are the player’s own, checked by nobody, without ISO references', () => {
    const forms = soloTemplates('siteManager');
    expect(Object.keys(forms)).toEqual(['daily-site-report', 'site-walk']);
    for (const f of Object.values(forms)) {
      expect(f).toMatchObject({ role: 'siteManager', reviewRule: 'none', procore: null, projectIds: [] });
      expect(f.standardRef).toBeUndefined();
    }
    // The starters themselves are untouched.
    expect(STARTER_FORMS['site-walk']!.standardRef).toBeTruthy();
  });

  it('joins the open leaderboards after 3 full days, or once they have played there', () => {
    expect(soloReadyForOpen({ streakDays: {}, lastOpenLeague: null })).toBe(false);
    expect(soloReadyForOpen({ streakDays: { '2026-11-16': 'kept', '2026-11-17': 'missed', '2026-11-18': 'kept' }, lastOpenLeague: null })).toBe(false);
    expect(soloReadyForOpen({ streakDays: { '2026-11-16': 'kept', '2026-11-17': 'kept', '2026-11-18': 'kept' }, lastOpenLeague: null })).toBe(true);
    expect(
      soloReadyForOpen({ streakDays: {}, lastOpenLeague: { weekId: '2026-W46', tier: 'bronze', rank: 4, points: 80, move: 'stay' } }),
    ).toBe(true);
  });
});
