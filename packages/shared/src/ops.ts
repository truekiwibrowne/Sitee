import { z } from 'zod';
import { id, timestamp } from './common.js';
import type { Role } from './roles.js';
import type { FormCategory } from './templates.js';
import { ADD_ONS, type AddOn } from './people.js';

// The back-of-house tool (docs/BACK_OF_HOUSE.md), for the Site Streak team only. Staff have a
// `staff: true` custom claim, which only the claimStaff Cloud Function gives, and only to
// signed-in accounts with a verified email on the staff list (STAFF_EMAILS on the server).

/** The staff test account the emulator seed makes. */
export const STAFF_DEV_EMAIL = 'staff@sitestreak.test';
/** Emulator only: someone signed up but in no company yet, to try setting one up (scripts/seed.ts). */
export const NEWCOMER_DEV_EMAIL = 'newcomer@demo.test';

/** STAFF_EMAILS ("a@x.com, b@y.com") as a list of lower-case addresses. */
export function staffEmails(list: string | undefined): string[] {
  return (list ?? '')
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));
}

// Companies, read-only (docs/BACK_OF_HOUSE.md, part 4). Staff never read a company directly:
// the staffCompanies and staffCompany Cloud Functions return what the tool shows, and opening
// a company first logs the look in ops/looks/log, which every staff member can see.

export const staffCompanyInputSchema = z.object({ orgId: id });

/** The one thing staff change on a company: switching a paid add-on on or off (docs/PLAN.md item 19). */
export const staffAddOnInputSchema = z.object({ orgId: id, addOn: z.enum(ADD_ONS), on: z.boolean() });
export type StaffAddOnInput = z.infer<typeof staffAddOnInputSchema>;

/** ops/looks/log/{id}: who opened which company's details, and when. */
export const lookLogSchema = z.object({
  staffUid: z.string(),
  staffEmail: z.string(),
  orgId: z.string(),
  orgName: z.string(),
  at: timestamp,
  /** Set when it was a change, not just a look, e.g. "export add-on on". */
  change: z.string().optional(),
});
export type LookLog = z.infer<typeof lookLogSchema>;

/** A row in the companies list. Times are milliseconds. */
export type CompanyRow = {
  id: string;
  name: string;
  createdAt: number;
  people: number;
  projects: number;
  /** The most recent time anyone in it had the app open, from their sign-in accounts. */
  lastActiveAt: number | null;
  dashboardOn: boolean;
  openLeague: boolean;
  /** Paid add-ons switched on. */
  addOns: AddOn[];
  /** The linked Procore company's name, if connected. */
  procore: string | null;
};
export type CompaniesList = { companies: CompanyRow[]; demoSandboxes: number };

/** One company, opened read-only. Reports are listed by form and date only, never their contents. */
export type CompanyDetail = {
  company: CompanyRow & { dailyXpCap: number };
  projects: { id: string; name: string; timezone: string; zones: string[] }[];
  people: { id: string; name: string; role: Role; lastActiveAt: number | null }[];
  forms: { id: string; name: string; category: FormCategory; role: Role; frequency: string; active: boolean }[];
  reports: { id: string; form: string; zone: string | null; by: string; at: number }[];
};
