// The back-of-house tool (docs/BACK_OF_HOUSE.md), for the Site Streak team only. Staff have a
// `staff: true` custom claim, which only the claimStaff Cloud Function gives, and only to
// signed-in accounts with a verified email on the staff list (STAFF_EMAILS on the server).

/** The staff test account the emulator seed makes. */
export const STAFF_DEV_EMAIL = 'staff@sitestreak.test';

/** STAFF_EMAILS ("a@x.com, b@y.com") as a list of lower-case addresses. */
export function staffEmails(list: string | undefined): string[] {
  return (list ?? '')
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));
}
