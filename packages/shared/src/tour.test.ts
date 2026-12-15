import { describe, expect, it } from 'vitest';
import { tourSteps } from './tour.js';

const ids = (...a: Parameters<typeof tourSteps>) => tourSteps(...a).map((s) => s.id);

describe('first-time tour', () => {
  it('foremen get the basics, no reviews or assigning', () => {
    expect(ids({ firstName: 'Grace', role: 'foreman', solo: false, admin: false })).toEqual(['hello', 'path', 'report', 'xp', 'lunchbox', 'streak', 'league', 'help']);
  });
  it('site managers and up also get reviews and the Assign tab', () => {
    const steps = ids({ firstName: 'Sam', role: 'siteManager', solo: false, admin: false });
    expect(steps).toContain('reviews');
    expect(steps).toContain('assign');
  });
  it('company admins with a work role get the My work / Admin switch', () => {
    expect(ids({ firstName: 'Pat', role: 'projectManager', solo: false, admin: true })).toContain('mode');
  });
  it('a solo diary has no company parts', () => {
    const steps = ids({ firstName: 'Jo', role: 'siteManager', solo: true, admin: true });
    expect(steps).not.toContain('reviews');
    expect(steps).not.toContain('assign');
    expect(tourSteps({ firstName: 'Jo', role: 'siteManager', solo: true, admin: true }).map((s) => s.text).join(' ')).not.toMatch(/team|company/i);
  });
  it('greets by first name and ends on help', () => {
    const steps = tourSteps({ firstName: 'Grace', role: 'foreman', solo: false, admin: false });
    expect(steps[0]!.title).toContain('Grace');
    expect(steps.at(-1)!.id).toBe('help');
  });
});
