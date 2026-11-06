import { z } from 'zod';
import { id, timestamp } from './common.js';
import { roleSchema } from './people.js';
import { platformOf } from './support.js';

// Device check-ins (docs/BACK_OF_HOUSE.md, part 3): which app versions and devices are out
// there. Each install checks in at most once a day (devices/{installId}); the back-of-house
// tool counts them. Nothing here identifies a person beyond their id, company and role, and
// the rough location comes from the device's own settings (time zone, language), never an IP.

/** Hours before the same device and person can check in again (also enforced by the rules). */
export const DEVICE_CHECK_IN_HOURS = 20;
/** Devices not seen for this long are deleted by the hourly job. */
export const DEVICE_KEEP_DAYS = 90;

export const DEVICE_RUNTIMES = ['installed', 'safari', 'chrome', 'firefox', 'edge', 'samsung', 'other'] as const;
export type DeviceRuntime = (typeof DEVICE_RUNTIMES)[number];
export const RUNTIME_LABEL: Record<DeviceRuntime, string> = {
  installed: 'Installed app',
  safari: 'Safari',
  chrome: 'Chrome',
  firefox: 'Firefox',
  edge: 'Edge',
  samsung: 'Samsung Internet',
  other: 'Other browser',
};

// devices/{installId}
export const deviceSchema = z.object({
  /** Which build, e.g. "b08f042 · 2026-11-05". */
  appVersion: z.string().max(60),
  platform: z.enum(['ios', 'android', 'desktop', 'other']),
  /** The installed app (home screen), or which browser. */
  runtime: z.enum(DEVICE_RUNTIMES),
  timezone: z.string().max(60),
  language: z.string().max(20),
  /** From the language setting's region (en-UG → UG), when it has one. */
  country: z.string().length(2).nullable(),
  uid: id,
  orgId: z.string().nullable(),
  role: roleSchema.nullable(),
  demo: z.boolean(),
  lastSeen: timestamp,
});
export type Device = z.infer<typeof deviceSchema>;

/** Which browser, from the user agent. Order matters: Edge and Samsung also say "Chrome". */
export function browserOf(userAgent: string): Exclude<DeviceRuntime, 'installed'> {
  if (/Edg(A|iOS)?\//.test(userAgent)) return 'edge';
  if (/SamsungBrowser\//.test(userAgent)) return 'samsung';
  if (/Firefox\/|FxiOS\//.test(userAgent)) return 'firefox';
  if (/Chrome\/|CriOS\//.test(userAgent)) return 'chrome';
  if (/Safari\//.test(userAgent)) return 'safari';
  return 'other';
}

/** The country from a language tag's region ("en-UG" → "UG"), or null ("en"). */
export function countryOf(language: string): string | null {
  const region = language.split(/[-_]/).slice(1).find((part) => /^[A-Za-z]{2}$/.test(part));
  return region ? region.toUpperCase() : null;
}

/** The fields a device sends, from what the browser says about itself. */
export function deviceFacts(env: { userAgent: string; language: string; timezone: string; installed: boolean; appVersion: string }) {
  return {
    appVersion: env.appVersion.slice(0, 60),
    platform: platformOf(env.userAgent),
    runtime: env.installed ? ('installed' as const) : browserOf(env.userAgent),
    timezone: env.timezone.slice(0, 60),
    language: env.language.slice(0, 20),
    country: countryOf(env.language),
  };
}

/** Whether this device should check in now. */
export function checkInDue(last: { at: number; uid: string } | null, uid: string, now: number) {
  return !last || last.uid !== uid || now - last.at >= DEVICE_CHECK_IN_HOURS * 3_600_000;
}

/** The build date in an app version ("b08f042 · 2026-11-05" → "2026-11-05"), for sorting. */
export const versionDate = (appVersion: string) => appVersion.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '';
