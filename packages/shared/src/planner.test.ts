import { describe, expect, it } from 'vitest';
import { planTasks } from './planner.js';
import { STARTER_FORMS } from './formLibrary.js';

describe('planning a lesson for several roles', () => {
  const people = [
    { id: 'grace', role: 'foreman' as const, projectIds: ['riverside', 'harbour'], zoneIds: ['a', 'b'] },
    { id: 'sam', role: 'siteManager' as const, projectIds: ['riverside'], zoneIds: ['a'] },
    { id: 'pat', role: 'projectManager' as const, projectIds: ['riverside'], zoneIds: [] },
  ];
  const lesson = {
    ...STARTER_FORMS['daily-site-report']!,
    id: 'height',
    name: 'Working at height',
    role: 'foreman' as const,
    alsoRoles: ['siteManager' as const],
    frequency: 'once' as const,
    onceDate: '2026-11-10',
    dueTimes: [],
    lesson: { videoUrl: 'https://youtu.be/dQw4w9WgXcQ', questions: [{ id: 'q1', question: 'Clip on?', options: ['Yes', 'No'] }], passMark: 1, xpPerCorrect: 10, failMovesTo: 'nextDay' as const },
  };
  const plan = (projectId: string, zones: string[]) =>
    planTasks({ forms: [lesson], people, projectId, projectZoneIds: zones, timezone: 'Africa/Kampala', from: '2026-11-10', to: '2026-11-10', toTimestamp: (ms) => ({ seconds: ms / 1000, nanoseconds: 0, toMillis: () => ms }) });

  it('once per person in any of its roles, not per zone or per project', () => {
    const riverside = plan('riverside', ['a', 'b']);
    expect(riverside.map((t) => [t.task.assigneeId, t.task.zoneId])).toEqual([
      ['grace', null],
      ['sam', null],
    ]);
    // Grace's first project is Riverside, so Harbour doesn't give her a second one.
    expect(plan('harbour', ['h1'])).toEqual([]);
  });
});
