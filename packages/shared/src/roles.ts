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
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
