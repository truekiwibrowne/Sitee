import { STARTER_FORMS } from './formLibrary.js';
import type { UserDoc } from './people.js';
import { ROLE_LADDER } from './roles.js';
import type { TemplateBody } from './templates.js';

// Playing without a company (docs/SOLO_PLAY.md): a "company of one". The person picks their
// work role and gets a small personal path from the basic templates. Nobody checks their
// reports, so XP comes straight away (no star bonus), and they play in the open leaderboards.

/** The roles a solo player can pick: any work role. */
export type WorkRole = (typeof ROLE_LADDER)[number];
export const isWorkRole = (v: unknown): v is WorkRole => typeof v === 'string' && (ROLE_LADDER as readonly string[]).includes(v);

/** The basic templates on a solo player's path, by role. Every role keeps a daily diary. */
export const SOLO_FORM_IDS: Record<WorkRole, string[]> = {
  foreman: ['daily-site-report', 'toolbox-talk'],
  siteManager: ['daily-site-report', 'site-walk'],
  projectManager: ['daily-site-report', 'weekly-progress-report'],
  constructionManager: ['daily-site-report', 'monthly-site-visit'],
};

/**
 * A solo player's forms: the starters for their role, made theirs (their role, checked by
 * nobody). They're the free basic templates, so they carry no ISO reference and don't send to
 * Procore (ISO forms and connections are paid add-ons, docs/PLAN.md item 19).
 */
export function soloTemplates(role: WorkRole): Record<string, TemplateBody> {
  return Object.fromEntries(
    SOLO_FORM_IDS[role].map((id) => {
      const form: TemplateBody = { ...STARTER_FORMS[id]!, role, reviewRule: 'none', alsoRoles: [], procore: null, projectIds: [] };
      delete form.standardRef;
      return [id, form];
    }),
  );
}

/** Days with everything done before a solo player joins the open leaderboards (decided 16 Nov 2026). */
export const SOLO_OPEN_LEAGUE_DAYS = 3;

/**
 * Whether a solo player has earned a place in the open leaderboards: everything done on
 * enough days, or already played there. Keeps throwaway accounts off the boards.
 */
export function soloReadyForOpen(user: Pick<UserDoc, 'streakDays' | 'lastOpenLeague'>): boolean {
  if (user.lastOpenLeague) return true;
  return Object.values(user.streakDays).filter((r) => r === 'kept').length >= SOLO_OPEN_LEAGUE_DAYS;
}

/** The youngest a solo player can be (decided 16 Nov 2026). */
export const SOLO_MIN_AGE = 16;
