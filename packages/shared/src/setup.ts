/**
 * The admin's "Get set up" checklist (docs/PLAN.md item 21), on the Company tab of a new
 * company. Each step ticks itself off from what's really there; looking at the forms is the
 * one thing remembered on the org (`setup.forms`), and `setup.hidden` puts the card away.
 */
export type SetupStepId = 'project' | 'forms' | 'people' | 'assign';
export type SetupStep = { id: SetupStepId; title: string; hint: string; done: boolean };

export type SetupState = {
  /** A project with at least one zone. */
  projectWithZone: boolean;
  formsSeen: boolean;
  /** Someone invited or already joined, besides the admin. */
  invited: boolean;
  /** Any task handed out. */
  assigned: boolean;
  hidden: boolean;
  /** A company of one (a personal site diary) or a demo sandbox: no checklist. */
  solo: boolean;
  demo: boolean;
};

export function setupSteps(s: SetupState): SetupStep[] {
  // A company that's already up and running counts its forms as looked at.
  const running = s.projectWithZone && s.invited && s.assigned;
  return [
    { id: 'project', title: 'Add a project and its zones', hint: 'A project is a site; zones are its blocks, levels or areas.', done: s.projectWithZone },
    { id: 'forms', title: 'Check your forms', hint: 'On the Tasks tab: daily reports, checks and inspections, ready to use. Change any to suit you.', done: s.formsSeen || running },
    { id: 'people', title: 'Invite your team', hint: 'By email, with their role, projects and zones.', done: s.invited },
    { id: 'assign', title: 'Assign the first job', hint: 'Who does which form, where, and how often.', done: s.assigned },
  ];
}

/** Whether the card shows: a real company, not hidden, not everything done. */
export function showSetup(s: SetupState): boolean {
  return !s.solo && !s.demo && !s.hidden && setupSteps(s).some((step) => !step.done);
}
