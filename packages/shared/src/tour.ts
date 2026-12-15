import { ASSIGNS_TO } from './roles.js';
import type { Role } from './roles.js';

/**
 * The first-time tour for people who do the work (docs/PLAN.md item 21): their character points
 * at the real Today screen, one part at a time. `target` names a `data-tour` mark in the app; a
 * step whose mark isn't on screen (no lunchbox yet, say) is shown in the middle instead.
 */
export type TourStep = { id: string; target: string | null; title: string; text: string };

export type TourFor = {
  firstName: string;
  role: Role;
  /** A company of one (a personal site diary): nobody to review, assign to or invite. */
  solo: boolean;
  /** Also company admin: the My work / Admin switch is on screen. */
  admin: boolean;
};

export function tourSteps({ firstName, role, solo, admin }: TourFor): TourStep[] {
  const steps: TourStep[] = [
    {
      id: 'hello',
      target: null,
      title: `Welcome, ${firstName}!`,
      text: 'A quick look around before you start? It takes about a minute.',
    },
    {
      id: 'path',
      target: 'path',
      title: 'Your path',
      text: 'Each stop is a task: your daily report, checks and lessons. Tap the one that’s bouncing to start it.',
    },
    {
      id: 'report',
      target: 'path',
      title: 'Sending a report',
      text: 'Answer the questions, take photos with the camera in the app, and send. No signal? It waits and sends itself when you’re back.',
    },
  ];
  if (!solo && role !== 'foreman') {
    steps.push({
      id: 'reviews',
      target: 'path',
      title: 'Reviews',
      text: 'When your team sends their reports, a review stop appears on your path. Your stars (1 to 3) set the XP they get.',
    });
  }
  steps.push(
    {
      id: 'xp',
      target: 'xp',
      title: 'XP',
      text: solo
        ? 'Every task earns XP. Finish early for a bonus; late earns less.'
        : 'Every task earns XP. When someone checks your work their stars add more, and finishing early earns a bonus.',
    },
    {
      id: 'lunchbox',
      target: 'lunchbox',
      title: 'Two lunchboxes a day',
      text: 'Finish the first half of the day’s tasks to open the lunch one, and the rest for knock-off. The sooner you finish, the better what’s inside.',
    },
    {
      id: 'streak',
      target: 'streak',
      title: 'Your streak',
      text: 'Finish everything due each day to grow your streak. Miss a day and a rain day covers it, if you have one saved.',
    },
    {
      id: 'league',
      target: 'league',
      title: 'The leaderboard',
      text: solo
        ? 'Your XP this week puts you in a league. Finish near the top to move up.'
        : 'Your XP this week puts you on the leaderboard with your team. Finish near the top to move up a league.',
    },
  );
  if (!solo && ASSIGNS_TO[role].length > 0) {
    steps.push({
      id: 'assign',
      target: 'tab-assign',
      title: 'Handing out work',
      text: 'Give your team their tasks here: once, or repeating every day, week or month.',
    });
  }
  if (admin) {
    steps.push({
      id: 'mode',
      target: 'mode-switch',
      title: solo ? 'Your settings' : 'Running the company',
      text: solo
        ? 'Switch to Admin to change your site, forms and settings.'
        : 'Switch to Admin to set up projects, forms and people. Switch back to My work for your own tasks.',
    });
  }
  steps.push({
    id: 'help',
    target: 'help',
    title: 'Stuck?',
    text: 'Tap the ? any time to tell us what’s wrong. You can watch this tour again from Me.',
  });
  return steps;
}
