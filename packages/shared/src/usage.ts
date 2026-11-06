import { z } from 'zod';
import { timestamp } from './common.js';

// Usage numbers for the back-of-house tool (docs/BACK_OF_HOUSE.md, part 2). Counted once a day
// by the hourly job, for the UTC day just finished, into ops/metrics/days/{YYYY-MM-DD}.
// Real companies only: demo visitors and office TVs are left out.

const count = z.number().int().nonnegative();

export const usageDaySchema = z.object({
  /** The UTC day counted, YYYY-MM-DD. */
  date: z.string(),
  /** People in a real company seen in the 1, 7 and 30 days up to the end of `date`. */
  activeDay: count,
  active7: count,
  active30: count,
  /** Companies with at least one of those people. */
  companiesDay: count,
  companies7: count,
  companies30: count,
  /** All people in real companies, and all real companies. */
  people: count,
  companies: count,
  /** Signed up (not demo) but not in a company yet. */
  noCompany: count,
  newPeople: count,
  newCompanies: count,
  /** Reports that reached us that day. */
  reports: count,
  /** Lessons and training passed that day. */
  lessons: count,
  /** Of the people who signed up 28 to 35 days before, how many were seen in the last 7. */
  cohort: count,
  retained: count,
  /** Photos and files in Cloud Storage, in bytes, when counted (null: couldn't be read). */
  storageBytes: z.number().nonnegative().nullable().default(null),
  /** Downloaded from Cloud Storage in `date`'s calendar month (UTC), up to the end of `date`, in bytes. */
  downloadBytesMonth: z.number().nonnegative().nullable().default(null),
  countedAt: timestamp,
});
export type UsageDay = z.infer<typeof usageDaySchema>;

/** One sign-in account, as the hourly job reads it from Firebase Auth. */
export type UsageAccount = {
  createdAt: number;
  /** Last time the app refreshed its sign-in (about hourly while open), or last sign-in. */
  lastActiveAt: number;
  anonymous: boolean;
  orgId: string | null;
  demo: boolean;
};

const DAY = 86_400_000;
export const utcDayStart = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** The people numbers for the UTC day `date`, from every sign-in account. */
export function peopleUsage(accounts: UsageAccount[], date: string) {
  const end = utcDayStart(date) + DAY;
  const real = accounts.filter((a) => !a.anonymous && !a.demo);
  const inCompany = real.filter((a) => a.orgId);
  const seen = (days: number) => inCompany.filter((a) => a.lastActiveAt >= end - days * DAY);
  const orgsOf = (list: UsageAccount[]) => new Set(list.map((a) => a.orgId)).size;
  const [day, week, month] = [seen(1), seen(7), seen(30)];
  const cohort = real.filter((a) => a.createdAt >= end - 35 * DAY && a.createdAt < end - 28 * DAY);
  return {
    activeDay: day.length,
    active7: week.length,
    active30: month.length,
    companiesDay: orgsOf(day),
    companies7: orgsOf(week),
    companies30: orgsOf(month),
    people: inCompany.length,
    noCompany: real.length - inCompany.length,
    newPeople: real.filter((a) => a.createdAt >= end - DAY && a.createdAt < end).length,
    cohort: cohort.length,
    retained: cohort.filter((a) => a.lastActiveAt >= end - 7 * DAY).length,
  };
}

// Cloud Storage's free allowance (the "Always Free" tier in US-EAST1, where Site Streak's photos
// are) and when to warn, so there's time to decide on moving photos to Cloudflare R2.
const GB = 1024 ** 3;
export const STORAGE_FREE_BYTES = 5 * GB;
export const DOWNLOAD_FREE_BYTES = 100 * GB;
export const STORAGE_WARN_SHARE = 0.8;

export const gb = (bytes: number) => `${(bytes / GB).toFixed(bytes < 10 * GB ? 2 : 1)} GB`;

/** Downloads so far this month, up to the end of `date`, carried on at the same rate to the month's end. */
export function monthPace(bytesSoFar: number, date: string) {
  const end = utcDayStart(date) + DAY;
  const d = new Date(utcDayStart(date));
  const monthStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const monthEnd = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return (bytesSoFar / (end - monthStart)) * (monthEnd - monthStart);
}

/** Warnings for the back-of-house tool, nearest the limit first. Empty when all is well. */
export function storageWarnings(day: Pick<UsageDay, 'date' | 'storageBytes' | 'downloadBytesMonth'>) {
  const warnings: string[] = [];
  if (day.storageBytes !== null && day.storageBytes >= STORAGE_FREE_BYTES * STORAGE_WARN_SHARE) {
    warnings.push(`Storage is at ${gb(day.storageBytes)} of the free ${gb(STORAGE_FREE_BYTES)}. Past that it costs about US$0.02 per GB a month; time to decide on Cloudflare R2 (10 GB free).`);
  }
  if (day.downloadBytesMonth !== null) {
    const pace = monthPace(day.downloadBytesMonth, day.date);
    if (day.downloadBytesMonth >= DOWNLOAD_FREE_BYTES * STORAGE_WARN_SHARE || pace >= DOWNLOAD_FREE_BYTES * STORAGE_WARN_SHARE) {
      warnings.push(`Downloads are at ${gb(day.downloadBytesMonth)} this month, on track for ${gb(pace)}, of the free ${gb(DOWNLOAD_FREE_BYTES)}. Photo previews (backlog 9) or Cloudflare R2 (free downloads) would help.`);
    }
  }
  return warnings;
}
