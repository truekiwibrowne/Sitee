// Lowest to highest. Each role reviews and assigns to the one below it.
export const ROLE_LADDER = ['foreman', 'siteManager', 'projectManager', 'constructionManager'] as const;

export const ROLES = [...ROLE_LADDER, 'admin'] as const;

export type Role = (typeof ROLES)[number];

/** Who each role can assign tasks to. */
export const ASSIGNS_TO: Record<Role, readonly Role[]> = {
  foreman: [],
  siteManager: ['foreman'],
  projectManager: ['siteManager', 'foreman'],
  constructionManager: ['projectManager', 'siteManager'],
  admin: ['constructionManager', 'projectManager', 'siteManager', 'foreman'],
};

export const ROLE_LABEL: Record<Role, string> = {
  foreman: 'Foreman',
  siteManager: 'Site manager',
  projectManager: 'Project manager',
  constructionManager: 'Construction manager',
  admin: 'Admin',
};

/** More than one, e.g. "Foremen", "Site managers". */
export const ROLE_PLURAL: Record<Role, string> = {
  foreman: 'Foremen',
  siteManager: 'Site managers',
  projectManager: 'Project managers',
  constructionManager: 'Construction managers',
  admin: 'Admins',
};

/** Custom claims on every signed-in user's ID token. Set only by the Admin SDK. */
export type UserClaims = {
  orgId: string;
  role: Role;
  /** True for "Try the demo" visitors, whose org is a throwaway sandbox. */
  demo?: boolean;
  /**
   * Also runs the company, on top of a work role (e.g. a construction manager who is also
   * the admin). Someone who only runs the company has role 'admin' instead.
   */
  admin?: boolean;
};

/** Can run the company: role 'admin', or a work role with the admin tick. */
export const isCompanyAdmin = (c: { role?: string | null; admin?: boolean | null } | null | undefined) => !!c && (c.role === 'admin' || c.admin === true);

/** Has site work of their own (a path, XP, streak and leaderboard place): any role but 'admin'. */
export const hasWorkRole = (role: Role) => role !== 'admin';

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
